const DEFAULT_LEAF_MAX = 16;

class RopeNode {
  constructor(text = '', left = null, right = null) {
    this.left = left;
    this.right = right;
    if (left === null && right === null) {
      this.text = text;
      this.weight = text.length;
    } else {
      this.text = null;
      this.weight = left ? left.totalLength() : 0;
    }
  }

  isLeaf() {
    return this.left === null && this.right === null;
  }

  totalLength() {
    if (this.isLeaf()) return this.text.length;
    return this.weight + (this.right ? this.right.totalLength() : 0);
  }
}

export class GamingEsportsHubRopeBuffer {
  constructor(initialText = '', maxLeafSize = DEFAULT_LEAF_MAX) {
    this.maxLeafSize = Math.max(2, maxLeafSize);
    this.root = this._buildFromText(String(initialText));
  }

  get length() {
    return this.root ? this.root.totalLength() : 0;
  }

  _buildFromText(text) {
    if (text.length === 0) return new RopeNode('');
    if (text.length <= this.maxLeafSize) return new RopeNode(text);
    const mid = Math.floor(text.length / 2);
    return new RopeNode(
      '',
      this._buildFromText(text.slice(0, mid)),
      this._buildFromText(text.slice(mid))
    );
  }

  _concat(left, right) {
    if (!left || left.totalLength() === 0) return right || new RopeNode('');
    if (!right || right.totalLength() === 0) return left;
    if (
      left.isLeaf() &&
      right.isLeaf() &&
      left.text.length + right.text.length <= this.maxLeafSize
    ) {
      return new RopeNode(left.text + right.text);
    }
    return new RopeNode('', left, right);
  }

  _split(node, index) {
    if (!node) return [new RopeNode(''), new RopeNode('')];
    if (index <= 0) return [new RopeNode(''), node];
    const total = node.totalLength();
    if (index >= total) return [node, new RopeNode('')];

    if (node.isLeaf()) {
      return [
        new RopeNode(node.text.slice(0, index)),
        new RopeNode(node.text.slice(index)),
      ];
    }

    if (index < node.weight) {
      const [ll, lr] = this._split(node.left, index);
      return [ll, this._concat(lr, node.right)];
    }
    if (index > node.weight) {
      const [rl, rr] = this._split(node.right, index - node.weight);
      return [this._concat(node.left, rl), rr];
    }
    return [node.left, node.right];
  }

  charAt(i) {
    if (i < 0 || i >= this.length) return '';
    let node = this.root;
    let idx = i;
    while (node && !node.isLeaf()) {
      if (idx < node.weight) {
        node = node.left;
      } else {
        idx -= node.weight;
        node = node.right;
      }
    }
    return node ? node.text[idx] ?? '' : '';
  }

  insert(index, text) {
    const str = String(text);
    if (str.length === 0) return this;
    const clamped = Math.max(0, Math.min(index, this.length));
    const [left, right] = this._split(this.root, clamped);
    const mid = this._buildFromText(str);
    this.root = this._concat(this._concat(left, mid), right);
    return this;
  }

  delete(start, end) {
    const s = Math.max(0, Math.min(start, this.length));
    const e = Math.max(s, Math.min(end, this.length));
    if (s === e) return this;
    const [left] = this._split(this.root, s);
    const [, right] = this._split(this.root, e);
    this.root = this._concat(left, right);
    return this;
  }

  slice(start = 0, end = this.length) {
    const s = Math.max(0, Math.min(start, this.length));
    const e = Math.max(s, Math.min(end, this.length));
    if (s === e) return '';
    const [, rest] = this._split(this.root, s);
    const [mid] = this._split(rest, e - s);
    return this._collect(mid);
  }

  _collect(node, parts = []) {
    if (!node) return '';
    if (node.isLeaf()) {
      parts.push(node.text);
    } else {
      this._collect(node.left, parts);
      this._collect(node.right, parts);
    }
    return parts.join('');
  }

  toString() {
    return this._collect(this.root);
  }
}

export default GamingEsportsHubRopeBuffer;

if (typeof document !== 'undefined') {
  const rope = new GamingEsportsHubRopeBuffer('Esports Arena Ready');
  const docEl = document.getElementById('rope-doc');
  const lenEl = document.getElementById('rope-length');
  const treeEl = document.getElementById('rope-tree');
  const idxInput = document.getElementById('rope-index');
  const endInput = document.getElementById('rope-end');
  const textInput = document.getElementById('rope-text');

  const renderNode = (node, depth = 0) => {
    if (!node) return '';
    const indent = '&nbsp;'.repeat(depth * 4);
    if (node.isLeaf()) {
      return `<div>${indent}<span class="rope-node leaf">LEAF(w=${node.weight}): "${node.text}"</span></div>`;
    }
    return (
      `<div>${indent}<span class="rope-node">NODE(w=${node.weight})</span></div>` +
      renderNode(node.left, depth + 1) +
      renderNode(node.right, depth + 1)
    );
  };

  const render = () => {
    if (docEl) docEl.textContent = rope.toString();
    if (lenEl) lenEl.textContent = String(rope.length);
    if (treeEl) treeEl.innerHTML = renderNode(rope.root);
  };

  document.getElementById('btn-insert')?.addEventListener('click', () => {
    rope.insert(Number(idxInput?.value || 0), textInput?.value || '');
    render();
  });

  document.getElementById('btn-delete')?.addEventListener('click', () => {
    rope.delete(Number(idxInput?.value || 0), Number(endInput?.value || 0));
    render();
  });

  document.getElementById('btn-reset')?.addEventListener('click', () => {
    rope.root = rope._buildFromText('Esports Arena Ready');
    render();
  });

  render();
}
