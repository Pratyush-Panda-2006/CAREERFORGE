const escapeHtml = (value) => (
    String(value)
        .replace(/&/g, '&')
        .replace(/</g, '<')
        .replace(/>/g, '>')
        .replace(/"/g, '"')
        .replace(/'/g, ''')
        );

export class AgritechPrecisionFarmingLinearMatcher {
    constructor() {
        this.kmpComparisons = 0;
        this.zComparisons = 0;
        this.lastZBoxes = [];
    }

    computeLps(pattern) {
        if (typeof pattern !== 'string' || !pattern.length) {
            return [];
        }
        const lps = new Array(pattern.length).fill(0);
        let len = 0;
        let i = 1;

        while (i < pattern.length) {
            this.kmpComparisons += 1;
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
        this.kmpComparisons = 0;
        if (typeof text !== 'string' || typeof pattern !== 'string' || !pattern.length || !text.length) {
            return { matches: [], lps: [], comparisons: 0 };
        }

        const lps = this.computeLps(pattern);
        const matches = [];
        let i = 0;
        let j = 0;

        while (i < text.length) {
            this.kmpComparisons += 1;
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

        return {
            matches,
            lps,
            comparisons: this.kmpComparisons
        };
    }

    computeZArray(str) {
        if (typeof str !== 'string' || !str.length) {
            this.lastZBoxes = [];
            return [];
        }

        const n = str.length;
        const z = new Array(n).fill(0);
        const boxes = [];
        let l = 0;
        let r = 0;

        for (let i = 1; i < n; i += 1) {
            if (i <= r) {
                z[i] = Math.min(r - i + 1, z[i - l]);
            }

            while (i + z[i] < n) {
                this.zComparisons += 1;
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

        this.lastZBoxes = boxes;
        return z;
    }

    searchZ(text, pattern) {
        this.zComparisons = 0;
        if (typeof text !== 'string' || typeof pattern !== 'string' || !pattern.length || !text.length) {
            return { matches: [], zArray: [], combined: '', zBoxes: [], comparisons: 0 };
        }

        const sentinel = '\u0000';
        const combined = `${pattern}${sentinel}${text}`;
        const zArray = this.computeZArray(combined);
        const offset = pattern.length + 1;
        const matches = [];

        for (let i = offset; i < combined.length; i += 1) {
            if (zArray[i] === pattern.length) {
                matches.push(i - offset);
            }
        }

        return {
            matches,
            zArray,
            combined,
            zBoxes: [...this.lastZBoxes],
            comparisons: this.zComparisons
        };
    }
}

const buildHighlightedText = (text, patternLen, matches) => {
    if (!patternLen || !matches.length) {
        return escapeHtml(text);
    }
    const active = new Array(text.length).fill(false);
    matches.forEach((pos) => {
        for (let k = pos; k < Math.min(text.length, pos + patternLen); k += 1) {
            active[k] = true;
        }
    });

    let html = '';
    let i = 0;
    while (i < text.length) {
        if (active[i]) {
            let end = i;
            while (end < text.length && active[end]) end += 1;
            html += `<mark class="match-span">${escapeHtml(text.slice(i, end))}</mark>`;
            i = end;
        } else {
            let end = i;
            while (end < text.length && !active[end]) end += 1;
            html += escapeHtml(text.slice(i, end));
            i = end;
        }
    }
    return html;
};

if (typeof document !== 'undefined') {
    const matcher = new AgritechPrecisionFarmingLinearMatcher();

    const textInput = document.getElementById('text-input');
    const patternInput = document.getElementById('pattern-input');
    const highlightOut = document.getElementById('highlighted-text');
    const matchBadges = document.getElementById('match-badges');
    const kmpCmpEl = document.getElementById('kmp-comparisons');
    const zCmpEl = document.getElementById('z-comparisons');
    const lpsTable = document.getElementById('lps-table');
    const zTable = document.getElementById('z-table');
    const zBoxList = document.getElementById('z-box-list');
    const runBtn = document.getElementById('run-btn');

    const renderCells = (target, chars, values, highlightThreshold = -1) => {
        target.innerHTML = '';
        if (!chars.length) {
            const empty = document.createElement('span');
            empty.className = 'table-empty';
            empty.textContent = 'Enter text and pattern to compute array.';
            target.appendChild(empty);
            return;
        }

        const fragment = document.createDocumentFragment();
        chars.forEach((ch, idx) => {
            const cell = document.createElement('div');
            const val = values[idx];
            cell.className = `array-cell ${highlightThreshold > 0 && val === highlightThreshold ? 'is-match' : ''}`;

            const idxEl = document.createElement('span');
            idxEl.className = 'cell-idx';
            idxEl.textContent = String(idx);

            const charEl = document.createElement('span');
            charEl.className = 'cell-char';
            charEl.textContent = ch === '\u0000' ? '$' : ch === ' ' ? '·' : ch;

            const valEl = document.createElement('span');
            valEl.className = 'cell-val';
            valEl.textContent = String(val);

            cell.append(idxEl, charEl, valEl);
            fragment.appendChild(cell);
        });
        target.appendChild(fragment);
    };

    const update = () => {
        const text = textInput.value;
        const pattern = patternInput.value;

        const kmp = matcher.searchKmp(text, pattern);
        const zRes = matcher.searchZ(text, pattern);

        kmpCmpEl.textContent = String(kmp.comparisons);
        zCmpEl.textContent = String(zRes.comparisons);

        highlightOut.innerHTML = buildHighlightedText(text, pattern.length, kmp.matches);

        matchBadges.innerHTML = '';
        if (!kmp.matches.length) {
            const none = document.createElement('span');
            none.className = 'muted-note';
            none.textContent = 'No match positions found.';
            matchBadges.appendChild(none);
        } else {
            kmp.matches.forEach((pos) => {
                const badge = document.createElement('span');
                badge.className = 'pos-badge';
                badge.textContent = `@${pos}`;
                matchBadges.appendChild(badge);
            });
        }

        renderCells(lpsTable, [...pattern], kmp.lps);
        const combinedChars = [...zRes.combined].slice(0, 64);
        const zSlice = zRes.zArray.slice(0, 64);
        renderCells(zTable, combinedChars, zSlice, pattern.length);

        zBoxList.innerHTML = '';
        if (!zRes.zBoxes.length) {
            const empty = document.createElement('span');
            empty.className = 'muted-note';
            empty.textContent = 'No active Z-boxes recorded.';
            zBoxList.appendChild(empty);
        } else {
            zRes.zBoxes.slice(0, 12).forEach((box) => {
                const chip = document.createElement('span');
                chip.className = 'zbox-bracket';
                chip.textContent = `[L=${box.l}, R=${box.r}]`;
                zBoxList.appendChild(chip);
            });
        }
    };

    runBtn.addEventListener('click', update);
    textInput.addEventListener('input', update);
    patternInput.addEventListener('input', update);

    update();
}