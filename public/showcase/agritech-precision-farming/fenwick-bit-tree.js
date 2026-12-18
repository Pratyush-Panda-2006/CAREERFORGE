export class AgritechPrecisionFarmingFenwickTree {
  constructor(arr = []) {
    this.n = 0;
    this.tree = [0];
    if (arr.length > 0) this.build(arr);
  }

  build(arr) {
    this.n = arr.length;
    this.tree = new Array(this.n + 1).fill(0);
    for (let i = 0; i < this.n; i += 1) {
      this.update(i, arr[i]);
    }
  }

  update(index, delta) {
    if (index < 0 || index >= this.n) throw new RangeError('Index out of bounds');
    let i = index + 1;
    while (i <= this.n) {
      this.tree[i] += delta;
      i += i & -i;
    }
  }

  prefixSum(index) {
    if (index < 0) return 0;
    let i = Math.min(index, this.n - 1) + 1;
    let sum = 0;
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
  const fw = new AgritechPrecisionFarmingFenwickTree([3, 2, -1, 6, 5, 4, -3, 3]);
  document.getElementById('fw-stage').textContent = `RangeSum[1..4] = ${fw.rangeSum(1, 4)}`;
}
