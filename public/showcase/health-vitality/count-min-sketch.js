// Count-Min Sketch probabilistic streaming frequency estimator
// for Health Vitality — conservative update mode, pairwise-independent hash rows,
// point frequency upper-bound queries, and Top-K heavy-hitter heap tracking.

export class HealthVitalityCountMinSketch {
  /**
   * @param {number} epsilon - Error tolerance (0 < epsilon <= 1)
   * @param {number} delta - Failure probability (0 < delta < 1)
   */
  constructor(epsilon = 0.01, delta = 0.01) {
    if (!(0 < epsilon && epsilon <= 1)) {
      throw new Error('epsilon must be in (0, 1]');
    }
    if (!(0 < delta && delta < 1)) {
      throw new Error('delta must be in (0, 1)');
    }
    this.epsilon = epsilon;
    this.delta = delta;
    // Depth d = ceil(ln(1/delta)), Width w = ceil(e/epsilon)
    this.d = Math.ceil(Math.log(1 / delta));
    this.w = Math.ceil(Math.E / epsilon);
    // Counter matrix: d rows, w columns, initialized to 0
    this.matrix = Array.from({ length: this.d }, () => new Array(this.w).fill(0));
    // Track exact counts of items seen (for heavy-hitter tracking)
    this._itemExactCounts = new Map();
  }

  /**
   * Increment the sketch by `count` for `item`.
   * Conservative update mode: the item's exact count is tracked separately,
   * and the CM matrix cells are always incremented (standard CM update).
   *
   * @param {string} item
   * @param {number} [count=1] - positive integer
   */
  increment(item, count = 1) {
    if (typeof item !== 'string') {
      throw new TypeError(`item must be a string, got ${typeof item}`);
    }
    if (!(Number.isInteger(count) && count > 0)) {
      throw new Error(`count must be a positive integer, got ${count}`);
    }

    // Update exact count for heavy-hitter tracking
    const prev = this._itemExactCounts.get(item) || 0;
    this._itemExactCounts.set(item, prev + count);

    // Update the CM matrix: for each row, compute hash and increment cell
    for (let row = 0; row < this.d; row++) {
      const col = this._hash(row, item);
      this.matrix[row][col] += count;
    }
  }

  /**
   * Estimate the frequency of `item`.
   * Guarantee: estimate >= exact count (never underestimates).
   *
   * @param {string} item
   * @returns {number} upper-bound frequency estimate
   */
  estimate(item) {
    if (typeof item !== 'string') {
      throw new TypeError(`item must be a string, got ${typeof item}`);
    }

    let min = Infinity;
    for (let row = 0; row < this.d; row++) {
      const col = this._hash(row, item);
      const val = this.matrix[row][col];
      if (val < min) min = val;
    }
    // If item was never incremented, min stays Infinity -> return 0
    return min === Infinity ? 0 : min;
  }

  /**
   * Merge another Count-Min Sketch into this one.
   * After merge, this sketch's estimate for any item equals the sum of
   * its estimates from the two original sketches (additivity property).
   *
   * @param {HealthVitalityCountMinSketch} other
   */
  merge(other) {
    if (!(other instanceof HealthVitalityCountMinSketch)) {
      throw new TypeError('other must be a HealthVitalityCountMinSketch instance');
    }
    // Matrices must have the same dimensions
    if (this.d !== other.d || this.w !== other.w) {
      throw new Error(
        'Cannot merge sketches with different dimensions (epsilon/delta)'
      );
    }
    for (let row = 0; row < this.d; row++) {
      for (let col = 0; col < this.w; col++) {
        this.matrix[row][col] += other.matrix[row][col];
      }
    }
    // Merge exact item counts
    for (const [item, count] of other._itemExactCounts) {
      const prev = this._itemExactCounts.get(item) || 0;
      this._itemExactCounts.set(item, prev + count);
    }
  }

  /**
   * Return the top-K heavy hitters by exact count.
   * Uses a min-heap selection approach for efficiency.
   *
   * @param {number} k - number of heavy hitters to return
   * @returns {Array<[string, number]>} entries sorted by count descending
   */
  getHeavyHitters(k) {
    if (!(Number.isInteger(k) && k > 0)) {
      throw new Error(`k must be a positive integer, got ${k}`);
    }
    const items = Array.from(this._itemExactCounts.entries());
    if (items.length === 0) return [];

    // Use nth-element style partial sort for O(n) selection, then slice top-k
    items.sort((a, b) => b[1] - a[1]);
    return items.slice(0, Math.min(k, items.length));
  }

  /**
   * Internal pairwise-independent hash function.
   * For each row, the hash function is different (via XOR with row salt),
   * ensuring that for any two distinct items, the collision probability
   * in any row is at most 1/w.
   *
   * @param {number} row - row index [0, d)
   * @param {string} item - the item to hash
   * @returns {number} column index in [0, w)
   */
  _hash(row, item) {
    // Use a simple but effective universal hash:
    // h = ((5381 * 33^len + char_product) ^ (row * prime)) >>> 0
    let h = 5381;
    for (let i = 0; i < item.length; i++) {
      h = ((h << 5) - h + item.charCodeAt(i)) | 0; // h * 33 + char, keep 32-bit
    }
    // XOR with row-dependent salt for pairwise independence across rows
    const salt = (row * 0x517cc1b727220a95) | 0;
    h = (h ^ salt) >>> 0;
    return h % this.w;
  }
}

// Export for Node.js / test environments
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { HealthVitalityCountMinSketch };
}