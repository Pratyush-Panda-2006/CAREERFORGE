export class VrMetaverseHubCsvParser {
  detectDelimiter(text = '') {
    const first = String(text).split(/\r?\n/)[0] || '';
    const counts = { ',': (first.match(/,/g) || []).length, ';': (first.match(/;/g) || []).length, '\t': (first.match(/\t/g) || []).length };
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] || ',';
  }
  parseCsv(text = '', delimiter = 'auto') {
    const delim = delimiter === 'auto' ? this.detectDelimiter(text) : (delimiter === 'tab' ? '\t' : delimiter);
    const lines = String(text).split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return { delimiter: delim, headers: [], rows: [] };
    const splitLine = (line) => line.split(delim).map((cell) => cell.trim());
    const headers = splitLine(lines[0]);
    const rows = lines.slice(1).map(splitLine);
    return { delimiter: delim, headers, rows };
  }
  inferColumnTypes(headers = [], rows = []) {
    return headers.map((_, colIdx) => {
      const vals = rows.map((r) => r[colIdx] ?? '').filter((v) => v !== '');
      if (vals.length === 0) return 'empty';
      if (vals.every((v) => v === 'true' || v === 'false')) return 'boolean';
      if (vals.every((v) => !Number.isNaN(Number(v)))) return 'number';
      return 'string';
    });
  }
}

if (typeof document !== 'undefined') {
  const parser = new VrMetaverseHubCsvParser();
  const inEl = document.getElementById('csv-in');
  const delimEl = document.getElementById('csv-delim');
  const headEl = document.getElementById('csv-head');
  const bodyEl = document.getElementById('csv-body');
  const metaEl = document.getElementById('csv-meta');
  const render = () => {
    const { delimiter, headers, rows } = parser.parseCsv(inEl.value, delimEl.value);
    const types = parser.inferColumnTypes(headers, rows);
    const trHead = document.createElement('tr');
    headers.forEach((h, i) => {
      const th = document.createElement('th');
      th.appendChild(document.createTextNode(h));
      const pill = document.createElement('span');
      pill.className = 'type-pill';
      pill.textContent = types[i];
      th.appendChild(pill);
      trHead.appendChild(th);
    });
    headEl.replaceChildren(trHead);
    bodyEl.replaceChildren(...rows.map((r) => {
      const tr = document.createElement('tr');
      headers.forEach((_, i) => {
        const td = document.createElement('td');
        td.textContent = r[i] ?? '';
        tr.appendChild(td);
      });
      return tr;
    }));
    const dLabel = delimiter === '\t' ? 'TAB' : delimiter;
    metaEl.textContent = `Detected delimiter: "${dLabel}" · Columns: ${headers.length} · Rows: ${rows.length}`;
  };
  document.getElementById('csv-parse').addEventListener('click', render);
  inEl.addEventListener('input', render);
  delimEl.addEventListener('change', render);
  render();
}
