export class CybersecuritySentinelSegmentTree {
  constructor(arr = []) {
    this.n = 0; this.sum = []; this.min = []; this.lazy = [];
    if (arr.length > 0) this.build(arr);
  }
  build(arr) {
    this.n = arr.length;
    if (this.n === 0) { this.sum = []; this.min = []; this.lazy = []; return; }
    this.sum = new Array(4 * this.n).fill(0);
    this.min = new Array(4 * this.n).fill(Infinity);
    this.lazy = new Array(4 * this.n).fill(0);
    const buildNode = (node, start, end) => {
      if (start === end) { this.sum[node] = arr[start]; this.min[node] = arr[start]; return; }
      const mid = (start + end) >> 1;
      buildNode(node * 2, start, mid);
      buildNode(node * 2 + 1, mid + 1, end);
      this.sum[node] = this.sum[node * 2] + this.sum[node * 2 + 1];
      this.min[node] = Math.min(this.min[node * 2], this.min[node * 2 + 1]);
    };
    buildNode(1, 0, this.n - 1);
  }
  #push(node, start, end) {
    if (this.lazy[node] !== 0 && start !== end) {
      const mid = (start + end) >> 1;
      const val = this.lazy[node];
      this.sum[node * 2] += val * (mid - start + 1);
      this.min[node * 2] += val;
      this.lazy[node * 2] += val;
      this.sum[node * 2 + 1] += val * (end - mid);
      this.min[node * 2 + 1] += val;
      this.lazy[node * 2 + 1] += val;
      this.lazy[node] = 0;
    }
  }
  rangeUpdate(l, r, delta) {
    if (this.n === 0 || l > r || l < 0 || r >= this.n) return;
    const upd = (node, start, end) => {
      if (l <= start && end <= r) {
        this.sum[node] += delta * (end - start + 1);
        this.min[node] += delta;
        this.lazy[node] += delta;
        return;
      }
      this.#push(node, start, end);
      const mid = (start + end) >> 1;
      if (l <= mid) upd(node * 2, start, mid);
      if (r > mid) upd(node * 2 + 1, mid + 1, end);
      this.sum[node] = this.sum[node * 2] + this.sum[node * 2 + 1];
      this.min[node] = Math.min(this.min[node * 2], this.min[node * 2 + 1]);
    };
    upd(1, 0, this.n - 1);
  }
  querySum(l, r) {
    if (this.n === 0 || l > r || l < 0 || r >= this.n) return 0;
    const qry = (node, start, end) => {
      if (l <= start && end <= r) return this.sum[node];
      this.#push(node, start, end);
      const mid = (start + end) >> 1;
      let total = 0;
      if (l <= mid) total += qry(node * 2, start, mid);
      if (r > mid) total += qry(node * 2 + 1, mid + 1, end);
      return total;
    };
    return qry(1, 0, this.n - 1);
  }
  queryMin(l, r) {
    if (this.n === 0 || l > r || l < 0 || r >= this.n) return Infinity;
    const qry = (node, start, end) => {
      if (l <= start && end <= r) return this.min[node];
      this.#push(node, start, end);
      const mid = (start + end) >> 1;
      let res = Infinity;
      if (l <= mid) res = Math.min(res, qry(node * 2, start, mid));
      if (r > mid) res = Math.min(res, qry(node * 2 + 1, mid + 1, end));
      return res;
    };
    return qry(1, 0, this.n - 1);
  }
}
if (typeof document !== 'undefined') {
  const st = new CybersecuritySentinelSegmentTree();
  const arrIn = document.getElementById('arr-in'); const grid = document.getElementById('seg-grid'); const statusEl = document.getElementById('seg-status');
  const render = (msg = '') => {
    grid.innerHTML = st.sum.slice(1, Math.min(st.sum.length, 16)).map((s, idx) => `<div class="cell-box"><strong>#${idx+1}</strong><div>sum:${s}</div><div>min:${st.min[idx+1]}</div></div>`).join('');
    if (msg) statusEl.textContent = msg;
  };
  const build = () => { st.build(arrIn.value.split(',').map((s) => Number(s.trim())).filter((n) => !Number.isNaN(n))); render(`Built Segment Tree (n=${st.n})`); };
  document.getElementById('build-btn').addEventListener('click', build);
  document.getElementById('upd-btn').addEventListener('click', () => {
    const l = Number(document.getElementById('l-in').value); const r = Number(document.getElementById('r-in').value); const d = Number(document.getElementById('d-in').value);
    st.rangeUpdate(l, r, d); render(`Added ${d} to [${l}, ${r}]`);
  });
  document.getElementById('q-btn').addEventListener('click', () => {
    const l = Number(document.getElementById('l-in').value); const r = Number(document.getElementById('r-in').value);
    render(`[${l},${r}] Sum=${st.querySum(l,r)} Min=${st.queryMin(l,r)}`);
  });
  build();
}