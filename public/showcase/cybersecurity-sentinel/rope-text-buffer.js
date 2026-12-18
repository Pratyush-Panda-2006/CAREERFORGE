class RopeNode {
  constructor(text = '', left = null, right = null) {
    this.text = text;
    this.left = left;
    this.right = right;
    this.weight = left ? RopeNode.totalLength(left) : text.length;
  }

  static totalLength(node) {
    if (!node) return 0;
    if (!node.left && !node.right) return node.text.length;
    return node.weight + RopeNode.totalLength(node.right);
  }
}

export class CybersecuritySentinelRopeBuffer {
  constructor(initial = '', chunkSize = 8) {
    this.chunkSize = chunkSize;
    this.root = this.#buildFromString(initial);
  }

  #buildFromString(str) {
    if (!str || str.length === 0) return new RopeNode('');
    if (str.length <= this.chunkSize) return new RopeNode(str);
    const mid = Math.floor(str.length / 2);
    return new RopeNode('', this.#buildFromString(str.slice(0, mid)), this.#buildFromString(str.slice(mid)));
  }

  #lengthOf(node) {
    return RopeNode.totalLength(node);
  }

  get length() {
    return this.#lengthOf(this.root);
  }

  charAt(i) {
    if (i < 0 || i >= this.length) return '';
    let node = this.root;
    let idx = i;
    while (node.left || node.right) {
      if (idx < node.weight) {
        node = node.left;
      } else {
        idx -= node.weight;
        node = node.right;
      }
    }
    return node.text[idx] ?? '';
  }

  #splitNode(node, index) {
    if (!node) return [null, null];
    if (!node.left && !node.right) {
      const leftPart = index > 0 ? new RopeNode(node.text.slice(0, index)) : null;
      const rightPart = index < node.text.length ? new RopeNode(node.text.slice(index)) : null;
      return [leftPart, rightPart];
    }
    if (index < node.weight) {
      const [ll, lr] = this.#splitNode(node.left, index);
      return [ll, this.#concatNodes(lr, node.right)];
    }
    const [rl, rr] = this.#splitNode(node.right, index - node.weight);
    return [this.#concatNodes(node.left, rl), rr];
  }

  #concatNodes(left, right) {
    if (!left) return right;
    if (!right) return left;
    return new RopeNode('', left, right);
  }

  insert(index, text) {
    const clamped = Math.max(0, Math.min(index, this.length));
    const [left, right] = this.#splitNode(this.root, clamped);
    const middle = this.#buildFromString(text);
    this.root = this.#concatNodes(this.#concatNodes(left, middle), right) || new RopeNode('');
  }

  delete(start, end) {
    const s = Math.max(0, Math.min(start, this.length));
    const e = Math.max(s, Math.min(end, this.length));
    const [left, rest] = this.#splitNode(this.root, s);
    const [, right] = this.#splitNode(rest, e - s);
    this.root = this.#concatNodes(left, right) || new RopeNode('');
  }

  slice(start = 0, end = this.length) {
    const s = Math.max(0, Math.min(start, this.length));
    const e = Math.max(s, Math.min(end, this.length));
    const [, rest] = this.#splitNode(this.root, s);
    const [mid] = this.#splitNode(rest, e - s);
    return this.#collect(mid);
  }

  #collect(node) {
    if (!node) return '';
    if (!node.left && !node.right) return node.text;
    return this.#collect(node.left) + this.#collect(node.right);
  }

  toString() {
    return this.#collect(this.root);
  }

  getNodeSummary() {
    const nodes = [];
    const walk = (n, depth) => {
      if (!n) return;
      const isLeaf = !n.left && !n.right;
      nodes.push({ depth, weight: n.weight, text: isLeaf ? n.text : null });
      walk(n.left, depth + 1);
      walk(n.right, depth + 1);
    };
    walk(this.root, 0);
    return nodes;
  }
}

if (typeof document !== 'undefined') {
  const rope = new CybersecuritySentinelRopeBuffer('CareerForge Distributed Rope Buffer');
  const outEl = document.getElementById('rope-output');
  const treeEl = document.getElementById('rope-tree');

  const render = () => {
    outEl.textContent = rope.toString();
    treeEl.innerHTML = rope.getNodeSummary().map((n) => (
      `<div class="cell-box"><div>d=${n.depth} · w=${n.weight}</div><div style="font-size:0.75rem;color:var(--accent)">${n.text !== null ? JSON.stringify(n.text) : 'INTERNAL'}</div></div>`
    )).join('');
  };

  document.getElementById('ins-btn').addEventListener('click', () => {
    const idx = Number(document.getElementById('ins-idx').value);
    const txt = document.getElementById('ins-text').value;
    rope.insert(idx, txt);
    render();
  });

  document.getElementById('del-btn').addEventListener('click', () => {
    const s = Number(document.getElementById('del-start').value);
    const e = Number(document.getElementById('del-end').value);
    rope.delete(s, e);
    render();
  });

  render();
}
