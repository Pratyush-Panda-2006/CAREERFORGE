/**
 * Luxury Realms — HyperLogLog Distinct Element Cardinality Estimator
 *
 * Implements an in-memory probabilistic cardinality estimator featuring:
 *  - Deterministic 32-bit (FNV-1a + Murmur3 fmix32) and 64-bit (FNV-1a + SplitMix64) hashing
 *  - Bucket register maximum preservation with leading-zero rank calculation
 *  - Harmonic mean cardinality estimation with LinearCounting & 32-bit collision bias corrections
 *  - Idempotent, commutative CRDT register merging across distributed telemetry nodes
 *  - Interactive browser dashboard controller (mounted strictly when DOM is available)
 */

const FNV1A_64_OFFSET = 0xcbf29ce484222325n;
const FNV1A_64_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;
const FNV1A_32_OFFSET = 0x811c9dc5;
const FNV1A_32_PRIME = 0x01000193;
const TWO_POW_32 = 4294967296;
const textEncoder = new TextEncoder();

/**
 * Encodes an arbitrary JavaScript value into a type-tagged UTF-8 byte array
 * so distinct types with identical string forms (e.g. 42 vs "42") do not collide.
 * @param {*} item
 * @returns {Uint8Array}
 */
function encodeItem(item) {
  let key;
  if (item === null) {
    key = 'null';
  } else if (item === undefined) {
    key = 'undefined';
  } else if (typeof item === 'string') {
    key = `s:${item}`;
  } else if (typeof item === 'number') {
    key = `n:${Object.is(item, -0) ? '0' : String(item)}`;
  } else if (typeof item === 'bigint') {
    key = `b:${item.toString()}`;
  } else if (typeof item === 'boolean') {
    key = `bool:${item}`;
  } else {
    try {
      key = `o:${JSON.stringify(item)}`;
    } catch {
      key = `o:${String(item)}`;
    }
  }
  return textEncoder.encode(key);
}

/**
 * Returns the HyperLogLog bias-correction constant alpha_m for m registers.
 * @param {number} m
 * @returns {number}
 */
function computeAlpha(m) {
  if (m === 16) return 0.673;
  if (m === 32) return 0.697;
  if (m === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / m);
}

export class LuxuryRealmsHyperLogLog {
  /**
   * @param {number|{precision?: number, hashBits?: 32|64}} [precisionOrOptions]
   */
  constructor(precisionOrOptions = {}) {
    const opts =
      typeof precisionOrOptions === 'number'
        ? { precision: precisionOrOptions }
        : (precisionOrOptions ?? {});

    const precision = opts.precision ?? 12;
    const hashBits = opts.hashBits ?? 64;

    if (!Number.isInteger(precision) || precision < 4 || precision > 16) {
      throw new RangeError('Precision must be an integer between 4 and 16.');
    }
    if (hashBits !== 32 && hashBits !== 64) {
      throw new RangeError('hashBits must be either 32 or 64.');
    }

    this.precision = precision;
    this.hashBits = hashBits;
    this.registerCount = 1 << precision;
    this.registers = new Uint8Array(this.registerCount);
    this.alpha = computeAlpha(this.registerCount);
    this.totalEvents = 0;
    this.lastUpdate = null;
  }

  /**
   * Computes a well-mixed unsigned 64-bit BigInt hash for any incoming item.
   * @param {*} item
   * @returns {bigint}
   */
  hash64(item) {
    const bytes = encodeItem(item);
    let h = FNV1A_64_OFFSET;
    for (let i = 0; i < bytes.length; i++) {
      h ^= BigInt(bytes[i]);
      h = (h * FNV1A_64_PRIME) & MASK_64;
    }
    // SplitMix64 avalanche finalizer for uniform 64-bit bucket dispersion
    h ^= h >> 30n;
    h = (h * 0xbf58476d1ce4e5b9n) & MASK_64;
    h ^= h >> 27n;
    h = (h * 0x94d049bb133111ebn) & MASK_64;
    h ^= h >> 31n;
    return h;
  }

