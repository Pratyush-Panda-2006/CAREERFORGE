/**
 * Nexus Store - split-pane Markdown editor with a live, XSS-safe HTML preview.
 *
 * The engine (EcommerceStoreMarkdownParser) is pure: it never touches the DOM,
 * so it can be unit tested with `node --test markdown-previewer.test.mjs`.
 * The page wiring lives in initMarkdownPreviewer() at the bottom of the file.
 *
 * Safety model: every piece of source text is HTML-escaped before any tag is
 * produced, so raw HTML typed by a user can only ever show up as visible text.
 * Link targets are additionally checked against a scheme allow-list.
 */

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;'
};

const SAFE_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

/** Placeholder text selected after a snippet is inserted into an empty selection. */
const PLACEHOLDERS = {
  bold: 'bold text',
  italic: 'italic text',
  strike: 'struck text',
  code: 'code',
  link: 'link text',
  h1: 'Heading',
  h2: 'Heading',
  h3: 'Heading',
  ul: 'List item',
  ol: 'List item',
  task: 'Task',
  quote: 'Quote',
  codeblock: 'code'
};

const WRAPPERS = {
  bold: '**',
  italic: '_',
  strike: '~~',
  code: '`'
};

const LINE_PREFIXES = {
  h1: '# ',
  h2: '## ',
  h3: '### ',
  ul: '- ',
  task: '- [ ] ',
  quote: '> '
};

export class EcommerceStoreMarkdownParser {
  constructor(options = {}) {
    this.wordsPerMinute = options.wordsPerMinute > 0 ? options.wordsPerMinute : 200;
    this.state = { value: '', selectionStart: 0, selectionEnd: 0 };
  }

