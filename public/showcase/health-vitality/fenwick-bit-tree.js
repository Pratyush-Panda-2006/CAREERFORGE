export class HealthVitalityFenwickTree {
  constructor(size = 0) {
    this.n = size;
    this.tree = new Array(size + 1).fill(0);
    this.values = new Array(size).fill(0);
  }

  static lowbit(i) {
    return i & -i;
  }

  build(arr) {
    if (!Array.isArray(arr)) {
      throw new Error('Input must be an array of numbers.');
    }
    this.n = arr.length;
    this.values = arr.map((v) => Number(v) || 0);
    this.tree = new Array(this.n + 1).fill(0);

    for (let i = 1; i <= this.n; i++) {
      this.tree[i] += this.values[i - 1];
      const parent = i + HealthVitalityFenwickTree.lowbit(i);
      if (parent <= this.n) {
        this.tree[parent] += this.tree[i];
      }
    }
    return this.tree;
  }

  update(index, delta) {
    const idx = Number(index);
    const d = Number(delta);
    if (!Number.isInteger(idx) || idx < 1 || idx > this.n) {
      throw new Error(`Index ${index} out of 1-based bounds [1, ${this.n}].`);
    }
    if (!Number.isFinite(d)) {
      throw new Error(`Delta ${delta} must be finite.`);
    }

    this.values[idx - 1] += d;
    const touched = [];
    for (let i = idx; i <= this.n; i += HealthVitalityFenwickTree.lowbit(i)) {
      this.tree[i] += d;
      touched.push(i);
    }
    return touched;
  }

  prefixSum(index) {
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0 || idx > this.n) {
      throw new Error(`Index ${index} out of bounds [0, ${this.n}].`);
    }
    let sum = 0;
    const visited = [];
    for (let i = idx; i > 0; i -= HealthVitalityFenwickTree.lowbit(i)) {
      sum += this.tree[i];
      visited.push(i);
    }
    return { sum, visited };
  }

  rangeSum(l, r) {
    const left = Number(l);
    const right = Number(r);
    if (!Number.isInteger(left) || !Number.isInteger(right) || left < 1 || right > this.n || left > right) {
      throw new Error(`Invalid range [${l}, ${r}] for size ${this.n}.`);
    }
    const rightRes = this.prefixSum(right);
    const leftRes = this.prefixSum(left - 1);
    return {
      sum: rightRes.sum - leftRes.sum,
      visitedRight: rightRes.visited,
      visitedLeft: leftRes.visited,
    };
  }

  getResponsibilityRange(i) {
    const lb = HealthVitalityFenwickTree.lowbit(i);
    return [i - lb + 1, i];
  }
}

if (typeof document !== 'undefined') {
  const bit = new HealthVitalityFenwickTree();
  let activeNodes = new Set();

  const arrayInput = document.getElementById('arrayInput');
  const buildBtn = document.getElementById('buildBtn');
  const updateIdx = document.getElementById('updateIdx');
  const updateDelta = document.getElementById('updateDelta');
  const updateBtn = document.getElementById('updateBtn');
  const rangeL = document.getElementById('rangeL');
  const rangeR = document.getElementById('rangeR');
  const queryBtn = document.getElementById('queryBtn');
  const resultBanner = document.getElementById('resultBanner');
  const bitGrid = document.getElementById('bitGrid');

  const render = () => {
    bitGrid.innerHTML = '';
    for (let i = 1; i <= bit.n; i++) {
      const [start, end] = bit.getResponsibilityRange(i);
      const lb = HealthVitalityFenwickTree.lowbit(i);
      const card = document.createElement('div');
      card.className = `bit-cell ${activeNodes.has(i) ? 'active-node' : ''}`;
      card.innerHTML = `
        <div class="cell-top">
          <span class="idx-badge">BIT[${i}]</span>
          <span class="lb-badge">lowbit=${lb}</span>
        </div>
        <div class="cell-val">${bit.tree[i]}</div>
        <div class="cell-raw">arr[${i}] = ${bit.values[i - 1]}</div>
        <div class="range-bar">Covers [${start}..${end}]</div>
      `;
      bitGrid.appendChild(card);
    }
  };

  const handleBuild = () => {
    const nums = arrayInput.value
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
    if (!nums.length) return;
    bit.build(nums);
    activeNodes = new Set();
    resultBanner.textContent = `Built 1-based Fenwick Tree of size ${bit.n}.`;
    render();
  };

  buildBtn.addEventListener('click', handleBuild);

  updateBtn.addEventListener('click', () => {
    try {
      const idx = Number(updateIdx.value);
      const delta = Number(updateDelta.value);
      const touched = bit.update(idx, delta);
      activeNodes = new Set(touched);
      resultBanner.textContent = `Updated index ${idx} by ${delta >= 0 ? '+' : ''}${delta}. Traversed BIT nodes: [${touched.join(' → ')}]`;
      render();
    } catch (err) {
      resultBanner.textContent = err.message;
    }
  });

  queryBtn.addEventListener('click', () => {
    try {
      const l = Number(rangeL.value);
      const r = Number(rangeR.value);
      const res = bit.rangeSum(l, r);
      activeNodes = new Set([...res.visitedRight, ...res.visitedLeft]);
      resultBanner.textContent = `Range Sum [${l}, ${r}] = ${res.sum} (R path: [${res.visitedRight.join(', ')}], L-1 path: [${res.visitedLeft.join(', ')}])`;
      render();
    } catch (err) {
      resultBanner.textContent = err.message;
    }
  });

  handleBuild();
}
