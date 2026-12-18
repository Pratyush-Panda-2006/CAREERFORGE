export class SaasLaunchpadCountMinSketch {
  constructor(epsilon = 0.05, delta = 0.01) {
    this.width = Math.max(8, Math.ceil(Math.E / epsilon));
    this.depth = Math.max(3, Math.ceil(Math.log(1 / delta)));
    this.table = Array.from({ length: this.depth }, () => new Array(this.width).fill(0));
    this.exact = new Map();
  }
  #hash(item, row) {
    const str = String(item); let h = (2166136261 ^ (row * 16777619)) >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return (h + row * 2654435761) % this.width;
  }
  increment(item, count = 1) { for (let r = 0; r < this.depth; r++) this.table[r][this.#hash(item, r)] += count; this.exact.set(item, (this.exact.get(item) ?? 0) + count); }
  estimate(item) { let m = Infinity; for (let r = 0; r < this.depth; r++) m = Math.min(m, this.table[r][this.#hash(item, r)]); return m; }
  merge(other) {
    if (other.width !== this.width || other.depth !== this.depth) throw new Error('Dimension mismatch');
    for (let r = 0; r < this.depth; r++) for (let c = 0; c < this.width; c++) this.table[r][c] += other.table[r][c];
    for (const [k, v] of other.exact.entries()) this.exact.set(k, (this.exact.get(k) ?? 0) + v);
  }
  getHeavyHitters(k = 5) { return Array.from(this.exact.keys()).map((key) => ({ key, estimate: this.estimate(key), exact: this.exact.get(key) })).sort((a, b) => b.estimate - a.estimate).slice(0, k); }
}
if (typeof document !== 'undefined') {
  const cms = new SaasLaunchpadCountMinSketch(0.1, 0.05); cms.increment('alpha', 12); cms.increment('beta', 5);
  document.getElementById('hh-body').innerHTML = cms.getHeavyHitters(5).map((r) => `<tr><td>${r.key}</td><td>${r.estimate}</td><td>${r.exact}</td></tr>`).join('');
}