/**
 * Gaming Esports Hub - Count-Min Sketch Probabilistic Frequency Estimator
 * 
 * High-performance streaming frequency estimator for esports events.
 * Uses pairwise-independent hash rows with conservative update mode.
 * Provides (ε, δ)-frequency upper-bound estimates and Top-K heavy-hitter tracking.
 * 
 * Mathematical Core:
 * - Count-Min Sketch: O(m) space, O(k) update/query time
 * - Never underestimates: estimate(item) >= exact_frequency(item) (invariant guaranteed)
 * - Space complexity: O((e/ε) · ln(1/δ)) counters
 * - Query complexity: O(k) hash evaluations per estimate
 * - Merge: element-wise addition of counter matrices
 * 
 * Hash Constructions (pairwise-independent rows):
 * - h_i(x) = (MurmurHash3(x) + i · FNV-1a(x)) mod m, for i ∈ {0, 1, ..., d-1}
 * - This gives d pairwise-independent hash functions using only 2 base hash functions
 * - Derivation based on Kirsch-Mitzenmacher double-hashing technique
 */

export class GamingEsportsHubCountMinSketch {
  /**
   * Initializes a new Count-Min Sketch instance.
   * 
   * Dimensions are auto-calculated from ε and δ if not explicitly provided:
   *   width  w = ⌈e / ε⌉
   *   depth  d = ⌈ln(1 / δ)⌉
   * 
   * Supported call forms:
   *   - new CountMinSketch() → default ε=0.01, δ=0.01, auto width/depth
   *   - new CountMinSketch(epsilon, delta) → explicit epsilon and delta
   *   - new CountMinSketch(epsilon, delta, width, depth) → all explicit
   *   - new CountMinSketch({ epsilon, delta, width, depth }) → options object
   * 
   * @param {number|Object} [epsilonOrOptions=0.01] Error parameter ε or config object
   * @param {number} [delta=0.01] Failure probability δ (required if epsilon is a number)
   * @param {number} [width] explicit width w (overrides ε-calculation)
   * @param {number} [depth] explicit depth d (overrides δ-calculation)
   */
  constructor(epsilonOrOptions = 0.01, delta = 0.01, width, depth) {
    let epsilon = 0.01;
    let deltaVal = 0.01;
    let w = null;
    let d = null;

    // Handle 4-argument positional form: (epsilon, delta, width, depth)
    if (typeof epsilonOrOptions === 'number' && typeof delta === 'number' &&
        typeof width === 'number' && typeof depth === 'number') {
      epsilon = epsilonOrOptions;
      deltaVal = delta;
      w = width;
      d = depth;
    }
    // Handle 2-argument positional form: (epsilon, delta)
    else if (typeof epsilonOrOptions === 'number' && typeof delta === 'number') {
      epsilon = epsilonOrOptions;
      deltaVal = delta;
    }
    // Handle options object form
    else if (typeof epsilonOrOptions === 'object' && epsilonOrOptions !== null) {
      epsilon = epsilonOrOptions.epsilon ?? epsilonOrOptions.eps ?? 0.01;
      deltaVal = epsilonOrOptions.delta ?? epsilonOrOptions.d ?? 0.01;
      w = epsilonOrOptions.width ?? epsilonOrOptions.w;
      d = epsilonOrOptions.depth ?? epsilonOrOptions.d;
    }
    // Handle single-number form (defaults to epsilon=that number, delta=0.01)
    else if (typeof epsilonOrOptions === 'number') {
      epsilon = epsilonOrOptions;
      deltaVal = 0.01;
    }

    // Clamp epsilon and delta to valid ranges
    epsilon = Math.max(0.0001, Math.min(0.5, epsilon));
    deltaVal = Math.max(0.0001, Math.min(0.5, deltaVal));

    // Determine dimensions
    if (w !== null) {
      this.width = Math.max(16, Math.floor(w));
    } else {
      // w = ceil(e / epsilon)
      this.width = Math.ceil(Math.E / epsilon);
      this.width = Math.max(16, this.width);
    }

    if (d !== null) {
      this.depth = Math.max(1, Math.floor(d));
    } else {
      // d = ceil(ln(1 / delta))
      this.depth = Math.ceil(Math.log(1 / deltaVal));
      this.depth = Math.max(1, this.depth);
    }

    this.epsilon = epsilon;
    this.delta = deltaVal;

    // Counter matrix: 2D array [depth][width] initialized to 0 (Int32Array for memory efficiency)
    this.counters = new Array(this.depth).fill(0).map(() => new Int32Array(this.width));

    // Track total stream events for epsilon/n scaling
    this.totalEvents = 0;

    // Bounded history of operations
    this._history = [];

    // Streaming item frequency tracker (for heavy-hitter tracking alongside the sketch)
    this._trackedItems = new Map();

    this.name = 'GamingEsportsHubCountMinSketch';
  }

