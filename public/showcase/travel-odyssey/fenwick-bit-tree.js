export class TravelOdysseyFenwickTree {
  /**
   * Fenwick Tree (Binary Indexed Tree) supporting O(log n) point updates
   * and prefix sum queries.
   * - Uses 1-based indexing internally.
   * - lowbit(i) = i & -i determines the range of responsibility for each index.
   */
  constructor(arr = []) {
    this.n = 0;
    this.bit = []; // 1-based BIT array, bit[0] unused
    if (arr.length > 0) this.build(arr);
  }

  /** Build the BIT from an initial array (0-based input, stored internally 1-based). */
  build(arr) {
    this.n = arr.length;
    if (this.n === 0) { this.bit = []; return; }

    // bit[1..n], initialize with zeros then add each element's contribution
    this.bit = new Array(this.n + 1).fill(0);

    // O(n log n) construction: for each position i (1-based), add arr[i-1] to its responsibility range
    for (let i = 1; i <= this.n; i++) {
      const val = arr[i - 1];
      let j = i;
      while (j <= this.n) {
        this.bit[j] += val;
        j += j & -j; // move to next responsible index
      }
    }
  }

  /**
   * Point update: add `delta` to position `idx` (1-based index).
   * @param {number} idx - 1-based index in the original array
   * @param {number} delta - value to add (can be negative)
   */
  update(idx, delta) {
    if (idx < 1 || idx > this.n) {
      console.warn(`FenwickTree.update: index ${idx} out of range [1, ${this.n}]`);
      return;
    }
    let i = idx;
    while (i <= this.n) {
      this.bit[i] += delta;
      i += i & -i;
    }
  }

  /**
   * Prefix sum: compute sum of elements from index 1 to `idx` (1-based, inclusive).
   * @param {number} idx - 1-based index
   * @returns {number} sum of arr[1..idx]
   */
  prefixSum(idx) {
    if (idx < 1 || idx > this.n) {
      console.warn(`FenwickTree.prefixSum: index ${idx} out of range [1, ${this.n}]`);
      return 0;
    }
    let sum = 0;
    let i = idx;
    while (i > 0) {
      sum += this.bit[i];
      i -= i & -i; // move to parent covering smaller range
    }
    return sum;
  }

  /**
   * Range sum: compute sum of elements from index L to R (1-based, inclusive).
   * @param {number} l - left index (1-based)
   * @param {number} r - right index (1-based), l <= r
   * @returns {number} sum of arr[l..r]
   */
  rangeSum(l, r) {
    if (l < 1 || r > this.n || l > r) {
      console.warn(`FenwickTree.rangeSum: invalid range [${l}, ${r}] for n=${this.n}`);
      return 0;
    }
    return this.prefixSum(r) - this.prefixSum(l - 1);
  }

  /** Get the current underlying BIT array (1-based, index 0 is unused). */
  getBit() {
    return this.bit.slice(1); // return without the dummy 0th element for convenience
  }

  /** Get the effective array value at 1-based index `idx` (reconstructed from BIT). */
  getValueAt(idx) {
    // value[idx] = prefixSum(idx) - prefixSum(idx-1)
    if (idx < 1 || idx > this.n) return null;
    return this.prefixSum(idx) - this.prefixSum(idx - 1);
  }

  /** Return the number of elements. */
  size() { return this.n; }

  /** Return lowbit explanation for a given index. */
  lowbit(idx) { return idx & -idx; }
}

// --- Page interaction ---

