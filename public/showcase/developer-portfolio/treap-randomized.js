class TreapNode {
  constructor(key, priority) {
    this.key = key;
    this.priority = priority;
    this.left = null;
    this.right = null;
    this.size = 1;
  }
}

export class DeveloperPortfolioTreap {
  constructor() {
    this.root = null;
  }
  _size(node) {
    return node ? node.size : 0;
  }
  _update(node) {
    if (node) node.size = 1 + this._size(node.left) + this._size(node.right);
    return node;
  }
  split(key, node = this.root) {
    if (!node) return [null, null];
    if (node.key <= key) {
      const [l, r] = this.split(key, node.right);
      node.right = l;
      this._update(node);
      return [node, r];
    } else {
      const [l, r] = this.split(key, node.left);
      node.left = r;
      this._update(node);
      return [l, node];
    }
  }
  merge(left, right) {
    if (!left) return right;
    if (!right) return left;
    if (left.priority >= right.priority) {
      left.right = this.merge(left.right, right);
      return this._update(left);
    } else {
      right.left = this.merge(left, right.left);
      return this._update(right);
    }
  }
  insert(key, priority = Math.floor(Math.random() * 1e6)) {
    const newNode = new TreapNode(key, priority);
    const [left, right] = this.split(key, this.root);
    this.root = this.merge(this.merge(left, newNode), right);
    return newNode;
  }
  erase(key) {
    const [l1, r1] = this.split(key - 1, this.root);
    const [, r2] = this.split(key, r1);
    this.root = this.merge(l1, r2);
    return this.root;
  }
  kthElement(k, node = this.root) {
    if (!node || k < 0 || k >= this._size(node)) return null;
    const leftSize = this._size(node.left);
    if (k < leftSize) return this.kthElement(k, node.left);
    if (k === leftSize) return node.key;
    return this.kthElement(k - leftSize - 1, node.right);
  }
  toSortedArray(node = this.root, out = []) {
    if (!node) return out;
    this.toSortedArray(node.left, out);
    out.push({ key: node.key, priority: node.priority, size: node.size });
    this.toSortedArray(node.right, out);
    return out;
  }
}

if (typeof document !== 'undefined') {
  const treap = new DeveloperPortfolioTreap();
  [10, 25, 35, 50, 65].forEach((k, i) => treap.insert(k, (i * 37 + 19) % 100));
  const statusEl = document.getElementById('tr-status');
  const gridEl = document.getElementById('tr-tree');
  const render = (splitThreshold = null) => {
    const nodes = treap.toSortedArray();
    gridEl.replaceChildren(...nodes.map((n) => {
      const card = document.createElement('div');
      card.className = splitThreshold !== null && n.key <= splitThreshold ? 'node-card split-left' : 'node-card';
      const k = document.createElement('strong');
      k.textContent = `key:${n.key}`;
      const p = document.createElement('span');
      p.className = 'pill';
      p.textContent = `p:${n.priority}`;
      const s = document.createElement('span');
      s.className = 'pill';
      s.textContent = `sz:${n.size}`;
      card.append(k, p, s);
      return card;
    }));
  };
  document.getElementById('tr-insert').addEventListener('click', () => {
    const key = Number(document.getElementById('tr-key').value);
    const prRaw = document.getElementById('tr-prio').value;
    const node = treap.insert(key, prRaw === '' ? undefined : Number(prRaw));
    statusEl.textContent = `Inserted key ${node.key} (priority ${node.priority}).`;
    render();
  });
  document.getElementById('tr-erase').addEventListener('click', () => {
    const key = Number(document.getElementById('tr-key').value);
    treap.erase(key);
    statusEl.textContent = `Erased key ${key}.`;
    render();
  });
  document.getElementById('tr-kth').addEventListener('click', () => {
    const k = Number(document.getElementById('tr-k').value);
    const val = treap.kthElement(k);
    statusEl.textContent = val === null ? `Index ${k} out of bounds.` : `k-th element (${k}) = ${val}.`;
  });
  document.getElementById('tr-split').addEventListener('click', () => {
    const thr = Number(document.getElementById('tr-split-key').value);
    render(thr);
    statusEl.textContent = `Highlighted keys <= ${thr} (left partition).`;
  });
  render();
}
