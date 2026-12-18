export class GamingEsportsHubSuffixIndex {
  constructor(text = '') {
    this.text = '';
    this.sa = [];
    this.lcp = [];
    if (text) {
      this.buildSuffixArray(text);
      this.buildLcpArray();
    }
  }

  buildSuffixArray(text) {
    this.text = String(text);
    const n = this.text.length;
    if (n === 0) {
      this.sa = [];
      this.lcp = [];
      return this.sa;
    }

    const sa = Array.from({ length: n }, (_, i) => i);
    sa.sort((a, b) => {
      const saStr = this.text.slice(a);
      const sbStr = this.text.slice(b);
      if (saStr < sbStr) return -1;
      if (saStr > sbStr) return 1;
      return 0;
    });
    this.sa = sa;
    return this.sa;
  }

  buildLcpArray() {
    const n = this.text.length;
    if (n === 0 || this.sa.length !== n) {
      this.lcp = [];
      return this.lcp;
    }
    const rank = new Array(n);
    for (let i = 0; i < n; i++) {
      rank[this.sa[i]] = i;
    }
    const lcp = new Array(n).fill(0);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const r = rank[i];
      if (r === 0) {
        k = 0;
        continue;
      }
      const j = this.sa[r - 1];
      while (i + k < n && j + k < n && this.text[i + k] === this.text[j + k]) {
        k++;
      }
      lcp[r] = k;
      if (k > 0) k--;
    }
    this.lcp = lcp;
    return this.lcp;
  }

  search(pattern) {
    const pat = String(pattern);
    const n = this.text.length;
    const m = pat.length;
    if (m === 0 || n === 0 || m > n) return [];

    const compareAt = (saIdx) => {
      const sub = this.text.slice(saIdx, saIdx + m);
      if (sub < pat) return -1;
      if (sub > pat) return 1;
      return 0;
    };

    let lo = 0;
    let hi = n - 1;
    let left = n;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (compareAt(this.sa[mid]) >= 0) {
        left = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }

    lo = 0;
    hi = n - 1;
    let right = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (compareAt(this.sa[mid]) <= 0) {
        right = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    if (left > right) return [];
    const matches = [];
    for (let i = left; i <= right; i++) {
      matches.push(this.sa[i]);
    }
    return matches.sort((a, b) => a - b);
  }

  longestRepeatedSubstring() {
    if (this.lcp.length === 0) return '';
    let maxLen = 0;
    let maxIdx = 0;
    for (let i = 1; i < this.lcp.length; i++) {
      if (this.lcp[i] > maxLen) {
        maxLen = this.lcp[i];
        maxIdx = this.sa[i];
      }
    }
    return maxLen > 0 ? this.text.slice(maxIdx, maxIdx + maxLen) : '';
  }

  distinctSubstringCount() {
    const n = this.text.length;
    if (n === 0) return 0;
    const total = (n * (n + 1)) / 2;
    const lcpSum = this.lcp.reduce((acc, v) => acc + v, 0);
    return total - lcpSum;
  }
}

export default GamingEsportsHubSuffixIndex;

if (typeof document !== 'undefined') {
  const index = new GamingEsportsHubSuffixIndex();
  const corpusInput = document.getElementById('sa-corpus');
  const patternInput = document.getElementById('sa-pattern');
  const matchesEl = document.getElementById('sa-matches');
  const lrsEl = document.getElementById('sa-lrs');
  const distinctEl = document.getElementById('sa-distinct');
  const tbody = document.getElementById('sa-tbody');

  const run = () => {
    const corpus = corpusInput?.value || '';
    const pattern = patternInput?.value || '';
    index.buildSuffixArray(corpus);
    index.buildLcpArray();
    const matches = index.search(pattern);
    const matchSet = new Set(matches);

    if (matchesEl) matchesEl.textContent = matches.length ? matches.join(', ') : 'None';
    if (lrsEl) lrsEl.textContent = index.longestRepeatedSubstring() || '(none)';
    if (distinctEl) distinctEl.textContent = String(index.distinctSubstringCount());

    if (tbody) {
      tbody.innerHTML = index.sa
        .map((pos, rank) => {
          const lcpVal = index.lcp[rank] || 0;
          const cls = matchSet.has(pos) ? 'matched' : '';
          return `<tr class="${cls}">
            <td>${rank}</td>
            <td>${pos}</td>
            <td>${lcpVal}<span class="lcp-bar" style="width:${lcpVal * 8}px"></span></td>
            <td>${corpus.slice(pos)}</td>
          </tr>`;
        })
        .join('');
    }
  };

  document.getElementById('sa-run')?.addEventListener('click', run);
  run();
}
