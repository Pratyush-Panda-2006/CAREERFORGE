// Code snippet box with one-click copy for Lumière Bistro. The widget class holds the
// copy logic and the feedback timer. Clipboard, fallback and timers can be passed in,
// so it runs in tests without a browser.

const JS_KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'class', 'const', 'continue', 'default', 'else', 'export',
  'false', 'for', 'from', 'function', 'if', 'import', 'in', 'let', 'new', 'null', 'of', 'return',
  'switch', 'this', 'throw', 'true', 'try', 'catch', 'undefined', 'var', 'while',
]);

const JS_TOKENS = /(\/\/.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;
const JSON_TOKENS = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|\b(true|false|null)\b/g;

// Splits one line into tokens for colouring. Joining every token's text gives the line back.
export function highlightLine(line, language = 'javascript') {
  const tokens = [];
  let last = 0;
  const plain = (end) => {
    if (end > last) tokens.push({ type: null, text: line.slice(last, end) });
  };
  const push = (type, text, at) => {
    plain(at);
    tokens.push({ type, text });
    last = at + text.length;
  };

  if (language === 'json') {
    for (const match of line.matchAll(JSON_TOKENS)) {
      const [, string, colon, number, literal] = match;
      if (string) push(colon ? 'key' : 'string', string, match.index);
      else if (number) push('number', number, match.index);
      else push('keyword', literal, match.index);
    }
  } else {
    for (const match of line.matchAll(JS_TOKENS)) {
      const [text, comment, string, number, word] = match;
      if (comment) push('comment', comment, match.index);
      else if (string) push('string', string, match.index);
      else if (number) push('number', number, match.index);
      else if (JS_KEYWORDS.has(word)) push('keyword', word, match.index);
      else if (/^\s*\(/.test(line.slice(match.index + text.length))) push('function', word, match.index);
    }
  }
  plain(line.length);
  return tokens;
}

// Copies through a hidden textarea for browsers or pages where the Clipboard API is missing
// or blocked. Puts focus back where it was afterwards.
export function legacyCopy(text, doc = globalThis.document) {
  if (!doc?.body || typeof doc.execCommand !== 'function') return false;
  const active = doc.activeElement;
  const area = doc.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '-9999px';
  doc.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = doc.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  active?.focus?.();
  return ok;
}

export class CulinaryBistroCodeBlockWidget {
  constructor({
    code = '',
    language = 'javascript',
    clipboard = globalThis.navigator?.clipboard,
    fallbackCopy = legacyCopy,
    onFeedback = () => {},
    feedbackMs = 2000,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
  } = {}) {
    this.code = String(code);
    this.language = language;
    this.clipboard = clipboard;
    this.fallbackCopy = fallbackCopy;
    this.onFeedback = onFeedback;
    this.feedbackMs = feedbackMs;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.copied = false;
    this.timer = null;
  }

  // Turns raw text into numbered lines. Windows line endings are folded and a single
  // trailing newline is dropped so the gutter does not end on an empty number.
  formatLineNumbers(text = this.code) {
    const lines = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
    return lines.map((line, i) => ({ number: i + 1, text: line }));
  }

  // Copies the exact snippet text (never the line numbers). Tries the Clipboard API first,
  // then the textarea fallback. Resolves to { ok, method }.
  async copySnippet(codeText = this.code) {
    const text = String(codeText ?? '');
    if (!text) {
      this.onFeedback('failed');
      return { ok: false, method: null };
    }
    if (typeof this.clipboard?.writeText === 'function') {
      try {
        await this.clipboard.writeText(text);
        this.triggerCopyFeedback();
        return { ok: true, method: 'clipboard' };
      } catch {
        // Permission denied or not a secure page. Try the fallback below.
      }
    }
    if (this.fallbackCopy(text)) {
      this.triggerCopyFeedback();
      return { ok: true, method: 'fallback' };
    }
    this.onFeedback('failed');
    return { ok: false, method: null };
  }

  // Shows the copied state and resets it after feedbackMs. A second copy restarts the timer.
  triggerCopyFeedback() {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.copied = true;
    this.onFeedback('copied');
    this.timer = this.setTimer(() => {
      this.copied = false;
      this.timer = null;
      this.onFeedback('idle');
    }, this.feedbackMs);
    return this.copied;
  }
}

function renderCode(doc, codeEl, widget) {
  const lines = widget.formatLineNumbers();
  codeEl.replaceChildren(...lines.map(({ number, text }) => {
    const row = doc.createElement('span');
    row.className = 'line';
    row.dataset.line = String(number);
    for (const token of highlightLine(text, widget.language)) {
      if (!token.type) {
        row.append(token.text);
        continue;
      }
      const span = doc.createElement('span');
      span.className = `tok-${token.type}`;
      span.textContent = token.text;
      row.append(span);
    }
    // Keeps empty lines one row tall. The newline also makes selected text paste as lines.
    row.append('\n');
    return row;
  }));
  codeEl.closest('.code-block').style.setProperty('--gutter', `${String(lines.length).length + 1}ch`);
}

function selectCode(doc, codeEl) {
  const range = doc.createRange();
  range.selectNodeContents(codeEl);
  const selection = doc.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

export function mountCodeBlocks(doc) {
  const status = doc.getElementById('copy-status');
  const announce = (message) => {
    // Clearing first makes a repeat message announce again.
    status.textContent = '';
    setTimeout(() => { status.textContent = message; }, 50);
  };

  return [...doc.querySelectorAll('.code-block')].map((block) => {
    const source = block.querySelector('template.code-source');
    const codeEl = block.querySelector('code');
    const button = block.querySelector('.copy-btn');
    const label = button.querySelector('.copy-label');
    const name = block.dataset.name;

    const widget = new CulinaryBistroCodeBlockWidget({
      code: source.content.textContent.replace(/^\n/, ''),
      language: block.dataset.language,
      onFeedback(state) {
        block.dataset.state = state;
        label.textContent = state === 'copied' ? 'Copied' : 'Copy';
        if (state === 'copied') announce(`Copied the ${name} snippet to the clipboard.`);
        if (state === 'idle') status.textContent = '';
        if (state === 'failed') {
          selectCode(doc, codeEl);
          announce('Could not copy automatically. The code is selected, press Ctrl+C or Command+C to copy it.');
        }
      },
    });
    renderCode(doc, codeEl, widget);
    button.addEventListener('click', () => widget.copySnippet());
    return widget;
  });
}

if (typeof document !== 'undefined') {
  mountCodeBlocks(document);
}
