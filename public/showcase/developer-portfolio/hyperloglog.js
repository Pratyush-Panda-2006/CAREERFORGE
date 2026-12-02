/**
 * Developer Portfolio — HyperLogLog Distinct Element Cardinality Estimator
 *
 * Implements an in-memory probabilistic cardinality estimator supporting
 * 64-bit (FNV-1a + SplitMix64) and 32-bit (FNV-1a + Murmur3 fmix32) hashing,
 * configurable register precision p (m = 2^p), harmonic mean estimation with
 * Flajolet alpha_m bias correction, small/large-range corrections, and
 * idempotent lattice-join register merging.
 */

const MASK_64 = 0xffffffffffffffffn;
const FNV_OFFSET_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const FNV_OFFSET_32 = 0x811c9dc5;
const FNV_PRIME_32 = 0x01000193;
const TEXT_ENCODER = new TextEncoder();

export const MIN_PRECISION = 4;
export const MAX_PRECISION = 16;
export const DEFAULT_PRECISION = 12;
export const DEFAULT_HASH_BITS = 64;

/**
 * Deterministically serialize any supported JS value into a canonical string
 * with a type tag so distinct primitive types (e.g. 42 vs "42") stay disjoint.
 * @param {unknown} value
 * @param {WeakSet<object>} [seen]
 * @returns {string}
 */
export function serializeStreamItem(value, seen = new WeakSet()) {
  if (value === null || value === undefined) {
    throw new TypeError('Stream item cannot be null or undefined.');
  }
  const kind = typeof value;
  if (kind === 'string') {
    return `s:${value}`;
  }
  if (kind === 'number') {
    if (Number.isNaN(value)) {
      throw new TypeError('Stream item cannot be NaN.');
    }
    return `n:${Object.is(value, -0) ? '0' : String(value)}`;
  }
  if (kind === 'boolean') {
    return `b:${value ? '1' : '0'}`;
  }
  if (kind === 'bigint') {
    return `i:${value.toString(10)}`;
  }
  if (kind === 'object') {
    if (seen.has(value)) {
      throw new TypeError('Circular reference in stream item is not supported.');
    }
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        return `a:[${value.map((entry) => serializeStreamItem(entry, seen)).join(',')}]`;
      }
      const keys = Object.keys(value)
        .filter((key) => value[key] !== undefined)
        .sort();
      const pairs = keys.map((key) => `${JSON.stringify(key)}:${serializeStreamItem(value[key], seen)}`);
      return `o:{${pairs.join(',')}}`;
    } finally {
      seen.delete(value);
    }
  }
  throw new TypeError(`Unsupported stream item type: ${kind}`);
}

/**
 * Compute a well-avalanched 64-bit unsigned BigInt hash for an input item
 * using 64-bit FNV-1a ingestion followed by Stafford's Mix13 SplitMix64 finalizer.
 * @param {unknown} item
 * @returns {bigint}
 */
export function hash64(item) {
  const canonical = serializeStreamItem(item);
  const bytes = TEXT_ENCODER.encode(canonical);

  let h = FNV_OFFSET_64;
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i]);
    h = (h * FNV_PRIME_64) & MASK_64;
  }

  h ^= BigInt(bytes.length + 1);
  h = (h * FNV_PRIME_64) & MASK_64;

  h ^= h >> 30n;
  h = (h * 0xbf58476d1ce4e5b9n) & MASK_64;
  h ^= h >> 27n;
  h = (h * 0x94d049bb133111ebn) & MASK_64;
  h ^= h >> 31n;

  return h & MASK_64;
}

/**
 * Compute a well-avalanched 32-bit unsigned integer hash for an input item
 * using 32-bit FNV-1a ingestion followed by Murmur3 fmix32 finalizer.
 * @param {unknown} item
 * @returns {number}
 */
