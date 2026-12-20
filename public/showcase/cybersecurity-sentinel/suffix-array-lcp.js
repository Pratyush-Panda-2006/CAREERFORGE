export class CybersecuritySentinelSuffixIndex {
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
    this.text = text;
    const n = text.length;
    const suffixes = [];
    for (let i = 0; i < n; i++) {
      suffixes.push(i);
    }
    suffixes.sort((a, b) => {
      const sa = text.slice(a);
      const sb = text.slice(b);
      if (sa < sb) return -1;
      if (sa > sb) return 1;
      return 0;
    });
    this.sa = suffixes;
    return this.sa;
  }

  buildLcpArray() {
    const n = this.text.length;
    this.lcp = new Array(n).fill(0);
    if (n === 0) return this.lcp;
    const rank = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      rank[this.sa[i]] = i;
    }
    let k = 0;
    for (let i = 0; i < n; i++) {
      const r = rank[i];
      if (r === n - 1) {
        k = 0;
        continue;
      }
      const j = this.sa[r + 1];
      while (i + k < n && j + k < n && this.text[i + k] === this.text[j + k]) {
        k++;
      }
      this.lcp[r] = k;
      if (k > 0) k--;
    }
    return this.lcp;
  }

  search(pattern) {
    if (!pattern || this.sa.length === 0) return [];
    const n = this.sa.length;
    const m = pattern.length;
    const cmpAt = (idx) => {
      const sub = this.text.slice(this.sa[idx], this.sa[idx] + m);
      if (sub < pattern) return -1;
      if (sub > pattern) return 1;
      return 0;
    };

    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cmpAt(mid) < 0) lo = mid + 1;
      else hi = mid;
    }
    const left = lo;

    lo = left;
    hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cmpAt(mid) <= 0) lo = mid + 1;
      else hi = mid;
    }
    const right = lo;

    const positions = [];
    for (let i = left; i < right; i++) {
      positions.push(this.sa[i]);
    }
    positions.sort((a, b) => a - b);
    return positions;
  }

  longestRepeatedSubstring() {
    let bestLen = 0;
    let bestIdx = 0;
    for (let i = 0; i < this.lcp.length; i++) {
      if (this.lcp[i] > bestLen) {
        bestLen = this.lcp[i];
        bestIdx = this.sa[i];
      }
    }
    return bestLen === 0 ? '' : this.text.slice(bestIdx, bestIdx + bestLen);
  }

  countDistinctSubstrings() {
    const n = this.text.length;
    const total = (n * (n + 1)) / 2;
    const lcpSum = this.lcp.reduce((acc, v) => acc + v, 0);
    return total - lcpSum;
  }
}

if (typeof document !== 'undefined') {
  const index = new CybersecuritySentinelSuffixIndex();
  const corpusEl = document.getElementById('corpus-input');
  const patternEl = document.getElementById('pattern-input');
  const saBody = document.getElementById('sa-body');
  const lrsCard = document.getElementById('lrs-card');
  const searchStatus = document.getElementById('search-status');

  const render = () => {
    const matches = new Set(index.search(patternEl.value));
    saBody.replaceChildren(...index.sa.map((pos, rank) => {
      const tr = document.createElement('tr');
      if (matches.has(pos)) {
        tr.style.color = 'var(--accent)';
        tr.style.fontWeight = '700';
      }
      [rank, pos, index.lcp[rank], index.text.slice(pos)].forEach((val) => {
        const td = document.createElement('td');
        td.textContent = String(val);
        tr.appendChild(td);
      });
      return tr;
    }));
    lrsCard.textContent = `Longest Repeated Substring: "${index.longestRepeatedSubstring()}" · Distinct Substrings: ${index.countDistinctSubstrings()}`;
    const list = Array.from(matches).sort((a, b) => a - b);
    searchStatus.textContent = list.length ? `Matches at indices: [${list.join(', ')}]` : 'No matches found';
  };

  const rebuild = () => {
    index.buildSuffixArray(corpusEl.value);
    index.buildLcpArray();
    render();
  };

  document.getElementById('index-btn').addEventListener('click', rebuild);
  document.getElementById('search-btn').addEventListener('click', render);
  rebuild();
}
