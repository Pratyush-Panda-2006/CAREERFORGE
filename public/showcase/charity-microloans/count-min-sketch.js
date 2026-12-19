/**
 * MICRO-IMPACT // Charity Microloans Count-Min Sketch Engine & Interactive UI
 *
 * Sub-linear probabilistic streaming frequency estimator with:
 * - Epsilon / Delta optimal dimension sizing: w = ceil(e / epsilon), d = ceil(ln(1 / delta))
 * - Pairwise-independent universal hash rows: h_r(x) = ((a_r * H(x) + b_r) mod P) mod w
 * - Optional Estan-Varghese conservative update mode to minimize overestimation
 * - Point frequency upper-bound queries with collision path inspection
 * - Bounded Indexed Min-Heap for Top-K heavy-hitter tracking
 * - Associative/commutative sketch merge across matching shards
 */

const HASH_PRIME = 2147483647n; // Mersenne prime 2^31 - 1
const HASH_PRIME_NUMBER = 2147483647;
const DEFAULT_SEED = 0x5f3759df;

/**
 * Deterministic Mulberry32 PRNG so hash coefficients are reproducible across shards.
 * @param {number} seed
 * @returns {() => number}
 */
function createSeededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Compute a deterministic 31-bit non-negative base hash for any item key.
 * Uses FNV-1a with final Murmur-style avalanche mixing before reducing mod P.
 * @param {string} str
 * @returns {bigint}
 */
function computeBaseHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Avalanche mix to decorrelate short/sequential keys like "a", "b", "loan:1", "loan:2"
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return BigInt(h >>> 0) % HASH_PRIME;
}

/**
 * Normalize an item identifier to a string key.
 * @param {unknown} item
 * @returns {string}
 */
function normalizeKey(item) {
  if (item === null || item === undefined) {
    throw new TypeError('Item key must not be null or undefined');
  }
  return String(item);
}

/**
 * Bounded Indexed Min-Heap keyed by estimated frequency for Top-K heavy hitters.
 * Supports O(log K) insert, peek, replaceMin, and in-place upsert.
 */
export class IndexedMinHeap {
  /**
   * @param {number} capacity
   */
  constructor(capacity = 50) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError('Heap capacity must be a positive integer');
    }
    this.capacity = capacity;
    /** @type {Array<{ key: string, estimate: number }>} */
    this.nodes = [];
    /** @type {Map<string, number>} */
    this.positions = new Map();
  }

  get size() {
    return this.nodes.length;
  }

  peek() {
    return this.nodes.length > 0 ? this.nodes[0] : null;
  }

  has(key) {
    return this.positions.has(key);
  }

  keys() {
    return this.nodes.map((node) => node.key);
  }

  clear() {
    this.nodes.length = 0;
    this.positions.clear();
  }

  /**
   * Compare two heap entries so the smallest estimate (and lexicographically
   * largest key on ties) sits at the root and gets evicted first.
   */
  #isLess(i, j) {
    const a = this.nodes[i];
    const b = this.nodes[j];
    if (a.estimate !== b.estimate) return a.estimate < b.estimate;
    return a.key.localeCompare(b.key) > 0;
  }

  #swap(i, j) {
    const tmp = this.nodes[i];
    this.nodes[i] = this.nodes[j];
    this.nodes[j] = tmp;
    this.positions.set(this.nodes[i].key, i);
    this.positions.set(this.nodes[j].key, j);
  }

  #siftUp(index) {
    let i = index;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.#isLess(i, parent)) break;
      this.#swap(i, parent);
      i = parent;
    }
  }

  #siftDown(index) {
    let i = index;
    const len = this.nodes.length;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;
      if (left < len && this.#isLess(left, smallest)) smallest = left;
      if (right < len && this.#isLess(right, smallest)) smallest = right;
      if (smallest === i) break;
      this.#swap(i, smallest);
      i = smallest;
    }
  }

  /**
   * Insert or update a candidate entry while respecting the heap capacity bound.
   * @param {string} key
   * @param {number} estimate
   * @returns {boolean} True if key is tracked in the heap after the operation.
   */
  upsert(key, estimate) {
    const existingIdx = this.positions.get(key);
    if (existingIdx !== undefined) {
      const prev = this.nodes[existingIdx].estimate;
      this.nodes[existingIdx].estimate = estimate;
      if (estimate < prev) {
        this.#siftUp(existingIdx);
      } else {
        this.#siftDown(existingIdx);
      }
      return true;
    }

    if (this.nodes.length < this.capacity) {
      const idx = this.nodes.length;
      this.nodes.push({ key, estimate });
      this.positions.set(key, idx);
      this.#siftUp(idx);
      return true;
    }

    const minRoot = this.nodes[0];
    const shouldReplace =
      estimate > minRoot.estimate ||
      (estimate === minRoot.estimate && key.localeCompare(minRoot.key) < 0);

    if (shouldReplace) {
      this.positions.delete(minRoot.key);
      this.nodes[0] = { key, estimate };
      this.positions.set(key, 0);
      this.#siftDown(0);
      return true;
    }

    return false;
  }

  /**
   * Refresh priorities for all currently tracked entries using an estimator function.
   * @param {(key: string) => number} estimateFn
   */
  refresh(estimateFn) {
    for (let i = 0; i < this.nodes.length; i += 1) {
      this.nodes[i].estimate = estimateFn(this.nodes[i].key);
    }
    for (let i = (this.nodes.length >> 1) - 1; i >= 0; i -= 1) {
      this.#siftDown(i);
    }
  }

  /**
   * Extract a sorted snapshot (descending by estimate) without mutating the heap.
   * @returns {Array<{ key: string, estimate: number }>}
   */
  toSortedDescending() {
    return this.nodes
      .map((node) => ({ key: node.key, estimate: node.estimate }))
      .sort((a, b) => b.estimate - a.estimate || a.key.localeCompare(b.key));
  }
}

/**
 * Compute optimal Count-Min Sketch dimensions for error tolerance epsilon and
 * failure probability delta.
 * @param {number} epsilon Relative error factor in (0, 1)
 * @param {number} delta Failure probability in (0, 1)
 * @returns {{ width: number, depth: number }}
 */
