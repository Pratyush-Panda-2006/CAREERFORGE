/**
 * Aetheria Studio - code snippet box with line numbers, light highlighting and one-click copy.
 * AgencyStudioCodeBlockWidget has no DOM code of its own: the clipboard, the fallback copy and
 * the timers are passed in, so it runs in Node tests. The page renders every token with
 * textContent, so code is never parsed as HTML.
 */

// One regex per token kind. Each language lists them in priority order. Comments are single line.
const RULES = {
  css: [
    ['comment', /\/\*.*?\*\//],
    ['keyword', /@[a-z-]+/],
    ['property', /--?[a-z][\w-]*(?=\s*:)|[a-z-]+(?=\s*:)/],
    ['string', /"[^"]*"|'[^']*'/],
    ['number', /#[0-9a-fA-F]{3,8}\b|-?\d*\.?\d+(?:px|rem|em|ms|s|%|deg)?/],
  ],
  js: [
    ['comment', /\/\/.*/],
    ['string', /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/],
    ['keyword', /\b(?:const|let|var|function|return|if|else|for|of|in|new|continue|break|await|async|class|export|import|from)\b/],
    ['number', /\b\d+(?:\.\d+)?\b/],
  ],
  html: [
    ['comment', /<!--.*?-->/],
    ['tag', /<\/?[a-zA-Z][\w-]*|\/?>/],
    ['attr', /\s[a-zA-Z-:]+(?==)/],
    ['string', /"[^"]*"|'[^']*'/],
  ],
};

export const LANGUAGES = { css: 'CSS', js: 'JavaScript', html: 'HTML' };

const PATTERNS = Object.fromEntries(Object.entries(RULES).map(([lang, rules]) => [
  lang,
  new RegExp(rules.map(([kind, re]) => `(?<${kind}>${re.source})`).join('|'), 'g'),
]));

// Splits one line into { text, kind } parts. Joining the parts always gives back the line.
export function highlight(line, language) {
  const text = String(line ?? '');
  const pattern = PATTERNS[language];
  if (!pattern) return text ? [{ text, kind: null }] : [];
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    if (!match[0]) continue;
    if (match.index > end) parts.push({ text: text.slice(end, match.index), kind: null });
    const kind = Object.keys(match.groups).find((name) => match.groups[name] !== undefined);
    parts.push({ text: match[0], kind });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end), kind: null });
  return parts;
}

// Copies through a hidden textarea for browsers without the async Clipboard API (or without permission).
export function textareaCopy(text, doc = globalThis.document) {
  if (!doc?.body || typeof doc.execCommand !== 'function') return false;
  const previous = doc.activeElement;
  const area = doc.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0;';
  doc.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = doc.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  previous?.focus?.({ preventScroll: true });
  return ok;
}

export class AgencyStudioCodeBlockWidget {
  constructor({
    clipboard = globalThis.navigator?.clipboard,
    fallbackCopy = textareaCopy,
    onFeedback = null,
    resetMs = 1800,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
  } = {}) {
    this.clipboard = clipboard;
    this.fallbackCopy = fallbackCopy;
    this.onFeedback = onFeedback;
    this.resetMs = resetMs;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.timer = null;
    this.state = 'idle';
  }

  // Copies the code exactly as written (line endings made \n, no line numbers).
  // Tries the Clipboard API first, then the textarea fallback. Returns { ok, method }.
  async copySnippet(codeText) {
    const text = String(codeText ?? '').replace(/\r\n?/g, '\n');
    let method = null;
    if (typeof this.clipboard?.writeText === 'function') {
      try {
        await this.clipboard.writeText(text);
        method = 'clipboard';
      } catch {
        // Permission denied or not a secure context; try the fallback below.
      }
    }
    if (!method && this.fallbackCopy?.(text)) method = 'fallback';
    this.triggerCopyFeedback(Boolean(method));
    return { ok: Boolean(method), method };
  }

  // [{ number, gutter, text }], with gutter numbers padded to the widest one.
  // A trailing newline ends the last line instead of adding an empty one.
  formatLineNumbers(text) {
    const lines = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
    const width = String(lines.length).length;
    return lines.map((line, index) => ({ number: index + 1, gutter: String(index + 1).padStart(width, ' '), text: line }));
  }

  // Shows "Copied" (or the failure hint) and goes back to idle after resetMs. Calling it again restarts the timer.
  triggerCopyFeedback(ok = true) {
    this.clearTimer(this.timer);
    this.state = ok ? 'copied' : 'failed';
    const message = ok ? 'Copied' : 'Copy blocked. Select the code and press Ctrl+C (Cmd+C on Mac).';
    this.onFeedback?.({ state: this.state, message });
    this.timer = this.setTimer(() => {
      this.state = 'idle';
      this.timer = null;
      this.onFeedback?.({ state: 'idle', message: '' });
    }, this.resetMs);
    return message;
  }
}

function renderCard(card, status) {
  const code = card.querySelector('code');
  const button = card.querySelector('.copy-btn');
  const label = button.querySelector('.copy-label');
  const language = card.dataset.lang;
  const name = card.dataset.name;
  // The raw snippet is the text already in the <code> element, so the page still shows code without JS.
  // The newlines that only separate it from the <code> tags are not part of the snippet.
  const raw = code.textContent.replace(/^\n/, '').replace(/\n$/, '');

  const widget = new AgencyStudioCodeBlockWidget({
    onFeedback: ({ state, message }) => {
      card.dataset.state = state;
      label.textContent = state === 'copied' ? 'Copied' : state === 'failed' ? 'Retry' : 'Copy';
      card.querySelector('.copy-tip').textContent = state === 'failed' ? 'Copy blocked' : 'Copied!';
      if (state !== 'idle') {
        status.textContent = state === 'copied' ? `${name} copied to the clipboard.` : message;
        status.dataset.owner = name;
      } else if (status.dataset.owner === name) {
        // Clearing on idle lets the same message be announced again on the next copy.
        status.textContent = '';
      }
    },
  });

  code.replaceChildren(...widget.formatLineNumbers(raw).map(({ gutter, text }) => {
    const row = document.createElement('span');
    row.className = 'code-line';
    const num = document.createElement('span');
    num.className = 'gutter';
    num.setAttribute('aria-hidden', 'true');
    num.textContent = gutter;
    const body = document.createElement('span');
    body.className = 'code-text';
    for (const part of highlight(text, language)) {
      const span = document.createElement('span');
      if (part.kind) span.className = `tok-${part.kind}`;
      span.textContent = part.text;
      body.append(span);
    }
    row.append(num, body, '\n');
    return row;
  }));

  card.querySelector('.lang-pill').textContent = LANGUAGES[language] ?? language;
  card.querySelector('.line-count').textContent = `${widget.formatLineNumbers(raw).length} lines`;
  button.addEventListener('click', () => widget.copySnippet(raw));
}

if (typeof document !== 'undefined') {
  const start = () => {
    const status = document.getElementById('copyStatus');
    document.querySelectorAll('.code-card').forEach((card) => renderCard(card, status));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}
