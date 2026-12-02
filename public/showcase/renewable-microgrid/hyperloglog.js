const FNV_OFFSET_BASIS_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;
const encoder = new TextEncoder();

/**
 * Compute alpha_m bias-correction constant for m = 2^p registers
 * per Flajolet et al. (2007).
 * @param {number} m
 * @returns {number}
 */
function computeAlpha(m) {
  if (m === 16) return 0.673;
  if (m === 32) return 0.697;
  if (m === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / m);
}

/**
 * In-memory HyperLogLog probabilistic distinct-element cardinality estimator
 * for Renewable Microgrid telemetry streams.
 */
export class RenewableMicrogridHyperLogLog {
  /**
   * @param {number} [precision=6] Register index bit width p in [4, 16] (m = 2^p registers).
   */
  constructor(precision = 6) {
    if (!Number.isInteger(precision) || precision < 4 || precision > 16) {
      throw new RangeError('HyperLogLog precision must be an integer between 4 and 16.');
    }
    this.precision = precision;
    this.m = 1 << precision;
    this.alpha = computeAlpha(this.m);
    this.registers = new Uint8Array(this.m);
    this.totalProcessed = 0;
  }

  /**
   * Hash an arbitrary stream item into a uniformly distributed 64-bit unsigned BigInt
   * using FNV-1a 64-bit followed by a SplitMix64 avalanche finalizer.
   * @param {string|number|boolean} item
   * @returns {bigint}
   */
  hash64(item) {
    if (item === null || item === undefined) {
      throw new TypeError('Cannot hash null or undefined item.');
    }
    const bytes = encoder.encode(String(item));
    let hash = FNV_OFFSET_BASIS_64;
    for (let i = 0; i < bytes.length; i += 1) {
      hash ^= BigInt(bytes[i]);
      hash = (hash * FNV_PRIME_64) & MASK_64;
    }

    // SplitMix64 finalizer ensures uniform bit dispersion across all 64 bits.
    hash ^= hash >> 30n;
    hash = (hash * 0xbf58476d1ce4e5b9n) & MASK_64;
    hash ^= hash >> 27n;
    hash = (hash * 0x94d049bb133111ebn) & MASK_64;
    hash ^= hash >> 31n;
    return hash & MASK_64;
  }

  /**
   * Hash an item into an unsigned 32-bit integer derived from the 64-bit digest.
   * @param {string|number|boolean} item
   * @returns {number}
   */
  hash32(item) {
    return Number((this.hash64(item) >> 32n) & 0xffffffffn) >>> 0;
  }

  /**
   * Count leading zero bits in either a 32-bit unsigned integer or a 64-bit BigInt.
   * @param {number|bigint} hash
   * @param {number} [bitWidth]
   * @returns {number}
   */
  countLeadingZeros(hash, bitWidth) {
    if (typeof hash === 'bigint') {
      const width = bitWidth ?? 64;
      if (width <= 0) return 0;
      const masked = BigInt.asUintN(width, hash);
      if (masked === 0n) return width;
      return width - masked.toString(2).length;
    }

    if (typeof hash === 'number' && Number.isFinite(hash)) {
      const width = bitWidth ?? 32;
      if (width <= 0) return 0;
      if (width >= 32) {
        return Math.clz32(hash >>> 0);
      }
      const shifted = (hash << (32 - width)) >>> 0;
      return shifted === 0 ? width : Math.clz32(shifted);
    }

    throw new TypeError('hash must be a finite number or bigint.');
  }

  /**
   * Add a stream element to the HyperLogLog sketch and update the target bucket
   * register with the maximum observed rank (leading zeros + 1).
   * @param {string|number|boolean} item
   * @returns {{ bucket: number, rank: number, updated: boolean, hashHex: string }}
   */
  add(item) {
    const hash = this.hash64(item);
    const remainingBits = 64 - this.precision;
    const bucket = Number(hash >> BigInt(remainingBits));
    const valueMask = (1n << BigInt(remainingBits)) - 1n;
    const valueBits = hash & valueMask;

    const leadingZeros = this.countLeadingZeros(valueBits, remainingBits);
    const rank = Math.min(remainingBits, leadingZeros + 1);

    let updated = false;
    if (rank > this.registers[bucket]) {
      this.registers[bucket] = rank;
      updated = true;
    }
    this.totalProcessed += 1;

    return {
      bucket,
      rank,
      updated,
      hashHex: `0x${hash.toString(16).padStart(16, '0')}`,
    };
  }

  /**
   * Compute the harmonic-mean distinct cardinality estimate with small-range
   * LinearCounting bias correction.
   * @returns {number}
   */
  estimateCardinality() {
    let inverseSum = 0;
    let zeroRegisters = 0;

    for (let i = 0; i < this.m; i += 1) {
      const reg = this.registers[i];
      if (reg === 0) {
        zeroRegisters += 1;
      }
      inverseSum += 2 ** -reg;
    }

    const rawEstimate = (this.alpha * this.m * this.m) / inverseSum;

    // Small-range correction using LinearCounting when registers are sparse.
    if (rawEstimate <= 2.5 * this.m && zeroRegisters > 0) {
      return Math.round(this.m * Math.log(this.m / zeroRegisters));
    }

    return Math.round(rawEstimate);
  }

