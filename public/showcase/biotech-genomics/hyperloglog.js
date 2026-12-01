/**
 * Biotech Genomics — HyperLogLog Probabilistic Distinct Element Cardinality Estimator
 *
 * Implements an in-memory HyperLogLog engine using 64-bit FNV-1a + SplitMix64
 * avalanche hashing (with optional 32-bit FNV-1a + Murmur3 finalizer mode),
 * bucket register arrays, harmonic-mean cardinality estimation with small-range
 * linear counting correction, and idempotent register merging.
 *
 * Core engine class is UI-agnostic and exported for isolated `node:test` unit
 * testing. A DOM controller at the bottom binds to `hyperloglog.html` when
 * running in a browser environment.
 */

const FNV_OFFSET_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const SPLITMIX_MUL_1 = 0xbf58476d1ce4e5b9n;
const SPLITMIX_MUL_2 = 0x94d049bb133111ebn;
const MASK_64 = 0xffffffffffffffffn;

const FNV_OFFSET_32 = 0x811c9dc5;
const FNV_PRIME_32 = 0x01000193;
const TWO_POW_32 = 4294967296;

const UTF8_ENCODER = new TextEncoder();

/**
 * Computes the standard Flajolet et al. bias-correction constant alpha_m.
 * @param {number} m Number of registers (power of 2, >= 16).
 * @returns {number}
 */
export function getAlphaM(m) {
  if (m === 16) return 0.673;
  if (m === 32) return 0.697;
  if (m === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / m);
}

/**
 * 64-bit FNV-1a hash followed by SplitMix64 bit-mixing for uniform avalanche.
 * @param {string|number|boolean|bigint} item
 * @returns {bigint} Unsigned 64-bit integer hash
 */
export function hashItem64(item) {
  const bytes = UTF8_ENCODER.encode(String(item));
  let h = FNV_OFFSET_64;

  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i]);
    h = BigInt.asUintN(64, h * FNV_PRIME_64);
  }

  // SplitMix64 finalizer ensures strong bit independence on sequential keys
  h ^= h >> 30n;
  h = BigInt.asUintN(64, h * SPLITMIX_MUL_1);
  h ^= h >> 27n;
  h = BigInt.asUintN(64, h * SPLITMIX_MUL_2);
  h ^= h >> 31n;

  return BigInt.asUintN(64, h);
}

/**
 * 32-bit FNV-1a hash followed by Murmur3 fmix32 finalizer.
 * @param {string|number|boolean|bigint} item
 * @returns {number} Unsigned 32-bit integer hash
 */
export function hashItem32(item) {
  const bytes = UTF8_ENCODER.encode(String(item));
  let h = FNV_OFFSET_32;

  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, FNV_PRIME_32) >>> 0;
  }

  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;

  return h >>> 0;
}

export class BiotechGenomicsHyperLogLog {
  /**
   * @param {number|{precision?: number, hashBits?: 32|64}} [precisionOrOptions=6]
   *   Precision `p` in [4, 16] (default 6 -> 64 registers), or options object.
   * @param {{hashBits?: 32|64}} [options={}]
   */
  constructor(precisionOrOptions = 6, options = {}) {
    let precision = 6;
    let resolvedOptions = options;

    if (typeof precisionOrOptions === 'object' && precisionOrOptions !== null) {
      precision = precisionOrOptions.precision ?? 6;
      resolvedOptions = precisionOrOptions;
    } else {
      precision = precisionOrOptions;
    }

    if (!Number.isInteger(precision) || precision < 4 || precision > 16) {
      throw new RangeError('HyperLogLog precision must be an integer between 4 and 16.');
    }

    const hashBits = resolvedOptions.hashBits ?? 64;
    if (hashBits !== 32 && hashBits !== 64) {
      throw new RangeError('hashBits must be either 32 or 64.');
    }

    this.precision = precision;
    this.hashBits = hashBits;
    this.m = 1 << precision;
    this.registerCount = this.m;
    this.alpha = getAlphaM(this.m);
    this.registers = new Uint8Array(this.m);
    this.totalProcessed = 0;
  }

