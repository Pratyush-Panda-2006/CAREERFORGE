/**
 * Freight Flow - code snippet box with line numbers, light syntax colouring
 * and one-click copy. The code is always written with textContent, never as HTML.
 */

const KEYWORDS = {
  javascript: ['const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'of', 'in', 'while', 'new', 'class', 'export', 'import', 'from', 'async', 'await', 'typeof'],
  sql: ['select', 'from', 'where', 'and', 'or', 'not', 'as', 'join', 'on', 'group', 'by', 'order', 'having', 'limit', 'desc', 'asc', 'interval', 'is', 'null', 'insert', 'into', 'values', 'update', 'set'],
  json: [],
};

const LITERALS = {
  javascript: ['true', 'false', 'null', 'undefined', 'NaN'],
  json: ['true', 'false', 'null'],
  sql: ['true', 'false'],
};

const words = (list) => (list.length ? `\\b(?:${list.join('|')})\\b` : '(?!)');

// One regex per language. Order matters: comments and strings win over what is inside them.
function patternFor(language) {
  if (!KEYWORDS[language]) return null;
  const parts = [];
  if (language === 'javascript') parts.push('(?<comment>\\/\\/.*|\\/\\*.*?\\*\\/)');
  if (language === 'sql') parts.push('(?<comment>--.*)');
  if (language === 'json') parts.push('(?<key>"(?:\\\\.|[^"\\\\])*"(?=\\s*:))');
  const strings = ['"(?:\\\\.|[^"\\\\])*"', "'(?:\\\\.|[^'\\\\])*'"];
  if (language === 'javascript') strings.push('`(?:\\\\.|[^`\\\\])*`');
  parts.push(
    `(?<string>${strings.join('|')})`,
    `(?<literal>${words(LITERALS[language])})`,
    `(?<keyword>${words(KEYWORDS[language])})`,
  );
  // A number must stand on its own, so the 2 in RR-2 or v1.2 is left alone.
  parts.push('(?<number>(?<![\\w.-])-?\\d+(?:\\.\\d+)?\\b)');
  // SQL keywords are written in any case (SELECT, select).
  return new RegExp(parts.join('|'), language === 'sql' ? 'gi' : 'g');
}

// Splits one line into [{ text, kind }] parts. Joining every text gives back the exact line.
export function tokenize(line, language = 'text') {
  const source = String(line ?? '');
  const pattern = patternFor(language);
  if (!pattern || !source) return source ? [{ text: source, kind: null }] : [];
  const parts = [];
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    if (!match[0]) continue;
    if (match.index > last) parts.push({ text: source.slice(last, match.index), kind: null });
    const kind = Object.keys(match.groups).find((name) => match.groups[name] !== undefined);
    parts.push({ text: match[0], kind });
    last = match.index + match[0].length;
  }
  if (last < source.length) parts.push({ text: source.slice(last), kind: null });
  return parts;
}

function legacyCopy(text) {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

export class SupplyChainLogisticsCodeBlockWidget {
  constructor({
    code = '',
    language = 'text',
    clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null,
    fallbackCopy = legacyCopy,
    feedbackMs = 1800,
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancel = (id) => clearTimeout(id),
    onFeedback = () => {},
  } = {}) {
    this.code = String(code);
    this.language = String(language).toLowerCase();
    this.clipboard = clipboard;
    this.fallbackCopy = fallbackCopy;
    this.feedbackMs = feedbackMs;
    this.schedule = schedule;
    this.cancel = cancel;
    this.onFeedback = onFeedback;
    this.copied = false;
    this.timer = null;
  }

  // Normalises line endings and drops one trailing newline so no empty last line is numbered.
  formatLineNumbers(text) {
    if (typeof text !== 'string' || text === '') return [];
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
    return lines.map((line, index) => ({ number: index + 1, text: line }));
  }

  // Tries the Clipboard API first, then the old execCommand route. Resolves true when the text was copied.
  async copySnippet(codeText = this.code) {
    if (typeof codeText !== 'string' || codeText === '') return false;
    let ok = false;
    if (this.clipboard && typeof this.clipboard.writeText === 'function') {
      try {
        await this.clipboard.writeText(codeText);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok && typeof this.fallbackCopy === 'function') ok = Boolean(this.fallbackCopy(codeText));
    if (ok) this.triggerCopyFeedback();
    else this.onFeedback('failed', 'Copy is blocked here. The code is selected, press Ctrl+C to copy it.');
    return ok;
  }

  // Shows the copied state, then clears it. Copying again restarts the timer.
  triggerCopyFeedback() {
    if (this.timer !== null) this.cancel(this.timer);
    this.copied = true;
    this.onFeedback('copied', 'Copied to clipboard');
    this.timer = this.schedule(() => {
      this.copied = false;
      this.timer = null;
      this.onFeedback('idle', '');
    }, this.feedbackMs);
  }
}

function renderCode(codeEl, lines, language) {
  const doc = codeEl.ownerDocument;
  const rows = lines.map(({ number, text }) => {
    const row = doc.createElement('span');
    row.className = 'code-line';
    const gutter = doc.createElement('span');
    gutter.className = 'line-no';
    gutter.setAttribute('aria-hidden', 'true');
    gutter.dataset.n = String(number);
    const content = doc.createElement('span');
    content.className = 'line-text';
    for (const part of tokenize(text, language)) {
      if (!part.kind) {
        content.append(part.text);
        continue;
      }
      const token = doc.createElement('span');
      token.className = `tok-${part.kind}`;
      token.textContent = part.text;
      content.append(token);
    }
    row.append(gutter, content);
    return row;
  });
  codeEl.replaceChildren(...rows);
}

function selectCode(codeEl) {
  const selection = codeEl.ownerDocument.getSelection();
  if (!selection) return;
  const range = codeEl.ownerDocument.createRange();
  range.selectNodeContents(codeEl);
  selection.removeAllRanges();
  selection.addRange(range);
}

function initCodeBlocks() {
  document.querySelectorAll('[data-code-block]').forEach((card) => {
    const codeEl = card.querySelector('code');
    const button = card.querySelector('.copy-btn');
    const label = card.querySelector('.copy-label');
    const tip = card.querySelector('.copy-tip');
    const language = card.dataset.language || 'text';
    const code = codeEl.textContent;

    const widget = new SupplyChainLogisticsCodeBlockWidget({
      code,
      language,
      onFeedback: (state, message) => {
        card.dataset.copyState = state;
        label.textContent = state === 'copied' ? 'Copied' : 'Copy';
        tip.textContent = message;
        if (state === 'failed') selectCode(codeEl);
      },
    });

    const lines = widget.formatLineNumbers(code);
    renderCode(codeEl, lines, widget.language);
    codeEl.parentElement.style.setProperty('--gutter', `${String(lines.length).length}ch`);
    card.querySelector('[data-line-count]').textContent = `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`;
    button.addEventListener('click', () => widget.copySnippet());
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initCodeBlocks);
  else initCodeBlocks();
}
