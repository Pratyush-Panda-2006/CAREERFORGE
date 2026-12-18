export class TravelOdysseyCountMinSketch {
  constructor({ epsilon = 0.01, delta = 0.01, width = null, depth = null, conservative = false } = {}) {
    this.epsilon = epsilon;
    this.delta = delta;
    this.conservative = conservative;
    this.width = width ?? Math.ceil(Math.E / epsilon);
    this.depth = depth ?? Math.ceil(Math.log(1 / delta));
    this.totalCount = 0;

    // Pairwise-independent hash seeds (a_i * h(x) + b_i) mod p mod width
    this.prime = 2147483647;
    this.seeds = Array.from({ length: this.depth }, (_, i) => ({
      a: ((i + 1) * 2654435761) % (this.prime - 1) + 1,
      b: ((i + 1) * 1597334677) % this.prime,
    }));

    this.matrix = Array.from({ length: this.depth }, () => new Array(this.width).fill(0));
    this.exactCounts = new Map();
  }

  _hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  _colIndex(row, item) {
    const base = this._hashString(String(item));
    const { a, b } = this.seeds[row];
    const mixed = (a * base + b) % this.prime;
    return Math.abs(mixed) % this.width;
  }

  increment(item, count = 1) {
    const key = String(item);
    const c = Number(count);
    if (!Number.isFinite(c) || c < 0) {
      throw new Error('Increment count must be a non-negative finite number.');
    }
    this.totalCount += c;
    this.exactCounts.set(key, (this.exactCounts.get(key) || 0) + c);

    if (this.conservative) {
      const currentMin = this.estimate(key);
      const target = currentMin + c;
      for (let r = 0; r < this.depth; r++) {
        const col = this._colIndex(r, key);
        if (this.matrix[r][col] < target) {
          this.matrix[r][col] = target;
        }
      }
    } else {
      for (let r = 0; r < this.depth; r++) {
        const col = this._colIndex(r, key);
        this.matrix[r][col] += c;
      }
    }
  }

  estimate(item) {
    const key = String(item);
    let minVal = Infinity;
    for (let r = 0; r < this.depth; r++) {
      const col = this._colIndex(r, key);
      if (this.matrix[r][col] < minVal) {
        minVal = this.matrix[r][col];
      }
    }
    return minVal;
  }

  merge(otherSketch) {
    if (
      !otherSketch ||
      otherSketch.width !== this.width ||
      otherSketch.depth !== this.depth
    ) {
      throw new Error('Cannot merge sketches with different dimensions.');
    }
    for (let r = 0; r < this.depth; r++) {
      for (let c = 0; c < this.width; c++) {
        this.matrix[r][c] += otherSketch.matrix[r][c];
      }
    }
    this.totalCount += otherSketch.totalCount;
    for (const [key, val] of otherSketch.exactCounts.entries()) {
      this.exactCounts.set(key, (this.exactCounts.get(key) || 0) + val);
    }
    return this;
  }

  getHeavyHitters(k = 5) {
    const candidates = Array.from(this.exactCounts.keys()).map((item) => ({
      item,
      estimated: this.estimate(item),
      exact: this.exactCounts.get(item) || 0,
    }));
    candidates.sort((a, b) => b.estimated - a.estimated || b.exact - a.exact);
    return candidates.slice(0, k);
  }
}

if (typeof document !== 'undefined') {
  let cms = new TravelOdysseyCountMinSketch({ width: 16, depth: 4, conservative: true });
  ['TYO-Flight', 'CDG-Hotel', 'JFK-Lounge', 'TYO-Flight', 'SIN-Rail', 'TYO-Flight', 'CDG-Hotel'].forEach((item) =>
    cms.increment(item, 1)
  );

  const itemInput = document.getElementById('itemInput');
  const countInput = document.getElementById('countInput');
  const conservativeCheck = document.getElementById('conservativeCheck');
  const injectBtn = document.getElementById('injectBtn');
  const resetBtn = document.getElementById('resetBtn');
  const matrixGrid = document.getElementById('matrixGrid');
  const heavyList = document.getElementById('heavyList');
  const freqBody = document.getElementById('freqBody');

  const render = () => {
    let maxCell = 1;
    cms.matrix.forEach((row) => row.forEach((v) => { if (v > maxCell) maxCell = v; }));

    matrixGrid.innerHTML = '';
    matrixGrid.style.gridTemplateColumns = `repeat(${cms.width}, minmax(26px, 1fr))`;
    cms.matrix.forEach((row) => {
      row.forEach((val) => {
        const cell = document.createElement('div');
        cell.className = 'matrix-cell';
        const alpha = Math.min(0.88, 0.1 + (val / maxCell) * 0.78);
        cell.style.background = `rgba(56, 189, 248, ${val === 0 ? 0.06 : alpha})`;
        cell.textContent = String(val);
        matrixGrid.appendChild(cell);
      });
    });

    const hitters = cms.getHeavyHitters(5);
    heavyList.innerHTML = hitters
      .map(
        (h, i) => `
      <div class="hitter-card">
        <span class="rank">#${i + 1}</span>
        <strong>${h.item}</strong>
        <span>Est: ${h.estimated} (Exact: ${h.exact})</span>
      </div>`
      )
      .join('');

    freqBody.innerHTML = '';
    for (const [item, exact] of cms.exactCounts.entries()) {
      const est = cms.estimate(item);
      const delta = est - exact;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${item}</td>
        <td>${exact}</td>
        <td>${est}</td>
        <td><span class="delta-badge">+${delta}</span></td>
      `;
      freqBody.appendChild(tr);
    }
  };

  injectBtn.addEventListener('click', () => {
    const val = itemInput.value.trim();
    const cnt = Math.max(1, Number(countInput.value) || 1);
    if (!val) return;
    cms.conservative = conservativeCheck.checked;
    cms.increment(val, cnt);
    render();
  });

  resetBtn.addEventListener('click', () => {
    cms = new TravelOdysseyCountMinSketch({ width: 16, depth: 4, conservative: conservativeCheck.checked });
    render();
  });

  render();
}
