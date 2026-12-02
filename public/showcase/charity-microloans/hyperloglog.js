/**
 * Charity Microloans (MICRO-IMPACT) — HyperLogLog Distinct Element Cardinality Estimator
 * Issue #4747 — NSoC '26 Level 3 Modular Showcase
 *
 * Implements an in-memory 64-bit / 32-bit HyperLogLog probabilistic cardinality
 * estimator using FNV-1a + SplitMix64 hashing, register maximum preservation,
 * Linear Counting small-range bias correction, and idempotent register merging.
 */

const MASK_64 = 0xffffffffffffffffn;
const FNV_OFFSET_BASIS_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const SPLITMIX_MUL_1 = 0xbf58476d1ce4e5b9n;
const SPLITMIX_MUL_2 = 0x94d049bb133111ebn;
const TEXT_ENCODER = new TextEncoder();

/**
 * Compute the HyperLogLog bias-correction constant alpha_m for m registers.
 * @param {number} m - Register count (power of two, >= 16).
 * @returns {number}
 */
function computeAlpha(m) {
  if (m === 16) return 0.673;
  if (m === 32) return 0.697;
  if (m === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / m);
}

/**
 * Normalize an arbitrary JS value into a deterministic canonical string.
 * @param {unknown} item
 * @returns {string}
 */
function serializeItem(item) {
  if (item === null) return 'null:null';
  const kind = typeof item;
  if (kind === 'string') return `str:${item}`;
  if (kind === 'number') {
    if (Number.isNaN(item)) return 'num:NaN';
    return `num:${Object.is(item, -0) ? '0' : String(item)}`;
  }
  if (kind === 'boolean' || kind === 'bigint' || kind === 'undefined') {
    return `${kind}:${String(item)}`;
  }
  try {
    return `obj:${JSON.stringify(item)}`;
  } catch {
    return `obj:${String(item)}`;
  }
}

export class CharityMicroloansHyperLogLog {
  /**
   * @param {number | { precision?: number }} [precisionOrOptions=12]
   *   Precision p in [4, 16]. Register count m = 2^p.
   *   Default p = 12 (4096 registers, ~1.625% standard error).
   *   Use p = 6 for 64-register matrix mode.
   */
  constructor(precisionOrOptions = 12) {
    const rawPrecision =
      typeof precisionOrOptions === 'object' && precisionOrOptions !== null
        ? (precisionOrOptions.precision ?? 12)
        : precisionOrOptions;

    if (!Number.isInteger(rawPrecision) || rawPrecision < 4 || rawPrecision > 16) {
      throw new RangeError(
        `HyperLogLog precision must be an integer between 4 and 16 (received ${rawPrecision}).`
      );
    }

    this.precision = rawPrecision;
    this.registerCount = 1 << this.precision;
    this.registers = new Uint8Array(this.registerCount);
    this.alpha = computeAlpha(this.registerCount);
    this.totalEvents = 0;
  }

  /**
   * Compute a 64-bit unsigned hash (BigInt in [0, 2^64 - 1]) using
   * FNV-1a 64-bit followed by Stafford's SplitMix64 avalanche finalizer.
   * @param {unknown} item
   * @returns {bigint}
   */
  hash64(item) {
    const bytes = TEXT_ENCODER.encode(serializeItem(item));
    let h = FNV_OFFSET_BASIS_64;

    for (let i = 0; i < bytes.length; i++) {
      h ^= BigInt(bytes[i]);
      h = (h * FNV_PRIME_64) & MASK_64;
    }

    h ^= BigInt(bytes.length);
    h ^= h >> 30n;
    h = (h * SPLITMIX_MUL_1) & MASK_64;
    h ^= h >> 27n;
    h = (h * SPLITMIX_MUL_2) & MASK_64;
    h ^= h >> 31n;

    return h & MASK_64;
  }