  /**
   * Counts leading zero bits in a hash value.
   * - Numbers default to 32-bit unsigned width (`Math.clz32`).
   * - BigInts and hex strings default to 64-bit unsigned width.
   * - Optional `bitWidth` overrides the inspected bit width.
   *
   * @param {bigint|number|string} hash
   * @param {number} [bitWidth]
   * @returns {number}
   */
  countLeadingZeros(hash, bitWidth) {
    if (typeof hash === 'number') {
      if (!Number.isFinite(hash)) {
        throw new TypeError('Numeric hash must be finite.');
      }
      const width = bitWidth ?? 32;
      if (width === 32) {
        return Math.clz32(hash >>> 0);
      }
      const masked = BigInt.asUintN(width, BigInt(Math.trunc(hash)) & MASK_64);
      if (masked === 0n) return width;
      return width - masked.toString(2).length;
    }

    let bigHash;
    if (typeof hash === 'bigint') {
      bigHash = hash;
    } else if (typeof hash === 'string') {
      const normalized = hash.trim().startsWith('0x') ? hash.trim() : `0x${hash.trim()}`;
      bigHash = BigInt(normalized);
    } else {
      throw new TypeError('hash must be a bigint, finite number, or hex string.');
    }

    const width = bitWidth ?? 64;
    if (!Number.isInteger(width) || width < 1 || width > 64) {
      throw new RangeError('bitWidth must be an integer between 1 and 64.');
    }

    const masked = BigInt.asUintN(width, bigHash);
    if (masked === 0n) return width;
    return width - masked.toString(2).length;
  }

  /**
   * Hashes an incoming stream item and updates the target bucket register
   * with the maximum observed leading-zero rank `rho = clz + 1`.
   *
   * @param {string|number|boolean|bigint} item
   * @returns {{
   *   item: string,
   *   bucket: number,
   *   rank: number,
   *   previousRank: number,
   *   newRank: number,
   *   updated: boolean,
   *   hashHex: string
   * }}
   */
  add(item) {
    if (item === null || item === undefined) {
      throw new TypeError('Cannot add null or undefined item to HyperLogLog.');
    }

    const normalized = String(item);
    let bucket;
    let rank;
    let hashHex;

    if (this.hashBits === 64) {
      const h = hashItem64(normalized);
      const valueBits = 64 - this.precision;
      bucket = Number(h >> BigInt(valueBits));
      const valueMask = (1n << BigInt(valueBits)) - 1n;
      const remainder = h & valueMask;
      const clz = this.countLeadingZeros(remainder, valueBits);
      rank = clz + 1;
      hashHex = `0x${h.toString(16).padStart(16, '0')}`;
    } else {
      const h = hashItem32(normalized);
      const valueBits = 32 - this.precision;
      bucket = h >>> valueBits;
      const valueMask = (1 << valueBits) - 1;
      const remainder = (h & valueMask) >>> 0;
      const clz = this.countLeadingZeros(remainder, valueBits);
      rank = clz + 1;
      hashHex = `0x${h.toString(16).padStart(8, '0')}`;
    }

    const previousRank = this.registers[bucket];
    const updated = rank > previousRank;
    if (updated) {
      this.registers[bucket] = rank;
    }
    this.totalProcessed += 1;

    return {
      item: normalized,
      bucket,
      rank,
      previousRank,
      newRank: this.registers[bucket],
      updated,
      hashHex
    };
  }

  /**
   * Adds an iterable collection of items to the sketch.
   * @param {Iterable<string|number|boolean|bigint>} items
   * @returns {number} Number of items ingested
   */
  addAll(items) {
    let count = 0;
    for (const item of items) {
      this.add(item);
      count += 1;
    }
    return count;
  }

