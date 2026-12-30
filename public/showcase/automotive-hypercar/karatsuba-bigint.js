export class AutomotiveHypercarKaratsubaEngine {
  constructor() {
    this.calls = 0;
    this.maxDepth = 0;
  }
  _strip(s) {
    return s.replace(/^0+/, '') || '0';
  }
  addStrings(a, b) {
    let i = a.length - 1;
    let j = b.length - 1;
    let carry = 0;
    let out = '';
    while (i >= 0 || j >= 0 || carry) {
      const sum = (i >= 0 ? Number(a[i--]) : 0) + (j >= 0 ? Number(b[j--]) : 0) + carry;
      out = String(sum % 10) + out;
      carry = Math.floor(sum / 10);
    }
    return this._strip(out);
  }
  subStrings(a, b) {
    let i = a.length - 1;
    let j = b.length - 1;
    let borrow = 0;
    let out = '';
    while (i >= 0) {
      let diff = Number(a[i--]) - (j >= 0 ? Number(b[j--]) : 0) - borrow;
      if (diff < 0) { diff += 10; borrow = 1; } else { borrow = 0; }
      out = String(diff) + out;
    }
    return this._strip(out);
  }
  _mul(a, b, depth) {
    this.calls++;
    if (depth > this.maxDepth) this.maxDepth = depth;
    a = this._strip(a);
    b = this._strip(b);
    if (a === '0' || b === '0') return '0';
    if (a.length <= 2 || b.length <= 2) return String(Number(a) * Number(b));
    const n = Math.max(a.length, b.length);
    const half = Math.floor(n / 2);
    const splitAt = (s, k) => (s.length <= k ? ['0', s] : [s.slice(0, s.length - k), s.slice(s.length - k)]);
    const [aH, aL] = splitAt(a, half);
    const [bH, bL] = splitAt(b, half);
    const z0 = this._mul(aL, bL, depth + 1);
    const z2 = this._mul(aH, bH, depth + 1);
    const z1 = this.subStrings(this.subStrings(this._mul(this.addStrings(aL, aH), this.addStrings(bL, bH), depth + 1), z2), z0);
    const p2 = z2 === '0' ? '0' : z2 + '0'.repeat(half * 2);
    const p1 = z1 === '0' ? '0' : z1 + '0'.repeat(half);
    return this.addStrings(this.addStrings(p2, p1), z0);
  }
  multiplyKaratsuba(a, b) {
    this.calls = 0;
    this.maxDepth = 0;
    const negA = String(a).startsWith('-');
    const negB = String(b).startsWith('-');
    const absA = this._strip(String(a).replace(/^[+-]/, ''));
    const absB = this._strip(String(b).replace(/^[+-]/, ''));
    const prod = this._mul(absA, absB, 0);
    if (prod === '0') return '0';
    return negA !== negB ? '-' + prod : prod;
  }
  getMetrics() {
    return { calls: this.calls, maxDepth: this.maxDepth };
  }
}

if (typeof document !== 'undefined') {
  const engine = new AutomotiveHypercarKaratsubaEngine();
  const run = () => {
    const a = document.getElementById('kb-a').value.trim();
    const b = document.getElementById('kb-b').value.trim();
    const prod = engine.multiplyKaratsuba(a, b);
    const m = engine.getMetrics();
    document.getElementById('kb-out').textContent = prod;
    document.getElementById('kb-metrics').textContent = `Digits: ${prod.length} · Recursive calls: ${m.calls} · Max depth: ${m.maxDepth}`;
  };
  document.getElementById('kb-run').addEventListener('click', run);
  run();
}
