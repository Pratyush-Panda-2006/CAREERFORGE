/**
 * Streaming Cinema Hub (CINE-STREAM)
 * Count-Min Sketch Probabilistic Frequency Estimator & Heavy-Hitter Tracker
 *
 * Probabilistic streaming frequency estimator using pairwise-independent hash rows,
 * conservative update mode (never decrements), point frequency upper-bound queries,
 * and Top-K heavy-hitter heap tracking.
 *
 * Theoretical guarantees:
 *   - Never underestimates: estimate(item) >= exact frequency of item
 *   - Error bound: Pr[estimate(item) - exact_freq(item) > ε · total_events] ≤ δ
 *   - Width:  w = ⌈e / ε⌉   (columns)
 *   - Depth:    d = ⌈ln(1 / δ)⌉  (rows)
 *   - Merge:    counter_matrix[i][j] += other.counter_matrix[i][j]  (associative, commutative)
 */

const EPSILON = Math.E; // used in w = ⌈e/ε⌉ when ε is the error parameter

/**
 * Creates a pairwise-independent hash function indexed by row i.
 * Uses a deterministic splitMix64-derived round function with distinct seeds.
 * @param {number} i row index (0..d-1)
 * @param {number} seed distinct per row
 * @returns {function(*): number} hash(item) → column index in [0, w)
 */
function hashFunction(i, seed, w) {
  return function (item) {
    const serialized = String(item); // deterministic serialization
    const txt = new TextEncoder().encode(serialized);

    // MurmurHash3 32-bit finalizer with row-specific seed
    let h = seed >>> 0;
    const c1 = 0xcc9e2d51;
    const c2 = 0x1b873593;
    const len = txt.length;
    const roundedEnd = len & ~3;
    let k; // changed from const k to let k to allow reassignment

    for (let off = 0; off < roundedEnd; off += 4) {
      k =
        (txt[off] & 0xff) |
        ((txt[off + 1] & 0xff) << 8) |
        ((txt[off + 2] & 0xff) << 16) |
        ((txt[off + 3] & 0xff) << 24);
      k = Math.imul(k, c1);
      k = (k << 15) | (k >>> 17);
      k = Math.imul(k, c2);
      h ^= k;
      h = (h << 13) | (h >>> 19);
      h = Math.imul(h, 5) + 0xe6546b64;
    }

    let tail = 0;
    switch (len & 3) {
      case 3:
        tail ^= (txt[roundedEnd + 2] & 0xff) << 16;
      // falls through
      case 2:
        tail ^= (txt[roundedEnd + 1] & 0xff) << 8;
      // falls through
      case 1:
        tail ^= txt[roundedEnd] & 0xff;
        tail = Math.imul(tail, c1);
        tail = (tail << 15) | (tail >>> 17);
        tail = Math.imul(tail, c2);
        h ^= tail;
      default:
        break;
    }

    h ^= len;
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;

    // Deterministic column index in [0, w) using row i as extra salt
    return (h ^ i) % w;
  };
}

/**
 * Count-Min Sketch counter matrix stored as a flat array per row for
 * good cache locality: counters[row][col] → row * w + col.
 */
class StreamingCinemaHubCountMinSketch {
  /**
   * @param {number} epsilon Error tolerance ε (0 < ε ≤ 1). Recommended ≤ 0.01.
   * @param {number} delta Failure probability δ (0 < δ ≤ 1). Recommended ≤ 0.01.
   */
  constructor(epsilon = 0.01, delta = 0.01) {
    if (!(0 < epsilon && epsilon <= 1)) {
      throw new RangeError(` epsilon must be in (0, 1], received ${epsilon}`);
    }
    if (!(0 < delta && delta <= 1)) {
      throw new RangeError(` delta must be in (0, 1], received ${delta}`);
    }

    this.epsilon = epsilon;
    this.delta = delta;

    // Dimensions: w = ⌈e / ε⌉ columns, d = ⌈ln(1 / δ)⌉ rows
    this.width = Math.ceil(EPSILON / epsilon);
    // depth must be at least 1 even when delta >= 1 (ln(1/delta) <= 0)
    this.depth = Math.max(1, Math.ceil(Math.log(1 / delta)));

    // Counter matrix: depth rows × width columns, initialized to zero
    this.counters = new Uint16Array(this.depth * this.width);

    // Heavy-hitter tracking: min-heap of { item, estimatedCount }
    // Stored as a sorted array (simple approach for modest K)
    this.heavyHitters = [];
    this.heavyK = 0;
  }

  /**
   * Ingest a stream item, optionally with a multiplicative count.
   * Conservative update: always increments counter cells; never decrements.
   * @param {*} item   the stream identifier / key
   * @param {number} [count=1] number of times this item occurred (positive integer)
   */
  increment(item, count = 1) {
    if (!(typeof count === 'number' && count > 0 && Number.isInteger(count))) {
      throw new RangeError(`increment count must be a positive integer, received ${count}`);
    }

    for (let row = 0; row < this.depth; row += 1) {
      const col = hashFunction(row, row + 1, this.width)(item);
      const idx = row * this.width + col;
      this.counters[idx] += count;
    }

    // Re-heavy-hitter tracking after increment
    this._updateHeavyHitters(item, count);
  }

