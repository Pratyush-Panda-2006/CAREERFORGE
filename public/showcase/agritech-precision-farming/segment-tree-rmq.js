export class AgritechPrecisionFarmingSegmentTree {
  constructor(arr = []) {
    this.n = 0;
    this.sum = [];
    this.min = [];
    this.lazy = [];
    if (arr.length > 0) this.build(arr);
  }

  build(arr) {
    this.n = arr.length;
    const size = Math.max(4, this.n * 4);
    this.sum = new Array(size).fill(0);
    this.min = new Array(size).fill(Infinity);
    this.lazy = new Array(size).fill(0);
    if (this.n > 0) this.#buildNode(1, 0, this.n - 1, arr);
  }

  #buildNode(node, start, end, arr) {
    if (start === end) {
      this.sum[node] = arr[start];
      this.min[node] = arr[start];
      return;
    }
    const mid = (start + end) >> 1;
    this.#buildNode(node * 2, start, mid, arr);
    this.#buildNode(node * 2 + 1, mid + 1, end, arr);
    this.sum[node] = this.sum[node * 2] + this.sum[node * 2 + 1];
    this.min[node] = Math.min(this.min[node * 2], this.min[node * 2 + 1]);
  }

  #push(node, start, end) {
    if (this.lazy[node] !== 0 && start !== end) {
      const delta = this.lazy[node];
      const mid = (start + end) >> 1;
      const leftLen = mid - start + 1;
      const rightLen = end - mid;
      this.sum[node * 2] += delta * leftLen;
      this.min[node * 2] += delta;
      this.lazy[node * 2] += delta;
      this.sum[node * 2 + 1] += delta * rightLen;
      this.min[node * 2 + 1] += delta;
      this.lazy[node * 2 + 1] += delta;
      this.lazy[node] = 0;
    }
  }

  rangeUpdate(l, r, delta) {
    if (this.n === 0 || l > r) return;
    this.#updateNode(1, 0, this.n - 1, l, r, delta);
  }

  #updateNode(node, start, end, l, r, delta) {
    if (l > end || r < start) return;
    if (l <= start && end <= r) {
      this.sum[node] += delta * (end - start + 1);
      this.min[node] += delta;
      this.lazy[node] += delta;
      return;
    }
    this.#push(node, start, end);
    const mid = (start + end) >> 1;
    this.#updateNode(node * 2, start, mid, l, r, delta);
    this.#updateNode(node * 2 + 1, mid + 1, end, l, r, delta);
    this.sum[node] = this.sum[node * 2] + this.sum[node * 2 + 1];
    this.min[node] = Math.min(this.min[node * 2], this.min[node * 2 + 1]);
  }

  querySum(l, r) {
    if (this.n === 0 || l > r) return 0;
    return this.#querySumNode(1, 0, this.n - 1, l, r);
  }

  #querySumNode(node, start, end, l, r) {
    if (l > end || r < start) return 0;
    if (l <= start && end <= r) return this.sum[node];
    this.#push(node, start, end);
    const mid = (start + end) >> 1;
    return (
      this.#querySumNode(node * 2, start, mid, l, r) +
      this.#querySumNode(node * 2 + 1, mid + 1, end, l, r)
    );
  }

  queryMin(l, r) {
    if (this.n === 0 || l > r) return Infinity;
    return this.#queryMinNode(1, 0, this.n - 1, l, r);
  }

  #queryMinNode(node, start, end, l, r) {
    if (l > end || r < start) return Infinity;
    if (l <= start && end <= r) return this.min[node];
    this.#push(node, start, end);
    const mid = (start + end) >> 1;
    return Math.min(
      this.#queryMinNode(node * 2, start, mid, l, r),
      this.#queryMinNode(node * 2 + 1, mid + 1, end, l, r)
    );
  }
}

if (typeof document !== 'undefined') {
  const st = new AgritechPrecisionFarmingSegmentTree([5, 2, 8, 1, 9]);
  st.rangeUpdate(1, 3, 4);
  document.getElementById('st-stage').textContent = `Sum[0..4]=${st.querySum(0, 4)} | Min[1..3]=${st.queryMin(1, 3)}`;
}
