class RopeNode {
  constructor(text = '', left = null, right = null) {
    this.left = left;
    this.right = right;
    this.text = left || right ? '' : text;
    this.weight = left ? RopeNode.totalLength(left) : this.text.length;
  }

  static totalLength(node) {
    if (!node) return 0;
    if (!node.left && !node.right) return node.text.length;
    return node.weight + RopeNode.totalLength(node.right);
  }
}

export class HealthVitalityRopeBuffer {
  constructor(initialText = '', chunkSize = 16) {
    this.chunkSize = Math.max(4, chunkSize);
    this.root = this._build(String(initialText));
  }

  _build(str) {
    if (str.length <= this.chunkSize) {
      return new RopeNode(str);
    }
    const mid = Math.floor(str.length / 2);
    return new RopeNode('', this._build(str.slice(0, mid)), this._build(str.slice(mid)));
  }

  get length() {
    return RopeNode.totalLength(this.root);
  }

  _concat(left, right) {
    if (!left) return right;
    if (!right) return left;
    return new RopeNode('', left, right);
  }

  _split(node, index) {
    if (!node) return [null, null];
    if (!node.left && !node.right) {
      return [new RopeNode(node.text.slice(0, index)), new RopeNode(node.text.slice(index))];
    }
    if (index < node.weight) {
      const [ll, lr] = this._split(node.left, index);
      return [ll, this._concat(lr, node.right)];
    }
    const [rl, rr] = this._split(node.right, index - node.weight);
    return [this._concat(node.left, rl), rr];
  }

  charAt(i) {
    if (i < 0 || i >= this.length) return '';
    let node = this.root;
    let idx = i;
    while (node) {
      if (!node.left && !node.right) {
        return node.text.charAt(idx);
      }
      if (idx < node.weight) {
        node = node.left;
      } else {
        idx -= node.weight;
        node = node.right;
      }
    }
    return '';
  }

  insert(index, text) {
    const pos = Math.max(0, Math.min(index, this.length));
    const [left, right] = this._split(this.root, pos);
    const mid = this._build(String(text));
    this.root = this._concat(this._concat(left, mid), right);
  }

  delete(start, end) {
    const s = Math.max(0, Math.min(start, this.length));
    const e = Math.max(s, Math.min(end, this.length));
    const [left, rest] = this._split(this.root, s);
    const [, right] = this._split(rest, e - s);
    this.root = this._concat(left, right) ?? new RopeNode('');
  }

  slice(start = 0, end = this.length) {
    const s = Math.max(0, Math.min(start, this.length));
    const e = Math.max(s, Math.min(end, this.length));
    const [, rest] = this._split(this.root, s);
    const [mid] = this._split(rest, e - s);
    return this._collect(mid);
  }

  _collect(node) {
    if (!node) return '';
    if (!node.left && !node.right) return node.text;
    return this._collect(node.left) + this._collect(node.right);
  }

  toString() {
    return this._collect(this.root);
  }
}

if (typeof document !== 'undefined') {
  const rope = new HealthVitalityRopeBuffer('HR=72bpm; SpO2=98%; BP=120/80', 10);
  const outputPre = document.getElementById('outputPre');
  const treeContainer = document.getElementById('treeContainer');

  const collectLeaves = (node, out = []) => {
    if (!node) return out;
    if (!node.left && !node.right) {
      if (node.text.length > 0) out.push(node.text);
      return out;
    }
    collectLeaves(node.left, out);
    collectLeaves(node.right, out);
    return out;
  };

  const render = () => {
    outputPre.textContent = rope.toString();
    const leaves = collectLeaves(rope.root);
    treeContainer.innerHTML = leaves
      .map((l) => `<div class="rope-node leaf">w=${l.length} "${l}"</div>`)
      .join('');
  };

  document.getElementById('insertBtn')?.addEventListener('click', () => {
    const idx = Number(document.getElementById('idxInput').value) || 0;
    const txt = document.getElementById('textInput').value;
    rope.insert(idx, txt);
    render();
  });

  document.getElementById('deleteBtn')?.addEventListener('click', () => {
    const idx = Number(document.getElementById('idxInput').value) || 0;
    rope.delete(idx, idx + 4);
    render();
  });

  render();
}