  /**
   * Computes a well-mixed unsigned 32-bit integer hash for any incoming item.
   * @param {*} item
   * @returns {number}
   */
  hash32(item) {
    const bytes = encodeItem(item);
    let h = FNV1A_32_OFFSET;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, FNV1A_32_PRIME);
    }
    // Murmur3 fmix32 avalanche finalizer for uniform 32-bit bucket dispersion
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  /**
   * Hashes an item using the configured hash width (32 or 64 bits).
   * @param {*} item
   * @returns {number|bigint}
   */
  hash(item) {
    return this.hashBits === 32 ? this.hash32(item) : this.hash64(item);
  }

  /**
   * Counts the number of leading zero bits in a 32-bit unsigned number
   * or a 64-bit BigInt hash.
   * @param {number|bigint} hash
   * @returns {number}
   */
  countLeadingZeros(hash) {
    if (typeof hash === 'bigint') {
      const val = BigInt.asUintN(64, hash);
      if (val === 0n) return 64;
      const hi = Number(val >> 32n);
      if (hi !== 0) {
        return Math.clz32(hi);
      }
      const lo = Number(val & 0xffffffffn);
      return 32 + Math.clz32(lo);
    }
    if (typeof hash === 'number' && Number.isFinite(hash)) {
      return Math.clz32(hash >>> 0);
    }
    throw new TypeError('Hash must be a finite 32-bit number or 64-bit BigInt.');
  }

  /**
   * Hashes an incoming stream item, extracts its bucket index and leading-zero
   * rank rho(w) = clz(w) + 1, and updates the register if the rank is higher.
   * @param {*} item
   * @returns {{ bucketIndex: number, rank: number, previousRank: number, registerValue: number, updated: boolean, hashHex: string }}
   */
  add(item) {
    let bucketIndex;
    let rank;
    let hashHex;

    if (this.hashBits === 32) {
      const h = this.hash32(item);
      const valueBits = 32 - this.precision;
      bucketIndex = h >>> valueBits;
      const remaining = (h << this.precision) >>> 0;
      const lz =
        remaining === 0
          ? valueBits
          : Math.min(valueBits, this.countLeadingZeros(remaining));
      rank = lz + 1;
      hashHex = `0x${h.toString(16).padStart(8, '0')}`;
    } else {
      const h = this.hash64(item);
      const valueBits = 64 - this.precision;
      bucketIndex = Number(h >> BigInt(valueBits));
      const remaining = (h << BigInt(this.precision)) & MASK_64;
      const lz =
        remaining === 0n
          ? valueBits
          : Math.min(valueBits, this.countLeadingZeros(remaining));
      rank = lz + 1;
      hashHex = `0x${h.toString(16).padStart(16, '0')}`;
    }

    const previousRank = this.registers[bucketIndex];
    const updated = rank > previousRank;
    if (updated) {
      this.registers[bucketIndex] = rank;
    }

    this.totalEvents += 1;
    this.lastUpdate = {
      bucketIndex,
      rank,
      previousRank,
      registerValue: this.registers[bucketIndex],
      updated,
      hashHex,
    };

    return { ...this.lastUpdate };
  }

  /**
   * Estimates distinct element cardinality using the harmonic mean of 2^-M[j]
   * with LinearCounting small-range correction and 32-bit large-range correction.
   * @returns {number}
   */
  estimateCardinality() {
    const m = this.registerCount;
    let harmonicSum = 0;
    let zeroRegisters = 0;

    for (let i = 0; i < m; i++) {
      const r = this.registers[i];
      if (r === 0) {
        zeroRegisters += 1;
      }
      harmonicSum += 2 ** -r;
    }

    const rawEstimate = (this.alpha * m * m) / harmonicSum;

    // Small-range LinearCounting bias correction
    if (rawEstimate <= 2.5 * m) {
      if (zeroRegisters > 0) {
        return Math.round(m * Math.log(m / zeroRegisters));
      }
      return Math.round(rawEstimate);
    }

    // Large-range 32-bit hash collision bias correction
    if (this.hashBits === 32 && rawEstimate > TWO_POW_32 / 30) {
      return Math.round(-TWO_POW_32 * Math.log(1 - rawEstimate / TWO_POW_32));
    }

    return Math.round(rawEstimate);
  }

  /**
   * Merges another compatible HyperLogLog instance into this instance by
   * preserving the element-wise maximum across all bucket registers.
   * @param {LuxuryRealmsHyperLogLog} otherHLL
   * @returns {LuxuryRealmsHyperLogLog}
   */
  mergeRegisters(otherHLL) {
    if (
      !otherHLL ||
      !(otherHLL.registers instanceof Uint8Array || Array.isArray(otherHLL.registers))
    ) {
      throw new TypeError('otherHLL must be a LuxuryRealmsHyperLogLog instance.');
    }
    if (otherHLL.registerCount !== this.registerCount) {
      throw new RangeError(
        `Cannot merge HyperLogLog sketches with different register counts (${this.registerCount} vs ${otherHLL.registerCount}).`
      );
    }
    if (otherHLL.hashBits !== undefined && otherHLL.hashBits !== this.hashBits) {
      throw new RangeError(
        `Cannot merge HyperLogLog sketches with different hash widths (${this.hashBits} vs ${otherHLL.hashBits}).`
      );
    }

    for (let i = 0; i < this.registerCount; i++) {
      const otherVal = otherHLL.registers[i] ?? 0;
      if (otherVal > this.registers[i]) {
        this.registers[i] = otherVal;
      }
    }

    return this;
  }

  /**
   * Returns the theoretical relative standard error (1.04 / sqrt(m)).
   * @returns {number}
   */
  getTheoreticalError() {
    return 1.04 / Math.sqrt(this.registerCount);
  }

  /**
   * Clears all register buckets and stream counters.
   */
  reset() {
    this.registers.fill(0);
    this.totalEvents = 0;
    this.lastUpdate = null;
  }
}