  /**
   * Compute an unsigned 32-bit hash from the upper 32 bits of the 64-bit hash.
   * @param {unknown} item
   * @returns {number}
   */
  hash32(item) {
    return Number((this.hash64(item) >> 32n) & 0xffffffffn) >>> 0;
  }

  /**
   * Count leading zero bits in a 64-bit BigInt or 32-bit unsigned integer.
   * @param {bigint | number} hash
   * @returns {number}
   */
  countLeadingZeros(hash) {
    if (typeof hash === 'bigint') {
      if (hash < 0n || hash > MASK_64) {
        throw new RangeError('64-bit BigInt hash must be in [0, 2^64 - 1].');
      }
      if (hash === 0n) return 64;
      const hi = Number((hash >> 32n) & 0xffffffffn) >>> 0;
      if (hi !== 0) {
        return Math.clz32(hi);
      }
      const lo = Number(hash & 0xffffffffn) >>> 0;
      return 32 + Math.clz32(lo);
    }

    if (typeof hash === 'number') {
      if (!Number.isInteger(hash) || hash < 0 || hash > 0xffffffff) {
        throw new RangeError('32-bit number hash must be an integer in [0, 2^32 - 1].');
      }
      return Math.clz32(hash >>> 0);
    }

    throw new TypeError('Hash input must be a 64-bit BigInt or 32-bit unsigned integer.');
  }

  /**
   * Hash and ingest an element from the stream into its target bucket register.
   * Preserves the maximum observed rank (leading zeros + 1) per bucket.
   * @param {unknown} item
   * @returns {{ bucketIndex: number, leadingZeros: number, rho: number, registerValue: number, hash: bigint }}
   */
  add(item) {
    const hash = this.hash64(item);
    const remainingBits = 64 - this.precision;
    const bucketIndex = Number(hash >> BigInt(remainingBits));
    const suffix = (hash << BigInt(this.precision)) & MASK_64;
    const leadingZeros = Math.min(this.countLeadingZeros(suffix), remainingBits);
    const rho = leadingZeros + 1;

    if (rho > this.registers[bucketIndex]) {
      this.registers[bucketIndex] = rho;
    }

    this.totalEvents += 1;

    return {
      bucketIndex,
      leadingZeros,
      rho,
      registerValue: this.registers[bucketIndex],
      hash
    };
  }

  /**
   * Compute the raw harmonic-mean HyperLogLog estimate before range correction.
   * @returns {number}
   */
  estimateRawCardinality() {
    let harmonicSum = 0;
    for (let i = 0; i < this.registerCount; i++) {
      harmonicSum += Math.pow(2, -this.registers[i]);
    }
    return (this.alpha * this.registerCount * this.registerCount) / harmonicSum;
  }

  /**
   * Estimate distinct element cardinality using harmonic mean with Linear Counting
   * small-range bias correction.
   * @returns {number}
   */
  estimateCardinality() {
    let harmonicSum = 0;
    let zeroRegisters = 0;

    for (let i = 0; i < this.registerCount; i++) {
      const reg = this.registers[i];
      if (reg === 0) zeroRegisters += 1;
      harmonicSum += Math.pow(2, -reg);
    }

    if (zeroRegisters === this.registerCount) {
      return 0;
    }

    const rawEstimate = (this.alpha * this.registerCount * this.registerCount) / harmonicSum;

    if (rawEstimate <= 2.5 * this.registerCount && zeroRegisters > 0) {
      return Math.round(this.registerCount * Math.log(this.registerCount / zeroRegisters));
    }

    return Math.round(rawEstimate);
  }

