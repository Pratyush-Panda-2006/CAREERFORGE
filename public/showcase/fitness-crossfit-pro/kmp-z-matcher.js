export class FitnessCrossfitProLinearMatcher {
  computeLps(pattern) {
    const m = pattern.length;
    const lps = new Array(m).fill(0);
    let len = 0;
    let i = 1;
    while (i < m) {
      if (pattern[i] === pattern[len]) {
        len += 1;
        lps[i] = len;
        i += 1;
      } else if (len !== 0) {
        len = lps[len - 1];
      } else {
        lps[i] = 0;
        i += 1;
      }
    }
    return lps;
  }

  searchKmp(text, pattern) {
    if (!pattern) return { matches: [], lps: [], comparisons: 0 };
    const lps = this.computeLps(pattern);
    const matches = [];
    let i = 0;
    let j = 0;
    let comparisons = 0;
    while (i < text.length) {
      comparisons += 1;
      if (text[i] === pattern[j]) {
        i += 1;
        j += 1;
        if (j === pattern.length) {
          matches.push(i - j);
          j = lps[j - 1];
        }
      } else if (j !== 0) {
        j = lps[j - 1];
      } else {
        i += 1;
      }
    }
    return { matches, lps, comparisons };
  }

  computeZArray(str) {
    const n = str.length;
    const z = new Array(n).fill(0);
    let l = 0;
    let r = 0;
    let comparisons = 0;
    for (let i = 1; i < n; i += 1) {
      if (i <= r) {
        z[i] = Math.min(r - i + 1, z[i - l]);
      }
      while (i + z[i] < n) {
        comparisons += 1;
        if (str[z[i]] === str[i + z[i]]) {
          z[i] += 1;
        } else {
          break;
        }
      }
      if (i + z[i] - 1 > r) {
        l = i;
        r = i + z[i] - 1;
      }
    }
    return { z, comparisons };
  }

  searchZ(text, pattern) {
    if (!pattern) return { matches: [], zArray: [], comparisons: 0 };
    const sep = '\u0000';
    const combined = `${pattern}${sep}${text}`;
    const { z, comparisons } = this.computeZArray(combined);
    const matches = [];
    const offset = pattern.length + 1;
    for (let i = offset; i < combined.length; i += 1) {
      if (z[i] === pattern.length) {
        matches.push(i - offset);
      }
    }
    return { matches, zArray: z, comparisons };
  }
}

if (typeof document !== 'undefined') {
  const matcher = new FitnessCrossfitProLinearMatcher();
  const textEl = document.getElementById('text-input');
  const patEl = document.getElementById('pattern-input');
  const kmpEl = document.getElementById('kmp-matches');
  const zEl = document.getElementById('z-matches');
  const cmpEl = document.getElementById('cmp-counts');
  const lpsTable = document.getElementById('lps-table');
  const zTable = document.getElementById('z-table');

  function render() {
    const kmp = matcher.searchKmp(textEl.value, patEl.value);
    const zRes = matcher.searchZ(textEl.value, patEl.value);
    kmpEl.textContent = JSON.stringify(kmp.matches);
    zEl.textContent = JSON.stringify(zRes.matches);
    cmpEl.textContent = `${kmp.comparisons} / ${zRes.comparisons}`;

    lpsTable.replaceChildren(...kmp.lps.map((v, idx) => {
      const d = document.createElement('div');
      d.className = 'cell';
      d.textContent = `${idx}:${v}`;
      return d;
    }));
    zTable.replaceChildren(...zRes.zArray.map((v, idx) => {
      const d = document.createElement('div');
      d.className = v > 0 ? 'cell zbox' : 'cell';
      d.textContent = `${idx}:${v}`;
      return d;
    }));
  }
  document.getElementById('btn-run')?.addEventListener('click', render);
  render();
}
