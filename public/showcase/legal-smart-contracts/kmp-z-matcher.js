export class LegalSmartContractsLinearMatcher {
    computeLps(pattern) {
        const m = pattern.length;
        const lps = new Array(m).fill(0);
        let comparisons = 0;
        let len = 0;
        let i = 1;

        while (i < m) {
            comparisons += 1;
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

        return { lps, comparisons };
    }

    searchKmp(text, pattern) {
        if (!pattern) {
            return { matches: [], lps: [], comparisons: 0 };
        }
        const { lps, comparisons: lpsComparisons } = this.computeLps(pattern);
        const matches = [];
        let comparisons = lpsComparisons;
        let i = 0;
        let j = 0;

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
        const boxes = [];
        let comparisons = 0;
        let left = 0;
        let right = 0;

        for (let i = 1; i < n; i++) {
            if (i <= right) {
                z[i] = Math.min(right - i + 1, z[i - left]);
            }
            while (i + z[i] < n) {
                comparisons += 1;
                if (str[z[i]] === str[i + z[i]]) {
                    z[i] += 1;
                } else {
                    break;
                }
            }
            if (i + z[i] - 1 > right) {
                left = i;
                right = i + z[i] - 1;
                boxes.push({ left, right, length: z[i] });
            }
        }

        return { z, boxes, comparisons };
    }

    searchZ(text, pattern) {
        if (!pattern) {
            return { matches: [], z: [], boxes: [], combined: '', comparisons: 0 };
        }
        const sentinel = '\u0000';
        const combined = `${pattern}${sentinel}${text}`;
        const { z, boxes, comparisons } = this.computeZArray(combined);
        const offset = pattern.length + 1;
        const matches = [];

        for (let i = offset; i < combined.length; i++) {
            if (z[i] === pattern.length) {
                matches.push(i - offset);
            }
        }

        return { matches, z, boxes, combined, comparisons };
    }
}

if (typeof document !== 'undefined') {
    const matcher = new LegalSmartContractsLinearMatcher();

    const textInput = document.getElementById('text-input');
    const patternInput = document.getElementById('pattern-input');
    const runBtn = document.getElementById('run-btn');
    const kmpMatchesEl = document.getElementById('kmp-matches');
    const kmpCmpEl = document.getElementById('kmp-comparisons');
    const zMatchesEl = document.getElementById('z-matches');
    const zCmpEl = document.getElementById('z-comparisons');
    const highlightedTextEl = document.getElementById('highlighted-text');
    const lpsTableEl = document.getElementById('lps-table');
    const zTableEl = document.getElementById('z-table');
    const zBoxesEl = document.getElementById('z-boxes');
    const matchBadgesEl = document.getElementById('match-badges');

    const escapeHtml = (str) =>
        str
            .replace(/&/g, '&')
            .replace(/</g, '<')
            .replace(/>/g, '>');

    const buildHighlightedHtml = (text, pattern, matches) => {
        if (!pattern || matches.length === 0) {
            return escapeHtml(text);
        }
        const covered = new Array(text.length).fill(false);
        matches.forEach((start) => {
            for (let i = start; i < start + pattern.length && i < text.length; i++) {
                covered[i] = true;
            }
        });

        let html = '';
        let i = 0;
        while (i < text.length) {
            if (covered[i]) {
                let j = i;
                while (j < text.length && covered[j]) j += 1;
                html += `<mark class="match-mark">${escapeHtml(text.slice(i, j))}</mark>`;
                i = j;
            } else {
                let j = i;
                while (j < text.length && !covered[j]) j += 1;
                html += escapeHtml(text.slice(i, j));
                i = j;
            }
        }
        return html;
    };

    const renderCells = (chars, values, highlightVal = -1, boxRanges = []) => {
        const activeBox = boxRanges.length ? boxRanges[boxRanges.length - 1] : null;
        return chars
            .map((ch, idx) => {
                const displayChar = ch === '\u0000' ? '$' : ch === ' ' ? '·' : escapeHtml(ch);
                const isHit = highlightVal > 0 && values[idx] === highlightVal;
                const inBox = activeBox && idx >= activeBox.left && idx <= activeBox.right;
                const isBoxStart = activeBox && idx === activeBox.left;
                const isBoxEnd = activeBox && idx === activeBox.right;
                const cls = [
                    'arr-cell',
                    isHit ? 'is-hit' : '',
                    inBox ? 'in-zbox' : '',
                    isBoxStart ? 'zbox-start' : '',
                    isBoxEnd ? 'zbox-end' : ''
                ]
                    .filter(Boolean)
                    .join(' ');
                return `
          <div class="${cls}">
            <span class="cell-idx">${idx}</span>
            <span class="cell-char">${displayChar}</span>
            <span class="cell-val">${values[idx]}</span>
          </div>`;
            })
            .join('');
    };

    const runAnalysis = () => {
        const text = textInput ? textInput.value : '';
        const pattern = patternInput ? patternInput.value : '';

        const kmp = matcher.searchKmp(text, pattern);
        const zRes = matcher.searchZ(text, pattern);

        if (kmpMatchesEl) kmpMatchesEl.textContent = String(kmp.matches.length);
        if (kmpCmpEl) kmpCmpEl.textContent = String(kmp.comparisons);
        if (zMatchesEl) zMatchesEl.textContent = String(zRes.matches.length);
        if (zCmpEl) zCmpEl.textContent = String(zRes.comparisons);

        if (highlightedTextEl) {
            highlightedTextEl.innerHTML = buildHighlightedHtml(text, pattern, kmp.matches);
        }

        if (matchBadgesEl) {
            if (kmp.matches.length === 0) {
                matchBadgesEl.innerHTML = '<span class="no-match">No occurrences found</span>';
            } else {
                matchBadgesEl.innerHTML = kmp.matches
                    .map((idx) => `<span class="match-badge">index ${idx}..${idx + pattern.length - 1}</span>`)
                    .join('');
            }
        }

        if (lpsTableEl) {
            lpsTableEl.innerHTML = pattern
                ? renderCells([...pattern], kmp.lps)
                : '<span class="no-match">Enter a pattern to compute LPS</span>';
        }

        if (zTableEl) {
            zTableEl.innerHTML = pattern
                ? renderCells([...zRes.combined], zRes.z, pattern.length, zRes.boxes)
                : '<span class="no-match">Enter a pattern to compute Z-array</span>';
        }

        if (zBoxesEl) {
            if (zRes.boxes.length === 0) {
                zBoxesEl.innerHTML = '<span class="no-match">No expanded Z-boxes recorded</span>';
            } else {
                zBoxesEl.innerHTML = zRes.boxes
                    .slice(-6)
                    .map((b) => `<span class="zbox-pill">[${b.left}..${b.right}] len=${b.length}</span>`)
                    .join('');
            }
        }
    };

    if (runBtn) runBtn.addEventListener('click', runAnalysis);
    if (textInput) textInput.addEventListener('input', runAnalysis);
    if (patternInput) patternInput.addEventListener('input', runAnalysis);

    runAnalysis();
}