/**
 * Fitness Crossfit Pro (PULSE-WOD) - HyperLogLog Distinct Element Cardinality Estimator
 *
 * In-memory probabilistic cardinality estimator supporting 32-bit (FNV-1a + Murmur3 fmix32)
 * and 64-bit (FNV-1a + SplitMix64) hashing, configurable register precision (p in [4, 16]),
 * harmonic mean estimation with LinearCounting small-range and 32-bit large-range corrections,
 * and idempotent element-wise maximum register merging.
 */

const FNV1A_64_OFFSET = 0xcbf29ce484222325n;
const FNV1A_64_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;
const FNV1A_32_OFFSET = 0x811c9dc5;
const FNV1A_32_PRIME = 0x01000193;
const TWO_POW_32 = 4294967296;
const textEncoder = new TextEncoder();

/**
 * Serialize any value deterministically into UTF-8 bytes with a type prefix
 * so distinct JS types (e.g. 42 vs "42") do not hash to the same digest.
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
 * Compute Flajolet et al. bias-correction constant alpha_m for m registers.
 * @param {number} m
 * @returns {number}
 */
function computeAlpha(m) {
  if (m === 16) return 0.673;
  if (m === 32) return 0.697;
  if (m === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / m);
}

export class FitnessCrossfitProHyperLogLog {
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
   * Hash an item to an unsigned 64-bit BigInt using FNV-1a + SplitMix64 avalanche.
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
    h ^= h >> 30n;
    h = (h * 0xbf58476d1ce4e5b9n) & MASK_64;
    h ^= h >> 27n;
    h = (h * 0x94d049bb133111ebn) & MASK_64;
    h ^= h >> 31n;
    return h;
  }

  /**
   * Hash an item to an unsigned 32-bit integer using FNV-1a + Murmur3 fmix32.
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
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  /**
   * Hash an item using the configured hash width (32-bit or 64-bit).
   * @param {*} item
   * @returns {number|bigint}
   */
  hash(item) {
    return this.hashBits === 32 ? this.hash32(item) : this.hash64(item);
  }

  /**
   * Count leading zero bits in a 32-bit unsigned integer or 64-bit unsigned BigInt.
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
   * Ingest an element from the CrossFit WOD / telemetry stream and update its
   * bucket register with max(existingRank, rho(w)).
   * @param {*} item
   * @returns {{bucketIndex: number, rank: number, previousRank: number, registerValue: number, updated: boolean, hashHex: string}}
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
   * Compute HyperLogLog harmonic mean cardinality estimate with LinearCounting
   * small-range correction and 32-bit large-range correction.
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

    if (rawEstimate <= 2.5 * m) {
      if (zeroRegisters > 0) {
        return Math.round(m * Math.log(m / zeroRegisters));
      }
      return Math.round(rawEstimate);
    }

    if (this.hashBits === 32 && rawEstimate > TWO_POW_32 / 30) {
      return Math.round(-TWO_POW_32 * Math.log(1 - rawEstimate / TWO_POW_32));
    }

    return Math.round(rawEstimate);
  }

  /**
   * Merge another FitnessCrossfitProHyperLogLog sketch into this instance by taking
   * the element-wise maximum of each register (commutative, associative, idempotent).
   * @param {FitnessCrossfitProHyperLogLog} otherHLL
   * @returns {FitnessCrossfitProHyperLogLog}
   */
  mergeRegisters(otherHLL) {
    if (
      !otherHLL ||
      !(otherHLL.registers instanceof Uint8Array || Array.isArray(otherHLL.registers))
    ) {
      throw new TypeError('otherHLL must be a FitnessCrossfitProHyperLogLog instance.');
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
      const candidate = otherHLL.registers[i];
      if (candidate > this.registers[i]) {
        this.registers[i] = candidate;
      }
    }

    return this;
  }

  /**
   * Fold registers into a fixed-size matrix (default 64 cells) for heatmap rendering.
   * When precision === 6 (64 registers), each cell maps 1:1 to a register.
   * @param {number} [cellCount=64]
   * @returns {Array<{cellIndex: number, startRegister: number, endRegister: number, maxRank: number, nonZeroCount: number, groupSize: number}>}
   */
  getRegisterMatrix(cellCount = 64) {
    const cells = Math.min(cellCount, this.registerCount);
    const groupSize = this.registerCount / cells;
    const matrix = [];

    for (let c = 0; c < cells; c++) {
      const start = Math.floor(c * groupSize);
      const end = Math.floor((c + 1) * groupSize);
      let maxRank = 0;
      let nonZeroCount = 0;
      for (let r = start; r < end; r++) {
        const val = this.registers[r];
        if (val > 0) nonZeroCount += 1;
        if (val > maxRank) maxRank = val;
      }
      matrix.push({
        cellIndex: c,
        startRegister: start,
        endRegister: end - 1,
        maxRank,
        nonZeroCount,
        groupSize: end - start,
      });
    }

    return matrix;
  }

  /**
   * Return current engine telemetry and theoretical relative standard error.
   * @returns {{precision: number, hashBits: number, registerCount: number, theoreticalStdError: number, nonZeroRegisters: number, maxRank: number, totalEvents: number, estimatedCardinality: number, memoryBytes: number}}
   */
  getStats() {
    let nonZeroRegisters = 0;
    let maxRank = 0;
    for (let i = 0; i < this.registerCount; i++) {
      const val = this.registers[i];
      if (val > 0) nonZeroRegisters += 1;
      if (val > maxRank) maxRank = val;
    }
    return {
      precision: this.precision,
      hashBits: this.hashBits,
      registerCount: this.registerCount,
      theoreticalStdError: 1.04 / Math.sqrt(this.registerCount),
      nonZeroRegisters,
      maxRank,
      totalEvents: this.totalEvents,
      estimatedCardinality: this.estimateCardinality(),
      memoryBytes: this.registers.byteLength,
    };
  }

  /**
   * Reset all registers and stream event counters to zero.
   */
  reset() {
    this.registers.fill(0);
    this.totalEvents = 0;
    this.lastUpdate = null;
  }
}

