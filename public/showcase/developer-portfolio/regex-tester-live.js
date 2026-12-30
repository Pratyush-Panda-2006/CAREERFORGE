/* DevCraft portfolio: live regular expression tester. Pure engine first, DOM wiring at the bottom. */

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

export class DeveloperPortfolioRegexTester {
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

  /** Build safe HTML for text with <mark> wrappers around each match (alternating colour classes). */
  highlightMatches(text, matches) {
    const str = typeof text === 'string' ? text : text == null ? '' : String(text);
    const list = Array.isArray(matches) ? matches : [];
    let html = '';
    let cursor = 0;
    const limit = this.lastRun && this.lastRun.analysedLength ? Math.max(this.lastRun.analysedLength, 0) : str.length;
    const view = limit && limit < str.length && this.lastRun.truncated ? str.slice(0, limit) : str;
    for (const match of list) {
      if (!match || !Number.isInteger(match.index)) continue;
      const start = Math.max(match.index, cursor);
      const end = Math.min(match.index + match.text.length, view.length);
      if (start > view.length) break;
      html += escapeHtml(view.slice(cursor, start));
      const tone = match.number % 2 === 0 ? 'rx-m0' : 'rx-m1';
      const label = `Match ${match.number + 1}`;
      if (end <= start) {
        html += `<span class="rx-empty ${tone}" title="${label}: empty match" aria-label="${label}, empty match"></span>`;
        cursor = start;
      } else {
        html += `<mark class="rx-mark ${tone}" title="${label}">${escapeHtml(view.slice(start, end))}</mark>`;
        cursor = end;
      }
    }
    html += escapeHtml(view.slice(cursor));
    if (this.lastRun.truncated) {
      html += `<span class="rx-trunc"> ... (${str.length - view.length} more characters not scanned)</span>`;
    }
    return html;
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
    outEl.innerHTML = tester.highlightMatches(text, matches) || '<span class="rx-placeholder">Nothing to show yet.</span>';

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
        if (i === 2) td.className = 'rx-code';
        tr.appendChild(td);
      });
      const gtd = document.createElement('td');
      if (m.groups.length === 0) {
        const none = document.createElement('span');
        none.className = 'rx-none';
        none.textContent = 'no groups';
        gtd.appendChild(none);
      } else {
        const wrap = document.createElement('ul');
        wrap.className = 'rx-pills';
        wrap.setAttribute('aria-label', `Capture groups for match ${m.number + 1}`);
        m.groups.forEach((g) => {
          const li = document.createElement('li');
          li.className = 'rx-pill' + (g.matched ? '' : ' rx-pill-miss');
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
      td.className = 'rx-more';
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

export const PORTFOLIO_PRESETS = [
  {
    id: 'semver',
    label: 'Release tags (semver)',
    pattern: '\\bv(\\d+)\\.(\\d+)\\.(\\d+)(?:-([\\w.]+))?\\b',
    flags: 'g',
    text: 'Releases:\nv1.4.2 stable\nv2.0.0-rc.1 candidate\nv2.0.0 final\nv1.4 is not a full version\nnightly-2026.12.30 is ignored'
  },
  {
    id: 'log',
    label: 'Server log lines',
    pattern: '^(\\d{2}:\\d{2}:\\d{2}) \\[(INFO|WARN|ERROR)\\] (\\w+): (.+)$',
    flags: 'gm',
    text: '09:14:02 [INFO] api: listening on :8080\n09:14:07 [WARN] cache: eviction rate 12%\nmalformed line without a level\n09:15:31 [ERROR] db: connection reset by peer'
  },
  {
    id: 'commit',
    label: 'Conventional commits',
    pattern: '^(?<type>feat|fix|perf|docs)(?:\\((?<scope>[\\w-]+)\\))?(?<breaking>!)?: (?<subject>.+)$',
    flags: 'gm',
    text: 'feat(parser): stream tokens lazily\nfix: handle empty config file\nperf(cache)!: switch to sharded LRU\nchore: bump dependencies\ndocs(readme): add build badge'
  },
  {
    id: 'trace',
    label: 'Stack trace frames',
    pattern: 'at (?:(?<fn>[\\w.$<>]+) )?\\(?(?<file>[\\w./-]+):(?<line>\\d+):(?<col>\\d+)\\)?',
    flags: 'g',
    text: 'TypeError: x is undefined\n    at parseHeader (src/http/parser.js:88:17)\n    at Server.onData (src/server.js:142:9)\n    at src/main.js:12:3'
  },
  {
    id: 'hex',
    label: 'Hex colours in CSS',
    pattern: '#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})\\b',
    flags: 'gi',
    text: '--bg: #0d1117;\n--card: #161B22;\n--accent: #3fb950;\n--short: #fff;\n--bad: #12345g;'
  }
];

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-regex-tester]');
  if (root) {
    const tester = new DeveloperPortfolioRegexTester();
    mountRegexTester(root, tester, PORTFOLIO_PRESETS);
    window.DeveloperPortfolioRegexTester = tester;
  }
}
