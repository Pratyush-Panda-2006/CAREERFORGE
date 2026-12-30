const DEFAULT_SAMPLE = 'Premiere Night: Sci-Fi anthology drops Friday 20:00 UTC in 4K HDR with Dolby Atmos audio! 🎬';

const TOKEN_REGEX = /[\p{L}\p{N}]+|[^\s\p{L}\p{N}]+|\s+/gu;

export class StreamingCinemaHubTokenAnalyzer {
  constructor(options = {}) {
    this.tokenLimit = options.tokenLimit || 128;
    this.warningThreshold = options.warningThreshold || 0.7;
    this.criticalThreshold = options.criticalThreshold || 0.9;
  }

  tokenize(text) {
    if (typeof text !== 'string' || text.length === 0) {
      return [];
    }

    const rawMatches = text.match(TOKEN_REGEX) || [];
    const tokens = [];

    for (const chunk of rawMatches) {
      if (/^\s+$/.test(chunk)) {
        continue;
      }

      if (/^[\p{L}\p{N}]+$/u.test(chunk)) {
        if (chunk.length <= 4) {
          tokens.push(chunk);
        } else {
          for (let i = 0; i < chunk.length; i += 4) {
            tokens.push(chunk.slice(i, i + 4));
          }
        }
      } else {
        for (const char of Array.from(chunk)) {
          tokens.push(char);
        }
      }
    }

    return tokens;
  }

  estimateTokens(text) {
    if (typeof text !== 'string' || text.length === 0) {
      return 0;
    }
    return this.tokenize(text).length;
  }

  getWordCount(text) {
    if (typeof text !== 'string') {
      return 0;
    }
    const trimmed = text.trim();
    if (!trimmed) {
      return 0;
    }
    return trimmed.split(/\s+/).filter(Boolean).length;
  }

  calculateByteSize(text) {
    if (typeof text !== 'string' || text.length === 0) {
      return 0;
    }
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(text).length;
    }
    return unescape(encodeURIComponent(text)).length;
  }

  getThresholdState(tokenCount) {
    const ratio = tokenCount / this.tokenLimit;
    if (ratio >= this.criticalThreshold) return 'critical';
    if (ratio >= this.warningThreshold) return 'warning';
    return 'safe';
  }

  analyze(text) {
    const tokens = this.tokenize(text);
    const tokenCount = tokens.length;
    return {
      tokens,
      tokenCount,
      wordCount: this.getWordCount(text),
      charCount: typeof text === 'string' ? text.length : 0,
      byteSize: this.calculateByteSize(text),
      threshold: this.getThresholdState(tokenCount)
    };
  }
}

if (typeof document !== 'undefined') {
  const analyzer = new StreamingCinemaHubTokenAnalyzer({ tokenLimit: 128 });

  const editor = document.getElementById('text-editor');
  const tokensMetric = document.getElementById('metric-tokens');
  const wordsMetric = document.getElementById('metric-words');
  const charsMetric = document.getElementById('metric-chars');
  const bytesMetric = document.getElementById('metric-bytes');
  const tokenCard = document.getElementById('token-metric-card');
  const thresholdBadge = document.getElementById('threshold-badge');
  const progressFill = document.getElementById('limit-progress-fill');
  const limitLabel = document.getElementById('limit-label');
  const limitSelect = document.getElementById('token-limit-select');
  const tokenView = document.getElementById('token-pill-view');
  const clearBtn = document.getElementById('clear-btn');
  const sampleBtn = document.getElementById('sample-btn');

  const THRESHOLD_COPY = {
    safe: 'Within Budget',
    warning: 'Approaching Limit',
    critical: 'Near / Over Limit'
  };

  const renderTokens = (tokens) => {
    tokenView.innerHTML = '';
    if (!tokens.length) {
      const empty = document.createElement('span');
      empty.className = 'token-empty';
      empty.textContent = 'Start typing cinema metadata, captions, or prompts to inspect individual tokens.';
      tokenView.appendChild(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    tokens.forEach((tok, idx) => {
      const pill = document.createElement('span');
      pill.className = `token-badge tone-${idx % 4}`;
      pill.textContent = tok;
      pill.title = `Token #${idx + 1}`;
      fragment.appendChild(pill);
    });
    tokenView.appendChild(fragment);
  };

  const update = () => {
    analyzer.tokenLimit = Number(limitSelect.value) || 128;
    const text = editor.value;
    const report = analyzer.analyze(text);

    tokensMetric.textContent = String(report.tokenCount);
    wordsMetric.textContent = String(report.wordCount);
    charsMetric.textContent = String(report.charCount);
    bytesMetric.textContent = String(report.byteSize);

    const pct = Math.min(100, Math.round((report.tokenCount / analyzer.tokenLimit) * 100));
    progressFill.style.width = `${pct}%`;
    limitLabel.textContent = `${report.tokenCount} / ${analyzer.tokenLimit} tokens (${pct}%)`;

    tokenCard.dataset.state = report.threshold;
    thresholdBadge.dataset.state = report.threshold;
    progressFill.dataset.state = report.threshold;
    thresholdBadge.textContent = THRESHOLD_COPY[report.threshold];

    renderTokens(report.tokens);
  };

  editor.addEventListener('input', update);
  limitSelect.addEventListener('change', update);
  clearBtn.addEventListener('click', () => {
    editor.value = '';
    update();
    editor.focus();
  });
  sampleBtn.addEventListener('click', () => {
    editor.value = DEFAULT_SAMPLE;
    update();
  });

  editor.value = DEFAULT_SAMPLE;
  update();
}