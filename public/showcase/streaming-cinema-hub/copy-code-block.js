// CINE-STREAM player snippets: an HLS playlist, a WebVTT subtitle file and the watch party sync helper,
// each in a card with a language pill, line numbers and a copy button.
// StreamingCinemaHubCodeBlockWidget has no DOM code, so Node can test it with fake clipboard and timers.

const LANGUAGE_NAMES = { m3u8: 'HLS playlist', vtt: 'WebVTT', js: 'JavaScript' };

export function languageName(language) {
  return LANGUAGE_NAMES[language] || 'Plain text';
}

// One line ending style and no trailing newline, so the copied text and the numbered lines match.
export function normalizeCode(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
}

const JS_KEYWORDS = new Set(['const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'of', 'while', 'new', 'async', 'await', 'export', 'import', 'from', 'class', 'this']);
const JS_LITERALS = new Set(['true', 'false', 'null', 'undefined']);

// Sticky regexes tried in order at each position of a line. The first match wins.
const LINE_RULES = {
  js: [
    ['comment', /\/\/.*/y],
    ['comment', /\/\*.*?\*\//y],
    ['string', /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/y],
    ['number', /\d+(?:\.\d+)?/y],
    ['word', /[A-Za-z_$][\w$]*/y],
  ],
  m3u8: [
    ['tag', /^#EXT[\w-]*/y],
    ['comment', /^#.*/y],
    ['attr', /[A-Z][A-Z0-9-]*(?==)/y],
    ['string', /"[^"]*"/y],
    ['number', /\d+(?:\.\d+)?(?:x\d+)?(?![\w.])/y],
    ['uri', /^[^#\s].*/y],
  ],
  vtt: [
    ['tag', /^WEBVTT\b.*/y],
    ['comment', /^NOTE\b.*/y],
    // A number alone on its line is the cue id.
    ['tag', /^\d+$/y],
    ['number', /\d{2}:\d{2}(?::\d{2})?\.\d{3}/y],
    ['operator', /-->/y],
    ['attr', /\b(?:line|position|size|align|region|vertical):[^\s]+/y],
    ['tag', /<\/?[a-z][^>]*>/y],
  ],
};

// Splits one line into [{ type, text }]. Joining the texts gives back the line exactly.
export function tokenizeLine(line, language) {
  const text = String(line ?? '');
  const rules = LINE_RULES[language] || [];
  const tokens = [];
  const push = (type, value) => {
    const last = tokens[tokens.length - 1];
    if (last && last.type === type && type === 'plain') last.text += value;
    else tokens.push({ type, text: value });
  };
  let at = 0;
  while (at < text.length) {
    let hit = null;
    for (const [type, rule] of rules) {
      // '^' rules only make sense at the start of the line.
      if (rule.source.startsWith('^') && at !== 0) continue;
      rule.lastIndex = at;
      const match = rule.exec(text);
      if (match && match[0]) {
        hit = [type, match[0]];
        break;
      }
    }
    if (!hit) {
      push('plain', text[at]);
      at += 1;
      continue;
    }
    let [type, value] = hit;
    if (type === 'word') {
      if (JS_KEYWORDS.has(value)) type = 'keyword';
      else if (JS_LITERALS.has(value)) type = 'literal';
      else if (text[at + value.length] === '(') type = 'function';
      else type = 'plain';
    }
    push(type, value);
    at += value.length;
  }
  return tokens;
}

export class StreamingCinemaHubCodeBlockWidget {
  constructor({
    clipboard = globalThis.navigator?.clipboard,
    fallbackCopy = null,
    onFeedback = () => {},
    announce = () => {},
    resetMs = 2000,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
  } = {}) {
    this.clipboard = clipboard;
    this.fallbackCopy = fallbackCopy;
    this.onFeedback = onFeedback;
    this.announce = announce;
    this.resetMs = resetMs;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.state = 'idle';
    this.lastCopied = '';
    this.timer = null;
  }

  // Numbers every line, blank ones included. digits is the width the gutter needs.
  formatLineNumbers(text) {
    const code = normalizeCode(text);
    if (!code) return { count: 0, digits: 0, lines: [] };
    const lines = code.split('\n').map((line, index) => ({ number: index + 1, text: line }));
    return { count: lines.length, digits: String(lines.length).length, lines };
  }

  // Clipboard API first; if it is missing or refuses, the textarea fallback.
  // Resolves to true once the code is on the clipboard. Line numbers are never part of it.
  async copySnippet(codeText) {
    const code = normalizeCode(codeText);
    if (!code.trim()) {
      this.announce('Nothing to copy, this snippet is empty.');
      return false;
    }
    let copied = false;
    if (this.clipboard && typeof this.clipboard.writeText === 'function') {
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
      this.setState('failed', 'Copy failed. The code is selected now, so press Ctrl+C (Cmd+C on a Mac).');
      return false;
    }
    this.lastCopied = code;
    this.triggerCopyFeedback();
    return true;
  }

  // Shows "Copied" and goes back to idle after resetMs. Copying again restarts the countdown.
  triggerCopyFeedback() {
    const { count } = this.formatLineNumbers(this.lastCopied);
    const message = `Copied ${count} ${count === 1 ? 'line' : 'lines'} to the clipboard.`;
    this.setState('copied', message);
    return message;
  }

  setState(state, message) {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    this.state = state;
    this.onFeedback({ state, message });
    this.announce(message);
    this.timer = this.setTimer(() => {
      this.timer = null;
      this.state = 'idle';
      this.onFeedback({ state: 'idle', message: '' });
    }, state === 'failed' ? this.resetMs * 2 : this.resetMs);
  }
}

// Older browsers, or pages where the Clipboard API is blocked: copy through a hidden textarea.
function textareaCopy(code) {
  // select() moves focus into the textarea, so remember where focus was and put it back.
  const returnTo = document.activeElement;
  const area = document.createElement('textarea');
  area.value = code;
  area.setAttribute('readonly', '');
  area.className = 'cc-offscreen';
  document.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  if (returnTo instanceof HTMLElement) returnTo.focus({ preventScroll: true });
  return ok;
}

// Rebuilds a <code> element as numbered rows. Only text nodes and spans, never innerHTML.
function paintCode(codeEl, source, language, widget) {
  const { digits, lines } = widget.formatLineNumbers(source);
  const rows = lines.map(({ number, text }) => {
    const row = document.createElement('span');
    row.className = 'cc-row';
    const gutter = document.createElement('span');
    gutter.className = 'cc-num';
    gutter.setAttribute('aria-hidden', 'true');
    gutter.textContent = String(number);
    const body = document.createElement('span');
    body.className = 'cc-line';
    for (const token of tokenizeLine(text, language)) {
      if (token.type === 'plain') {
        body.append(document.createTextNode(token.text));
      } else {
        const span = document.createElement('span');
        span.className = `tok-${token.type}`;
        span.textContent = token.text;
        body.append(span);
      }
    }
    row.append(gutter, body);
    return row;
  });
  codeEl.replaceChildren(...rows);
  codeEl.style.setProperty('--cc-digits', String(Math.max(2, digits)));
}

function mount() {
  const live = document.getElementById('cc-live');
  const copyKeys = /Mac|iPhone|iPad/.test(navigator.platform || '') ? 'Cmd+C' : 'Ctrl+C';
  let clearLive = null;
  const announce = (message) => {
    // Empty first so the same message twice in a row is still read out.
    live.textContent = '';
    clearTimeout(clearLive);
    clearLive = setTimeout(() => { live.textContent = message; }, 50);
  };

  for (const card of document.querySelectorAll('[data-code-card]')) {
    const codeEl = card.querySelector('code');
    const language = card.dataset.language;
    const source = normalizeCode(codeEl.textContent);
    const button = card.querySelector('.cc-copy');
    const label = button.querySelector('.cc-copy-label');
    const tip = card.querySelector('.cc-tip');

    card.querySelector('.cc-pill').textContent = languageName(language);
    const widget = new StreamingCinemaHubCodeBlockWidget({
      fallbackCopy: textareaCopy,
      announce,
      onFeedback: ({ state, message }) => {
        card.dataset.copyState = state;
        label.textContent = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy';
        if (message) tip.textContent = state === 'copied' ? 'Copied!' : `Press ${copyKeys}`;
        if (state === 'failed') window.getSelection()?.selectAllChildren(codeEl);
      },
    });
    paintCode(codeEl, source, language, widget);
    button.addEventListener('click', () => widget.copySnippet(source));
  }
}

if (typeof document !== 'undefined') mount();
