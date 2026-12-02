const MASK_64 = 0xffffffffffffffffn;
const FNV_OFFSET_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const FNV_OFFSET_32 = 0x811c9dc5;
const FNV_PRIME_32 = 0x01000193;
const TWO_POW_32 = 4294967296;

const encoder = new TextEncoder();

function computeAlpha(registerCount) {
  if (registerCount === 16) return 0.673;
  if (registerCount === 32) return 0.697;
  if (registerCount === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / registerCount);
}

function parseConfig(precisionOrOptions) {
  if (typeof precisionOrOptions === 'number') {
    return { precision: precisionOrOptions, hashBits: 64 };
  }
  if (precisionOrOptions && typeof precisionOrOptions === 'object') {
    return {
      precision: precisionOrOptions.precision ?? 12,
      hashBits: precisionOrOptions.hashBits ?? 64,
    };
  }
  return { precision: 12, hashBits: 64 };
}

/**
 * In-memory HyperLogLog probabilistic cardinality estimator
 * tailored for high-throughput supply chain telemetry streams.
 */
export class SupplyChainLogisticsHyperLogLog {
  constructor(precisionOrOptions = 12) {
    const { precision, hashBits } = parseConfig(precisionOrOptions);

    if (!Number.isInteger(precision) || precision < 4 || precision > 16) {
      throw new RangeError(`Precision must be an integer between 4 and 16 (received ${precision}).`);
    }
    if (hashBits !== 32 && hashBits !== 64) {
      throw new RangeError(`hashBits must be 32 or 64 (received ${hashBits}).`);
    }

    this.precision = precision;
    this.hashBits = hashBits;
    this.registerCount = 1 << precision;
    this.m = this.registerCount;
    this.alpha = computeAlpha(this.registerCount);
    this.registers = new Uint8Array(this.registerCount);
    this.totalProcessed = 0;
  }

  /**
   * Computes a uniform 64-bit unsigned hash (BigInt) using FNV-1a + MurmurHash3 fmix64.
   * @param {unknown} item
   * @returns {bigint}
   */
  hash64(item) {
    const bytes = encoder.encode(String(item));
    let hash = FNV_OFFSET_64 ^ BigInt(bytes.length);

    for (let i = 0; i < bytes.length; i += 1) {
      hash ^= BigInt(bytes[i]);
      hash = (hash * FNV_PRIME_64) & MASK_64;
      hash ^= hash >> 29n;
    }

    hash ^= hash >> 33n;
    hash = (hash * 0xff51afd7ed558ccdn) & MASK_64;
    hash ^= hash >> 33n;
    hash = (hash * 0xc4ceb9fe1a85ec53n) & MASK_64;
    hash ^= hash >> 33n;

    return hash;
  }

  /**
   * Computes a uniform 32-bit unsigned hash using FNV-1a + MurmurHash3 fmix32.
   * @param {unknown} item
   * @returns {number}
   */
  hash32(item) {
    const bytes = encoder.encode(String(item));
    let hash = (FNV_OFFSET_32 ^ bytes.length) >>> 0;

    for (let i = 0; i < bytes.length; i += 1) {
      hash ^= bytes[i];
      hash = Math.imul(hash, FNV_PRIME_32) >>> 0;
    }

    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x85ebca6b) >>> 0;
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
    hash ^= hash >>> 16;

