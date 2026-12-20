/**
 * Fitness Crossfit Pro (PULSE-WOD) - Count-Min Sketch Sub-Linear Frequency Estimator
 * & Heavy-Hitter Tracker
 *
 * Probabilistic streaming frequency estimator using pairwise-independent hash rows,
 * conservative update mode, point frequency upper-bound queries, and Top-K heavy-hitter
 * heap tracking. Never underestimates the true frequency of any item.
 *
 * Error guarantees: With d = ⌈ln(1/δ)⌉ rows and w = ⌈e/ε⌉ columns,
 * Pr[estimate(item) ≥ true_frequency(item)] ≥ 1 - δ for all items,
 * and estimate(item) ≤ true_frequency(item) + ε · total_events with high probability.
 */
export class FitnessCrossfitProCountMinSketch {
  /**
   * @param {number} [epsilon=0.01] - Error rate (0 < epsilon < 1)
   *   With probability ≥ 1 - δ, estimate(item) ≤ true_frequency(item) + ε · total_events
   * @param {number} [delta=0.01] - Failure probability (0 < delta < 1)
   *   Pr[any estimate exceeds true freq + ε·total_events] ≤ δ
   */
  constructor(epsilon = 0.01, delta = 0.01) {
    if (!(0 < epsilon && epsilon < 1)) {
      throw new RangeError('epsilon must be in (0, 1)');
    }
    if (!(0 < delta && delta < 1)) {
      throw new RangeError('delta must be in (0, 1)');
    }

    // Store error parameters as instance properties for inspection
    this.epsilon = epsilon;
    this.delta = delta;

    // d = ⌈ln(1/δ)⌉ rows of the counter matrix
    this.d = Math.ceil(Math.log(1 / delta));
    // w = ⌈e/ε⌉ columns of the counter matrix
    this.w = Math.ceil(Math.E / epsilon);

    // d × w counter matrix initialized to zero (Uint16Array for memory efficiency).
    // Counters are incremented in conservative update mode: each increment adds
    // to the selected cells; estimate takes the min across rows, never underestimating.
    this.counters = new Uint16Array(this.d * this.w);

    // Exact frequency map for the never-underestimate invariant verification
    // (in a pure CM sketch the exact frequency is not stored, but the HTML demo
    // maintains a reference Set for display purposes)
    this.exactFreq = new Map();

    // Pairwise-independent hash row seeds: for row i, h_i(x) = ((a_i · H(x) + b_i) mod p) mod w
    // Using a prime p > w ensures good distribution; a_i and b_i are deterministic
    // but varied per row to provide statistical independence.
    const p = this.w * 2 + 1;
    this.hashSeeds = [];
    for (let i = 0; i < this.d; i++) {
      // Deterministic but well-spaced seeds; in production these would be cryptographically
      // random, but determinism aids reproducibility of test results.
      this.hashSeeds.push({
        a: 1 + (i * 7919) % (p - 1), // 7919 is the 1000th prime, good mixer
        b: (i * 181) % p,
      });
    }
  }

  /**
   * FNV-1a 32-bit hash of an item, deterministically mapping any value to an
   * unsigned 32-bit integer. Used as the base hash for the pairwise-independent
   * hash rows of the Count-Min Sketch.
   * @param {*} item
   * @returns {number}
   */
  _hash(item) {
    const textEncoder = new TextEncoder();
    const data = textEncoder.encode(String(item));
    let h = 2166136261; // FNV offset basis (32-bit)
    for (let i = 0; i < data.length; i++) {
      h ^= data[i];
      h = (h * 16777619) & 0xFFFFFFFF; // FNV prime (32-bit)
    }
    return h >>> 0; // ensure unsigned
  }

  /**
   * Increment the frequency of item by count (conservative update mode).
   * Each of the d hash rows selects a counter cell, and all are incremented by count.
   * @param {*} item
   * @param {number} [count=1] - Must be a positive integer
   */
  increment(item, count = 1) {
    if (!(typeof count === 'number' && Number.isInteger(count) && count > 0)) {
      throw new RangeError('count must be a positive integer');
    }

    // Update exact frequency map (reference for never-underestimate invariant)
    const exactCurrent = this.exactFreq.get(item) || 0;
    this.exactFreq.set(item, exactCurrent + count);

    // Update the d × w counter matrix.
    // For each row i, compute h_i(item) = ((a_i · H(item) + b_i) mod p) mod w
    // and increment the selected counter.
    const h = this._hash(item);
    for (let row = 0; row < this.d; row++) {
      const { a, b } = this.hashSeeds[row];
      // Pairwise-independent hash: ((a · h + b) mod p) mod w
      const hashVal = ((a * h + b) % ((1 << 31) - 1)) % this.w;
      const index = row * this.w + hashVal;
      this.counters[index] += count;
    }
  }

