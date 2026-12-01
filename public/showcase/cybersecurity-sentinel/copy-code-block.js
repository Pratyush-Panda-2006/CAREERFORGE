// Detection snippet boxes for Sentinel: language pill, CSS counter line numbers, light syntax
// colours and a copy button. Snippet text is only ever written with textContent.

// One combined pattern per language. Group names become the token type; anything that no
// group matches is plain text.
const LANGS = {
  yaml: {
    label: 'YAML',
    pattern: /(?<comment>(?:^|(?<=\s))#.*$)|(?<string>'(?:[^']|'')*'|"(?:[^"\\]|\\.)*")|(?<key>^\s*(?:-\s+)?[\w.|-]+(?=:(?:\s|$)))|(?<punct>^\s*-(?=\s))|(?<literal>\b(?:true|false|null|and|or|not)\b)|(?<number>\b\d+(?:\.\d+)?\b)/g,
  },
  bash: {
    label: 'Bash',
    pattern: /(?<comment>(?:^|(?<=\s))#.*$)|(?<string>'[^']*'|"(?:[^"\\]|\\.)*")|(?<variable>\$\{?[\w#?@*-]+\}?)|(?<flag>(?<=\s)--?[\w-]+)|(?<keyword>\b(?:sudo|grep|awk|sed|sort|uniq|head|tail|cut|if|then|fi|for|do|done|while|in)\b)|(?<number>\b\d+\b)|(?<punct>\||\\$|&&|;)/g,
  },
  py: {
    label: 'Python',
    pattern: /(?<comment>#.*$)|(?<string>(?:\b[bBrRfFuU]{1,2})?(?:"""[\s\S]*?"""|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'))|(?<keyword>\b(?:import|from|def|return|with|as|for|in|if|else|not|and|or|lambda|print|class|raise)\b)|(?<number>\b\d+(?:\.\d+)?\b)|(?<builtin>\b(?:iter|open|len|set|Path|hashlib)\b)/g,
  },
};

// Splits one line into [{ type, text }]. Joining the texts always gives the line back.
export function tokenize(line, lang) {
  const source = String(line ?? '');
  const spec = LANGS[lang];
  if (!spec || !source) return source ? [{ type: 'plain', text: source }] : [];
  const tokens = [];
  let last = 0;
  for (const match of source.matchAll(spec.pattern)) {
    if (!match[0]) continue;
    if (match.index > last) tokens.push({ type: 'plain', text: source.slice(last, match.index) });
    const type = Object.keys(match.groups).find((name) => match.groups[name] !== undefined);
    tokens.push({ type, text: match[0] });
    last = match.index + match[0].length;
  }
  if (last < source.length) tokens.push({ type: 'plain', text: source.slice(last) });
  return tokens;
}

export class CybersecuritySentinelCodeBlockWidget {
  constructor({
    clipboard = globalThis.navigator?.clipboard,
    fallback = null,
    onState = () => {},
    holdMs = 2000,
    wait = (fn, ms) => setTimeout(fn, ms),
    stopWaiting = (id) => clearTimeout(id),
  } = {}) {
    this.clipboard = clipboard;
    this.fallback = fallback;
    this.onState = onState;
    this.holdMs = holdMs;
    this.wait = wait;
    this.stopWaiting = stopWaiting;
    this.copied = false;
    this.timer = null;
  }

  // Normalises line endings, drops one trailing newline and returns the lines with their
  // numbers and the width the number column needs.
  formatLineNumbers(text) {
    const source = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    const lines = source === '' ? [] : source.split('\n').map((value, i) => ({ number: i + 1, text: value }));
    return { lines, digits: String(lines.length || 1).length };
  }

  // Copies with the Clipboard API and falls back to `fallback(text)` (execCommand on the page).
  async copySnippet(codeText) {
    const text = String(codeText ?? '').replace(/\r\n?/g, '\n');
    if (!text.trim()) return { ok: false, method: 'none', error: 'empty' };
    let error = 'no-clipboard';
    if (typeof this.clipboard?.writeText === 'function') {
      try {
        await this.clipboard.writeText(text);
        this.triggerCopyFeedback();
        return { ok: true, method: 'clipboard' };
      } catch (err) {
        error = err?.name === 'NotAllowedError' ? 'permission' : 'clipboard-error';
      }
    }
    try {
      if (this.fallback && this.fallback(text)) {
        this.triggerCopyFeedback();
        return { ok: true, method: 'fallback' };
      }
    } catch {
      // A broken fallback is treated like a missing one.
    }
    return { ok: false, method: 'none', error };
  }

  // Shows the copied state for holdMs. Copying again before then restarts the countdown.
  triggerCopyFeedback() {
    if (this.timer !== null) this.stopWaiting(this.timer);
    this.copied = true;
    this.onState(true);
    this.timer = this.wait(() => {
      this.timer = null;
      this.copied = false;
      this.onState(false);
    }, this.holdMs);
    return this.copied;
  }
}

// Hidden textarea + execCommand('copy') for browsers without the async Clipboard API.
function execCopy(text) {
  const box = document.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', '');
  box.style.cssText = 'position:fixed;inset:0 auto auto 0;width:1px;height:1px;opacity:0';
  document.body.append(box);
  box.select();
  try {
    return document.execCommand('copy');
  } finally {
    box.remove();
  }
}

function mount() {
  const live = document.getElementById('copy-live');
  const root = document.querySelector('.snippets');

  document.querySelectorAll('.snippet').forEach((card) => {
    const code = card.querySelector('code');
    const button = card.querySelector('.copy-btn');
    const label = button.querySelector('.copy-label');
    const lang = code.dataset.lang;
    const name = card.querySelector('h2').firstChild.textContent.trim();
    const raw = code.textContent;

    const widget = new CybersecuritySentinelCodeBlockWidget({
      fallback: execCopy,
      onState: (on) => {
        card.classList.toggle('is-copied', on);
        label.textContent = on ? 'Copied' : 'Copy';
      },
    });

    // Each line becomes a block span. The numbers come from a CSS counter, so they are not
    // part of the text and never end up in a selection or in what gets copied.
    const { lines, digits } = widget.formatLineNumbers(raw);
    code.style.setProperty('--digits', String(digits));
    code.replaceChildren(...lines.map((line) => {
      const row = document.createElement('span');
      row.className = 'line';
      for (const token of tokenize(line.text, lang)) {
        const part = document.createElement('span');
        part.className = `tk-${token.type}`;
        part.textContent = token.text;
        row.append(part);
      }
      // A blank line gets a newline character so a manual selection keeps the blank line.
      if (!line.text) row.append('\n');
      return row;
    }));
    card.querySelector('.line-total').textContent = `${lines.length} lines`;

    button.addEventListener('click', async () => {
      const result = await widget.copySnippet(raw.replace(/\n$/, ''));
      live.textContent = result.ok
        ? `${name} copied, ${lines.length} lines.`
        : 'Could not copy here. Select the code and press Ctrl+C or Cmd+C.';
    });
  });

  // View toggles for all boxes at once.
  document.querySelectorAll('[data-view]').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const on = toggle.getAttribute('aria-pressed') !== 'true';
      toggle.setAttribute('aria-pressed', String(on));
      root.classList.toggle(toggle.dataset.view, on);
    });
  });
}

if (typeof document !== 'undefined') mount();
