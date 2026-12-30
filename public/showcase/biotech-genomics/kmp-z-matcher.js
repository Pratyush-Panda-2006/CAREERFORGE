export class BiotechGenomicsLinearMatcher {
    constructor() {
        this.lastMetrics = null;
    }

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
        if (!pattern || !text || pattern.length > text.length) {
            return { matches: [], lps: [], comparisons: 0 };
        }

        const { lps, comparisons: prepCmp } = this.computeLps(pattern);
        const matches = [];
        let comparisons = prepCmp;
        let i = 0;
        let j = 0;

        while (i < text.length) {
            comparisons += 1;
            if (pattern[j] === text[i]) {
                i += 1;
                j += 1;
            }

            if (j === pattern.length) {
                matches.push(i - j);
                j = lps[j - 1];
            } else if (i < text.length && pattern[j] !== text[i]) {
                if (j !== 0) {
                    j = lps[j - 1];
                } else {
                    i += 1;
                }
            }
        }

        this.lastMetrics = {
            algorithm: 'KMP',
            textLength: text.length,
            patternLength: pattern.length,
            matches: [...matches],
            comparisons
        };

        return { matches, lps, comparisons };
    }

    computeZArray(str) {
        const n = str.length;
        const z = new Array(n).fill(0);
        const boxes = [];
        let comparisons = 0;
        let l = 0;
        let r = 0;

        for (let i = 1; i < n; i++) {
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
                boxes.push({ l, r, length: r - l + 1 });
            }
        }

        return { z, boxes, comparisons };
    }

    searchZ(text, pattern) {
        if (!pattern || !text || pattern.length > text.length) {
            return { matches: [], z: [], boxes: [], combined: '', comparisons: 0 };
        }

        const sentinel = text.includes('$') || pattern.includes('$') ? '\x01' : '$';
        const combined = `${pattern}${sentinel}${text}`;
        const { z, boxes, comparisons } = this.computeZArray(combined);
        const offset = pattern.length + 1;
        const matches = [];

        for (let i = offset; i < combined.length; i++) {
            if (z[i] === pattern.length) {
                matches.push(i - offset);
            }
        }

        this.lastMetrics = {
            algorithm: 'Z-Algorithm',
            textLength: text.length,
            patternLength: pattern.length,
            matches: [...matches],
            comparisons
        };

        return { matches, z, boxes, combined, sentinel, comparisons };
    }
}

