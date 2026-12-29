export class PodcastAudioStreamLinearMatcher {
  computeLps(pattern = '') {
    const m = pattern.length;
    const lps = new Array(m).fill(0);
    let len = 0;
    for (let i = 1; i < m; ) {
      if (pattern[i] === pattern[len]) {
        lps[i++] = ++len;
      } else if (len > 0) {
        len = lps[len - 1];
      } else {
        lps[i++] = 0;
      }
    }
    return lps;
  }
  searchKmp(text = '', pattern = '') {
    if (!pattern) return [];
    const lps = this.computeLps(pattern);
    const hits = [];
    for (let i = 0, j = 0; i < text.length; ) {
      if (text[i] === pattern[j]) {
        i++; j++;
        if (j === pattern.length) {
          hits.push(i - j);
          j = lps[j - 1];
        }
      } else if (j > 0) {
        j = lps[j - 1];
      } else {
        i++;
      }
    }
    return hits;
  }
  computeZArray(str = '') {
    const n = str.length;
    const z = new Array(n).fill(0);
    let l = 0; let r = 0;
    for (let i = 1; i < n; i++) {
      if (i <= r) z[i] = Math.min(r - i + 1, z[i - l]);
      while (i + z[i] < n && str[z[i]] === str[i + z[i]]) z[i]++;
      if (i + z[i] - 1 > r) { l = i; r = i + z[i] - 1; }
    }
    return z;
  }
  searchZ(text = '', pattern = '') {
    if (!pattern) return [];
    const sep = '\x00';
    const combined = `${pattern}${sep}${text}`;
    const z = this.computeZArray(combined);
    const m = pattern.length;
    const hits = [];
    for (let i = m + 1; i < z.length; i++) {
      if (z[i] === m) hits.push(i - m - 1);
    }
    return hits;
  }
}

if (typeof document !== 'undefined') {
  const matcher = new PodcastAudioStreamLinearMatcher();
  const render = () => {
    const text = document.getElementById('kz-text').value;
    const pat = document.getElementById('kz-pat').value;
    const lps = matcher.computeLps(pat);
    const kmp = matcher.searchKmp(text, pat);
    const zArr = pat ? matcher.computeZArray(`${pat}${text}`) : [];
    const zHits = matcher.searchZ(text, pat);
    document.getElementById('kz-status').textContent = `KMP matches: [${kmp.join(', ')}] · Z matches: [${zHits.join(', ')}]`;
    document.getElementById('kz-lps').replaceChildren(...lps.map((v) => {
      const s = document.createElement('span'); s.className = v > 0 ? 'cell hit' : 'cell'; s.textContent = String(v); return s;
    }));
    document.getElementById('kz-z').replaceChildren(...zArr.slice(0, 40).map((v) => {
      const s = document.createElement('span'); s.className = v >= pat.length && pat.length > 0 ? 'cell hit' : 'cell'; s.textContent = String(v); return s;
    }));
  };
  document.getElementById('kz-run').addEventListener('click', render);
  render();
}