export function computeOptimalDimensions(epsilon, delta) {
  if (typeof epsilon !== 'number' || !Number.isFinite(epsilon) || epsilon <= 0 || epsilon >= 1) {
    throw new RangeError('epsilon must be a finite number strictly between 0 and 1');
  }
  if (typeof delta !== 'number' || !Number.isFinite(delta) || delta <= 0 || delta >= 1) {
    throw new RangeError('delta must be a finite number strictly between 0 and 1');
  }
  return {
    width: Math.max(1, Math.ceil(Math.E / epsilon)),
    depth: Math.max(1, Math.ceil(Math.log(1 / delta))),
  };
}

/**
 * Probabilistic streaming frequency estimator for Charity Microloans.
 */
export class CharityMicroloansCountMinSketch {
  /**
   * @param {number} [epsilon=0.05] Error tolerance (controls width w = ceil(e / epsilon))
   * @param {number} [delta=0.01] Failure probability (controls depth d = ceil(ln(1 / delta)))
   * @param {object} [options]
   * @param {boolean} [options.conservative=true] Enable Estan-Varghese conservative updates
   * @param {number} [options.seed=0x5f3759df] Seed for pairwise-independent hash rows
   * @param {number} [options.heavyHitterCapacity=64] Max items retained in streaming min-heap
   * @param {number} [options.width] Optional explicit column width override
   * @param {number} [options.depth] Optional explicit row depth override
   */
  constructor(epsilon = 0.05, delta = 0.01, options = {}) {
    const dims = computeOptimalDimensions(epsilon, delta);
    const width = options.width ?? dims.width;
    const depth = options.depth ?? dims.depth;

    if (!Number.isInteger(width) || width < 1) {
      throw new RangeError('width must be a positive integer');
    }
    if (!Number.isInteger(depth) || depth < 1) {
      throw new RangeError('depth must be a positive integer');
    }

    this.epsilon = epsilon;
    this.delta = delta;
    this.width = width;
    this.depth = depth;
    this.prime = HASH_PRIME_NUMBER;
    this.seed = (options.seed ?? DEFAULT_SEED) >>> 0;
    this.conservative = options.conservative ?? true;
    this.heavyHitterCapacity = Math.max(8, Math.floor(options.heavyHitterCapacity ?? 64));

    /** @type {Float64Array[]} */
    this.table = Array.from({ length: this.depth }, () => new Float64Array(this.width));
    /** @type {Map<string, number>} Exact reference counts strictly for error auditing */
    this.exact = new Map();
    this.totalCount = 0;

    // Generate pairwise-independent hash coefficients (a_r, b_r) for each row:
    // h_r(x) = ((a_r * H(x) + b_r) mod P) mod w, with 1 <= a_r < P and 0 <= b_r < P.
    const rng = createSeededRng(this.seed);
    /** @type {bigint[]} */
    this.#coeffA = [];
    /** @type {bigint[]} */
    this.#coeffB = [];
    for (let r = 0; r < this.depth; r += 1) {
      const a = 1 + Math.floor(rng() * (HASH_PRIME_NUMBER - 2));
      const b = Math.floor(rng() * (HASH_PRIME_NUMBER - 1));
      this.#coeffA.push(BigInt(a));
      this.#coeffB.push(BigInt(b));
    }

    this.#widthBig = BigInt(this.width);
    this.#heap = new IndexedMinHeap(this.heavyHitterCapacity);
    this.#lastUpdated = null;
  }

  /** @type {bigint[]} */
  #coeffA;
  /** @type {bigint[]} */
  #coeffB;
  /** @type {bigint} */
  #widthBig;
  /** @type {IndexedMinHeap} */
  #heap;
  /** @type {{ key: string, count: number, indices: number[], minBefore: number, minAfter: number } | null} */
  #lastUpdated;

  /**
   * Construct a sketch directly from explicit (width, depth) dimensions while
   * deriving matching theoretical epsilon and delta guarantees.
   * @param {number} width
   * @param {number} depth
   * @param {object} [options]
   */
  static fromDimensions(width, depth, options = {}) {
    if (!Number.isInteger(width) || width < 3) {
      throw new RangeError('width must be an integer >= 3');
    }
    if (!Number.isInteger(depth) || depth < 1) {
      throw new RangeError('depth must be a positive integer');
    }
    const derivedEpsilon = Math.min(0.999, Math.E / width);
    const derivedDelta = Math.min(0.999, Math.exp(-depth));
    return new CharityMicroloansCountMinSketch(derivedEpsilon, derivedDelta, {
      ...options,
      width,
      depth,
    });
  }

