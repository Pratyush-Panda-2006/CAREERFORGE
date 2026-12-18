export class SaasLaunchpadFenwickTree {
  constructor(size = 0) { this.n = size; this.tree = new Array(size + 1).fill(0); }
  build(arr) { this.n = arr.length; this.tree = new Array(this.n + 1).fill(0); for (let i = 0; i < this.n; i++) this.update(i + 1, arr[i]); }
  update(index, delta) {
    if (index < 1 || index > this.n) throw new RangeError('Index out of bounds');
    for (let i = index; i <= this.n; i += i & -i) this.tree[i] += delta;
  }
  prefixSum(index) {
    if (index <= 0) return 0;
    let sum = 0; for (let i = Math.min(index, this.n); i > 0; i -= i & -i) sum += this.tree[i]; return sum;
  }
  rangeSum(l, r) { return l > r ? 0 : this.prefixSum(r) - this.prefixSum(l - 1); }
}
if (typeof document !== 'undefined') {
  const bit = new SaasLaunchpadFenwickTree(); const arrEl = document.getElementById('arr-input'); const grid = document.getElementById('bit-grid'); const statusEl = document.getElementById('bit-status');
  const render = (msg = '') => {
    let h = ''; for (let i = 1; i <= bit.n; i++) h += `<div class="cell-box"><strong>#${i}</strong><div>${bit.tree[i]}</div></div>`;
    grid.innerHTML = h; if (msg) statusEl.textContent = msg;
  };
  const build = () => { bit.build(arrEl.value.split(',').map((s) => Number(s.trim())).filter((n) => !Number.isNaN(n))); render(`Built BIT (${bit.n})`); };
  document.getElementById('build-btn').addEventListener('click', build);
  document.getElementById('upd-btn').addEventListener('click', () => { bit.update(Number(document.getElementById('upd-idx').value), Number(document.getElementById('upd-delta').value)); render('Updated'); });
  document.getElementById('query-btn').addEventListener('click', () => { const l = Number(document.getElementById('q-l').value); const r = Number(document.getElementById('q-r').value); render(`rangeSum(${l},${r}) = ${bit.rangeSum(l,r)}`); });
  build();
}