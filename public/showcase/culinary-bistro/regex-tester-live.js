/* Culinary Bistro: live regular expression tester. Pure engine first, DOM wiring at the bottom. */

export const SUPPORTED_FLAGS = ['g', 'i', 'm', 's', 'u'];
export const FLAG_ORDER = 'gimsu';
export const MAX_TEXT_LENGTH = 20000;
export const MAX_MATCHES = 500;
export const RISKY_TEXT_LIMIT = 256;

const FLAG_NAMES = {
  g: 'global',
  i: 'ignore case',
  m: 'multiline',
  s: 'dot matches newline',
  u: 'unicode'
};

export function describeFlag(flag) {
  return FLAG_NAMES[flag] || 'unknown flag';
}

/** Order flags canonically (g, i, m, s, u), drop duplicates, report unknown ones. */
export function normalizeFlags(flags) {
  const raw = typeof flags === 'string' ? flags : Array.isArray(flags) ? flags.join('') : '';
  const seen = new Set();
  const unknown = [];
  const duplicated = [];
  for (const ch of raw) {
    if (!SUPPORTED_FLAGS.includes(ch)) {
      if (!unknown.includes(ch)) unknown.push(ch);
      continue;
    }
    if (seen.has(ch)) {
      if (!duplicated.includes(ch)) duplicated.push(ch);
      continue;
    }
    seen.add(ch);
  }
  const flagString = [...FLAG_ORDER].filter((f) => seen.has(f)).join('');
  return { flags: flagString, unknown, duplicated };
}