  /**
   * Hash a normalized item string into row `r` using pairwise-independent linear congruence.
   * @param {bigint} baseHash
   * @param {number} row
   * @returns {number}
   */
  #hashWithBase(baseHash, row) {
    const linear = (this.#coeffA[row] * baseHash + this.#coeffB[row]) % HASH_PRIME;
    return Number(linear % this.#widthBig);
  }

  /**
   * Return the array of hashed column indices across all `d` rows for an item.
   * @param {unknown} item
   * @returns {number[]}
   */
  getHashIndices(item) {
    const key = normalizeKey(item);
    const baseHash = computeBaseHash(key);
    const indices = new Array(this.depth);
    for (let r = 0; r < this.depth; r += 1) {
      indices[r] = this.#hashWithBase(baseHash, r);
    }
    return indices;
  }

  /**
   * Return a safe copy of the pairwise-independent hash parameters for inspection.
   * @returns {Array<{ row: number, a: number, b: number, prime: number }>}
   */
  getRowHashParams() {
    const params = [];
    for (let r = 0; r < this.depth; r += 1) {
      params.push({
        row: r,
        a: Number(this.#coeffA[r]),
        b: Number(this.#coeffB[r]),
        prime: this.prime,
      });
    }
    return params;
  }

  /**
   * Return the last increment metadata for UI highlighting.
   */
  getLastUpdate() {
    return this.#lastUpdated ? { ...this.#lastUpdated, indices: [...this.#lastUpdated.indices] } : null;
  }

  /**
   * Record `count` occurrences of `item` in the stream.
   * In conservative update mode, only counters strictly below `currentMin + count`
   * are raised to `currentMin + count`, dramatically reducing collision bloat while
   * preserving the deterministic never-underestimate invariant.
   * @param {unknown} item
   * @param {number} [count=1]
   * @returns {number} Updated point estimate for `item`
   */
  increment(item, count = 1) {
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
      throw new RangeError('Count-Min Sketch requires finite non-negative increments');
    }
    const key = normalizeKey(item);
    const baseHash = computeBaseHash(key);
    const indices = new Array(this.depth);

    let minBefore = Infinity;
    for (let r = 0; r < this.depth; r += 1) {
      const col = this.#hashWithBase(baseHash, r);
      indices[r] = col;
      const val = this.table[r][col];
      if (val < minBefore) minBefore = val;
    }

    let minAfter = Infinity;
    if (count > 0) {
      if (this.conservative) {
        const target = minBefore + count;
        for (let r = 0; r < this.depth; r += 1) {
          const col = indices[r];
          if (this.table[r][col] < target) {
            this.table[r][col] = target;
          }
          if (this.table[r][col] < minAfter) {
            minAfter = this.table[r][col];
          }
        }
      } else {
        for (let r = 0; r < this.depth; r += 1) {
          const col = indices[r];
          this.table[r][col] += count;
          if (this.table[r][col] < minAfter) {
            minAfter = this.table[r][col];
          }
        }
      }

      this.totalCount += count;
      this.exact.set(key, (this.exact.get(key) ?? 0) + count);
      this.#heap.upsert(key, minAfter);
    } else {
      minAfter = minBefore;
    }

    this.#lastUpdated = { key, count, indices, minBefore, minAfter };
    return minAfter;
  }

  /**
   * Return the upper-bound frequency estimate for `item` (minimum across all rows).
   * Guaranteed invariant: `estimate(item) >= exact(item)`.
   * @param {unknown} item
   * @returns {number}
   */
  estimate(item) {
    const key = normalizeKey(item);
    const baseHash = computeBaseHash(key);
    let minVal = Infinity;
    for (let r = 0; r < this.depth; r += 1) {
      const col = this.#hashWithBase(baseHash, r);
      const val = this.table[r][col];
      if (val < minVal) minVal = val;
    }
    return minVal;
  }

  /**
   * Return detailed per-row lookup diagnostics for a point query.
   * @param {unknown} item
   */
  inspect(item) {
    const key = normalizeKey(item);
    const baseHash = computeBaseHash(key);
    const rows = [];
    let minVal = Infinity;

    for (let r = 0; r < this.depth; r += 1) {
      const col = this.#hashWithBase(baseHash, r);
      const value = this.table[r][col];
      if (value < minVal) minVal = value;
      rows.push({ row: r, col, value, isMin: false });
    }

    for (let r = 0; r < rows.length; r += 1) {
      rows[r].isMin = rows[r].value === minVal;
    }

    const exact = this.exact.get(key) ?? 0;
    const delta = minVal - exact;
    const epsilonBound = this.epsilon * this.totalCount;

    return {
      key,
      estimate: minVal,
      exact,
      delta,
      epsilonBound,
      withinBound: delta <= epsilonBound + 1e-9,
      share: this.totalCount > 0 ? exact / this.totalCount : 0,
      rows,
    };
  }

  /**
   * Verify whether this sketch is hash-compatible for merging with another sketch.
   * @param {CharityMicroloansCountMinSketch} otherSketch
   * @returns {boolean}
   */
  isCompatibleWith(otherSketch) {
    if (!(otherSketch instanceof CharityMicroloansCountMinSketch)) return false;
    if (this.width !== otherSketch.width || this.depth !== otherSketch.depth) return false;
    if (this.prime !== otherSketch.prime) return false;
    for (let r = 0; r < this.depth; r += 1) {
      if (this.#coeffA[r] !== otherSketch.#coeffA[r]) return false;
      if (this.#coeffB[r] !== otherSketch.#coeffB[r]) return false;
    }
    return true;
  }

  /**
   * Merge another dimension- and hash-compatible sketch into this sketch in place.
   * Counter-wise addition satisfies exact additivity in standard mode and preserves
   * the never-underestimate invariant in both standard and conservative modes.
   * @param {CharityMicroloansCountMinSketch} otherSketch
   * @returns {CharityMicroloansCountMinSketch} `this` for chaining
   */
  merge(otherSketch) {
    if (!(otherSketch instanceof CharityMicroloansCountMinSketch)) {
      throw new TypeError('merge() requires another CharityMicroloansCountMinSketch instance');
    }
    if (otherSketch.width !== this.width || otherSketch.depth !== this.depth) {
      throw new Error(
        `Cannot merge sketches with mismatched dimensions (${this.depth}x${this.width} vs ${otherSketch.depth}x${otherSketch.width})`
      );
    }
    if (!this.isCompatibleWith(otherSketch)) {
      throw new Error('Cannot merge sketches with incompatible hash row parameters (different seed)');
    }

    for (let r = 0; r < this.depth; r += 1) {
      const targetRow = this.table[r];
      const sourceRow = otherSketch.table[r];
      for (let c = 0; c < this.width; c += 1) {
        targetRow[c] += sourceRow[c];
      }
    }

    this.totalCount += otherSketch.totalCount;

    for (const [k, v] of otherSketch.exact.entries()) {
      this.exact.set(k, (this.exact.get(k) ?? 0) + v);
    }

    // Rebuild bounded heap from union of tracked candidates with fresh estimates
    const candidateKeys = new Set([
      ...this.#heap.keys(),
      ...otherSketch.#heap.keys(),
    ]);
    this.#heap.clear();
    for (const key of candidateKeys) {
      this.#heap.upsert(key, this.estimate(key));
    }

    this.#lastUpdated = null;
    return this;
  }

  /**
   * Retrieve the top-K heavy hitters using the bounded indexed min-heap.
   * @param {number} [k=5]
   * @returns {Array<{ rank: number, key: string, estimate: number, exact: number, delta: number, errorRate: number, share: number }>}
   */
  getHeavyHitters(k = 5) {
    const limit = Math.max(0, Math.floor(k));
    if (limit === 0) return [];

    // Refresh current heap priorities in case colliding increments raised estimates
    this.#heap.refresh((key) => this.estimate(key));

    let candidates;
    if (limit <= this.#heap.size || this.#heap.size === this.exact.size) {
      candidates = this.#heap.toSortedDescending();
    } else {
      // If caller asks for more items than the streaming heap cap, evaluate using a temporary heap
      const tempHeap = new IndexedMinHeap(Math.min(limit, Math.max(1, this.exact.size)));
      for (const key of this.exact.keys()) {
        tempHeap.upsert(key, this.estimate(key));
      }
      candidates = tempHeap.toSortedDescending();
    }

    return candidates.slice(0, limit).map((entry, idx) => {
      const exact = this.exact.get(entry.key) ?? 0;
      const delta = entry.estimate - exact;
      return {
        rank: idx + 1,
        key: entry.key,
        estimate: entry.estimate,
        exact,
        delta,
        errorRate: exact > 0 ? delta / exact : 0,
        share: this.totalCount > 0 ? entry.estimate / this.totalCount : 0,
      };
    });
  }

  /**
   * Return the current min-heap threshold (minimum estimated count among tracked heavy hitters).
   * @returns {{ key: string, estimate: number } | null}
   */
  getHeapThreshold() {
    this.#heap.refresh((key) => this.estimate(key));
    const root = this.#heap.peek();
    return root ? { key: root.key, estimate: root.estimate } : null;
  }

  /**
   * Return the full comparison table of tracked exact keys vs sketch estimates.
   */
  getFrequencyTable() {
    const bound = this.epsilon * this.totalCount;
    const rows = [];
    for (const [key, exact] of this.exact.entries()) {
      const est = this.estimate(key);
      const delta = est - exact;
      rows.push({
        key,
        exact,
        estimate: est,
        delta,
        withinBound: delta <= bound + 1e-9,
        share: this.totalCount > 0 ? exact / this.totalCount : 0,
      });
    }
    rows.sort((a, b) => b.estimate - a.estimate || b.exact - a.exact || a.key.localeCompare(b.key));
    return rows;
  }

  /**
   * Return aggregate memory, accuracy, and utilization metrics.
   */
  getStats() {
    const cells = this.depth * this.width;
    const sketchBytes = cells * 8; // Float64Array storage
    // Rough reference map cost: ~96 bytes per entry (key string + Map bucket + counter)
    const exactBytes = this.exact.size * 96;
    const compressionRatio = exactBytes > 0 ? exactBytes / sketchBytes : 0;

    let nonZeroCells = 0;
    let maxCellValue = 0;
    for (let r = 0; r < this.depth; r += 1) {
      const row = this.table[r];
      for (let c = 0; c < this.width; c += 1) {
        const v = row[c];
        if (v > 0) nonZeroCells += 1;
        if (v > maxCellValue) maxCellValue = v;
      }
    }

    let maxOverestimation = 0;
    let sumOverestimation = 0;
    let exactMatches = 0;
    let withinBoundCount = 0;
    const epsilonBound = this.epsilon * this.totalCount;

    for (const [key, exact] of this.exact.entries()) {
      const delta = this.estimate(key) - exact;
      if (delta === 0) exactMatches += 1;
      if (delta > maxOverestimation) maxOverestimation = delta;
      if (delta <= epsilonBound + 1e-9) withinBoundCount += 1;
      sumOverestimation += delta;
    }

    const uniqueKeys = this.exact.size;
    return {
      epsilon: this.epsilon,
      delta: this.delta,
      width: this.width,
      depth: this.depth,
      cells,
      sketchBytes,
      exactBytes,
      compressionRatio,
      totalCount: this.totalCount,
      uniqueKeys,
      heapSize: this.#heap.size,
      heapCapacity: this.heavyHitterCapacity,
      nonZeroCells,
      fillFactor: cells > 0 ? nonZeroCells / cells : 0,
      maxCellValue,
      maxOverestimation,
      avgOverestimation: uniqueKeys > 0 ? sumOverestimation / uniqueKeys : 0,
      exactMatchRate: uniqueKeys > 0 ? exactMatches / uniqueKeys : 1,
      withinBoundRate: uniqueKeys > 0 ? withinBoundCount / uniqueKeys : 1,
      epsilonBound,
      conservative: this.conservative,
      seed: this.seed,
    };
  }

  /**
   * Create a deep independent copy of this sketch.
   * @returns {CharityMicroloansCountMinSketch}
   */
  clone() {
    const copy = new CharityMicroloansCountMinSketch(this.epsilon, this.delta, {
      width: this.width,
      depth: this.depth,
      seed: this.seed,
      conservative: this.conservative,
      heavyHitterCapacity: this.heavyHitterCapacity,
    });
    for (let r = 0; r < this.depth; r += 1) {
      copy.table[r].set(this.table[r]);
    }
    for (const [k, v] of this.exact.entries()) {
      copy.exact.set(k, v);
    }
    copy.totalCount = this.totalCount;
    for (const key of this.#heap.keys()) {
      copy.#heap.upsert(key, copy.estimate(key));
    }
    return copy;
  }

  /**
   * Reset all counters, exact reference tracking, and the heavy-hitter heap.
   */
  reset() {
    for (let r = 0; r < this.depth; r += 1) {
      this.table[r].fill(0);
    }
    this.exact.clear();
    this.#heap.clear();
    this.totalCount = 0;
    this.#lastUpdated = null;
  }
}

/* -------------------------------------------------------------------------- */
/* Browser UI Controller (never runs in Node unit test environments)          */
/* -------------------------------------------------------------------------- */

const MICROLOAN_CATALOG = [
  { key: 'sector:clean-water', label: 'Clean Water', weight: 32 },
  { key: 'borrower:kenya-solar', label: 'Kenya Solar', weight: 26 },
  { key: 'sector:agri-seeds', label: 'Agri Seeds', weight: 22 },
  { key: 'repay:auto-mpesa', label: 'Auto M-Pesa', weight: 18 },
  { key: 'borrower:peru-textiles', label: 'Peru Textiles', weight: 15 },
  { key: 'sector:women-health', label: 'Women Health', weight: 12 },
  { key: 'grant:match-fund', label: 'Match Fund', weight: 10 },
  { key: 'corridor:ke-ug-relay', label: 'KE→UG Relay', weight: 8 },
  { key: 'borrower:india-dairy', label: 'India Dairy', weight: 7 },
  { key: 'sector:micro-retail', label: 'Micro Retail', weight: 6 },
  { key: 'repay:coop-batch', label: 'Co-op Batch', weight: 5 },
  { key: 'borrower:ghana-cocoa', label: 'Ghana Cocoa', weight: 4 },
  { key: 'corridor:pe-bo-fx', label: 'PE→BO FX', weight: 3 },
  { key: 'sector:school-kits', label: 'School Kits', weight: 2.5 },
  { key: 'grant:drought-relief', label: 'Drought Relief', weight: 2 },
  { key: 'borrower:nepal-looms', label: 'Nepal Looms', weight: 1.5 },
  { key: 'sector:cold-storage', label: 'Cold Storage', weight: 1.2 },
  { key: 'audit:kyc-tier2', label: 'KYC Tier 2', weight: 1 },
  { key: 'corridor:ph-id-fast', label: 'PH→ID Fast', weight: 0.9 },
  { key: 'borrower:senegal-fisher', label: 'Senegal Fisher', weight: 0.8 },
];

const SHARD_B_EVENTS = [
  ['sector:clean-water', 14],
  ['borrower:india-dairy', 19],
  ['grant:drought-relief', 11],
  ['borrower:nepal-looms', 16],
  ['corridor:ph-id-fast', 9],
  ['sector:school-kits', 7],
];

const PRESET_CONFIGS = {
  tight: { epsilon: 0.08, delta: 0.02, label: 'Tight (ε=0.08, δ=0.02)' },
  balanced: { epsilon: 0.12, delta: 0.05, label: 'Balanced (ε=0.12, δ=0.05)' },
  compact: { epsilon: 0.2, delta: 0.05, label: 'Compact (ε=0.20, δ=0.05)' },
  stress: { epsilon: 0.35, delta: 0.15, label: 'High Collision (ε=0.35, δ=0.15)' },
};

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatNumber(n) {
  return Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(1);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function getDeltaTone(delta, epsilonBound) {
  if (delta === 0) return { cls: 'delta-exact', label: 'EXACT +0' };
  if (delta <= Math.max(1, epsilonBound * 0.5)) return { cls: 'delta-low', label: `+${formatNumber(delta)}` };
  if (delta <= epsilonBound + 1e-9) return { cls: 'delta-mid', label: `+${formatNumber(delta)}` };
  return { cls: 'delta-high', label: `+${formatNumber(delta)}` };
}

function pickWeightedItem(catalog) {
  let total = 0;
  for (let i = 0; i < catalog.length; i += 1) total += catalog[i].weight;
  let threshold = Math.random() * total;
  for (let i = 0; i < catalog.length; i += 1) {
    threshold -= catalog[i].weight;
    if (threshold <= 0) return catalog[i].key;
  }
  return catalog[0].key;
}

function initBrowserApp() {
  const root = document.getElementById('cms-app');
  if (!root) return;

  const state = {
    preset: 'balanced',
    conservative: true,
    topK: 5,
    inspectedKey: 'sector:clean-water',
    filterQuery: '',
    sortBy: 'estimate',
    streamTimer: null,
    shardCount: 0,
    mergeCount: 0,
    sketch: null,
    shardB: null,
  };

  function createConfiguredSketch() {
    const cfg = PRESET_CONFIGS[state.preset] ?? PRESET_CONFIGS.balanced;
    return new CharityMicroloansCountMinSketch(cfg.epsilon, cfg.delta, {
      conservative: state.conservative,
      seed: DEFAULT_SEED,
      heavyHitterCapacity: 64,
    });
  }

  function seedInitialStream() {
    state.sketch = createConfiguredSketch();
    state.shardB = createConfiguredSketch();
    state.shardCount = 0;
    state.mergeCount = 0;

    // Seed skewed microloan activity so heavy hitters and collisions are immediately meaningful
    const seedEvents = [
      ['sector:clean-water', 44],
      ['borrower:kenya-solar', 35],
      ['sector:agri-seeds', 28],
      ['repay:auto-mpesa', 22],
      ['borrower:peru-textiles', 17],
      ['sector:women-health', 12],
      ['grant:match-fund', 9],
      ['corridor:ke-ug-relay', 7],
      ['borrower:india-dairy', 5],
      ['sector:micro-retail', 4],
      ['repay:coop-batch', 3],
      ['borrower:ghana-cocoa', 2],
      ['corridor:pe-bo-fx', 2],
      ['grant:drought-relief', 1],
    ];
    for (const [key, count] of seedEvents) {
      state.sketch.increment(key, count);
    }

    for (const [key, count] of SHARD_B_EVENTS) {
      state.shardB.increment(key, count);
      state.shardCount += count;
    }
  }

  const els = {
    kpiTotal: document.getElementById('kpi-total'),
    kpiTotalSub: document.getElementById('kpi-total-sub'),
    kpiDims: document.getElementById('kpi-dims'),
    kpiDimsSub: document.getElementById('kpi-dims-sub'),
    kpiError: document.getElementById('kpi-error'),
    kpiErrorSub: document.getElementById('kpi-error-sub'),
    kpiBound: document.getElementById('kpi-bound'),
    kpiBoundSub: document.getElementById('kpi-bound-sub'),
    eventKey: document.getElementById('event-key'),
    eventCount: document.getElementById('event-count'),
    injectBtn: document.getElementById('inject-btn'),
    quickChips: document.getElementById('quick-chips'),
    burstBtn: document.getElementById('burst-btn'),
    streamToggleBtn: document.getElementById('stream-toggle-btn'),
    resetBtn: document.getElementById('reset-btn'),
    presetSelect: document.getElementById('preset-select'),
    conservativeToggle: document.getElementById('conservative-toggle'),
    modeHint: document.getElementById('mode-hint'),
    queryInput: document.getElementById('query-input'),
    queryBtn: document.getElementById('query-btn'),
    queryResult: document.getElementById('query-result'),
    heatmapMeta: document.getElementById('heatmap-meta'),
    heatmapContainer: document.getElementById('heatmap-container'),
    hashParams: document.getElementById('hash-params'),
    topKRange: document.getElementById('topk-range'),
    topKLabel: document.getElementById('topk-label'),
    heapThreshold: document.getElementById('heap-threshold'),
    heavyHittersGrid: document.getElementById('heavy-hitters-grid'),
    tableFilter: document.getElementById('table-filter'),
    tableSort: document.getElementById('table-sort'),
    freqBody: document.getElementById('freq-body'),
    shardSummary: document.getElementById('shard-summary'),
    shardInjectBtn: document.getElementById('shard-inject-btn'),
    shardMergeBtn: document.getElementById('shard-merge-btn'),
    eventLog: document.getElementById('event-log'),
  };

  function logMessage(msg) {
    if (!els.eventLog) return;
    const line = document.createElement('div');
    line.className = 'log-entry';
    const stamp = new Date().toLocaleTimeString('en-US', { hour12: false });
    line.textContent = `[${stamp}] ${msg}`;
    els.eventLog.prepend(line);
    while (els.eventLog.children.length > 8) {
      els.eventLog.removeChild(els.eventLog.lastChild);
    }
  }

  function renderQuickChips() {
    if (!els.quickChips) return;
    els.quickChips.innerHTML = MICROLOAN_CATALOG.slice(0, 8)
      .map(
        (item) =>
          `<button type="button" class="chip-btn" data-key="${escapeHtml(item.key)}">${escapeHtml(
            item.label
          )}</button>`
      )
      .join('');
  }

  function renderKpis(stats) {
    els.kpiTotal.textContent = formatNumber(stats.totalCount);
    els.kpiTotalSub.textContent = `${stats.uniqueKeys} unique keys • ${stats.heapSize}/${stats.heapCapacity} heap`;

    els.kpiDims.textContent = `${stats.depth} × ${stats.width}`;
    const savingsText =
      stats.exactBytes > 0
        ? `${formatBytes(stats.sketchBytes)} vs ~${formatBytes(stats.exactBytes)}`
        : `${formatBytes(stats.sketchBytes)} fixed`;
    els.kpiDimsSub.textContent = `${stats.cells} counters • ${savingsText}`;

    els.kpiError.textContent = `+${stats.avgOverestimation.toFixed(2)}`;
    els.kpiErrorSub.textContent = `max +${formatNumber(stats.maxOverestimation)} • ${Math.round(
      stats.exactMatchRate * 100
    )}% exact`;

    els.kpiBound.textContent = `≤ ${stats.epsilonBound.toFixed(1)}`;
    els.kpiBoundSub.textContent = `${Math.round(stats.withinBoundRate * 100)}% within ε·N • ${Math.round(
      stats.fillFactor * 100
    )}% filled`;
  }

  function renderHeatmap(inspection, stats) {
    const { depth, width, table } = state.sketch;
    const maxVal = Math.max(1, stats.maxCellValue);
    const activeMap = new Map();
    if (inspection) {
      for (const r of inspection.rows) {
        activeMap.set(`${r.row}:${r.col}`, r.isMin ? 'min' : 'hit');
      }
    }

    els.heatmapMeta.textContent = `${depth} hash rows × ${width} buckets • peak cell: ${formatNumber(
      stats.maxCellValue
    )} • ${state.conservative ? 'Conservative Update' : 'Standard Linear Update'}`;

    const rowsHtml = [];
    for (let r = 0; r < depth; r += 1) {
      const cellsHtml = [];
      for (let c = 0; c < width; c += 1) {
        const val = table[r][c];
        const intensity = val === 0 ? 0 : Math.min(1, Math.log1p(val) / Math.log1p(maxVal));
        const activeState = activeMap.get(`${r}:${c}`);
        const cls = [
          'matrix-cell',
          val > 0 ? 'cell-nonzero' : 'cell-zero',
          activeState === 'hit' ? 'cell-hit' : '',
          activeState === 'min' ? 'cell-min' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const bgAlpha = val === 0 ? 0.03 : 0.14 + intensity * 0.68;
        const style =
          activeState === 'min'
            ? ''
            : `style="background: rgba(16, 185, 129, ${bgAlpha.toFixed(3)});"`;
        cellsHtml.push(
          `<div class="${cls}" ${style} title="Row ${r}, Col ${c}: ${formatNumber(val)}">${
            val > 0 ? formatNumber(val) : '0'
          }</div>`
        );
      }

      rowsHtml.push(`
        <div class="matrix-row-wrap">
          <div class="matrix-row-label">h<sub>${r}</sub></div>
          <div class="matrix-row" style="grid-template-columns: repeat(${width}, minmax(30px, 1fr));">
            ${cellsHtml.join('')}
          </div>
        </div>
      `);
    }
    els.heatmapContainer.innerHTML = rowsHtml.join('');

    const params = state.sketch.getRowHashParams();
    els.hashParams.innerHTML = params
      .map(
        (p) =>
          `<span class="hash-pill">h<sub>${p.row}</sub>(x) = (${p.a.toLocaleString(
            'en-US'
          )}·H + ${p.b.toLocaleString('en-US')}) mod P mod ${width}</span>`
      )
      .join('');
  }

  function renderQueryPanel(inspection) {
    if (!inspection) {
      els.queryResult.innerHTML = '<p class="muted">Enter any key to inspect its hashed counters.</p>';
      return;
    }

    const tone = getDeltaTone(inspection.delta, inspection.epsilonBound);
    const boundPct =
      inspection.epsilonBound > 0
        ? Math.min(100, (inspection.delta / inspection.epsilonBound) * 100)
        : 0;
    const pathBadges = inspection.rows
      .map(
        (r) =>
          `<span class="path-chip ${r.isMin ? 'path-min' : ''}">r${r.row}[${r.col}] = ${formatNumber(
            r.value
          )}${r.isMin ? ' ★ MIN' : ''}</span>`
      )
      .join('');

    els.queryResult.innerHTML = `
      <div class="query-head">
        <div>
          <span class="query-key">${escapeHtml(inspection.key)}</span>
          <span class="query-tag">${inspection.exact === 0 ? 'UNSEEN KEY' : 'TRACKED KEY'}</span>
        </div>
        <span class="delta-badge ${tone.cls}">${tone.label}</span>
      </div>
      <div class="query-metrics">
        <div><span class="qm-label">Estimate (min)</span><strong class="qm-val accent">${formatNumber(
          inspection.estimate
        )}</strong></div>
        <div><span class="qm-label">Exact count</span><strong class="qm-val">${formatNumber(
          inspection.exact
        )}</strong></div>
        <div><span class="qm-label">Guarantee</span><strong class="qm-val ${
          inspection.withinBound ? 'ok' : 'warn'
        }">${inspection.withinBound ? '≤ ε·N PASS' : '> ε·N TAIL'}</strong></div>
      </div>
      <div class="bound-meter" aria-label="Overestimation relative to epsilon bound">
        <div class="bound-track">
          <div class="bound-fill ${inspection.withinBound ? '' : 'bound-over'}" style="width: ${boundPct.toFixed(
            1
          )}%"></div>
        </div>
        <span class="bound-caption">Delta ${formatNumber(inspection.delta)} / ε·N (${inspection.epsilonBound.toFixed(
          1
        )})</span>
      </div>
      <div class="path-strip">${pathBadges}</div>
    `;
  }

  function renderHeavyHitters(stats) {
    els.topKLabel.textContent = String(state.topK);
    const threshold = state.sketch.getHeapThreshold();
    els.heapThreshold.textContent = threshold
      ? `Heap root: ${threshold.key} (${formatNumber(threshold.estimate)})`
      : 'Heap empty';

    const hitters = state.sketch.getHeavyHitters(state.topK);
    if (hitters.length === 0) {
      els.heavyHittersGrid.innerHTML = '<p class="muted">No heavy hitters yet. Inject stream events above.</p>';
      return;
    }

    const maxEst = Math.max(1, hitters[0].estimate);
    els.heavyHittersGrid.innerHTML = hitters
      .map((hh) => {
        const tone = getDeltaTone(hh.delta, stats.epsilonBound);
        const estWidth = (hh.estimate / maxEst) * 100;
        const exactWidth = (hh.exact / maxEst) * 100;
        const isSelected = hh.key === state.inspectedKey;
        return `
          <article class="hh-card ${isSelected ? 'hh-active' : ''}" data-key="${escapeHtml(hh.key)}" tabindex="0" role="button" aria-label="Inspect heavy hitter ${escapeHtml(hh.key)}">
            <div class="hh-top">
              <span class="hh-rank">#${hh.rank}</span>
              <span class="delta-badge ${tone.cls}">${tone.label}</span>
            </div>
            <div class="hh-key">${escapeHtml(hh.key)}</div>
            <div class="hh-nums">
              <span>Est <strong>${formatNumber(hh.estimate)}</strong></span>
              <span>Exact <strong>${formatNumber(hh.exact)}</strong></span>
              <span>${(hh.share * 100).toFixed(1)}%</span>
            </div>
            <div class="hh-bars" aria-hidden="true">
              <div class="hh-bar-est" style="width: ${estWidth.toFixed(1)}%"></div>
              <div class="hh-bar-exact" style="width: ${exactWidth.toFixed(1)}%"></div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderFrequencyTable(stats) {
    let rows = state.sketch.getFrequencyTable();
    const filter = state.filterQuery.trim().toLowerCase();
    if (filter) {
      rows = rows.filter((r) => r.key.toLowerCase().includes(filter));
    }

    if (state.sortBy === 'delta') {
      rows.sort((a, b) => b.delta - a.delta || b.estimate - a.estimate);
    } else if (state.sortBy === 'exact') {
      rows.sort((a, b) => b.exact - a.exact || a.key.localeCompare(b.key));
    } else if (state.sortBy === 'key') {
      rows.sort((a, b) => a.key.localeCompare(b.key));
    }

    if (rows.length === 0) {
      els.freqBody.innerHTML = '<tr><td colspan="6" class="empty-cell">No matching stream keys.</td></tr>';
      return;
    }

    els.freqBody.innerHTML = rows
      .map((row) => {
        const tone = getDeltaTone(row.delta, stats.epsilonBound);
        const selected = row.key === state.inspectedKey ? 'row-selected' : '';
        return `
          <tr class="${selected}" data-key="${escapeHtml(row.key)}">
            <td class="mono key-cell">${escapeHtml(row.key)}</td>
            <td class="num">${formatNumber(row.exact)}</td>
            <td class="num strong-est">${formatNumber(row.estimate)}</td>
            <td><span class="delta-badge ${tone.cls}">${tone.label}</span></td>
            <td><span class="bound-pill ${row.withinBound ? 'pill-ok' : 'pill-warn'}">${
          row.withinBound ? '≤ ε·N' : 'TAIL'
        }</span></td>
            <td class="share-cell">
              <div class="share-track"><div class="share-fill" style="width: ${Math.min(
                100,
                row.share * 100
              ).toFixed(1)}%"></div></div>
              <span>${(row.share * 100).toFixed(1)}%</span>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderShardPanel() {
    const sStats = state.shardB.getStats();
    const topShard = state.shardB.getHeavyHitters(3);
    const preview = topShard.map((h) => `${h.key} (${formatNumber(h.exact)})`).join(', ') || 'Empty';
    els.shardSummary.innerHTML = `
      <strong>Shard B (APAC / India Relay)</strong>: ${formatNumber(sStats.totalCount)} queued events
      across ${sStats.uniqueKeys} keys • Merges completed: ${state.mergeCount}<br />
      <span class="muted">Top shard items: ${escapeHtml(preview)}</span>
    `;
  }

  function renderAll() {
    const stats = state.sketch.getStats();
    const inspection = state.inspectedKey ? state.sketch.inspect(state.inspectedKey) : null;
    els.modeHint.textContent = state.conservative
      ? 'Conservative update active: raises only minimum buckets to minimize collision overestimation.'
      : 'Standard update active: adds count to all d rows (exact counter linearity on merge).';

    renderKpis(stats);
    renderQueryPanel(inspection);
    renderHeatmap(inspection, stats);
    renderHeavyHitters(stats);
    renderFrequencyTable(stats);
    renderShardPanel();
  }

  function stopStream() {
    if (state.streamTimer !== null) {
      window.clearInterval(state.streamTimer);
      state.streamTimer = null;
      els.streamToggleBtn.textContent = 'Start Live Stream';
      els.streamToggleBtn.classList.remove('btn-active');
    }
  }

  function injectEvent(rawKey, count) {
    const key = rawKey.trim();
    if (!key) return;
    const safeCount = Number.isFinite(count) && count > 0 ? count : 1;
    state.sketch.increment(key, safeCount);
    state.inspectedKey = key;
    els.queryInput.value = key;
    logMessage(`+${formatNumber(safeCount)} "${key}" → est ${formatNumber(state.sketch.estimate(key))}`);
    renderAll();
  }

  // Wire event listeners
  els.injectBtn.addEventListener('click', () => {
    injectEvent(els.eventKey.value || 'sector:clean-water', Number(els.eventCount.value));
  });

  els.eventKey.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') injectEvent(els.eventKey.value, Number(els.eventCount.value));
  });

  els.quickChips.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-key]');
    if (!btn) return;
    injectEvent(btn.dataset.key, Number(els.eventCount.value) || 5);
  });

  els.burstBtn.addEventListener('click', () => {
    for (let i = 0; i < 60; i += 1) {
      state.sketch.increment(pickWeightedItem(MICROLOAN_CATALOG), 1);
    }
    logMessage('Injected Zipfian burst of 60 microloan stream events.');
    renderAll();
  });

  els.streamToggleBtn.addEventListener('click', () => {
    if (state.streamTimer !== null) {
      stopStream();
      logMessage('Paused live stream simulation.');
      return;
    }
    els.streamToggleBtn.textContent = 'Pause Live Stream';
    els.streamToggleBtn.classList.add('btn-active');
    logMessage('Started live microloan stream (2 events / 350ms).');
    state.streamTimer = window.setInterval(() => {
      for (let i = 0; i < 2; i += 1) {
        const key = pickWeightedItem(MICROLOAN_CATALOG);
        state.sketch.increment(key, 1);
        state.inspectedKey = key;
      }
      renderAll();
    }, 350);
  });

  els.resetBtn.addEventListener('click', () => {
    stopStream();
    state.sketch.reset();
    state.inspectedKey = '';
    logMessage('Reset sketch matrix, exact map, and min-heap.');
    renderAll();
  });

  els.presetSelect.addEventListener('change', () => {
    stopStream();
    state.preset = els.presetSelect.value;
    seedInitialStream();
    state.inspectedKey = 'sector:clean-water';
    els.queryInput.value = state.inspectedKey;
    logMessage(`Resized sketch to ${PRESET_CONFIGS[state.preset].label}.`);
    renderAll();
  });

  els.conservativeToggle.addEventListener('change', () => {
    state.conservative = els.conservativeToggle.checked;
    state.sketch.conservative = state.conservative;
    state.shardB.conservative = state.conservative;
    logMessage(
      `Switched update mode to ${state.conservative ? 'Conservative Update' : 'Standard Linear'}.`
    );
    renderAll();
  });

  els.queryBtn.addEventListener('click', () => {
    const key = els.queryInput.value.trim();
    if (!key) return;
    state.inspectedKey = key;
    logMessage(`Queried "${key}" → est ${formatNumber(state.sketch.estimate(key))}`);
    renderAll();
  });

  els.queryInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') els.queryBtn.click();
  });