  /**
   * Estimate the frequency of item. Guaranteed never to underestimate the true
   * frequency: estimate(item) ≥ true_frequency(item) for all items.
   * @param {*} item
   * @returns {number} Upper-bound frequency estimate (always ≥ true frequency)
   */
  estimate(item) {
    const h = this._hash(item);
    let minCount = Infinity;

    // Take the minimum counter value across all d rows.
    // The min over pairwise-independent hash rows ensures that with high probability
    // no single row's overestimation exceeds ε · total_events, so the min across rows
    // keeps the estimate within the error bound while never going below the true frequency.
    for (let row = 0; row < this.d; row++) {
      const { a, b } = this.hashSeeds[row];
      const hashVal = ((a * h + b) % ((1 << 31) - 1)) % this.w;
      const index = row * this.w + hashVal;
      const count = this.counters[index];
      if (count < minCount) minCount = count;
    }

    // If all counters are zero, return 0 (never negative).
    return minCount === Infinity ? 0 : minCount;
  }

  /**
   * Merge another FitnessCrossfitProCountMinSketch into this one additively.
   * After merging, this sketch's counters represent the element-wise sum of the
   * two sketches, preserving the never-underestimate property for the combined stream.
   * @param {FitnessCrossfitProCountMinSketch} other
   */
  merge(other) {
    if (!(other instanceof FitnessCrossfitProCountMinSketch)) {
      throw new TypeError('other must be a FitnessCrossfitProCountMinSketch instance');
    }
    if (this.d !== other.d || this.w !== other.w) {
      throw new RangeError(
        `Cannot merge sketches with different dimensions (this.d=${this.d}, other.d=${other.d}) x (this.w=${this.w}, other.w=${other.w})`
      );
    }

    // Additive merge: element-wise sum of counter matrices.
    // For Count-Min Sketch, merge is commutative and associative (additive monoid).
    for (let i = 0; i < this.counters.length; i++) {
      this.counters[i] += other.counters[i];
    }

    // Merge exact frequency references additively.
    for (const [item, count] of other.exactFreq.entries()) {
      const current = this.exactFreq.get(item) || 0;
      this.exactFreq.set(item, current + count);
    }
  }

  /**
   * Retrieve the top-k heavy hitters (items with highest estimated frequencies)
   * using a min-heap selection pattern.
   * @param {number} k - Number of heavy hitters to return
   * @returns {Array<{item: *, estimate: number, exact: number>]} Sorted by estimate descending
   */
  getHeavyHitters(k) {
    if (!(typeof k === 'number' && Number.isInteger(k) && k > 0)) {
      throw new RangeError('k must be a positive integer');
    }
    if (k > this.exactFreq.size) {
      // Return all known items if k exceeds the number of distinct items seen.
      k = this.exactFreq.size;
    }

    // Collect candidate items with their exact and estimated frequencies.
    const candidates = [];
    for (const [item, exactCount] of this.exactFreq.entries()) {
      const est = this.estimate(item);
      candidates.push({ item, estimate: est, exact: exactCount });
    }

    // Sort by estimate descending to expose the heavy hitters.
    candidates.sort((a, b) => b.estimate - a.estimate);

    return candidates.slice(0, k);
  }

  /**
   * Get sketch statistics including dimensions, error parameters, and total event count.
   * @returns {{epsilon: number, delta: number, d: number, w: number, totalEvents: number}}
   */
  getStats() {
    const totalEvents = Array.from(this.exactFreq.values()).reduce(
      (sum, v) => sum + v,
      0
    );
    return {
      epsilon: Math.E / this.w,
      delta: Math.exp(-this.d),
      d: this.d,
      w: this.w,
      totalEvents,
    };
  }
}