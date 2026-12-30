const PRESETS = [
    {
        label: 'Avatar Handles',
        pattern: '@([a-zA-Z0-9_]+)#(\\d{4})',
        flags: 'g',
        sample: 'Lobby active: @NovaXR#4021 joined room alpha with @KiraVR#8812 and @ZeroPulse#1049.'
    },
    {
        label: 'Spatial Coordinates',
        pattern: '\\((-?\\d+\\.?\\d*),\\s*(-?\\d+\\.?\\d*),\\s*(-?\\d+\\.?\\d*)\\)',
        flags: 'g',
        sample: 'Spawn beacon (12.5, 4.0, -8.25) linked to portal (-3.2, 0, 19.75).'
    },
    {
        label: 'Asset URLs',
        pattern: 'https?:\\/\\/([\\w.-]+)\\/([\\w/-]+\\.(?:glb|gltf|usdz))',
        flags: 'gi',
        sample: 'Load https://cdn.vrhub.io/models/helmet.glb and http://assets.meta.dev/scenes/plaza.usdz'
    }
];

const escapeHtml = (value) => (
    String(value)
        .replace(/&/g, '&')
        .replace(/</g, '<')
        .replace(/>/g, '>')
        .replace(/"/g, '"')
        .replace(/'/g, ''')
        );

export class VrMetaverseHubRegexTester {
    constructor() {
        this.regex = null;
        this.pattern = '';
        this.flags = '';
    }

    compilePattern(pattern, flags = '') {
        if (typeof pattern !== 'string') {
            throw new Error('Pattern must be a string.');
        }
        const cleanFlags = Array.from(new Set(String(flags).replace(/[^gimsuyd]/g, ''))).join('');
        const compiled = new RegExp(pattern, cleanFlags);
        this.pattern = pattern;
        this.flags = cleanFlags;
        this.regex = compiled;
        return compiled;
    }

    findMatches(text) {
        if (!this.regex) {
            throw new Error('No compiled regular expression. Call compilePattern() first.');
        }
        if (typeof text !== 'string' || !text.length) {
            return [];
        }

        const matches = [];
        const flags = this.regex.flags;
        const isGlobal = flags.includes('g');
        const runner = new RegExp(this.regex.source, flags);

        if (!isGlobal) {
            const m = runner.exec(text);
            if (m) {
                matches.push({
                    match: m[0],
                    index: m.index,
                    end: m.index + m[0].length,
                    groups: m.slice(1)
                });
            }
            return matches;
        }

        let m = runner.exec(text);
        while (m !== null) {
            matches.push({
                match: m[0],
                index: m.index,
                end: m.index + m[0].length,
                groups: m.slice(1)
            });
            if (m[0].length === 0) {
                runner.lastIndex += 1;
            }
            if (matches.length > 500) {
                break;
            }
            m = runner.exec(text);
        }

        return matches;
    }

    highlightMatches(text, matches = []) {
        if (typeof text !== 'string') {
            return '';
        }
        if (!Array.isArray(matches) || matches.length === 0) {
            return escapeHtml(text);
        }

        const sorted = [...matches].sort((a, b) => a.index - b.index);
        let cursor = 0;
        let html = '';

        sorted.forEach((entry, idx) => {
            if (entry.index < cursor) {
                return;
            }
            html += escapeHtml(text.slice(cursor, entry.index));
            const tone = idx % 2 === 0 ? 'match-a' : 'match-b';
            const label = escapeHtml(text.slice(entry.index, entry.end));
            html += `<mark class="match-highlight ${tone}" data-match="${idx + 1}">${label}</mark>`;
            cursor = entry.end;
        });

        html += escapeHtml(text.slice(cursor));
        return html;
    }
}

if (typeof document !== 'undefined') {
    const tester = new VrMetaverseHubRegexTester();

    const patternInput = document.getElementById('pattern-input');
    const testInput = document.getElementById('test-string-input');
    const highlightOutput = document.getElementById('highlight-output');
    const errorBanner = document.getElementById('syntax-error-banner');
    const matchCountBadge = document.getElementById('match-count-badge');
    const groupTableBody = document.getElementById('capture-table-body');
    const presetBar = document.getElementById('preset-bar');
    const flagBoxes = Array.from(document.querySelectorAll('.flag-checkbox'));

    const getFlags = () => flagBoxes.filter((cb) => cb.checked).map((cb) => cb.value).join('');

    const setFlags = (flags) => {
        flagBoxes.forEach((cb) => {
            cb.checked = flags.includes(cb.value);
        });
    };

    const renderGroupTable = (matches) => {
        groupTableBody.innerHTML = '';

        if (!matches.length) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 4;
            td.className = 'table-empty';
            td.textContent = 'No matches found for the current pattern.';
            tr.appendChild(td);
            groupTableBody.appendChild(tr);
            return;
        }

        matches.forEach((entry, idx) => {
            const tr = document.createElement('tr');

            const indexTd = document.createElement('td');
            indexTd.textContent = `#${idx + 1}`;

            const matchTd = document.createElement('td');
            const matchCode = document.createElement('code');
            matchCode.className = `match-chip ${idx % 2 === 0 ? 'match-a' : 'match-b'}`;
            matchCode.textContent = entry.match === '' ? '(empty)' : entry.match;
            matchTd.appendChild(matchCode);

            const posTd = document.createElement('td');
            posTd.className = 'mono-cell';
            posTd.textContent = `${entry.index}–${entry.end}`;

            const groupsTd = document.createElement('td');
            if (!entry.groups.length) {
                const none = document.createElement('span');
                none.className = 'muted-cell';
                none.textContent = '—';
                groupsTd.appendChild(none);
            } else {
                const wrap = document.createElement('div');
                wrap.className = 'group-pills';
                entry.groups.forEach((g, gIdx) => {
                    const pill = document.createElement('span');
                    pill.className = 'group-pill';
                    pill.textContent = `$${gIdx + 1}: ${g === undefined ? 'undefined' : g}`;
                    wrap.appendChild(pill);
                });
                groupsTd.appendChild(wrap);
            }

            tr.append(indexTd, matchTd, posTd, groupsTd);
            groupTableBody.appendChild(tr);
        });
    };

    const update = () => {
        const pattern = patternInput.value;
        const flags = getFlags();
        const text = testInput.value;

        if (!pattern) {
            errorBanner.hidden = true;
            matchCountBadge.textContent = '0 matches';
            matchCountBadge.className = 'status-pill is-idle';
            highlightOutput.innerHTML = escapeHtml(text);
            renderGroupTable([]);
            return;
        }

        try {
            tester.compilePattern(pattern, flags);
            errorBanner.hidden = true;
            errorBanner.textContent = '';

            const matches = tester.findMatches(text);
            matchCountBadge.textContent = `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`;
            matchCountBadge.className = `status-pill ${matches.length ? 'is-valid' : 'is-idle'}`;

            highlightOutput.innerHTML = tester.highlightMatches(text, matches);
            renderGroupTable(matches);
        } catch (err) {
            errorBanner.hidden = false;
            errorBanner.textContent = `Regex Syntax Error: ${err.message}`;
            matchCountBadge.textContent = 'Syntax Error';
            matchCountBadge.className = 'status-pill is-error';
            highlightOutput.innerHTML = escapeHtml(text);
            renderGroupTable([]);
        }
    };

    PRESETS.forEach((preset) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'preset-btn';
        btn.textContent = preset.label;
        btn.addEventListener('click', () => {
            patternInput.value = preset.pattern;
            setFlags(preset.flags);
            testInput.value = preset.sample;
            update();
        });
        presetBar.appendChild(btn);
    });

    patternInput.addEventListener('input', update);
    testInput.addEventListener('input', update);
    flagBoxes.forEach((cb) => cb.addEventListener('change', update));

    const initial = PRESETS[0];
    patternInput.value = initial.pattern;
    setFlags(initial.flags);
    testInput.value = initial.sample;
    update();
}