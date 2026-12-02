/**
 * Culinary Bistro — HyperLogLog Probabilistic Cardinality Estimator
 *
 * Implements an in-memory HyperLogLog distinct element estimator using
 * 64-bit FNV-1a + SplitMix64 (and optional 32-bit folded) hashing, configurable
 * register precision p (m = 2^p registers), harmonic mean estimation with
 * Flajolet alpha_m bias correction, linear counting for small cardinalities,
 * and lattice-join register merging.
 *
 * The DOM showcase controller only mounts in a browser context so the core
 * estimator stays 100% testable under `node:test`.
 */

const MASK_64 = 0xffffffffffffffffn;
const FNV_OFFSET_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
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
 * using 64-bit FNV-1a byte ingestion followed by Stafford's Mix13 SplitMix64 finalizer.
 * @param {unknown} item
 * @returns {bigint}
 */
export function hash64(item) {
  const canonical = serializeStreamItem(item);
  const bytes = TEXT_ENCODER.encode(canonical);

  let h = FNV_OFFSET_64;
  for (let i = 0; i < bytes.length; i += 1) {
    h ^= BigInt(bytes[i]);
    h = (h * FNV_PRIME_64) & MASK_64;
  }

  // Mix byte length to prevent trailing-zero length collisions before avalanche
  h ^= BigInt(bytes.length + 1);
  h = (h * FNV_PRIME_64) & MASK_64;

  // SplitMix64 (Stafford Mix13) bijective 64-bit avalanche finalizer
  h ^= h >> 30n;
  h = (h * 0xbf58476d1ce4e5b9n) & MASK_64;
  h ^= h >> 27n;
  h = (h * 0x94d049bb133111ebn) & MASK_64;
  h ^= h >> 31n;

  return h & MASK_64;
}

/**
 * Compute a 32-bit unsigned hash by XOR-folding the upper and lower 32 bits of hash64.
 * @param {unknown} item
 * @returns {number}
 */
