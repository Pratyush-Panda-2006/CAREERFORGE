// Quantum Forge code snippets: OpenQASM and Qiskit versions of the same circuit, with line numbers,
// colouring and a copy button. QuantumForgeCodeBlockWidget has no DOM code so Node can test it.

// Sticky rules tried in order at each position. 'word' tokens are sorted into keyword / gate / literal / function.
const LANGUAGES = {
  qasm: {
    label: 'OpenQASM 2.0',
    rules: [
      ['comment', /\/\/[^\n]*/y],
      ['string', /"[^"\n]*"/y],
      ['number', /\d+(?:\.\d+)?/y],
      ['operator', /->/y],
      ['word', /[A-Za-z_]\w*/y],
    ],
    keywords: new Set(['OPENQASM', 'include', 'qreg', 'creg', 'gate', 'measure', 'barrier', 'reset', 'if', 'opaque']),
    gates: new Set(['id', 'h', 'x', 'y', 'z', 's', 'sdg', 't', 'tdg', 'cx', 'cy', 'cz', 'ccx', 'swap', 'rx', 'ry', 'rz', 'u1', 'u2', 'u3']),
    literals: new Set(['pi']),
  },
  python: {
    label: 'Python',
    rules: [
      ['comment', /#[^\n]*/y],
      ['string', /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/y],
      ['number', /\d+(?:\.\d+)?/y],
      ['word', /[A-Za-z_]\w*/y],
    ],
    keywords: new Set(['and', 'as', 'class', 'def', 'elif', 'else', 'for', 'from', 'if', 'import', 'in', 'is', 'lambda', 'not', 'or', 'pass', 'return', 'while', 'with', 'yield']),
    gates: new Set(),
    literals: new Set(['True', 'False', 'None']),
  },
};

export function languageLabel(language) {
  return LANGUAGES[language]?.label ?? 'Plain text';
}

const clean = (text) => String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');

// Returns [{ type, text }]. Joining the texts always gives back the input, so nothing is lost or reordered.
export function highlight(code, language) {
  const text = clean(code);
  const lang = LANGUAGES[language];
  const tokens = [];
  const add = (type, value) => {
    const last = tokens[tokens.length - 1];
    if (type === 'plain' && last?.type === 'plain') last.text += value;
    else tokens.push({ type, text: value });
  };
  let i = 0;
  while (i < text.length) {
    let matched = false;
    for (const [type, rule] of lang?.rules ?? []) {
      rule.lastIndex = i;
      const found = rule.exec(text);
      if (!found) continue;
      const value = found[0];
      if (type !== 'word') add(type, value);
      else if (lang.keywords.has(value)) add('keyword', value);
      else if (lang.gates.has(value)) add('gate', value);
      else if (lang.literals.has(value)) add('literal', value);
      else if (text[i + value.length] === '(') add('function', value);
      else add('plain', value);
      i += value.length;
      matched = true;
      break;
    }
    if (!matched) {
      add('plain', text[i]);
      i += 1;
    }
  }
  return tokens;
}

export class QuantumForgeCodeBlockWidget {
  constructor({
    clipboard = globalThis.navigator?.clipboard,
    legacyCopy = null,
    onFeedback = () => {},
    announce = () => {},
    resetAfterMs = 1800,
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancel = (id) => clearTimeout(id),
  } = {}) {
    Object.assign(this, { clipboard, legacyCopy, onFeedback, announce, resetAfterMs, schedule, cancel });
    this.status = 'idle';
    this.copiedText = '';
    this.resetTimer = null;
  }

  // Splits code into numbered lines. The gutter width is the digit count of the last number.
  formatLineNumbers(text) {
    const code = clean(text);
    if (!code) return { lines: [], gutterWidth: 0 };
    const lines = code.split('\n').map((line, index) => ({ number: index + 1, text: line }));
    return { lines, gutterWidth: String(lines.length).length };
  }

  // Clipboard API first, then the legacy textarea copy. Resolves to true when the text reached the clipboard.
  async copySnippet(codeText) {
    const code = clean(codeText);
    if (!code.trim()) {
      this.announce('This snippet is empty, nothing was copied.');
      return false;
    }
    let ok = false;
    try {
      if (this.clipboard?.writeText) {
        await this.clipboard.writeText(code);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok && this.legacyCopy) {
      try {
        ok = this.legacyCopy(code) === true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      this.status = 'failed';
      const message = 'Could not reach the clipboard. The code is now selected, so Ctrl+C (Cmd+C on Mac) will copy it.';
      this.onFeedback({ status: 'failed', message });
      this.announce(message);
      return false;
    }
    this.copiedText = code;
    this.triggerCopyFeedback();
    return true;
  }

  // Flips to "copied", then back to idle after resetAfterMs. A new copy restarts the countdown.
  triggerCopyFeedback() {
    const { lines } = this.formatLineNumbers(this.copiedText);
    const message = lines.length === 1 ? 'Copied 1 line.' : `Copied ${lines.length} lines.`;
    if (this.resetTimer !== null) this.cancel(this.resetTimer);
    this.status = 'copied';
    this.onFeedback({ status: 'copied', message });
    this.announce(message);
    this.resetTimer = this.schedule(() => {
      this.status = 'idle';
      this.resetTimer = null;
      this.onFeedback({ status: 'idle', message: '' });
    }, this.resetAfterMs);
    return message;
  }

  /** Computes line, non-empty line, and character counts for a code snippet. */
  getCodeStats(code) {
    const normalized = String(code ?? '').replace(/\r\n?/g, '\n');
    if (!normalized) return { lines: 0, nonEmptyLines: 0, characters: 0 };
    const split = normalized.split('\n');
    return {
      lines: split.length,
      nonEmptyLines: split.filter((l) => l.trim().length > 0).length,
      characters: normalized.length,
    };
  }
}

function textareaCopy(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true;
  area.tabIndex = -1;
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

function paint(codeEl, source, language, widget) {
  const tokenLines = [[]];
  for (const token of highlight(source, language)) {
    token.text.split('\n').forEach((part, index) => {
      if (index > 0) tokenLines.push([]);
      if (part) tokenLines[tokenLines.length - 1].push({ type: token.type, text: part });
    });
  }
  const { lines, gutterWidth } = widget.formatLineNumbers(source);
  codeEl.replaceChildren(...lines.map(({ number }, index) => {
    const row = document.createElement('span');
    row.className = 'code-row';
    const num = document.createElement('span');
    num.className = 'code-num';
    num.setAttribute('aria-hidden', 'true');
    num.textContent = String(number);
    const body = document.createElement('span');
    body.className = 'code-text';
    for (const token of tokenLines[index] ?? []) {
      if (token.type === 'plain') {
        body.append(token.text);
        continue;
      }
      const span = document.createElement('span');
      span.className = `hl-${token.type}`;
      span.textContent = token.text;
      body.append(span);
    }
    row.append(num, body);
    return row;
  }));
  codeEl.style.setProperty('--gutter', `${gutterWidth}ch`);
}

function mount() {
  const live = document.getElementById('copy-live');
  const announce = (message) => {
    live.textContent = '';
    setTimeout(() => { live.textContent = message; }, 60);
  };

  document.querySelectorAll('[data-snippet]').forEach((figure) => {
    const tabs = [...figure.querySelectorAll('[role="tab"]')];
    const button = figure.querySelector('.copy-btn');
    const buttonText = button.querySelector('.copy-text');
    const buttonTarget = button.querySelector('.copy-target');
    const pill = figure.querySelector('.lang-pill');
    const toast = figure.querySelector('.copy-toast');
    const title = figure.querySelector('.snippet-title').textContent.trim();
    const sources = new Map();

    const widget = new QuantumForgeCodeBlockWidget({
      legacyCopy: textareaCopy,
      announce,
      onFeedback: ({ status, message }) => {
        figure.dataset.copy = status;
        buttonText.textContent = status === 'copied' ? 'Copied' : 'Copy';
        if (message) toast.textContent = message;
        if (status === 'failed') {
          const code = figure.querySelector('[role="tabpanel"]:not([hidden]) code');
          window.getSelection().selectAllChildren(code);
        }
      },
    });

    for (const tab of tabs) {
      const code = document.getElementById(tab.getAttribute('aria-controls')).querySelector('code');
      const source = clean(code.textContent);
      sources.set(tab, source);
      paint(code, source, tab.dataset.lang, widget);
    }

    const select = (tab, focus = false) => {
      for (const other of tabs) {
        const selected = other === tab;
        other.setAttribute('aria-selected', String(selected));
        other.tabIndex = selected ? 0 : -1;
        document.getElementById(other.getAttribute('aria-controls')).hidden = !selected;
      }
      pill.textContent = languageLabel(tab.dataset.lang);
      buttonTarget.textContent = ` ${title} ${tab.textContent.trim()} code`;
      if (focus) tab.focus();
    };

    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => select(tab));
      tab.addEventListener('keydown', (event) => {
        const moves = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
        if (!(event.key in moves)) return;
        event.preventDefault();
        select(tabs[(moves[event.key] + tabs.length) % tabs.length], true);
      });
    });

    button.addEventListener('click', async () => {
      const active = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
      await widget.copySnippet(sources.get(active));
      if (document.activeElement !== button) button.focus({ preventScroll: true });
    });

    select(tabs[0]);
  });
}

if (typeof document !== 'undefined') mount();