  els.topKRange.addEventListener('input', () => {
    state.topK = Number(els.topKRange.value);
    renderHeavyHitters(state.sketch.getStats());
  });

  els.tableFilter.addEventListener('input', () => {
    state.filterQuery = els.tableFilter.value;
    renderFrequencyTable(state.sketch.getStats());
  });

  els.tableSort.addEventListener('change', () => {
    state.sortBy = els.tableSort.value;
    renderFrequencyTable(state.sketch.getStats());
  });

  els.freqBody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-key]');
    if (!tr) return;
    state.inspectedKey = tr.dataset.key;
    els.queryInput.value = state.inspectedKey;
    renderAll();
  });

  els.heavyHittersGrid.addEventListener('click', (e) => {
    const card = e.target.closest('.hh-card[data-key]');
    if (!card) return;
    state.inspectedKey = card.dataset.key;
    els.queryInput.value = state.inspectedKey;
    renderAll();
  });

  els.heavyHittersGrid.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('.hh-card[data-key]');
    if (!card) return;
    e.preventDefault();
    state.inspectedKey = card.dataset.key;
    els.queryInput.value = state.inspectedKey;
    renderAll();
  });

  els.shardInjectBtn.addEventListener('click', () => {
    for (let i = 0; i < 20; i += 1) {
      state.shardB.increment(pickWeightedItem(MICROLOAN_CATALOG), 1);
    }
    logMessage('Added 20 simulated APAC events into Shard B.');
    renderShardPanel();
  });

  els.shardMergeBtn.addEventListener('click', () => {
    const shardEvents = state.shardB.totalCount;
    if (shardEvents === 0) {
      logMessage('Shard B is empty — add events before merging.');
      return;
    }
    state.sketch.merge(state.shardB);
    state.shardB.reset();
    state.mergeCount += 1;
    logMessage(`Merged Shard B (+${formatNumber(shardEvents)} events) into main sketch.`);
    renderAll();
  });

  // Boot UI
  seedInitialStream();
  renderQuickChips();
  els.queryInput.value = state.inspectedKey;
  logMessage('Initialized CharityMicroloansCountMinSketch with skewed microloan stream.');
  renderAll();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBrowserApp);
  } else {
    initBrowserApp();
  }
}
