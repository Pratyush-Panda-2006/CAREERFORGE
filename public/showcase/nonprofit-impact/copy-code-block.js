// Code snippet box with one-click copy for TerraInitia (Nonprofit Impact).
// NonprofitImpactCodeBlockWidget holds the copy logic and the "Copied" timer without any DOM
// code. The clipboard, the fallback copier and the timers are passed in, so tests can run it
// in plain Node.

const PY_KEYWORDS = new Set([
  'and', 'as', 'class', 'def', 'elif', 'else', 'except', 'False', 'for', 'from', 'if', 'import',
  'in', 'is', 'lambda', 'None', 'not', 'or', 'pass', 'raise', 'return', 'True', 'try', 'while',
  'with', 'yield',
]);
const PY_BUILTINS = new Set(['dict', 'float', 'int', 'len', 'list', 'print', 'round', 'str', 'tuple']);

// Python: comment | string (with r/b/f/u prefix) | number | name.
const PY_PATTERN = /(#.*$)|([rRbBfFuU]{0,2}"(?:[^"\\]|\\.)*"|[rRbBfFuU]{0,2}'(?:[^'\\]|\\.)*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)/g;
// JSON: string (a key when a colon follows) | number | literal.
const JSON_PATTERN = /("(?:[^"\\]|\\.)*")(?=\s*:)|("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;

// Splits one line of code into { kind, text } pieces for colouring. kind is null for plain text.
// Joining every piece's text always gives the original line back.
export function tokenizeLine(line, language = 'python') {
  const source = String(line ?? '');
  const pieces = [];
  let cursor = 0;
  const add = (kind, text, start) => {
    if (start > cursor) pieces.push({ kind: null, text: source.slice(cursor, start) });
    pieces.push({ kind, text });
    cursor = start + text.length;
  };

  if (language === 'json') {
    for (const m of source.matchAll(JSON_PATTERN)) {
      const [text, key, str, num] = m;
      add(key ? 'key' : str ? 'string' : num ? 'number' : 'literal', text, m.index);
    }
  } else {
    let previousWord = '';
    for (const m of source.matchAll(PY_PATTERN)) {
      const [text, comment, str, num, word] = m;
      if (comment) add('comment', text, m.index);
      else if (str) add('string', text, m.index);
      else if (num) add('number', text, m.index);
      else if (PY_KEYWORDS.has(word)) add('keyword', text, m.index);
      else if (previousWord === 'def') add('function', text, m.index);
      else if (PY_BUILTINS.has(word)) add('builtin', text, m.index);
      previousWord = word || '';
    }
  }
  if (cursor < source.length) pieces.push({ kind: null, text: source.slice(cursor) });
  return pieces;
}

