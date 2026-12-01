// DevCraft snippet box: code blocks with a language pill, line numbers, light syntax colouring
// and a copy button. The class only handles copying and the feedback state, so it runs in Node too.

export const FEEDBACK_MS = 2000;
export const LANGUAGE_NAMES = { rust: 'Rust', go: 'Go', yaml: 'YAML' };

const KEYWORDS = {
  rust: ['as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'else', 'enum', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut', 'pub', 'ref', 'return', 'self', 'Self', 'static', 'struct', 'trait', 'type', 'unsafe', 'use', 'where', 'while'],
  go: ['break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else', 'for', 'func', 'go', 'if', 'import', 'interface', 'map', 'nil', 'package', 'range', 'return', 'select', 'struct', 'switch', 'type', 'var'],
  yaml: ['true', 'false', 'null'],
};
const COMMENT_MARKER = { rust: '//', go: '//', yaml: '#' };

// Splits one line into {type, text} tokens. Types: keyword, string, number, comment, key, plain.
// Joining every token's text gives back the line unchanged.
export function tokenizeLine(line, language) {
  const source = String(line ?? '');
  const keywords = new Set(KEYWORDS[language] ?? []);
  const marker = COMMENT_MARKER[language];
  const tokens = [];
  const push = (type, text) => {
    const last = tokens[tokens.length - 1];
    if (last && last.type === type) last.text += text;
    else tokens.push({ type, text });
  };

  let i = 0;
  if (language === 'yaml') {
    const key = /^(\s*(?:-\s+)?)([\w.-]+)(?=:(?:\s|$))/.exec(source);
    if (key) {
      if (key[1]) push('plain', key[1]);
      push('key', key[2]);
      i = key[0].length;
    }
  }

  while (i < source.length) {
    const rest = source.slice(i);
    // In YAML a # only starts a comment at the line start or after a space (not inside a URL).
    if (marker && rest.startsWith(marker) && (language !== 'yaml' || i === 0 || /\s/.test(source[i - 1]))) {
      push('comment', rest);
      break;
    }
    let match = /^"(?:[^"\\]|\\.)*"?/.exec(rest);
    if (match) push('string', match[0]);
    else if ((match = /^\d[\d_]*(?:\.\d+)?/.exec(rest))) push('number', match[0]);
    else if ((match = /^[A-Za-z_]\w*/.exec(rest))) push(keywords.has(match[0]) ? 'keyword' : 'plain', match[0]);
    else {
      match = [rest[0]];
      push('plain', rest[0]);
    }
    i += match[0].length;
  }
  return tokens;
}

// Fallback for browsers without the async Clipboard API (or plain http pages): a hidden
// textarea plus execCommand('copy'). Focus goes back to where it was afterwards.
export function legacyCopy(text, doc = globalThis.document) {
  if (!doc?.body || typeof doc.execCommand !== 'function') return false;
  const area = doc.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
  const previous = doc.activeElement;
  doc.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = doc.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  previous?.focus?.();
  return Boolean(ok);
}

export class DeveloperPortfolioCodeBlockWidget {
  constructor({
    label = 'snippet',
    clipboard = globalThis.navigator?.clipboard,
    fallbackCopy = legacyCopy,
    onFeedback = null,
    feedbackMs = FEEDBACK_MS,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
  } = {}) {
    this.label = label;
    this.clipboard = clipboard;
    this.fallbackCopy = fallbackCopy;
    this.onFeedback = onFeedback;
    this.feedbackMs = feedbackMs;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.state = 'idle';
    this.timer = null;
  }

  // Tries the Clipboard API first, then the execCommand fallback. Resolves to true or false.
  async copySnippet(codeText) {
    const text = String(codeText ?? '');
    if (!text.trim()) {
      this.triggerCopyFeedback(false, 'There is no code to copy.');
      return false;
    }
    let ok = false;
    if (typeof this.clipboard?.writeText === 'function') {
      try {
        await this.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok && typeof this.fallbackCopy === 'function') {
      try {
        ok = Boolean(this.fallbackCopy(text));
      } catch {
        ok = false;
      }
    }
    this.triggerCopyFeedback(ok);
    return ok;
  }

  // One entry per line: { number, text }. Windows line endings are normalised and a single
  // trailing newline does not count as an extra empty line.
  formatLineNumbers(text) {
    const normalised = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    if (!normalised) return [];
    return normalised.split('\n').map((line, index) => ({ number: index + 1, text: line }));
  }

  // Sets the "copied" (or "failed") state and drops back to "idle" after feedbackMs.
  // Calling it again while the message is up restarts the timer instead of stacking them.
  triggerCopyFeedback(ok = true, message) {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.state = ok ? 'copied' : 'failed';
    const text = message ?? (ok
      ? `Copied ${this.label} to the clipboard.`
      : `Could not copy ${this.label}. Select the code and press Ctrl+C instead.`);
    this.onFeedback?.(this.state, text);
    this.timer = this.setTimer(() => {
      this.timer = null;
      this.state = 'idle';
      this.onFeedback?.('idle', '');
    }, this.feedbackMs);
    return this.state;
  }
}

const BUTTON_TEXT = { idle: 'Copy', copied: 'Copied', failed: 'Copy failed' };

if (typeof document !== 'undefined') {
  const status = document.getElementById('copy-status');

  document.querySelectorAll('[data-code-block]').forEach((block) => {
    const language = block.dataset.language;
    const file = block.dataset.file;
    const source = block.querySelector('code');
    const raw = source.textContent;
    const button = block.querySelector('.cb-copy');
    const buttonText = button.querySelector('.cb-copy-text');

    const widget = new DeveloperPortfolioCodeBlockWidget({
      label: file,
      onFeedback(state, message) {
        block.dataset.state = state;
        buttonText.textContent = BUTTON_TEXT[state];
        if (state === 'idle') {
          // Only clear the message if another block has not taken it over since.
          if (status.dataset.owner === file) status.textContent = '';
          return;
        }
        // Empty first and refill on the next frame so a second copy of the same block
        // is announced again instead of being skipped as "no change".
        status.dataset.owner = file;
        status.textContent = '';
        requestAnimationFrame(() => { status.textContent = message; });
      },
    });

    const lines = widget.formatLineNumbers(raw);
    const gutter = block.querySelector('.cb-gutter');
    gutter.textContent = lines.map((line) => line.number).join('\n');
    source.replaceChildren(...lines.flatMap((line, index) => {
      const row = document.createElement('span');
      row.className = 'cb-line';
      for (const token of tokenizeLine(line.text, language)) {
        if (token.type === 'plain') {
          row.append(token.text);
        } else {
          const span = document.createElement('span');
          span.className = `tok-${token.type}`;
          span.textContent = token.text;
          row.append(span);
        }
      }
      return index < lines.length - 1 ? [row, '\n'] : [row];
    }));
    block.querySelector('.cb-lang').textContent = LANGUAGE_NAMES[language] ?? language;
    block.querySelector('.cb-count').textContent = `${lines.length} line${lines.length === 1 ? '' : 's'}`;

    button.addEventListener('click', () => widget.copySnippet(raw));
  });
}
