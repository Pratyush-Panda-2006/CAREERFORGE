/**
 * Music DAW Studio (BEAT-FORGE) — HyperLogLog Distinct Element Cardinality Estimator
 *
 * Implements an in-memory probabilistic cardinality estimator using 32-bit
 * (FNV-1a + Murmur3 fmix32) and 64-bit (FNV-1a + SplitMix64) hashing,
 * bucket register maximum preservation, harmonic mean estimation with
 * LinearCounting small-range and 32-bit large-range corrections, and
 * idempotent register merging.
 */

const FNV1A_64_OFFSET = 0xcbf29ce484222325n;
const FNV1A_64_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;
const FNV1A_32_OFFSET = 0x811c9dc5;
const FNV1A_32_PRIME = 0x01000193;
const TWO_POW_32 = 4294967296;
const textEncoder = new TextEncoder();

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
  } else if (typeof item === 'symbol') {
    key = `sym:${String(item)}`;
  } else {
    try {
      key = `o:${JSON.stringify(item)}`;
    } catch {
      key = `o:${String(item)}`;
    }
  }
  return textEncoder.encode(key);
}

function computeAlpha(m) {
  if (m === 16) return 0.673;
  if (m === 32) return 0.697;
  if (m === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / m);
}

export class MusicDawStudioHyperLogLog {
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
   * Computes a well-mixed unsigned 64-bit BigInt hash for an arbitrary stream item.
   */
  hash64(item) {
    const bytes = encodeItem(item);
    let h = FNV1A_64_OFFSET;
    for (let i = 0; i < bytes.length; i++) {
      h ^= BigInt(bytes[i]);
      h = (h * FNV1A_64_PRIME) & MASK_64;
    }
    // SplitMix64 avalanche finalizer for uniform 64-bit distribution
    h ^= h >> 30n;
    h = (h * 0xbf58476d1ce4e5b9n) & MASK_64;
    h ^= h >> 27n;
    h = (h * 0x94d049bb133111ebn) & MASK_64;
    h ^= h >> 31n;
    return h;
  }