  /**
   * Computes the unrounded harmonic-mean HyperLogLog cardinality estimate,
   * applying small-range linear counting and (in 32-bit mode) large-range
   * collision correction.
   *
   * @returns {number}
   */
  estimateRawCardinality() {
    let harmonicSum = 0;
    let zeroRegisters = 0;

    for (let i = 0; i < this.m; i++) {
      const val = this.registers[i];
      if (val === 0) {
        zeroRegisters += 1;
      }
      harmonicSum += 2 ** -val;
    }

    let estimate = (this.alpha * this.m * this.m) / harmonicSum;

    // Small-range correction via Linear Counting
    if (estimate <= 2.5 * this.m && zeroRegisters > 0) {
      estimate = this.m * Math.log(this.m / zeroRegisters);
    } else if (this.hashBits === 32 && estimate > TWO_POW_32 / 30) {
      // Large-range correction for 32-bit hash space
      estimate = -TWO_POW_32 * Math.log(1 - estimate / TWO_POW_32);
    }

    return estimate;
  }

  /**
   * Computes the estimated distinct cardinality (rounded to nearest integer).
   * @returns {number}
   */
  estimateCardinality() {
    return Math.round(this.estimateRawCardinality());
  }

  /**
   * Merges another compatible HyperLogLog instance's registers into this
   * instance in-place by taking the element-wise maximum. This operation is
   * commutative, associative, and idempotent.
   *
   * @param {BiotechGenomicsHyperLogLog} otherHLL
   * @returns {BiotechGenomicsHyperLogLog}
   */
  mergeRegisters(otherHLL) {
    if (!otherHLL || !(otherHLL.registers instanceof Uint8Array)) {
      throw new TypeError('otherHLL must be a valid BiotechGenomicsHyperLogLog instance.');
    }
    if (otherHLL.registers.length !== this.m) {
      throw new RangeError(
        `Cannot merge HyperLogLog with ${otherHLL.registers.length} registers into instance with ${this.m} registers.`
      );
    }
    if (otherHLL.hashBits !== undefined && otherHLL.hashBits !== this.hashBits) {
      throw new RangeError(
        `Cannot merge ${otherHLL.hashBits}-bit HyperLogLog into ${this.hashBits}-bit instance.`
      );
    }

    for (let i = 0; i < this.m; i++) {
      if (otherHLL.registers[i] > this.registers[i]) {
        this.registers[i] = otherHLL.registers[i];
      }
    }

    return this;
  }

  /**
   * Resets all bucket registers and processed count back to zero.
   */
  reset() {
    this.registers.fill(0);
    this.totalProcessed = 0;
  }

  /**
   * Theoretical standard error (1.04 / sqrt(m)).
   * @returns {number}
   */
  getTheoreticalStandardError() {
    return 1.04 / Math.sqrt(this.m);
  }

  /**
   * Returns a shallow copy of the register array.
   * @returns {number[]}
   */
  getRegisters() {
    return Array.from(this.registers);
  }

  /**
   * Summary diagnostics for UI display and telemetry.
   * @returns {object}
   */
  getSummary() {
    let zeroRegisters = 0;
    let maxRegister = 0;

    for (let i = 0; i < this.m; i++) {
      const v = this.registers[i];
      if (v === 0) zeroRegisters += 1;
      if (v > maxRegister) maxRegister = v;
    }

    const rawEstimate = this.estimateRawCardinality();
    return {
      precision: this.precision,
      registerCount: this.m,
      hashBits: this.hashBits,
      estimatedCardinality: Math.round(rawEstimate),
      rawEstimate,
      zeroRegisters,
      activeRegisters: this.m - zeroRegisters,
      maxRegister,
      theoreticalStdError: this.getTheoreticalStandardError(),
      memoryBytes: this.registers.byteLength,
      totalProcessed: this.totalProcessed
    };
  }
}

/* ============================================================================
 * Browser UI Controller (guarded so Node unit tests import cleanly)
 * ============================================================================ */

const SAMPLE_GENOMIC_MARKERS = [
  'BRCA1:c.68_69delAG',
  'TP53:p.R175H',
  'EGFR:p.L858R',
  'KRAS:p.G12D',
  'BRAF:p.V600E',
  'PIK3CA:p.H1047R',
  'IDH1:p.R132H',
  'ALK:EML4-fusion',
  'CFTR:p.F508del',
  'APOE:rs429358',
  'MTHFR:c.677C>T',
  'CYP2D6:*4',
  'HLA-B*57:01',
  'G6PD:c.563C>T',
  'PCSK9:p.R46L',
  'KMER-ATCGGCTA',
  'KMER-GCTTAGCA',
  'KMER-TTAACCGG'
];

