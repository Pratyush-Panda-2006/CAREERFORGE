/**
 * SOLIS-GRID - code snippet box with one-click copy
 * Numbers the lines of a snippet, adds light syntax colouring and copies the raw
 * code (never the line numbers) with the Clipboard API, falling back to a hidden
 * textarea + execCommand('copy') where the API is missing or blocked.
 */

// One regex per language. Strings and comments are only matched inside one line.
const GRAMMARS = {
  javascript: /(?<comment>\/\/.*$)|(?<string>'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|(?<keyword>\b(?:const|let|var|function|return|if|else|for|of|while|new|true|false|null|undefined)\b)|(?<number>\b\d+(?:\.\d+)?\b)/g,
  json: /(?<key>"(?:\\.|[^"\\])*"(?=\s*:))|(?<string>"(?:\\.|[^"\\])*")|(?<keyword>\b(?:true|false|null)\b)|(?<number>-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g,
};

// Copy through a hidden textarea for browsers or contexts without navigator.clipboard.
export function legacyCopy(text, doc = globalThis.document) {
  if (!doc?.body || typeof doc.execCommand !== 'function') return false;
  const area = doc.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '0';
  area.style.opacity = '0';
  const previous = doc.activeElement;
  doc.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = doc.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    area.remove();
    previous?.focus?.();
  }
  return ok;
}

export class RenewableMicrogridCodeBlockWidget {
  constructor(options = {}) {
    this.clipboard = 'clipboard' in options ? options.clipboard : globalThis.navigator?.clipboard;
    this.fallbackCopy = 'fallbackCopy' in options ? options.fallbackCopy : legacyCopy;
    this.onFeedback = options.onFeedback || (() => {});
    this.feedbackMs = options.feedbackMs ?? 1800;
    this.label = options.label || 'Code';
    this.state = 'idle';
    this.timer = null;
  }

  // Copies the snippet exactly as given. Returns true when it reached the clipboard.
  async copySnippet(codeText) {
    const text = String(codeText ?? '');
    if (!text.trim()) {
      this.triggerCopyFeedback(false, 'Nothing to copy, the snippet is empty.');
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

  // A final newline ends the last line, it does not start an empty extra one.
  formatLineNumbers(text) {
    const source = String(text ?? '').replace(/\r\n?/g, '\n');
    if (source === '') return [];
    return source.replace(/\n$/, '').split('\n').map((line, index) => ({ number: index + 1, text: line }));
  }

  // Splits one line into plain and coloured parts; joining the parts gives the line back.
  highlightLine(line, language = 'javascript') {
    const grammar = GRAMMARS[language];
    const text = String(line ?? '');
    if (!grammar) return text ? [{ text, kind: null }] : [];
    const parts = [];
    let end = 0;
    for (const match of text.matchAll(grammar)) {
      if (match.index > end) parts.push({ text: text.slice(end, match.index), kind: null });
      const kind = Object.keys(match.groups).find((name) => match.groups[name] !== undefined);
      parts.push({ text: match[0], kind });
      end = match.index + match[0].length;
    }
    if (end < text.length) parts.push({ text: text.slice(end), kind: null });
    return parts;
  }

  // Shows "Copied" (or the failure reason) and clears it again after feedbackMs.
  triggerCopyFeedback(ok = true, reason) {
    clearTimeout(this.timer);
    this.state = ok ? 'copied' : 'failed';
    const message = ok
      ? `Copied ${this.label} to the clipboard`
      : reason || 'Copy failed. Select the code and press Ctrl+C instead.';
    this.onFeedback({ state: this.state, message });
    this.timer = setTimeout(() => {
      this.state = 'idle';
      this.onFeedback({ state: 'idle', message: '' });
    }, this.feedbackMs);
    return message;
  }
}

export const SNIPPETS = {
  dispatch: {
    file: 'dispatch.js',
    language: 'javascript',
    languageLabel: 'JavaScript',
    code: `// Decide what the battery does for one 15 minute step.
// A positive surplus means solar + wind make more than the city uses.
const STEP_HOURS = 0.25;

function dispatchBattery({ solarKw, windKw, demandKw }, battery) {
  const surplusKw = solarKw + windKw - demandKw;
  const roomKwh = battery.capacityKwh - battery.storedKwh;
  const usableKwh = Math.max(0, battery.storedKwh - battery.reserveKwh);

  if (surplusKw > 0) {
    // Charge with the surplus, capped by the inverter and the free room.
    const chargeKw = Math.min(surplusKw, battery.maxKw, roomKwh / STEP_HOURS);
    return { action: 'charge', kw: chargeKw, curtailKw: surplusKw - chargeKw };
  }

  // Cover the shortfall from storage first (above the reserve), then import.
  const shortfallKw = -surplusKw;
  const dischargeKw = Math.min(shortfallKw, battery.maxKw, usableKwh / STEP_HOURS);
  return { action: 'discharge', kw: dischargeKw, importKw: shortfallKw - dischargeKw };
}
`,
  },
  config: {
    file: 'battery.json',
    language: 'json',
    languageLabel: 'JSON',
    code: `{
  "stepMinutes": 15,
  "battery": {
    "capacityKwh": 1200,
    "maxKw": 400,
    "reserveKwh": 180
  },
  "sources": ["solar", "wind"],
  "exportSurplus": false
}
`,
  },
};

function renderBlock(block) {
  const snippet = SNIPPETS[block.dataset.snippet];
  if (!snippet) return;
  const button = block.querySelector('[data-copy]');
  const tip = block.querySelector('.cb-tip');
  const gutter = block.querySelector('.cb-gutter');
  const code = block.querySelector('code');
  const status = document.getElementById('cb-status');

  const widget = new RenewableMicrogridCodeBlockWidget({
    label: snippet.file,
    onFeedback: ({ state, message }) => {
      block.dataset.copyState = state;
      if (!message) return;
      tip.textContent = state === 'copied' ? 'Copied!' : 'Copy failed';
      // Clear first so a second copy of the same block is announced again.
      status.textContent = '';
      setTimeout(() => { status.textContent = message; }, 60);
    },
  });

  const lines = widget.formatLineNumbers(snippet.code);
  block.style.setProperty('--cb-gutter-ch', String(String(lines.length).length));
  gutter.replaceChildren(...lines.map(({ number }) => {
    const span = document.createElement('span');
    span.textContent = String(number);
    return span;
  }));
  code.replaceChildren(...lines.map(({ text }) => {
    const row = document.createElement('span');
    row.className = 'cb-line';
    widget.highlightLine(text, snippet.language).forEach((part) => {
      const piece = document.createElement('span');
      piece.textContent = part.text;
      if (part.kind) piece.className = `tok-${part.kind}`;
      row.append(piece);
    });
    row.append('\n');
    return row;
  }));
  block.querySelector('pre').setAttribute('aria-label', `${snippet.file}, ${snippet.languageLabel}, ${lines.length} lines`);
  button.addEventListener('click', () => widget.copySnippet(snippet.code));
}

if (typeof document !== 'undefined') {
  document.querySelectorAll('[data-snippet]').forEach(renderBlock);
}