  /**
   * Merge another HyperLogLog sketch of equal precision into this instance
   * by taking the element-wise maximum across all registers.
   * @param {RenewableMicrogridHyperLogLog} otherHLL
   * @returns {RenewableMicrogridHyperLogLog}
   */
  mergeRegisters(otherHLL) {
    if (!otherHLL || !(otherHLL.registers instanceof Uint8Array)) {
      throw new TypeError('otherHLL must be a RenewableMicrogridHyperLogLog instance.');
    }
    if (otherHLL.registers.length !== this.m) {
      throw new RangeError(
        `Cannot merge HLL with ${otherHLL.registers.length} registers into HLL with ${this.m} registers.`
      );
    }

    for (let i = 0; i < this.m; i += 1) {
      if (otherHLL.registers[i] > this.registers[i]) {
        this.registers[i] = otherHLL.registers[i];
      }
    }
    return this;
  }

  /**
   * Theoretical relative standard error: 1.04 / sqrt(m).
   * @returns {number}
   */
  getStandardError() {
    return 1.04 / Math.sqrt(this.m);
  }

  /**
   * Reset all registers and counters.
   */
  reset() {
    this.registers.fill(0);
    this.totalProcessed = 0;
  }

  /**
   * Return summary diagnostics for UI rendering or inspection.
   */
  getStats() {
    let nonZeroRegisters = 0;
    let maxRank = 0;
    for (let i = 0; i < this.m; i += 1) {
      const val = this.registers[i];
      if (val > 0) nonZeroRegisters += 1;
      if (val > maxRank) maxRank = val;
    }
    return {
      precision: this.precision,
      registersCount: this.m,
      nonZeroRegisters,
      maxRank,
      estimate: this.estimateCardinality(),
      standardError: this.getStandardError(),
      totalProcessed: this.totalProcessed,
    };
  }
}

