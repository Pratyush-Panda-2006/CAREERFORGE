// VortexDEX snippet box: three small perp math helpers in tabs, with a line number gutter,
// light syntax colours and a copy button. Code only ever reaches the page through textContent.

export const SNIPPETS = [
  {
    id: 'liquidation',
    title: 'Liquidation price',
    file: 'liquidation.ts',
    lang: 'ts',
    langLabel: 'TypeScript',
    code: `// Price where an isolated position hits maintenance margin. Ignores fees and funding.
export function liquidationPrice(side: 'long' | 'short', entry: number, leverage: number, mmr = 0.005): number {
  if (entry <= 0 || leverage < 1) throw new RangeError('entry must be above 0 and leverage at least 1');
  return side === 'long'
    ? (entry * (1 - 1 / leverage)) / (1 - mmr)
    : (entry * (1 + 1 / leverage)) / (1 + mmr);
}

liquidationPrice('long', 94250, 20);  // about 89,987.44
liquidationPrice('short', 94250, 20); // about 98,470.15
`,
  },
  {
    id: 'funding',
    title: 'Funding payment',
    file: 'funding.py',
    lang: 'py',
    langLabel: 'Python',
    code: `def funding_payment(size, mark_price, rate):
    """What you receive for one funding interval. Negative means you pay."""
    # size is positive for a long and negative for a short
    if mark_price <= 0:
        raise ValueError("mark_price must be above 0")
    return -size * mark_price * rate

print(funding_payment(0.5, 94250, 0.0001))   # -4.7125: the long pays
print(funding_payment(-0.5, 94250, 0.0001))  # 4.7125: the short receives
`,
  },
  {
    id: 'pnl',
    title: 'PnL and ROE',
    file: 'pnl.rs',
    lang: 'rs',
    langLabel: 'Rust',
    code: `/// Signed size: positive for a long, negative for a short.
fn unrealized_pnl(size: f64, entry: f64, mark: f64) -> f64 {
    size * (mark - entry)
}

/// Return on the margin you put up, in percent.
fn roe_percent(size: f64, entry: f64, mark: f64, leverage: f64) -> f64 {
    let margin = entry * size.abs() / leverage;
    unrealized_pnl(size, entry, mark) / margin * 100.0
}

fn main() {
    let pnl = unrealized_pnl(0.5, 94_250.0, 96_000.0); // 875.0
    println!("{pnl:.2} USD, {:.2}% ROE", roe_percent(0.5, 94_250.0, 96_000.0, 20.0)); // 37.14%
}
`,
  },
];

const GRAMMAR = {
  ts: {
    comment: ['//'],
    keywords: ['export', 'function', 'return', 'const', 'let', 'if', 'throw', 'new'],
    types: ['number', 'string', 'boolean', 'RangeError'],
  },
  py: {
    comment: ['#'],
    keywords: ['def', 'return', 'if', 'raise', 'import', 'from', 'not', 'and', 'or'],
    types: ['print', 'ValueError', 'None', 'True', 'False'],
  },
  rs: {
    comment: ['///', '//'],
    keywords: ['fn', 'let', 'mut', 'return', 'if', 'else', 'pub', 'use'],
    types: ['f64', 'i64', 'u64', 'usize', 'String'],
    macros: true,
  },
};