export function hash32(item) {
  const canonical = serializeStreamItem(item);
  const bytes = TEXT_ENCODER.encode(canonical);

  let h = FNV_OFFSET_32;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, FNV_PRIME_32);
  }

  h ^= bytes.length + 1;
  h = Math.imul(h, FNV_PRIME_32);

  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;

  return h >>> 0;
}

/**
 * Compute Flajolet et al. bias correction constant alpha_m for m = 2^p registers.
 * @param {number} m
 * @returns {number}
 */
export function getAlphaConstant(m) {
  if (m === 16) return 0.673;
  if (m === 32) return 0.697;
  if (m === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / m);
}

/**
 * In-memory HyperLogLog distinct element cardinality estimator.
 */
export class DeveloperPortfolioHyperLogLog {
  #precision;
  #hashBits;
  #registerCount;
  #alpha;
  #registers;
  #totalIngested = 0;
  #registerUpdates = 0;
  #lastTrace = null;

  /**
   * @param {number | { precision?: number, hashBits?: 32 | 64 }} [precisionOrOptions=12]
   */
  constructor(precisionOrOptions = DEFAULT_PRECISION) {
    const opts =
      typeof precisionOrOptions === 'object' && precisionOrOptions !== null
        ? precisionOrOptions
        : { precision: precisionOrOptions };

    const precision = opts.precision ?? DEFAULT_PRECISION;
    const hashBits = opts.hashBits ?? DEFAULT_HASH_BITS;

    if (!Number.isInteger(precision) || precision < MIN_PRECISION || precision > MAX_PRECISION) {
      throw new RangeError(
        `Precision must be an integer between ${MIN_PRECISION} and ${MAX_PRECISION} (received ${precision}).`
      );
    }
    if (hashBits !== 32 && hashBits !== 64) {
      throw new RangeError(`hashBits must be either 32 or 64 (received ${hashBits}).`);
    }

    this.#precision = precision;
    this.#hashBits = hashBits;
    this.#registerCount = 1 << precision;
    this.#alpha = getAlphaConstant(this.#registerCount);
    this.#registers = new Uint8Array(this.#registerCount);
  }

  get precision() {
    return this.#precision;
  }

  get hashBits() {
    return this.#hashBits;
  }

  get registerCount() {
    return this.#registerCount;
  }