/** Heuristic: a quantified group that itself contains a quantifier, e.g. (a+)+ or (\w*)*. */
export function looksRisky(pattern) {
  if (typeof pattern !== 'string') return false;
  return /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,\d*\})/.test(pattern);
}

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Turn the engine's "Invalid regular expression: /x/: Unterminated group" into a short message. */
export function cleanErrorMessage(err) {
  const raw = err && err.message ? String(err.message) : 'Invalid regular expression';
  const m = raw.match(/^Invalid regular expression:\s*(?:\/.*\/[a-z]*:?\s*)?(.*)$/is);
  const tail = m && m[1] ? m[1].trim() : raw;
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

let supportsIndices = null;
function indicesSupported() {
  if (supportsIndices === null) {
    try {
      new RegExp('a', 'd');
      supportsIndices = true;
    } catch (e) {
      supportsIndices = false;
    }
  }
  return supportsIndices;
}

export class CulinaryBistroRegexTester {
  constructor(options = {}) {
    this.maxMatches = Number.isInteger(options.maxMatches) && options.maxMatches > 0 ? options.maxMatches : MAX_MATCHES;
    this.maxTextLength = Number.isInteger(options.maxTextLength) && options.maxTextLength > 0 ? options.maxTextLength : MAX_TEXT_LENGTH;
    this.regex = null;
    this.source = '';
    this.flags = '';
    this.error = null;
    this.risky = false;
    this.groupNames = [];
    this.lastRun = { truncated: false, capped: false, textLength: 0, analysedLength: 0 };
  }

  /**
   * Compile a pattern. Never throws: returns { ok, flags, error, risky }.
   * An empty pattern is treated as "nothing to test" and is not an error.
   */
  compilePattern(pattern, flags = '') {
    const norm = normalizeFlags(flags);
    this.regex = null;
    this.error = null;
    this.source = typeof pattern === 'string' ? pattern : '';
    this.flags = norm.flags;
    this.risky = false;
    this.groupNames = [];

    if (typeof pattern !== 'string') {
      this.error = 'Pattern must be a string';
      return this.status();
    }
    if (norm.unknown.length) {
      this.error = `Unsupported flag${norm.unknown.length > 1 ? 's' : ''}: ${norm.unknown.join(', ')}. Use g, i, m, s or u`;
      return this.status();
    }
    if (norm.duplicated.length) {
      this.error = `Repeated flag${norm.duplicated.length > 1 ? 's' : ''}: ${norm.duplicated.join(', ')}`;
      return this.status();
    }
    if (pattern === '') {
      return this.status();
    }

    try {
      // Always scan globally and with indices internally; the visible flag set only decides how many matches we keep.
      const scanFlags = (norm.flags.includes('g') ? norm.flags : norm.flags + 'g') + (indicesSupported() ? 'd' : '');
      this.regex = new RegExp(pattern, scanFlags);
      // Validate the user's own flag set too, so e.g. unicode-only syntax errors are reported once.
      new RegExp(pattern, norm.flags);
      this.groupNames = extractGroupNames(pattern);
      this.risky = looksRisky(pattern);
    } catch (err) {
      this.regex = null;
      this.error = cleanErrorMessage(err);
    }
    return this.status();
  }

  status() {
    return { ok: !this.error, empty: this.source === '' && !this.error, flags: this.flags, error: this.error, risky: this.risky, groupNames: this.groupNames.slice() };
  }

  /** Find matches in text. Returns [] when there is no valid pattern. Handles zero-length matches without looping. */
  findMatches(text) {
    const str = typeof text === 'string' ? text : text == null ? '' : String(text);
    this.lastRun = { truncated: false, capped: false, textLength: str.length, analysedLength: 0 };
    if (!this.regex || str === '') return [];

    let input = str;
    const limit = this.risky ? Math.min(RISKY_TEXT_LIMIT, this.maxTextLength) : this.maxTextLength;
    if (input.length > limit) {
      input = input.slice(0, limit);
      this.lastRun.truncated = true;
    }
    this.lastRun.analysedLength = input.length;

    const globalMode = this.flags.includes('g');
    const unicode = this.flags.includes('u');
    const re = new RegExp(this.regex.source, this.regex.flags);
    const matches = [];
    let guard = 0;
    let m;
    while ((m = re.exec(input)) !== null) {
      matches.push(buildMatch(m, matches.length));
      if (!globalMode) break;
      if (matches.length >= this.maxMatches) {
        this.lastRun.capped = true;
        break;
      }
      if (m[0] === '') {
        re.lastIndex = advanceIndex(input, re.lastIndex, unicode);
      }
      if (++guard > this.maxMatches * 4 + input.length + 8) break;
    }
    return matches;
  }

  /** Split text into plain and matched pieces (no HTML involved). */
  highlightSegments(text, matches) {
    const str = typeof text === 'string' ? text : text == null ? '' : String(text);
    const list = Array.isArray(matches) ? matches : [];
    const segments = [];
    let cursor = 0;
    const limit = this.lastRun && this.lastRun.analysedLength ? Math.max(this.lastRun.analysedLength, 0) : str.length;
    const view = limit && limit < str.length && this.lastRun.truncated ? str.slice(0, limit) : str;
    for (const match of list) {
      if (!match || !Number.isInteger(match.index)) continue;
      const start = Math.max(match.index, cursor);
      const end = Math.min(match.index + match.text.length, view.length);
      if (start > view.length) break;
      if (start > cursor) segments.push({ text: view.slice(cursor, start), match: null, empty: false });
      const label = `Match ${match.number + 1}`;
      if (end <= start) {
        segments.push({ text: '', match: match.number, empty: true, label });
        cursor = start;
      } else {
        segments.push({ text: view.slice(start, end), match: match.number, empty: false, label });
        cursor = end;
      }
    }
    if (cursor < view.length) segments.push({ text: view.slice(cursor), match: null, empty: false });
    if (this.lastRun.truncated) segments.push({ text: ` ... (${str.length - view.length} more characters not scanned)`, match: null, empty: false, note: true });
    return segments;
  }

  /** Build escaped HTML for text with <mark> wrappers around each match (alternating colour classes). The page itself renders with DOM nodes. */
  highlightMatches(text, matches) {
    return this.highlightSegments(text, matches).map((seg) => {
      if (seg.note) return `<span class="cb-trunc">${escapeHtml(seg.text)}</span>`;
      if (seg.match === null) return escapeHtml(seg.text);
      const tone = seg.match % 2 === 0 ? 'cb-m0' : 'cb-m1';
      if (seg.empty) return `<span class="cb-empty ${tone}" title="${seg.label}: empty match" aria-label="${seg.label}, empty match"></span>`;
      return `<mark class="cb-mark ${tone}" title="${seg.label}">${escapeHtml(seg.text)}</mark>`;
    }).join('');
  }

  /** One-line summary for the live region. */
  summarize(matches) {
    if (this.error) return `Pattern error: ${this.error}`;
    if (!this.regex) return 'Enter a pattern to start testing.';
    const n = Array.isArray(matches) ? matches.length : 0;
    if (n === 0) return 'No matches.';
    const groups = matches.reduce((sum, m) => sum + m.groups.length, 0);
    const base = `${n} match${n === 1 ? '' : 'es'}${this.lastRun.capped ? ' (capped)' : ''}, ${groups} capture group value${groups === 1 ? '' : 's'}.`;
    return base;
  }
}

function advanceIndex(text, index, unicode) {
  if (unicode && index < text.length) {
    const code = text.codePointAt(index);
    return index + (code > 0xffff ? 2 : 1);
  }
  return index + 1;
}

function extractGroupNames(pattern) {
  const names = [];
  const re = /\(\?<([A-Za-z_$][\w$]*)>/g;
  let m;
  while ((m = re.exec(pattern)) !== null) names.push(m[1]);
  return names;
}

function buildMatch(m, number) {
  const indices = m.indices || null;
  const nameByIndex = {};
  if (m.groups && indices && indices.groups) {
    for (const name of Object.keys(indices.groups)) {
      const pair = indices.groups[name];
      for (let i = 1; i < m.length; i++) {
        if (indices[i] && pair && indices[i][0] === pair[0] && indices[i][1] === pair[1] && m[i] === m.groups[name] && !nameByIndex[i]) {
          nameByIndex[i] = name;
          break;
        }
      }
    }
  } else if (m.groups) {
    for (const name of Object.keys(m.groups)) {
      for (let i = 1; i < m.length; i++) {
        if (m[i] === m.groups[name] && !nameByIndex[i]) {
          nameByIndex[i] = name;
          break;
        }
      }
    }
  }
  const groups = [];
  for (let i = 1; i < m.length; i++) {
    const value = m[i];
    const pair = indices && indices[i] ? indices[i] : null;
    groups.push({
      number: i,
      name: nameByIndex[i] || null,
      matched: value !== undefined,
      text: value === undefined ? '' : value,
      start: pair ? pair[0] : null,
      end: pair ? pair[1] : null
    });
  }
  return { number, index: m.index, end: m.index + m[0].length, text: m[0], groups };
}

/* ------------------------------------------------------------------ */
/* DOM wiring                                                          */
/* ------------------------------------------------------------------ */

export function mountRegexTester(root, tester, presets) {
  const $ = (role) => root.querySelector(`[data-role="${role}"]`);
  const patternEl = $('pattern');
  const textEl = $('text');
  const outEl = $('output');
  const bannerEl = $('error');
  const warnEl = $('warn');
  const tbody = $('rows');
  const liveEl = $('live');
  const countEl = $('count');
  const presetEl = $('preset');
  const flagEls = Array.from(root.querySelectorAll('[data-flag]'));
  const flagStrEl = $('flag-string');
  const emptyEl = $('table-empty');
  const MAX_ROWS = 100;

  function currentFlags() {
    return flagEls.filter((el) => el.checked).map((el) => el.dataset.flag).join('');
  }

  function render() {
    const status = tester.compilePattern(patternEl.value, currentFlags());
    const text = textEl.value;
    flagStrEl.textContent = status.flags;

    if (status.error) {
      bannerEl.hidden = false;
      bannerEl.textContent = status.error;
      patternEl.setAttribute('aria-invalid', 'true');
    } else {
      bannerEl.hidden = true;
      bannerEl.textContent = '';
      patternEl.removeAttribute('aria-invalid');
    }

    const matches = tester.findMatches(text);
    renderOutput(tester.highlightSegments(text, matches));

    const notes = [];
    if (status.risky) notes.push(`This pattern nests quantifiers, which can backtrack badly, so only the first ${RISKY_TEXT_LIMIT} characters are scanned.`);
    if (tester.lastRun.truncated && !status.risky) notes.push(`Only the first ${tester.lastRun.analysedLength} characters were scanned.`);
    if (tester.lastRun.capped) notes.push(`Stopped after ${tester.maxMatches} matches.`);
    warnEl.hidden = notes.length === 0;
    warnEl.textContent = notes.join(' ');

    renderTable(matches);
    const summary = tester.summarize(matches);
    countEl.textContent = status.error || !tester.regex ? '' : `${matches.length} match${matches.length === 1 ? '' : 'es'}`;
    liveEl.textContent = summary;
  }

  function renderOutput(segments) {
    outEl.textContent = '';
    if (!segments.length) {
      const ph = document.createElement('span');
      ph.className = 'cb-placeholder';
      ph.textContent = 'Nothing to show yet.';
      outEl.appendChild(ph);
      return;
    }
    segments.forEach((seg) => {
      if (seg.match === null) {
        if (seg.note) {
          const note = document.createElement('span');
          note.className = 'cb-trunc';
          note.textContent = seg.text;
          outEl.appendChild(note);
        } else {
          outEl.appendChild(document.createTextNode(seg.text));
        }
        return;
      }
      const tone = seg.match % 2 === 0 ? 'cb-m0' : 'cb-m1';
      const el = document.createElement(seg.empty ? 'span' : 'mark');
      el.className = (seg.empty ? 'cb-empty ' : 'cb-mark ') + tone;
      if (seg.empty) {
        el.title = `${seg.label}: empty match`;
        el.setAttribute('aria-label', `${seg.label}, empty match`);
      } else {
        el.title = seg.label;
        el.textContent = seg.text;
      }
      outEl.appendChild(el);
    });
  }

  function renderTable(matches) {
    tbody.textContent = '';
    emptyEl.hidden = matches.length > 0;
    matches.slice(0, MAX_ROWS).forEach((m) => {
      const tr = document.createElement('tr');
      const cells = [
        String(m.number + 1),
        `${m.index}-${m.end}`,
        m.text === '' ? '(empty)' : m.text
      ];
      cells.forEach((value, i) => {
        const td = document.createElement(i === 0 ? 'th' : 'td');
        if (i === 0) td.scope = 'row';
        td.textContent = value;
        if (i === 2) td.className = 'cb-code';
        tr.appendChild(td);
      });
      const gtd = document.createElement('td');
      if (m.groups.length === 0) {
        const none = document.createElement('span');
        none.className = 'cb-none';
        none.textContent = 'no groups';
        gtd.appendChild(none);
      } else {
        const wrap = document.createElement('ul');
        wrap.className = 'cb-pills';
        wrap.setAttribute('aria-label', `Capture groups for match ${m.number + 1}`);
        m.groups.forEach((g) => {
          const li = document.createElement('li');
          li.className = 'cb-pill' + (g.matched ? '' : ' cb-pill-miss');
          const key = document.createElement('b');
          key.textContent = g.name ? `$${g.number} ${g.name}` : `$${g.number}`;
          const val = document.createElement('span');
          val.textContent = g.matched ? (g.text === '' ? '(empty)' : g.text) : 'did not participate';
          li.append(key, val);
          wrap.appendChild(li);
        });
        gtd.appendChild(wrap);
      }
      tr.appendChild(gtd);
      tbody.appendChild(tr);
    });
    if (matches.length > MAX_ROWS) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 4;
      td.className = 'cb-more';
      td.textContent = `Showing the first ${MAX_ROWS} of ${matches.length} matches.`;
      tr.appendChild(td);
      tbody.appendChild(tr);
    }
  }

  function applyPreset(id) {
    const preset = (presets || []).find((p) => p.id === id);
    if (!preset) return;
    patternEl.value = preset.pattern;
    textEl.value = preset.text;
    flagEls.forEach((el) => {
      el.checked = preset.flags.includes(el.dataset.flag);
    });
    render();
  }

  (presets || []).forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    presetEl.appendChild(opt);
  });
  presetEl.addEventListener('change', () => applyPreset(presetEl.value));
  patternEl.addEventListener('input', render);
  textEl.addEventListener('input', render);
  flagEls.forEach((el) => el.addEventListener('change', render));

  const reset = $('reset');
  if (reset) {
    reset.addEventListener('click', () => {
      presetEl.value = (presets && presets[0] && presets[0].id) || '';
      applyPreset(presetEl.value);
      patternEl.focus();
    });
  }

  if (presets && presets.length) {
    presetEl.value = presets[0].id;
    applyPreset(presets[0].id);
  } else {
    render();
  }
  return { render, applyPreset };
}