if (typeof document !== 'undefined') {
  const DEFAULT_PRECISION = 6; // 64 registers (8x8 matrix)
  const hll = new RenewableMicrogridHyperLogLog(DEFAULT_PRECISION);
  const exactSet = new Set();
  let lastModifiedBucket = -1;
  let simRunCounter = 0;

  const $ = (id) => document.getElementById(id);

  const elements = {
    streamInput: $('stream-input'),
    ingestBtn: $('ingest-btn'),
    simulateBtn: $('simulate-btn'),
    mergeBtn: $('merge-btn'),
    resetBtn: $('reset-btn'),
    estimatedCount: $('estimated-count'),
    exactCount: $('exact-count'),
    totalEvents: $('total-events'),
    comparisonBadge: $('comparison-badge'),
    errorMarginVal: $('error-margin-val'),
    theoreticalSeVal: $('theoretical-se-val'),
    activeBucketsVal: $('active-buckets-val'),
    registerGrid: $('register-grid'),
    eventLog: $('event-log'),
  };

  const getRankLevel = (rank) => {
    if (rank <= 0) return 0;
    if (rank >= 8) return 8;
    return rank;
  };

  const appendLog = (message) => {
    if (!elements.eventLog) return;
    const timestamp = new Date().toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const entry = document.createElement('div');
    entry.className = 'log-line';
    entry.textContent = `[${timestamp}] ${message}`;
    elements.eventLog.prepend(entry);
    while (elements.eventLog.children.length > 18) {
      elements.eventLog.removeChild(elements.eventLog.lastElementChild);
    }
  };

  const buildGrid = () => {
    if (!elements.registerGrid) return;
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < hll.m; i += 1) {
      const cell = document.createElement('div');
      cell.className = 'register-cell rank-0';
      cell.dataset.bucket = String(i);
      cell.title = `Bucket #${String(i).padStart(2, '0')} | Max Rank: 0`;

      const idxLabel = document.createElement('span');
      idxLabel.className = 'bucket-index';
      idxLabel.textContent = `#${String(i).padStart(2, '0')}`;

      const rankLabel = document.createElement('span');
      rankLabel.className = 'bucket-rank';
      rankLabel.textContent = '0';

      cell.append(idxLabel, rankLabel);
      fragment.appendChild(cell);
    }
    elements.registerGrid.replaceChildren(fragment);
  };

  const render = () => {
    const stats = hll.getStats();
    const exact = exactSet.size;
    const estimated = stats.estimate;

    if (elements.estimatedCount) {
      elements.estimatedCount.textContent = estimated.toLocaleString();
    }
    if (elements.exactCount) {
      elements.exactCount.textContent = exact.toLocaleString();
    }
    if (elements.totalEvents) {
      elements.totalEvents.textContent = stats.totalProcessed.toLocaleString();
    }
    if (elements.activeBucketsVal) {
      elements.activeBucketsVal.textContent = `${stats.nonZeroRegisters} / ${stats.registersCount}`;
    }

    const sePct = (stats.standardError * 100).toFixed(2);
    if (elements.theoreticalSeVal) {
      elements.theoreticalSeVal.textContent = `±${sePct}%`;
    }

    let relErrorPct = 0;
    if (exact > 0) {
      relErrorPct = (Math.abs(estimated - exact) / exact) * 100;
    }

    if (elements.errorMarginVal) {
      elements.errorMarginVal.textContent = exact === 0 ? '0.00%' : `${relErrorPct.toFixed(2)}%`;
      elements.errorMarginVal.classList.remove('err-good', 'err-warn', 'err-high');
      if (exact === 0 || relErrorPct <= stats.standardError * 100) {
        elements.errorMarginVal.classList.add('err-good');
      } else if (relErrorPct <= stats.standardError * 200) {
        elements.errorMarginVal.classList.add('err-warn');
      } else {
        elements.errorMarginVal.classList.add('err-high');
      }
    }

    if (elements.comparisonBadge) {
      if (exact === 0) {
        elements.comparisonBadge.textContent = 'IDLE // AWAITING STREAM';
        elements.comparisonBadge.dataset.state = 'idle';
      } else {
        const diff = estimated - exact;
        const sign = diff >= 0 ? '+' : '';
        elements.comparisonBadge.textContent = `EST ${estimated} vs EXACT ${exact} (${sign}${diff} | ${relErrorPct.toFixed(1)}% err)`;
        elements.comparisonBadge.dataset.state =
          relErrorPct <= stats.standardError * 100 ? 'nominal' : 'drift';
      }
    }

    if (elements.registerGrid) {
      const cells = elements.registerGrid.children;
      for (let i = 0; i < hll.m && i < cells.length; i += 1) {
        const rank = hll.registers[i];
        const cell = cells[i];
        const level = getRankLevel(rank);
        cell.className = `register-cell rank-${level}${i === lastModifiedBucket ? ' just-updated' : ''}`;
        cell.title = `Bucket #${String(i).padStart(2, '0')} | Max Rank (rho): ${rank}`;
        const rankSpan = cell.querySelector('.bucket-rank');
        if (rankSpan) {
          rankSpan.textContent = String(rank);
        }
      }
    }
  };

  const ingestTokens = (rawText) => {
    const tokens = rawText
      .split(/[\n,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    let lastResult = null;
    let updatesCount = 0;
    for (const token of tokens) {
      lastResult = hll.add(token);
      exactSet.add(token);
      if (lastResult.updated) updatesCount += 1;
    }
    if (lastResult) {
      lastModifiedBucket = lastResult.bucket;
    }
    appendLog(
      `Ingested ${tokens.length} event(s) -> ${updatesCount} register max update(s). Last bucket #${String(lastModifiedBucket).padStart(2, '0')} (rho=${lastResult.rank}).`
    );
    render();
  };

  buildGrid();
  render();

  if (elements.ingestBtn && elements.streamInput) {
    elements.ingestBtn.addEventListener('click', () => {
      ingestTokens(elements.streamInput.value);
      elements.streamInput.value = '';
      elements.streamInput.focus();
    });

    elements.streamInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        ingestTokens(elements.streamInput.value);
        elements.streamInput.value = '';
      }
    });
  }

  if (elements.simulateBtn) {
    elements.simulateBtn.addEventListener('click', () => {
      simRunCounter += 1;
      const batchSize = 500;
      const prefixes = ['SOLAR-INV', 'WIND-TRB', 'BESS-CELL', 'SMART-MTR', 'SUB-FDR'];
      let updatedBuckets = 0;

      for (let i = 0; i < batchSize; i += 1) {
        // Inject ~25% duplicate node IDs to demonstrate cardinality deduplication.
        const uniqueId = i % 4 === 0 ? Math.floor(i / 4) : (simRunCounter * 1000) + i;
        const prefix = prefixes[uniqueId % prefixes.length];
        const nodeId = `${prefix}-${String(uniqueId).padStart(4, '0')}`;
        const res = hll.add(nodeId);
        exactSet.add(nodeId);
        lastModifiedBucket = res.bucket;
        if (res.updated) updatedBuckets += 1;
      }

      appendLog(
        `Simulated ${batchSize} microgrid telemetry events (${updatedBuckets} register maxima raised).`
      );
      render();
    });
  }

  if (elements.mergeBtn) {
    elements.mergeBtn.addEventListener('click', () => {
      const peer = new RenewableMicrogridHyperLogLog(DEFAULT_PRECISION);
      const peerSize = 180;
      for (let i = 0; i < peerSize; i += 1) {
        const peerNode = `PEER-MICROGRID-${simRunCounter}-${i}`;
        peer.add(peerNode);
        exactSet.add(peerNode);
      }
      hll.mergeRegisters(peer);
      lastModifiedBucket = -1;
      appendLog(
        `Merged peer substation sketch (${peerSize} distinct remote nodes) via element-wise register max.`
      );
      render();
    });
  }

  if (elements.resetBtn) {
    elements.resetBtn.addEventListener('click', () => {
      hll.reset();
      exactSet.clear();
      lastModifiedBucket = -1;
      simRunCounter = 0;
      appendLog('Registers and exact reference set cleared.');
      render();
    });
  }
}
