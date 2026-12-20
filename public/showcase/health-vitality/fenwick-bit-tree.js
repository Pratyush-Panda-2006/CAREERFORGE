/**
 * HealthVitalityFenwickTree — Binary Indexed Tree (Fenwick Tree)
 * Supporting O(log n) point updates, prefix sum queries, and range sum queries.
 * 1-based indexing invariant internally; UI layer may use 0-based or 1-based as needed.
 */
export class HealthVitalityFenwickTree {
  /**
   * @param {number[]} arr — initial array values (0-based conceptual, stored 1-based internally)
   */
  constructor(arr = []) {
    this.n = 0;
    this.tree = [];
    if (arr.length > 0) this.build(arr);
  }

  /**
   * Build the BIT from an initial array.
   * @param {number[]} arr
   */
  build(arr) {
    // Convention: arr[0] is a dummy, real values at arr[1..n]; n = arr.length - 1
    this.n = Math.max(0, arr.length - 1);
    if (this.n === 0) {
      this.tree = [];
      return;
    }
    // 1-based tree array (index 0 is unused)
    this.tree = new Array(this.n + 1).fill(0);
    // Seed: add each arr[i] into the BIT via point updates
    for (let i = 1; i <= this.n; i++) {
      this._pointAdd1Based(i, arr[i]);
    }
  }

  /**
   * Internal: add delta to position i (1-based). O(log n).
   * @param {number} i — 1-based index
   * @param {number} delta
   */
  _pointAdd1Based(i, delta) {
    while (i <= this.n) {
      this.tree[i] += delta;
      i += this._lowbit(i);
    }
  }

  /**
   * Point update: add delta to arr[index] (1-based index).
   * @param {number} index — 1-based index in the logical array
   * @param {number} delta — value to add (can be negative)
   */
  update(index, delta) {
    if (this.n === 0 || index < 1 || index > this.n) {
      this._setStatus(`Invalid index ${index}: must be in [1,${this.n}] or tree is empty.`);
      return;
    }
    this._pointAdd1Based(index, delta);
    this._setStatus(`Updated index ${index} by +${delta}.`);
  }

  /**
   * Prefix sum S[1..index] (1-based). O(log n).
   * @param {number} index — 1-based index
   * @returns {number}
   */
  prefixSum(index) {
    if (this.n === 0 || index < 1 || index > this.n) {
      return 0;
    }
    let s = 0;
    while (index > 0) {
      s += this.tree[index];
      index -= this._lowbit(index);
    }
    return s;
  }

  /**
   * Range sum S[l..r] inclusive (1-based). O(log n).
   * @param {number} l — 1-based left index
   * @param {number} r — 1-based right index (l <= r)
   * @returns {number}
   */
  rangeSum(l, r) {
    if (this.n === 0 || l < 1 || r > this.n || l > r) {
      this._setStatus(`Invalid range [${l}, ${r}]: must satisfy 1 <= l <= r <= ${this.n}.`);
      return 0;
    }
    const result = this.prefixSum(r) - this.prefixSum(l - 1);
    this._setStatus(`Range sum [${l}, ${r}] = ${result}.`);
    return result;
  }

  /**
   * Lowbit: i & -i — extracts the least significant set bit.
   * @param {number} i
   * @returns {number}
   */
  _lowbit(i) {
    return i & -i;
  }

  /** Set the status paragraph text (for UI feedback). */
  _setStatus(msg) {
    if (typeof document === 'undefined') return; // headless/test environment
    const el = document.getElementById('status');
    if (el) el.textContent = msg;
  }

  /** Render the BIT responsibility visualizer. */
  _renderViz() {
    const container = document.getElementById('bit-viz');
    if (!container || this.n === 0) return;
    // Compute responsibility ranges: i is responsible for [i - lowbit(i) + 1 , i]
    const cells = [];
    for (let i = 1; i <= this.n; i++) {
      const low = this._lowbit(i);
      const start = i - low + 1;
      const end = i;
      const prefixEnd = this.prefixSum(end);
      const prefixStart = low > 1 ? this.prefixSum(start - 1) : 0;
      const rangeSum = prefixEnd - prefixStart;
      const cls = 'cell-box responsible';
      cells.push(`<div class="${cls}" title="idx ${i}: responsible [${start}, ${end}], lowbit=${low}, sum=${rangeSum}">i=${i}<br/>lowbit=${low}</div>`);
    }
    container.innerHTML = cells.join('');
  }
}

// --- UI wiring when running in a browser context ---
if (typeof document !== 'undefined') {
  const fenwick = new HealthVitalityFenwickTree();

  // --- Helpers ---
  const el = (sel) => document.querySelector(sel);
  const setStatus = (msg) => { const e = el('#status'); if (e) e.textContent = msg; };

  // --- Build ---
  el('#build-btn').addEventListener('click', () => {
    const raw = el('#arr-in').value;
    const arr = raw.split(',').map((s) => Number(s.trim())).filter((n) => !Number.isNaN(n));
    fenwick.build(arr);
    setStatus(`Built BIT with n = ${fenwick.n}`);
    fenwick._renderViz();
  });

  // --- Point Update ---
  el('#upd-btn').addEventListener('click', () => {
    const idx = Number(el('#upd-i').value);
    const delta = Number(el('#upd-d').value);
    fenwick.update(idx, delta);
    fenwick._renderViz();
  });

  // --- Range Query ---
  el('#q-btn').addEventListener('click', () => {
    const l = Number(el('#l-in').value);
    const r = Number(el('#r-in').value);
    const result = fenwick.rangeSum(l, r);
    setStatus(`Range sum [${l}, ${r}] = ${result}`);
    fenwick._renderViz();
  });

  // --- Initial render ---
  el('#build-btn').click();
}