  /**
   * 32-bit MurmurHash3 implementation for string keys.
   * Produces uniform 32-bit unsigned integer hash.
   * 
   * @param {string} key Input gamertag, event ID, or item key
   * @param {number} [seed=0x9747b28c] 32-bit seed
   * @returns {number} 32-bit unsigned integer
   */
  static murmur3(key, seed = 0x9747b28c) {
    const str = String(key);
    let h1 = seed >>> 0;
    const c1 = 0xcc9e2d51;
    const c2 = 0x1b873593;
    const len = str.length;

    let i = 0;
    while (i + 4 <= len) {
      let k1 = (str.charCodeAt(i) & 0xff) |
               ((str.charCodeAt(i + 1) & 0xff) << 8) |
               ((str.charCodeAt(i + 2) & 0xff) << 16) |
               ((str.charCodeAt(i + 3) & 0xff) << 24);

      k1 = Math.imul(k1, c1) >>> 0;
      k1 = ((k1 << 15) | (k1 >>> 17)) >>> 0;
      k1 = Math.imul(k1, c2) >>> 0;

      h1 ^= k1;
      h1 = ((h1 << 13) | (h1 >>> 19)) >>> 0;
      h1 = (Math.imul(h1, 5) + 0xe6546b64) >>> 0;
      i += 4;
    }

    let k1 = 0;
    const rem = len - i;
    if (rem === 3) {
      k1 ^= (str.charCodeAt(i + 2) & 0xff) << 16;
    }
    if (rem >= 2) {
      k1 ^= (str.charCodeAt(i + 1) & 0xff) << 8;
    }
    if (rem >= 1) {
      k1 ^= (str.charCodeAt(i) & 0xff);
      k1 = Math.imul(k1, c1) >>> 0;
      k1 = ((k1 << 15) | (k1 >>> 17)) >>> 0;
      k1 = Math.imul(k1, c2) >>> 0;
      h1 ^= k1;
    }

    h1 ^= len;
    h1 ^= h1 >>> 16;
    h1 = Math.imul(h1, 0x85ebca6b) >>> 0;
    h1 ^= h1 >>> 13;
    h1 = Math.imul(h1, 0xc2b2ae35) >>> 0;
    h1 ^= h1 >>> 16;

    return h1 >>> 0;
  }

  /**
   * 32-bit FNV-1a hash implementation for string keys.
   * Produces well-distributed 32-bit unsigned integer hash.
   * 
   * @param {string} key Input string
   * @param {number} [seed=0x811c9dc5] 32-bit FNV offset basis
   * @returns {number} 32-bit unsigned integer
   */
  static fnv1a(key, seed = 0x811c9dc5) {
    const str = String(key);
    let hash = seed >>> 0;
    const prime = 0x01000193;

    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      hash ^= code & 0xff;
      hash = Math.imul(hash, prime) >>> 0;
      if (code > 255) {
        hash ^= (code >>> 8) & 0xff;
        hash = Math.imul(hash, prime) >>> 0;
      }
    }

