/* TerraInitia field desk: live regular expression tester. Pure engine first, DOM wiring at the bottom. */

export const SUPPORTED_FLAGS = ['g', 'i', 'm', 's', 'u'];
export const FLAG_ORDER = 'gimsu';
export const MAX_TEXT_LENGTH = 20000;
export const MAX_MATCHES = 400;
export const RISKY_TEXT_LIMIT = 200;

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

/** Order flags canonically (g, i, m, s, u), drop repeats and report unknown or repeated ones. */
export function normalizeFlags(flags) {
  const raw = typeof flags === 'string' ? flags : Array.isArray(flags) ? flags.join('') : '';
  const seen = new Set();
  const unknown = [];
  const duplicated = [];
  for (const ch of raw) {
    if (!SUPPORTED_FLAGS.includes(ch)) {
      if (!unknown.includes(ch)) unknown.push(ch);
    } else if (seen.has(ch)) {
      if (!duplicated.includes(ch)) duplicated.push(ch);
    } else {
      seen.add(ch);
    }
  }
  return { flags: [...FLAG_ORDER].filter((f) => seen.has(f)).join(''), unknown, duplicated };
}

/** Heuristic: a group that contains a quantifier and is itself quantified. */
export function looksRisky(pattern) {
  if (typeof pattern !== 'string') return false;
  return /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,\d*\})/.test(pattern);
}

/** Shorten "Invalid regular expression: /x/: Unterminated group" to the useful tail. */
export function cleanErrorMessage(err) {
  const raw = err && err.message ? String(err.message) : 'Invalid regular expression';
  const m = raw.match(/^Invalid regular expression:\s*(?:\/.*\/[a-z]*:?\s*)?(.*)$/is);
  const tail = m && m[1] ? m[1].trim() : raw;
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

let indicesFlagSupported = null;
function hasIndicesFlag() {
  if (indicesFlagSupported === null) {
    try {
      new RegExp('a', 'd');
      indicesFlagSupported = true;
    } catch (e) {
      indicesFlagSupported = false;
    }
  }
  return indicesFlagSupported;
}

function nextIndex(text, index, unicode) {
  if (unicode && index < text.length && text.codePointAt(index) > 0xffff) return index + 2;
  return index + 1;
}

function groupNamesOf(pattern) {
  const names = [];
  const re = /\(\?<([A-Za-z_$][\w$]*)>/g;
  let m;
  while ((m = re.exec(pattern)) !== null) names.push(m[1]);
  return names;
}

function buildMatch(m, number) {
  const indices = m.indices || null;
  const named = {};
  if (m.groups) {
    for (const name of Object.keys(m.groups)) {
      for (let i = 1; i < m.length; i++) {
        if (named[i] || m[i] !== m.groups[name]) continue;
        const pair = indices && indices.groups ? indices.groups[name] : null;
        if (indices && pair && (!indices[i] || indices[i][0] !== pair[0] || indices[i][1] !== pair[1])) continue;
        named[i] = name;
        break;
      }
    }
  }
  const groups = [];
  for (let i = 1; i < m.length; i++) {
    const pair = indices && indices[i] ? indices[i] : null;
    groups.push({
      number: i,
      name: named[i] || null,
      matched: m[i] !== undefined,
      text: m[i] === undefined ? '' : m[i],
      start: pair ? pair[0] : null,
      end: pair ? pair[1] : null
    });
  }
  return { number, index: m.index, end: m.index + m[0].length, text: m[0], groups };
}

export class NonprofitImpactRegexTester {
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

  /** Compile a pattern. Never throws: returns { ok, empty, flags, error, risky, groupNames }. Empty pattern is not an error. */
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
    } else if (norm.unknown.length) {
      this.error = `Unsupported flag${norm.unknown.length > 1 ? 's' : ''}: ${norm.unknown.join(', ')}. Use g, i, m, s or u`;
    } else if (norm.duplicated.length) {
      this.error = `Repeated flag${norm.duplicated.length > 1 ? 's' : ''}: ${norm.duplicated.join(', ')}`;
    } else if (pattern !== '') {
      try {
        new RegExp(pattern, norm.flags);
        // Scan with the global flag (and indices when available) whatever the visible flags say.
        const scan = (norm.flags.includes('g') ? norm.flags : norm.flags + 'g') + (hasIndicesFlag() ? 'd' : '');
        this.regex = new RegExp(pattern, scan);
        this.groupNames = groupNamesOf(pattern);
        this.risky = looksRisky(pattern);
      } catch (err) {
        this.regex = null;
        this.error = cleanErrorMessage(err);
      }
    }
    return this.status();
  }

  status() {
    return {
      ok: !this.error,
      empty: this.source === '' && !this.error,
      flags: this.flags,
      error: this.error,
      risky: this.risky,
      groupNames: this.groupNames.slice()
    };
  }

  /** Find matches. Empty array when there is no valid pattern. Zero-length matches never loop forever. */
  findMatches(text) {
    const str = typeof text === 'string' ? text : text == null ? '' : String(text);
    this.lastRun = { truncated: false, capped: false, textLength: str.length, analysedLength: 0 };
    if (!this.regex || str === '') return [];

    const limit = this.risky ? Math.min(RISKY_TEXT_LIMIT, this.maxTextLength) : this.maxTextLength;
    let input = str;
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
      if (m[0] === '') re.lastIndex = nextIndex(input, re.lastIndex, unicode);
      if (++guard > this.maxMatches * 4 + input.length + 8) break;
    }
    return matches;
  }

  /**
   * Split text into plain data segments for rendering: { text, matchNumber|null, tone, empty }.
   * No markup is produced, so the caller can use textContent only. Tone alternates 0 / 1 per match.
   */
  highlightMatches(text, matches) {
    const str = typeof text === 'string' ? text : text == null ? '' : String(text);
    const list = Array.isArray(matches) ? matches : [];
    const scanned = this.lastRun && this.lastRun.truncated ? this.lastRun.analysedLength : str.length;
    const view = str.slice(0, scanned);
    const segments = [];
    let cursor = 0;
    for (const match of list) {
      if (!match || !Number.isInteger(match.index) || typeof match.text !== 'string') continue;
      const start = Math.max(match.index, cursor);
      const end = Math.min(match.index + match.text.length, view.length);
      if (start > view.length) break;
      if (start > cursor) segments.push({ text: view.slice(cursor, start), matchNumber: null, tone: null, empty: false });
      const tone = match.number % 2;
      if (end <= start) {
        segments.push({ text: '', matchNumber: match.number, tone, empty: true });
        cursor = start;
      } else {
        segments.push({ text: view.slice(start, end), matchNumber: match.number, tone, empty: false });
        cursor = end;
      }
    }
    if (cursor < view.length) segments.push({ text: view.slice(cursor), matchNumber: null, tone: null, empty: false });
    return segments;
  }

  /** One-line summary for the live region. */
  summarize(matches) {
    if (this.error) return `Pattern error: ${this.error}`;
    if (!this.regex) return 'Enter a pattern to start testing.';
    const n = Array.isArray(matches) ? matches.length : 0;
    if (n === 0) return 'No matches.';
    const groups = matches.reduce((sum, m) => sum + m.groups.length, 0);
    return `${n} match${n === 1 ? '' : 'es'}${this.lastRun.capped ? ' (capped)' : ''}, ${groups} capture group value${groups === 1 ? '' : 's'}.`;
  }
}

