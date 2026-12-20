export class AgritechPrecisionFarmingCsvParser {
  detectDelimiter(sample = '') {
    const firstLine = sample.split(/\r?\n/)[0] || '';
    const counts = [',', ';', '\t'].map((d) => ({ d, c: firstLine.split(d).length - 1 }));
    counts.sort((a, b) => b.c - a.c);
    return counts[0].c > 0 ? counts[0].d : ',';
  }
  parseCsv(raw, delimiter) {
    const delim = delimiter || this.detectDelimiter(raw);
    return raw.trim().split(/\r?\n/).map((line) => {
      const cells = []; let cur = ''; let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') inQuotes = !inQuotes;
        else if (ch === delim && !inQuotes) { cells.push(cur.trim()); cur = ''; }
        else cur += ch;
      }
      cells.push(cur.trim()); return cells;
    });
  }
  inferColumnTypes(rows) {
    if (!rows || rows.length < 2) return [];
    const dataRows = rows.slice(1);
    return rows[0].map((header, colIdx) => {
      const vals = dataRows.map((r) => r[colIdx] ?? '').filter(Boolean);
      let type = 'string';
      if (vals.length && vals.every((v) => !Number.isNaN(Number(v)))) type = 'number';
      else if (vals.length && vals.every((v) => v === 'true' || v === 'false')) type = 'boolean';
      return { header, type };
    });
  }
}
if (typeof document !== 'undefined') {
  const parser = new AgritechPrecisionFarmingCsvParser(); const inEl = document.getElementById('csv-in'); const tbl = document.getElementById('csv-tbl'); const typesEl = document.getElementById('csv-types');
  const render = () => {
    const rows = parser.parseCsv(inEl.value);
    const types = parser.inferColumnTypes(rows);
    typesEl.textContent = types.map((t) => `${t.header}: ${t.type}`).join(' · ');
    tbl.replaceChildren(...rows.map((r, i) => {
      const tr = document.createElement('tr');
      r.forEach((c) => {
        const cell = document.createElement(i === 0 ? 'th' : 'td');
        cell.textContent = String(c);
        tr.appendChild(cell);
      });
      return tr;
    }));
  };
  document.getElementById('csv-btn').addEventListener('click', render); render();
}