  get standardError() {
    return 1.04 / Math.sqrt(this.#registerCount);
  }

  get totalIngested() {
    return this.#totalIngested;
  }

  get registerUpdates() {
    return this.#registerUpdates;
  }

  get memoryBytes() {
    return this.#registers.byteLength;
  }

  get lastTrace() {
    return this.#lastTrace ? { ...this.#lastTrace } : null;
  }

  /**
   * Count leading zero bits in a 32-bit number or 64-bit BigInt hash word.
   * @param {number | bigint} hash
   * @param {number} [bitWidth] Bit width to inspect (defaults to 64 for BigInt, 32 for number)
   * @returns {number}
   */
  countLeadingZeros(hash, bitWidth) {
    if (typeof hash === 'number') {
      if (!Number.isFinite(hash)) {
        throw new TypeError('Hash value must be a finite number or BigInt.');
      }
      const width = bitWidth ?? 32;
      if (!Number.isInteger(width) || width < 1 || width > 64) {
        throw new RangeError(`bitWidth must be an integer in [1, 64] (received ${width}).`);
      }
      if (width <= 32) {
        const mask = width === 32 ? 0xffffffff : ((1 << width) - 1) >>> 0;
        const val = (hash >>> 0) & mask;
        if (val === 0) return width;
        return Math.clz32(val) - (32 - width);
      }
      return this.countLeadingZeros(BigInt(hash >>> 0), width);
    }

    if (typeof hash === 'bigint') {
      const width = bitWidth ?? 64;
      if (!Number.isInteger(width) || width < 1 || width > 64) {
        throw new RangeError(`bitWidth must be an integer in [1, 64] (received ${width}).`);
      }
      const mask = (1n << BigInt(width)) - 1n;
      const val = hash & mask;
      if (val === 0n) return width;
      if (width <= 32) {
        return Math.clz32(Number(val)) - (32 - width);
      }
      const shift = BigInt(width - 32);
      const hi = Number(val >> shift);
      if (hi !== 0) {
        return Math.clz32(hi);
      }
      const loWidth = width - 32;
      const lo = Number(val & ((1n << shift) - 1n));
      if (lo === 0) return width;
      return 32 + (Math.clz32(lo) - (32 - loWidth));
    }

    throw new TypeError('Hash value must be a number or BigInt.');
  }

  /**
   * Hash an item and update its target register with max(current, rho).
   * @param {unknown} item
   * @returns {DeveloperPortfolioHyperLogLog}
   */
  add(item) {
    let bucketIndex;
    let leadingZeros;
    let hashHex;

    if (this.#hashBits === 32) {
      const hash = hash32(item);
      const remainderBits = 32 - this.#precision;
      bucketIndex = hash >>> remainderBits;
      const remainderMask = ((1 << remainderBits) - 1) >>> 0;
      const remainder = (hash & remainderMask) >>> 0;
      leadingZeros = this.countLeadingZeros(remainder, remainderBits);
      hashHex = hash.toString(16).padStart(8, '0');
    } else {
      const hash = hash64(item);
      const remainderBits = 64 - this.#precision;
      bucketIndex = Number(hash >> BigInt(remainderBits));
      const remainderMask = (1n << BigInt(remainderBits)) - 1n;
      const remainder = hash & remainderMask;
      leadingZeros = this.countLeadingZeros(remainder, remainderBits);
      hashHex = hash.toString(16).padStart(16, '0');
    }

    const rho = leadingZeros + 1;
    const previousRank = this.#registers[bucketIndex];
    const updated = rho > previousRank;
    if (updated) {
      this.#registers[bucketIndex] = rho;
      this.#registerUpdates += 1;
    }

    this.#totalIngested += 1;
    this.#lastTrace = {
      item: typeof item === 'string' ? item : serializeStreamItem(item),
      hashHex,
      hashBits: this.#hashBits,
      bucketIndex,
      leadingZeros,
      rho,
      previousRank,
      newRank: this.#registers[bucketIndex],
      updated,
    };

    return this;
  }