/* -------------------------------------------------------------------------- */
/* Browser UI Controller (mounted only when hyperloglog.html DOM is present)  */
/* -------------------------------------------------------------------------- */

function parseStreamTokens(raw) {
  return raw
    .split(/[\n,]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

function getIntensityLevel(rank) {
  if (rank <= 0) return 0;
  if (rank === 1) return 1;
  if (rank === 2) return 2;
  if (rank === 3) return 3;
  if (rank <= 5) return 4;
  if (rank <= 7) return 5;
  if (rank <= 9) return 6;
  if (rank <= 11) return 7;
  return 8;
}

function mountHyperLogLogUI() {
  const root = document.querySelector('[data-hll-app]');
  if (!root) return;

  const byId = (id) => document.getElementById(id);
  const form = byId('stream-form');
  const streamInput = byId('stream-input');
  const precisionSelect = byId('precision-select');
  const hashBitsSelect = byId('hash-bits-select');
  const heatmapGrid = byId('register-heatmap');
  const estimatedEl = byId('estimated-count');
  const exactEl = byId('exact-count');
  const comparisonBadge = byId('comparison-badge');
  const errorMarginEl = byId('error-margin');
  const theoreticalErrorEl = byId('theoretical-error');
  const totalEventsEl = byId('total-events');
  const activeBucketsEl = byId('active-buckets');
  const memoryBytesEl = byId('memory-bytes');
  const lastHashEl = byId('last-hash-readout');
  const statusBanner = byId('status-banner');
  const batch100Btn = byId('batch-100-btn');
  const batch1000Btn = byId('batch-1000-btn');
  const batch5000Btn = byId('batch-5000-btn');
  const dupWaveBtn = byId('dup-wave-btn');
  const mergeReplicaBtn = byId('merge-replica-btn');
  const resetBtn = byId('reset-btn');

  let hll = new FitnessCrossfitProHyperLogLog({
    precision: Number(precisionSelect.value),
    hashBits: Number(hashBitsSelect.value),
  });
  let exactSet = new Set();
  let syntheticSeq = 0;
  let lastFlashedCell = -1;

  function createGridCells() {
    heatmapGrid.replaceChildren();
    for (let i = 0; i < 64; i++) {
      const cell = document.createElement('div');
      cell.className = 'register-cell';
      cell.dataset.cellIndex = String(i);
      cell.dataset.intensity = '0';

      const idxLabel = document.createElement('span');
      idxLabel.className = 'cell-index';
      idxLabel.textContent = `B${String(i).padStart(2, '0')}`;

      const valLabel = document.createElement('span');
      valLabel.className = 'cell-rank';
      valLabel.textContent = '0';

      cell.append(idxLabel, valLabel);
      heatmapGrid.appendChild(cell);
    }
  }

  function setStatus(message, tone = 'info') {
    statusBanner.textContent = message;
    statusBanner.dataset.tone = tone;
  }

  function render(highlightedBucket = -1) {
    const stats = hll.getStats();
    const matrix = hll.getRegisterMatrix(64);
    const exactCount = exactSet.size;
    const estCount = stats.estimatedCardinality;

    const absDiff = Math.abs(estCount - exactCount);
    const relErrorPct = exactCount > 0 ? (absDiff / exactCount) * 100 : 0;
    const stdErrPct = stats.theoreticalStdError * 100;

    estimatedEl.textContent = estCount.toLocaleString();
    exactEl.textContent = exactCount.toLocaleString();
    errorMarginEl.textContent =
      exactCount > 0 ? `${relErrorPct.toFixed(2)}%` : '0.00%';
    theoreticalErrorEl.textContent = `±${stdErrPct.toFixed(2)}% (1.04 / √${stats.registerCount})`;
    totalEventsEl.textContent = stats.totalEvents.toLocaleString();
    activeBucketsEl.textContent = `${stats.nonZeroRegisters} / ${stats.registerCount}`;
    memoryBytesEl.textContent = `${stats.memoryBytes.toLocaleString()} B`;

    if (exactCount === 0) {
      comparisonBadge.textContent = 'Est: 0 vs Exact: 0 · Awaiting WOD Stream';
      comparisonBadge.dataset.status = 'idle';
    } else if (relErrorPct <= 5) {
      comparisonBadge.textContent = `Est: ${estCount.toLocaleString()} vs Exact: ${exactCount.toLocaleString()} (Δ ${absDiff.toLocaleString()})`;
      comparisonBadge.dataset.status = 'optimal';
    } else {
      comparisonBadge.textContent = `Est: ${estCount.toLocaleString()} vs Exact: ${exactCount.toLocaleString()} (${relErrorPct.toFixed(1)}% Δ)`;
      comparisonBadge.dataset.status = 'warn';
    }

    const cells = heatmapGrid.children;
    const groupSize = stats.registerCount / 64;
    const highlightedCell =
      highlightedBucket >= 0 ? Math.floor(highlightedBucket / groupSize) : -1;

    for (let i = 0; i < matrix.length; i++) {
      const info = matrix[i];
      const cell = cells[i];
      if (!cell) continue;
      cell.dataset.intensity = String(getIntensityLevel(info.maxRank));
      cell.querySelector('.cell-rank').textContent = String(info.maxRank);
      const rangeText =
        info.groupSize === 1
          ? `Register #${info.startRegister}`
          : `Registers #${info.startRegister}–#${info.endRegister}`;
      cell.title = `${rangeText} | Max ρ: ${info.maxRank} | Non-zero: ${info.nonZeroCount}/${info.groupSize}`;

      if (i === highlightedCell) {
        cell.classList.remove('is-updated');
        void cell.offsetWidth;
        cell.classList.add('is-updated');
        lastFlashedCell = i;
      } else if (i !== lastFlashedCell) {
        cell.classList.remove('is-updated');
      }
    }

    if (hll.lastUpdate) {
      const u = hll.lastUpdate;
      lastHashEl.textContent = `hash=${u.hashHex} → bucket=${u.bucketIndex} | ρ=${u.rank} (max=${u.registerValue})`;
    } else {
      lastHashEl.textContent = 'No WOD telemetry events hashed yet.';
    }
  }

  function ingestBatch(tokens, label) {
    let lastBucket = -1;
    for (const token of tokens) {
      const res = hll.add(token);
      exactSet.add(token);
      lastBucket = res.bucketIndex;
    }
    render(lastBucket);
    setStatus(label, 'ok');
  }

  function reinitializeEngine() {
    hll = new FitnessCrossfitProHyperLogLog({
      precision: Number(precisionSelect.value),
      hashBits: Number(hashBitsSelect.value),
    });
    exactSet = new Set();
    syntheticSeq = 0;
    lastFlashedCell = -1;
    render();
    setStatus(
      `Initialized p=${hll.precision} (${hll.registerCount} registers, ${hll.hashBits}-bit hashing).`,
      'info'
    );
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const tokens = parseStreamTokens(streamInput.value);
    if (tokens.length === 0) {
      setStatus('Enter one or more comma- or newline-separated athlete/WOD IDs.', 'warn');
      return;
    }
    ingestBatch(tokens, `Ingested ${tokens.length} athletic telemetry event(s).`);
    streamInput.value = '';
    streamInput.focus();
  });

  const generateUnique = (count) => {
    const batch = [];
    for (let i = 0; i < count; i++) {
      syntheticSeq += 1;
      batch.push(`athlete-wod-checkin-${syntheticSeq}`);
    }
    ingestBatch(
      batch,
      `Streamed ${count.toLocaleString()} unique CrossFit athlete session IDs.`
    );
  };

  batch100Btn.addEventListener('click', () => generateUnique(100));
  batch1000Btn.addEventListener('click', () => generateUnique(1000));
  batch5000Btn.addEventListener('click', () => generateUnique(5000));

  dupWaveBtn.addEventListener('click', () => {
    if (exactSet.size === 0) {
      setStatus('Ingest some athlete IDs first before replaying duplicate pings.', 'warn');
      return;
    }
    const existing = Array.from(exactSet).slice(0, 500);
    const replay = [];
    for (let i = 0; i < 500; i++) {
      replay.push(existing[i % existing.length]);
    }
    ingestBatch(replay, 'Replayed 500 duplicate HR-band pings — distinct estimate preserved.');
  });

  mergeReplicaBtn.addEventListener('click', () => {
    const replica = new FitnessCrossfitProHyperLogLog({
      precision: hll.precision,
      hashBits: hll.hashBits,
    });
    const replicaCount = 500;
    for (let i = 0; i < replicaCount; i++) {
      syntheticSeq += 1;
      const item = `affiliate-box-b-${syntheticSeq}`;
      replica.add(item);
      exactSet.add(item);
    }
    hll.totalEvents += replica.totalEvents;
    hll.mergeRegisters(replica);
    render();
    setStatus(
      `Merged affiliate box replica (+${replicaCount} unique athletes) via element-wise register max.`,
      'ok'
    );
  });

  precisionSelect.addEventListener('change', reinitializeEngine);
  hashBitsSelect.addEventListener('change', reinitializeEngine);
  resetBtn.addEventListener('click', () => {
    hll.reset();
    exactSet.clear();
    syntheticSeq = 0;
    lastFlashedCell = -1;
    render();
    setStatus('All WOD registers and telemetry counters cleared.', 'info');
  });

  createGridCells();
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountHyperLogLogUI);
  } else {
    mountHyperLogLogUI();
  }
}
