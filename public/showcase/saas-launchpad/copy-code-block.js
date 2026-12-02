// Code snippet boxes for CloudPulse docs: line numbers, light syntax colouring and a copy button.
// Code is only ever written with textContent, never as HTML.

const AFTER_SPACE = '(?<=^|\\s)';

// Ordered rules per language. The first rule that matches at a position wins.
const RULES = {
  javascript: [
    ['comment', /\/\/.*/y],
    ['string', /(['"`])(?:\\.|(?!\1).)*\1?/y],
    ['keyword', /\b(?:const|let|var|async|await|function|return|if|else|new|throw|try|catch|import|from|export)\b/y],
    ['literal', /\b(?:true|false|null|undefined)\b/y],
    ['number', /\b\d+(?:\.\d+)?\b/y],
  ],
  bash: [
    ['comment', new RegExp(`${AFTER_SPACE}#.*`, 'y')],
    ['string', /(['"])(?:\\.|(?!\1).)*\1?/y],
    ['variable', /\$\{?\w+\}?/y],
    ['flag', new RegExp(`${AFTER_SPACE}--?[\\w-]+`, 'y')],
  ],
  yaml: [
    ['comment', new RegExp(`${AFTER_SPACE}#.*`, 'y')],
    ['key', /[\w.-]+(?=:(?:\s|$))/y],
    ['string', /(['"])(?:\\.|(?!\1).)*\1?/y],
    ['literal', /\b(?:true|false|null)\b/y],
    ['number', /\b\d+(?:\.\d+)?\b/y],
  ],
};

export const LANGUAGES = { javascript: 'JavaScript', bash: 'Bash', yaml: 'YAML' };

// Splits one line into [{ type, value }] tokens. Unknown languages come back as plain text.
export function tokenizeLine(line, language) {
  const rules = RULES[language] ?? [];
  const tokens = [];
  let plain = '';
  let at = 0;
  while (at < line.length) {
    let hit = null;
    for (const [type, pattern] of rules) {
      pattern.lastIndex = at;
      const match = pattern.exec(line);
      if (match && match[0]) {
        hit = { type, value: match[0] };
        break;
      }
    }
    if (!hit) {
      plain += line[at];
      at += 1;
      continue;
    }
    if (plain) tokens.push({ type: 'plain', value: plain });
    plain = '';
    tokens.push(hit);
    at += hit.value.length;
  }
  if (plain) tokens.push({ type: 'plain', value: plain });
  return tokens;
}

export class SaasLaunchpadCodeBlockWidget {
  constructor({
    clipboard = globalThis.navigator?.clipboard,
    doc = globalThis.document,
    button = null,
    status = null,
    label = 'Code',
    resetMs = 2000,
    // Wrapped, because browsers throw "Illegal invocation" when these run with another `this`.
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
  } = {}) {
    Object.assign(this, { clipboard, doc, button, status, label, resetMs, setTimer, clearTimer });
    this.state = 'idle';
    this.timer = null;
  }

  // One entry per line. Windows and old Mac line endings are treated the same, and a single
  // trailing newline does not count as an extra empty line.
  formatLineNumbers(text) {
    const lines = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
    return lines.map((line, index) => ({ number: index + 1, text: line }));
  }

  // Tries the Clipboard API first and falls back to a hidden textarea for browsers or
  // pages where it is missing or blocked. Resolves to true when the text was copied.
  async copySnippet(codeText) {
    const text = String(codeText ?? '');
    let ok = false;
    if (text) {
      try {
        if (!this.clipboard?.writeText) throw new Error('Clipboard API not available');
        await this.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = this.fallbackCopy(text);
      }
    }
    this.triggerCopyFeedback(ok);
    return ok;
  }

  fallbackCopy(text) {
    const doc = this.doc;
    if (!doc?.body || typeof doc.execCommand !== 'function') return false;
    const area = doc.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    doc.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = doc.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    this.button?.focus();
    return ok;
  }

  // Shows "Copied" on the button, says it in the live region and resets after a moment.
  triggerCopyFeedback(ok = true) {
    this.state = ok ? 'copied' : 'failed';
    const message = ok
      ? `${this.label} copied to the clipboard.`
      : `Could not copy ${this.label}. Select the code and press Ctrl+C instead.`;
    if (this.button) {
      this.button.dataset.state = this.state;
      this.button.querySelector('.copy-text').textContent = ok ? 'Copied' : 'Copy failed';
    }
    if (this.status) this.status.textContent = message;
    if (this.timer) this.clearTimer(this.timer);
    this.timer = this.setTimer(() => {
      this.state = 'idle';
      this.timer = null;
      if (this.button) {
        this.button.dataset.state = 'idle';
        this.button.querySelector('.copy-text').textContent = 'Copy';
      }
    }, this.resetMs);
    return message;
  }
}

// Rebuilds a <pre><code> block as numbered, coloured lines and returns the text to copy.
// The final newline is left out, so a pasted shell command waits for Enter instead of running.
function renderBlock(doc, code, widget, language) {
  const raw = code.textContent.replace(/\r?\n$/, '');
  const rows = widget.formatLineNumbers(raw).map(({ number, text }) => {
    const row = doc.createElement('span');
    row.className = 'line';
    const gutter = doc.createElement('span');
    gutter.className = 'ln';
    gutter.setAttribute('aria-hidden', 'true');
    gutter.textContent = String(number);
    const content = doc.createElement('span');
    content.className = 'lc';
    for (const token of tokenizeLine(text, language)) {
      if (token.type === 'plain') {
        content.append(token.value);
      } else {
        const span = doc.createElement('span');
        span.className = `tok-${token.type}`;
        span.textContent = token.value;
        content.append(span);
      }
    }
    row.append(gutter, content, '\n');
    return row;
  });
  code.replaceChildren(...rows);
  return raw;
}

if (typeof document !== 'undefined') {
  const status = document.getElementById('copy-status');
  document.querySelectorAll('[data-code-block]').forEach((block) => {
    const code = block.querySelector('code');
    const button = block.querySelector('.copy-btn');
    const language = block.dataset.language;
    const widget = new SaasLaunchpadCodeBlockWidget({ button, status, label: block.dataset.title });
    const raw = renderBlock(document, code, widget, language);
    block.querySelector('.lang-pill').textContent = LANGUAGES[language] ?? language;
    button.hidden = false;
    button.addEventListener('click', () => widget.copySnippet(raw));
  });
}
