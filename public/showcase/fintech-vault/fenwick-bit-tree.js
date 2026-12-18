export class FintechVaultFenwickTree {
  constructor(arr = []) {
    this.n = 0;
    this.tree = [0];
    if (arr.length > 0) {
      this.build(arr);
    }
  }

  build(arr) {
    this.n = arr.length;
    this.tree = new Array(this.n + 1).fill(0);
    for (let i = 0; i < this.n; i++) {
      this.update(i, arr[i]);
    }
    return this;
  }

  update(index, delta) {
    if (index < 0 || index >= this.n) {
      throw new RangeError(`Index ${index} out of bounds [0, ${this.n - 1}]`);
    }
    let i = index + 1;
    while (i <= this.n) {
      this.tree[i] += delta;
      i += i & -i;
    }
    return this;
  }

  prefixSum(index) {
    if (index < 0) return 0;
    const clamped = Math.min(index, this.n - 1);
    let i = clamped + 1;
    let sum = 0;
    while (i > 0) {
      sum += this.tree[i];
      i -= i & -i;
    }
    return sum;
  }

  rangeSum(l, r) {
    if (r < l || this.n === 0) return 0;
    const left = Math.max(0, l);
    const right = Math.min(this.n - 1, r);
    if (right < left) return 0;
    return this.prefixSum(right) - (left > 0 ? this.prefixSum(left - 1) : 0);
  }
}

export default FintechVaultFenwickTree;

if (typeof document !== 'undefined') {
  const bit = new FintechVaultFenwickTree([3, 2, -1, 6, 5, 4, -3, 3]);
  const cellsEl = document.getElementById('bit-cells');
  const resultEl = document.getElementById('bit-result');

  const render = () => {
    if (cellsEl) {
      cellsEl.innerHTML = bit.tree
        .slice(1)
        .map((v, i) => `<div class="bit-cell"><div>[${i + 1}]</div><strong>${v}</strong></div>`)
        .join('');
    }
  };

  document.getElementById('bit-update')?.addEventListener('click', () => {
    const idx = Number(document.getElementById('bit-idx')?.value || 0);
    const delta = Number(document.getElementById('bit-delta')?.value || 0);
    bit.update(idx, delta);
    render();
  });

  document.getElementById('bit-query')?.addEventListener('click', () => {
    const l = Number(document.getElementById('bit-l')?.value || 0);
    const r = Number(document.getElementById('bit-r')?.value || 0);
    if (resultEl) resultEl.textContent = String(bit.rangeSum(l, r));
  });

  render();
}
