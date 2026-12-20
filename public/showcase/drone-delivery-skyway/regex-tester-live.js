export class DroneDeliverySkywayRegexTester {
  compilePattern(pattern, flags = 'g') { return new RegExp(pattern, flags); }
  findMatches(text, regex) {
    if (!regex) return [];
    const matches = [];
    if (!regex.global) {
      const m = regex.exec(text); if (m) matches.push({ match: m[0], index: m.index, groups: m.slice(1) }); return matches;
    }
    regex.lastIndex = 0; let m;
    while ((m = regex.exec(text)) !== null) {
      matches.push({ match: m[0], index: m.index, groups: m.slice(1) });
      if (m[0].length === 0) regex.lastIndex++;
    }
    return matches;
  }
  highlightMatches(text, matches) {
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    let out = ''; let cursor = 0;
    for (const m of matches) { out += esc(text.slice(cursor, m.index)) + `<mark class="rx-hit">${esc(m.match)}</mark>`; cursor = m.index + m.match.length; }
    return out + esc(text.slice(cursor));
  }
}
if (typeof document !== 'undefined') {
  const tester = new DroneDeliverySkywayRegexTester();
  const patEl = document.getElementById('rx-pat'); const flgEl = document.getElementById('rx-flags');
  const txtEl = document.getElementById('rx-text'); const outEl = document.getElementById('rx-out'); const errEl = document.getElementById('rx-err');
  const render = () => {
    try {
      const rx = tester.compilePattern(patEl.value, flgEl.value);
      const hits = tester.findMatches(txtEl.value, rx);
      const frag = document.createDocumentFragment();
      let cursor = 0;
      for (const m of hits) {
        if (m.index > cursor) frag.appendChild(document.createTextNode(txtEl.value.slice(cursor, m.index)));
        const mark = document.createElement('mark');
        mark.className = 'rx-hit';
        mark.textContent = m.match;
        frag.appendChild(mark);
        cursor = m.index + m.match.length;
      }
      if (cursor < txtEl.value.length) frag.appendChild(document.createTextNode(txtEl.value.slice(cursor)));
      outEl.replaceChildren(frag);
      errEl.textContent = `Matches: ${hits.length}`;
    } catch (err) { errEl.textContent = err.message; }
  };
  [patEl, flgEl, txtEl].forEach((el) => el.addEventListener('input', render)); render();
}