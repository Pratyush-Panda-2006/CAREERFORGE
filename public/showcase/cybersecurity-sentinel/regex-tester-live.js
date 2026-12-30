/* Cybersecurity Sentinel: threat hunting pattern lab (live regex tester). Pure engine first, DOM wiring at the bottom. */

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

export class CybersecuritySentinelRegexTester {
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
        if (seg.kind === 'note') return `<span class="sn-trunc">${escapeHtml(seg.text)}</span>`;
        const tone = `sn-m${seg.tone}`;
        if (seg.kind === 'empty') {
          return `<span class="sn-empty ${tone}" title="${escapeHtml(seg.label)}" aria-label="${escapeHtml(seg.label)}"></span>`;
        }
        return `<mark class="sn-mark ${tone}" title="${escapeHtml(seg.label)}">${escapeHtml(seg.text)}</mark>`;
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
      ph.className = 'sn-placeholder';
      ph.textContent = 'No log data to show yet.';
      outEl.appendChild(ph);
      return;
    }
    for (const seg of segments) {
      if (seg.kind === 'text') {
        outEl.appendChild(document.createTextNode(seg.text));
      } else if (seg.kind === 'note') {
        const note = document.createElement('span');
        note.className = 'sn-trunc';
        note.textContent = seg.text;
        outEl.appendChild(note);
      } else if (seg.kind === 'empty') {
        const tick = document.createElement('span');
        tick.className = `sn-empty sn-m${seg.tone}`;
        tick.title = seg.label;
        tick.setAttribute('aria-label', seg.label);
        outEl.appendChild(tick);
      } else {
        const mark = document.createElement('mark');
        mark.className = `sn-mark sn-m${seg.tone}`;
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
        if (i === 2) td.className = 'sn-code';
        tr.appendChild(td);
      });
      const gtd = document.createElement('td');
      if (m.groups.length === 0) {
        const none = document.createElement('span');
        none.className = 'sn-none';
        none.textContent = 'no groups';
        gtd.appendChild(none);
      } else {
        const wrap = document.createElement('ul');
        wrap.className = 'sn-pills';
        wrap.setAttribute('aria-label', `Capture groups for match ${m.number + 1}`);
        m.groups.forEach((g) => {
          const li = document.createElement('li');
          li.className = 'sn-pill' + (g.matched ? '' : ' sn-pill-miss');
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
      td.className = 'sn-more';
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

export const THREAT_PRESETS = [
  {
    id: 'ssh',
    label: 'SSH failed logins',
    pattern: 'Failed password for (?:invalid user )?(?<user>\\w+) from (?<ip>\\d{1,3}(?:\\.\\d{1,3}){3}) port (?<port>\\d+)',
    flags: 'g',
    text: 'Dec 30 02:14:07 bastion sshd[2210]: Failed password for root from 203.0.113.45 port 51122 ssh2\nDec 30 02:14:09 bastion sshd[2210]: Failed password for invalid user admin from 198.51.100.7 port 40391 ssh2\nDec 30 02:15:31 bastion sshd[2244]: Accepted publickey for deploy from 192.0.2.18 port 60022 ssh2\nDec 30 02:16:02 bastion sshd[2251]: Failed password for oracle from 203.0.113.45 port 51190 ssh2\nDec 30 02:16:40 bastion sshd[2260]: Failed password for guest from 203.0.113 port 22 ssh2'
  },
  {
    id: 'cve',
    label: 'CVE identifiers',
    pattern: '\\bCVE-(?<year>(?:19|20)\\d{2})-(?<seq>\\d{4,7})\\b',
    flags: 'gi',
    text: 'Advisory feed, patch Tuesday\nCVE-2024-3094 xz backdoor, critical\ncve-2021-44228 Log4Shell, exploited in the wild\nCVE-2023-4863 libwebp heap overflow\nCVE-24-1234 is malformed\nCVE-2022-123 has too few digits'
  },
  {
    id: 'hash',
    label: 'File hashes (MD5 and SHA-256)',
    pattern: '\\b(?<algo>md5|sha256)[:=](?<digest>[0-9a-f]{32}(?:[0-9a-f]{32})?)\\b',
    flags: 'gi',
    text: 'IOC list\nmd5:d41d8cd98f00b204e9800998ecf8427e dropper.exe\nSHA256=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 loader.dll\nmd5:9e107d9d372bb6826bd81d3542a419d6 beacon.bin\nmd5:da39a3ee5e6b4b0d3255bfef95601890afd80709 is a SHA-1 length, rejected'
  },
  {
    id: 'urls',
    label: 'Proxy URLs',
    pattern: '(?<scheme>https?)://(?<host>[\\w.-]+)(?::(?<port>\\d+))?(?<path>/[^\\s"]*)?',
    flags: 'g',
    text: 'GET http://login-paypa1.example.net/verify?id=7 blocked\nGET https://intranet.corp.test:8443/admin/login allowed\nGET http://203.0.113.9/dl/payload.exe blocked\nCONNECT ftp://files.example.org/readme ignored\nGET https://cdn.example.com allowed'
  },
  {
    id: 'alerts',
    label: 'SIEM alert lines',
    pattern: '^(?<time>\\d{2}:\\d{2}:\\d{2}) (?<sev>CRIT|HIGH|MED|LOW) (?<rule>[A-Z]+-\\d+) (?<msg>.+)$',
    flags: 'gm',
    text: '09:14:02 CRIT IDS-4012 Possible reverse shell on web-03\n09:15:47 HIGH FW-2210 Port scan from 198.51.100.7\n09:16:10 low AV-0031 lowercase severity is ignored\n09:18:33 MED AUTH-118 Impossible travel for user priya\n09:19:05 LOW DNS-77 Unusual TXT query volume\n-- end of shift export --'
  }
];

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-regex-tester]');
  if (root) {
    const tester = new CybersecuritySentinelRegexTester();
    mountRegexTester(root, tester, THREAT_PRESETS);
    window.CybersecuritySentinelRegexTester = tester;
  }
}