if (typeof document !== 'undefined') {
  const fenwick = new TravelOdysseyFenwickTree();

  const arrIn = document.getElementById('arr-in');
  const buildBtn = document.getElementById('build-btn');
  const updI = document.getElementById('upd-i');
  const updD = document.getElementById('upd-d');
  const updBtn = document.getElementById('upd-btn');
  const qL = document.getElementById('q-l');
  const qR = document.getElementById('q-r');
  const qBtn = document.getElementById('q-btn');
  const bitViz = document.getElementById('bit-viz');
  const statusEl = document.querySelector('.status-line');

  /** Render the BIT responsibility visualization. */
  function renderBitViz( highlightedIndices = [] ) {
    bitViz.innerHTML = '';

    const bit = fenwick.getBit(); // bit[1..n] returned without dummy 0
    const n = fenwick.size();

    if (n === 0) {
      bitViz.innerHTML = '<div class="bit-cell" style="color: var(--muted)">empty</div>';
      return;
    }

    // Create one cell per BIT index 1..n
    for (let i = 1; i <= n; i++) {
      const val = bit[i - 1]; // getBit returns slice(1), so index i-1 corresponds to BIT index i
      const cell = document.createElement('div');
      cell.className = 'bit-cell';
      cell.textContent = `idx:${i} v:${val}`;
      cell.dataset.idx = i;

      // Highlight if this index was part of the last update/query path
      if (highlightedIndices.includes(i)) {
        cell.classList.add('active');
        cell.title = 'Was part of update/query path';
      }

      // Optional: show responsibility width as a small bar
      const lowbit = fenwick.lowbit(i);
      const bar = document.createElement('div');
      bar.className = 'resp-bar';
      const widthPercent = (lowbit / n) * 100;
      bar.style.width = `${Math.max(2, widthPercent)}%`;
      cell.appendChild(bar);

      const label = document.createElement('div');
      label.className = 'resp-label';
      label.textContent = `responsibility: ${lowbit} elements`;
      cell.appendChild(label);

      cell.addEventListener('click', () => {
        // On click, highlight this index and show its lowbit
        renderBitViz([i]);
        statusEl.textContent = `Index ${i}: lowbit = ${lowbit}, responsibility range covers ${lowbit} elements. Current value at idx ${i}: ${fenwick.getValueAt(i)}`;
      });

      bitViz.appendChild(cell);
    }

    statusEl.textContent = `BIT built with n=${n} elements`;
  }

  /** Render current prefix sum result. */
  function renderQueryResult(result, l, r) {
    statusEl.textContent = `[${l}, ${r}] Sum = ${result}`;
  }

  // --- Event listeners ---

  buildBtn.addEventListener('click', () => {
    const raw = arrIn.value;
    const arr = raw.split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n));
    fenwick.build(arr);
    renderBitViz();
  });

  updBtn.addEventListener('click', () => {
    const idx = Number(updI.value);
    const delta = Number(updD.value);
    if (isNaN(idx) || isNaN(delta)) {
      statusEl.textContent = 'Please enter valid index and delta.';
      return;
    }

    // Highlight the update path: all indices i, i+=lowbit(i) while i<=n
    const n = fenwick.size();
    const path = [];
    let i = idx;
    while (i <= n) {
      path.push(i);
      i += i & -i;
    }

    fenwick.update(idx, delta);
    renderBitViz(path);
    renderQueryResult(fenwick.rangeSum(1, n), 1, n);
    statusEl.textContent = `Point update: added ${delta} to index ${idx}`;
  });

  qBtn.addEventListener('click', () => {
    const l = Number(qL.value);
    const r = Number(qR.value);

    // Highlight the query path: all indices i, i-=lowbit(i) while i>0 for prefixSum(r) and prefixSum(l-1)
    const n = fenwick.size();

    const rightPath = [];
    let i = r;
    while (i > 0) {
      rightPath.push(i);
      i -= i & -i;
    }

    const leftPath = [];
    let j = l - 1;
    while (j > 0) {
      leftPath.push(j);
      j -= j & -j;
    }

    const highlighted = [...new Set([...rightPath, ...leftPath])];

    const result = fenwick.rangeSum(l, r);
    renderQueryResult(result, l, r);
    renderBitViz(highlighted);
    statusEl.textContent = `Range [${l}, ${r}] sum = ${result}`;
  });

  // Initial render
  buildBtn.click();
}