/**
 * Projects any precision's register array onto a 64-cell heatmap matrix
 * (direct 1:1 mapping for p=6, max-bucket aggregation for higher precisions).
 * @param {LuxuryRealmsHyperLogLog} hll
 * @returns {Array<{index: number, value: number, label: string}>}
 */
function getHeatmapCells(hll) {
  const cellCount = 64;
  if (hll.registerCount === cellCount) {
    return Array.from(hll.registers, (value, idx) => ({
      index: idx,
      value,
      label: `B${idx}`,
    }));
  }

  const groupSize = Math.max(1, Math.floor(hll.registerCount / cellCount));
  const cells = [];
  for (let c = 0; c < cellCount; c++) {
    const start = c * groupSize;
    const end = Math.min(hll.registerCount, start + groupSize);
    let maxVal = 0;
    for (let i = start; i < end; i++) {
      if (hll.registers[i] > maxVal) {
        maxVal = hll.registers[i];
      }
    }
    cells.push({
      index: c,
      value: maxVal,
      label: `B${start}..${end - 1}`,
    });
  }
  return cells;
}

function intensityTier(rank) {
  if (rank <= 0) return 'lz-0';
  if (rank <= 2) return 'lz-1';
  if (rank <= 4) return 'lz-2';
  if (rank <= 6) return 'lz-3';
  if (rank <= 9) return 'lz-4';
  return 'lz-5';
}

const LUXURY_STREAM_ASSETS = [
  'charter:azure-atoll-maldives',
  'jet:g7500-geneva-slot',
  'villa:st-barts-cliffside',
  'yacht:monaco-superberth-14',
  'chalet:gstaad-alpine-crest',
  'member:aura-sovereign-01',
  'concierge:private-helipad-seychelles',
  'cellar:bordeaux-reserve-1982',
  'charter:amalfi-sunset-cruiser',
  'jet:falcon-10x-zurich-vip',
];

