// Code snippet box with line numbers, light syntax colouring and one click copy for YIELD MATRIX.
// Code is only ever written with textContent, so snippet text is never parsed as HTML.

const KEYWORDS = {
  js: ['const', 'let', 'function', 'return', 'if', 'else', 'for', 'of', 'new', 'throw', 'export'],
  py: ['def', 'return', 'import', 'from', 'if', 'else', 'for', 'in', 'raise', 'not', 'and', 'or'],
  sol: ['function', 'returns', 'return', 'uint256', 'internal', 'external', 'public', 'pure', 'view', 'require', 'if', 'memory'],
};
const LINE_COMMENT = { js: '//', py: '#', sol: '//' };

// Splits one line into { type, text } tokens. Joining every text gives back the line unchanged.
export function tokenizeLine(line, lang = 'js') {
  const keywords = new Set(KEYWORDS[lang] ?? []);
  const comment = LINE_COMMENT[lang] ?? '//';
  const tokens = [];
  const push = (type, text) => {
    const last = tokens[tokens.length - 1];
    if (last && last.type === type && type === 'plain') last.text += text;
    else tokens.push({ type, text });
  };
  const pattern = /("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(\b\d[\d_]*(?:\.\d+)?(?:e-?\d+)?\b)|([A-Za-z_$][\w$]*)|(\s+)|(.)/g;
  const source = String(line ?? '');
  let match;
  while ((match = pattern.exec(source)) !== null) {
    const [text, str, num, word] = match;
    // A comment runs to the end of the line. Markers inside strings never get here,
    // because the whole string is matched as one token first.
    if (source.startsWith(comment, match.index)) {
      push('comment', source.slice(match.index));
      break;
    }
    if (str) push('string', text);
    else if (num) push('number', text);
    else if (word) push(keywords.has(word) ? 'keyword' : 'plain', text);
    else push('plain', text);
  }
  return tokens;
}

export class DefiYieldMatrixCodeBlockWidget {
  constructor({
    clipboard = globalThis.navigator?.clipboard,
    fallbackCopy = null,
    onFeedback = () => {},
    resetMs = 2000,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
  } = {}) {
    this.clipboard = clipboard;
    this.fallbackCopy = fallbackCopy;
    this.onFeedback = onFeedback;
    this.resetMs = resetMs;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.copied = false;
    this.timer = null;
  }

  // Turns snippet text into numbered lines. Windows line endings are normalised and one trailing
  // newline is dropped, so a snippet that ends in "\n" does not get an empty last line.
  formatLineNumbers(text) {
    const source = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    if (!source) return [];
    const lines = source.split('\n');
    const width = String(lines.length).length;
    return lines.map((line, index) => ({ number: index + 1, label: String(index + 1).padStart(width, ' '), text: line }));
  }

  // Tries the async Clipboard API first and the fallback (old execCommand path) second.
  async copySnippet(codeText) {
    const text = String(codeText ?? '');
    if (!text.trim()) return { ok: false, method: null, reason: 'empty' };
    let result = { ok: false, method: null, reason: 'unavailable' };
    if (typeof this.clipboard?.writeText === 'function') {
      try {
        await this.clipboard.writeText(text);
        result = { ok: true, method: 'clipboard' };
      } catch {
        result = { ok: false, method: null, reason: 'denied' };
      }
    }
    if (!result.ok && typeof this.fallbackCopy === 'function') {
      try {
        if (this.fallbackCopy(text)) result = { ok: true, method: 'fallback' };
      } catch {
        // The fallback can throw in locked down browsers. Keep the earlier reason.
      }
    }
    if (result.ok) this.triggerCopyFeedback();
    return result;
  }

  // Shows "Copied" for resetMs, then goes back to idle. Copying again restarts the timer.
  triggerCopyFeedback() {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.copied = true;
    this.onFeedback(true);
    this.timer = this.setTimer(() => {
      this.copied = false;
      this.timer = null;
      this.onFeedback(false);
    }, this.resetMs);
    return this.copied;
  }
}

// Old school copy for pages where the Clipboard API is missing or blocked.
function execCommandCopy(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  area.style.inset = '0 auto auto 0';
  document.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } finally {
    area.remove();
  }
  return ok;
}

if (typeof document !== 'undefined') {
  const status = document.getElementById('copy-status');

  document.querySelectorAll('[data-snippet]').forEach((block) => {
    const code = block.querySelector('code');
    const button = block.querySelector('.copy');
    const label = button.querySelector('.copy-text');
    const name = block.dataset.snippet;
    const raw = code.textContent;

    const widget = new DefiYieldMatrixCodeBlockWidget({
      fallbackCopy: execCommandCopy,
      onFeedback: (copied) => {
        block.classList.toggle('is-copied', copied);
        label.textContent = copied ? 'Copied' : 'Copy';
      },
    });

    // Rebuild the code as numbered lines. Numbers come from a data attribute shown with CSS,
    // so selecting the code by hand never picks them up. Lines stay inline and are joined
    // with real newlines, which keeps the pre text identical to the original snippet.
    const lines = widget.formatLineNumbers(raw);
    code.style.setProperty('--gutter', `${String(lines.length).length + 1}ch`);
    code.replaceChildren(...lines.map((line, index) => {
      const row = document.createElement('span');
      row.className = 'line';
      row.dataset.n = line.label;
      tokenizeLine(line.text, code.dataset.lang).forEach((token) => {
        const part = document.createElement('span');
        part.className = `tok-${token.type}`;
        part.textContent = token.text;
        row.append(part);
      });
      return index < lines.length - 1 ? [row, '\n'] : [row];
    }).flat());

    button.addEventListener('click', async () => {
      const result = await widget.copySnippet(raw.replace(/\n$/, ''));
      button.focus();
      status.textContent = result.ok
        ? `Copied the ${name} snippet (${lines.length} lines).`
        : 'Copy did not work here. Select the code and press Ctrl+C or Cmd+C instead.';
    });
  });
}
