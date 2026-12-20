/**
 * WeatherRadarAtlasFenwickTree — Binary Indexed Tree (Fenwick Tree) engine.
 * Supports O(log n) point updates, prefix sum queries, and range sum queries.
 * Uses 1-based indexing internally.
 */
export class WeatherRadarAtlasFenwickTree {
  /**
   * Build a BIT from an initial array (0-based).
   * @param {number[]} arr - Initial values (0-based).
   */
  build(arr) {
    this.n = arr.length;
    this.tree = new Array(this.n + 1).fill(0); // 1-based tree
    // Prefix sums into the tree: tree[i] = sum of arr[i-lowbit(i) ... i-1]
    for (let i = 0; i < this.n; i += 1) {
      this._pointAdd(i + 1, arr[i]); // store 1-based
    }
  }

  /**
   * Internal: add delta to position i (1-based).
   * @param {number} i - 1-based index
   * @param {number} delta - value to add
   */
  _pointAdd(i, delta) {
    while (i <= this.n) {
      this.tree[i] += delta;
      i += this._lowbit(i);
    }
  }

  /**
   * Point update: set arr[index] += delta (1-based index).
   * @param {number} index - 1-based index in the original array
   * @param {number} delta - value to add
   */
  update(index, delta) {
    if (index < 1 || index > this.n) {
      throw new Error(`Index out of bounds: ${index}, array size: ${this.n}`);
    }
    this._pointAdd(index, delta);
  }

  /**
   * Prefix sum S[1..index] (1-based).
   * @param {number} index - 1-based index
   * @returns {number}
   */
  prefixSum(index) {
    if (index === 0) return 0;
    if (index < 0 || index > this.n) {
      throw new Error(`Index out of bounds: ${index}, array size: ${this.n}`);
    }
    let s = 0;
    while (index > 0) {
      s += this.tree[index];
      index -= this._lowbit(index);
    }
    return s;
  }

  /**
   * Range sum query S[L..R] inclusive (1-based).
   * @param {number} l - left index (1-based)
   * @param {number} r - right index (1-based)
   * @returns {number}
   */
  rangeSum(l, r) {
    if (l < 1 || r > this.n || l > r) {
      throw new Error(`Invalid range [${l}, ${r}], array size: ${this.n}`);
    }
    return this.prefixSum(r) - this.prefixSum(l - 1);
  }

  /**
   * lowbit — index of the least significant set bit.
   * @param {number} i
   * @returns {number}
   */
  _lowbit(i) {
    return i & -i;
  }
}

/**
 * Render the BIT array visualizer inside the given container.
 * @param {HTMLElement} container
 * @param {number[]} tree - BIT tree (1-based, tree[0] unused)
 * @param {number} n - array length
 * @param {WeatherRadarAtlasFenwickTree} bitEngine
 */
export function renderBitArray(container, tree, n, bitEngine) {
  container.innerHTML = '';

  // Header with sum
  const sumDiv = document.createElement('div');
  sumDiv.className = 'bit-sum';
  sumDiv.textContent = `BIT: ${tree.slice(1).join(' ')}`;
  container.appendChild(sumDiv);

  // Render each index
  const arrayDiv = document.createElement('div');
  arrayDiv.className = 'bit-array';
  container.appendChild(arrayDiv);

  const responsibilityBars = document.getElementById('responsibility-bars');
  if (responsibilityBars) {
    responsibilityBars.innerHTML = '';
    for (let i = 1; i <= n; i += 1) {
      const lowbit = bitEngine._lowbit(i);
      const bar = document.createElement('div');
      bar.className = `responsibility-bar bit-${lowbit}`;
      const span = document.createElement('span');
      span.textContent = lowbit;
      bar.appendChild(span);
      responsibilityBars.appendChild(bar);
    }
  }

  // Render rows
  for (let i = 1; i <= n; i += 1) {
    const row = document.createElement('div');
    row.className = 'bit-row';

    const idxCell = document.createElement('span');
    idxCell.className = 'bit-index';
    idxCell.textContent = i;
    row.appendChild(idxCell);

    const valCell = document.createElement('span');
    valCell.className = 'bit-value';
    valCell.textContent = tree[i];
    row.appendChild(valCell);

    arrayDiv.appendChild(row);
  }
}