    return hash >>> 0;
  }

  /**
   * Counts leading zero bits for a 64-bit BigInt or 32-bit unsigned number.
   * @param {bigint | number} hash
   * @returns {number}
   */
  countLeadingZeros(hash) {
    if (typeof hash === 'bigint') {
      const unsigned = BigInt.asUintN(64, hash);
      if (unsigned === 0n) return 64;
      const hi = Number(unsigned >> 32n);
      if (hi !== 0) return Math.clz32(hi);
      return 32 + Math.clz32(Number(unsigned & 0xffffffffn));
    }

    if (typeof hash === 'number' && Number.isFinite(hash)) {
      return Math.clz32(hash >>> 0);
    }

    throw new TypeError('hash must be a 64-bit BigInt or a 32-bit number.');
  }

  /**
   * Hashes an incoming stream item and updates the corresponding bucket register
   * with the maximum observed rank (leadingZeros + 1).
   * @param {unknown} item
   */
  add(item) {
    let bucketIndex;
    let leadingZeros;
    let hash;

    if (this.hashBits === 64) {
      hash = this.hash64(item);
      const shift = BigInt(64 - this.precision);
      bucketIndex = Number(hash >> shift);
      const remaining = BigInt.asUintN(64, hash << BigInt(this.precision));
      const maxZeros = 64 - this.precision;
      leadingZeros = Math.min(this.countLeadingZeros(remaining), maxZeros);
    } else {
      hash = this.hash32(item);
      bucketIndex = (hash >>> (32 - this.precision)) >>> 0;
      const remaining = (hash << this.precision) >>> 0;
      const maxZeros = 32 - this.precision;
      leadingZeros = Math.min(this.countLeadingZeros(remaining), maxZeros);
    }

    const rho = leadingZeros + 1;
    const prev = this.registers[bucketIndex];
    const updated = rho > prev;
    if (updated) {
      this.registers[bucketIndex] = rho;
    }
    this.totalProcessed += 1;

    return {
      item: String(item),
      hash,
      bucketIndex,
      leadingZeros,
      rho,
      updated,
      registerValue: this.registers[bucketIndex],
    };
  }

  /**
   * Estimates distinct element cardinality using harmonic mean across registers
   * with small-range Linear Counting and 32-bit large-range bias corrections.
   * @returns {number}
   */
  estimateCardinality() {
    let harmonicSum = 0;
    let zeroRegisters = 0;

    for (let i = 0; i < this.registerCount; i += 1) {
      const rank = this.registers[i];
      if (rank === 0) {
        zeroRegisters += 1;
      }
      harmonicSum += 2 ** -rank;
    }

    const rawEstimate = (this.alpha * this.registerCount * this.registerCount) / harmonicSum;

    if (rawEstimate <= 2.5 * this.registerCount && zeroRegisters > 0) {
      return Math.round(this.registerCount * Math.log(this.registerCount / zeroRegisters));
    }

    if (this.hashBits === 32 && rawEstimate > TWO_POW_32 / 30) {
      return Math.round(-TWO_POW_32 * Math.log(1 - rawEstimate / TWO_POW_32));
    }

    return Math.round(rawEstimate);
  }

  /**
   * Merges registers from another HyperLogLog instance via element-wise maximum.
   * Operation is commutative, associative, and idempotent.
   * @param {SupplyChainLogisticsHyperLogLog} otherHLL
   * @returns {SupplyChainLogisticsHyperLogLog}
   */
  mergeRegisters(otherHLL) {
    if (!otherHLL || !otherHLL.registers || otherHLL.registers.length !== this.registerCount) {
      throw new RangeError(
        `Cannot merge HyperLogLog instances: expected ${this.registerCount} registers.`
      );
    }

    for (let i = 0; i < this.registerCount; i += 1) {
      if (otherHLL.registers[i] > this.registers[i]) {
        this.registers[i] = otherHLL.registers[i];
      }
    }

    return this;
  }

  reset() {
    this.registers.fill(0);
    this.totalProcessed = 0;
  }

  getTheoreticalError() {
    return 1.04 / Math.sqrt(this.registerCount);
  }

  getStats() {
    let zeroRegisters = 0;
    let maxRho = 0;

    for (let i = 0; i < this.registerCount; i += 1) {
      const val = this.registers[i];
      if (val === 0) zeroRegisters += 1;
      if (val > maxRho) maxRho = val;
    }

    const nonZeroRegisters = this.registerCount - zeroRegisters;
    return {
      precision: this.precision,
      registerCount: this.registerCount,
      hashBits: this.hashBits,
      nonZeroRegisters,
      zeroRegisters,
      fillRatio: nonZeroRegisters / this.registerCount,
      maxRho,
      theoreticalError: this.getTheoreticalError(),
      estimatedCardinality: this.estimateCardinality(),
      memoryBytes: this.registers.byteLength,
      totalProcessed: this.totalProcessed,
    };
  }

  /**
   * Produces a 64-cell summary matrix for heatmap visualization.
   * When registerCount === 64 (p = 6), each cell maps 1:1 to a register.
   * For higher precisions, aggregates contiguous register blocks.
   * @param {number} cellCount
   */
  getHeatmapBuckets(cellCount = 64) {
    const bucketSize = Math.max(1, Math.floor(this.registerCount / cellCount));
    const totalCells = Math.min(cellCount, this.registerCount);
    const cells = [];

    for (let c = 0; c < totalCells; c += 1) {
      const start = c * bucketSize;
      const end = c === totalCells - 1 ? this.registerCount : start + bucketSize;
      let maxVal = 0;
      let sumVal = 0;
      let activeCount = 0;

      for (let i = start; i < end; i += 1) {
        const val = this.registers[i];
        if (val > maxVal) maxVal = val;
        if (val > 0) activeCount += 1;
        sumVal += val;
      }

      cells.push({
        cellIndex: c,
        startRegister: start,
        endRegister: end - 1,
        maxRho: maxVal,
        avgRho: sumVal / (end - start),
        activeCount,
        span: end - start,
      });
    }

    return cells;
  }
}