  /**
   * Idempotently merge registers from another HyperLogLog instance of identical precision
   * via element-wise maximum preservation.
   * @param {CharityMicroloansHyperLogLog} otherHLL
   * @returns {CharityMicroloansHyperLogLog}
   */
  mergeRegisters(otherHLL) {
    if (!otherHLL || typeof otherHLL !== 'object' || !otherHLL.registers) {
      throw new TypeError('mergeRegisters requires a valid HyperLogLog instance.');
    }
    if (
      otherHLL.precision !== this.precision ||
      otherHLL.registers.length !== this.registerCount
    ) {
      throw new RangeError(
        `Precision mismatch: cannot merge p=${otherHLL.precision ?? 'unknown'} (${otherHLL.registers.length}) into p=${this.precision} (${this.registerCount}).`
      );
    }

    for (let i = 0; i < this.registerCount; i++) {
      const incoming = otherHLL.registers[i];
      if (incoming > this.registers[i]) {
        this.registers[i] = incoming;
      }
    }

    return this;
  }

  /**
   * Reset all register buckets and stream counters.
   */
  reset() {
    this.registers.fill(0);
    this.totalEvents = 0;
  }

  /**
   * Return summary diagnostics for telemetry UI and assertions.
   */
  getStats() {
    let nonZeroRegisters = 0;
    let maxRegister = 0;

    for (let i = 0; i < this.registerCount; i++) {
      const val = this.registers[i];
      if (val > 0) nonZeroRegisters += 1;
      if (val > maxRegister) maxRegister = val;
    }

    const theoreticalErrorPercent = (1.04 / Math.sqrt(this.registerCount)) * 100;

    return {
      estimate: this.estimateCardinality(),
      precision: this.precision,
      registerCount: this.registerCount,
      nonZeroRegisters,
      zeroRegisters: this.registerCount - nonZeroRegisters,
      maxRegister,
      theoreticalErrorPercent: Number(theoreticalErrorPercent.toFixed(2)),
      memoryBytes: this.registers.byteLength,
      totalEvents: this.totalEvents
    };
  }
}

