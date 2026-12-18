export class FintechVaultCountMinSketch {
  constructor({ epsilon = 0.01, delta = 0.01, width = null, depth = null } = {}) {
    this.epsilon = epsilon;
    this.delta = delta;
    this.width = width ?? Math.max(8, Math.ceil(Math.E / epsilon));
    this.depth = depth ?? Math.max(2, Math.ceil(Math.log(1 / delta)));
    this.table = Array.from({ length: this.depth }, () => new Uint32Array(this.width));
    this.totalCount = 0;
    this.seenItems = new Set();
  }

  _hash(item, row) {
    const str = String(item);
    let h = 2166136261 ^ (row * 16777619);
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) % this.width;
  }

  increment(item, count = 1) {
    const c = Math.max(0, Math.floor(count));
    if (c === 0) return this;
    const key = String(item);
    this.seenItems.add(key);
    this.totalCount += c;
    for (let r = 0; r < this.depth; r++) {
      const col = this._hash(key, r);
      this.table[r][col] += c;
    }
    return this;
  }

  estimate(item) {
    const key = String(item);
    let minVal = Infinity;
    for (let r = 0; r < this.depth; r++) {
      const col = this._hash(key, r);
      if (this.table[r][col] < minVal) {
        minVal = this.table[r][col];
      }
    }
    return minVal === Infinity ? 0 : minVal;
  }

  merge(otherSketch) {
    if (
      !otherSketch ||
      otherSketch.width !== this.width ||
      otherSketch.depth !== this.depth
    ) {
      throw new Error('Cannot merge sketches with different dimensions');
    }
    for (let r = 0; r < this.depth; r++) {
      for (let c = 0; c < this.width; c++) {
        this.table[r][c] += otherSketch.table[r][c];
      }
    }
    this.totalCount += otherSketch.totalCount;
    for (const item of otherSketch.seenItems) {
      this.seenItems.add(item);
    }
    return this;
  }

  getHeavyHitters(k = 5) {
    const ranked = [];
    for (const item of this.seenItems) {
      ranked.push({ item, estimate: this.estimate(item) });
    }
    ranked.sort((a, b) => b.estimate - a.estimate || a.item.localeCompare(b.item));
    return ranked.slice(0, Math.max(0, k));
  }
}

export default FintechVaultCountMinSketch;

if (typeof document !== 'undefined') {
  const sketch = new FintechVaultCountMinSketch({ width: 16, depth: 4 });
  const dimsEl = document.getElementById('cms-dims');
  const matrixEl = document.getElementById('cms-matrix');
  const heavyEl = document.getElementById('cms-heavy');
  const itemInput = document.getElementById('cms-item');
  const countInput = document.getElementById('cms-count');

  const render = () => {
    if (dimsEl) dimsEl.textContent = `${sketch.depth} x ${sketch.width}`;
    if (matrixEl) {
      matrixEl.innerHTML = sketch.table
        .map(
          (row) =>
            `<div class="matrix-row">${Array.from(row)
              .map((v) => `<div class="cell">${v}</div>`)
              .join('')}</div>`
        )
        .join('');
    }
    if (heavyEl) {
      heavyEl.innerHTML = sketch
        .getHeavyHitters(5)
        .map(
          (h) =>
            `<div class="heavy-card"><span>${h.item}</span><span>~${h.estimate}</span></div>`
        )
        .join('');
    }
  };

  document.getElementById('cms-add')?.addEventListener('click', () => {
    sketch.increment(itemInput?.value || 'TX', Number(countInput?.value || 1));
    render();
  });

  render();
}
