export class FitnessCrossfitProFenwickTree {
  constructor(arr = []) {
    this.n = 0;
    this.bit = [];
    if (arr.length > 0) this.build(arr);
  }

  /**
   * Build the Fenwick Tree from an array.
   * O(n) construction using the efficient bottom-up approach.
   * @param {number[]} arr - 0-based input array
   */
  build(arr) {
    this.n = arr.length;
    this.bit = new Array(this.n + 1).fill(0);
    // Copy original values into 1-indexed BIT (skip if n === 0)
    for (let i = 0; i < this.n; i++) {
      this.bit[i + 1] = arr[i];
    }
    // Bottom-up: for each index i, add its value to its parent i + lowbit(i)
    for (let i = 1; i <= this.n; i++) {
      const parent = i + (i & -i);
      if (parent <= this.n) {
        this.bit[parent] += this.bit[i];
      }
    }
  }

  /**
   * Point update: add delta to the element at the given 1-based index.
   * @param {number} index - 1-based index in the original array
   * @param {number} delta - value to add
   */
  update(index, delta) {
    if (index < 1 || index > this.n) return;
    let i = index;
    while (i <= this.n) {
      this.bit[i] += delta;
      i += i & -i; // move to next responsible range
    }
  }

  /**
   * Prefix sum: compute sum of elements from index 1 to the given 1-based index.
   * @param {number} index - 1-based index
   * @returns {number} sum of arr[1] + arr[2] + ... + arr[index]
   */
  prefixSum(index) {
    if (index < 1 || index > this.n) return 0;
    let i = index;
    let sum = 0;
    while (i > 0) {
      sum += this.bit[i];
      i -= i & -i; // move to parent responsible range
    }
    return sum;
  }

  /**
   * Range sum: compute sum of elements from index l to r (inclusive), both 1-based.
   * @param {number} l - left index (1-based)
   * @param {number} r - right index (1-based)
   * @returns {number} sum of arr[l] + arr[l+1] + ... + arr[r]
   */
  rangeSum(l, r) {
    if (l < 1 || r > this.n || l > r) return 0;
    return this.prefixSum(r) - this.prefixSum(l - 1);
  }
}