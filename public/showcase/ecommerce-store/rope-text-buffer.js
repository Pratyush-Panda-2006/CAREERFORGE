class RopeNode {
  constructor(str = '', left = null, right = null) {
    this.left = left;
    this.right = right;
    if (left || right) {
      this.str = null;
      this.weight = RopeNode.totalLength(left);
    } else {
      this.str = str;
      this.weight = str.length;
    }
  }

  static totalLength(node) {
    if (!node) return 0;
    if (node.str !== null) return node.str.length;
    return node.weight + RopeNode.totalLength(node.right);
  }
}

export class EcommerceStoreRopeBuffer {
  constructor(initialText = '', chunkSize = 8) {
    this.chunkSize = Math.max(2, chunkSize);
    this.root = this.#build(String(initialText));
  }

  get length() {
    return RopeNode.totalLength(this.root);
  }

  #build(str) {
    if (str.length <= this.chunkSize) return new RopeNode(str);
    const mid = Math.floor(str.length / 2);
    return new RopeNode(null, this.#build(str.slice(0, mid)), this.#build(str.slice(mid)));
  }

  charAt(i) {
    if (i < 0 || i >= this.length) return '';
    let node = this.root;
    let idx = i;
    while (node) {
      if (node.str !== null) return node.str[idx] || '';
      if (idx < node.weight) {
        node = node.left;
      } else {
        idx -= node.weight;
        node = node.right;
      }
    }
    return '';
  }

  #split(node, index) {
    if (!node) return [null, null];
    if (node.str !== null) {
      const leftPart = node.str.slice(0, index);
      const rightPart = node.str.slice(index);
      return [leftPart ? new RopeNode(leftPart) : null, rightPart ? new RopeNode(rightPart) : null];
    }
    if (index < node.weight) {
      const [ll, lr] = this.#split(node.left, index);
      return [ll, this.#concat(lr, node.right)];
    }
    if (index > node.weight) {
      const [rl, rr] = this.#split(node.right, index - node.weight);
      return [this.#concat(node.left, rl), rr];
    }
    return [node.left, node.right];
  }

  #concat(left, right) {
    if (!left) return right;
    if (!right) return left;
    return new RopeNode(null, left, right);
  }

  insert(index, text) {
    const clamped = Math.max(0, Math.min(index, this.length));
    const inserted = this.#build(String(text));
    const [left, right] = this.#split(this.root, clamped);
    this.root = this.#concat(this.#concat(left, inserted), right) || new RopeNode('');
    return this.length;
  }

  delete(start, end) {
    const s = Math.max(0, Math.min(start, this.length));
    const e = Math.max(s, Math.min(end, this.length));
    const [left] = this.#split(this.root, s);
    const [, right] = this.#split(this.root, e);
    this.root = this.#concat(left, right) || new RopeNode('');
    return this.length;
  }

  slice(start = 0, end = this.length) {
    const s = Math.max(0, Math.min(start, this.length));
    const e = Math.max(s, Math.min(end, this.length));
    const [, rest] = this.#split(this.root, s);
    const [mid] = this.#split(rest, e - s);
    return this.#collect(mid);
  }

  #collect(node, acc = []) {
    if (!node) return acc.join('');
    if (node.str !== null) {
      acc.push(node.str);
      return acc.join('');
    }
    this.#collect(node.left, acc);
    this.#collect(node.right, acc);
    return acc.join('');
  }

  toString() {
    return this.#collect(this.root);
  }
}

if (typeof document !== 'undefined') {
  const rope = new EcommerceStoreRopeBuffer('Hello Rope Buffer World', 6);
  const stage = document.getElementById('rp-stage');
  const render = () => {
    stage.textContent = `Length=${rope.length} | Text: "${rope.toString()}"`;
  };
  document.getElementById('rp-ins')?.addEventListener('click', () => {
    const idx = Number(document.getElementById('rp-idx').value);
    const txt = document.getElementById('rp-txt').value;
    rope.insert(idx, txt);
    render();
  });
  document.getElementById('rp-del')?.addEventListener('click', () => {
    const s = Number(document.getElementById('rp-idx').value);
    const e = Number(document.getElementById('rp-end').value);
    rope.delete(s, e);
    render();
  });
  render();
}
