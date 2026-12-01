/**
 * Virtual Museum 3D — HyperLogLog Distinct Element Cardinality Estimator
 *
 * Implements an in-memory 64-bit HyperLogLog probabilistic cardinality
 * estimator with FNV-1a + SplitMix64 hashing, register maximum preservation,
 * small-range Linear Counting bias correction, and idempotent register merging.
 */

const MASK_64 = 0xffffffffffffffffn;
const FNV_OFFSET_BASIS_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const SPLITMIX_MUL_1 = 0xbf58476d1ce4e5b9n;
const SPLITMIX_MUL_2 = 0x94d049bb133111ebn;

const TEXT_ENCODER = new TextEncoder();

/**
 * Compute the HyperLogLog bias-correction constant alpha_m for m registers.
 * @param {number} m - Number of registers (power of two, >= 16).
 * @returns {number} Bias correction constant.
 */
function computeAlpha(m) {
  if (m === 16) return 0.673;
  if (m === 32) return 0.697;
  if (m === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / m);
}

/**
 * Normalize any JS value into a deterministic canonical string for hashing.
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

export class VirtualMuseum3dHyperLogLog {
  /**
   * @param {number | { precision?: number }} [precisionOrOptions=12]
   *   Precision p in [4, 16]. Register count m = 2^p.
   *   Default p = 12 (4096 registers, ~1.625% standard error).
   *   Use p = 6 for a 64-register matrix inspection mode.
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
    const encoded = TEXT_ENCODER.encode(serializeItem(item));
    let h = FNV_OFFSET_BASIS_64;

    for (let i = 0; i < encoded.length; i++) {
      h ^= BigInt(encoded[i]);
      h = (h * FNV_PRIME_64) & MASK_64;
    }

    // Mix length so empty/prefix collisions avalanche strongly
    h ^= BigInt(encoded.length);
    h ^= h >> 30n;
    h = (h * SPLITMIX_MUL_1) & MASK_64;
    h ^= h >> 27n;
    h = (h * SPLITMIX_MUL_2) & MASK_64;
    h ^= h >> 31n;

    return h & MASK_64;
  }

  /**
   * Compute a 32-bit unsigned hash from the upper 32 bits of the 64-bit hash.
   * @param {unknown} item
   * @returns {number}
   */
  hash32(item) {
    return Number((this.hash64(item) >> 32n) & 0xffffffffn) >>> 0;
  }

  /**
   * Count leading zero bits in either a 64-bit BigInt or a 32-bit unsigned number.
   * @param {bigint | number} hash
   * @returns {number} Number of leading zero bits (0..64 for BigInt, 0..32 for Number).
   */
  countLeadingZeros(hash) {
    if (typeof hash === 'bigint') {
      if (hash < 0n || hash > MASK_64) {
        throw new RangeError('BigInt hash must be an unsigned 64-bit value.');
      }
      if (hash === 0n) return 64;

      let count = 0;
      let val = hash;
      if ((val & 0xffffffff00000000n) === 0n) {
        count += 32;
        val <<= 32n;
      }
      if ((val & 0xffff000000000000n) === 0n) {
        count += 16;
        val <<= 16n;
      }
      if ((val & 0xff00000000000000n) === 0n) {
        count += 8;
        val <<= 8n;
      }
      if ((val & 0xf000000000000000n) === 0n) {
        count += 4;
        val <<= 4n;
      }
      if ((val & 0xc000000000000000n) === 0n) {
        count += 2;
        val <<= 2n;
      }
      if ((val & 0x8000000000000000n) === 0n) {
        count += 1;
      }
      return count;
    }

    if (typeof hash === 'number') {
      if (!Number.isFinite(hash) || hash < 0 || !Number.isInteger(hash)) {
        throw new RangeError('Numeric hash must be a non-negative 32-bit integer.');
      }
      return Math.clz32(hash >>> 0);
    }

    throw new TypeError('Hash must be a 64-bit BigInt or 32-bit unsigned integer.');
  }

  /**
   * Ingest an element from a data stream and update its target register
   * using max-preservation of (leadingZeros + 1).
   * @param {unknown} item
   * @returns {{ bucketIndex: number, leadingZeros: number, rho: number, updated: boolean }}
   */
  add(item) {
    const hash = this.hash64(item);
    const shift = BigInt(64 - this.precision);
    const bucketIndex = Number(hash >> shift);
    const remainingBits = (hash << BigInt(this.precision)) & MASK_64;
    const maxBits = 64 - this.precision;
    const rawLeadingZeros = Math.min(this.countLeadingZeros(remainingBits), maxBits);
    const rho = rawLeadingZeros + 1;

    const previous = this.registers[bucketIndex];
    let updated = false;
    if (rho > previous) {
      this.registers[bucketIndex] = rho;
      updated = true;
    }

    this.totalEvents += 1;
    return {
      bucketIndex,
      leadingZeros: rawLeadingZeros,
      rho,
      updated,
    };
  }

  /**
   * Estimate distinct element cardinality using the HyperLogLog harmonic mean
   * with Flajolet small-range Linear Counting correction.
   * @returns {number} Estimated distinct cardinality (rounded non-negative integer).
   */
  estimateCardinality() {
    const m = this.registerCount;
    let harmonicSum = 0;
    let zeroRegisters = 0;

    for (let i = 0; i < m; i++) {
      const regVal = this.registers[i];
      if (regVal === 0) {
        zeroRegisters += 1;
      }
      harmonicSum += 2 ** -regVal;
    }

    const rawEstimate = (this.alpha * m * m) / harmonicSum;

    // Small-range correction (Linear Counting)
    if (rawEstimate <= 2.5 * m) {
      if (zeroRegisters > 0) {
        return Math.round(m * Math.log(m / zeroRegisters));
      }
    }

    return Math.round(rawEstimate);
  }

  /**
   * Merge another HyperLogLog register array into this instance via element-wise max.
   * This operation is associative, commutative, and idempotent.
   * @param {VirtualMuseum3dHyperLogLog} otherHLL
   * @returns {VirtualMuseum3dHyperLogLog}
   */
  mergeRegisters(otherHLL) {
    if (!otherHLL || !(otherHLL.registers instanceof Uint8Array)) {
      throw new TypeError('mergeRegisters requires a valid VirtualMuseum3dHyperLogLog instance.');
    }

    if (otherHLL.registers.length !== this.registerCount) {
      throw new RangeError(
        `Cannot merge HyperLogLog registers of length ${otherHLL.registers.length} into length ${this.registerCount}.`
      );
    }

    if (otherHLL === this) {
      return this;
    }

    for (let i = 0; i < this.registerCount; i++) {
      if (otherHLL.registers[i] > this.registers[i]) {
        this.registers[i] = otherHLL.registers[i];
      }
    }

    return this;
  }

  /**
   * Clear all register buckets and reset event counters.
   */
  reset() {
    this.registers.fill(0);
    this.totalEvents = 0;
  }

  /**
   * Return summary diagnostics about the register array and theoretical error bound.
   * @returns {{
   *   precision: number,
   *   registerCount: number,
   *   nonZeroCount: number,
   *   maxRho: number,
   *   avgRho: number,
   *   theoreticalStdErrorPct: number,
   *   memoryBytes: number,
   *   totalEvents: number
   * }}
   */
  getRegisterStats() {
    let nonZeroCount = 0;
    let maxRho = 0;
    let sumRho = 0;

    for (let i = 0; i < this.registerCount; i++) {
      const val = this.registers[i];
      if (val > 0) nonZeroCount += 1;
      if (val > maxRho) maxRho = val;
      sumRho += val;
    }

    return {
      precision: this.precision,
      registerCount: this.registerCount,
      nonZeroCount,
      maxRho,
      avgRho: this.registerCount > 0 ? sumRho / this.registerCount : 0,
      theoreticalStdErrorPct: (1.04 / Math.sqrt(this.registerCount)) * 100,
      memoryBytes: this.registers.byteLength,
      totalEvents: this.totalEvents,
    };
  }

  /**
   * Aggregate registers into a 64-cell matrix summary for heatmap visualization.
   * When registerCount === 64 (p = 6), each cell corresponds 1:1 to a register.
   * When registerCount > 64, each cell represents a contiguous block of registers.
   * @param {number} [targetCells=64]
   * @returns {Array<{
   *   cellIndex: number,
   *   startRegister: number,
   *   endRegister: number,
   *   maxRho: number,
   *   avgRho: number,
   *   activeCount: number,
   *   groupSize: number
   * }>}
   */
  getBucketMatrixSummary(targetCells = 64) {
    const cellCount = Math.min(targetCells, this.registerCount);
    const groupSize = Math.floor(this.registerCount / cellCount);
    const cells = [];

    for (let c = 0; c < cellCount; c++) {
      const startRegister = c * groupSize;
      const endRegister = c === cellCount - 1 ? this.registerCount - 1 : startRegister + groupSize - 1;
      let maxRho = 0;
      let sumRho = 0;
      let activeCount = 0;

      for (let r = startRegister; r <= endRegister; r++) {
        const val = this.registers[r];
        if (val > 0) activeCount += 1;
        if (val > maxRho) maxRho = val;
        sumRho += val;
      }

      const span = endRegister - startRegister + 1;
      cells.push({
        cellIndex: c,
        startRegister,
        endRegister,
        maxRho,
        avgRho: sumRho / span,
        activeCount,
        groupSize: span,
      });
    }

    return cells;
  }
}

