/**
 * TERRA-AGRI - live character, word and line counter with a limit indicator.
 *
 * The counting helpers are pure and exported so they run under `node --test`
 * without a browser. AgritechPrecisionFarmingCharCounter only touches the DOM when it is given a root
 * element.
 */

export const DEFAULT_MAX_CHARS = 280;
export const WARNING_RATIO = 0.8;
export const STATUS_LEVELS = Object.freeze(['safe', 'warning', 'exceeded']);

const segmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

/** Counts user-perceived characters, so an emoji or an accented letter counts once. */
export function countCharacters(text) {
  const value = String(text ?? '');
  if (value === '') return 0;
  if (segmenter) {
    let count = 0;
    for (const _ of segmenter.segment(value)) count += 1;
    return count;
  }
  return Array.from(value).length;
}

export function countWords(text) {
  const trimmed = String(text ?? '').trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/u).length;
}

/** Empty text has 0 lines; any other text has one more line than it has line breaks. */
export function countLines(text) {
  const value = String(text ?? '');
  return value === '' ? 0 : value.split(/\r\n|\r|\n/).length;
}

export function normalizeMax(maxChars, fallback = DEFAULT_MAX_CHARS) {
  const n = Number(maxChars);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** safe below the warning ratio, warning up to the limit, exceeded past it. */
export function statusFor(length, maxChars, warningRatio = WARNING_RATIO) {
  const max = normalizeMax(maxChars);
  if (length > max) return 'exceeded';
  if (length >= Math.ceil(max * warningRatio)) return 'warning';
  return 'safe';
}

export function describeStatus(level, remaining) {
  if (level === 'exceeded') {
    const over = Math.abs(remaining);
    return `Over the limit by ${over} character${over === 1 ? '' : 's'}`;
  }
  if (level === 'warning') return `Approaching the limit: ${remaining} left`;
  return `Within the limit: ${remaining} left`;
}

export class AgritechPrecisionFarmingCharCounter {
  constructor(root = null, options = {}) {
    this.root = root;
    this.maxChars = normalizeMax(options.maxChars ?? root?.getAttribute?.('data-cc-max'));
    this.warningRatio = options.warningRatio ?? WARNING_RATIO;
    this.clipboard = options.clipboard
      ?? (typeof navigator !== 'undefined' ? navigator.clipboard : undefined);
    this.stats = { characters: 0, words: 0, lines: 0 };
    this.lastAnnounced = null;
    this.handlers = [];
    if (root) {
      this.input = root.querySelector('[data-cc-input]');
      this.out = {
        characters: root.querySelector('[data-cc-count="characters"]'),
        words: root.querySelector('[data-cc-count="words"]'),
        lines: root.querySelector('[data-cc-count="lines"]'),
        remaining: root.querySelector('[data-cc-count="remaining"]')
      };
      this.bar = root.querySelector('[data-cc-bar]');
      this.meter = root.querySelector('[data-cc-meter]');
      this.statusEl = root.querySelector('[data-cc-status]');
      this.liveEl = root.querySelector('[data-cc-live]');
    }
  }

  /** Counts characters, words and lines, stores them and returns a copy. */
  analyzeText(text) {
    const value = String(text ?? '');
    this.stats = {
      characters: countCharacters(value),
      words: countWords(value),
      lines: countLines(value)
    };
    return { ...this.stats };
  }

  /** Characters left before the limit. Negative once the text is over it. */
  getRemaining(maxChars = this.maxChars) {
    return normalizeMax(maxChars, this.maxChars) - this.stats.characters;
  }

  /** 'safe', 'warning' or 'exceeded' for the last analysed text. */
  getStatusLevel() {
    return statusFor(this.stats.characters, this.maxChars, this.warningRatio);
  }

  update(text = this.input?.value ?? '') {
    this.analyzeText(text);
    this.render();
    return this.getStatusLevel();
  }

  render() {
    if (!this.root) return;
    const remaining = this.getRemaining();
    const level = this.getStatusLevel();
    const percent = Math.min(100, Math.round((this.stats.characters / this.maxChars) * 100));
    if (this.out.characters) this.out.characters.textContent = String(this.stats.characters);
    if (this.out.words) this.out.words.textContent = String(this.stats.words);
    if (this.out.lines) this.out.lines.textContent = String(this.stats.lines);
    if (this.out.remaining) this.out.remaining.textContent = String(remaining);
    this.root.setAttribute('data-cc-level', level);
    if (this.bar) this.bar.style.setProperty('--cc-fill', `${percent}%`);
    if (this.meter) {
      this.meter.setAttribute('aria-valuenow', String(Math.min(this.stats.characters, this.maxChars)));
      this.meter.setAttribute('aria-valuetext', `${this.stats.characters} of ${this.maxChars} characters`);
    }
    if (this.statusEl) this.statusEl.textContent = describeStatus(level, remaining);
    if (this.input) this.input.setAttribute('aria-invalid', String(level === 'exceeded'));
    // Screen readers hear a message when the level changes, not on every key press.
    if (this.liveEl && level !== this.lastAnnounced) {
      this.liveEl.textContent = this.lastAnnounced === null ? '' : describeStatus(level, remaining);
      this.lastAnnounced = level;
    }
  }

  async copy() {
    const text = this.input?.value ?? '';
    if (!text) return this.flash('Nothing to copy yet');
    try {
      if (!this.clipboard?.writeText) throw new Error('Clipboard API unavailable');
      await this.clipboard.writeText(text);
      return this.flash('Copied to clipboard');
    } catch {
      this.input?.select?.();
      return this.flash('Copy blocked: text selected, press Ctrl+C');
    }
  }

  clear() {
    if (this.input) {
      this.input.value = '';
      this.input.focus?.();
    }
    this.update('');
    return this.flash('Text cleared');
  }

  flash(message) {
    if (this.liveEl) this.liveEl.textContent = message;
    return message;
  }

  on(el, type, handler) {
    if (!el) return;
    el.addEventListener(type, handler);
    this.handlers.push(() => el.removeEventListener(type, handler));
  }

  bind() {
    if (!this.root) return this;
    this.on(this.input, 'input', () => this.update());
    this.on(this.root.querySelector('[data-cc-action="copy"]'), 'click', () => this.copy());
    this.on(this.root.querySelector('[data-cc-action="clear"]'), 'click', () => this.clear());
    this.update();
    return this;
  }

  destroy() {
    this.handlers.splice(0).forEach((off) => off());
  }
}

export function initCharCounters(doc = typeof document === 'undefined' ? null : document) {
  if (!doc) return [];
  return Array.from(doc.querySelectorAll('[data-char-counter]')).map((root) => new AgritechPrecisionFarmingCharCounter(root).bind());
}

if (typeof document !== 'undefined') {
  const boot = () => { window.__CC_INSTANCES__ = initCharCounters(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
