const ALLOWED_FLAGS = new Set(['g', 'i', 'm', 's', 'u']);

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class SaasLaunchpadRegexTester {
  constructor() {
    this.regex = null;
    this.error = null;
    this.pattern = '';
    this.flags = '';
  }

  compilePattern(pattern, flags = 'g') {
    const cleanFlags = Array.from(new Set(String(flags).split('').filter((f) => ALLOWED_FLAGS.has(f)))).join('');
    this.pattern = String(pattern);
    this.flags = cleanFlags;
    if (!this.pattern) {
      this.regex = null;
      this.error = null;
      return { ok: true, regex: null, error: null };
    }
    try {
      this.regex = new RegExp(this.pattern, cleanFlags);
      this.error = null;
      return { ok: true, regex: this.regex, error: null };
    } catch (err) {
      this.regex = null;
      this.error = err.message;
      return { ok: false, regex: null, error: err.message };
    }
  }

  findMatches(text) {
    if (!this.regex || this.error) return [];
    const input = String(text);
    const matches = [];
    if (this.regex.global) {
      const re = new RegExp(this.regex.source, this.regex.flags);
      let m;
      while ((m = re.exec(input)) !== null) {
        matches.push({
          match: m[0],
          index: m.index,
          end: m.index + m[0].length,
          groups: m.slice(1),
        });
        if (m[0].length === 0) {
          re.lastIndex += 1;
        }
      }
    } else {
      const m = this.regex.exec(input);
      if (m) {
        matches.push({
          match: m[0],
          index: m.index,
          end: m.index + m[0].length,
          groups: m.slice(1),
        });
      }
    }
    return matches;
  }

  highlightMatches(text, matches = []) {
    const input = String(text);
    if (!matches.length) return escapeHtml(input);
    let out = '';
    let cursor = 0;
    matches.forEach((m, i) => {
      if (m.index < cursor) return;
      out += escapeHtml(input.slice(cursor, m.index));
      const cls = i % 2 === 0 ? 'hl-a' : 'hl-b';
      out += `<mark class="${cls}">${escapeHtml(m.match)}</mark>`;
      cursor = m.end;
    });
    out += escapeHtml(input.slice(cursor));
    return out;
  }
}

if (typeof document !== 'undefined') {
  const tester = new SaasLaunchpadRegexTester();
  const patternInput = document.getElementById('patternInput');
  const testText = document.getElementById('testText');
  const flagCbs = Array.from(document.querySelectorAll('.flag-cb'));
  const errorBanner = document.getElementById('errorBanner');
  const highlightOutput = document.getElementById('highlightOutput');
  const matchCount = document.getElementById('matchCount');
  const groupTableBody = document.getElementById('groupTableBody');

  const update = () => {
    const flags = flagCbs.filter((cb) => cb.checked).map((cb) => cb.value).join('');
    const result = tester.compilePattern(patternInput.value, flags);
    if (!result.ok) {
      errorBanner.hidden = false;
      errorBanner.textContent = `Syntax error: ${result.error}`;
      matchCount.textContent = '0';
      highlightOutput.textContent = testText.value;
      groupTableBody.innerHTML = '';
      return;
    }
    errorBanner.hidden = true;
    const matches = tester.findMatches(testText.value);
    matchCount.textContent = String(matches.length);

    const frag = document.createDocumentFragment();
    const rawText = String(testText.value);
    let cursor = 0;
    matches.forEach((m, i) => {
      if (m.index < cursor) return;
      if (m.index > cursor) {
        frag.appendChild(document.createTextNode(rawText.slice(cursor, m.index)));
      }
      const mark = document.createElement('mark');
      mark.className = i % 2 === 0 ? 'hl-a' : 'hl-b';
      mark.textContent = m.match;
      frag.appendChild(mark);
      cursor = m.end;
    });
    if (cursor < rawText.length) {
      frag.appendChild(document.createTextNode(rawText.slice(cursor)));
    }
    highlightOutput.replaceChildren(frag);

    const rowsFrag = document.createDocumentFragment();
    matches.forEach((m, idx) => {
      const tr = document.createElement('tr');
      const tdIdx = document.createElement('td');
      tdIdx.textContent = `#${idx + 1}`;
      const tdPos = document.createElement('td');
      tdPos.textContent = String(m.index);
      const tdMatch = document.createElement('td');
      tdMatch.textContent = m.match;
      const tdGroups = document.createElement('td');
      if (m.groups.length) {
        m.groups.forEach((g, gi) => {
          const pill = document.createElement('span');
          pill.className = 'group-pill';
          pill.textContent = `$${gi + 1}: ${g ?? 'undefined'}`;
          tdGroups.appendChild(pill);
        });
      } else {
        tdGroups.textContent = '—';
      }
      tr.append(tdIdx, tdPos, tdMatch, tdGroups);
      rowsFrag.appendChild(tr);
    });
    groupTableBody.replaceChildren(rowsFrag);
  };

  patternInput?.addEventListener('input', update);
  testText?.addEventListener('input', update);
  flagCbs.forEach((cb) => cb.addEventListener('change', update));
  update();
}
