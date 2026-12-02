// Vortex Arena code snippets: line numbers, light syntax colouring and a one-click copy button.
// GamingEsportsHubCodeBlockWidget has no DOM code so it can be tested in Node; the page wiring is at the bottom.

const KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'else', 'export',
  'extends', 'for', 'from', 'function', 'if', 'import', 'in', 'let', 'new', 'of', 'return', 'switch',
  'throw', 'try', 'typeof', 'var', 'while',
]);
const LITERALS = new Set(['true', 'false', 'null', 'undefined']);

// Groups: 1 comment, 2 string, 3 number, 4 word. Anything between matches is plain text.
const TOKEN_PATTERN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b0[xX][\da-fA-F]+\b|\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;

export function normalizeCode(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
}

// Splits code into typed tokens. Joining every token's text gives back the input unchanged.
export function tokenize(code, language = 'js') {
  const text = normalizeCode(code);
  const json = language === 'json';
  const tokens = [];
  const push = (type, value) => {
    if (!value) return;
    const previous = tokens[tokens.length - 1];
    if (previous && previous.type === type && type === 'plain') previous.text += value;
    else tokens.push({ type, text: value });
  };
  let last = 0;
  for (const match of text.matchAll(TOKEN_PATTERN)) {
    const [whole, comment, string, number, word] = match;
    const after = text.slice(match.index + whole.length);
    push('plain', text.slice(last, match.index));
    if (comment) push(json ? 'plain' : 'comment', whole);
    else if (string) push(json && /^\s*:/.test(after) ? 'key' : 'string', whole);
    else if (number) push('number', whole);
    else if (LITERALS.has(word)) push('literal', whole);
    else if (!json && KEYWORDS.has(word)) push('keyword', whole);
    else if (!json && /^\s*\(/.test(after)) push('function', whole);
    else push('plain', whole);
    last = match.index + whole.length;
  }
  push('plain', text.slice(last));
  return tokens;
}

// Turns a flat token list into one token list per line, so each line can sit next to its number.
export function splitTokenLines(tokens) {
  const lines = [[]];
  for (const token of tokens) {
    token.text.split('\n').forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ type: token.type, text: part });
    });
  }
  return lines;
}

export class GamingEsportsHubCodeBlockWidget {
  constructor({
    clipboard = globalThis.navigator?.clipboard,
    fallbackCopy = null,
    announce = () => {},
    onFeedback = () => {},
    feedbackMs = 2000,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
  } = {}) {
    this.clipboard = clipboard;
    this.fallbackCopy = fallbackCopy;
    this.announce = announce;
    this.onFeedback = onFeedback;
    this.feedbackMs = feedbackMs;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.copied = false;
    this.lastCopied = '';
    this.timer = null;
  }

  // One entry per line, numbered from 1. A single trailing newline does not count as an extra line.
  formatLineNumbers(text) {
    const code = normalizeCode(text);
    if (code === '') return [];
    return code.split('\n').map((line, index) => ({ number: index + 1, text: line }));
  }

  // Tries the async Clipboard API first, then the fallback (a hidden textarea on the page).
  async copySnippet(codeText) {
    const code = normalizeCode(codeText);
    if (!code.trim()) {
      this.announce('Nothing to copy in this snippet.');
      return false;
    }
    let copied = false;
    if (typeof this.clipboard?.writeText === 'function') {
      try {
        await this.clipboard.writeText(code);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied && typeof this.fallbackCopy === 'function') {
      try {
        copied = this.fallbackCopy(code) === true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      const message = 'Copy was blocked by the browser. The code is selected, press Ctrl+C (Cmd+C on Mac) to copy it.';
      this.onFeedback({ copied: false, failed: true, message });
      this.announce(message);
      return false;
    }
    this.lastCopied = code;
    this.triggerCopyFeedback();
    return true;
  }

  // Shows "Copied" for feedbackMs. Copying again restarts the timer instead of stacking another one.
  triggerCopyFeedback() {
    const count = this.formatLineNumbers(this.lastCopied).length;
    const message = count ? `Copied ${count} ${count === 1 ? 'line' : 'lines'} to the clipboard.` : 'Copied to the clipboard.';
    this.copied = true;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = this.setTimer(() => {
      this.copied = false;
      this.timer = null;
      this.onFeedback({ copied: false, failed: false, message: '' });
    }, this.feedbackMs);
    this.onFeedback({ copied: true, failed: false, message });
    this.announce(message);
    return message;
  }
}

function legacyCopy(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.className = 'copy-buffer';
  document.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

function renderLines(codeEl, text, language, widget) {
  const tokenLines = splitTokenLines(tokenize(text, language));
  const rows = widget.formatLineNumbers(text).map(({ number }, index) => {
    const row = document.createElement('span');
    row.className = 'line';
    const gutter = document.createElement('span');
    gutter.className = 'ln';
    gutter.setAttribute('aria-hidden', 'true');
    gutter.textContent = String(number);
    const content = document.createElement('span');
    content.className = 'lc';
    for (const token of tokenLines[index] ?? []) {
      if (token.type === 'plain') {
        content.append(token.text);
      } else {
        const span = document.createElement('span');
        span.className = `tok-${token.type}`;
        span.textContent = token.text;
        content.append(span);
      }
    }
    row.append(gutter, content);
    return row;
  });
  codeEl.replaceChildren(...rows);
  codeEl.closest('pre')?.style.setProperty('--digits', String(String(rows.length).length));
}

function selectCode(codeEl) {
  const range = document.createRange();
  range.selectNodeContents(codeEl);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

function mount() {
  const status = document.getElementById('copy-status');
  // Clearing first makes screen readers repeat the message when the same snippet is copied twice.
  const announce = (message) => {
    if (!status) return;
    status.textContent = '';
    setTimeout(() => { status.textContent = message; }, 60);
  };

  document.querySelectorAll('[data-code-block]').forEach((block) => {
    const codeEl = block.querySelector('pre > code');
    const button = block.querySelector('.copy-btn');
    const label = button?.querySelector('.copy-label');
    if (!codeEl || !button || !label) return;
    const source = normalizeCode(codeEl.textContent);

    const widget = new GamingEsportsHubCodeBlockWidget({
      fallbackCopy: legacyCopy,
      announce,
      onFeedback: ({ copied, failed }) => {
        block.dataset.copied = copied ? 'true' : 'false';
        block.dataset.failed = failed ? 'true' : 'false';
        label.textContent = copied ? 'Copied' : 'Copy';
        if (failed) selectCode(codeEl);
      },
    });
    renderLines(codeEl, source, block.dataset.language || 'js', widget);

    button.addEventListener('click', async () => {
      await widget.copySnippet(source);
      // The textarea fallback steals focus, so hand it back to the button.
      if (document.activeElement !== button) button.focus({ preventScroll: true });
    });
  });
}

if (typeof document !== 'undefined') mount();