  /**
   * Compute full cardinality estimation telemetry including bias-corrected raw
   * harmonic mean, small-range linear counting fallback, and register fill stats.
   * @returns {{
   *   estimate: number,
   *   rawEstimate: number,
   *   regime: 'empty' | 'linear-counting' | 'hyperloglog' | 'large-range',
   *   emptyRegisters: number,
   *   nonZeroRegisters: number,
   *   maxRank: number,
   *   alpha: number,
   *   standardError: number
   * }}
   */
  getEstimateDetails() {
    const m = this.#registerCount;
    let harmonicDenominator = 0;
    let emptyRegisters = 0;
    let maxRank = 0;

    for (let i = 0; i < m; i++) {
      const rank = this.#registers[i];
      if (rank === 0) {
        emptyRegisters += 1;
      }
      if (rank > maxRank) {
        maxRank = rank;
      }
      harmonicDenominator += 2 ** -rank;
    }

    const rawEstimate = (this.#alpha * m * m) / harmonicDenominator;
    let corrected = rawEstimate;
    let regime = 'hyperloglog';

    if (emptyRegisters === m) {
      corrected = 0;
      regime = 'empty';
    } else if (rawEstimate <= 2.5 * m) {
      if (emptyRegisters > 0) {
        corrected = m * Math.log(m / emptyRegisters);
        regime = 'linear-counting';
      }
    } else {
      const domainLimit = this.#hashBits === 32 ? 2 ** 32 : 2 ** 64;
      if (rawEstimate > domainLimit / 30) {
        corrected = -domainLimit * Math.log(1 - rawEstimate / domainLimit);
        regime = 'large-range';
      }
    }

    return {
      estimate: Math.round(corrected),
      rawEstimate,
      regime,
      emptyRegisters,
      nonZeroRegisters: m - emptyRegisters,
      maxRank,
      alpha: this.#alpha,
      standardError: this.standardError,
    };
  }

  /**
   * Estimate the number of distinct elements ingested into the sketch.
   * @returns {number}
   */
  estimateCardinality() {
    return this.getEstimateDetails().estimate;
  }

  /**
   * Merge another HyperLogLog sketch into this instance via element-wise register max.
   * Guarantees commutativity, associativity, and idempotency.
   * @param {DeveloperPortfolioHyperLogLog} otherHLL
   * @returns {DeveloperPortfolioHyperLogLog}
   */
  mergeRegisters(otherHLL) {
    if (!(otherHLL instanceof DeveloperPortfolioHyperLogLog)) {
      throw new TypeError('otherHLL must be an instance of DeveloperPortfolioHyperLogLog.');
    }
    if (otherHLL.precision !== this.#precision) {
      throw new RangeError(
        `Cannot merge HyperLogLog sketches with mismatched precision (${this.#precision} vs ${otherHLL.precision}).`
      );
    }
    if (otherHLL.hashBits !== this.#hashBits) {
      throw new RangeError(
        `Cannot merge HyperLogLog sketches with mismatched hashBits (${this.#hashBits} vs ${otherHLL.hashBits}).`
      );
    }
    if (otherHLL === this) {
      return this;
    }

    const otherRegisters = otherHLL.getRegisters();
    for (let i = 0; i < this.#registerCount; i++) {
      if (otherRegisters[i] > this.#registers[i]) {
        this.#registers[i] = otherRegisters[i];
        this.#registerUpdates += 1;
      }
    }
    this.#totalIngested += otherHLL.totalIngested;
    return this;
  }

  /**
   * Return a defensive copy of the internal Uint8Array register array.
   * @returns {Uint8Array}
   */
  getRegisters() {
    return new Uint8Array(this.#registers);
  }

  /**
   * Return a fixed-size matrix summary (default 64 bucket cells) for heatmap display.
   * When registerCount === 64 (precision 6), each cell maps 1:1 to a single register.
   * @param {number} [cellCount=64]
   * @returns {Array<{
   *   cellIndex: number,
   *   startRegister: number,
   *   endRegister: number,
   *   maxRank: number,
   *   avgRank: number,
   *   activeRegisters: number,
   *   totalRegisters: number
   * }>}
   */
  getBucketMatrix(cellCount = 64) {
    if (!Number.isInteger(cellCount) || cellCount < 1) {
      throw new RangeError('cellCount must be a positive integer.');
    }
    const effectiveCells = Math.min(cellCount, this.#registerCount);
    const groupSize = this.#registerCount / effectiveCells;
    const cells = [];

    for (let c = 0; c < effectiveCells; c++) {
      const start = Math.floor(c * groupSize);
      const end = Math.floor((c + 1) * groupSize);
      let maxRank = 0;
      let sumRank = 0;
      let activeRegisters = 0;

      for (let r = start; r < end; r++) {
        const val = this.#registers[r];
        if (val > 0) activeRegisters += 1;
        if (val > maxRank) maxRank = val;
        sumRank += val;
      }

      const span = end - start;
      cells.push({
        cellIndex: c,
        startRegister: start,
        endRegister: end - 1,
        maxRank,
        avgRank: span > 0 ? sumRank / span : 0,
        activeRegisters,
        totalRegisters: span,
      });
    }

    return cells;
  }

  /**
   * Reset all register buckets and counters to zero.
   */
  reset() {
    this.#registers.fill(0);
    this.#totalIngested = 0;
    this.#registerUpdates = 0;
    this.#lastTrace = null;
  }
}

/* ============================================================================
 * Interactive Developer Portfolio HyperLogLog Showcase UI
 * ============================================================================ */

const STREAM_PRESETS = Object.freeze({
  ebpf: () => `ebpf-flow-${Math.floor(100000 + Math.random() * 900000)}-${['tcp', 'udp', 'quic'][Math.floor(Math.random() * 3)]}`,
  wasm: () => `wasm-sha-${Math.random().toString(16).slice(2, 10)}`,
  mesh: () => `mesh-route-10.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}.${Math.floor(1 + Math.random() * 254)}`,
});

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatNumber(n) {
  return Number(n).toLocaleString('en-US');
}

function getRankIntensityTier(rank) {
  if (rank <= 0) return 0;
  if (rank <= 2) return 1;
  if (rank <= 4) return 2;
  if (rank <= 6) return 3;
  if (rank <= 8) return 4;
  return 5;
}

function mountHyperLogLogShowcase() {
  const root = document.querySelector('[data-hyperloglog-app]');
  if (!root) return;

  const el = {
    hashBitsSelect: document.getElementById('hashBitsSelect'),
    precisionSelect: document.getElementById('precisionSelect'),
    comparisonBadge: document.getElementById('comparisonBadge'),
    errorMarginBadge: document.getElementById('errorMarginBadge'),
    streamForm: document.getElementById('streamForm'),
    streamInput: document.getElementById('streamInput'),
    presetChips: document.querySelectorAll('[data-stream-preset]'),
    burst100Btn: document.getElementById('burst100Btn'),
    burst1000Btn: document.getElementById('burst1000Btn'),
    duplicateReplayBtn: document.getElementById('duplicateReplayBtn'),
    resetBtn: document.getElementById('resetBtn'),
    statEstimated: document.getElementById('statEstimated'),
    statRegime: document.getElementById('statRegime'),
    statExact: document.getElementById('statExact'),
    statIngested: document.getElementById('statIngested'),
    statError: document.getElementById('statError'),
    statBound: document.getElementById('statBound'),
    statMemory: document.getElementById('statMemory'),
    statSavings: document.getElementById('statSavings'),
    matrixModeLabel: document.getElementById('matrixModeLabel'),
    registerMatrix: document.getElementById('registerMatrix'),
    cellInspector: document.getElementById('cellInspector'),
    traceList: document.getElementById('traceList'),
    traceCount: document.getElementById('traceCount'),
    nodeBSeedBtn: document.getElementById('nodeBSeedBtn'),
    nodeBMergeBtn: document.getElementById('nodeBMergeBtn'),
    nodeBStats: document.getElementById('nodeBStats'),
    statusNotice: document.getElementById('statusNotice'),
  };

  let currentPrecision = Number(el.precisionSelect.value) || DEFAULT_PRECISION;
  let currentHashBits = Number(el.hashBitsSelect.value) || DEFAULT_HASH_BITS;
  let hll = new DeveloperPortfolioHyperLogLog({ precision: currentPrecision, hashBits: currentHashBits });
  let nodeBHll = new DeveloperPortfolioHyperLogLog({ precision: currentPrecision, hashBits: currentHashBits });
  let exactSet = new Set();
  let nodeBExactSet = new Set();
  let streamHistory = [];
  let traceFeed = [];
  let selectedCellIndex = null;
  let lastFlashedCell = -1;
  let seqCounter = 1;

  function setNotice(message, tone = 'info') {
    el.statusNotice.textContent = message;
    el.statusNotice.dataset.tone = tone;
  }

  function ingestItems(items) {
    let lastTrace = null;
    for (const raw of items) {
      const value = String(raw).trim();
      if (!value) continue;
      hll.add(value);
      exactSet.add(value);
      streamHistory.push(value);
      if (streamHistory.length > 5000) {
        streamHistory.shift();
      }
      lastTrace = hll.lastTrace;
      if (lastTrace) {
        traceFeed.unshift(lastTrace);
        if (traceFeed.length > 10) {
          traceFeed.length = 10;
        }
      }
    }

    if (lastTrace) {
      const cells = hll.getBucketMatrix(64);
      const groupSpan = Math.max(1, hll.registerCount / cells.length);
      lastFlashedCell = Math.floor(lastTrace.bucketIndex / groupSpan);
    }

    renderAll();
  }

  function renderStats() {
    const details = hll.getEstimateDetails();
    const exact = exactSet.size;
    const est = details.estimate;
    const relErrorPct = exact === 0 ? 0 : ((est - exact) / exact) * 100;
    const absErrorPct = Math.abs(relErrorPct);
    const stdErrorPct = details.standardError * 100;
    const withinTwoSigma = absErrorPct <= Math.max(stdErrorPct * 2, 1);

    el.statEstimated.textContent = formatNumber(est);
    el.statRegime.textContent =
      details.regime === 'empty'
        ? 'Empty sketch (0 active buckets)'
        : details.regime === 'linear-counting'
          ? `Linear counting (${details.emptyRegisters} empty buckets)`
          : `Harmonic mean (α = ${details.alpha.toFixed(4)})`;

    el.statExact.textContent = formatNumber(exact);
    el.statIngested.textContent = `${formatNumber(hll.totalIngested)} total events`;

    const sign = relErrorPct > 0 ? '+' : '';
    el.statError.textContent = exact === 0 ? '0.00%' : `${sign}${relErrorPct.toFixed(2)}%`;
    el.statError.dataset.status = absErrorPct <= 5 ? 'good' : absErrorPct <= stdErrorPct * 2 ? 'warn' : 'high';
    el.statBound.textContent = `Theoretical σ = ±${stdErrorPct.toFixed(2)}% (${currentHashBits}-bit)`;

    const hllBytes = hll.memoryBytes;
    const estSetBytes = Math.max(64, exact * 48);
    const savingsPct = exact === 0 ? 0 : Math.max(0, (1 - hllBytes / estSetBytes) * 100);
    el.statMemory.textContent = `${formatNumber(hllBytes)} B`;
    el.statSavings.textContent =
      exact === 0
        ? `${hll.registerCount} Uint8 registers`
        : `${savingsPct.toFixed(1)}% smaller vs ~${formatNumber(estSetBytes)} B Set`;

    el.comparisonBadge.textContent = `EST ${formatNumber(est)} vs EXACT ${formatNumber(exact)}`;
    el.comparisonBadge.dataset.state = withinTwoSigma ? 'nominal' : 'elevated';

    el.errorMarginBadge.textContent = `ERR ${absErrorPct.toFixed(2)}% (σ ±${stdErrorPct.toFixed(2)}%)`;
    el.errorMarginBadge.dataset.state = absErrorPct <= 5 ? 'good' : 'warn';
  }

  function renderMatrix() {
    const cells = hll.getBucketMatrix(64);
    const isOneToOne = hll.registerCount === 64;
    el.matrixModeLabel.textContent = isOneToOne
      ? `p = 6 · 64 Registers (1:1 Cell Mapping · ${currentHashBits}-bit)`
      : `p = ${hll.precision} · ${formatNumber(hll.registerCount)} Registers Folded to 64 Bucket Cells (${currentHashBits}-bit)`;

    el.registerMatrix.innerHTML = cells
      .map((cell) => {
        const tier = getRankIntensityTier(cell.maxRank);
        const isSelected = selectedCellIndex === cell.cellIndex;
        const isFlashed = lastFlashedCell === cell.cellIndex;
        const label = isOneToOne ? `R${String(cell.cellIndex).padStart(2, '0')}` : `B${String(cell.cellIndex).padStart(2, '0')}`;
        const titleText = isOneToOne
          ? `Register #${cell.cellIndex}: ρ = ${cell.maxRank}`
          : `Bucket Group #${cell.cellIndex} (Regs ${cell.startRegister}–${cell.endRegister}): max ρ = ${cell.maxRank}, active ${cell.activeRegisters}/${cell.totalRegisters}`;
        return `
          <button
            type="button"
            class="bucket-cell${isSelected ? ' is-selected' : ''}${isFlashed ? ' is-updated' : ''}"
            data-cell-index="${cell.cellIndex}"
            data-intensity="${tier}"
            title="${titleText}"
            aria-label="${titleText}"
          >
            <span class="cell-id">${label}</span>
            <span class="cell-rank">${cell.maxRank}</span>
          </button>
        `;
      })
      .join('');

    if (selectedCellIndex !== null && cells[selectedCellIndex]) {
      const c = cells[selectedCellIndex];
      const harmonicTerm = (2 ** -c.maxRank).toFixed(5);
      el.cellInspector.textContent = isOneToOne
        ? `Register R${String(c.cellIndex).padStart(2, '0')} · Max Leading-Zeros Rank ρ = ${c.maxRank} · 2^(-ρ) = ${harmonicTerm}`
        : `Bucket Group B${String(c.cellIndex).padStart(2, '0')} (Registers ${c.startRegister}–${c.endRegister}) · Peak ρ = ${c.maxRank} · Active ${c.activeRegisters}/${c.totalRegisters} · Avg ρ = ${c.avgRank.toFixed(2)}`;
    } else {
      el.cellInspector.textContent = 'Select any bucket cell in the 8×8 matrix to inspect its register rank and harmonic weight.';
    }
  }

  function renderTraceFeed() {
    el.traceCount.textContent = String(traceFeed.length);
    if (traceFeed.length === 0) {
      el.traceList.innerHTML = '<li class="trace-empty">Ingest stream payloads to inspect hashes and leading-zero runs.</li>';
      return;
    }

    el.traceList.innerHTML = traceFeed
      .map((entry) => {
        const stateClass = entry.updated ? 'is-raised' : 'is-preserved';
        const stateText = entry.updated
          ? `RAISED ${entry.previousRank} → ${entry.newRank}`
          : `PRESERVED ${entry.newRank}`;
        return `
          <li class="trace-item ${stateClass}">
            <div class="trace-top">
              <span class="trace-payload">${escapeHtml(entry.item)}</span>
              <span class="trace-badge">${stateText}</span>
            </div>
            <div class="trace-meta">
              <span>0x${entry.hashHex}</span>
              <span>Bucket #${entry.bucketIndex} · LZ=${entry.leadingZeros} · ρ=${entry.rho}</span>
            </div>
          </li>
        `;
      })
      .join('');
  }

  function renderNodeB() {
    const estB = nodeBHll.estimateCardinality();
    el.nodeBStats.textContent = `Peer Node B: ${formatNumber(estB)} est. (${formatNumber(nodeBExactSet.size)} exact)`;
    el.nodeBMergeBtn.disabled = nodeBExactSet.size === 0;
  }

  function renderAll() {
    renderStats();
    renderMatrix();
    renderTraceFeed();
    renderNodeB();
  }

  function resetEngine(newPrecision, newHashBits) {
    currentPrecision = newPrecision;
    currentHashBits = newHashBits;
    hll = new DeveloperPortfolioHyperLogLog({ precision: currentPrecision, hashBits: currentHashBits });
    nodeBHll = new DeveloperPortfolioHyperLogLog({ precision: currentPrecision, hashBits: currentHashBits });
    exactSet = new Set();
    nodeBExactSet = new Set();
    streamHistory = [];
    traceFeed = [];
    selectedCellIndex = null;
    lastFlashedCell = -1;
    renderAll();
  }

  function seedInitialStream() {
    const initialItems = [];
    const seedCount = currentPrecision <= 6 ? 36 : 160;
    for (let i = 0; i < seedCount; i++) {
      initialItems.push(`ebpf-span-${String(seqCounter++).padStart(5, '0')}`);
    }
    ingestItems(initialItems);
    setNotice(`Initialized ${hll.registerCount}-register (${currentHashBits}-bit) HyperLogLog sketch with ${seedCount} unique kernel spans.`);
  }

  el.precisionSelect.addEventListener('change', () => {
    resetEngine(Number(el.precisionSelect.value), currentHashBits);
    seedInitialStream();
  });

  el.hashBitsSelect.addEventListener('change', () => {
    resetEngine(currentPrecision, Number(el.hashBitsSelect.value));
    seedInitialStream();
  });

  el.streamForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = el.streamInput.value.trim();
    if (!raw) {
      setNotice('Enter one or more comma-separated payloads to ingest.', 'warn');
      return;
    }
    const items = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    ingestItems(items);
    el.streamInput.value = '';
    setNotice(`Ingested ${items.length} payload(s). Register updates: ${hll.registerUpdates}.`);
  });

  el.presetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const kind = chip.dataset.streamPreset;
      const gen = STREAM_PRESETS[kind];
      if (gen) {
        el.streamInput.value = gen();
        el.streamInput.focus();
      }
    });
  });

  el.burst100Btn.addEventListener('click', () => {
    const batch = [];
    for (let i = 0; i < 100; i++) {
      batch.push(`ebpf-span-${String(seqCounter++).padStart(5, '0')}`);
    }
    ingestItems(batch);
    setNotice(`Ingested +100 unique telemetry spans (exact distinct: ${formatNumber(exactSet.size)}).`);
  });

  el.burst1000Btn.addEventListener('click', () => {
    const batch = [];
    for (let i = 0; i < 1000; i++) {
      batch.push(`mesh-trace-${String(seqCounter++).padStart(6, '0')}`);
    }
    ingestItems(batch);
    setNotice(`Burst +1,000 unique mesh traces ingested into ${hll.registerCount} registers.`);
  });

  el.duplicateReplayBtn.addEventListener('click', () => {
    if (streamHistory.length === 0) {
      setNotice('Ingest at least one item before replaying duplicates.', 'warn');
      return;
    }
    const beforeEstimate = hll.estimateCardinality();
    const replay = [];
    for (let i = 0; i < 250; i++) {
      replay.push(streamHistory[i % streamHistory.length]);
    }
    ingestItems(replay);
    const afterEstimate = hll.estimateCardinality();
    setNotice(
      `Replayed 250 duplicate payloads — estimate remained invariant (${formatNumber(beforeEstimate)} → ${formatNumber(afterEstimate)}).`,
      'good'
    );
  });

  el.resetBtn.addEventListener('click', () => {
    resetEngine(currentPrecision, currentHashBits);
    setNotice(`Reset all ${hll.registerCount} register buckets to 0.`);
  });

  el.registerMatrix.addEventListener('click', (e) => {
    const cellBtn = e.target.closest('[data-cell-index]');
    if (!cellBtn) return;
    selectedCellIndex = Number(cellBtn.dataset.cellIndex);
    renderMatrix();
  });

  el.nodeBSeedBtn.addEventListener('click', () => {
    const count = 400;
    for (let i = 0; i < count; i++) {
      const id = `peer-node-b-${String(seqCounter++).padStart(6, '0')}`;
      nodeBHll.add(id);
      nodeBExactSet.add(id);
    }
    renderNodeB();
    setNotice(`Peer Node B ingested ${count} unique events. Ready to merge into local sketch.`);
  });

  el.nodeBMergeBtn.addEventListener('click', () => {
    if (nodeBExactSet.size === 0) return;
    const prevEstimate = hll.estimateCardinality();
    hll.mergeRegisters(nodeBHll);
    for (const item of nodeBExactSet) {
      exactSet.add(item);
    }
    renderAll();
    const nextEstimate = hll.estimateCardinality();
    setNotice(
      `Merged Peer Node B registers via max(R_A[i], R_B[i]): ${formatNumber(prevEstimate)} → ${formatNumber(nextEstimate)} est. (re-clicking is idempotent).`,
      'good'
    );
  });

  seedInitialStream();
}

if (typeof document !== 'undefined') {
  mountHyperLogLogShowcase();
}
