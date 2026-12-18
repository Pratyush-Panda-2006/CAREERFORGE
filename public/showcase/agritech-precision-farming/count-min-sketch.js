export class AgritechPrecisionFarmingCountMinSketch {
  constructor({ epsilon = 0.01, delta = 0.01 } = {}) {
    this.width = Math.max(8, Math.ceil(Math.E / epsilon));
    this.depth = Math.max(2, Math.ceil(Math.log(1 / delta)));
    this.table = Array.from({ length: this.depth }, () => new Uint32Array(this.width));
    this.tracked = new Map();
  }

  #hash(item, seed) {
    let h = (0x811c9dc5 ^ (seed * 0x9e3779b1)) >>> 0;
    const str = String(item);
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    return (h >>> 0) % this.width;
  }

  increment(item, count = 1) {
    const key = String(item);
    for (let r = 0; r < this.depth; r += 1) {
      const col = this.#hash(key, r + 1);
      this.table[r][col] += count;
    }
    this.tracked.set(key, (this.tracked.get(key) || 0) + count);
  }

  estimate(item) {
    const key = String(item);
    let minVal = Infinity;
    for (let r = 0; r < this.depth; r += 1) {
      const col = this.#hash(key, r + 1);
      if (this.table[r][col] < minVal) minVal = this.table[r][col];
    }
    return minVal;
  }

  merge(otherSketch) {
    if (otherSketch.depth !== this.depth || otherSketch.width !== this.width) {
      throw new Error('Cannot merge Count-Min sketches with mismatched dimensions');
    }
    for (let r = 0; r < this.depth; r += 1) {
      for (let c = 0; c < this.width; c += 1) {
        this.table[r][c] += otherSketch.table[r][c];
      }
    }
    for (const [k, cnt] of otherSketch.tracked.entries()) {
      this.tracked.set(k, (this.tracked.get(k) || 0) + cnt);
    }
  }

  getHeavyHitters(k = 5) {
    return [...this.tracked.keys()]
      .map((item) => ({ item, estimated: this.estimate(item) }))
      .sort((a, b) => b.estimated - a.estimated)
      .slice(0, k);
  }
}

if (typeof document !== 'undefined') {
  const cms = new AgritechPrecisionFarmingCountMinSketch();
  ['alpha', 'beta', 'alpha', 'gamma', 'alpha', 'beta'].forEach((x) => cms.increment(x, 1));
  document.getElementById('cms-stage').textContent = cms
    .getHeavyHitters(3)
    .map((h) => `${h.item}:${h.estimated}`)
    .join(' | ');
}
