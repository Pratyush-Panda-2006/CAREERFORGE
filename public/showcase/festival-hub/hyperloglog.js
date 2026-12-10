/**
 * Festival Hub (Pulse Wave 2026) — HyperLogLog Cardinality Estimator
 *
 * In-memory probabilistic distinct-element counter using 32-bit (FNV-1a + Murmur3 fmix32)
 * and 64-bit (FNV-1a + SplitMix64) hashing, bucket register maximum preservation,
 * harmonic mean cardinality estimation with LinearCounting small-range and 32-bit
 * large-range bias corrections, and idempotent register merging.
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

function computeAlpha(registerCount) {
  if (registerCount === 16) return 0.673;
  if (registerCount === 32) return 0.697;
  if (registerCount === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / registerCount);
}

export class FestivalHubHyperLogLog {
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
   * Computes a well-mixed unsigned 64-bit BigInt hash for an input item.
   */
  hash64(item) {
    const bytes = encodeItem(item);
    let h = FNV1A_64_OFFSET;
    for (let i = 0; i < bytes.length; i++) {
      h ^= BigInt(bytes[i]);
      h = (h * FNV1A_64_PRIME) & MASK_64;
    }
    // SplitMix64 avalanche finalizer
    h ^= h >> 30n;
    h = (h * 0xbf58476d1ce4e5b9n) & MASK_64;
    h ^= h >> 27n;
    h = (h * 0x94d049bb133111ebn) & MASK_64;
    h ^= h >> 31n;
    return h;
  }

  /**
   * Computes a well-mixed unsigned 32-bit integer hash for an input item.
   */
  hash32(item) {
    const bytes = encodeItem(item);
    let h = FNV1A_32_OFFSET;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, FNV1A_32_PRIME);
    }
    // Murmur3 fmix32 avalanche finalizer
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  /**
   * Hashes an item using the configured bit width (32 or 64).
   */
  hash(item) {
    return this.hashBits === 32 ? this.hash32(item) : this.hash64(item);
  }

  /**
   * Counts leading zero bits in a 32-bit unsigned integer or 64-bit BigInt hash.
   */
  countLeadingZeros(hash) {
    if (typeof hash === 'bigint') {
      const unsigned = BigInt.asUintN(64, hash);
      if (unsigned === 0n) return 64;
      const hi = Number(unsigned >> 32n);
      if (hi !== 0) {
        return Math.clz32(hi);
      }
      const lo = Number(unsigned & 0xffffffffn);
      return 32 + Math.clz32(lo);
    }
    if (typeof hash === 'number' && Number.isFinite(hash)) {
      return Math.clz32(hash >>> 0);
    }
    throw new TypeError('Hash must be a finite 32-bit number or 64-bit BigInt.');
  }

  /**
   * Ingests an item into the HyperLogLog sketch, preserving the maximum rank per bucket.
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
   * Computes the harmonic-mean cardinality estimate with LinearCounting small-range
   * and 32-bit collision large-range corrections.
   */
  estimateCardinality() {
    const m = this.registerCount;
    let harmonicSum = 0;
    let zeroRegisters = 0;

    for (let i = 0; i < m; i++) {
      const rank = this.registers[i];
      if (rank === 0) {
        zeroRegisters += 1;
      }
      harmonicSum += 2 ** -rank;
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
   * Merges another compatible HyperLogLog instance via element-wise register maximum.
   */
  mergeRegisters(otherHLL) {
    if (
      !otherHLL ||
      !(otherHLL.registers instanceof Uint8Array || Array.isArray(otherHLL.registers))
    ) {
      throw new TypeError('otherHLL must be a FestivalHubHyperLogLog instance.');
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
      const candidate = otherHLL.registers[i] ?? 0;
      if (candidate > this.registers[i]) {
        this.registers[i] = candidate;
      }
    }

    return this;
  }

  /**
   * Returns the theoretical relative standard error (1.04 / sqrt(m)) as a decimal.
   */
  theoreticalStandardError() {
    return 1.04 / Math.sqrt(this.registerCount);
  }

  /**
   * Resets all registers and counters to their initial zero state.
   */
  reset() {
    this.registers.fill(0);
    this.totalEvents = 0;
    this.lastUpdate = null;
  }
}

function buildHeatmapCells(hll) {
  const cellCount = 64;
  if (hll.registerCount === cellCount) {
    return Array.from(hll.registers, (value, index) => ({
      cellIndex: index,
      value,
      label: `R${String(index).padStart(2, '0')}`,
      startRegister: index,
      endRegister: index,
    }));
  }

  const groupSize = Math.max(1, Math.floor(hll.registerCount / cellCount));
  const cells = [];
  for (let c = 0; c < cellCount; c++) {
    const start = c * groupSize;
    const end = Math.min(hll.registerCount - 1, start + groupSize - 1);
    let maxVal = 0;
    for (let i = start; i <= end; i++) {
      if (hll.registers[i] > maxVal) maxVal = hll.registers[i];
    }
    cells.push({
      cellIndex: c,
      value: maxVal,
      label: start === end ? `R${start}` : `R${start}-${end}`,
      startRegister: start,
      endRegister: end,
    });
  }
  return cells;
}

function rankIntensityLevel(rank) {
  if (rank <= 0) return 0;
  if (rank <= 2) return 1;
  if (rank <= 4) return 2;
  if (rank <= 7) return 3;
  if (rank <= 11) return 4;
  return 5;
}

function parseStreamTokens(rawText) {
  return rawText
    .split(/[\n,]+/)
    .map(token => token.trim())
    .filter(Boolean);
}

function mountHyperLogLogLab() {
  const root = document.querySelector('[data-hll-lab]');
  if (!root) return;

  const get = id => root.querySelector(`#${id}`);
  const precisionSelect = get('precision-select');
  const hashBitsSelect = get('hash-bits-select');
  const streamInput = get('stream-input');
  const ingestForm = get('ingest-form');
  const heatmapGrid = get('heatmap-grid');
  const comparisonBadge = get('comparison-badge');
  const statusEl = get('status-readout');

  let exactSet = new Set();
  let streamSequence = 0;
  let lastActiveCell = -1;
  let engine = new FestivalHubHyperLogLog({
    precision: Number(precisionSelect.value),
    hashBits: Number(hashBitsSelect.value),
  });

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function renderHeatmap(cells) {
    const fragment = document.createDocumentFragment();
    for (const cell of cells) {
      const tile = document.createElement('div');
      tile.className = 'bucket-cell';
      if (cell.cellIndex === lastActiveCell) {
        tile.classList.add('is-active');
      }
      tile.dataset.intensity = String(rankIntensityLevel(cell.value));
      tile.setAttribute(
        'title',
        `${cell.label}: max rank ρ=${cell.value}`
      );
      tile.setAttribute(
        'aria-label',
        `Bucket ${cell.label}, leading zero rank ${cell.value}`
      );

      const indexSpan = document.createElement('span');
      indexSpan.className = 'bucket-id';
      indexSpan.textContent = cell.label;

      const rankSpan = document.createElement('span');
      rankSpan.className = 'bucket-rank';
      rankSpan.textContent = String(cell.value);

      tile.append(indexSpan, rankSpan);
      fragment.appendChild(tile);
    }
    heatmapGrid.replaceChildren(fragment);
  }

  function render() {
    const estimated = engine.estimateCardinality();
    const exact = exactSet.size;
    const total = engine.totalEvents;
    const delta = estimated - exact;
    const relErrorPct = exact === 0 ? 0 : (Math.abs(delta) / exact) * 100;
    const theoreticalPct = engine.theoreticalStandardError() * 100;

    let nonZero = 0;
    for (let i = 0; i < engine.registerCount; i++) {
      if (engine.registers[i] > 0) nonZero += 1;
    }

    get('estimated-count').textContent = estimated.toLocaleString();
    get('exact-count').textContent = exact.toLocaleString();
    get('total-events').textContent = total.toLocaleString();
    get('active-buckets').textContent = `${nonZero} / ${engine.registerCount}`;
    get('error-margin-value').textContent =
      exact === 0 ? '0.00%' : `${relErrorPct.toFixed(2)}%`;
    get('error-bound-note').textContent =
      `Theoretical SE: ±${theoreticalPct.toFixed(2)}% (m=${engine.registerCount})`;

    if (exact === 0) {
      comparisonBadge.textContent = 'IDLE STREAM';
      comparisonBadge.dataset.state = 'neutral';
    } else if (delta === 0) {
      comparisonBadge.textContent = 'EXACT MATCH';
      comparisonBadge.dataset.state = 'optimal';
    } else if (relErrorPct <= Math.max(5, theoreticalPct * 1.5)) {
      const sign = delta > 0 ? '+' : '';
      comparisonBadge.textContent = `WITHIN BOUND (${sign}${delta})`;
      comparisonBadge.dataset.state = 'optimal';
    } else {
      const sign = delta > 0 ? '+' : '';
      comparisonBadge.textContent = `VARIANCE DRIFT (${sign}${delta})`;
      comparisonBadge.dataset.state = 'drift';
    }

    if (engine.lastUpdate) {
      get('last-hash').textContent = engine.lastUpdate.hashHex;
      get('last-bucket').textContent =
        `R${engine.lastUpdate.bucketIndex} · ρ=${engine.lastUpdate.rank}`;
    } else {
      get('last-hash').textContent = '—';
      get('last-bucket').textContent = '—';
    }

    const cells = buildHeatmapCells(engine);
    renderHeatmap(cells);
  }

  function updateActiveCellFromBucket(bucketIndex) {
    if (engine.registerCount === 64) {
      lastActiveCell = bucketIndex;
    } else {
      const groupSize = Math.max(1, Math.floor(engine.registerCount / 64));
      lastActiveCell = Math.min(63, Math.floor(bucketIndex / groupSize));
    }
  }

  function ingestItems(items) {
    if (items.length === 0) return;
    let lastRes = null;
    for (const item of items) {
      exactSet.add(item);
      lastRes = engine.add(item);
    }
    if (lastRes) {
      updateActiveCellFromBucket(lastRes.bucketIndex);
    }
    render();
    setStatus(
      `Ingested ${items.length.toLocaleString()} item(s). Estimate: ${engine
        .estimateCardinality()
        .toLocaleString()} vs Exact: ${exactSet.size.toLocaleString()}.`
    );
  }

  function reinitializeEngine() {
    const previousItems = Array.from(exactSet);
    engine = new FestivalHubHyperLogLog({
      precision: Number(precisionSelect.value),
      hashBits: Number(hashBitsSelect.value),
    });
    lastActiveCell = -1;
    let lastRes = null;
    for (const item of previousItems) {
      lastRes = engine.add(item);
    }
    if (lastRes) {
      updateActiveCellFromBucket(lastRes.bucketIndex);
    }
    render();
    setStatus(
      `Reconfigured to p=${engine.precision} (${engine.registerCount} registers, ${engine.hashBits}-bit hash).`
    );
  }

  ingestForm.addEventListener('submit', event => {
    event.preventDefault();
    const tokens = parseStreamTokens(streamInput.value);
    if (tokens.length === 0) {
      setStatus('Enter at least one wristband ID or comma-separated stream token.');
      return;
    }
    ingestItems(tokens);
    streamInput.value = '';
  });

  get('burst-100').addEventListener('click', () => {
    const batch = [];
    for (let i = 0; i < 100; i++) {
      streamSequence += 1;
      batch.push(`rfid-gate-${streamSequence}`);
    }
    ingestItems(batch);
  });

  get('burst-1000').addEventListener('click', () => {
    const batch = [];
    for (let i = 0; i < 1000; i++) {
      streamSequence += 1;
      batch.push(`stage-ping-${streamSequence}`);
    }
    ingestItems(batch);
  });

  get('burst-duplicates').addEventListener('click', () => {
    if (exactSet.size === 0) {
      const seedBatch = [];
      for (let i = 0; i < 50; i++) {
        streamSequence += 1;
        seedBatch.push(`vip-pass-${streamSequence}`);
      }
      ingestItems(seedBatch);
    }
    const existing = Array.from(exactSet);
    const duplicates = [];
    for (let i = 0; i < 500; i++) {
      duplicates.push(existing[i % existing.length]);
    }
    ingestItems(duplicates);
  });

  get('merge-stage').addEventListener('click', () => {
    const peer = new FestivalHubHyperLogLog({
      precision: engine.precision,
      hashBits: engine.hashBits,
    });
    for (let i = 0; i < 250; i++) {
      const id = `neon-dome-${streamSequence + i + 1}`;
      peer.add(id);
      exactSet.add(id);
    }
    streamSequence += 250;
    engine.mergeRegisters(peer);
    engine.totalEvents += peer.totalEvents;
    lastActiveCell = -1;
    render();
    setStatus('Merged 250 Neon Dome peer registers using element-wise max.');
  });

  get('reset-btn').addEventListener('click', () => {
    engine.reset();
    exactSet = new Set();
    streamSequence = 0;
    lastActiveCell = -1;
    render();
    setStatus('HyperLogLog registers and stream history cleared.');
  });

  precisionSelect.addEventListener('change', reinitializeEngine);
  hashBitsSelect.addEventListener('change', reinitializeEngine);

  render();
}

if (typeof document !== 'undefined') {
  mountHyperLogLogLab();
}
