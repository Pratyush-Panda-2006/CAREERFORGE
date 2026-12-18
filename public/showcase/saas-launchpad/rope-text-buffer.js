class RopeNode {
  constructor(text = '', left = null, right = null) { this.text = text; this.left = left; this.right = right; this.weight = left ? RopeNode.totalLength(left) : text.length; }
  static totalLength(n) { return !n ? 0 : (!n.left && !n.right ? n.text.length : n.weight + RopeNode.totalLength(n.right)); }
}
export class SaasLaunchpadRopeBuffer {
  constructor(initial = '', chunkSize = 8) { this.chunkSize = chunkSize; this.root = this.#build(initial); }
  #build(str) {
    if (!str) return new RopeNode('');
    if (str.length <= this.chunkSize) return new RopeNode(str);
    const m = Math.floor(str.length / 2);
    return new RopeNode('', this.#build(str.slice(0, m)), this.#build(str.slice(m)));
  }
  get length() { return RopeNode.totalLength(this.root); }
  charAt(i) {
    if (i < 0 || i >= this.length) return '';
    let n = this.root; let idx = i;
    while (n.left || n.right) { if (idx < n.weight) n = n.left; else { idx -= n.weight; n = n.right; } }
    return n.text[idx] ?? '';
  }
  #concat(l, r) { return !l ? r : (!r ? l : new RopeNode('', l, r)); }
  #split(n, idx) {
    if (!n) return [null, null];
    if (!n.left && !n.right) return [idx > 0 ? new RopeNode(n.text.slice(0, idx)) : null, idx < n.text.length ? new RopeNode(n.text.slice(idx)) : null];
    if (idx < n.weight) { const [ll, lr] = this.#split(n.left, idx); return [ll, this.#concat(lr, n.right)]; }
    const [rl, rr] = this.#split(n.right, idx - n.weight); return [this.#concat(n.left, rl), rr];
  }
  insert(index, text) { const [l, r] = this.#split(this.root, Math.max(0, Math.min(index, this.length))); this.root = this.#concat(this.#concat(l, this.#build(text)), r) || new RopeNode(''); }
  delete(start, end) { const s = Math.max(0, Math.min(start, this.length)); const e = Math.max(s, Math.min(end, this.length)); const [l, rest] = this.#split(this.root, s); const [, r] = this.#split(rest, e - s); this.root = this.#concat(l, r) || new RopeNode(''); }
  slice(start = 0, end = this.length) { const s = Math.max(0, Math.min(start, this.length)); const e = Math.max(s, Math.min(end, this.length)); const [, rest] = this.#split(this.root, s); const [mid] = this.#split(rest, e - s); return this.#collect(mid); }
  #collect(n) { return !n ? '' : (!n.left && !n.right ? n.text : this.#collect(n.left) + this.#collect(n.right)); }
  toString() { return this.#collect(this.root); }
}
if (typeof document !== 'undefined') {
  const rope = new SaasLaunchpadRopeBuffer('CareerForge Rope'); const out = document.getElementById('rope-output');
  const render = () => { out.textContent = rope.toString(); };
  document.getElementById('ins-btn').addEventListener('click', () => { rope.insert(Number(document.getElementById('ins-idx').value), document.getElementById('ins-text').value); render(); });
  render();
}