// Browser UI Controller
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const STREAM_PRESETS = [
      'LENDER-KENYA-402',
      'LOAN-TRANCHE-88',
      'REPAY-TX-1920',
      'BORROWER-PERU-715',
      'MICRO-POOL-INDIA-19',
      'ESCROW-DISBURSE-044'
    ];

    let precision = 6;
    let hll = new CharityMicroloansHyperLogLog(precision);
    const exactSet = new Set();
    let lastBucketIndex = -1;
    let syntheticSeq = 0;

    const precisionSelect = document.getElementById('precisionSelect');
    const streamForm = document.getElementById('streamForm');
    const streamInput = document.getElementById('streamInput');
    const btnInject100 = document.getElementById('btnInject100');
    const btnInject1000 = document.getElementById('btnInject1000');
    const btnInjectDupes = document.getElementById('btnInjectDupes');
    const btnMergeReplica = document.getElementById('btnMergeReplica');
    const btnReset = document.getElementById('btnReset');

    const estimatedCountEl = document.getElementById('estimatedCount');
    const exactCountEl = document.getElementById('exactCount');
    const comparisonBadgeEl = document.getElementById('comparisonBadge');
    const errorMarginEl = document.getElementById('errorMarginReadout');
    const theoreticalBoundEl = document.getElementById('theoreticalBound');
    const totalEventsEl = document.getElementById('totalEventsValue');
    const memorySavedEl = document.getElementById('memoryFootprintValue');
    const maxRhoEl = document.getElementById('maxRhoValue');
    const activeBucketsEl = document.getElementById('activeBucketsValue');
    const registerGridEl = document.getElementById('registerGrid');
    const streamLogEl = document.getElementById('streamLog');

    function appendLog(message, kind = 'info') {
      if (!streamLogEl) return;
      const entry = document.createElement('div');
      entry.className = `hll-log-entry hll-log-${kind}`;
      const stamp = new Date().toLocaleTimeString();
      entry.textContent = `[${stamp}] ${message}`;
      streamLogEl.prepend(entry);
      while (streamLogEl.children.length > 24) {
        streamLogEl.removeChild(streamLogEl.lastChild);
      }
    }

    function getIntensityLevel(rho) {
      if (rho <= 0) return 0;
      if (rho >= 8) return 8;
      return rho;
    }

    function renderGrid() {
      if (!registerGridEl) return;
      registerGridEl.replaceChildren();

      const cellsToDisplay = 64;
      const groupSize = Math.max(1, hll.registerCount / cellsToDisplay);
      const activeMacroBucket =
        lastBucketIndex >= 0 ? Math.floor(lastBucketIndex / groupSize) : -1;

      for (let cell = 0; cell < cellsToDisplay; cell++) {
        const startIdx = cell * groupSize;
        const endIdx = startIdx + groupSize;
        let maxVal = 0;
        for (let idx = startIdx; idx < endIdx; idx++) {
          if (hll.registers[idx] > maxVal) {
            maxVal = hll.registers[idx];
          }
        }

        const level = getIntensityLevel(maxVal);
        const tile = document.createElement('div');
        tile.className = `hll-cell level-${level}${cell === activeMacroBucket ? ' active-cell' : ''}`;
        tile.setAttribute('role', 'gridcell');
        tile.title =
          groupSize === 1
            ? `Register R${String(cell).padStart(2, '0')} | Max ρ = ${maxVal}`
            : `Buckets R${startIdx}–R${endIdx - 1} | Peak ρ = ${maxVal}`;

        const labelEl = document.createElement('span');
        labelEl.className = 'hll-cell-id';
        labelEl.textContent =
          groupSize === 1
            ? `R${String(cell).padStart(2, '0')}`
            : `G${String(cell).padStart(2, '0')}`;

        const valEl = document.createElement('span');
        valEl.className = 'hll-cell-val';
        valEl.textContent = String(maxVal);

        tile.appendChild(labelEl);
        tile.appendChild(valEl);
        registerGridEl.appendChild(tile);
      }
    }

    function renderStats() {
      const stats = hll.getStats();
      const exact = exactSet.size;
      const estimated = stats.estimate;
      const absDiff = Math.abs(estimated - exact);
      const relErrorPct = exact === 0 ? 0 : (absDiff / exact) * 100;

      if (estimatedCountEl) estimatedCountEl.textContent = estimated.toLocaleString();
      if (exactCountEl) exactCountEl.textContent = exact.toLocaleString();
      if (totalEventsEl) totalEventsEl.textContent = stats.totalEvents.toLocaleString();
      if (maxRhoEl) maxRhoEl.textContent = String(stats.maxRegister);
      if (activeBucketsEl) {
        activeBucketsEl.textContent = `${stats.nonZeroRegisters} / ${stats.registerCount}`;
      }
      if (memorySavedEl) {
        memorySavedEl.textContent = `${stats.memoryBytes} B`;
      }
      if (theoreticalBoundEl) {
        theoreticalBoundEl.textContent = `±${stats.theoreticalErrorPercent.toFixed(2)}%`;
      }
      if (errorMarginEl) {
        errorMarginEl.textContent = `${relErrorPct.toFixed(2)}%`;
        errorMarginEl.className = 'hll-error-value';
        if (exact > 0 && relErrorPct <= stats.theoreticalErrorPercent) {
          errorMarginEl.classList.add('within-bound');
        } else if (exact > 0 && relErrorPct <= stats.theoreticalErrorPercent * 2) {
          errorMarginEl.classList.add('near-bound');
        } else if (exact > 0) {
          errorMarginEl.classList.add('over-bound');
        }
      }

      if (comparisonBadgeEl) {
        if (exact === 0) {
          comparisonBadgeEl.textContent = 'IDLE STREAM — AWAITING MICROFINANCE TELEMETRY';
          comparisonBadgeEl.className = 'hll-comparison-badge';
        } else {
          const deltaSign = estimated >= exact ? '+' : '-';
          comparisonBadgeEl.textContent = `EST ${estimated.toLocaleString()} vs EXACT ${exact.toLocaleString()} (${deltaSign}${absDiff.toLocaleString()} | ${relErrorPct.toFixed(2)}% err)`;
          comparisonBadgeEl.className =
            relErrorPct <= 5
              ? 'hll-comparison-badge badge-accurate'
              : 'hll-comparison-badge badge-variance';
        }
      }

      renderGrid();
    }

    function ingestItems(items) {
      let lastRes = null;
      for (const raw of items) {
        const cleaned = String(raw).trim();
        if (!cleaned) continue;
        lastRes = hll.add(cleaned);
        exactSet.add(cleaned);
      }
      if (lastRes) {
        lastBucketIndex = lastRes.bucketIndex;
      }
      renderStats();
      return lastRes;
    }

    streamForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = streamInput ? streamInput.value : '';
      const tokens = raw
        .split(/[\n,;]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      if (tokens.length === 0) return;

      const res = ingestItems(tokens);
      if (tokens.length === 1 && res) {
        appendLog(
          `Ingested "${tokens[0]}" → Bucket #${res.bucketIndex} (ρ=${res.rho}, reg=${res.registerValue})`,
          'ingest'
        );
      } else {
        appendLog(`Ingested batch of ${tokens.length} microloan stream tokens.`, 'ingest');
      }
      if (streamInput) streamInput.value = '';
    });

    btnInject100?.addEventListener('click', () => {
      const batch = [];
      for (let i = 0; i < 100; i++) {
        syntheticSeq += 1;
        batch.push(`lender_${syntheticSeq.toString(16).padStart(6, '0')}`);
      }
      ingestItems(batch);
      appendLog('Ingested 100 unique peer-to-peer lender IDs.', 'batch');
    });

    btnInject1000?.addEventListener('click', () => {
      const batch = [];
      for (let i = 0; i < 1000; i++) {
        syntheticSeq += 1;
        batch.push(`repay_tx_${syntheticSeq}_${(syntheticSeq * 2654435761) >>> 0}`);
      }
      ingestItems(batch);
      appendLog('Ingested 1,000 unique microloan repayment events.', 'batch');
    });

    btnInjectDupes?.addEventListener('click', () => {
      const batch = [];
      for (let i = 0; i < 250; i++) {
        const sample = STREAM_PRESETS[i % STREAM_PRESETS.length];
        batch.push(sample);
      }
      ingestItems(batch);
      appendLog(
        'Replayed 250 duplicate tranche/repayment events (exact & HLL remain invariant).',
        'dupe'
      );
    });

    btnMergeReplica?.addEventListener('click', () => {
      const shardB = new CharityMicroloansHyperLogLog(precision);
      for (let i = 0; i < 300; i++) {
        const token = `regional_field_partner_${i + 1}`;
        shardB.add(token);
        exactSet.add(token);
      }
      hll.mergeRegisters(shardB);
      hll.totalEvents += shardB.totalEvents;
      lastBucketIndex = -1;
      renderStats();
      appendLog(
        `Merged Regional Shard B (300 partner IDs, est=${shardB.estimateCardinality()}) via element-wise max.`,
        'merge'
      );
    });

    btnReset?.addEventListener('click', () => {
      hll.reset();
      exactSet.clear();
      lastBucketIndex = -1;
      syntheticSeq = 0;
      renderStats();
      appendLog('Cleared all registers and exact reference set.', 'reset');
    });

    precisionSelect?.addEventListener('change', (e) => {
      const nextP = Number(e.target.value);
      if (Number.isInteger(nextP) && nextP >= 4 && nextP <= 16) {
        precision = nextP;
        const previousItems = Array.from(exactSet);
        hll = new CharityMicroloansHyperLogLog(precision);
        lastBucketIndex = -1;
        for (const item of previousItems) {
          hll.add(item);
        }
        renderStats();
        appendLog(
          `Switched precision to p=${precision} (${1 << precision} registers, ±${hll.getStats().theoreticalErrorPercent}% σ).`,
          'info'
        );
      }
    });

    renderStats();
    appendLog('Charity Microloans HyperLogLog engine initialized (64-register matrix active).', 'info');
  });
}