export function hash32(item) {
  const h = hash64(item);
  const hi = Number((h >> 32n) & 0xffffffffn);
  const lo = Number(h & 0xffffffffn);
  return (hi ^ lo) >>> 0;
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
 * In-memory HyperLogLog distinct element cardinality estimator for Culinary Bistro.
 */
export class CulinaryBistroHyperLogLog {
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
    let precision = DEFAULT_PRECISION;
    let hashBits = DEFAULT_HASH_BITS;

    if (typeof precisionOrOptions === 'object' && precisionOrOptions !== null) {
      precision = precisionOrOptions.precision ?? DEFAULT_PRECISION;
      hashBits = precisionOrOptions.hashBits ?? DEFAULT_HASH_BITS;
    } else if (precisionOrOptions !== undefined) {
      precision = precisionOrOptions;
    }

    if (!Number.isInteger(precision) || precision < MIN_PRECISION || precision > MAX_PRECISION) {
      throw new RangeError(
        `Precision must be an integer between ${MIN_PRECISION} and ${MAX_PRECISION} (received ${precision}).`
      );
    }

    if (hashBits !== 32 && hashBits !== 64) {
      throw new RangeError(`hashBits must be 32 or 64 (received ${hashBits}).`);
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
   * Hash an item and update its target bucket register with max(current, rho).
   * @param {unknown} item
   * @returns {CulinaryBistroHyperLogLog}
   */
  add(item) {
    const remainderBits = this.#hashBits - this.#precision;
    let bucketIndex;
    let leadingZeros;
    let hashHex;

    if (this.#hashBits === 64) {
      const hash = hash64(item);
      bucketIndex = Number(hash >> BigInt(remainderBits));
      const remainderMask = (1n << BigInt(remainderBits)) - 1n;
      const remainder = hash & remainderMask;
      leadingZeros = this.countLeadingZeros(remainder, remainderBits);
      hashHex = hash.toString(16).padStart(16, '0');
    } else {
      const hash = hash32(item);
      bucketIndex = hash >>> remainderBits;
      const remainderMask = ((1 << remainderBits) - 1) >>> 0;
      const remainder = (hash & remainderMask) >>> 0;
      leadingZeros = this.countLeadingZeros(remainder, remainderBits);
      hashHex = hash.toString(16).padStart(8, '0');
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

    for (let i = 0; i < m; i += 1) {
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
      const twoPowHash = 2 ** this.#hashBits;
      if (rawEstimate > twoPowHash / 30) {
        corrected = -twoPowHash * Math.log(1 - rawEstimate / twoPowHash);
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
   * Guarantees commutativity, associativity, and idempotency on register state.
   * @param {CulinaryBistroHyperLogLog} otherHLL
   * @returns {CulinaryBistroHyperLogLog}
   */
  mergeRegisters(otherHLL) {
    if (!(otherHLL instanceof CulinaryBistroHyperLogLog)) {
      throw new TypeError('otherHLL must be an instance of CulinaryBistroHyperLogLog.');
    }
    if (otherHLL.precision !== this.#precision) {
      throw new RangeError(
        `Cannot merge HyperLogLog sketches with mismatched precision (${this.#precision} vs ${otherHLL.precision}).`
      );
    }
    if (otherHLL.hashBits !== this.#hashBits) {
      throw new RangeError(
        `Cannot merge HyperLogLog sketches with mismatched hash width (${this.#hashBits}-bit vs ${otherHLL.hashBits}-bit).`
      );
    }
    if (otherHLL === this) {
      return this;
    }

    const otherRegisters = otherHLL.getRegisters();
    for (let i = 0; i < this.#registerCount; i += 1) {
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

    for (let c = 0; c < effectiveCells; c += 1) {
      const start = Math.floor(c * groupSize);
      const end = Math.floor((c + 1) * groupSize);
      let maxRank = 0;
      let sumRank = 0;
      let activeRegisters = 0;

      for (let r = start; r < end; r += 1) {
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
 * Interactive Culinary Bistro HyperLogLog Showcase UI
 * ============================================================================ */

const BISTRO_PRESETS = Object.freeze({
  reservation: () => {
    const num = Math.floor(1000 + Math.random() * 9000);
    const room = ['SALON', 'TERRACE', 'CHEF-TBL', 'CELLAR'][Math.floor(Math.random() * 4)];
    return `RES-${room}-${num}`;
  },
  sommelier: () => {
    const vintages = ['BORDEAUX-18', 'CHABLIS-21', 'BAROLO-17', 'MEURSAULT-20', 'SANCERRE-22'];
    const pick = vintages[Math.floor(Math.random() * vintages.length)];
    const tag = Math.random().toString(36).slice(2, 6).toUpperCase();
    return `POUR-${pick}-${tag}`;
  },
  ticket: () => {
    const tbl = String(Math.floor(1 + Math.random() * 28)).padStart(2, '0');
    const seq = Math.floor(100 + Math.random() * 900);
    return `CHK-T${tbl}-${seq}`;
  },
  loyalty: () => {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    return `LUMIERE-VIP-${code}`;
  },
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
    precisionSelect: document.getElementById('precisionSelect'),
    hashBitsSelect: document.getElementById('hashBitsSelect'),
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
    stationBSeedBtn: document.getElementById('stationBSeedBtn'),
    stationBMergeBtn: document.getElementById('stationBMergeBtn'),
    stationBStats: document.getElementById('stationBStats'),
    statusNotice: document.getElementById('statusNotice'),
  };

  let currentPrecision = Number(el.precisionSelect.value) || DEFAULT_PRECISION;
  let currentHashBits = Number(el.hashBitsSelect.value) === 32 ? 32 : 64;
  let hll = new CulinaryBistroHyperLogLog({ precision: currentPrecision, hashBits: currentHashBits });
  let stationBHll = new CulinaryBistroHyperLogLog({ precision: currentPrecision, hashBits: currentHashBits });
  let exactSet = new Set();
  let stationBExactSet = new Set();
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
          : details.regime === 'large-range'
            ? `Large-range correction (α = ${details.alpha.toFixed(4)})`
            : `Harmonic mean (α = ${details.alpha.toFixed(4)})`;

    el.statExact.textContent = formatNumber(exact);
    el.statIngested.textContent = `${formatNumber(hll.totalIngested)} total dining events`;

    const sign = relErrorPct > 0 ? '+' : '';
    el.statError.textContent = exact === 0 ? '0.00%' : `${sign}${relErrorPct.toFixed(2)}%`;
    el.statError.dataset.status = absErrorPct <= 5 ? 'good' : absErrorPct <= stdErrorPct * 2 ? 'warn' : 'high';
    el.statBound.textContent = `Theoretical σ = ±${stdErrorPct.toFixed(2)}% (${hll.hashBits}-bit)`;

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
      ? `p = 6 · 64 Registers (1:1 Cell Mapping) · ${hll.hashBits}-bit hash`
      : `p = ${hll.precision} · ${formatNumber(hll.registerCount)} Registers Folded to 64 Bucket Cells · ${hll.hashBits}-bit hash`;

    el.registerMatrix.innerHTML = cells
      .map((cell) => {
        const tier = getRankIntensityTier(cell.maxRank);
        const isSelected = selectedCellIndex === cell.cellIndex;
        const isFlashed = lastFlashedCell === cell.cellIndex;
        const label = isOneToOne
          ? `R${String(cell.cellIndex).padStart(2, '0')}`
          : `B${String(cell.cellIndex).padStart(2, '0')}`;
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
        ? `Register R${String(c.cellIndex).padStart(2, '0')} · Max Leading-Zeros Rank ρ = ${c.maxRank} · Harmonic weight 2^(-ρ) = ${harmonicTerm}`
        : `Bucket Group B${String(c.cellIndex).padStart(2, '0')} (Registers ${c.startRegister}–${c.endRegister}) · Peak ρ = ${c.maxRank} · Active ${c.activeRegisters}/${c.totalRegisters} · Avg ρ = ${c.avgRank.toFixed(2)}`;
    } else {
      el.cellInspector.textContent =
        'Select any bucket cell in the 8×8 matrix to inspect its register rank and harmonic weight.';
    }
  }

  function renderTraceFeed() {
    el.traceCount.textContent = String(traceFeed.length);
    if (traceFeed.length === 0) {
      el.traceList.innerHTML =
        '<li class="trace-empty">Ingest dining tokens to inspect 32/64-bit hashes and leading-zero runs.</li>';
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
              <span>0x${entry.hashHex} (${entry.hashBits}b)</span>
              <span>Bucket #${entry.bucketIndex} · LZ=${entry.leadingZeros} · ρ=${entry.rho}</span>
            </div>
          </li>
        `;
      })
      .join('');
  }

  function renderStationB() {
    const estB = stationBHll.estimateCardinality();
    el.stationBStats.textContent = `Cellar Station: ${formatNumber(estB)} est. (${formatNumber(stationBExactSet.size)} exact)`;
    el.stationBMergeBtn.disabled = stationBExactSet.size === 0;
  }

  function renderAll() {
    renderStats();
    renderMatrix();
    renderTraceFeed();
    renderStationB();
  }

  function resetWithConfig(newPrecision, newHashBits) {
    currentPrecision = newPrecision;
    currentHashBits = newHashBits;
    hll = new CulinaryBistroHyperLogLog({ precision: currentPrecision, hashBits: currentHashBits });
    stationBHll = new CulinaryBistroHyperLogLog({ precision: currentPrecision, hashBits: currentHashBits });
    exactSet = new Set();
    stationBExactSet = new Set();
    streamHistory = [];
    traceFeed = [];
    selectedCellIndex = null;
    lastFlashedCell = -1;
    renderAll();
  }

  function seedInitialStream() {
    const initialItems = [];
    const seedCount = currentPrecision <= 6 ? 36 : 160;
    for (let i = 0; i < seedCount; i += 1) {
      initialItems.push(`GUEST-DINE-${String(seqCounter).padStart(5, '0')}`);
      seqCounter += 1;
    }
    ingestItems(initialItems);
    setNotice(
      `Initialized ${hll.registerCount}-register (${hll.hashBits}-bit) sketch with ${seedCount} unique dining events.`
    );
  }

  el.precisionSelect.addEventListener('change', () => {
    const nextP = Number(el.precisionSelect.value);
    resetWithConfig(nextP, currentHashBits);
    seedInitialStream();
  });

  el.hashBitsSelect.addEventListener('change', () => {
    const nextBits = Number(el.hashBitsSelect.value) === 32 ? 32 : 64;
    resetWithConfig(currentPrecision, nextBits);
    seedInitialStream();
  });

  el.streamForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = el.streamInput.value.trim();
    if (!raw) {
      setNotice('Enter one or more comma-separated dining identifiers to ingest.', 'warn');
      return;
    }
    const items = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    ingestItems(items);
    el.streamInput.value = '';
    setNotice(`Ingested ${items.length} identifier(s). Register updates: ${hll.registerUpdates}.`);
  });

  el.presetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const kind = chip.dataset.streamPreset;
      const gen = BISTRO_PRESETS[kind];
      if (gen) {
        el.streamInput.value = gen();
        el.streamInput.focus();
      }
    });
  });

  el.burst100Btn.addEventListener('click', () => {
    const batch = [];
    for (let i = 0; i < 100; i += 1) {
      batch.push(`RES-SALON-${String(seqCounter).padStart(5, '0')}`);
      seqCounter += 1;
    }
    ingestItems(batch);
    setNotice(`Ingested +100 unique reservations (exact distinct: ${formatNumber(exactSet.size)}).`);
  });

  el.burst1000Btn.addEventListener('click', () => {
    const batch = [];
    for (let i = 0; i < 1000; i += 1) {
      batch.push(`CHK-TASTING-${String(seqCounter).padStart(6, '0')}`);
      seqCounter += 1;
    }
    ingestItems(batch);
    setNotice(`Burst +1,000 unique tasting tickets ingested into ${hll.registerCount} registers.`);
  });

  el.duplicateReplayBtn.addEventListener('click', () => {
    if (streamHistory.length === 0) {
      setNotice('Ingest at least one item before replaying duplicates.', 'warn');
      return;
    }
    const beforeEstimate = hll.estimateCardinality();
    const replay = [];
    for (let i = 0; i < 250; i += 1) {
      replay.push(streamHistory[i % streamHistory.length]);
    }
    ingestItems(replay);
    const afterEstimate = hll.estimateCardinality();
    setNotice(
      `Replayed 250 duplicate orders — estimate remained invariant (${formatNumber(beforeEstimate)} → ${formatNumber(afterEstimate)}).`,
      'good'
    );
  });

  el.resetBtn.addEventListener('click', () => {
    resetWithConfig(currentPrecision, currentHashBits);
    setNotice(`Reset all ${hll.registerCount} register buckets to 0.`);
  });

  el.registerMatrix.addEventListener('click', (e) => {
    const cellBtn = e.target.closest('[data-cell-index]');
    if (!cellBtn) return;
    selectedCellIndex = Number(cellBtn.dataset.cellIndex);
    renderMatrix();
  });

  el.stationBSeedBtn.addEventListener('click', () => {
    const count = 400;
    for (let i = 0; i < count; i += 1) {
      const id = `CELLAR-BAR-${String(seqCounter).padStart(6, '0')}`;
      seqCounter += 1;
      stationBHll.add(id);
      stationBExactSet.add(id);
    }
    renderStationB();
    setNotice(`Cellar Station ingested ${count} unique pours. Ready to merge into Main Dining Room.`);
  });

  el.stationBMergeBtn.addEventListener('click', () => {
    if (stationBExactSet.size === 0) return;
    const prevEstimate = hll.estimateCardinality();
    hll.mergeRegisters(stationBHll);
    for (const item of stationBExactSet) {
      exactSet.add(item);
    }
    renderAll();
    const nextEstimate = hll.estimateCardinality();
    setNotice(
      `Merged Cellar registers via max(R_A[i], R_B[i]): ${formatNumber(prevEstimate)} → ${formatNumber(nextEstimate)} est. (re-clicking is idempotent).`,
      'good'
    );
  });

  seedInitialStream();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountHyperLogLogShowcase, { once: true });
  } else {
    mountHyperLogLogShowcase();
  }
}
