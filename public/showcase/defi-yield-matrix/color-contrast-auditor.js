function normalizeHex(hex = '') {
    const clean = String(hex).trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
        return clean
            .split('')
            .map((ch) => ch + ch)
            .join('');
    }
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
        return clean;
    }
    throw new Error(`Invalid hex color: "${hex}"`);
}

function linearizeChannel(channel8Bit) {
    const srgb = channel8Bit / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

export class DefiYieldMatrixContrastAuditor {
    getLuminance(hex) {
        const full = normalizeHex(hex);
        const r = parseInt(full.slice(0, 2), 16);
        const g = parseInt(full.slice(2, 4), 16);
        const b = parseInt(full.slice(4, 6), 16);

        return (
            0.2126 * linearizeChannel(r) +
            0.7152 * linearizeChannel(g) +
            0.0722 * linearizeChannel(b)
        );
    }

    calculateRatio(fgHex, bgHex) {
        const l1 = this.getLuminance(fgHex);
        const l2 = this.getLuminance(bgHex);
        const lighter = Math.max(l1, l2);
        const darker = Math.min(l1, l2);
        return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
    }

    evaluateWcagCompliance(ratio) {
        const r = Number(ratio);
        return {
            ratio: r,
            aaNormal: r >= 4.5,
            aaaNormal: r >= 7.0,
            aaLarge: r >= 3.0,
            aaaLarge: r >= 4.5,
            grade: r >= 7.0 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3.0 ? 'AA Large' : 'Fail',
        };
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const fgPicker = document.getElementById('fg-picker');
        const fgHexIn = document.getElementById('fg-hex');
        const bgPicker = document.getElementById('bg-picker');
        const bgHexIn = document.getElementById('bg-hex');
        const swapBtn = document.getElementById('swap-colors-btn');
        const ratioEl = document.getElementById('contrast-ratio-value');
        const gaugeBarEl = document.getElementById('contrast-gauge-bar');
        const gradeEl = document.getElementById('overall-grade-chip');
        const previewEl = document.getElementById('contrast-preview');
        const aaNormalEl = document.getElementById('tag-aa-normal');
        const aaaNormalEl = document.getElementById('tag-aaa-normal');
        const aaLargeEl = document.getElementById('tag-aa-large');
        const aaaLargeEl = document.getElementById('tag-aaa-large');

        if (!fgPicker || !bgPicker || !previewEl || !ratioEl) return;

        const auditor = new DefiYieldMatrixContrastAuditor();

        function updateTag(el, passed, label) {
            if (!el) return;
            el.className = `compliance-chip ${passed ? 'is-pass' : 'is-fail'}`;
            el.textContent = `${label}: ${passed ? 'PASS' : 'FAIL'}`;
        }

        function render() {
            try {
                const fg = `#${normalizeHex(fgHexIn.value)}`;
                const bg = `#${normalizeHex(bgHexIn.value)}`;
                fgPicker.value = fg;
                bgPicker.value = bg;

                const ratio = auditor.calculateRatio(fg, bg);
                const evalRes = auditor.evaluateWcagCompliance(ratio);

                ratioEl.textContent = `${ratio.toFixed(2)}:1`;
                if (gaugeBarEl) {
                    const pct = Math.min(100, Math.round((ratio / 21) * 100));
                    gaugeBarEl.style.width = `${pct}%`;
                    gaugeBarEl.className = `gauge-fill ${evalRes.aaaNormal ? 'is-aaa' : evalRes.aaNormal ? 'is-aa' : 'is-fail'
                        }`;
                }

                if (gradeEl) {
                    gradeEl.textContent = evalRes.grade;
                    gradeEl.className = `grade-chip ${evalRes.aaNormal ? 'is-pass' : evalRes.aaLarge ? 'is-partial' : 'is-fail'
                        }`;
                }

                previewEl.style.color = fg;
                previewEl.style.backgroundColor = bg;

                updateTag(aaNormalEl, evalRes.aaNormal, 'AA Normal (4.5:1)');
                updateTag(aaaNormalEl, evalRes.aaaNormal, 'AAA Normal (7.0:1)');
                updateTag(aaLargeEl, evalRes.aaLarge, 'AA Large (3.0:1)');
                updateTag(aaaLargeEl, evalRes.aaaLarge, 'AAA Large (4.5:1)');
            } catch {
                ratioEl.textContent = 'Invalid Hex';
            }
        }

        fgPicker.addEventListener('input', () => {
            fgHexIn.value = fgPicker.value;
            render();
        });
        bgPicker.addEventListener('input', () => {
            bgHexIn.value = bgPicker.value;
            render();
        });
        fgHexIn.addEventListener('input', render);
        bgHexIn.addEventListener('input', render);

        swapBtn?.addEventListener('click', () => {
            const prevFg = fgHexIn.value;
            fgHexIn.value = bgHexIn.value;
            bgHexIn.value = prevFg;
            render();
        });

        render();
    });
}