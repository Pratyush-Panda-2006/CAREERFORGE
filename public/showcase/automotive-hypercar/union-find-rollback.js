export class AutomotiveHypercarRollbackDsu {
  constructor(n = 6) {
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.size = new Array(n).fill(1);
    this.components = n;
    this.history = [];
  }
  find(x) {
    while (this.parent[x] !== x) x = this.parent[x];
    return x;
  }
  union(a, b) {
    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) return false;
    if (this.size[ra] < this.size[rb]) [ra, rb] = [rb, ra];
    this.history.push({ rb, prevParent: this.parent[rb], ra, prevSize: this.size[ra] });
    this.parent[rb] = ra;
    this.size[ra] += this.size[rb];
    this.components--;
    return true;
  }
  snapshot() {
    return this.history.length;
  }
  rollback(checkpoint = 0) {
    while (this.history.length > checkpoint) {
      const entry = this.history.pop();
      this.parent[entry.rb] = entry.prevParent;
      this.size[entry.ra] = entry.prevSize;
      this.components++;
    }
    return this.components;
  }
  getComponentCount() {
    return this.components;
  }
}

if (typeof document !== 'undefined') {
  const dsu = new AutomotiveHypercarRollbackDsu(6);
  const checkpoints = [];
  const render = (msg) => {
    document.getElementById('dsu-count').textContent = `${dsu.getComponentCount()} Components`;
    document.getElementById('dsu-nodes').replaceChildren(...dsu.parent.map((p, i) => {
      const card = document.createElement('div');
      card.className = p === i ? 'node-card root' : 'node-card';
      card.textContent = p === i ? `${i} (root, sz=${dsu.size[i]})` : `${i} → ${p}`;
      return card;
    }));
    if (msg) document.getElementById('dsu-status').textContent = msg;
  };
  document.getElementById('dsu-union').addEventListener('click', () => {
    const a = Number(document.getElementById('dsu-a').value);
    const b = Number(document.getElementById('dsu-b').value);
    const merged = dsu.union(a, b);
    render(merged ? `Merged ${a} and ${b}.` : `${a} and ${b} are already connected.`);
  });
  document.getElementById('dsu-snap').addEventListener('click', () => {
    const cp = dsu.snapshot();
    checkpoints.push(cp);
    render(`Saved snapshot #${checkpoints.length} (history=${cp}).`);
  });
  document.getElementById('dsu-rollback').addEventListener('click', () => {
    const cp = checkpoints.length ? checkpoints.pop() : 0;
    dsu.rollback(cp);
    render(`Rolled back to checkpoint ${cp}.`);
  });
  render('Ready.');
}
