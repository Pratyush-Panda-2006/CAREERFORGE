export class PodcastAudioStreamCsvParser {
  detectDelimiter(sample) {
    const firstLine = String(sample ?? '').split(/\r?\n/)[0] ?? '';
    const candidates = [',', '\t', ';'];
    let best = ',';
    let maxCount = -1;
    for (const d of candidates) {
      const count = firstLine.split(d).length - 1;
      if (count > maxCount) {
        maxCount = count;
        best = d;
      }
    }
    return best;
  }

  parseCsv(raw, delimiter = null) {
    const input = String(raw ?? '').trim();
    if (!input) return { delimiter: ',', headers: [], rows: [], malformedRows: [] };
    const delim = delimiter && delimiter !== 'auto' ? delimiter : this.detectDelimiter(input);
    const records = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      const next = input[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delim) {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        records.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        records.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
    row.push(cell);
    records.push(row);

    const headers = records[0] ?? [];
    const rows = records.slice(1);
    const malformedRows = [];
    rows.forEach((r, idx) => {
      if (r.length !== headers.length) malformedRows.push(idx);
    });
    return { delimiter: delim, headers, rows, malformedRows };
  }

  inferColumnTypes(rows = []) {
    if (!rows.length) return [];
    const colCount = rows[0].length;
    const types = [];
    for (let c = 0; c < colCount; c++) {
      const vals = rows.map((r) => String(r[c] ?? '').trim()).filter((v) => v !== '');
      if (vals.length === 0) {
        types.push('string');
        continue;
      }
      if (vals.every((v) => /^(true|false)$/i.test(v))) {
        types.push('boolean');
      } else if (vals.every((v) => /^-?\d+(\.\d+)?$/.test(v))) {
        types.push('number');
      } else if (vals.every((v) => /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v)))) {
        types.push('date');
      } else {
        types.push('string');
      }
    }
    return types;
  }
}

if (typeof document !== 'undefined') {
  const parser = new PodcastAudioStreamCsvParser();
  const csvInput = document.getElementById('csvInput');
  const delimiterSelect = document.getElementById('delimiterSelect');
  const previewTable = document.getElementById('previewTable');
  const summaryStats = document.getElementById('summaryStats');

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const render = () => {
    const parsed = parser.parseCsv(csvInput.value, delimiterSelect.value);
    const types = parser.inferColumnTypes(parsed.rows);
    const delimName = parsed.delimiter === '\t' ? 'TAB' : parsed.delimiter;
    summaryStats.textContent = `Delimiter: "${delimName}" · ${parsed.rows.length} rows · ${parsed.headers.length} cols · ${parsed.malformedRows.length} malformed`;

    const badSet = new Set(parsed.malformedRows);
    const thead = `<thead><tr>${parsed.headers
      .map((h, i) => `<th>${esc(h)}<span class="type-badge">${types[i] ?? 'string'}</span></th>`)
      .join('')}</tr></thead>`;
    const tbody = `<tbody>${parsed.rows
      .map(
        (r, ri) =>
          `<tr class="${badSet.has(ri) ? 'malformed' : ''}">${parsed.headers
            .map((_, ci) => `<td>${esc(r[ci] ?? '')}</td>`)
            .join('')}</tr>`
      )
      .join('')}</tbody>`;
    previewTable.innerHTML = thead + tbody;
  };

  document.getElementById('parseBtn')?.addEventListener('click', render);
  delimiterSelect?.addEventListener('change', render);
  render();
}