/* --- Browser UI Controller (guarded for isolated Node testing) --- */
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const streamInput = document.getElementById('hll-stream-input');
    const ingestBtn = document.getElementById('hll-ingest-btn');
    const precisionSelect = document.getElementById('hll-precision-select');
    const sim1kBtn = document.getElementById('hll-sim-1k');
    const sim10kBtn = document.getElementById('hll-sim-10k');
    const mergeWingBtn = document.getElementById('hll-merge-wing');
    const resetBtn = document.getElementById('hll-reset-btn');

    const estimatedEl = document.getElementById('hll-estimated-count');
    const exactEl = document.getElementById('hll-exact-count');
    const errorMarginEl = document.getElementById('hll-error-margin');
    const errorBadgeEl = document.getElementById('hll-comparison-badge');
    const stdErrorEl = document.getElementById('hll-std-error');
    const memoryEl = document.getElementById('hll-memory-footprint');
    const eventsEl = document.getElementById('hll-total-events');
    const matrixEl = document.getElementById('hll-bucket-matrix');
    const matrixModeLabel = document.getElementById('hll-matrix-mode-label');
    const inspectorEl = document.getElementById('hll-register-inspector');
    const logEl = document.getElementById('hll-stream-log');

    let precision = Number(precisionSelect?.value ?? 12);
    let hll = new VirtualMuseum3dHyperLogLog(precision);
    let exactSet = new Set();
    let eventCounter = 0;
    let lastUpdatedCell = -1;

    function getIntensityClass(rho) {
      if (rho <= 0) return 'intensity-0';
      if (rho === 1) return 'intensity-1';
      if (rho === 2) return 'intensity-2';
      if (rho <= 4) return 'intensity-3';
      if (rho <= 6) return 'intensity-4';
      if (rho <= 9) return 'intensity-5';
      return 'intensity-6';
    }

    function appendLog(message) {
      if (!logEl) return;
      const entry = document.createElement('div');
      entry.className = 'hll-log-entry';
      const ts = new Date().toLocaleTimeString();
      entry.textContent = `[${ts}] ${message}`;
      logEl.prepend(entry);
      while (logEl.children.length > 18) {
        logEl.removeChild(logEl.lastChild);
      }
    }

    function render() {
      const estimated = hll.estimateCardinality();
      const exact = exactSet.size;
      const stats = hll.getRegisterStats();

      const absDiff = Math.abs(estimated - exact);
      const relErrorPct = exact > 0 ? (absDiff / exact) * 100 : 0;

      if (estimatedEl) estimatedEl.textContent = estimated.toLocaleString();
      if (exactEl) exactEl.textContent = exact.toLocaleString();
      if (errorMarginEl) errorMarginEl.textContent = `${relErrorPct.toFixed(2)}%`;
      if (stdErrorEl) {
        stdErrorEl.textContent = `±${stats.theoreticalStdErrorPct.toFixed(2)}%`;
      }
      if (memoryEl) {
        memoryEl.textContent =
          stats.memoryBytes >= 1024
            ? `${(stats.memoryBytes / 1024).toFixed(1)} KB`
            : `${stats.memoryBytes} B`;
      }
      if (eventsEl) eventsEl.textContent = stats.totalEvents.toLocaleString();

      if (errorBadgeEl) {
        if (exact === 0) {
          errorBadgeEl.textContent = 'IDLE · AWAITING STREAM';
          errorBadgeEl.className = 'comparison-badge neutral';
        } else if (relErrorPct <= 5) {
          errorBadgeEl.textContent = `WITHIN 5% BOUND (${relErrorPct.toFixed(2)}% Δ)`;
          errorBadgeEl.className = 'comparison-badge optimal';
        } else if (relErrorPct <= stats.theoreticalStdErrorPct * 1.75) {
          errorBadgeEl.textContent = `WITHIN 1.75σ (${relErrorPct.toFixed(2)}% Δ)`;
          errorBadgeEl.className = 'comparison-badge warning';
        } else {
          errorBadgeEl.textContent = `HIGH VARIANCE (${relErrorPct.toFixed(2)}% Δ)`;
          errorBadgeEl.className = 'comparison-badge alert';
        }
      }

      if (matrixModeLabel) {
        matrixModeLabel.textContent =
          hll.registerCount === 64
            ? '64-Register Direct Matrix (p = 6, 1 register / cell)'
            : `64-Bucket Folded Matrix (p = ${hll.precision}, ${hll.registerCount} registers / 64 cells)`;
      }

      if (matrixEl) {
        const cells = hll.getBucketMatrixSummary(64);
        matrixEl.innerHTML = '';

        for (const cell of cells) {
          const div = document.createElement('button');
          div.type = 'button';
          div.className = `register-cell ${getIntensityClass(cell.maxRho)}${
            cell.cellIndex === lastUpdatedCell ? ' pulse' : ''
          }`;

          const label =
            cell.groupSize === 1
              ? `R${String(cell.cellIndex).padStart(2, '0')}`
              : `G${String(cell.cellIndex).padStart(2, '0')}`;

          div.innerHTML = `<span class="cell-idx">${label}</span><span class="cell-val">${cell.maxRho}</span>`;
          div.title =
            cell.groupSize === 1
              ? `Register ${cell.startRegister}: max ρ = ${cell.maxRho}`
              : `Registers ${cell.startRegister}..${cell.endRegister}: max ρ = ${cell.maxRho}, active ${cell.activeCount}/${cell.groupSize}`;

          div.addEventListener('click', () => {
            if (!inspectorEl) return;
            inspectorEl.textContent =
              cell.groupSize === 1
                ? `Register R[${cell.startRegister}] · Max ρ (LZ+1): ${cell.maxRho} · Weight 2^(-ρ): ${(
                    2 ** -cell.maxRho
                  ).toFixed(5)}`
                : `Bucket Group G[${cell.cellIndex}] (Registers ${cell.startRegister}–${cell.endRegister}) · Max ρ: ${
                    cell.maxRho
                  } · Avg ρ: ${cell.avgRho.toFixed(2)} · Populated: ${cell.activeCount}/${cell.groupSize}`;
          });

          matrixEl.appendChild(div);
        }
      }
    }

    function ingestItems(items, sourceLabel = 'Manual input') {
      if (!items.length) return;
      const groupSize = Math.max(1, Math.floor(hll.registerCount / 64));
      let updatedCount = 0;

      for (const raw of items) {
        const token = String(raw).trim();
        if (!token) continue;
        const result = hll.add(token);
        exactSet.add(token);
        if (result.updated) updatedCount += 1;
        lastUpdatedCell = Math.floor(result.bucketIndex / groupSize);
      }

      appendLog(
        `${sourceLabel}: ingested ${items.length.toLocaleString()} item(s), ${updatedCount} register updates · Est=${hll.estimateCardinality().toLocaleString()} vs Exact=${exactSet.size.toLocaleString()}`
      );
      render();
    }

    if (ingestBtn && streamInput) {
      ingestBtn.addEventListener('click', () => {
        const raw = streamInput.value.trim();
        if (!raw) return;
        const tokens = raw
          .split(/[\n,]+/)
          .map((t) => t.trim())
          .filter(Boolean);
        ingestItems(tokens, 'Stream input');
        streamInput.value = '';
      });

      streamInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          ingestBtn.click();
        }
      });
    }

    if (sim1kBtn) {
      sim1kBtn.addEventListener('click', () => {
        const batch = [];
        for (let i = 0; i < 1000; i++) {
          eventCounter += 1;
          batch.push(`exhibit-visitor-${eventCounter}`);
        }
        ingestItems(batch, 'Simulated 1K unique');
      });
    }

    if (sim10kBtn) {
      sim10kBtn.addEventListener('click', () => {
        const batch = [];
        const base = eventCounter;
        for (let i = 0; i < 10000; i++) {
          // 70% fresh visitors, 30% repeat scans
          const id = i < 7000 ? base + i + 1 : base + (i % 3000) + 1;
          batch.push(`gallery-scan-${id}`);
        }
        eventCounter += 7000;
        ingestItems(batch, 'Simulated 10K (30% dupes)');
      });
    }

    if (mergeWingBtn) {
      mergeWingBtn.addEventListener('click', () => {
        const wingB = new VirtualMuseum3dHyperLogLog(hll.precision);
        const wingItems = [];
        for (let i = 0; i < 2500; i++) {
          const item = `wing-b-curated-${eventCounter + i}`;
          wingB.add(item);
          exactSet.add(item);
          wingItems.push(item);
        }
        eventCounter += 2500;
        hll.mergeRegisters(wingB);
        hll.totalEvents += wingItems.length;
        lastUpdatedCell = -1;
        appendLog(
          `Merged Wing-B HLL (${wingItems.length.toLocaleString()} items) via register max() · Est=${hll
            .estimateCardinality()
            .toLocaleString()} vs Exact=${exactSet.size.toLocaleString()}`
        );
        render();
      });
    }

    if (precisionSelect) {
      precisionSelect.addEventListener('change', () => {
        precision = Number(precisionSelect.value);
        const existingItems = Array.from(exactSet);
        hll = new VirtualMuseum3dHyperLogLog(precision);
        for (const item of existingItems) {
          hll.add(item);
        }
        lastUpdatedCell = -1;
        appendLog(
          `Rebuilt HyperLogLog at precision p=${precision} (${hll.registerCount} registers) over ${existingItems.length.toLocaleString()} cached unique keys`
        );
        render();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        hll.reset();
        exactSet.clear();
        eventCounter = 0;
        lastUpdatedCell = -1;
        if (inspectorEl) {
          inspectorEl.textContent = 'Click any register cell in the 64-register matrix to inspect ρ and weight.';
        }
        appendLog('Reset all HyperLogLog registers and exact baseline set.');
        render();
      });
    }

    render();
  });
}
