export class CybersecuritySentinelCountMinSketch {
  constructor(epsilon = 0.05, delta = 0.01) {
    this.epsilon = epsilon;
    this.delta = delta;
    this.width = Math.max(8, Math.ceil(Math.E / epsilon));
    this.depth = Math.max(3, Math.ceil(Math.log(1 / delta)));
    this.table = Array.from({ length: this.depth }, () => new Array(this.width).fill(0));
    this.exact = new Map();
  }

  #hash(item, row) {
    const str = String(item);
    let h = (2166136261 ^ (row * 16777619)) >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return (h + row * 2654435761) % this.width;
  }

  increment(item, count = 1) {
    if (count < 0) throw new Error('Count-Min Sketch requires non-negative increments');
    for (let r = 0; r < this.depth; r++) {
      const c = this.#hash(item, r);
      this.table[r][c] += count;
    }
    this.exact.set(item, (this.exact.get(item) ?? 0) + count);
  }

  estimate(item) {
    let minVal = Infinity;
    for (let r = 0; r < this.depth; r++) {
      const c = this.#hash(item, r);
      if (this.table[r][c] < minVal) minVal = this.table[r][c];
    }
    return minVal;
  }

  merge(otherSketch) {
    if (otherSketch.width !== this.width || otherSketch.depth !== this.depth) {
      throw new Error('Cannot merge sketches with mismatched dimensions');
    }
    for (let r = 0; r < this.depth; r++) {
      for (let c = 0; c < this.width; c++) {
        this.table[r][c] += otherSketch.table[r][c];
      }
    }
    for (const [k, v] of otherSketch.exact.entries()) {
      this.exact.set(k, (this.exact.get(k) ?? 0) + v);
    }
  }

  getHeavyHitters(k = 5) {
    const items = Array.from(this.exact.keys()).map((key) => ({
      key,
      estimate: this.estimate(key),
      exact: this.exact.get(key)
    }));
    items.sort((a, b) => b.estimate - a.estimate || a.key.localeCompare(b.key));
    return items.slice(0, k);
  }
}

if (typeof document !== 'undefined') {
  const cms = new CybersecuritySentinelCountMinSketch(0.1, 0.05);
  cms.increment('stream:core', 18);
  cms.increment('stream:edge', 9);
  cms.increment('stream:cache', 4);

  const hhBody = document.getElementById('hh-body');
  const grid = document.getElementById('cms-grid');

  const render = () => {
    const top = cms.getHeavyHitters(6);
    hhBody.innerHTML = top.map((row, idx) => (
      `<tr><td>#${idx + 1}</td><td>${row.key}</td><td>${row.estimate}</td><td>${row.exact}</td></tr>`
    )).join('');
    grid.innerHTML = cms.table.slice(0, 3).map((row, r) => (
      `<div class="cell-box" style="width:100%;text-align:left"><strong>Row ${r}</strong>: [${row.slice(0, 12).join(', ')}]</div>`
    )).join('');
  };

  document.getElementById('inc-btn').addEventListener('click', () => {
    const key = document.getElementById('item-key').value.trim();
    const cnt = Number(document.getElementById('item-cnt').value) || 1;
    if (!key) return;
    cms.increment(key, cnt);
    render();
  });

  render();
}