function mountHyperLogLogDashboard() {
  const root = document.querySelector('[data-luxury-hyperloglog]');
  if (!root) return;

  const streamInput = document.getElementById('stream-input');
  const ingestBtn = document.getElementById('ingest-btn');
  const burstBtn = document.getElementById('burst-btn');
  const mergeBtn = document.getElementById('merge-btn');
  const resetBtn = document.getElementById('reset-btn');
  const precisionSelect = document.getElementById('precision-select');
  const hashSelect = document.getElementById('hash-select');

  const estBadge = document.getElementById('estimated-count');
  const exactBadge = document.getElementById('exact-count');
  const comparisonBadge = document.getElementById('comparison-badge');
  const errorReadout = document.getElementById('error-readout');
  const theoreticalBound = document.getElementById('theoretical-bound');
  const eventsReadout = document.getElementById('total-events');
  const saturationReadout = document.getElementById('register-saturation');
  const lastTrace = document.getElementById('last-trace');
  const heatmapGrid = document.getElementById('register-heatmap');

  let hll = new LuxuryRealmsHyperLogLog({
    precision: Number(precisionSelect.value) || 6,
    hashBits: Number(hashSelect.value) || 64,
  });
  const exactSet = new Set();
  let burstCycle = 0;
  let mergeCycle = 0;
  let activeCellIndex = -1;

  function renderHeatmap() {
    const cells = getHeatmapCells(hll);
    const fragment = document.createDocumentFragment();

    for (const cell of cells) {
      const el = document.createElement('div');
      const tier = intensityTier(cell.value);
      const isHot = cell.index === activeCellIndex;
      el.className = `register-cell ${tier}${isHot ? ' is-active' : ''}`;
      el.setAttribute(
        'title',
        `${cell.label}: max leading-zero rank ρ = ${cell.value}`
      );
      el.setAttribute(
        'aria-label',
        `Bucket ${cell.label}, rank ${cell.value}`
      );

      const idxSpan = document.createElement('span');
      idxSpan.className = 'cell-index';
      idxSpan.textContent = `R${String(cell.index).padStart(2, '0')}`;

      const valSpan = document.createElement('span');
      valSpan.className = 'cell-rank';
      valSpan.textContent = String(cell.value);

      el.append(idxSpan, valSpan);
      fragment.appendChild(el);
    }

    heatmapGrid.replaceChildren(fragment);
  }

  function updateDashboard(traceMessage) {
    const estimated = hll.estimateCardinality();
    const exact = exactSet.size;
    const sePercent = (hll.getTheoreticalError() * 100).toFixed(2);
    const nonZero = hll.registers.reduce((acc, r) => acc + (r > 0 ? 1 : 0), 0);
    const saturationPct = ((nonZero / hll.registerCount) * 100).toFixed(1);

    estBadge.textContent = estimated.toLocaleString();
    exactBadge.textContent = exact.toLocaleString();
    eventsReadout.textContent = hll.totalEvents.toLocaleString();
    theoreticalBound.textContent = `±${sePercent}% (1.04 / √${hll.registerCount})`;
    if (saturationReadout) {
      saturationReadout.textContent = `${nonZero}/${hll.registerCount} (${saturationPct}%)`;
    }

    if (exact === 0) {
      errorReadout.textContent = '0.00%';
      comparisonBadge.textContent = 'Est 0 vs Exact 0 · Standby';
      comparisonBadge.className = 'comparison-badge is-idle';
    } else {
      const relErrorPct = (Math.abs(estimated - exact) / exact) * 100;
      const signedPct = ((estimated - exact) / exact) * 100;
      const sign = signedPct >= 0 ? '+' : '';
      errorReadout.textContent = `${sign}${signedPct.toFixed(2)}%`;

      comparisonBadge.textContent = `Est ${estimated.toLocaleString()} vs Exact ${exact.toLocaleString()} (${relErrorPct.toFixed(2)}% err)`;
      if (relErrorPct <= 5) {
        comparisonBadge.className = 'comparison-badge is-accurate';
      } else if (relErrorPct <= Number(sePercent) * 1.5) {
        comparisonBadge.className = 'comparison-badge is-bounded';
      } else {
        comparisonBadge.className = 'comparison-badge is-drift';
      }
    }

    if (traceMessage) {
      lastTrace.textContent = traceMessage;
    }

    renderHeatmap();
  }

  function ingestItems(items, sourceLabel) {
    if (!items.length) return;
    let lastRes = null;
    for (const token of items) {
      exactSet.add(token);
      lastRes = hll.add(token);
    }

    if (lastRes) {
      const groupSize = Math.max(1, Math.floor(hll.registerCount / 64));
      activeCellIndex =
        hll.registerCount === 64
          ? lastRes.bucketIndex
          : Math.min(63, Math.floor(lastRes.bucketIndex / groupSize));

      const status = lastRes.updated
        ? `register raised ${lastRes.previousRank} → ${lastRes.registerValue}`
        : `preserved max ${lastRes.registerValue}`;

      updateDashboard(
        `${sourceLabel} · Hash ${lastRes.hashHex} → Bucket #${lastRes.bucketIndex} (ρ=${lastRes.rank}, ${status})`
      );
    }
  }

  function handleManualIngest() {
    const raw = streamInput.value.trim();
    if (!raw) {
      lastTrace.textContent = 'Enter one or more comma-separated concierge identifiers first.';
      streamInput.focus();
      return;
    }
    const tokens = raw
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    ingestItems(tokens, `Ingested ${tokens.length} token(s)`);
    streamInput.value = '';
    streamInput.focus();
  }

  ingestBtn.addEventListener('click', handleManualIngest);
  streamInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleManualIngest();
    }
  });

  burstBtn.addEventListener('click', () => {
    burstCycle += 1;
    const batch = [];
    // Mix 180 unique luxury charter/member tokens + 70 intentional repeats to demonstrate duplicate immunity
    for (let i = 0; i < 180; i++) {
      const prefix = LUXURY_STREAM_ASSETS[i % LUXURY_STREAM_ASSETS.length];
      batch.push(`${prefix}:b${burstCycle}:${i}`);
    }
    for (let d = 0; d < 70; d++) {
      const prefix = LUXURY_STREAM_ASSETS[d % LUXURY_STREAM_ASSETS.length];
      batch.push(`${prefix}:b${burstCycle}:${d % 35}`);
    }
    ingestItems(batch, `Burst #${burstCycle} (+250 events, 70 duplicates)`);
  });

  mergeBtn.addEventListener('click', () => {
    mergeCycle += 1;
    const peer = new LuxuryRealmsHyperLogLog({
      precision: hll.precision,
      hashBits: hll.hashBits,
    });
    const peerCount = 120;
    for (let i = 0; i < peerCount; i++) {
      const token = `peer-hub-${mergeCycle}:concierge-guest-${i}`;
      peer.add(token);
      exactSet.add(token);
    }
    hll.mergeRegisters(peer);
    hll.totalEvents += peer.totalEvents;
    activeCellIndex = -1;
    updateDashboard(
      `Merged peer sketch #${mergeCycle} (${peerCount} distinct guest sessions) via element-wise register max.`
    );
  });

  function rebuildEstimator(reason) {
    const precision = Number(precisionSelect.value) || 6;
    const hashBits = Number(hashSelect.value) || 64;
    const snapshot = Array.from(exactSet);
    hll = new LuxuryRealmsHyperLogLog({ precision, hashBits });
    activeCellIndex = -1;

    for (const item of snapshot) {
      hll.add(item);
    }
    updateDashboard(
      `${reason}: p=${precision} (${hll.registerCount} registers, ${hashBits}-bit hash).`
    );
  }

  precisionSelect.addEventListener('change', () => rebuildEstimator('Precision updated'));
  hashSelect.addEventListener('change', () => rebuildEstimator('Hash width updated'));

  resetBtn.addEventListener('click', () => {
    hll.reset();
    exactSet.clear();
    burstCycle = 0;
    mergeCycle = 0;
    activeCellIndex = -1;
    updateDashboard('Registers zeroed. Ready to ingest Luxury Realms telemetry stream.');
  });

  updateDashboard('Ready to hash concierge bookings, jet tail numbers, and guest sessions.');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountHyperLogLogDashboard);
  } else {
    mountHyperLogLogDashboard();
  }
}
