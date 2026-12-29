class TreapNode {
  constructor(key, priority) {
    this.key = key;
    this.priority = priority;
    this.size = 1;
    this.left = null;
    this.right = null;
  }
}

export class CharityMicroloansTreap {
  constructor() {
    this.root = null;
  }

  _sz(node) {
    return node ? node.size : 0;
  }

  _pull(node) {
    if (node) {
      node.size = 1 + this._sz(node.left) + this._sz(node.right);
    }
  }

  split(key, node = this.root) {
    if (!node) return [null, null];
    if (node.key <= key) {
      const [rl, rr] = this.split(key, node.right);
      node.right = rl;
      this._pull(node);
      return [node, rr];
    }
    const [ll, lr] = this.split(key, node.left);
    node.left = lr;
    this._pull(node);
    return [ll, node];
  }

  merge(left, right) {
    if (!left || !right) return left || right;
    if (left.priority > right.priority) {
      left.right = this.merge(left.right, right);
      this._pull(left);
      return left;
    }
    right.left = this.merge(left, right.left);
    this._pull(right);
    return right;
  }

  insert(key, priority = Math.random()) {
    const [l, r] = this.split(key, this.root);
    const [lNoDup] = this.split(key - 1e-9, l);
    const node = new TreapNode(key, priority);
    this.root = this.merge(this.merge(lNoDup, node), r);
  }

  erase(key) {
    const [l, r] = this.split(key, this.root);
    const [ll] = this.split(key - 1e-9, l);
    this.root = this.merge(ll, r);
  }

  kthElement(k, node = this.root) {
    if (!node || k < 1 || k > this._sz(node)) return null;
    const leftSize = this._sz(node.left);
    if (k === leftSize + 1) return node.key;
    if (k <= leftSize) return this.kthElement(k, node.left);
    return this.kthElement(k - leftSize - 1, node.right);
  }

  inOrder(node = this.root, out = []) {
    if (!node) return out;
    this.inOrder(node.left, out);
    out.push({ key: node.key, priority: node.priority, size: node.size });
    this.inOrder(node.right, out);
    return out;
  }
}

if (typeof document !== 'undefined') {
  const treap = new CharityMicroloansTreap();
  for (const k of [10, 25, 42, 64]) treap.insert(k);
  const keyEl = document.getElementById('key-in');
  const kthEl = document.getElementById('kth-in');
  const kthOut = document.getElementById('kth-out');
  const viewEl = document.getElementById('treap-view');

  function render() {
    const nodes = treap.inOrder().map((n) => {
      const card = document.createElement('div');
      card.className = 'card treap-node';
      card.textContent = `key:${n.key} | prio:${n.priority.toFixed(3)} | sz:${n.size}`;
      return card;
    });
    viewEl.replaceChildren(...nodes);
  }

  document.getElementById('btn-ins')?.addEventListener('click', () => {
    treap.insert(Number(keyEl.value));
    render();
  });
  document.getElementById('btn-del')?.addEventListener('click', () => {
    treap.erase(Number(keyEl.value));
    render();
  });
  document.getElementById('btn-kth')?.addEventListener('click', () => {
    const val = treap.kthElement(Number(kthEl.value));
    kthOut.textContent = `k-th: ${val ?? '-'}`;
  });
  render();
}
