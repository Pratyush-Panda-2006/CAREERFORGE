/* Apex Zero hypercar: telemetry log pattern lab (live regex tester). Pure engine first, DOM wiring at the bottom. */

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

function quantifierAt(pattern, i) {
  const ch = pattern[i];
  if (ch === '+' || ch === '*') return true;
  if (ch === '{') {
    const close = pattern.indexOf('}', i);
    if (close === -1) return false;
    const body = pattern.slice(i + 1, close);
    const comma = body.indexOf(',');
    if (comma === -1) return false;
    const lo = body.slice(0, comma);
    const hi = body.slice(comma + 1);
    const digits = (s) => s.length > 0 && [...s].every((c) => c >= '0' && c <= '9');
    return digits(lo) && (hi === '' || digits(hi));
  }
  return false;
}

/**
 * Heuristic: a group that contains a quantifier and is itself repeated without an upper bound,
 * for example a nested "plus inside plus". Scans the source once, no regular expressions involved.
 */
export function looksRisky(pattern) {
  if (typeof pattern !== 'string') return false;
  const stack = [];
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') { i++; continue; }
    if (inClass) {
      if (ch === ']') inClass = false;
      continue;
    }
    if (ch === '[') { inClass = true; continue; }
    if (ch === '(') { stack.push(false); continue; }
    if (ch === ')') {
      const inner = stack.length ? stack.pop() : false;
      const repeated = quantifierAt(pattern, i + 1);
      if (inner && repeated) return true;
      if (stack.length && (inner || repeated)) stack[stack.length - 1] = true;
      continue;
    }
    if (stack.length && quantifierAt(pattern, i)) stack[stack.length - 1] = true;
  }
  return false;
}

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Turn "Invalid regular expression: /x/: Unterminated group" into a short, capitalised message. */
export function cleanErrorMessage(err) {
  const raw = err && err.message ? String(err.message) : 'Invalid regular expression';
  const prefix = 'Invalid regular expression:';
  let tail = raw.startsWith(prefix) ? raw.slice(prefix.length).trim() : raw;
  if (tail.startsWith('/')) {
    const cut = tail.lastIndexOf(': ');
    if (cut !== -1) tail = tail.slice(cut + 2).trim();
  }
  if (!tail) tail = raw;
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

function extractGroupNames(pattern) {
  const names = [];
  const marker = '(?<';
  let at = pattern.indexOf(marker);
  while (at !== -1) {
    const close = pattern.indexOf('>', at);
    const name = close === -1 ? '' : pattern.slice(at + marker.length, close);
    const first = name.charAt(0);
    const valid = name !== '' && first !== '=' && first !== '!' && [...name].every((c) => /[\w$]/.test(c));
    if (valid) names.push(name);
    at = pattern.indexOf(marker, at + marker.length);
  }
  return names;
}

function advanceIndex(text, index, unicode) {
  if (unicode && index < text.length) {
    const code = text.codePointAt(index);
    return index + (code > 0xffff ? 2 : 1);
  }
  return index + 1;
}

function buildMatch(m, number) {
  const indices = m.indices || null;
  const nameByIndex = {};
  if (m.groups) {
    for (const name of Object.keys(m.groups)) {
      for (let i = 1; i < m.length; i++) {
        const pair = indices && indices.groups ? indices.groups[name] : null;
        const same = pair
          ? indices[i] && indices[i][0] === pair[0] && indices[i][1] === pair[1]
          : true;
        if (same && m[i] === m.groups[name] && !nameByIndex[i]) {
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

export class AutomotiveHypercarRegexTester {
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
   * Compile a pattern. Never throws: returns { ok, empty, flags, error, risky, groupNames }.
   * An empty pattern means "nothing to test" and is not an error.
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
    if (pattern === '') return this.status();

    try {
      // Scan globally (with indices when available); the visible flag set decides how many matches are kept.
      const scanFlags = (norm.flags.includes('g') ? norm.flags : norm.flags + 'g') + (indicesSupported() ? 'd' : '');
      this.regex = new RegExp(pattern, scanFlags);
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
    return {
      ok: !this.error,
      empty: this.source === '' && !this.error,
      flags: this.flags,
      error: this.error,
      risky: this.risky,
      groupNames: this.groupNames.slice()
    };
  }

  /** Find matches in text. Returns [] without a valid pattern. Zero-length matches advance, so it never loops. */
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
      if (m[0] === '') re.lastIndex = advanceIndex(input, re.lastIndex, unicode);
      if (++guard > this.maxMatches * 4 + input.length + 8) break;
    }
    return matches;
  }

  /**
   * Split text into plain and match segments: [{ kind: 'text'|'match'|'empty', text, tone, label }].
   * The DOM layer renders these with createElement/textContent, so no markup is ever parsed.
   */
  highlightSegments(text, matches) {
    const str = typeof text === 'string' ? text : text == null ? '' : String(text);
    const list = Array.isArray(matches) ? matches : [];
    const segments = [];
    const limit = this.lastRun && this.lastRun.truncated ? this.lastRun.analysedLength : str.length;
    const view = limit < str.length ? str.slice(0, limit) : str;
    let cursor = 0;
    for (const match of list) {
      if (!match || !Number.isInteger(match.index)) continue;
      const start = Math.max(match.index, cursor);
      const end = Math.min(match.index + match.text.length, view.length);
      if (start > view.length) break;
      if (start > cursor) segments.push({ kind: 'text', text: view.slice(cursor, start) });
      const tone = match.number % 2 === 0 ? 0 : 1;
      const label = `Match ${match.number + 1}`;
      if (end <= start) {
        segments.push({ kind: 'empty', text: '', tone, label: `${label}: empty match` });
        cursor = start;
      } else {
        segments.push({ kind: 'match', text: view.slice(start, end), tone, label });
        cursor = end;
      }
    }
    if (cursor < view.length) segments.push({ kind: 'text', text: view.slice(cursor) });
    if (this.lastRun && this.lastRun.truncated) {
      segments.push({ kind: 'note', text: ` ... (${str.length - view.length} more characters not scanned)` });
    }
    return segments;
  }

  /** Escaped HTML string for the same segments (for export or tests); the page itself never parses it. */
  highlightMatches(text, matches) {
    return this.highlightSegments(text, matches)
      .map((seg) => {
        if (seg.kind === 'text') return escapeHtml(seg.text);
        if (seg.kind === 'note') return `<span class="ax-trunc">${escapeHtml(seg.text)}</span>`;
        const tone = `ax-m${seg.tone}`;
        if (seg.kind === 'empty') {
          return `<span class="ax-empty ${tone}" title="${escapeHtml(seg.label)}" aria-label="${escapeHtml(seg.label)}"></span>`;
        }
        return `<mark class="ax-mark ${tone}" title="${escapeHtml(seg.label)}">${escapeHtml(seg.text)}</mark>`;
      })
      .join('');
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

  function renderOutput(text, matches) {
    outEl.textContent = '';
    const segments = tester.highlightSegments(text, matches);
    if (!segments.length) {
      const ph = document.createElement('span');
      ph.className = 'ax-placeholder';
      ph.textContent = 'Nothing to show yet.';
      outEl.appendChild(ph);
      return;
    }
    for (const seg of segments) {
      if (seg.kind === 'text') {
        outEl.appendChild(document.createTextNode(seg.text));
      } else if (seg.kind === 'note') {
        const note = document.createElement('span');
        note.className = 'ax-trunc';
        note.textContent = seg.text;
        outEl.appendChild(note);
      } else if (seg.kind === 'empty') {
        const tick = document.createElement('span');
        tick.className = `ax-empty ax-m${seg.tone}`;
        tick.title = seg.label;
        tick.setAttribute('aria-label', seg.label);
        outEl.appendChild(tick);
      } else {
        const mark = document.createElement('mark');
        mark.className = `ax-mark ax-m${seg.tone}`;
        mark.title = seg.label;
        mark.textContent = seg.text;
        outEl.appendChild(mark);
      }
    }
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
    renderOutput(text, matches);

    const notes = [];
    if (status.risky) notes.push(`This pattern repeats a group that already repeats, which can backtrack badly, so only the first ${RISKY_TEXT_LIMIT} characters are scanned.`);
    if (tester.lastRun.truncated && !status.risky) notes.push(`Only the first ${tester.lastRun.analysedLength} characters were scanned.`);
    if (tester.lastRun.capped) notes.push(`Stopped after ${tester.maxMatches} matches.`);
    warnEl.hidden = notes.length === 0;
    warnEl.textContent = notes.join(' ');

    renderTable(matches);
    countEl.textContent = status.error || !tester.regex ? '' : `${matches.length} match${matches.length === 1 ? '' : 'es'}`;
    liveEl.textContent = tester.summarize(matches);
  }

  function renderTable(matches) {
    tbody.textContent = '';
    emptyEl.hidden = matches.length > 0;
    matches.slice(0, MAX_ROWS).forEach((m) => {
      const tr = document.createElement('tr');
      const cells = [String(m.number + 1), `${m.index}-${m.end}`, m.text === '' ? '(empty)' : m.text];
      cells.forEach((value, i) => {
        const td = document.createElement(i === 0 ? 'th' : 'td');
        if (i === 0) td.scope = 'row';
        td.textContent = value;
        if (i === 2) td.className = 'ax-code';
        tr.appendChild(td);
      });
      const gtd = document.createElement('td');
      if (m.groups.length === 0) {
        const none = document.createElement('span');
        none.className = 'ax-none';
        none.textContent = 'no groups';
        gtd.appendChild(none);
      } else {
        const wrap = document.createElement('ul');
        wrap.className = 'ax-pills';
        wrap.setAttribute('aria-label', `Capture groups for match ${m.number + 1}`);
        m.groups.forEach((g) => {
          const li = document.createElement('li');
          li.className = 'ax-pill' + (g.matched ? '' : ' ax-pill-miss');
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
      td.className = 'ax-more';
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

export const TELEMETRY_PRESETS = [
  {
    id: 'laps',
    label: 'Lap time entries',
    pattern: 'LAP (\\d{1,2}) (\\d):(\\d{2})\\.(\\d{3})',
    flags: 'g',
    text: 'LAP 1 1:42.381 out-lap, tyres cold\nLAP 2 1:38.774 push\nLAP 12 1:37.052 session fastest\nLAP x 1:40.000 bad lap number\nLAP 14 1:39.5 missing milliseconds'
  },
  {
    id: 'faults',
    label: 'Diagnostic fault codes',
    pattern: '\\b(?<system>[PBCU])(?<code>[0-3][0-9A-F]{3})\\b',
    flags: 'g',
    text: 'Fault log, 14:02 pit lane\nP0A80 battery pack cell imbalance\nC0035 front left wheel speed sensor\nU0100 lost comms with the motor controller\nB1000 body module reset\nX9999 is not a valid system letter\nP0A8 is one character short'
  },
  {
    id: 'tyres',
    label: 'Tyre pressure and temperature',
    pattern: '(?<corner>FL|FR|RL|RR) (?<psi>\\d{2}(?:\\.\\d)?) psi (?<temp>\\d{2,3})C',
    flags: 'gi',
    text: 'FL 31.5 psi 92C\nFR 31.4 psi 94C\nRL 29.8 psi 101C\nrr 30.0 psi 99c\nFL 4 psi 20C is a sensor glitch'
  },
  {
    id: 'radio',
    label: 'Pit radio callers',
    pattern: '^(?<caller>ENG|DRV|PIT): (?<message>.+)$',
    flags: 'gm',
    text: 'ENG: Box this lap for new tyres.\nDRV: Copy, boxing.\n(static)\nPIT: Tyres ready in bay four.\nDRV: Pushing now.\nengine: lowercase callers are ignored'
  },
  {
    id: 'chassis',
    label: 'Chassis numbers',
    pattern: '\\b(?<maker>[A-HJ-NPR-Z0-9]{3})(?<attrs>[A-HJ-NPR-Z0-9]{6})(?<serial>[A-HJ-NPR-Z0-9]{8})\\b',
    flags: 'g',
    text: 'Chassis plate: APX1Z0HC5R1000417 on the carbon monocoque.\nTest mule: APX1Z0HC5R1000042\nBad plate with a letter I: APX1Z0HI5R1000417\nShort: APX1Z0'
  }
];

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-regex-tester]');
  if (root) {
    const tester = new AutomotiveHypercarRegexTester();
    mountRegexTester(root, tester, TELEMETRY_PRESETS);
    window.AutomotiveHypercarRegexTester = tester;
  }
}
