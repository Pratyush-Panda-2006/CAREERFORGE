// Code snippet box with line numbers, light syntax colouring and a copy button for
// ApexVault. All code is drawn with text nodes, never innerHTML, so a snippet can
// contain any characters safely. The widget class has no DOM code of its own.

// Each rule is tried at the current position. Sticky (y) regexes only match right there.
const RULES = {
  js: [
    ['comment', /\/\/[^\n]*|\/\*[\s\S]*?\*\//y],
    ['string', /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/y],
    ['number', /\d+(?:\.\d+)?(?:e[+-]?\d+)?/iy],
    ['keyword', /(?:const|let|var|function|return|if|else|for|while|of|in|new|class|export|import|from|async|await|throw|try|catch)(?![\w$])/y],
    ['literal', /(?:true|false|null|undefined|this)(?![\w$])/y],
    ['fn', /[A-Za-z_$][\w$]*(?=\s*\()/y],
  ],
  json: [
    ['key', /"(?:\\.|[^"\\\n])*"(?=\s*:)/y],
    ['string', /"(?:\\.|[^"\\\n])*"/y],
    ['number', /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/iy],
    ['literal', /(?:true|false|null)(?![\w$])/y],
  ],
};
const WORD = /[A-Za-z_$][\w$]*/y;

// Splits code into { type, text } pieces. Unknown languages come back as one plain piece.
export function tokenize(code, lang) {
  const text = String(code ?? '');
  const rules = RULES[lang];
  if (!rules) return text ? [{ type: 'plain', text }] : [];
  const tokens = [];
  let plain = '';
  let at = 0;
  const flush = () => {
    if (plain) tokens.push({ type: 'plain', text: plain });
    plain = '';
  };
  scan: while (at < text.length) {
    for (const [type, pattern] of rules) {
      pattern.lastIndex = at;
      const match = pattern.exec(text);
      if (match && match[0]) {
        flush();
        tokens.push({ type, text: match[0] });
        at += match[0].length;
        continue scan;
      }
    }
    // Skip whole words, so "rate2" or "format" never get a number or keyword inside them.
    WORD.lastIndex = at;
    const word = WORD.exec(text);
    const piece = word ? word[0] : text[at];
    plain += piece;
    at += piece.length;
  }
  flush();
  return tokens;
}

// Turns a flat token list into one token list per line, so each line can sit next to its number.
export function splitTokensByLine(tokens) {
  const lines = [[]];
  for (const token of tokens) {
    token.text.split('\n').forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ type: token.type, text: part });
    });
  }
  return lines;
}

export class FintechVaultCodeBlockWidget {
  constructor({
    clipboard = globalThis.navigator?.clipboard ?? null,
    fallbackCopy = null,
    feedbackMs = 2000,
    onFeedback = () => {},
    timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) },
  } = {}) {
    this.clipboard = clipboard;
    this.fallbackCopy = fallbackCopy;
    this.feedbackMs = feedbackMs;
    this.onFeedback = onFeedback;
    this.timers = timers;
    this.timer = null;
  }

  // Normalises line endings, drops one trailing newline and numbers each line from 1.
  formatLineNumbers(text) {
    const normalised = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    return normalised.split('\n').map((line, index) => ({ number: index + 1, text: line }));
  }

  // Tries the async Clipboard API first, then the fallback (for older browsers or
  // pages served without https). Resolves to true only when one of them worked.
  async copySnippet(codeText) {
    const text = String(codeText ?? '');
    if (!text) return false;
    if (typeof this.clipboard?.writeText === 'function') {
      try {
        await this.clipboard.writeText(text);
        return true;
      } catch {
        // Permission denied or no focus; try the fallback below.
      }
    }
    if (typeof this.fallbackCopy !== 'function') return false;
    try {
      return Boolean(this.fallbackCopy(text));
    } catch {
      return false;
    }
  }

  // Reports the result, then resets after feedbackMs. A second copy restarts the timer.
  triggerCopyFeedback(copied = true) {
    this.timers.clear(this.timer);
    const state = {
      copied: Boolean(copied),
      message: copied ? 'Copied to clipboard' : 'Copy failed. Select the code and press Ctrl+C.',
    };
    this.onFeedback(state);
    this.timer = this.timers.set(() => {
      this.timer = null;
      this.onFeedback({ copied: false, message: '', reset: true });
    }, this.feedbackMs);
    return state;
  }
}

if (typeof document !== 'undefined') {
  const live = document.getElementById('cc-live');

  // Old-school copy through a hidden textarea, for when navigator.clipboard is missing.
  const fallbackCopy = (text) => {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    const active = document.activeElement;
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } finally {
      area.remove();
      active?.focus();
    }
    return ok;
  };

  document.querySelectorAll('.code-card').forEach((card) => {
    const lang = card.dataset.lang;
    const name = card.dataset.name;
    const codeEl = card.querySelector('code');
    const button = card.querySelector('.copy');
    const label = button.querySelector('.copy-label');

    const widget = new FintechVaultCodeBlockWidget({
      fallbackCopy,
      onFeedback: ({ copied, message, reset }) => {
        card.classList.toggle('is-copied', copied);
        card.classList.toggle('is-failed', !copied && !reset);
        label.textContent = reset ? 'Copy' : copied ? 'Copied' : 'Copy failed';
        if (!reset) {
          // The tip keeps its last text while it fades out after a reset.
          card.querySelector('.tip').textContent = message;
          // Clear first so the same message is read again on a second copy.
          live.textContent = '';
          requestAnimationFrame(() => { live.textContent = `${name}: ${message}`; });
        }
      },
    });

    const lines = widget.formatLineNumbers(codeEl.textContent);
    const code = lines.map((line) => line.text).join('\n');
    const tokenLines = splitTokensByLine(tokenize(code, lang));
    codeEl.style.setProperty('--gutter', `${String(lines.length).length + 1}ch`);
    codeEl.replaceChildren(...lines.map((line, index) => {
      const row = document.createElement('span');
      row.className = 'line';
      const number = document.createElement('span');
      number.className = 'ln';
      number.setAttribute('aria-hidden', 'true');
      number.textContent = String(line.number);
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
      row.append(number, content);
      return row;
    }));

    button.addEventListener('click', async () => {
      widget.triggerCopyFeedback(await widget.copySnippet(code));
    });
  });
}