function formatPercent(value) {
  return `${(value * 100).toFixed(2)}%`;
}

function getIntensityTier(rank) {
  if (rank === 0) return 0;
  if (rank <= 2) return 1;
  if (rank <= 4) return 2;
  if (rank <= 6) return 3;
  if (rank <= 9) return 4;
  return 5;
}

function generateSyntheticStream(count, duplicateRate = 0.35, prefix = 'KMER') {
  const uniqueTarget = Math.max(1, Math.round(count * (1 - duplicateRate)));
  const bases = ['A', 'C', 'G', 'T'];
  const uniquePool = [];

  for (let i = 0; i < uniqueTarget; i++) {
    let seq = '';
    let n = i + 104729;
    for (let k = 0; k < 10; k++) {
      seq += bases[n % 4];
      n = Math.floor(n / 4) + k * 7;
    }
    uniquePool.push(`${prefix}-${String(i + 1).padStart(5, '0')}-${seq}`);
  }

  const stream = [];
  for (let i = 0; i < count; i++) {
    const idx = i < uniquePool.length ? i : (i * 2654435761) % uniquePool.length;
    stream.push(uniquePool[idx]);
  }
  return stream;
}

export function initHyperLogLogLab() {
  const root = document.querySelector('[data-hll-lab]');
  if (!root) return;

  const hll = new BiotechGenomicsHyperLogLog(6, { hashBits: 64 });
  const exactSet = new Set();
  const recentEvents = [];
  let lastUpdatedBuckets = new Set();

  const els = {
    streamInput: document.getElementById('stream-input'),
    ingestSingleBtn: document.getElementById('ingest-single-btn'),
    ingestBatchBtn: document.getElementById('ingest-batch-btn'),
    sim250Btn: document.getElementById('sim-250-btn'),
    sim2500Btn: document.getElementById('sim-2500-btn'),
    mergeNodeBtn: document.getElementById('merge-node-btn'),
    resetBtn: document.getElementById('reset-btn'),
    estimatedCountVal: document.getElementById('estimated-count-val'),
    exactCountVal: document.getElementById('exact-count-val'),
    errorMarginVal: document.getElementById('error-margin-val'),
    theoreticalBoundVal: document.getElementById('theoretical-bound-val'),
    memorySavedVal: document.getElementById('memory-saved-val'),
    processedEventsVal: document.getElementById('processed-events-val'),
    comparisonBadge: document.getElementById('comparison-badge'),
    activeBucketsLabel: document.getElementById('active-buckets-label'),
    registerGrid: document.getElementById('register-grid'),
    ingestionLogBody: document.getElementById('ingestion-log-body'),
    statusLine: document.getElementById('status-line')
  };

  function setStatus(message) {
    if (els.statusLine) {
      els.statusLine.textContent = message;
    }
  }

  function recordEvent(result) {
    recentEvents.unshift(result);
    if (recentEvents.length > 14) {
      recentEvents.length = 14;
    }
  }

  function renderStats() {
    const summary = hll.getSummary();
    const exact = exactSet.size;
    const est = summary.estimatedCardinality;
    const absDiff = Math.abs(est - exact);
    const relError = exact === 0 ? 0 : absDiff / exact;
    const theoreticalSE = summary.theoreticalStdError;

    if (els.estimatedCountVal) els.estimatedCountVal.textContent = est.toLocaleString();
    if (els.exactCountVal) els.exactCountVal.textContent = exact.toLocaleString();
    if (els.errorMarginVal) {
      els.errorMarginVal.textContent = exact === 0 ? '0.00%' : `±${formatPercent(relError)}`;
    }
    if (els.theoreticalBoundVal) {
      els.theoreticalBoundVal.textContent = `σ = ±${formatPercent(theoreticalSE)} (m=${summary.registerCount})`;
    }
    if (els.memorySavedVal) {
      const exactBytes = exact * 32;
      els.memorySavedVal.textContent = `${summary.memoryBytes} B`;
      els.memorySavedVal.title = `HLL uses ${summary.memoryBytes} bytes vs ~${exactBytes.toLocaleString()} bytes for an exact string Set`;
    }
    if (els.processedEventsVal) {
      els.processedEventsVal.textContent = `${summary.totalProcessed.toLocaleString()} events`;
    }
    if (els.activeBucketsLabel) {
      els.activeBucketsLabel.textContent = `${summary.activeRegisters} / ${summary.registerCount} active · max ρ=${summary.maxRegister}`;
    }

    if (els.comparisonBadge) {
      const badgeValue = els.comparisonBadge.querySelector('.badge-readout');
      const badgeStatus = els.comparisonBadge.querySelector('.badge-status');

      if (badgeValue) {
        badgeValue.textContent = `EST ${est.toLocaleString()} vs EXACT ${exact.toLocaleString()}`;
      }

      els.comparisonBadge.classList.remove('badge-nominal', 'badge-warn', 'badge-idle');
      if (exact === 0) {
        els.comparisonBadge.classList.add('badge-idle');
        if (badgeStatus) badgeStatus.textContent = 'AWAITING STREAM';
      } else if (relError <= theoreticalSE) {
        els.comparisonBadge.classList.add('badge-nominal');
        if (badgeStatus) badgeStatus.textContent = `WITHIN 1σ (${formatPercent(relError)})`;
      } else if (relError <= theoreticalSE * 2) {
        els.comparisonBadge.classList.add('badge-nominal');
        if (badgeStatus) badgeStatus.textContent = `WITHIN 2σ (${formatPercent(relError)})`;
      } else {
        els.comparisonBadge.classList.add('badge-warn');
        if (badgeStatus) badgeStatus.textContent = `VARIANCE ${formatPercent(relError)}`;
      }
    }
  }

  function renderRegisterGrid() {
    if (!els.registerGrid) return;
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < hll.registers.length; i++) {
      const rank = hll.registers[i];
      const tier = getIntensityTier(rank);
      const cell = document.createElement('div');
      cell.className = `register-cell tier-${tier}${lastUpdatedBuckets.has(i) ? ' is-updated' : ''}`;
      cell.setAttribute('role', 'gridcell');
      cell.title = `Register R${String(i).padStart(2, '0')}: max leading-zero rank ρ = ${rank}`;

      const indexSpan = document.createElement('span');
      indexSpan.className = 'reg-idx';
      indexSpan.textContent = `R${String(i).padStart(2, '0')}`;

      const valSpan = document.createElement('strong');
      valSpan.className = 'reg-val';
      valSpan.textContent = String(rank);

      cell.append(indexSpan, valSpan);
      fragment.appendChild(cell);
    }

    els.registerGrid.replaceChildren(fragment);
  }

  function renderLog() {
    if (!els.ingestionLogBody) return;

    if (recentEvents.length === 0) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 5;
      cell.className = 'empty-log-msg';
      cell.textContent = 'No genomic stream elements ingested yet. Enter markers or run a simulation above.';
      row.appendChild(cell);
      els.ingestionLogBody.replaceChildren(row);
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const ev of recentEvents) {
      const row = document.createElement('tr');

      const tdItem = document.createElement('td');
      tdItem.className = 'mono-cell';
      tdItem.textContent = ev.item;

      const tdHash = document.createElement('td');
      tdHash.className = 'mono-cell hash-cell';
      tdHash.textContent = ev.hashHex;

      const tdBucket = document.createElement('td');
      tdBucket.className = 'mono-cell';
      tdBucket.textContent = `R${String(ev.bucket).padStart(2, '0')}`;

      const tdRank = document.createElement('td');
      tdRank.className = 'mono-cell';
      tdRank.textContent = `ρ=${ev.rank}`;

      const tdDelta = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = ev.updated ? 'delta-pill delta-up' : 'delta-pill delta-hold';
      pill.textContent = ev.updated ? `MAX ${ev.previousRank}→${ev.newRank}` : `KEPT ${ev.newRank}`;
      tdDelta.appendChild(pill);

      row.append(tdItem, tdHash, tdBucket, tdRank, tdDelta);
      fragment.appendChild(row);
    }

    els.ingestionLogBody.replaceChildren(fragment);
  }

  function renderAll() {
    renderStats();
    renderRegisterGrid();
    renderLog();
  }

  function ingestItems(items) {
    lastUpdatedBuckets = new Set();
    let updatesCount = 0;

    for (const raw of items) {
      const token = raw.trim();
      if (!token) continue;
      exactSet.add(token);
      const result = hll.add(token);
      if (result.updated) {
        lastUpdatedBuckets.add(result.bucket);
        updatesCount += 1;
      }
      recordEvent(result);
    }

    renderAll();
    return updatesCount;
  }

  els.ingestSingleBtn?.addEventListener('click', () => {
    const raw = els.streamInput?.value.trim() ?? '';
    if (!raw) {
      setStatus('Enter a genomic marker or k-mer sequence before ingesting.');
      return;
    }
    const updates = ingestItems([raw]);
    setStatus(`Ingested "${raw}" (${updates ? 'register maximum increased' : 'existing register max preserved'}).`);
  });

  els.ingestBatchBtn?.addEventListener('click', () => {
    const raw = els.streamInput?.value ?? '';
    const tokens = raw
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    if (tokens.length === 0) {
      setStatus('Provide comma, space, or newline-separated genomic elements to ingest as a batch.');
      return;
    }

    const updates = ingestItems(tokens);
    setStatus(`Ingested ${tokens.length} stream tokens; ${updates} bucket register(s) updated.`);
  });

  els.sim250Btn?.addEventListener('click', () => {
    const stream = generateSyntheticStream(250, 0.35, 'BRCA-KMER');
    const updates = ingestItems(stream);
    setStatus(`Simulated 250 DNA k-mers (~35% duplicates); ${updates} register maxima raised.`);
  });

  els.sim2500Btn?.addEventListener('click', () => {
    const stream = generateSyntheticStream(2500, 0.4, 'RNASEQ');
    const updates = ingestItems(stream);
    setStatus(`Simulated 2,500 RNA-Seq reads (~40% duplicates); ${updates} register maxima raised.`);
  });

  els.mergeNodeBtn?.addEventListener('click', () => {
    const secondary = new BiotechGenomicsHyperLogLog(6, { hashBits: 64 });
    const remoteStream = generateSyntheticStream(400, 0.25, 'NODE2-METAGENOME');
    for (const item of remoteStream) {
      exactSet.add(item);
      secondary.add(item);
    }

    const before = hll.getRegisters();
    hll.mergeRegisters(secondary);
    lastUpdatedBuckets = new Set();
    for (let i = 0; i < hll.registers.length; i++) {
      if (hll.registers[i] > before[i]) {
        lastUpdatedBuckets.add(i);
      }
    }

    hll.totalProcessed += remoteStream.length;
    renderAll();
    setStatus(
      `Merged remote sequencer node (400 metagenomic reads); ${lastUpdatedBuckets.size} local registers elevated.`
    );
  });

  els.resetBtn?.addEventListener('click', () => {
    hll.reset();
    exactSet.clear();
    recentEvents.length = 0;
    lastUpdatedBuckets.clear();
    renderAll();
    setStatus('HyperLogLog registers cleared to 0.');
  });

  if (els.streamInput && !els.streamInput.value) {
    els.streamInput.value = SAMPLE_GENOMIC_MARKERS.slice(0, 6).join(', ');
  }

  ingestItems(SAMPLE_GENOMIC_MARKERS);
  setStatus('Seeded 18 initial genomic markers across 64 registers (64-bit FNV-1a + SplitMix64).');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHyperLogLogLab);
  } else {
    initHyperLogLogLab();
  }
}
