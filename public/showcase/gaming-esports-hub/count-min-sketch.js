export class GamingEsportsHubCountMinSketch {
  /**
   * @param {object} [options]
   * @param {number} [options.epsilon=0.05] Error tolerance
   * @param {number} [options.delta=0.01] Error probability
   * @param {number} [options.width] Explicit table width w
   * @param {number} [options.depth] Explicit table depth d
   * @param {boolean} [options.conservative=true] Enable conservative update
   */
  constructor(options = {}) {
    const epsilon = options.epsilon ?? 0.05;
    const delta = options.delta ?? 0.01;
    this.width = options.width ?? Math.max(8, Math.ceil(Math.E / epsilon));
    this.depth = options.depth ?? Math.max(2, Math.ceil(Math.log(1 / delta)));
    this.conservative = options.conservative ?? true;

    this.table = Array.from({ length: this.depth }, () => new Uint32Array(this.width));
    this.seeds = Array.from({ length: this.depth }, (_, i) => ({
      a: (i * 2654435761 + 1013904223) >>> 0,
      b: (i * 2246822519 + 3266489917) >>> 0,
    }));
    this.exactCounts = new Map();
    this.totalCount = 0;
  }

  _hash(item, row) {
    const str = String(item);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    const { a, b } = this.seeds[row];
    const mixed = (Math.imul(h, a | 1) + b) >>> 0;
    return mixed % this.width;
  }

  increment(item, count = 1) {
    if (!Number.isFinite(count) || count < 0) {
      throw new RangeError('Count must be a non-negative finite number');
    }
    const key = String(item);
    const inc = Math.floor(count);
    if (inc === 0) return;

    this.totalCount += inc;
    this.exactCounts.set(key, (this.exactCounts.get(key) ?? 0) + inc);

    if (this.conservative) {
      let minVal = Infinity;
      const indices = new Array(this.depth);
      for (let r = 0; r < this.depth; r++) {
        const c = this._hash(key, r);
        indices[r] = c;
        if (this.table[r][c] < minVal) minVal = this.table[r][c];
      }
      const target = minVal + inc;
      for (let r = 0; r < this.depth; r++) {
        if (this.table[r][indices[r]] < target) {
          this.table[r][indices[r]] = target;
        }
      }
    } else {
      for (let r = 0; r < this.depth; r++) {
        const c = this._hash(key, r);
        this.table[r][c] += inc;
      }
    }
  }

  estimate(item) {
    const key = String(item);
    let minVal = Infinity;
    for (let r = 0; r < this.depth; r++) {
      const c = this._hash(key, r);
      if (this.table[r][c] < minVal) minVal = this.table[r][c];
    }
    return minVal === Infinity ? 0 : minVal;
  }

  merge(otherSketch) {
    if (!(otherSketch instanceof GamingEsportsHubCountMinSketch)) {
      throw new TypeError('otherSketch must be a GamingEsportsHubCountMinSketch instance');
    }
    if (otherSketch.width !== this.width || otherSketch.depth !== this.depth) {
      throw new Error('Cannot merge sketches with different dimensions');
    }
    for (let r = 0; r < this.depth; r++) {
      for (let c = 0; c < this.width; c++) {
        this.table[r][c] += otherSketch.table[r][c];
      }
    }
    for (const [k, v] of otherSketch.exactCounts.entries()) {
      this.exactCounts.set(k, (this.exactCounts.get(k) ?? 0) + v);
    }
    this.totalCount += otherSketch.totalCount;
    return this;
  }

  getHeavyHitters(k = 5) {
    const items = [];
    for (const key of this.exactCounts.keys()) {
      items.push({
        item: key,
        estimate: this.estimate(key),
        exact: this.exactCounts.get(key) ?? 0,
      });
    }
    items.sort((a, b) => b.estimate - a.estimate);
    return items.slice(0, Math.max(0, k));
  }
}

if (typeof document !== 'undefined') {
  const sketch = new GamingEsportsHubCountMinSketch({ width: 16, depth: 4 });
  const itemInput = document.getElementById('itemInput');
  const countInput = document.getElementById('countInput');
  const matrixContainer = document.getElementById('matrixContainer');
  const heavyHittersContainer = document.getElementById('heavyHittersContainer');
  const freqTableBody = document.getElementById('freqTableBody');
  const dimsLabel = document.getElementById('dimsLabel');

  const render = () => {
    dimsLabel.textContent = `${sketch.depth} × ${sketch.width}`;
    matrixContainer.innerHTML = sketch.table
      .map(
        (row) =>
          `<div class="matrix-row">${Array.from(row)
            .map((v) => `<div class="matrix-cell">${v}</div>`)
            .join('')}</div>`
      )
      .join('');

    const hitters = sketch.getHeavyHitters(5);
    heavyHittersContainer.innerHTML = hitters
      .map(
        (h, idx) =>
          `<div class="hh-card"><span>#${idx + 1} ${h.item}</span><strong>${h.estimate}</strong></div>`
      )
      .join('');

    freqTableBody.innerHTML = hitters
      .map((h) => {
        const delta = h.estimate - h.exact;
        return `<tr><td>${h.item}</td><td>${h.exact}</td><td>${h.estimate}</td><td><span class="delta-badge">+${delta}</span></td></tr>`;
      })
      .join('');
  };

  document.getElementById('injectBtn')?.addEventListener('click', () => {
    const key = itemInput.value.trim();
    const cnt = Number(countInput.value) || 1;
    if (key) {
      sketch.increment(key, cnt);
      render();
    }
  });

  document.getElementById('burstBtn')?.addEventListener('click', () => {
    const sample = ['kill_streak', 'spo2_drop', 'step_burst', 'sleep_rem', 'ecg_anomaly'];
    for (let i = 0; i < 25; i++) {
      sketch.increment(sample[i % sample.length], (i % 3) + 1);
    }
    render();
  });

  document.getElementById('resetBtn')?.addEventListener('click', () => {
    sketch.table.forEach((r) => r.fill(0));
    sketch.exactCounts.clear();
    sketch.totalCount = 0;
    render();
  });

  render();
}
