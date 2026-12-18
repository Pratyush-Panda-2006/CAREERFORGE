export class HealthVitalitySuffixIndex {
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

    // O(n log n) prefix-doubling suffix array construction
    let sa = Array.from({ length: n }, (_, i) => i);
    let rank = Array.from({ length: n }, (_, i) => this.text.charCodeAt(i));
    let tmp = new Array(n).fill(0);

    for (let k = 1; k < n; k <<= 1) {
      sa.sort((a, b) => {
        if (rank[a] !== rank[b]) return rank[a] - rank[b];
        const ra = a + k < n ? rank[a + k] : -1;
        const rb = b + k < n ? rank[b + k] : -1;
        return ra - rb;
      });

      tmp[sa[0]] = 0;
      for (let i = 1; i < n; i++) {
        const prev = sa[i - 1];
        const curr = sa[i];
        const diffFirst = rank[prev] !== rank[curr];
        const rp = prev + k < n ? rank[prev + k] : -1;
        const rc = curr + k < n ? rank[curr + k] : -1;
        tmp[curr] = tmp[prev] + (diffFirst || rp !== rc ? 1 : 0);
      }
      rank = tmp.slice();
      if (rank[sa[n - 1]] === n - 1) break;
    }

    this.sa = sa;
    return this.sa;
  }

  buildLcpArray() {
    const n = this.text.length;
    if (n === 0 || this.sa.length !== n) {
      this.lcp = [];
      return this.lcp;
    }

    // Kasai's O(n) LCP algorithm
    const rank = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      rank[this.sa[i]] = i;
    }

    const lcp = new Array(n).fill(0);
    let h = 0;
    for (let i = 0; i < n; i++) {
      if (rank[i] > 0) {
        const j = this.sa[rank[i] - 1];
        while (i + h < n && j + h < n && this.text[i + h] === this.text[j + h]) {
          h++;
        }
        lcp[rank[i]] = h;
        if (h > 0) h--;
      }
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
      const start = this.sa[saIdx];
      const slice = this.text.slice(start, start + m);
      if (slice < pat) return -1;
      if (slice > pat) return 1;
      return 0;
    };

    // Lower bound
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (compareAt(mid) < 0) lo = mid + 1;
      else hi = mid;
    }
    const leftBound = lo;

    // Upper bound
    hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (compareAt(mid) <= 0) lo = mid + 1;
      else hi = mid;
    }
    const rightBound = lo;

    const matches = [];
    for (let i = leftBound; i < rightBound; i++) {
      matches.push(this.sa[i]);
    }
    return matches.sort((a, b) => a - b);
  }

  longestRepeatedSubstring() {
    if (this.lcp.length === 0) return { substring: '', length: 0, positions: [] };
    let maxLen = 0;
    let maxIdx = -1;
    for (let i = 1; i < this.lcp.length; i++) {
      if (this.lcp[i] > maxLen) {
        maxLen = this.lcp[i];
        maxIdx = i;
      }
    }
    if (maxLen === 0 || maxIdx === -1) {
      return { substring: '', length: 0, positions: [] };
    }
    const substring = this.text.slice(this.sa[maxIdx], this.sa[maxIdx] + maxLen);
    return {
      substring,
      length: maxLen,
      positions: this.search(substring),
    };
  }

  distinctSubstringCount() {
    const n = this.text.length;
    if (n === 0) return 0;
    const total = (n * (n + 1)) / 2;
    const lcpSum = this.lcp.reduce((acc, v) => acc + v, 0);
    return total - lcpSum;
  }
}

if (typeof document !== 'undefined') {
  const index = new HealthVitalitySuffixIndex();
  const corpusInput = document.getElementById('corpusInput');
  const patternInput = document.getElementById('patternInput');
  const buildBtn = document.getElementById('buildBtn');
  const searchBtn = document.getElementById('searchBtn');
  const lrsCard = document.getElementById('lrsCard');
  const distinctCard = document.getElementById('distinctCard');
  const matchCard = document.getElementById('matchCard');
  const suffixBody = document.getElementById('suffixBody');

  const render = (matches = []) => {
    const matchSet = new Set(matches);
    const lrs = index.longestRepeatedSubstring();
    lrsCard.textContent = lrs.length > 0 ? `"${lrs.substring}" (len ${lrs.length})` : 'None';
    distinctCard.textContent = String(index.distinctSubstringCount());
    matchCard.textContent = matches.length ? `Indices: [${matches.join(', ')}]` : 'No matches';

    const maxLcp = Math.max(1, ...index.lcp);
    suffixBody.innerHTML = '';
    index.sa.forEach((pos, rank) => {
      const lcpVal = index.lcp[rank] ?? 0;
      const suffix = index.text.slice(pos);
      const isMatch = matchSet.has(pos);
      const tr = document.createElement('tr');
      if (isMatch) tr.className = 'match-row';
      const patLen = patternInput.value.length;
      const suffixHtml =
        isMatch && patLen > 0
          ? `<span class="match-hl">${suffix.slice(0, patLen)}</span>${suffix.slice(patLen)}`
          : suffix;

      tr.innerHTML = `
        <td>${rank}</td>
        <td>${pos}</td>
        <td>
          <div class="lcp-cell">
            <span>${lcpVal}</span>
            <div class="lcp-bar" style="width:${Math.round((lcpVal / maxLcp) * 100)}%"></div>
          </div>
        </td>
        <td class="mono">${suffixHtml}</td>
      `;
      suffixBody.appendChild(tr);
    });
  };

  const rebuild = () => {
    index.buildSuffixArray(corpusInput.value);
    index.buildLcpArray();
    const matches = patternInput.value ? index.search(patternInput.value) : [];
    render(matches);
  };

  buildBtn.addEventListener('click', rebuild);
  searchBtn.addEventListener('click', () => {
    const matches = patternInput.value ? index.search(patternInput.value) : [];
    render(matches);
  });

  rebuild();
}