// Ordered rules. The first one that matches at the current position wins.
const RULES = [
  ['string', /"""[\s\S]*?(?:"""|$)|"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?/y],
  ['number', /\b\d[\d_]*(?:\.\d+)?\b/y],
  ['word', /[A-Za-z_]\w*/y],
  ['space', /\s+/y],
  // Comment markers are left out so a run like ");//" cannot swallow the start of a comment.
  ['plain', /[^\sA-Za-z_\d"'\/#]+|./y],
];

// Splits one line into [{ type, text }]. Joining the texts gives the line back unchanged.
export function highlightLine(line, lang = 'ts') {
  const grammar = GRAMMAR[lang] ?? GRAMMAR.ts;
  const source = String(line ?? '');
  const out = [];
  const add = (type, text) => {
    const prev = out[out.length - 1];
    if (prev && prev.type === type && type === 'plain') prev.text += text;
    else out.push({ type, text });
  };
  let at = 0;
  while (at < source.length) {
    if (grammar.comment.some((marker) => source.startsWith(marker, at))) {
      add('comment', source.slice(at));
      break;
    }
    for (const [kind, pattern] of RULES) {
      pattern.lastIndex = at;
      const match = pattern.exec(source);
      if (!match || !match[0]) continue;
      const text = match[0];
      if (kind === 'word') {
        const after = at + text.length;
        // Rust macros such as println! are coloured like keywords, "!=" is left alone.
        if (grammar.macros && source[after] === '!' && source[after + 1] !== '=') {
          add('keyword', `${text}!`);
          at = after + 1;
          break;
        }
        if (grammar.keywords.includes(text)) add('keyword', text);
        else if (grammar.types.includes(text)) add('type', text);
        else add('plain', text);
      } else if (kind === 'space') {
        add('plain', text);
      } else {
        add(kind, text);
      }
      at += text.length;
      break;
    }
  }
  return out;
}

export class CryptoExchangeProCodeBlockWidget {
  constructor({
    clipboard = globalThis.navigator?.clipboard,
    legacyCopy = null,
    onFeedback = () => {},
    feedbackMs = 1800,
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancel = (id) => clearTimeout(id),
  } = {}) {
    this.clipboard = clipboard;
    this.legacyCopy = legacyCopy;
    this.onFeedback = onFeedback;
    this.feedbackMs = feedbackMs;
    this.schedule = schedule;
    this.cancel = cancel;
    this.showing = false;
    this.pending = null;
  }

  // Returns the numbered lines plus the text for the gutter column. CRLF and lone CR are
  // treated as newlines, and one trailing newline does not count as an extra empty line.
  formatLineNumbers(text) {
    const source = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    if (source === '') return { lines: [], width: 0, gutter: '' };
    const rows = source.split('\n');
    const width = String(rows.length).length;
    const lines = rows.map((row, i) => ({ number: i + 1, label: String(i + 1).padStart(width, ' '), text: row }));
    return { lines, width, gutter: lines.map((line) => line.label).join('\n') };
  }

  // Clipboard API first. If it is missing or refuses, try the legacy copy path.
  async copySnippet(codeText) {
    const text = String(codeText ?? '');
    if (text.trim() === '') return { ok: false, via: null, reason: 'empty' };
    let reason = 'unsupported';
    if (this.clipboard && typeof this.clipboard.writeText === 'function') {
      try {
        await this.clipboard.writeText(text);
        this.triggerCopyFeedback();
        return { ok: true, via: 'clipboard' };
      } catch {
        reason = 'blocked';
      }
    }
    if (typeof this.legacyCopy === 'function') {
      let copied = false;
      try {
        copied = this.legacyCopy(text) === true;
      } catch {
        copied = false;
      }
      if (copied) {
        this.triggerCopyFeedback();
        return { ok: true, via: 'legacy' };
      }
    }
    return { ok: false, via: null, reason };
  }

  // Turns the "Copied" state on and schedules it off. A second copy restarts the countdown.
  triggerCopyFeedback() {
    if (this.pending !== null) this.cancel(this.pending);
    this.showing = true;
    this.onFeedback(true);
    this.pending = this.schedule(() => {
      this.pending = null;
      this.showing = false;
      this.onFeedback(false);
    }, this.feedbackMs);
    return true;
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

// execCommand copy for browsers without the Clipboard API (or with it blocked on http).
function textareaCopy(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.append(area);
  area.select();
  try {
    return document.execCommand('copy');
  } finally {
    area.remove();
  }
}

function mount() {
  const $ = (id) => document.getElementById(id);
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const panel = $('snippet-panel');
  const code = $('snippet-code');
  const scroller = $('snippet-scroll');
  const gutter = $('snippet-gutter');
  const copyButton = $('copy-btn');
  const copyLabel = $('copy-label');
  const status = $('copy-status');
  let current = SNIPPETS[0];

  const widget = new CryptoExchangeProCodeBlockWidget({
    legacyCopy: textareaCopy,
    onFeedback: (on) => {
      panel.classList.toggle('is-copied', on);
      copyLabel.textContent = on ? 'Copied' : 'Copy';
    },
  });

  const show = (snippet) => {
    current = snippet;
    const { lines, gutter: numbers } = widget.formatLineNumbers(snippet.code);
    gutter.textContent = numbers;
    const nodes = [];
    lines.forEach((line, i) => {
      highlightLine(line.text, snippet.lang).forEach((token) => {
        const span = document.createElement('span');
        span.className = `t-${token.type}`;
        span.textContent = token.text;
        nodes.push(span);
      });
      if (i < lines.length - 1) nodes.push('\n');
    });
    code.replaceChildren(...nodes);
    $('lang-pill').textContent = snippet.langLabel;
    $('file-name').textContent = snippet.file;
    $('line-count').textContent = `${lines.length} lines`;
    $('copy-name').textContent = ` ${snippet.title} snippet`;
    panel.setAttribute('aria-labelledby', `tab-${snippet.id}`);
    scroller.scrollLeft = 0;
    tabs.forEach((tab) => {
      const on = tab.dataset.id === snippet.id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    });
  };

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => show(SNIPPETS.find((s) => s.id === tab.dataset.id)));
    tab.addEventListener('keydown', (event) => {
      const moves = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 };
      if (!(event.key in moves)) return;
      event.preventDefault();
      const next = tabs[(moves[event.key] + tabs.length) % tabs.length];
      next.focus();
      next.click();
    });
  });

  copyButton.addEventListener('click', async () => {
    const result = await widget.copySnippet(current.code.replace(/\n$/, ''));
    status.textContent = result.ok
      ? `Copied ${current.title} (${current.langLabel}) to the clipboard.`
      : 'Copy is blocked in this browser. Select the code and press Ctrl+C or Cmd+C.';
  });

  show(current);
}

if (typeof document !== 'undefined') mount();