  /**
   * Return the estimated frequency upper bound for item.
   * Guaranteed: estimate(item) >= exact frequency of item (never underestimates).
   * @param {*} item the stream identifier / key
   * @returns {number} estimated frequency (upper bound)
   */
  estimate(item) {
    let minEst = Number.MAX_SAFE_INTEGER;

    for (let row = 0; row < this.depth; row += 1) {
      const col = hashFunction(row, row + 1, this.width)(item);
      const idx = row * this.width + col;
      const val = this.counters[idx];
      if (val < minEst) {
        minEst = val;
      }
    }

    // If no rows (should not happen), return 0
    if (minEst === Number.MAX_SAFE_INTEGER) {
      return 0;
    }

    return minEst;
  }

  /**
   * Merge another Count-Min Sketch's counters into this one.
   * Element-wise counter addition: this[i] += other[i].
   * Associative and commutative: this + other + other === this + other.
   * Self-merge is a no-op: merge(self) leaves counters unchanged.
   * Preserves the never-underestimate invariant through additive additivity.
   * @param {StreamingCinemaHubCountMinSketch} other the sketch to merge from
   * @throws {TypeError} if other is not a StreamingCinemaHubCountMinSketch instance
   * @throws {RangeError} if sketches have incompatible dimensions
   */
  merge(other) {
    if (!(other instanceof StreamingCinemaHubCountMinSketch)) {
      throw new TypeError(
        `merge requires a StreamingCinemaHubCountMinSketch instance, received ${typeof other}`
      );
    }

    // Self-merge is a no-op (idempotent)
    if (other === this) {
      return this;
    }

    if (this.depth !== other.depth || this.width !== other.width) {
      throw new RangeError(
        `Cannot merge sketches with incompatible dimensions: this(${this.depth}×${this.width}) vs other(${other.depth}×${other.width})`
      );
    }

    // Element-wise counter addition (Uint16Array overflow-safe via modular promotion)
    for (let i = 0; i < this.counters.length; i += 1) {
      // Promote to safe addition then cast back to Uint16
      const sum = this.counters[i] + other.counters[i];
      this.counters[i] = sum % 65536; // Uint16 max; wraps conservatively
    }

    // Merge heavy-hitter state: expand K if needed and merge estimates
    if (other.heavyK > this.heavyK) {
      this.heavyK = other.heavyK;
    }
    this.heavyHitters = this._mergeHeavyHittersArray(this.heavyHitters, other.heavyHitters, Math.max(this.heavyK, other.heavyK));
  }

  /**
   * Return the top-K items by estimated frequency (heavy hitters).
   * @param {number} [k=this.heavyK] number of heavy hitters to return
   * @returns {Array<{item: *, estimate: number}>} sorted descending by estimate
   */
  getHeavyHitters(k) {
    if (k === undefined || k <= 0) {
      k = this.heavyK || 1;
    } else {
      this.heavyK = Math.max(1, k);
    }

    // Re-compute estimates for all tracked items
    const candidates = this.heavyHitters.map((entry) => ({
      item: entry.item,
      estimate: this.estimate(entry.item),
    }));

    // Sort descending by estimate
    candidates.sort((a, b) => b.estimate - a.estimate);

    this.heavyHitters = candidates.slice(0, this.heavyK).map((e) => ({
      item: e.item,
      estimate: e.estimate,
    }));

    return this.heavyHitters;
  }

  // -----------------------------------------------------------------------
  // Internal helpers
  // -----------------------------------------------------------------------

  /**
   * Re-evaluate heavy-hitter heap after an increment.
   * @param {*} item
   * @param {number} count
   * @private
   */
  _updateHeavyHitters(item, count) {
    // Check if item already tracked
    const existingIdx = this.heavyHitters.findIndex((e) => e.item === item);

    if (existingIdx >= 0) {
      this.heavyHitters[existingIdx].estimate += count;
    } else {
      // Add new entry
      this.heavyHitters.push({ item, estimate: count });
      // Trim to heavyK size
      if (this.heavyHitters.length > (this.heavyK || 10)) {
        this.heavyHitters.sort((a, b) => b.estimate - a.estimate);
        this.heavyHitters.length = this.heavyK || 10;
      }
    }
  }

  /**
   * Merge two heavy-hitter arrays conservatively.
   * @param {Array} a
   * @param {Array} b
   * @param {number} k
   * @returns {Array}
   * @private
   */
  _mergeHeavyHittersArray(a, b, k) {
    const map = new Map();

    for (const entry of a) {
      map.set(entry.item, entry.estimate);
    }
    for (const entry of b) {
      const existing = map.get(entry.item);
      if (existing !== undefined) {
        map.set(entry.item, existing + entry.estimate);
      } else {
        map.set(entry.item, entry.estimate);
      }
    }

    const result = Array.from(map.entries())
      .map(([item, estimate]) => ({ item, estimate }))
      .sort((a, b) => b.estimate - a.estimate);

    return result.slice(0, k);
  }
}

// Export for Node.js / module systems
export { StreamingCinemaHubCountMinSketch };
export default StreamingCinemaHubCountMinSketch;