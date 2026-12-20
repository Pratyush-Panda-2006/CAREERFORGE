/**
 * StreamingCinemaHubFenwickTree — Binary Indexed Tree (Fenwick Tree) engine.
 * Supports O(log n) point updates and prefix sum / range sum queries.
 * Uses 1-based indexing internally.
 */
export class StreamingCinemaHubFenwickTree {
  constructor(arr = []) {
    this.n = 0;
    this.tree = [];
    if (arr.length > 0) this.build(arr);
  }

  /** Build the BIT from an initial array (0-based input, stored 1-based internally). */
  build(arr) {
    this.n = arr.length;
    if (this.n === 0) { this.tree = []; return; }
    // 1-indexed tree of size n+1 (index 0 unused)
    this.tree = new Array(this.n + 1).fill(0);
    // Seed the tree with original values
    for (let i = 0; i < this.n; i++) {
      this.tree[i + 1] = arr[i];
    }
    // O(n) construction: accumulate each node's value to its parent (i + lowbit(i))
    for (let i = 1; i <= this.n; i++) {
      const parent = i + this.lowbit(i);
      if (parent <= this.n) {
        this.tree[parent] += this.tree[i];
      }
    }
  }

  /** Point update: add delta to element at 1-based index. */
  update(index, delta) {
    if (index < 1 || index > this.n) return;
    let i = index;
    while (i <= this.n) {
      this.tree[i] += delta;
      i += this.lowbit(i);
    }
  }

  /** Prefix sum S[1..index] (1-based). */
  prefixSum(index) {
    if (index <= 0) return 0;
    if (index > this.n) index = this.n;
    let s = 0;
    let i = index;
    while (i > 0) {
      s += this.tree[i];
      i -= this.lowbit(i);
    }
    return s;
  }

  /** Range sum S[l..r] (1-based, inclusive). */
  rangeSum(l, r) {
    if (l < 1) l = 1;
    if (r > this.n) r = this.n;
    if (l > r) return 0;
    return this.prefixSum(r) - this.prefixSum(l - 1);
  }

  /** Lowbit helper: i & -i */
  lowbit(i) {
    return i & -i;
  }

  /** Get current tree array (1-indexed, index 0 is dummy). */
  getTree() {
    return this.tree.slice(1);
  }

  /** Get current underlying array derived from the BIT. */
  getArray() {
    // Recover original array from BIT via prefix differences
    const arr = new Array(this.n);
    for (let i = 0; i < this.n; i++) {
      arr[i] = this.prefixSum(i + 1) - this.prefixSum(i);
    }
    return arr;
  }
}

/**
 * DOM Initialization — wire the class up to the HTML controls.
 * Executes after the module script loads in the browser.
 */
export function initFenwickBITDOM() {
  const tree = new StreamingCinemaHubFenwickTree();

  // --- Build ---
  const arrInput = document.getElementById('fenwick-arr');
  const buildBtn = document.getElementById('fenwick-build');
  const statusEl = document.getElementById('fenwick-status');

  buildBtn.addEventListener('click', () => {
    const raw = arrInput.value;
    const arr = raw.split(',').map(s => Number(s.trim())).filter(n => !Number.isNaN(n));
    tree.build(arr);
    statusEl.textContent = `Built BIT (n=${tree.n}); tree sizes: ${tree.getTree().length}`;
    renderTree(tree, []);
    renderRangeBars(tree);
  });

  // --- Point Update ---
  const updIdxInput = document.getElementById('fenwick-updidx');
  const updDeltaInput = document.getElementById('fenwick-upddelta');
  const updBtn = document.getElementById('fenwick-upd');

  updBtn.addEventListener('click', () => {
    const idx = Number(updIdxInput.value);
    const delta = Number(updDeltaInput.value);
    tree.update(idx, delta);
    statusEl.textContent = `Updated index ${idx} by delta ${delta}`;
    renderTree(tree, [idx]); // highlight path
    renderRangeBars(tree);
  });

  // --- Range Sum Query ---
  const qlInput = document.getElementById('fenwick-ql');
  const qrInput = document.getElementById('fenwick-qr');
  const qBtn = document.getElementById('fenwick-q');
  const qStatus = document.getElementById('fenwick-qstatus');

  qBtn.addEventListener('click', () => {
    const l = Number(qlInput.value);
    const r = Number(qrInput.value);
    const result = tree.rangeSum(l, r);
    qStatus.textContent = `[${l}, ${r}] Sum = ${result}`;
    // highlight the range path
    renderTree(tree, [l, r], true);
  });

  // --- Initial render ---
  buildBtn.click();
}

/** Render the BIT cells visualizer, highlighting the given 1-based indices. */
function renderTree(tree, highlights = [], isRange = false) {
  const viz = document.getElementById('fenwick-vis');
  const arr = tree.getTree();
  const n = arr.length;

  // Build path highlights if needed
  const highlighted = new Set();
  if (isRange) {
    // For range query, highlight the union of two prefix paths
    let i = highlights[0];
    while (i > 0) {
      highlighted.add(i);
      i -= tree.lowbit(i);
    }
    i = highlights[1];
    while (i > 0) {
      highlighted.add(i);
      i -= tree.lowbit(i);
    }
  } else {
    highlights.forEach(idx => {
      if (idx && idx >= 1 && idx <= tree.n) {
        let i = idx;
        while (i > 0) {
          highlighted.add(i);
          i -= tree.lowbit(i);
        }
      }
    });
  }

  let cells = arr.map((val, idx1based) => {
    const idx = idx1based; // 1-based index
    const low = tree.lowbit(idx);
    const isActive = highlighted.has(idx);
    const resp = low; // responsibility = lowbit value

    const cls = ['cell-box'];
    if (isActive) cls.push('active');
    // Add responsibility indicator
    let respHtml = '';
    if (resp > 0) {
      respHtml = `<span class="lowbit">lowbit:${resp}</span><span class="responsibility">resp:${resp}</span>`;
    }

    return `
      <div class="${cls.join(' ')}">
        <div class="cell-label">#${idx}</div>
        <div class="cell-value">${val}</div>
        ${respHtml}
      </div>`;
  }).join('');

  viz.innerHTML = cells;
}

/** Render range-bar under the BIT visualization showing how each cell's responsibility spans. */
function renderRangeBars(tree) {
  const viz = document.getElementById('fenwick-vis');
  const arr = tree.getTree();
  const n = arr.length;

  let bars = '';
  for (let i = 1; i <= n; i++) {
    const low = tree.lowbit(i);
    const widthPercent = n > 0 ? (low / n) * 100 : 0;
    bars += `
      <div>
        <div class="cell-label">#${i}</div>
        <div class="cell-value" style="font-size:0.8rem;">${arr[i-1]}</div>
        <div class="range-bar">
          <div class="range-bar-fill" style="width:${widthPercent}%"></div>
        </div>
        <div class="cell-range">lowbit:${low}</div>
      </div>`;
  }
  viz.innerHTML = bars;
}

/** Initialize when DOM is ready */
if (typeof document !== 'undefined') {
  initFenwickBITDOM();
}