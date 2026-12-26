export class EcommerceStoreSuffixIndex {
  constructor(text = '') {
    this.text = '';
    this.sa = [];
    this.lcp = [];
    if (text) this.buildSuffixArray(text);
  }

  buildSuffixArray(text) {
    this.text = String(text);
    const n = this.text.length;
    const indices = Array.from({ length: n }, (_, i) => i);
    indices.sort((a, b) => {
      const sa = this.text.slice(a);
      const sb = this.text.slice(b);
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    });
    this.sa = indices;
    this.buildLcpArray();
    return this.sa;
  }

  buildLcpArray() {
    const n = this.text.length;
    const rank = new Int32Array(n);
    for (let i = 0; i < n; i += 1) {
      rank[this.sa[i]] = i;
    }
    const lcp = new Array(n).fill(0);
    let k = 0;
    for (let i = 0; i < n; i += 1) {
      const r = rank[i];
      if (r === n - 1) {
        k = 0;
        continue;
      }
      const j = this.sa[r + 1];
      while (i + k < n && j + k < n && this.text[i + k] === this.text[j + k]) {
        k += 1;
      }
      lcp[r] = k;
      if (k > 0) k -= 1;
    }
    this.lcp = lcp;
    return this.lcp;
  }

  search(pattern) {
    const pat = String(pattern);
    if (!pat || this.sa.length === 0) return [];
    const n = this.text.length;
    const m = pat.length;

    const lowerBound = () => {
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const sub = this.text.slice(this.sa[mid], this.sa[mid] + m);
        if (sub < pat) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };

    const upperBound = () => {
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const sub = this.text.slice(this.sa[mid], this.sa[mid] + m);
        if (sub <= pat) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };

    const start = lowerBound();
    const end = upperBound();
    return this.sa.slice(start, end).sort((a, b) => a - b);
  }

  longestRepeatedSubstring() {
    let bestLen = 0;
    let bestPos = 0;
    for (let i = 0; i < this.lcp.length; i += 1) {
      if (this.lcp[i] > bestLen) {
        bestLen = this.lcp[i];
        bestPos = this.sa[i];
      }
    }
    return this.text.slice(bestPos, bestPos + bestLen);
  }

  countDistinctSubstrings() {
    const n = this.text.length;
    const total = (n * (n + 1)) / 2;
    const lcpSum = this.lcp.reduce((a, b) => a + b, 0);
    return total - lcpSum;
  }
}

if (typeof document !== 'undefined') {
  const idx = new EcommerceStoreSuffixIndex('banana$');
  const stage = document.getElementById('sa-stage');
  const render = () => {
    const text = document.getElementById('sa-text').value;
    const pat = document.getElementById('sa-pat').value;
    idx.buildSuffixArray(text);
    const hits = idx.search(pat);
    const div = document.createElement('div');
    div.textContent = `Matches for "${pat}": [${hits.join(', ')}] | LRS: "${idx.longestRepeatedSubstring()}" | Distinct: ${idx.countDistinctSubstrings()}`;
    stage.replaceChildren(div);
  };
  document.getElementById('sa-run')?.addEventListener('click', render);
  render();
}
