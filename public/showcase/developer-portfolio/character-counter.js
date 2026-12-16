export class DeveloperPortfolioCharCounter {
  constructor(maxChars = 160) {
    this.maxChars = maxChars;
    this.lastText = '';
  }

  analyzeText(text = '') {
    this.lastText = String(text);
    const chars = this.lastText.length;
    const trimmed = this.lastText.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const lines = this.lastText ? this.lastText.split(/\r?\n/).length : 0;
    return { chars, words, lines };
  }

  getRemaining(maxChars = this.maxChars) {
    return maxChars - this.lastText.length;
  }

  getStatusLevel(maxChars = this.maxChars) {
    const ratio = this.lastText.length / Math.max(1, maxChars);
    if (ratio > 1) return 'exceeded';
    if (ratio >= 0.8) return 'approaching';
    return 'safe';
  }
}

if (typeof document !== 'undefined') {
  const counter = new DeveloperPortfolioCharCounter(160);
  const inputEl = document.getElementById('cc-input');
  const barEl = document.getElementById('cc-bar');
  const statusEl = document.getElementById('cc-status');

  const update = () => {
    const stats = counter.analyzeText(inputEl.value);
    const rem = counter.getRemaining(160);
    const level = counter.getStatusLevel(160);
    document.getElementById('cc-chars').textContent = String(stats.chars);
    document.getElementById('cc-words').textContent = String(stats.words);
    document.getElementById('cc-lines').textContent = String(stats.lines);
    document.getElementById('cc-rem').textContent = String(rem);
    const pct = Math.min(100, Math.round((stats.chars / 160) * 100));
    barEl.style.width = `${pct}%`;
    barEl.className = `bar ${level === 'exceeded' ? 'err' : level === 'approaching' ? 'warn' : ''}`;
    statusEl.textContent = level.toUpperCase();
  };

  inputEl?.addEventListener('input', update);
  document.getElementById('cc-clear')?.addEventListener('click', () => {
    inputEl.value = '';
    update();
  });
  update();
}