export const BISTRO_PRESETS = [
  {
    id: 'booking',
    label: 'Reservation requests',
    pattern: '(?<name>[A-Z][a-z]+) party of (?<size>\\d{1,2}) at (?<hour>1[0-2]|0?[1-9]):(?<min>\\d{2}) ?(?<ampm>am|pm)',
    flags: 'g',
    text: 'Patel party of 4 at 7:30 pm\nOkafor party of 12 at 6:00 pm\nwalk-in, no booking\nLindqvist party of 2 at 9:15 pm\nlate call: Ruiz party of 6 at 25:00 pm'
  },
  {
    id: 'price',
    label: 'Menu prices',
    pattern: "^(\\w[\\w ']+?)\\s+\\.{2,}\\s+\\$(\\d+)\\.(\\d{2})$",
    flags: 'gm',
    text: "Burrata and blood orange .... $14.50\nDuck confit ............ $28.00\nChef's tasting ......... $85.00\nTonight: ask your server\nLemon tart ............. $9.50"
  },
  {
    id: 'allergen',
    label: 'Allergen tags on tickets',
    pattern: '\\[(GF|DF|V|VG|NF)(?:\\/(GF|DF|V|VG|NF))?\\]',
    flags: 'gi',
    text: 'T12 risotto [gf]\nT04 caesar [DF/GF] no croutons\nT09 pad thai [nf]\nT15 tasting menu [VG/NF]\nT02 steak, no tags\nT18 soup [ve]'
  },
  {
    id: 'phone',
    label: 'Takeaway phone orders',
    pattern: '\\(?(\\d{3})\\)?[ .-](\\d{3})[ .-](\\d{4})\\s*:\\s*(\\d+)\\s*x\\s*([\\w ]+)',
    flags: 'g',
    text: '(415) 555-0132: 2 x Margherita\n415.555.0188: 1 x Truffle gnocchi\n555-0199: 3 x Tiramisu\n(212) 555-0107: 4 x House salad'
  },
  {
    id: 'cellar',
    label: 'Wine cellar labels',
    pattern: '(?<producer>[A-Z][\\w\u00e2\u00e9 ]+?) (?<vintage>(?:19|20)\\d{2}) (?<region>Rioja|Chablis|Barolo|Napa|Mosel)',
    flags: 'gu',
    text: 'Faiveley 2019 Chablis\nMarques 2016 Rioja\nGaja 2015 Barolo\nSchloss 2021 Mosel\nHouse red, vintage unknown\nCh\u00e2teau Lune 1998 Napa'
  }
];

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-regex-tester]');
  if (root) {
    const tester = new CulinaryBistroRegexTester();
    mountRegexTester(root, tester, BISTRO_PRESETS);
    window.CulinaryBistroRegexTester = tester;
  }
}