// Fallback copy through an off-screen textarea and execCommand('copy'), for pages where the
// Clipboard API is missing or blocked (plain http, old browsers). Focus goes back afterwards.
export function copyWithTextarea(text, doc = globalThis.document) {
  if (!doc?.body || typeof doc.execCommand !== 'function') return false;
  const previousFocus = doc.activeElement;
  const area = doc.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('tabindex', '-1');
  area.setAttribute('aria-hidden', 'true');
  Object.assign(area.style, { position: 'fixed', top: '0', left: '-10000px', opacity: '0' });
  doc.body.append(area);
  area.select();
  let copied = false;
  try {
    copied = Boolean(doc.execCommand('copy'));
  } catch {
    copied = false;
  } finally {
    area.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
  return copied;
}

export class NonprofitImpactCodeBlockWidget {
  constructor({
    code = '',
    language = 'python',
    clipboard = globalThis.navigator?.clipboard,
    fallbackCopy = copyWithTextarea,
    onStateChange = () => {},
    resetAfterMs = 2000,
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancel = (id) => clearTimeout(id),
  } = {}) {
    this.code = String(code);
    this.language = language;
    this.clipboard = clipboard;
    this.fallbackCopy = fallbackCopy;
    this.onStateChange = onStateChange;
    this.resetAfterMs = resetAfterMs;
    this.schedule = schedule;
    this.cancel = cancel;
    this.state = 'idle';
    this.resetTimer = null;
  }

  setState(state) {
    this.state = state;
    this.onStateChange(state);
  }

  // Splits text into numbered lines: [{ number, text }]. Windows and old Mac line endings
  // become \n, and one trailing newline is dropped so the gutter does not end on a blank row.
  formatLineNumbers(text = this.code) {
    const normalised = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    return normalised.split('\n').map((line, index) => ({ number: index + 1, text: line }));
  }

  // Copies the snippet text exactly as written. Tries navigator.clipboard first and the textarea
  // fallback second. Resolves to { copied, via } where via is 'clipboard', 'fallback' or null.
  async copySnippet(codeText = this.code) {
    const text = String(codeText ?? '');
    if (text.trim() === '') {
      this.setState('failed');
      return { copied: false, via: null };
    }
    if (typeof this.clipboard?.writeText === 'function') {
      try {
        await this.clipboard.writeText(text);
        this.triggerCopyFeedback();
        return { copied: true, via: 'clipboard' };
      } catch {
        // Blocked by permissions or an insecure page: fall through to the textarea copy.
      }
    }
    if (this.fallbackCopy(text)) {
      this.triggerCopyFeedback();
      return { copied: true, via: 'fallback' };
    }
    this.setState('failed');
    return { copied: false, via: null };
  }

  // Switches to the "copied" state and back to "idle" after resetAfterMs. Copying again
  // before the reset restarts the timer instead of stacking a second one.
  triggerCopyFeedback() {
    if (this.resetTimer !== null) this.cancel(this.resetTimer);
    this.setState('copied');
    this.resetTimer = this.schedule(() => {
      this.resetTimer = null;
      this.setState('idle');
    }, this.resetAfterMs);
    return this.state;
  }
}

// Rebuilds the <code> element as one span per line. Everything goes in through textContent or
// text nodes, so the snippet is never parsed as HTML.
function renderLines(doc, codeEl, widget) {
  const lines = widget.formatLineNumbers();
  const rows = lines.map(({ number, text }) => {
    const row = doc.createElement('span');
    row.className = 'np-line';
    row.dataset.line = String(number);
    for (const piece of tokenizeLine(text, widget.language)) {
      if (piece.kind === null) {
        row.append(doc.createTextNode(piece.text));
      } else {
        const span = doc.createElement('span');
        span.className = `np-tok-${piece.kind}`;
        span.textContent = piece.text;
        row.append(span);
      }
    }
    row.append(doc.createTextNode('\n'));
    return row;
  });
  codeEl.replaceChildren(...rows);
  return lines.length;
}

function selectContents(doc, node) {
  const range = doc.createRange();
  range.selectNodeContents(node);
  const selection = doc.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

export function mountCodeBlocks(doc) {
  const status = doc.getElementById('np-copy-status');
  let announceTimer = null;
  const announce = (message) => {
    // Empty the region first so the same message is read out again on a repeat copy.
    clearTimeout(announceTimer);
    status.textContent = '';
    announceTimer = setTimeout(() => { status.textContent = message; }, 60);
  };

  return [...doc.querySelectorAll('.np-code-block')].map((block) => {
    const codeEl = block.querySelector('code');
    const button = block.querySelector('.np-copy-btn');
    const label = button.querySelector('.np-copy-text');
    const file = block.dataset.file;

    const widget = new NonprofitImpactCodeBlockWidget({
      code: codeEl.textContent,
      language: block.dataset.language,
      onStateChange(state) {
        block.dataset.state = state;
        label.textContent = state === 'copied' ? 'Copied' : 'Copy';
        if (state === 'copied') announce(`Copied ${file} to the clipboard.`);
        if (state === 'failed') {
          selectContents(doc, codeEl);
          announce(`Could not copy ${file} automatically. The code is now selected, press Ctrl+C (or Command+C) to copy it.`);
        }
      },
    });

    const lineCount = renderLines(doc, codeEl, widget);
    block.style.setProperty('--np-gutter', `${String(lineCount).length + 1}ch`);
    block.querySelector('[data-role="meta"]').textContent = `${lineCount} lines`;
    button.addEventListener('click', () => widget.copySnippet());
    return widget;
  });
}

if (typeof document !== 'undefined') {
  mountCodeBlocks(document);
}
