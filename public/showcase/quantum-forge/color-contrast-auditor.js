export function normalizeHex(hex) {
    let clean = String(hex || '').trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
        clean = clean
            .split('')
            .map((ch) => ch + ch)
            .join('');
    }
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
        throw new Error(`Invalid hex color "${hex}". Expected #RGB or #RRGGBB.`);
    }
    return `#${clean.toUpperCase()}`;
}

export class QuantumForgeContrastAuditor {
    getLuminance(hex) {
        const normalized = normalizeHex(hex).slice(1);
        const r = parseInt(normalized.slice(0, 2), 16) / 255;
        const g = parseInt(normalized.slice(2, 4), 16) / 255;
        const b = parseInt(normalized.slice(4, 6), 16) / 255;

        const toLinear = (channel) =>
            channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);

        return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    }

    calculateRatio(fgHex, bgHex) {
        const lum1 = this.getLuminance(fgHex);
        const lum2 = this.getLuminance(bgHex);
        const lighter = Math.max(lum1, lum2);
        const darker = Math.min(lum1, lum2);
        return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
    }

    evaluateWcagCompliance(ratio) {
        const numericRatio = Number(ratio);
        return {
            ratio: numericRatio,
            aaNormal: numericRatio >= 4.5,
            aaLarge: numericRatio >= 3.0,
            aaaNormal: numericRatio >= 7.0,
            aaaLarge: numericRatio >= 4.5,
        };
    }

    auditPaletteMatrix(palette) {
        if (!Array.isArray(palette) || palette.length === 0) {
            throw new TypeError('Palette must be a non-empty array of hex colors.');
        }
        const normalized = palette.map((hex) => normalizeHex(hex));
        return normalized.map((fg) =>
            normalized.map((bg) => {
                const ratio = this.calculateRatio(fg, bg);
                const compliance = this.evaluateWcagCompliance(ratio);
                const tier = compliance.aaaNormal
                    ? 'AAA'
                    : compliance.aaNormal
                        ? 'AA'
                        : compliance.aaLarge
                            ? 'AA+'
                            : 'FAIL';
                return { fg, bg, ratio, compliance, tier };
            })
        );
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const fgPickerEl = document.getElementById('fg-picker');
        const bgPickerEl = document.getElementById('bg-picker');
        const fgHexEl = document.getElementById('fg-hex');
        const bgHexEl = document.getElementById('bg-hex');
        const swapBtn = document.getElementById('swap-colors-btn');
        const ratioDisplayEl = document.getElementById('contrast-ratio-value');
        const ratioGaugeTrackEl = document.getElementById('ratio-gauge-track');
        const ratioGaugeFillEl = document.getElementById('ratio-gauge-fill');
        const previewFrameEl = document.getElementById('preview-frame');
        const errorEl = document.getElementById('contrast-error');
        const matrixEl = document.getElementById('contrast-matrix');
        const swatchFormEl = document.getElementById('add-swatch-form');
        const newSwatchInputEl = document.getElementById('new-swatch-hex');

        const badges = {
            aaNormal: document.getElementById('badge-aa-normal'),
            aaLarge: document.getElementById('badge-aa-large'),
            aaaNormal: document.getElementById('badge-aaa-normal'),
            aaaLarge: document.getElementById('badge-aaa-large'),
        };

        if (!fgPickerEl || !bgPickerEl || !previewFrameEl) return;

        const auditor = new QuantumForgeContrastAuditor();
        const palette = ['#0F172A', '#1E1B4B', '#38BDF8', '#A855F7', '#E2E8F0'];

        function updateBadge(el, passed, label) {
            if (!el) return;
            el.classList.toggle('is-pass', passed);
            el.classList.toggle('is-fail', !passed);
            el.textContent = `${label}: ${passed ? 'PASS' : 'FAIL'}`;
        }

        function render(fgHex, bgHex) {
            try {
                const fg = normalizeHex(fgHex);
                const bg = normalizeHex(bgHex);
                const ratio = auditor.calculateRatio(fg, bg);
                const compliance = auditor.evaluateWcagCompliance(ratio);

                if (errorEl) errorEl.textContent = '';
                if (fgPickerEl) fgPickerEl.value = fg;
                if (bgPickerEl) bgPickerEl.value = bg;
                if (fgHexEl) fgHexEl.value = fg;
                if (bgHexEl) bgHexEl.value = bg;

                previewFrameEl.style.color = fg;
                previewFrameEl.style.backgroundColor = bg;

                if (ratioDisplayEl) ratioDisplayEl.textContent = `${ratio.toFixed(2)}:1`;
                if (ratioGaugeTrackEl) ratioGaugeTrackEl.setAttribute('aria-valuenow', String(ratio));
                if (ratioGaugeFillEl) {
                    const pct = Math.min(100, Math.round((ratio / 21) * 100));
                    ratioGaugeFillEl.style.width = `${pct}%`;
                    ratioGaugeFillEl.dataset.tier =
                        compliance.aaaNormal ? 'aaa' : compliance.aaNormal ? 'aa' : 'fail';
                }

                updateBadge(badges.aaNormal, compliance.aaNormal, 'AA Normal (4.5:1)');
                updateBadge(badges.aaLarge, compliance.aaLarge, 'AA Large (3.0:1)');
                updateBadge(badges.aaaNormal, compliance.aaaNormal, 'AAA Normal (7.0:1)');
                updateBadge(badges.aaaLarge, compliance.aaaLarge, 'AAA Large (4.5:1)');
            } catch (err) {
                if (errorEl) errorEl.textContent = err.message;
            }
        }

        function createSwatchHeader(hex) {
            const th = document.createElement('th');
            th.scope = 'col';
            const pill = document.createElement('span');
            pill.className = 'swatch-pill';
            const dot = document.createElement('span');
            dot.className = 'swatch-dot';
            dot.style.backgroundColor = hex;
            pill.append(dot, document.createTextNode(hex));
            th.append(pill);
            return th;
        }

        function renderMatrix() {
            if (!matrixEl) return;
            const matrix = auditor.auditPaletteMatrix(palette);
            const thead = document.createElement('thead');
            const headRow = document.createElement('tr');
            const corner = document.createElement('th');
            corner.textContent = 'FG \\ BG';
            headRow.append(corner, ...palette.map(createSwatchHeader));
            thead.append(headRow);

            const tbody = document.createElement('tbody');
            matrix.forEach((row, rowIdx) => {
                const tr = document.createElement('tr');
                const rowHeader = createSwatchHeader(palette[rowIdx]);
                rowHeader.scope = 'row';
                tr.append(rowHeader);

                row.forEach((cell) => {
                    const td = document.createElement('td');
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'matrix-cell-btn';
                    btn.style.color = cell.fg;
                    btn.style.backgroundColor = cell.bg;
                    btn.setAttribute('aria-label', `Foreground ${cell.fg} on background ${cell.bg}, ratio ${cell.ratio}:1 (${cell.tier})`);

                    const ratioSpan = document.createElement('span');
                    ratioSpan.textContent = `${cell.ratio.toFixed(1)}:1`;

                    const tierSpan = document.createElement('span');
                    tierSpan.className = 'matrix-tier';
                    tierSpan.textContent = cell.tier;

                    btn.append(ratioSpan, tierSpan);
                    btn.addEventListener('click', () => render(cell.fg, cell.bg));
                    td.append(btn);
                    tr.append(td);
                });

                tbody.append(tr);
            });

            matrixEl.replaceChildren(thead, tbody);
        }

        fgPickerEl.addEventListener('input', () => render(fgPickerEl.value, bgPickerEl.value));
        bgPickerEl.addEventListener('input', () => render(fgPickerEl.value, bgPickerEl.value));

        fgHexEl?.addEventListener('input', () => {
            if (/^#?[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(fgHexEl.value.trim())) {
                render(fgHexEl.value, bgPickerEl.value);
            }
        });
        fgHexEl?.addEventListener('change', () => render(fgHexEl.value, bgPickerEl.value));

        bgHexEl?.addEventListener('input', () => {
            if (/^#?[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(bgHexEl.value.trim())) {
                render(fgPickerEl.value, bgHexEl.value);
            }
        });
        bgHexEl?.addEventListener('change', () => render(fgPickerEl.value, bgHexEl.value));

        swapBtn?.addEventListener('click', () => {
            render(bgPickerEl.value, fgPickerEl.value);
        });

        swatchFormEl?.addEventListener('submit', (event) => {
            event.preventDefault();
            try {
                const hex = normalizeHex(newSwatchInputEl?.value);
                if (!palette.includes(hex)) {
                    palette.push(hex);
                    renderMatrix();
                }
                if (errorEl) errorEl.textContent = '';
                if (newSwatchInputEl) newSwatchInputEl.value = '';
            } catch (err) {
                if (errorEl) errorEl.textContent = err.message;
            }
        });

        render(fgPickerEl.value, bgPickerEl.value);
        renderMatrix();
    });
}