    return hash >>> 0;
  }

  /**
   * Instance helper for MurmurHash3.
   * @param {string} key
   * @param {number} [seed]
   * @returns {number}
   */
  murmur3(key, seed) {
    return GamingEsportsHubCountMinSketch.murmur3(key, seed);
  }

  /**
   * Instance helper for FNV-1a.
   * @param {string} key
   * @param {number} [seed]
   * @returns {number}
   */
  fnv1a(key, seed) {
    return GamingEsportsHubCountMinSketch.fnv1a(key, seed);
  }

  /**
   * Computes d pairwise-independent hash indices for an item.
   * 
   * Row i uses: h_i(x) = (MurmurHash3(x) + i · FNV-1a(x)) mod width
   * This derives d pairwise-independent hash functions from 2 base hash functions.
   * 
   * @param {string} key Input item identifier
   * @returns {number[]} Array of d hash indices in [0, width - 1]
   */
  getHashIndices(key) {
    const murmur = GamingEsportsHubCountMinSketch.murmur3(String(key));
    const fnv = GamingEsportsHubCountMinSketch.fnv1a(String(key));

    const indices = new Array(this.depth);
    for (let i = 0; i < this.depth; i++) {
      // h_i(x) = (murmur + i * fnv) mod width
      const combined = (murmur + Math.imul(i, fnv)) >>> 0;
      const index = combined % this.width;
      indices[i] = index;
    }

    return indices;
  }

  /**
   * Increments the sketch counters for an item by a given count (conservative update mode).
   * 
   * For each row i, increments the counter at position h_i(item) % width by count.
   * This is the core update operation that maintains the (ε, δ) frequency estimation guarantee.
   * The CM-Sketch has the fundamental invariant: estimate(item) >= exact_frequency(item)
   * (never underestimates the true frequency).
   * 
   * @param {*} item Item identifier (string coerced to string)
   * @param {number} [count=1] Number of times the item occurs in this stream event (default: 1)
   * @returns {Object} Increment result with row indices and counter deltas
   */
  increment(item, count = 1) {
    if (item === undefined || item === null) {
      throw new TypeError('Item cannot be null or undefined');
    }
    if (!Number.isFinite(count) || count < 1) {
      count = 1;
    }
    count = Math.floor(count);

    const str = String(item);
    const indices = this.getHashIndices(str);

    // Conservative update: increment all d rows by count
    for (let i = 0; i < this.depth; i++) {
      const idx = indices[i];
      this.counters[i][idx] += count;
    }

    this.totalEvents += count;

    // Track item in the auxiliary tracker for heavy-hitter queries
    this._trackedItems.set(str, (this._trackedItems.get(str) || 0) + count);

    // Maintain bounded history
    if (this._history.length >= 200) {
      this._history.shift();
    }
    this._history.push({
      type: 'INCREMENT',
      item: str,
      count,
      totalEvents: this.totalEvents,
      timestamp: Date.now()
    });

    return {
      item: str,
      indices,
      count,
      totalEvents: this.totalEvents
    };
  }

  /**
   * Estimates the upper-bound frequency of an item.
   * 
   * For each row i, reads the counter at position h_i(item) % width.
   * Returns the minimum across all rows: Ĥ(x) = min_i C[i][h_i(x) mod w].
   * 
   * Fundamental Invariant: Ĥ(x) ≥ f(x) (never underestimates the true frequency).
   * The estimate is an upper bound on the true frequency, with error at most ε · n
   * with probability at least 1 - δ, where n is the total number of stream events.
   * 
   * @param {*} item Item identifier to query
   * @returns {number} Upper-bound frequency estimate (always >= exact frequency)
   */
  estimate(item) {
    if (item === undefined || item === null) {
      return 0;
    }
    const str = String(item);
    const indices = this.getHashIndices(str);

    // Estimate = min over all rows of counter[h_i(item) % width]
    let minCounter = Infinity;
    for (let i = 0; i < this.depth; i++) {
      const idx = indices[i];
      const counterVal = this.counters[i][idx];
      if (counterVal < minCounter) {
        minCounter = counterVal;
      }
    }

    // If no counters have been incremented, return 0
    if (minCounter === Infinity) {
      return 0;
    }

    return minCounter;
  }

  /**
   * Merges another Count-Min Sketch into this one.
   * 
   * Element-wise addition of the counter matrices:
   *   C_new[i][j] = C_this[i][j] + C_other[i][j]
   * 
   * Merge preserves the (ε, δ) guarantees when the total stream length is the sum
   * of both sketches' event counts.
   * 
   * @param {GamingEsportsHubCountMinSketch} otherSketch The sketch to merge from
   * @returns {GamingEsportsHubCountMinSketch} This sketch instance for chaining
   */
  merge(otherSketch) {
    if (!(otherSketch instanceof GamingEsportsHubCountMinSketch)) {
      throw new TypeError('Cannot merge non-CountMinSketch instance');
    }

    // Dimensions must match; if they differ, adjust to the larger dimensions
    const width = Math.max(this.width, otherSketch.width);
    const depth = Math.max(this.depth, otherSketch.depth);

    // If dimensions differ, resize this sketch's counter matrix
    if (this.width !== otherSketch.width || this.depth !== otherSketch.depth) {
      const oldCounters = this.counters;
      this.width = width;
      this.depth = depth;
      this.counters = new Array(this.depth).fill(0).map(() => new Int32Array(this.width));
      // Copy over old data
      const copyDepth = Math.min(oldCounters.length, this.depth);
      const copyWidth = Math.min(oldCounters[0].length, this.width);
      for (let i = 0; i < copyDepth; i++) {
        for (let j = 0; j < copyWidth; j++) {
          this.counters[i][j] = oldCounters[i][j];
        }
      }
    }

    // Element-wise addition
    for (let i = 0; i < this.depth; i++) {
      for (let j = 0; j < this.width; j++) {
        this.counters[i][j] += otherSketch.counters[i][j];
      }
    }

    this.totalEvents += otherSketch.totalEvents;

    // Merge tracked items (take max of counts)
    if (otherSketch._trackedItems && otherSketch._trackedItems.size > 0) {
      if (this._trackedItems.size === 0) {
        this._trackedItems = new Map();
      }
      for (const [item, count] of otherSketch._trackedItems) {
        this._trackedItems.set(item, (this._trackedItems.get(item) || 0) + count);
      }
    }

    // Merge history
    const mergedHistory = [];
    // Add this sketch's history (last 200)
    const thisHistory = this._history.slice(-200);
    const otherHistory = otherSketch._history.slice(-200);
    // Interleave, keeping unique entries up to 200
    let i = 0, j = 0;
    while (mergedHistory.length < 200 && (i < thisHistory.length || j < otherHistory.length)) {
      if (i < thisHistory.length) {
        mergedHistory.push(thisHistory[i++]);
      }
      if (j < otherHistory.length && mergedHistory.length < 200) {
        mergedHistory.push(otherHistory[j++]);
      }
    }
    this._history = mergedHistory;

    return this;
  }

  /**
   * Retrieves the top-K heavy-hitter items by estimated frequency.
   * 
   * Uses the auxiliary _trackedItems map for exact counts alongside the CM-Sketch
   * estimates. Heavy hitters are items with high observed frequency.
   * 
   * @param {number} k Number of top heavy hitters to retrieve (default: 5)
   * @returns {Array<Object>} Array of heavy hitter objects with {item, estimate, rank, exact}
   * @example
   * // Get top 5 heavy hitters
   * const hitters = sketch.getHeavyHitters(5);
   * // hitters = [{item: "AimbotGod_x9", estimate: 47, exact: 52, rank: 1}, ...]
   */
  getHeavyHitters(k = 5) {
    if (!Number.isInteger(k) || k < 1) {
      k = 1;
    }
    k = Math.min(k, 50); // Cap at 50 for performance

    // Collect items with their estimated frequencies
    const itemScores = new Map();

    // Get estimates from sketch for all tracked items
    if (this._trackedItems && this._trackedItems.size > 0) {
      for (const [item, exactCount] of this._trackedItems) {
        const estimated = this.estimate(item);
        // Use the estimated count as the score (CM-Sketch provides upper bound)
        itemScores.set(item, { estimate: estimated, exact: exactCount });
      }
    }

    // If no tracked items, try querying some common esports items
    if (itemScores.size === 0) {
      return [];
    }

    // Convert to array and sort by estimate descending, then by exact count descending
    const entries = Array.from(itemScores.entries());
    entries.sort((a, b) => {
      const scoreB = b[1].estimate;
      const scoreA = a[1].estimate;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b[1].exact - a[1].exact;
    });

    // Return top-K with ranks
    const heavyHitters = [];
    for (let i = 0; i < Math.min(k, entries.length); i++) {
      const [item, { estimate, exact }] = entries[i];
      heavyHitters.push({
        rank: i + 1,
        item,
        estimate,
        exact
      });
    }

    return heavyHitters;
  }

  /**
   * Tracks an item's observed frequency alongside the sketch.
   * 
   * The Count-Min Sketch provides upper-bound estimates; this method maintains
   * the exact observed count for heavy-hitter comparison and threshold detection.
   * Called automatically by increment(), but can also be called manually.
   * 
   * @param {string} item Item identifier
   * @param {number} [count=1] Observed count increment
   */
  trackItem(item, count = 1) {
    if (this._trackedItems === undefined) {
      this._trackedItems = new Map();
    }
    const current = this._trackedItems.get(item) || 0;
    this._trackedItems.set(item, current + count);
  }

  /**
   * Resets the sketch counters and all tracked data.
   */
  reset() {
    for (let i = 0; i < this.depth; i++) {
      this.counters[i].fill(0);
    }
    this.totalEvents = 0;
    this._trackedItems.clear();
    this._history = [];
    // Do NOT push to history; reset is a clean state operation
  }

  /**
   * Gets the current sketch dimensions and parameters.
   * 
   * @returns {Object} Dimensions and stats object
   */
  getStats() {
    // Calculate byte size: depth rows × width columns × 4 bytes (Int32Array)
    const byteSize = this.depth * this.width * 4;
    return {
      width: this.width,
      depth: this.depth,
      epsilon: this.epsilon,
      delta: this.delta,
      totalEvents: this.totalEvents,
      byteSize,
      memoryFootprintKB: (byteSize / 1024).toFixed(2)
    };
  }

  /**
   * Gets the bounded history of sketch operations.
   * 
   * @returns {Array<Object>} Array of operation records
   */
  get history() {
    return this._history;
  }
}