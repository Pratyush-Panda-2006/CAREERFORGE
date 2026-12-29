export class SupplyChainLogisticsRegexTester {
  constructor() {
    this.regex = null;
  }

  compilePattern(pattern, flags = 'g') {
    const allowed = ['g', 'i', 'm', 's', 'u'];
    const cleanFlags = [...new Set(String(flags).split(''))]
      .filter((f) => allowed.includes(f))
      .join('');
    try {
      this.regex = new RegExp(pattern, cleanFlags);
      return { ok: true, regex: this.regex, error: null };
    } catch (err) {
      this.regex = null;
      return { ok: false, regex: null, error: err.message };
    }
  }

  findMatches(text) {
    if (!this.regex) return [];
    const source = String(text ?? '');
    const results = [];
    const re = new RegExp(this.regex.source, this.regex.flags);

    if (!re.global) {
      const m = re.exec(source);
      if (m) {
        results.push({
          match: m[0],
          index: m.index,
          end: m.index + m[0].length,
          groups: m.slice(1),
        });
      }
      return results;
    }

    let m;
    let safety = 0;
    while ((m = re.exec(source)) !== null && safety < 500) {
      safety += 1;
      results.push({
        match: m[0],
        index: m.index,
        end: m.index + m[0].length,
        groups: m.slice(1),
      });
      if (m[0].length === 0) {
        re.lastIndex += 1;
      }
    }
    return results;
  }

  highlightMatches(text, matches) {
    const source = String(text ?? '');
    if (!Array.isArray(matches) || matches.length === 0) {
      return [{ type: 'text', value: source }];
    }
    const segments = [];
    let cursor = 0;
    matches.forEach((m, i) => {
      if (m.index < cursor) return;
      if (m.index > cursor) {
        segments.push({ type: 'text', value: source.slice(cursor, m.index) });
      }
      segments.push({
        type: 'match',
        value: source.slice(m.index, m.end),
        alt: i % 2 === 1,
      });
      cursor = m.end;
    });
    if (cursor < source.length) {
      segments.push({ type: 'text', value: source.slice(cursor) });
    }
    return segments;
  }
}

if (typeof document !== 'undefined') {
  const tester = new SupplyChainLogisticsRegexTester();
  const patternEl = document.getElementById('rx-pattern');
  const textEl = document.getElementById('rx-text');
  const errorEl = document.getElementById('rx-error');
  const highlightEl = document.getElementById('rx-highlight');
  const groupsEl = document.getElementById('rx-groups');
  const countEl = document.getElementById('rx-count');
  const flagBoxes = Array.from(document.querySelectorAll('.flags-group input[type="checkbox"]'));

  const getFlags = () => flagBoxes.filter((cb) => cb.checked).map((cb) => cb.value).join('');

  const render = () => {
    const compiled = tester.compilePattern(patternEl.value, getFlags());
    if (!compiled.ok) {
      errorEl.hidden = false;
      errorEl.textContent = `Invalid regular expression: ${compiled.error}`;
      highlightEl.textContent = textEl.value;
      groupsEl.replaceChildren();
      countEl.textContent = '0';
      return;
    }

    errorEl.hidden = true;
    const matches = tester.findMatches(textEl.value);
    countEl.textContent = String(matches.length);

    const frag = document.createDocumentFragment();
    tester.highlightMatches(textEl.value, matches).forEach((seg) => {
      if (seg.type === 'match') {
        const mark = document.createElement('mark');
        mark.className = seg.alt ? 'rx-hit alt' : 'rx-hit';
        mark.textContent = seg.value || '∅';
        frag.appendChild(mark);
      } else {
        frag.appendChild(document.createTextNode(seg.value));
      }
    });
    highlightEl.replaceChildren(frag);

    const rows = matches.map((m) => {
      const tr = document.createElement('tr');

      const tdMatch = document.createElement('td');
      tdMatch.textContent = m.match || '∅';

      const tdIdx = document.createElement('td');
      tdIdx.textContent = String(m.index);

      const tdGroups = document.createElement('td');
      if (m.groups.length === 0) {
        tdGroups.textContent = '—';
      } else {
        m.groups.forEach((g, idx) => {
          const pill = document.createElement('span');
          pill.className = 'group-pill';
          pill.textContent = `$${idx + 1}: ${g === undefined ? 'undefined' : g}`;
          tdGroups.appendChild(pill);
        });
      }

      tr.append(tdMatch, tdIdx, tdGroups);
      return tr;
    });
    groupsEl.replaceChildren(...rows);
  };

  patternEl.addEventListener('input', render);
  textEl.addEventListener('input', render);
  flagBoxes.forEach((cb) => cb.addEventListener('change', render));
  render();
}
