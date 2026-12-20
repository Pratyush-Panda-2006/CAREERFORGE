export class GamingEsportsHubCsvParser {
  detectDelimiter(sample) {
    const firstLine = String(sample).split(/\r?\n/)[0] || '';
    const candidates = [',', ';', '\t', '|'];
    let best = ',';
    let bestCount = 0;
    for (const delim of candidates) {
      const count = firstLine.split(delim).length - 1;
      if (count > bestCount) {
        bestCount = count;
        best = delim;
      }
    }
    return best;
  }

  parseCsv(raw, delimiter = null) {
    const input = String(raw).trim();
    if (!input) return { headers: [], rows: [], delimiter: delimiter || ',' };
    const delim = delimiter || this.detectDelimiter(input);

    const parsedRows = [];
    let currentRow = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      const next = input[i + 1];

      if (ch === '"') {
        if (inQuotes && next === '"') {
          currentCell += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
        if (ch === '\r' && next === '\n') i++;
        currentRow.push(currentCell.trim());
        if (currentRow.some((c) => c !== '')) parsedRows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }
    currentRow.push(currentCell.trim());
    if (currentRow.some((c) => c !== '')) parsedRows.push(currentRow);

    const [headers = [], ...rows] = parsedRows;
    return { headers, rows, delimiter: delim };
  }

  inferColumnTypes(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const colCount = Math.max(...rows.map((r) => r.length));
    const types = [];

    for (let c = 0; c < colCount; c++) {
      const vals = rows.map((r) => (r[c] ?? '').trim()).filter((v) => v !== '');
      if (vals.length === 0) {
        types.push('empty');
      } else if (vals.every((v) => v === 'true' || v === 'false')) {
        types.push('boolean');
      } else if (vals.every((v) => !Number.isNaN(Number(v)))) {
        types.push('number');
      } else if (vals.every((v) => /^\d{4}-\d{2}-\d{2}/.test(v))) {
        types.push('date');
      } else {
        types.push('string');
      }
    }
    return types;
  }
}

if (typeof document !== 'undefined') {
  const parser = new GamingEsportsHubCsvParser();
  const csvInput = document.getElementById('csvInput');
  const delimSelect = document.getElementById('delimSelect');
  const parseBtn = document.getElementById('parseBtn');
  const metaBanner = document.getElementById('metaBanner');
  const gridHead = document.getElementById('gridHead');
  const gridBody = document.getElementById('gridBody');

  const render = () => {
    const chosenDelim = delimSelect.value === 'auto' ? null : delimSelect.value === '\\t' ? '\t' : delimSelect.value;
    const { headers, rows, delimiter } = parser.parseCsv(csvInput.value, chosenDelim);
    const types = parser.inferColumnTypes(rows);

    const delimLabel = delimiter === '\t' ? 'TAB' : delimiter;
    metaBanner.textContent = `Detected delimiter: "${delimLabel}" • ${headers.length} columns • ${rows.length} rows`;

    gridHead.replaceChildren();
    const headRow = document.createElement('tr');
    headers.forEach((h, i) => {
      const th = document.createElement('th');
      const title = document.createElement('span');
      title.textContent = h;
      const badge = document.createElement('span');
      badge.className = `type-badge type-${types[i] || 'string'}`;
      badge.textContent = types[i] || 'string';
      th.append(title, badge);
      headRow.appendChild(th);
    });
    gridHead.appendChild(headRow);

    gridBody.replaceChildren();
    rows.forEach((row) => {
      const tr = document.createElement('tr');
      headers.forEach((_, i) => {
        const td = document.createElement('td');
        td.textContent = row[i] ?? '';
        tr.appendChild(td);
      });
      gridBody.appendChild(tr);
    });
  };

  parseBtn.addEventListener('click', render);
  delimSelect.addEventListener('change', render);
  render();
}
