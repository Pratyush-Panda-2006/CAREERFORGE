export class FitnessCrossfitProRollbackDsu {
  constructor(n = 12) {
    this.n = n;
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.size = new Array(n).fill(1);
    this.components = n;
    this.history = [];
    this.checkpoints = [];
  }

  find(x) {
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
    }
    return cur;
  }

  union(a, b) {
    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) return false;
    if (this.size[ra] < this.size[rb]) {
      [ra, rb] = [rb, ra];
    }
    this.history.push({ child: rb, parent: ra, prevSize: this.size[ra] });
    this.parent[rb] = ra;
    this.size[ra] += this.size[rb];
    this.components -= 1;
    return true;
  }

  snapshot() {
    const cp = this.history.length;
    this.checkpoints.push(cp);
    return cp;
  }

  rollback(checkpoint) {
    const target = checkpoint !== undefined ? checkpoint : (this.checkpoints.pop() ?? 0);
    while (this.history.length > target) {
      const op = this.history.pop();
      this.parent[op.child] = op.child;
      this.size[op.parent] = op.prevSize;
      this.components += 1;
    }
    return this.components;
  }

  getComponentCount() {
    return this.components;
  }
}

if (typeof document !== 'undefined') {
  const dsu = new FitnessCrossfitProRollbackDsu(12);
  const uEl = document.getElementById('node-u');
  const vEl = document.getElementById('node-v');
  const compEl = document.getElementById('comp-count');
  const forestEl = document.getElementById('forest-view');

  function render() {
    compEl.textContent = String(dsu.getComponentCount());
    const nodes = Array.from({ length: dsu.n }, (_, i) => {
      const root = dsu.find(i);
      const card = document.createElement('div');
      card.className = root === i ? 'card leader' : 'card';
      card.textContent = `Node ${i} → parent:${dsu.parent[i]} (root:${root})`;
      return card;
    });
    forestEl.replaceChildren(...nodes);
  }

  document.getElementById('btn-union')?.addEventListener('click', () => {
    dsu.union(Number(uEl.value), Number(vEl.value));
    render();
  });
  document.getElementById('btn-snap')?.addEventListener('click', () => {
    dsu.snapshot();
    render();
  });
  document.getElementById('btn-rollback')?.addEventListener('click', () => {
    dsu.rollback();
    render();
  });
  render();
}