/* ------------------------------------------------------------------ */
/* DOM wiring (uses textContent / createElement only)                  */
/* ------------------------------------------------------------------ */

export function mountRegexTester(root, tester, presets) {
  const $ = (role) => root.querySelector(`[data-role="${role}"]`);
  const patternEl = $('pattern');
  const textEl = $('text');
  const outEl = $('output');
  const errorEl = $('error');
  const noteEl = $('note');
  const rowsEl = $('rows');
  const liveEl = $('live');
  const countEl = $('count');
  const presetEl = $('preset');
  const flagStrEl = $('flag-string');
  const emptyEl = $('table-empty');
  const flagEls = Array.from(root.querySelectorAll('[data-flag]'));
  const MAX_ROWS = 80;

  const currentFlags = () => flagEls.filter((el) => el.checked).map((el) => el.dataset.flag).join('');

  function renderOutput(text, matches) {
    outEl.textContent = '';
    const segments = tester.highlightMatches(text, matches);
    if (segments.length === 0) {
      const hint = document.createElement('span');
      hint.className = 'rx-placeholder';
      hint.textContent = 'Nothing to show yet.';
      outEl.appendChild(hint);
      return;
    }
    for (const seg of segments) {
      if (seg.matchNumber === null) {
        outEl.appendChild(document.createTextNode(seg.text));
        continue;
      }
      const label = `Match ${seg.matchNumber + 1}`;
      if (seg.empty) {
        const bar = document.createElement('span');
        bar.className = `rx-empty rx-t${seg.tone}`;
        bar.title = `${label}: empty match`;
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', `${label}, empty match`);
        outEl.appendChild(bar);
      } else {
        const mark = document.createElement('mark');
        mark.className = `rx-mark rx-t${seg.tone}`;
        mark.title = label;
        mark.textContent = seg.text;
        outEl.appendChild(mark);
      }
    }
    if (tester.lastRun.truncated) {
      const more = document.createElement('span');
      more.className = 'rx-trunc';
      more.textContent = ` ... (${tester.lastRun.textLength - tester.lastRun.analysedLength} more characters not scanned)`;
      outEl.appendChild(more);
    }
  }

  function cell(tag, value, className) {
    const el = document.createElement(tag);
    el.textContent = value;
    if (className) el.className = className;
    return el;
  }

  function renderTable(matches) {
    rowsEl.textContent = '';
    emptyEl.hidden = matches.length > 0;
    matches.slice(0, MAX_ROWS).forEach((m) => {
      const tr = document.createElement('tr');
      const head = cell('th', String(m.number + 1));
      head.scope = 'row';
      tr.appendChild(head);
      tr.appendChild(cell('td', `${m.index}-${m.end}`));
      tr.appendChild(cell('td', m.text === '' ? '(empty)' : m.text, 'rx-code'));
      const gtd = document.createElement('td');
      if (m.groups.length === 0) {
        gtd.appendChild(cell('span', 'no groups', 'rx-none'));
      } else {
        const list = document.createElement('ul');
        list.className = 'rx-pills';
        list.setAttribute('aria-label', `Capture groups for match ${m.number + 1}`);
        m.groups.forEach((g) => {
          const li = document.createElement('li');
          li.className = 'rx-pill' + (g.matched ? '' : ' rx-pill-miss');
          li.appendChild(cell('b', g.name ? `$${g.number} ${g.name}` : `$${g.number}`));
          li.appendChild(cell('span', g.matched ? (g.text === '' ? '(empty)' : g.text) : 'did not participate'));
          list.appendChild(li);
        });
        gtd.appendChild(list);
      }
      tr.appendChild(gtd);
      rowsEl.appendChild(tr);
    });
    if (matches.length > MAX_ROWS) {
      const tr = document.createElement('tr');
      const td = cell('td', `Showing the first ${MAX_ROWS} of ${matches.length} matches.`, 'rx-more');
      td.colSpan = 4;
      tr.appendChild(td);
      rowsEl.appendChild(tr);
    }
  }

  function render() {
    const status = tester.compilePattern(patternEl.value, currentFlags());
    const text = textEl.value;
    flagStrEl.textContent = status.flags;

    errorEl.hidden = !status.error;
    errorEl.textContent = status.error || '';
    if (status.error) patternEl.setAttribute('aria-invalid', 'true');
    else patternEl.removeAttribute('aria-invalid');

    const matches = tester.findMatches(text);
    renderOutput(text, matches);

    const notes = [];
    if (status.risky) notes.push(`Nested quantifiers can backtrack badly, so only the first ${RISKY_TEXT_LIMIT} characters are scanned.`);
    else if (tester.lastRun.truncated) notes.push(`Only the first ${tester.lastRun.analysedLength} characters were scanned.`);
    if (tester.lastRun.capped) notes.push(`Stopped after ${tester.maxMatches} matches.`);
    noteEl.hidden = notes.length === 0;
    noteEl.textContent = notes.join(' ');

    renderTable(matches);
    countEl.textContent = status.error || !tester.regex ? '' : `${matches.length} match${matches.length === 1 ? '' : 'es'}`;
    liveEl.textContent = tester.summarize(matches);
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

export const FIELD_PRESETS = [
  {
    id: 'plots',
    label: 'Planting plot codes',
    pattern: '\\b([A-Z]{2})-(\\d{3})-([NSEW])\\b',
    flags: 'g',
    text: 'Plot sheet, Borneo cluster:\nBR-014-N sapling survival 91%\nBR-015-E needs replanting\nSU-102-W mangrove row\nbr-016-s lowercase typo\nXY-12-N missing digit'
  },
  {
    id: 'grants',
    label: 'Grant reference IDs',
    pattern: '^(?<year>20\\d{2})-(?<region>AMZ|CNG|SEA|MDG)-(?<seq>\\d{4})$',
    flags: 'gm',
    text: '2026-AMZ-0412\n2026-SEA-0087\n2025-CNG-1203\n2026-XXX-0001 unknown region\n2024-MDG-0555'
  },
  {
    id: 'coords',
    label: 'GPS waypoints',
    pattern: '(-?\\d{1,2}\\.\\d{3,6}),\\s*(-?\\d{1,3}\\.\\d{3,6})',
    flags: 'g',
    text: 'Camp: -3.4653, -62.2159\nNursery: 0.5214, 116.4012\nRidge: -18.9137, 47.5361\nBad point: 91.0, 12.0'
  },
  {
    id: 'species',
    label: 'Species and counts',
    pattern: '(\\p{Lu}[\\p{L}]+ \\p{Ll}[\\p{L}]+)\\s*[x\\u00d7]\\s*(\\d+)',
    flags: 'gu',
    text: 'Shorea leprosula x 1200\nSwietenia macrophylla \u00d7 340\nRhizophora mucronata x 5600\nlowercase genus x 7'
  },
  {
    id: 'volunteers',
    label: 'Volunteer sign-up lines',
    pattern: '^(?<name>[A-Z][a-z]+(?: [A-Z][a-z]+)?) <(?<mail>[\\w.+-]+@[\\w-]+\\.[a-z]{2,})> \\((?<days>\\d+) days?\\)$',
    flags: 'gm',
    text: 'Amara Okafor <amara@example.org> (5 days)\nLuis Cruz <luis@example.org> (1 day)\nbroken entry <nomail> (2 days)\nMei Tan <mei.tan@example.org> (12 days)'
  }
];

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-regex-tester]');
  if (root) {
    const tester = new NonprofitImpactRegexTester();
    mountRegexTester(root, tester, FIELD_PRESETS);
    window.NonprofitImpactRegexTester = tester;
  }
}
