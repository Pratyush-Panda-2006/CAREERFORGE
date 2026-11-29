function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&')
        .replaceAll('<', '<')
        .replaceAll('>', '>')
        .replaceAll('"', '"')
        .replaceAll("'", ''');
}

export class VirtualMuseum3dTokenAnalyzer {
    constructor(warningThreshold = 64, dangerThreshold = 128) {
        this.warningThreshold = warningThreshold;
        this.dangerThreshold = dangerThreshold;
    }

    tokenize(text = '') {
        const input = String(text);
        if (!input) return [];

        const rawChunks = input.match(/\s+|[A-Za-z0-9]+|[^\sA-Za-z0-9]/g) || [];
        const tokens = [];

        for (const chunk of rawChunks) {
            if (/^\s+$/.test(chunk)) {
                continue;
            }
            if (/^[A-Za-z0-9]+$/.test(chunk) && chunk.length > 5) {
                for (let i = 0; i < chunk.length; i += 4) {
                    tokens.push(chunk.slice(i, i + 4));
                }
            } else {
                tokens.push(chunk);
            }
        }

        return tokens;
    }

    estimateTokens(text = '') {
        return this.tokenize(text).length;
    }

    getWordCount(text = '') {
        const trimmed = String(text).trim();
        if (!trimmed) return 0;
        return trimmed.split(/\s+/).length;
    }

    calculateByteSize(text = '') {
        return new TextEncoder().encode(String(text)).length;
    }

    getThresholdStatus(tokenCount) {
        if (tokenCount >= this.dangerThreshold) return 'danger';
        if (tokenCount >= this.warningThreshold) return 'warning';
        return 'normal';
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const editorEl = document.getElementById('token-editor');
        const tokensEl = document.getElementById('metric-tokens');
        const wordsEl = document.getElementById('metric-words');
        const charsEl = document.getElementById('metric-chars');
        const bytesEl = document.getElementById('metric-bytes');
        const tokenCardEl = document.getElementById('token-metric-card');
        const thresholdBadgeEl = document.getElementById('threshold-badge');
        const pillContainerEl = document.getElementById('token-pill-view');

        if (!editorEl || !pillContainerEl) return;

        const analyzer = new VirtualMuseum3dTokenAnalyzer(64, 128);

        function render() {
            const text = editorEl.value;
            const tokens = analyzer.tokenize(text);
            const tokenCount = analyzer.estimateTokens(text);
            const wordCount = analyzer.getWordCount(text);
            const charCount = text.length;
            const byteCount = analyzer.calculateByteSize(text);
            const status = analyzer.getThresholdStatus(tokenCount);

            if (tokensEl) tokensEl.textContent = String(tokenCount);
            if (wordsEl) wordsEl.textContent = String(wordCount);
            if (charsEl) charsEl.textContent = String(charCount);
            if (bytesEl) bytesEl.textContent = `${byteCount} B`;

            if (tokenCardEl) {
                tokenCardEl.dataset.status = status;
            }
            if (thresholdBadgeEl) {
                thresholdBadgeEl.dataset.status = status;
                thresholdBadgeEl.textContent =
                    status === 'danger'
                        ? 'Limit Exceeded (128+)'
                        : status === 'warning'
                            ? 'Approaching Limit (64+)'
                            : 'Within Budget';
            }

            if (tokens.length === 0) {
                pillContainerEl.innerHTML = '<p class="empty-tokens">Start typing museum audio-guide text to inspect tokens.</p>';
                return;
            }

            pillContainerEl.innerHTML = tokens
                .map(
                    (tok, idx) =>
                        `<span class="token-pill token-pill--alt-${idx % 4}">${escapeHtml(tok)}</span>`
                )
                .join('');
        }

        editorEl.addEventListener('input', render);
        render();
    });
}