  /**
   * Computes a well-mixed unsigned 32-bit integer hash for an arbitrary stream item.
   */
  hash32(item) {
    const bytes = encodeItem(item);
    let h = FNV1A_32_OFFSET;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, FNV1A_32_PRIME);
    }
    // Murmur3 fmix32 avalanche finalizer for uniform 32-bit distribution
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  /**
   * Hashes an item using the configured bit width (32 or 64 bits).
   */
  hash(item) {
    return this.hashBits === 32 ? this.hash32(item) : this.hash64(item);
  }

  /**
   * Counts leading zero bits in a 32-bit unsigned number or 64-bit BigInt hash.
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
   * Hashes an incoming stream item and updates the target bucket register
   * if its leading-zero rank exceeds the stored maximum.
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
   * Estimates distinct element cardinality via harmonic mean with LinearCounting
   * (small-range) and 32-bit collision (large-range) bias corrections.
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

    // Small-range LinearCounting correction
    if (rawEstimate <= 2.5 * m) {
      if (zeroRegisters > 0) {
        return Math.round(m * Math.log(m / zeroRegisters));
      }
      return Math.round(rawEstimate);
    }

    // Large-range 32-bit hash collision correction
    if (this.hashBits === 32 && rawEstimate > TWO_POW_32 / 30) {
      return Math.round(-TWO_POW_32 * Math.log(1 - rawEstimate / TWO_POW_32));
    }

    return Math.round(rawEstimate);
  }

  /**
   * Merges another compatible HyperLogLog sketch into this instance by taking
   * the element-wise maximum across all bucket registers.
   */
  mergeRegisters(otherHLL) {
    if (!otherHLL || !(otherHLL.registers instanceof Uint8Array || Array.isArray(otherHLL.registers))) {
      throw new TypeError('otherHLL must be a MusicDawStudioHyperLogLog instance.');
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

  reset() {
    this.registers.fill(0);
    this.totalEvents = 0;
    this.lastUpdate = null;
  }
}

function getHeatmapCells(hll) {
  const cellCount = 64;
  if (hll.registerCount === cellCount) {
    return Array.from(hll.registers, (value, idx) => ({
      index: idx,
      value,
      label: `R${idx}`,
    }));
  }

  const groupSize = Math.max(1, Math.floor(hll.registerCount / cellCount));
  const cells = [];
  for (let c = 0; c < cellCount; c++) {
    const start = c * groupSize;
    const end = Math.min(hll.registerCount, start + groupSize);
    let maxVal = 0;
    for (let i = start; i < end; i++) {
      if (hll.registers[i] > maxVal) maxVal = hll.registers[i];
    }
    cells.push({
      index: c,
      value: maxVal,
      label: `R${start}..${end - 1}`,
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

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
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
    const heatmapGrid = document.getElementById('register-heatmap');
    const lastTraceEl = document.getElementById('last-trace');

    if (!heatmapGrid) return;

    let exactSet = new Set();
    let hll = new MusicDawStudioHyperLogLog({
      precision: Number(precisionSelect?.value ?? 6),
      hashBits: Number(hashSelect?.value ?? 64),
    });

    function rebuildEstimator() {
      const precision = Number(precisionSelect?.value ?? 6);
      const hashBits = Number(hashSelect?.value ?? 64);
      const existingItems = Array.from(exactSet);
      hll = new MusicDawStudioHyperLogLog({ precision, hashBits });
      for (const item of existingItems) {
        hll.add(item);
      }
      render();
    }

    function ingestTokens(tokens) {
      let lastRes = null;
      for (const token of tokens) {
        const normalized = token.trim();
        if (!normalized) continue;
        exactSet.add(normalized);
        lastRes = hll.add(normalized);
      }
      render(lastRes);
    }

    function render(lastRes = hll.lastUpdate) {
      const estimated = hll.estimateCardinality();
      const exact = exactSet.size;
      const relError = exact === 0 ? 0 : (Math.abs(estimated - exact) / exact) * 100;
      const stdErrorPct = (1.04 / Math.sqrt(hll.registerCount)) * 100;

      if (estBadge) estBadge.textContent = estimated.toLocaleString();
      if (exactBadge) exactBadge.textContent = exact.toLocaleString();
      if (eventsReadout) eventsReadout.textContent = hll.totalEvents.toLocaleString();
      if (errorReadout) errorReadout.textContent = `${relError.toFixed(2)}%`;
      if (theoreticalBound) {
        theoreticalBound.textContent = `±${stdErrorPct.toFixed(2)}% (1.04 / √${hll.registerCount})`;
      }

      if (comparisonBadge) {
        if (exact === 0) {
          comparisonBadge.textContent = 'Awaiting DAW Stream';
          comparisonBadge.className = 'comparison-badge is-idle';
        } else if (relError <= Math.max(5, stdErrorPct * 2)) {
          comparisonBadge.textContent = `Est ${estimated} vs Exact ${exact} (Within Bound)`;
          comparisonBadge.className = 'comparison-badge is-nominal';
        } else {
          comparisonBadge.textContent = `Est ${estimated} vs Exact ${exact} (Variance)`;
          comparisonBadge.className = 'comparison-badge is-warn';
        }
      }

      if (lastTraceEl) {
        if (!lastRes) {
          lastTraceEl.textContent = 'Ready to hash DAW MIDI/audio telemetry tokens into register buckets.';
        } else {
          lastTraceEl.textContent =
            `Hash ${lastRes.hashHex} → Bucket #${lastRes.bucketIndex} | ` +
            `ρ(w) = ${lastRes.rank} (prev ${lastRes.previousRank}) → Register = ${lastRes.registerValue}`;
        }
      }

      const cells = getHeatmapCells(hll);
      const activeCellIdx =
        lastRes === null
          ? -1
          : Math.floor((lastRes.bucketIndex / hll.registerCount) * cells.length);

      heatmapGrid.replaceChildren(
        ...cells.map((cell) => {
          const el = document.createElement('div');
          el.className = `register-cell ${intensityTier(cell.value)}${
            cell.index === activeCellIdx ? ' is-active' : ''
          }`;
          el.title = `${cell.label}: max leading-zero rank = ${cell.value}`;

          const idxSpan = document.createElement('span');
          idxSpan.className = 'cell-index';
          idxSpan.textContent = String(cell.index).padStart(2, '0');

          const valSpan = document.createElement('span');
          valSpan.className = 'cell-rank';
          valSpan.textContent = String(cell.value);

          el.append(idxSpan, valSpan);
          return el;
        })
      );
    }

    ingestBtn?.addEventListener('click', () => {
      if (!streamInput) return;
      const tokens = streamInput.value.split(/[\s,;]+/).filter(Boolean);
      if (tokens.length === 0) return;
      ingestTokens(tokens);
      streamInput.value = '';
    });

    streamInput?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        ingestBtn?.click();
      }
    });

    burstBtn?.addEventListener('click', () => {
      const batch = [];
      const base = exactSet.size;
      for (let i = 0; i < 250; i++) {
        const id = i % 5 === 0 && base > 0 ? i % base : base + i;
        batch.push(`midi:ch${(i % 16) + 1}:frame-${id}`);
      }
      ingestTokens(batch);
    });

    mergeBtn?.addEventListener('click', () => {
      const peer = new MusicDawStudioHyperLogLog({
        precision: hll.precision,
        hashBits: hll.hashBits,
      });
      for (let i = 0; i < 150; i++) {
        const token = `synth-bus:voice-${i}`;
        peer.add(token);
        exactSet.add(token);
      }
      hll.mergeRegisters(peer);
      hll.totalEvents += peer.totalEvents;
      render();
    });

    resetBtn?.addEventListener('click', () => {
      exactSet = new Set();
      hll.reset();
      render();
    });

    precisionSelect?.addEventListener('change', rebuildEstimator);
    hashSelect?.addEventListener('change', rebuildEstimator);

    // Seed an initial DAW telemetry sample so the 64-register matrix is immediately informative
    ingestTokens([
      'midi:ch1:note-C4',
      'synth:lead-saw:osc-01',
      'drum:kick-808:step-01',
      'fx:reverb-plate:bus-A',
      'midi:ch1:note-C4',
      'master:limiter:frame-05',
    ]);
  });
}
