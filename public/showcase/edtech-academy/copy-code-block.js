// Synapse Academy lesson snippets: code boxes with a language pill, numbered lines, light syntax
// colouring and a one-click copy button. EdtechAcademyCodeBlockWidget handles copying and the
// "Copied" feedback only, with the clipboard and timers passed in, so it runs in Node for tests.

export const FEEDBACK_MS = 1800;
export const LANGUAGES = {
  bash: { name: 'Bash', comment: '#', keywords: ['if', 'then', 'else', 'fi', 'for', 'while', 'until', 'do', 'done', 'case', 'esac', 'function', 'set', 'export', 'local', 'return'] },
  python: { name: 'Python', comment: '#', keywords: ['and', 'as', 'def', 'elif', 'else', 'for', 'from', 'if', 'import', 'in', 'is', 'lambda', 'not', 'or', 'return', 'while', 'with', 'yield', 'None', 'True', 'False'] },
  c: { name: 'C', comment: '//', keywords: ['char', 'const', 'else', 'if', 'int', 'long', 'return', 'sizeof', 'static', 'struct', 'unsigned', 'void'] },
};

// Splits one line into { type, text } pieces: keyword, string, number, comment, flag (a bash
// --option), directive (a C #include/#define line) or plain. Joined back together, the pieces
// give the exact line, so colouring can never change what gets copied.
export function highlightLine(line, language) {
  const text = String(line ?? '');
  const spec = LANGUAGES[language];
  if (!spec) return text ? [{ type: 'plain', text }] : [];
  const keywords = new Set(spec.keywords);
  const parts = [];
  const add = (type, piece) => {
    const last = parts[parts.length - 1];
    if (last && last.type === type) last.text += piece;
    else parts.push({ type, text: piece });
  };

  if (language === 'c' && /^\s*#/.test(text)) return [{ type: 'directive', text }];

  let at = 0;
  while (at < text.length) {
    const rest = text.slice(at);
    // A bash/python # only opens a comment at the start or after a space (not inside $# or a URL).
    const commentStarts = rest.startsWith(spec.comment) && (spec.comment !== '#' || at === 0 || /\s/.test(text[at - 1]));
    if (commentStarts) {
      add('comment', rest);
      break;
    }
    const match = /^(?:"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)/.exec(rest)
      ?? (language === 'bash' && (at === 0 || /\s/.test(text[at - 1])) ? /^--?[A-Za-z][\w-]*/.exec(rest) : null)
      ?? /^\d+(?:\.\d+)?/.exec(rest)
      ?? /^[A-Za-z_]\w*/.exec(rest)
      ?? [rest[0]];
    const piece = match[0];
    let type = 'plain';
    if (piece[0] === '"' || piece[0] === "'") type = 'string';
    else if (piece[0] === '-' && piece.length > 1) type = 'flag';
    else if (/^\d/.test(piece)) type = 'number';
    else if (keywords.has(piece)) type = 'keyword';
    add(type, piece);
    at += piece.length;
  }
  return parts;
}

// Fallback for browsers or pages where navigator.clipboard is missing or refused: copy through
// a hidden, read-only textarea and execCommand('copy'), then hand focus back.
export function textareaCopy(text, doc = globalThis.document) {
  if (!doc?.body || typeof doc.execCommand !== 'function') return false;
  const box = doc.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', '');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
  const before = doc.activeElement;
  doc.body.append(box);
  box.select();
  let copied = false;
  try {
    copied = doc.execCommand('copy');
  } catch {
    copied = false;
  }
  box.remove();
  before?.focus?.();
  return Boolean(copied);
}

export class EdtechAcademyCodeBlockWidget {
  constructor({
    fileName = 'snippet',
    clipboard = globalThis.navigator?.clipboard,
    fallback = textareaCopy,
    onChange = null,
    feedbackMs = FEEDBACK_MS,
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancel = (id) => clearTimeout(id),
  } = {}) {
    this.fileName = fileName;
    this.clipboard = clipboard;
    this.fallback = fallback;
    this.onChange = onChange;
    this.feedbackMs = feedbackMs;
    this.schedule = schedule;
    this.cancel = cancel;
    this.state = 'idle';
    this.message = '';
    this.timer = null;
  }

  // Copies the raw snippet (never the line numbers). Resolves to 'clipboard' or 'fallback' for
  // the method that worked, or null when nothing could be copied.
  async copySnippet(codeText) {
    const text = String(codeText ?? '');
    if (!text.trim()) {
      this.triggerCopyFeedback(null, 'Nothing to copy in this box.');
      return null;
    }
    let method = null;
    if (typeof this.clipboard?.writeText === 'function') {
      try {
        await this.clipboard.writeText(text);
        method = 'clipboard';
      } catch {
        method = null;
      }
    }
    if (!method && typeof this.fallback === 'function') {
      try {
        if (this.fallback(text)) method = 'fallback';
      } catch {
        method = null;
      }
    }
    this.triggerCopyFeedback(method);
    return method;
  }

  // One { number, text } per line. CRLF and CR count as line breaks, and one trailing newline
  // does not add an empty last line. Empty input gives [].
  formatLineNumbers(text) {
    const source = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    if (source === '') return [];
    return source.split('\n').map((line, index) => ({ number: index + 1, text: line }));
  }

  // Shows "Copied" (or the failure note) and switches back to idle after feedbackMs. A second
  // copy while the note is up restarts the timer instead of stacking timers.
  triggerCopyFeedback(method = 'clipboard', message) {
    if (this.timer !== null) this.cancel(this.timer);
    this.state = method ? 'copied' : 'failed';
    this.message = message ?? (method
      ? `Copied ${this.fileName} to the clipboard.`
      : `Could not copy ${this.fileName}. Select the code and press Ctrl+C instead.`);
    this.onChange?.(this.state, this.message);
    this.timer = this.schedule(() => {
      this.timer = null;
      this.state = 'idle';
      this.message = '';
      this.onChange?.('idle', '');
    }, this.feedbackMs);
    return this.state;
  }
}

// ---- Page wiring (browser only) ----

const BUTTON_LABEL = { idle: 'Copy', copied: 'Copied', failed: 'Copy failed' };

if (typeof document !== 'undefined') {
  const live = document.getElementById('cc-live');

  document.querySelectorAll('[data-snippet]').forEach((box) => {
    const language = box.dataset.language;
    const fileName = box.dataset.file;
    const code = box.querySelector('code');
    const raw = code.textContent;
    const button = box.querySelector('.cc-copy');
    const label = button.querySelector('.cc-copy-label');

    const widget = new EdtechAcademyCodeBlockWidget({
      fileName,
      onChange(state, message) {
        box.dataset.state = state;
        label.textContent = BUTTON_LABEL[state];
        if (state === 'idle') {
          if (live.dataset.from === fileName) live.textContent = '';
          return;
        }
        // Clear first, then fill on the next frame, so copying the same box twice is read out twice.
        live.dataset.from = fileName;
        live.textContent = '';
        requestAnimationFrame(() => { live.textContent = message; });
      },
    });

    const lines = widget.formatLineNumbers(raw);
    code.replaceChildren(...lines.map((line, index) => {
      const row = document.createElement('span');
      row.className = 'cc-row';
      const number = document.createElement('span');
      number.className = 'cc-ln';
      number.setAttribute('aria-hidden', 'true');
      number.textContent = String(line.number);
      const source = document.createElement('span');
      source.className = 'cc-src';
      for (const part of highlightLine(line.text, language)) {
        if (part.type === 'plain') {
          source.append(part.text);
        } else {
          const span = document.createElement('span');
          span.className = `tok-${part.type}`;
          span.textContent = part.text;
          source.append(span);
        }
      }
      // The newline sits at the end of the row, so textContent keeps its line breaks without
      // adding a blank line between the rows.
      if (index < lines.length - 1) source.append('\n');
      row.append(number, source);
      return row;
    }));
    box.querySelector('.cc-lang').textContent = LANGUAGES[language]?.name ?? language;
    box.querySelector('.cc-lines').textContent = `${lines.length} lines`;
    button.addEventListener('click', () => widget.copySnippet(raw));
  });
}