  /**
   * Escapes the characters that can open tags or attributes.
   * Non-string input yields an empty string; nothing is ever double decoded.
   * @param {unknown} raw
   * @returns {string}
   */
  escapeHtml(raw) {
    if (raw === null || raw === undefined) return '';
    return String(raw).replace(/[&<>"'`]/g, (ch) => HTML_ESCAPES[ch]);
  }

  /**
   * Returns a safe href for a link target, or null when the target is not allowed.
   * Allowed: http, https, mailto, tel, and scheme-less targets (relative, #anchor).
   * @param {string} url
   * @returns {string|null}
   */
  sanitizeUrl(url) {
    if (typeof url !== 'string') return null;
    // Browsers ignore tabs, newlines and control characters inside a scheme.
    // eslint-disable-next-line no-control-regex
    const compact = url.replace(/[\u0000-\u0020\u007f-\u009f]+/g, '');
    if (!compact) return null;
    if (compact.startsWith('//')) return null;
    const scheme = compact.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
    if (scheme && !SAFE_SCHEMES.has(scheme[1].toLowerCase())) return null;
    // A colon before any slash with no valid scheme (for example "1:2") is also refused.
    if (!scheme && /^[^/?#]*:/.test(compact)) return null;
    return compact;
  }

  /**
   * Converts inline Markdown (code, links, bold, italic, strike) to safe HTML.
   * @param {string} text
   * @returns {string}
   */
  parseInline(text) {
    if (typeof text !== 'string' || text === '') return '';
    const stash = [];
    const hold = (html) => {
      stash.push(html);
      return `\u0000${stash.length - 1}\u0000`;
    };

    // Raw NUL characters would collide with the placeholder markers.
    let work = text.replace(/\u0000/g, '');

    // 1. Backslash escapes of Markdown punctuation become literal characters.
    work = work.replace(/\\([\\`*_~[\]()#>!-])/g, (_, ch) => hold(this.escapeHtml(ch)));

    // 2. Code spans keep their content verbatim (escaped, never re-parsed).
    work = work.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_, _ticks, code) =>
      hold(`<code>${this.escapeHtml(code.trim())}</code>`)
    );

    // 3. Links: [label](url "optional title"). The label is parsed recursively.
    work = work.replace(/\[([^\]\n]+)\]\(\s*([^)\s]*)\s*(?:"([^"\n]*)")?\s*\)/g, (match, label, url, title) => {
      const href = this.sanitizeUrl(url);
      if (href === null) return hold(this.parseInlineEscaped(label));
      const external = /^https?:/i.test(href);
      const attrs = [`href="${this.escapeHtml(href)}"`];
      if (title) attrs.push(`title="${this.escapeHtml(title)}"`);
      if (external) attrs.push('target="_blank"', 'rel="noopener noreferrer"');
      return hold(`<a ${attrs.join(' ')}>${this.parseInlineEscaped(label)}</a>`);
    });

    work = this.parseInlineEscaped(work);

    // 4. Put the stashed fragments back (they may be nested inside each other).
    let guard = 0;
    while (/\u0000\d+\u0000/.test(work) && guard < 20) {
      work = work.replace(/\u0000(\d+)\u0000/g, (_, i) => stash[Number(i)] ?? '');
      guard += 1;
    }
    return work;
  }

  /** Escapes text and applies emphasis markers. Placeholders pass through untouched. */
  parseInlineEscaped(text) {
    // Split around placeholders so the escaper never touches the NUL markers' digits.
    const parts = text.split(/(\u0000\d+\u0000)/);
    const joined = parts
      .map((part) => (/^\u0000\d+\u0000$/.test(part) ? part : this.escapeHtml(part)))
      .join('');
    return joined
      .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
      .replace(/\*(?=[^\s*])([\s\S]*?[^\s*])\*/g, '<em>$1</em>')
      .replace(/(^|[^\w])_(?=[^\s_])([\s\S]*?[^\s_])_(?!\w)/g, '$1<em>$2</em>');
  }

  /**
   * Compiles Markdown source to sanitized HTML.
   * Blocks: headings 1-6, paragraphs, bullet / numbered / task lists,
   * blockquotes, fenced code blocks, horizontal rules.
   * @param {string} source
   * @returns {string}
   */
  parseMarkdown(source) {
    if (typeof source !== 'string' || source.trim() === '') return '';
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;

    const isBlank = (line) => /^\s*$/.test(line);
    const fenceStart = (line) => line.match(/^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/);
    const isHeading = (line) => /^ {0,3}#{1,6}\s+\S/.test(line);
    const isRule = (line) => /^ {0,3}([-*_])(\s*\1){2,}\s*$/.test(line);
    const isQuote = (line) => /^ {0,3}>/.test(line);
    const bulletMatch = (line) => line.match(/^ {0,3}[-*+]\s+(.*)$/);
    const orderedMatch = (line) => line.match(/^ {0,3}(\d{1,9})[.)]\s+(.*)$/);
    const startsBlock = (line) =>
      isHeading(line) || isRule(line) || isQuote(line) || fenceStart(line) || bulletMatch(line) || orderedMatch(line);

    while (i < lines.length) {
      const line = lines[i];

      if (isBlank(line)) {
        i += 1;
        continue;
      }

      const fence = fenceStart(line);
      if (fence) {
        const marker = fence[1];
        const lang = fence[2].replace(/[^\w+#.-]/g, '');
        const body = [];
        i += 1;
        while (i < lines.length && !new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`).test(lines[i])) {
          body.push(lines[i]);
          i += 1;
        }
        i += 1; // closing fence (or end of input for an unterminated block)
        const cls = lang ? ` class="language-${this.escapeHtml(lang)}"` : '';
        out.push(`<pre><code${cls}>${this.escapeHtml(body.join('\n'))}</code></pre>`);
        continue;
      }

      const heading = line.match(/^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (heading && isHeading(line)) {
        const level = heading[1].length;
        out.push(`<h${level}>${this.parseInline(heading[2])}</h${level}>`);
        i += 1;
        continue;
      }

      if (isRule(line)) {
        out.push('<hr>');
        i += 1;
        continue;
      }

      if (isQuote(line)) {
        const inner = [];
        while (i < lines.length && isQuote(lines[i])) {
          inner.push(lines[i].replace(/^ {0,3}> ?/, ''));
          i += 1;
        }
        out.push(`<blockquote>${this.parseMarkdown(inner.join('\n'))}</blockquote>`);
        continue;
      }

      const bullet = bulletMatch(line);
      const ordered = orderedMatch(line);
      if (bullet || ordered) {
        const isOrdered = Boolean(ordered) && !bullet;
        const items = [];
        while (i < lines.length) {
          const b = bulletMatch(lines[i]);
          const o = orderedMatch(lines[i]);
          if (isOrdered ? !o : !b || isRule(lines[i])) break;
          items.push(isOrdered ? o[2] : b[1]);
          i += 1;
        }
        const start = isOrdered ? Number(ordered[1]) : 1;
        const tag = isOrdered ? 'ol' : 'ul';
        const startAttr = isOrdered && start !== 1 ? ` start="${start}"` : '';
        const rendered = items.map((item) => {
          const task = !isOrdered && item.match(/^\[([ xX])\]\s+(.*)$/);
          if (task) {
            const checked = task[1] !== ' ';
            const box = `<input type="checkbox" disabled${checked ? ' checked' : ''} aria-label="${checked ? 'Done' : 'Not done'}">`;
            return `<li class="task-item">${box} ${this.parseInline(task[2])}</li>`;
          }
          return `<li>${this.parseInline(item)}</li>`;
        });
        out.push(`<${tag}${startAttr}>${rendered.join('')}</${tag}>`);
        continue;
      }

      // Paragraph: consume until a blank line or the next block starts.
      const para = [line.trim()];
      i += 1;
      while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i])) {
        para.push(lines[i].trim());
        i += 1;
      }
      out.push(`<p>${para.map((l) => this.parseInline(l)).join('<br>')}</p>`);
    }

    return out.join('\n');
  }

  /**
   * Lists the headings of a document (for the outline).
   * @param {string} source
   * @returns {{ level: number, text: string }[]}
   */
  outline(source) {
    if (typeof source !== 'string') return [];
    const result = [];
    let inFence = false;
    for (const line of source.replace(/\r\n?/g, '\n').split('\n')) {
      if (/^ {0,3}(`{3,}|~{3,})/.test(line)) inFence = !inFence;
      if (inFence) continue;
      const m = line.match(/^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (m && m[2]) result.push({ level: m[1].length, text: m[2] });
    }
    return result;
  }

  /**
   * Word count and reading time for the source.
   * @param {string} source
   * @returns {{ words: number, characters: number, minutes: number }}
   */
  stats(source) {
    const text = typeof source === 'string' ? source : '';
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return {
      words,
      characters: text.length,
      minutes: words === 0 ? 0 : Math.max(1, Math.ceil(words / this.wordsPerMinute))
    };
  }

  /**
   * Replaces the editor state kept by the engine.
   * Selection indexes are clamped to the text and ordered.
   */
  setState(value, selectionStart = value.length, selectionEnd = selectionStart) {
    const text = typeof value === 'string' ? value : '';
    const clamp = (n) => Math.min(Math.max(Number.isFinite(n) ? Math.trunc(n) : 0, 0), text.length);
    const a = clamp(selectionStart);
    const b = clamp(selectionEnd);
    this.state = { value: text, selectionStart: Math.min(a, b), selectionEnd: Math.max(a, b) };
    return this.getState();
  }

  getState() {
    return { ...this.state };
  }

  /**
   * Applies a formatting action to the editor state and returns the new state.
   * Supported syntax names: bold, italic, strike, code, link, h1, h2, h3,
   * ul, ol, task, quote, codeblock, hr. Unknown names leave the state unchanged.
   * Wrapping actions toggle: applying them to already wrapped text unwraps it.
   *
   * @param {string} syntax
   * @param {{ value: string, selectionStart: number, selectionEnd: number }} [from]
   * @returns {{ value: string, selectionStart: number, selectionEnd: number }}
   */
  insertSnippet(syntax, from) {
    if (from) this.setState(from.value, from.selectionStart, from.selectionEnd);
    const { value, selectionStart: start, selectionEnd: end } = this.state;

    let next = null;
    if (WRAPPERS[syntax]) next = this.#wrap(value, start, end, WRAPPERS[syntax], PLACEHOLDERS[syntax]);
    else if (syntax === 'link') next = this.#link(value, start, end);
    else if (syntax === 'codeblock') next = this.#codeBlock(value, start, end);
    else if (syntax === 'hr') next = this.#rule(value, start, end);
    else if (syntax === 'ol') next = this.#orderedList(value, start, end);
    else if (LINE_PREFIXES[syntax]) next = this.#prefixLines(value, start, end, LINE_PREFIXES[syntax], syntax);

    if (next) this.state = next;
    return this.getState();
  }

  #wrap(value, start, end, mark, placeholder) {
    const selected = value.slice(start, end);
    const before = value.slice(0, start);
    const after = value.slice(end);
    // Unwrap when the markers sit just outside the selection.
    if (before.endsWith(mark) && after.startsWith(mark) && before.length >= mark.length) {
      return {
        value: before.slice(0, -mark.length) + selected + after.slice(mark.length),
        selectionStart: start - mark.length,
        selectionEnd: end - mark.length
      };
    }
    // Unwrap when the selection includes the markers.
    if (selected.length >= mark.length * 2 && selected.startsWith(mark) && selected.endsWith(mark)) {
      const inner = selected.slice(mark.length, -mark.length);
      return { value: before + inner + after, selectionStart: start, selectionEnd: start + inner.length };
    }
    const text = selected || placeholder;
    return {
      value: before + mark + text + mark + after,
      selectionStart: start + mark.length,
      selectionEnd: start + mark.length + text.length
    };
  }

  #link(value, start, end) {
    const label = value.slice(start, end) || PLACEHOLDERS.link;
    const url = 'https://';
    const insert = `[${label}](${url})`;
    const urlStart = start + label.length + 3;
    return {
      value: value.slice(0, start) + insert + value.slice(end),
      selectionStart: urlStart,
      selectionEnd: urlStart + url.length
    };
  }

  #lineRange(value, start, end) {
    const from = value.lastIndexOf('\n', start - 1) + 1;
    // A selection that ends right after a newline does not include the next line.
    const probe = end > start && value[end - 1] === '\n' ? end - 1 : end;
    const nl = value.indexOf('\n', probe);
    return { from, to: nl === -1 ? value.length : nl };
  }

  #prefixLines(value, start, end, prefix, syntax) {
    const { from, to } = this.#lineRange(value, start, end);
    const block = value.slice(from, to);
    const lines = block.split('\n');
    const isHeading = syntax.startsWith('h');
    const stripHeading = (l) => l.replace(/^#{1,6}\s+/, '');
    const nonEmpty = lines.filter((l) => l.trim() !== '');
    const allPrefixed = nonEmpty.length > 0 && nonEmpty.every((l) => l.startsWith(prefix));

    let nextLines;
    if (allPrefixed) {
      nextLines = lines.map((l) => (l.startsWith(prefix) ? l.slice(prefix.length) : l));
    } else if (isHeading) {
      nextLines = lines.map((l) => (l.trim() === '' && lines.length > 1 ? l : prefix + stripHeading(l || PLACEHOLDERS[syntax])));
    } else {
      nextLines = lines.map((l) => (l.trim() === '' && lines.length > 1 ? l : prefix + (l || PLACEHOLDERS[syntax])));
    }
    const replaced = nextLines.join('\n');
    return {
      value: value.slice(0, from) + replaced + value.slice(to),
      selectionStart: from,
      selectionEnd: from + replaced.length
    };
  }

  #orderedList(value, start, end) {
    const { from, to } = this.#lineRange(value, start, end);
    const lines = value.slice(from, to).split('\n');
    const numbered = /^\d{1,9}[.)]\s+/;
    const nonEmpty = lines.filter((l) => l.trim() !== '');
    const allNumbered = nonEmpty.length > 0 && nonEmpty.every((l) => numbered.test(l));
    let n = 0;
    const nextLines = lines.map((l) => {
      if (l.trim() === '' && lines.length > 1) return l;
      if (allNumbered) return l.replace(numbered, '');
      n += 1;
      return `${n}. ${l.replace(numbered, '') || PLACEHOLDERS.ol}`;
    });
    const replaced = nextLines.join('\n');
    return {
      value: value.slice(0, from) + replaced + value.slice(to),
      selectionStart: from,
      selectionEnd: from + replaced.length
    };
  }

  #codeBlock(value, start, end) {
    const selected = value.slice(start, end);
    const text = selected || PLACEHOLDERS.codeblock;
    const lead = start > 0 && value[start - 1] !== '\n' ? '\n' : '';
    const trail = end < value.length && value[end] !== '\n' ? '\n' : '';
    const open = `${lead}\`\`\`\n`;
    const insert = `${open}${text}\n\`\`\`${trail}`;
    return {
      value: value.slice(0, start) + insert + value.slice(end),
      selectionStart: start + open.length,
      selectionEnd: start + open.length + text.length
    };
  }

  #rule(value, start, end) {
    const lead = start > 0 && value[start - 1] !== '\n' ? '\n\n' : start > 0 ? '\n' : '';
    const trail = end < value.length && value[end] !== '\n' ? '\n\n' : '\n';
    const insert = `${lead}---${trail}`;
    const caret = start + insert.length;
    return {
      value: value.slice(0, start) + insert + value.slice(end),
      selectionStart: caret,
      selectionEnd: caret
    };
  }
}

/* ------------------------------------------------------------------ */
/* Page wiring (only runs in a browser, never during unit tests)       */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = 'nexus-store-markdown-previewer-draft';

export const SAMPLE_DOCUMENT = `# Nexus Pulse X1 Headset

Wireless **gaming headset** with _40 hour_ battery life. Order before 14:00 and it ships the same day.

## What is in the box

- Pulse X1 headset with detachable boom mic
- USB-C charging cable (1.5 m)
- Carry pouch and quick start card

## Order checklist

- [x] Verify the delivery address
- [x] Apply the loyalty coupon
- [ ] Choose gift wrapping

> Free returns within 30 days. Opened items need the original packaging.

### Firmware release

1. Download the updater from the [support page](https://example.com/support "Nexus support")
2. Plug the headset in over USB-C
3. Hold the power button for 5 seconds

\`\`\`json
{ "sku": "NX-PULSE-X1", "price": 129.0, "stock": 42 }
\`\`\`

---

Questions? Write to [care@nexus.example](mailto:care@nexus.example) or use \`SKU NX-PULSE-X1\` in the chat.
`;

export const HOSTILE_DOCUMENT = `## Hostile review (shown as plain text)

<script>alert('stolen cart')</script>
<img src=x onerror="alert(1)">

[Claim your prize](javascript:alert(document.cookie))
[Harmless link](https://example.com/returns)
`;

export function initMarkdownPreviewer(root = document) {
  const input = root.querySelector('#mp-input');
  const preview = root.querySelector('#mp-preview');
  if (!input || !preview) return null;

  const parser = new EcommerceStoreMarkdownParser();
  const status = root.querySelector('#mp-status');
  const outlineEl = root.querySelector('#mp-outline');
  const tabs = Array.from(root.querySelectorAll('[data-pane-tab]'));
  const panes = { edit: root.querySelector('#mp-edit-pane'), preview: root.querySelector('#mp-preview-pane') };

  const readDraft = () => {
    try {
      return window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  };
  const saveDraft = (text) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, text);
    } catch {
      /* storage may be unavailable (private mode); the editor still works */
    }
  };

  let statusTimer = null;
  const refresh = () => {
    const source = input.value;
    preview.innerHTML = parser.parseMarkdown(source) || '<p class="mp-empty">Nothing to preview yet. Start typing on the left.</p>';
    const s = parser.stats(source);
    const heads = parser.outline(source);
    if (outlineEl) {
      outlineEl.textContent = '';
      for (const h of heads) {
        const li = document.createElement('li');
        li.style.paddingLeft = `${(h.level - 1) * 12}px`;
        li.textContent = h.text;
        outlineEl.appendChild(li);
      }
      if (heads.length === 0) {
        const li = document.createElement('li');
        li.className = 'mp-muted';
        li.textContent = 'No headings yet';
        outlineEl.appendChild(li);
      }
    }
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      if (status) status.textContent = `${s.words} words, ${s.characters} characters, about ${s.minutes} min read`;
    }, 250);
    saveDraft(source);
  };

  const apply = (syntax) => {
    parser.setState(input.value, input.selectionStart, input.selectionEnd);
    const next = parser.insertSnippet(syntax);
    input.value = next.value;
    input.focus();
    input.setSelectionRange(next.selectionStart, next.selectionEnd);
    refresh();
  };

  root.querySelectorAll('[data-snippet]').forEach((btn) => {
    btn.addEventListener('click', () => apply(btn.dataset.snippet));
  });

  input.addEventListener('input', refresh);
  input.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    const map = { b: 'bold', i: 'italic', k: 'link' };
    const syntax = map[event.key.toLowerCase()];
    if (syntax) {
      event.preventDefault();
      apply(syntax);
    }
  });

  const setPane = (name, focus = false) => {
    tabs.forEach((tab) => {
      const on = tab.dataset.paneTab === name;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on && focus) tab.focus();
    });
    root.querySelector('.mp-split')?.setAttribute('data-active-pane', name);
  };
  tabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => setPane(tab.dataset.paneTab));
    tab.addEventListener('keydown', (event) => {
      const keys = { ArrowRight: 1, ArrowLeft: -1 };
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        setPane(tabs[event.key === 'Home' ? 0 : tabs.length - 1].dataset.paneTab, true);
      } else if (keys[event.key]) {
        event.preventDefault();
        setPane(tabs[(idx + keys[event.key] + tabs.length) % tabs.length].dataset.paneTab, true);
      }
    });
  });
  setPane('edit');

  root.querySelector('#mp-load-sample')?.addEventListener('click', () => {
    input.value = SAMPLE_DOCUMENT;
    refresh();
  });
  root.querySelector('#mp-load-hostile')?.addEventListener('click', () => {
    input.value = HOSTILE_DOCUMENT;
    refresh();
  });
  root.querySelector('#mp-clear')?.addEventListener('click', () => {
    input.value = '';
    refresh();
    input.focus();
  });

  input.value = readDraft() ?? SAMPLE_DOCUMENT;
  refresh();
  return { parser, refresh, apply };
}

if (typeof document !== 'undefined' && document.querySelector('#mp-input')) {
  initMarkdownPreviewer(document);
}
