function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&')
        .replaceAll('<', '<')
        .replaceAll('>', '>')
        .replaceAll('"', '"')
        .replaceAll("'", ''');
}

export class VirtualMuseum3dTokenAnalyzer {
    tokenize(text = '') {
        const str = String(text);
        if (!str) return [];
        return str.match(/[A-Za-z0-9]+|[^\sA-Za-z0-9]|\s+/g) || [];
    }

    estimateTokens(text = '') {
        const str = String(text);
        if (!str.trim()) return 0;

        const rawChunks = this.tokenize(str);
        let count = 0;
        for (const chunk of rawChunks) {
            if (/^\s+$/.test(chunk)) continue;
            if (/^[A-Za-z0-9]+$/.test(chunk)) {
                count += Math.max(1, Math.ceil(chunk.length / 4));
            } else {
                count += 1;
            }
        }
        return count;
    }

    getWordCount(text = '') {
        const trimmed = String(text).trim();
        if (!trimmed) return 0;
        return trimmed.split(/\s+/).length;
    }

    calculateByteSize(text = '') {
        return new TextEncoder().encode(String(text)).length;
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const inputEl = document.getElementById('token-input');
        const tokensEl = document.getElementById('metric-tokens');
        const wordsEl = document.getElementById('metric-words');
        const charsEl = document.getElementById('metric-chars');
        const bytesEl = document.getElementById('metric-bytes');
        const tokensCardEl = document.getElementById('tokens-card');
        const limitSelectEl = document.getElementById('context-limit');
        const thresholdBannerEl = document.getElementById('threshold-banner');
        const pillsEl = document.getElementById('token-pills');

        if (!inputEl || !tokensEl || !pillsEl) return;

        const analyzer = new VirtualMuseum3dTokenAnalyzer();

        function render() {
            const text = inputEl.value;
            const tokens = analyzer.estimateTokens(text);
            const words = analyzer.getWordCount(text);
            const chars = text.length;
            const bytes = analyzer.calculateByteSize(text);
            const limit = Math.max(1, Number(limitSelectEl?.value || 512));

            tokensEl.textContent = tokens.toLocaleString();
            if (wordsEl) wordsEl.textContent = words.toLocaleString();
            if (charsEl) charsEl.textContent = chars.toLocaleString();
            if (bytesEl) bytesEl.textContent = bytes.toLocaleString();

            const ratio = tokens / limit;
            let statusClass = 'is-safe';
            let statusText = `Healthy budget: ${tokens} / ${limit} tokens (${Math.round(ratio * 100)}%)`;

            if (ratio >= 1) {
                statusClass = 'is-danger';
                statusText = `Limit exceeded: ${tokens} / ${limit} tokens (${Math.round(ratio * 100)}%)`;
            } else if (ratio >= 0.75) {
                statusClass = 'is-warning';
                statusText = `Approaching limit: ${tokens} / ${limit} tokens (${Math.round(ratio * 100)}%)`;
            }

            if (tokensCardEl) {
                tokensCardEl.className = `metric-card ${statusClass}`;
            }
            if (thresholdBannerEl) {
                thresholdBannerEl.className = `threshold-banner ${statusClass}`;
                thresholdBannerEl.textContent = statusText;
            }

            const chunks = analyzer.tokenize(text).filter((c) => !/^\s+$/.test(c));
            pillsEl.innerHTML = chunks.length
                ? chunks
                    .slice(0, 250)
                    .map((tok, idx) => `<span class="token-badge alt-${idx % 4}">${escapeHtml(tok)}</span>`)
                    .join('')
                : '<span class="token-empty">Type or paste exhibit narration text above to inspect tokens.</span>';
        }

        inputEl.addEventListener('input', render);
        limitSelectEl?.addEventListener('change', render);
        render();
    });
}