// Browser UI Controller
if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);

  let currentPrecision = 6;
  let currentHashBits = 64;
  let hll = new SupplyChainLogisticsHyperLogLog({
    precision: currentPrecision,
    hashBits: currentHashBits,
  });
  const exactSet = new Set();
  let lastIngest = null;
  let selectedCellIndex = null;
  let simulationSeed = 1;

  const formatHashHex = (hash, bits) => {
    const width = bits === 64 ? 16 : 8;
    const hex = typeof hash === 'bigint' ? hash.toString(16) : (hash >>> 0).toString(16);
    return `0x${hex.padStart(width, '0')}`;
  };

  const getIntensityClass = (rho) => {
    if (rho === 0) return 'rho-0';
    if (rho === 1) return 'rho-1';
    if (rho === 2) return 'rho-2';
    if (rho === 3) return 'rho-3';
    if (rho === 4) return 'rho-4';
    if (rho === 5) return 'rho-5';
    return 'rho-6';
  };

  const ingestValues = (values) => {
    for (const raw of values) {
      const token = String(raw).trim();
      if (!token) continue;
      exactSet.add(token);
      lastIngest = hll.add(token);
    }
    render();
  };

  const renderHeatmap = (stats) => {
    const grid = $('register-grid');
    if (!grid) return;

    const cells = hll.getHeatmapBuckets(64);
    const activeCellFromLast =
      lastIngest !== null ? Math.floor(lastIngest.bucketIndex / Math.max(1, stats.registerCount / 64)) : -1;

    grid.replaceChildren(
      ...cells.map((cell) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `register-cell ${getIntensityClass(cell.maxRho)}`;
        if (cell.cellIndex === activeCellFromLast) {
          btn.classList.add('is-recent');
        }
        if (cell.cellIndex === selectedCellIndex) {
          btn.classList.add('is-selected');
        }

        const label =
          cell.span === 1
            ? `R[${String(cell.startRegister).padStart(2, '0')}]`
            : `R[${cell.startRegister}-${cell.endRegister}]`;

        btn.title = `${label} | Max ρ: ${cell.maxRho} | Active: ${cell.activeCount}/${cell.span}`;
        btn.setAttribute('aria-label', `${label}, max rank ${cell.maxRho}`);

        const idxEl = document.createElement('span');
        idxEl.className = 'cell-index';
        idxEl.textContent = String(cell.cellIndex).padStart(2, '0');

        const valEl = document.createElement('span');
        valEl.className = 'cell-rho';
        valEl.textContent = String(cell.maxRho);

        btn.append(idxEl, valEl);
        btn.addEventListener('click', () => {
          selectedCellIndex = cell.cellIndex;
          renderInspector(cells[cell.cellIndex]);
          renderHeatmap(stats);
        });

        return btn;
      })
    );
  };

  const renderInspector = (selectedCell = null) => {
    const inspector = $('hash-inspector');
    if (!inspector) return;

    if (selectedCell) {
      const rangeText =
        selectedCell.span === 1
          ? `Register #${selectedCell.startRegister}`
          : `Registers #${selectedCell.startRegister}–#${selectedCell.endRegister} (${selectedCell.span} buckets)`;
      inspector.textContent =
        `[INSPECTING ${rangeText}]\n` +
        `Max Rank (ρ = clz + 1): ${selectedCell.maxRho}\n` +
        `Avg Rank: ${selectedCell.avgRho.toFixed(2)} | Active Registers: ${selectedCell.activeCount}/${selectedCell.span}`;
      return;
    }

    if (!lastIngest) {
      inspector.textContent =
        '[Engine Ready] Ingest a container ID, shipment SKU, or run a stream preset to inspect 32/64-bit register hashing.';
      return;
    }

    const status = lastIngest.updated
      ? `UPDATED register -> ${lastIngest.registerValue}`
      : `PRESERVED MAX (${lastIngest.registerValue} >= ${lastIngest.rho})`;

    inspector.textContent =
      `Item: "${lastIngest.item}"\n` +
      `Hash (${hll.hashBits}-bit): ${formatHashHex(lastIngest.hash, hll.hashBits)}\n` +
      `Bucket Index: #${lastIngest.bucketIndex} | Leading Zeros: ${lastIngest.leadingZeros} | Rank (ρ): ${lastIngest.rho}\n` +
      `Register State: ${status}`;
  };

  const render = () => {
    const stats = hll.getStats();
    const exactCount = exactSet.size;
    const estimate = stats.estimatedCardinality;
    const absDiff = Math.abs(estimate - exactCount);
    const relErrorPct = exactCount > 0 ? (absDiff / exactCount) * 100 : 0;
    const theoreticalPct = stats.theoreticalError * 100;

    $('stat-estimated').textContent = estimate.toLocaleString();
    $('stat-exact').textContent = exactCount.toLocaleString();
    $('stat-error-pct').textContent = exactCount > 0 ? `${relErrorPct.toFixed(2)}%` : '0.00%';
    $('stat-error-meta').textContent = `Theory ±${theoreticalPct.toFixed(2)}% (1.04/√${stats.registerCount})`;
    $('stat-registers-active').textContent = `${stats.nonZeroRegisters} / ${stats.registerCount}`;
    $('stat-memory').textContent = `${stats.memoryBytes} B buffer · ${stats.totalProcessed.toLocaleString()} events`;

    const badge = $('comparison-badge');
    badge.className = 'comparison-badge';
    if (exactCount === 0) {
      badge.textContent = 'AWAITING STREAM';
      badge.classList.add('badge-idle');
    } else if (relErrorPct <= 5) {
      badge.textContent = `WITHIN 5% BOUND (${relErrorPct.toFixed(2)}% ERR)`;
      badge.classList.add('badge-optimal');
    } else if (relErrorPct <= theoreticalPct * 1.5) {
      badge.textContent = `WITHIN THEORY σ (${relErrorPct.toFixed(2)}% ERR)`;
      badge.classList.add('badge-warn');
    } else {
      badge.textContent = `HIGH VARIANCE (${relErrorPct.toFixed(2)}% ERR)`;
      badge.classList.add('badge-alert');
    }

    $('heatmap-subtitle').textContent =
      stats.registerCount === 64
        ? 'Direct 1:1 view of all 64 bucket registers (p = 6). Each cell displays max observed rank ρ.'
        : `Rolled-up 64-cell heatmap over ${stats.registerCount.toLocaleString()} registers (p = ${stats.precision}, ${stats.registerCount / 64} buckets/cell).`;

    renderHeatmap(stats);
    renderInspector();
  };

  const reinitializeEngine = () => {
    selectedCellIndex = null;
    lastIngest = null;
    exactSet.clear();
    hll = new SupplyChainLogisticsHyperLogLog({
      precision: currentPrecision,
      hashBits: currentHashBits,
    });
    render();
  };

  $('ingest-single-btn')?.addEventListener('click', () => {
    const input = $('single-item-input');
    if (!input) return;
    const value = input.value.trim();
    if (!value) return;
    selectedCellIndex = null;
    ingestValues([value]);
    input.value = '';
  });

  $('single-item-input')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      $('ingest-single-btn')?.click();
    }
  });

  $('ingest-batch-btn')?.addEventListener('click', () => {
    const textarea = $('batch-stream-input');
    if (!textarea) return;
    const tokens = textarea.value
      .split(/[\n,;]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (!tokens.length) return;
    selectedCellIndex = null;
    ingestValues(tokens);
  });

  $('sim-containers-btn')?.addEventListener('click', () => {
    selectedCellIndex = null;
    const items = [];
    for (let i = 0; i < 100; i += 1) {
      items.push(`MSCU-${String(simulationSeed).padStart(6, '0')}-${i % 9}`);
      simulationSeed += 1;
    }
    ingestValues(items);
  });

  $('sim-manifest-btn')?.addEventListener('click', () => {
    selectedCellIndex = null;
    const items = [];
    const base = simulationSeed;
    for (let i = 0; i < 1000; i += 1) {
      // Introduce ~30% duplicate SKU scans across port gates
      const skuIndex = i % 10 < 3 ? base + (i % 70) : base + i;
      items.push(`SKU-LAX-${skuIndex}`);
    }
    simulationSeed += 1000;
    ingestValues(items);
  });

  $('sim-beacons-btn')?.addEventListener('click', () => {
    selectedCellIndex = null;
    const items = [];
    for (let i = 0; i < 10000; i += 1) {
      items.push(`RFID-BEACON-${simulationSeed + i}`);
    }
    simulationSeed += 10000;
    ingestValues(items);
  });

  $('merge-hub-btn')?.addEventListener('click', () => {
    selectedCellIndex = null;
    const partnerHLL = new SupplyChainLogisticsHyperLogLog({
      precision: currentPrecision,
      hashBits: currentHashBits,
    });
    const hubItems = [];
    for (let i = 0; i < 500; i += 1) {
      const id = `HUB-ROTTERDAM-${simulationSeed + i}`;
      hubItems.push(id);
      partnerHLL.add(id);
      exactSet.add(id);
    }
    simulationSeed += 500;
    hll.mergeRegisters(partnerHLL);
    hll.totalProcessed += hubItems.length;
    lastIngest = null;
    render();
    $('hash-inspector').textContent =
      `[DISTRIBUTED MERGE COMPLETE]\n` +
      `Merged 500 Rotterdam Hub cargo IDs via element-wise max(R_local[i], R_partner[i]).\n` +
      `Updated Cardinality Estimate: ${hll.estimateCardinality().toLocaleString()} (Exact Set: ${exactSet.size.toLocaleString()})`;
  });

  $('reset-engine-btn')?.addEventListener('click', reinitializeEngine);

  $('precision-select')?.addEventListener('change', (event) => {
    currentPrecision = Number(event.target.value);
    reinitializeEngine();
  });

  $('hash-bits-select')?.addEventListener('change', (event) => {
    currentHashBits = Number(event.target.value);
    reinitializeEngine();
  });

  render();
}