/**
 * Highlight the update/query path in the BIT array.
 * @param {HTMLElement} arrayContainer
 * @param {number[]} tree
 * @param {number} n
 * @param {number[]} path - array of 1-based indices that form the path
 * @param {string} className - CSS class to add (e.g. 'active')
 */
export function highlightPath(arrayContainer, tree, n, path, className) {
  const indices = arrayContainer.querySelectorAll('.bit-index');
  indices.forEach((idx) => {
    idx.classList.remove('active');
  });
  path.forEach((idx) => {
    if (idx >= 1 && idx <= n) {
      const el = indices[idx - 1];
      if (el) {
        el.classList.add(className);
      }
    }
  });
}

/**
 * Initialize the UI bindings for the Fenwick Tree demo.
 * @param {WeatherRadarAtlasFenwickTree} bit
 * @param {HTMLElement} rootEl
 */
export function initFenwickUI(bit, rootEl) {
  const arrInput = rootEl.querySelector('#arr-input');
  const buildBtn = rootEl.querySelector('#btn-build');
  const updateIdxInput = rootEl.querySelector('#update-index');
  const updateDeltaInput = rootEl.querySelector('#update-delta');
  const updateBtn = rootEl.querySelector('#btn-update');
  const rangeLInput = rootEl.querySelector('#range-l');
  const rangeRInput = rootEl.querySelector('#range-r');
  const rangeBtn = rootEl.querySelector('#btn-range');
  const bitContainer = rootEl.querySelector('#bit-container');
  const prefixSumDisplay = rootEl.querySelector('#prefix-sum');
  const rangeSumDisplay = rootEl.querySelector('#range-sum');

  let initialized = false;

  function render() {
    const arrStr = arrInput.value.trim();
    if (!arrStr) return;
    const arr = arrStr.split(',').map((s) => Number(s.trim())).filter((v) => !isNaN(v));
    if (arr.length === 0) return;
    bit.build(arr);
    renderBitArray(bitContainer, bit.tree, arr.length, bit);
    initialized = true;
  }

  buildBtn.addEventListener('click', () => {
    render();
    render();
  });

  updateBtn.addEventListener('click', () => {
    if (!initialized) return;
    const idx = Number(updateIdxInput.value);
    const delta = Number(updateDeltaInput.value);
    try {
      bit.update(idx, delta);
      // Re-render with highlight
      renderBitArray(bitContainer, bit.tree, bit.n, bit);
      // Highlight the update path
      const path = [];
      let i = idx;
      while (i <= bit.n) {
        path.push(i);
        i += bit._lowbit(i);
      }
      highlightPath(bitContainer, bit.tree, bit.n, path, 'active');
      // Update display
      prefixSumDisplay.textContent = bit.prefixSum(idx);
    } catch (e) {
      alert(e.message);
    }
  });

  rangeBtn.addEventListener('click', () => {
    if (!initialized) return;
    const l = Number(rangeLInput.value);
    const r = Number(rangeRInput.value);
    try {
      const rs = bit.rangeSum(l, r);
      rangeSumDisplay.textContent = rs;
      // Highlight the range path
      const pathL = [];
      let i = l;
      while (i > 0) {
        pathL.push(i);
        i -= bit._lowbit(i);
      }
      const pathR = [];
      let j = r;
      while (j > 0) {
        pathR.push(j);
        j -= bit._lowbit(j);
      }
      const allPath = [...pathL, ...pathR].filter((v, i, a) => a.indexOf(v) === i);
      highlightPath(bitContainer, bit.tree, bit.n, allPath, 'active');
    } catch (e) {
      alert(e.message);
    }
  });
}