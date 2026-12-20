export class HealthVitalityRegexTester {
  constructor() {
    this.regex = null;
    this.error = null;
    this.pattern = '';
    this.flags = '';
  }

  compilePattern(pattern, flags = 'g') {
    const allowedFlags = new Set(['g', 'i', 'm', 's', 'u', 'y', 'd']);
    const cleanFlags = [...new Set(String(flags).split('').filter((f) => allowedFlags.has(f)))].join('');
    this.pattern = String(pattern);
    this.flags = cleanFlags;

    if (!this.pattern) {
      this.regex = null;
      this.error = null;
      return { valid: true, regex: null, error: null };
    }

    try {
      this.regex = new RegExp(this.pattern, cleanFlags);
      this.error = null;
      return { valid: true, regex: this.regex, error: null };
    } catch (err) {
      this.regex = null;
      this.error = err.message;
      return { valid: false, regex: null, error: err.message };
    }
  }

  findMatches(text) {
    const input = String(text);
    if (!this.regex) return [];

    const matches = [];
    if (this.regex.global || this.regex.sticky) {
      const re = new RegExp(this.regex.source, this.regex.flags);
      let m;
      while ((m = re.exec(input)) !== null) {
        matches.push({
          match: m[0],
          index: m.index,
          length: m[0].length,
          groups: m.slice(1),
          namedGroups: m.groups ? { ...m.groups } : null,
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
          length: m[0].length,
          groups: m.slice(1),
          namedGroups: m.groups ? { ...m.groups } : null,
        });
      }
    }
    return matches;
  }

  highlightMatches(text, matches) {
    const input = String(text);
    if (!Array.isArray(matches) || matches.length === 0) {
      return [{ text: input, isMatch: false, matchIndex: -1 }];
    }

    const segments = [];
    let cursor = 0;
    matches.forEach((m, idx) => {
      if (m.index > cursor) {
        segments.push({ text: input.slice(cursor, m.index), isMatch: false, matchIndex: -1 });
      }
      if (m.length > 0) {
        segments.push({ text: input.slice(m.index, m.index + m.length), isMatch: true, matchIndex: idx });
      }
      cursor = Math.max(cursor, m.index + m.length);
    });
    if (cursor < input.length) {
      segments.push({ text: input.slice(cursor), isMatch: false, matchIndex: -1 });
    }
    return segments;
  }
}

if (typeof document !== 'undefined') {
  const tester = new HealthVitalityRegexTester();
  const patternInput = document.getElementById('patternInput');
  const flagBoxes = document.querySelectorAll('.flag-box');
  const textInput = document.getElementById('textInput');
  const errorBox = document.getElementById('errorBox');
  const highlightBox = document.getElementById('highlightBox');
  const matchCount = document.getElementById('matchCount');
  const groupList = document.getElementById('groupList');

  const evaluate = () => {
    const flags = Array.from(flagBoxes)
      .filter((b) => b.checked)
      .map((b) => b.value)
      .join('');

    const compiled = tester.compilePattern(patternInput.value, flags);
    if (!compiled.valid) {
      errorBox.textContent = `Syntax Error: ${compiled.error}`;
      errorBox.hidden = false;
      highlightBox.textContent = textInput.value;
      matchCount.textContent = '0 matches';
      groupList.replaceChildren();
      return;
    }

    errorBox.hidden = true;
    const matches = tester.findMatches(textInput.value);
    const segments = tester.highlightMatches(textInput.value, matches);

    highlightBox.replaceChildren();
    for (const seg of segments) {
      if (seg.isMatch) {
        const mark = document.createElement('mark');
        mark.className = 'match-hl';
        mark.textContent = seg.text;
        highlightBox.appendChild(mark);
      } else {
        highlightBox.appendChild(document.createTextNode(seg.text));
      }
    }

    matchCount.textContent = `${matches.length} match${matches.length === 1 ? '' : 'es'}`;
    groupList.replaceChildren();
    matches.forEach((m, i) => {
      const card = document.createElement('div');
      card.className = 'group-card';
      const title = document.createElement('strong');
      title.textContent = `Match #${i + 1} @ ${m.index}: "${m.match}"`;
      card.appendChild(title);

      if (m.groups.length > 0) {
        m.groups.forEach((g, gi) => {
          const span = document.createElement('span');
          span.textContent = `Group $${gi + 1}: ${g === undefined ? 'undefined' : `"${g}"`}`;
          card.appendChild(span);
        });
      } else {
        const span = document.createElement('span');
        span.textContent = 'No capture groups';
        card.appendChild(span);
      }
      groupList.appendChild(card);
    });
  };

  patternInput.addEventListener('input', evaluate);
  textInput.addEventListener('input', evaluate);
  flagBoxes.forEach((b) => b.addEventListener('change', evaluate));

  evaluate();
}