if (typeof document !== 'undefined') {
    const matcher = new BiotechGenomicsLinearMatcher();

    const textInput = document.getElementById('sequence-text');
    const patternInput = document.getElementById('motif-pattern');
    const runBtn = document.getElementById('run-btn');
    const sampleBtn = document.getElementById('sample-btn');
    const clearBtn = document.getElementById('clear-btn');
    const kmpCmpEl = document.getElementById('kmp-comparisons');
    const zCmpEl = document.getElementById('z-comparisons');
    const matchCountEl = document.getElementById('match-count');
    const matchPositionsEl = document.getElementById('match-positions');
    const highlightedTextEl = document.getElementById('highlighted-text');
    const lpsTableEl = document.getElementById('lps-table');
    const zTableEl = document.getElementById('z-table');
    const zBoxesEl = document.getElementById('z-boxes');

    const SAMPLES = [
        {
            text: 'ATGCTACGGATACGATGCTACGCCTACGATGCTACG',
            pattern: 'ATGCTACG'
        },
        {
            text: 'CGATATCGATACGATATCGATATGCTCGATATCGATA',
            pattern: 'CGATATCGATA'
        },
        {
            text: 'AACAACGTTAACAACAACGTTAACAACGTT',
            pattern: 'AACAACGTT'
        }
    ];
    let sampleIdx = 0;

    const escapeHtml = (str) =>
    String(str)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');

    const renderHighlightedSequence = (text, patternLen, matches) => {
        if (!text) return '<span class="muted">Enter a DNA or character sequence above.</span>';
        if (!matches.length || patternLen <= 0) return escapeHtml(text);

        const cover = new Array(text.length).fill(false);
        for (const start of matches) {
            for (let k = start; k < Math.min(text.length, start + patternLen); k++) {
                cover[k] = true;
            }
        }

        let html = '';
        let i = 0;
        while (i < text.length) {
            if (cover[i]) {
                let j = i;
                while (j < text.length && cover[j]) j += 1;
                html += `<mark class="seq-match">${escapeHtml(text.slice(i, j))}</mark>`;
                i = j;
            } else {
                let j = i;
                while (j < text.length && !cover[j]) j += 1;
                html += escapeHtml(text.slice(i, j));
                i = j;
            }
        }
        return html;
    };

    const renderIndexCells = (chars, values, highlightStarts = new Set(), boxes = []) => {
        if (!chars.length) {
            return '<div class="table-empty">No characters to display.</div>';
        }

        const inActiveBox = new Array(chars.length).fill(false);
        const boxStart = new Array(chars.length).fill(false);
        const boxEnd = new Array(chars.length).fill(false);

        for (const box of boxes) {
            for (let k = box.l; k <= box.r && k < chars.length; k++) {
                inActiveBox[k] = true;
            }
            if (box.l < chars.length) boxStart[box.l] = true;
            if (box.r < chars.length) boxEnd[box.r] = true;
        }

        return chars
            .split('')
            .map((ch, idx) => {
                const classes = ['array-cell'];
                if (highlightStarts.has(idx)) classes.push('array-cell--match');
                if (inActiveBox[idx]) classes.push('array-cell--zbox');
                if (boxStart[idx]) classes.push('array-cell--zbox-start');
                if (boxEnd[idx]) classes.push('array-cell--zbox-end');

                const displayChar = ch === '\x01' ? '◊' : ch;
                const safeChar = escapeHtml(displayChar);
                return `
          <div class="${classes.join(' ')}" title="index ${idx}: '${safeChar}' -> ${values[idx]}">
            <span class="cell-index">${idx}</span>
            <span class="cell-char">${safeChar}</span>
            <span class="cell-val">${values[idx]}</span>
          </div>`;
            })
            .join('');
    };

    const runAnalysis = () => {
        const text = (textInput?.value || '').trim().toUpperCase();
        const pattern = (patternInput?.value || '').trim().toUpperCase();

        const kmp = matcher.searchKmp(text, pattern);
        const zRes = matcher.searchZ(text, pattern);

        if (kmpCmpEl) kmpCmpEl.textContent = String(kmp.comparisons);
        if (zCmpEl) zCmpEl.textContent = String(zRes.comparisons);
        if (matchCountEl) matchCountEl.textContent = String(kmp.matches.length);

        if (matchPositionsEl) {
            if (kmp.matches.length === 0) {
                matchPositionsEl.innerHTML = '<span class="muted">No motif matches found.</span>';
            } else {
                matchPositionsEl.innerHTML = kmp.matches
                    .map((pos) => `<span class="match-badge">idx ${pos}–${pos + pattern.length - 1}</span>`)
                    .join('');
            }
        }

        if (highlightedTextEl) {
            highlightedTextEl.innerHTML = renderHighlightedSequence(text, pattern.length, kmp.matches);
        }

        if (lpsTableEl) {
            lpsTableEl.innerHTML = renderIndexCells(pattern, kmp.lps);
        }

        if (zTableEl) {
            const offset = pattern.length + 1;
            const matchSet = new Set(zRes.matches.map((pos) => pos + offset));
            zTableEl.innerHTML = renderIndexCells(zRes.combined, zRes.z, matchSet, zRes.boxes);
        }

        if (zBoxesEl) {
            if (zRes.boxes.length === 0) {
                zBoxesEl.innerHTML = '<span class="muted">No Z-boxes expanded.</span>';
            } else {
                zBoxesEl.innerHTML = zRes.boxes
                    .map((b) => `<span class="zbox-bracket">[${b.l}, ${b.r}] (len ${b.length})</span>`)
                    .join('');
            }
        }
    };

    if (runBtn) runBtn.addEventListener('click', runAnalysis);

    if (sampleBtn) {
        sampleBtn.addEventListener('click', () => {
            sampleIdx = (sampleIdx + 1) % SAMPLES.length;
            if (textInput) textInput.value = SAMPLES[sampleIdx].text;
            if (patternInput) patternInput.value = SAMPLES[sampleIdx].pattern;
            runAnalysis();
        });
    }

    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            if (textInput) textInput.value = '';
            if (patternInput) patternInput.value = '';
            runAnalysis();
        });
    }

    runAnalysis();
}