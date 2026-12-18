export class CybersecuritySentinelFenwickTree {
  constructor(size = 0) {
    this.n = size;
    this.tree = new Array(size + 1).fill(0);
    this.values = new Array(size + 1).fill(0);
  }

  build(arr) {
    this.n = arr.length;
    this.tree = new Array(this.n + 1).fill(0);
    this.values = new Array(this.n + 1).fill(0);
    for (let i = 0; i < this.n; i++) {
      this.update(i + 1, arr[i]);
    }
  }

  update(index, delta) {
    if (index < 1 || index > this.n) {
      throw new RangeError(`Fenwick index ${index} out of bounds [1, ${this.n}]`);
    }
    this.values[index] += delta;
    let i = index;
    while (i <= this.n) {
      this.tree[i] += delta;
      i += i & -i;
    }
  }

  prefixSum(index) {
    if (index <= 0) return 0;
    const bounded = Math.min(index, this.n);
    let sum = 0;
    let i = bounded;
    while (i > 0) {
      sum += this.tree[i];
      i -= i & -i;
    }
    return sum;
  }

  rangeSum(l, r) {
    if (l > r) return 0;
    return this.prefixSum(r) - this.prefixSum(l - 1);
  }
}

if (typeof document !== 'undefined') {
  const bit = new CybersecuritySentinelFenwickTree();
  const arrInput = document.getElementById('arr-input');
  const grid = document.getElementById('bit-grid');
  const statusEl = document.getElementById('bit-status');

  const render = (highlight = new Set(), msg = '') => {
    let html = '';
    for (let i = 1; i <= bit.n; i++) {
      const lowbit = i & -i;
      const start = i - lowbit + 1;
      const clsName = highlight.has(i) ? 'cell-box active' : 'cell-box';
      html += `<div class="${clsName}"><div><strong>#${i}</strong></div><div>BIT: ${bit.tree[i]}</div><div style="font-size:0.72rem;color:#94a3b8">[${start}..${i}]</div></div>`;
    }
    grid.innerHTML = html;
    if (msg) statusEl.textContent = msg;
  };

  const buildFromInput = () => {
    const nums = arrInput.value.split(',').map((s) => Number(s.trim())).filter((n) => !Number.isNaN(n));
    bit.build(nums);
    render(new Set(), `Built BIT of size ${bit.n}`);
  };

  document.getElementById('build-btn').addEventListener('click', buildFromInput);
  document.getElementById('upd-btn').addEventListener('click', () => {
    const idx = Number(document.getElementById('upd-idx').value);
    const delta = Number(document.getElementById('upd-delta').value);
    if (idx < 1 || idx > bit.n || Number.isNaN(delta)) return;
    const touched = new Set();
    for (let i = idx; i <= bit.n; i += i & -i) touched.add(i);
    bit.update(idx, delta);
    render(touched, `Added ${delta} at index ${idx}`);
  });
  document.getElementById('query-btn').addEventListener('click', () => {
    const l = Number(document.getElementById('q-l').value);
    const r = Number(document.getElementById('q-r').value);
    const sum = bit.rangeSum(l, r);
    const touched = new Set();
    for (let i = Math.min(r, bit.n); i > 0; i -= i & -i) touched.add(i);
    for (let i = Math.max(0, l - 1); i > 0; i -= i & -i) touched.add(i);
    render(touched, `rangeSum(${l}, ${r}) = ${sum}`);
  });

  buildFromInput();
}
