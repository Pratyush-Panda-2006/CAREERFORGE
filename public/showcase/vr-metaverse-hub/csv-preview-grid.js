const DELIMITERS = [',', '\t', ';'];

function readRecords(input, delimiter, limit = Infinity) {
  const rows = [];
  const warnings = [];
  let row = [];
  let field = '';
  let state = 'start';
  let line = 1;
  let rowLine = 1;
  let touched = false;

  function warn(message) {
    warnings.push({ line, message });
  }

  function finishField() {
    row.push(field);
    field = '';
    state = 'start';
  }

  function finishRow() {
    finishField();
    rows.push({ cells: row, line: rowLine });
    row = [];
    touched = false;
  }

  for (let i = 0; i < input.length && rows.length < limit; i++) {
    const ch = input[i];
    const newline = ch === '\r' || ch === '\n';
    if (state === 'quoted') {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else state = 'closed';
      } else if (newline) {
        if (ch === '\r' && input[i + 1] === '\n') {
          field += '\r\n';
          i++;
        } else field += ch;
        line++;
      } else field += ch;
      continue;
    }
    if (ch === delimiter) {
      touched = true;
      finishField();
    } else if (newline) {
      finishRow();
      if (ch === '\r' && input[i + 1] === '\n') i++;
      line++;
      rowLine = line;
    } else if (ch === '"' && state === 'start') {
      touched = true;
      state = 'quoted';
    } else {
      touched = true;
      if (state === 'closed') warn('Unexpected character after closing quote.');
      else if (ch === '"') warn('Quote inside an unquoted field.');
      field += ch;
      state = 'plain';
    }
  }
  if (rows.length < limit) {
    if (state === 'quoted') warn('Unclosed quoted field.');
    if (touched || row.length) finishRow();
  }
  return { rows, warnings };
}

function normalize(raw) {
  if (typeof raw !== 'string') throw new TypeError('CSV input must be a string.');
  return raw.replace(/^\uFEFF/, '');
}

function isDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1];
}

function valueType(value) {
  if (/^(true|false)$/i.test(value)) return 'boolean';
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value))) return 'number';
  if (isDate(value)) return 'date';
  return 'string';
}

export class VrMetaverseHubCsvParser {
  detectDelimiter(sample) {
    const input = normalize(sample);
    let best = ',';
    let bestScore = -Infinity;
    for (const delimiter of DELIMITERS) {
      const { rows, warnings } = readRecords(input, delimiter, 12);
      const widths = rows.map(row => row.cells.length).filter(width => width > 1);
      if (!widths.length) continue;
      const frequencies = new Map();
      for (const width of widths) frequencies.set(width, (frequencies.get(width) ?? 0) + 1);
      const consistent = Math.max(...frequencies.values());
      const score = consistent / Math.max(rows.length, 1) * 100 + consistent - warnings.length * 5;
      if (score > bestScore) {
        bestScore = score;
        best = delimiter;
      }
    }
    return best;
  }

  // The first record is the header. Preserve field contents and physical line numbers.
  parseCsv(raw, delimiter = null) {
    const input = normalize(raw);
    const selected = delimiter ?? this.detectDelimiter(input);
    if (!DELIMITERS.includes(selected)) throw new RangeError('Choose comma, tab or semicolon.');
    const parsed = readRecords(input, selected);
    const headers = parsed.rows.shift()?.cells ?? [];
    const rowLines = parsed.rows.map(row => row.line);
    const rows = parsed.rows.map(row => row.cells);
    const warnings = [...parsed.warnings];
    rows.forEach((row, index) => {
      if (row.length !== headers.length) {
        warnings.push({ line: rowLines[index], message: `Expected ${headers.length} fields, found ${row.length}.` });
      }
    });
    return { headers, rows, delimiter: selected, rowLines, warnings };
  }

  inferColumnTypes(rows) {
    if (!Array.isArray(rows)) throw new TypeError('Expected an array of rows.');
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    return Array.from({ length: width }, (_, col) => {
      let type = null;
      for (const row of rows) {
        const value = (row[col] ?? '').trim();
        if (!value) continue;
        const next = valueType(value);
        if (type && type !== next) return 'string';
        type = next;
      }
      return type ?? 'string';
    });
  }
}

function mountPreview() {
  const get = id => document.getElementById(id);
  const parser = new VrMetaverseHubCsvParser();
  const input = get('csv-input');
  const select = get('delimiter');
  const sample = input.value;
  const delimiterName = value => ({ ',': 'comma', '\t': 'tab', ';': 'semicolon' })[value];

  function render() {
    const selected = select.value === 'auto' ? null : select.value === 'tab' ? '\t' : select.value;
    const { headers, rows, delimiter, warnings, rowLines } = parser.parseCsv(input.value, selected);
    const types = parser.inferColumnTypes(rows);
    const width = types.length > headers.length ? types.length : headers.length;
    const warningLines = new Set(warnings.map(warning => warning.line));
    const header = document.createElement('tr');
    const index = document.createElement('th');
    index.scope = 'col';
    index.textContent = 'Line';
    header.append(index);
    for (let col = 0; col < width; col++) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      const title = document.createElement('span');
      title.textContent = headers[col] || 'Column ' + (col + 1);
      const badge = document.createElement('span');
      const type = types[col] ?? 'string';
      badge.className = 'type-badge type-' + type;
      badge.textContent = type;
      cell.append(title, badge);
      header.append(cell);
    }
    get('grid-head').replaceChildren(header);
    const body = document.createDocumentFragment();
    rows.forEach((row, i) => {
      const tr = document.createElement('tr');
      const line = document.createElement('td');
      line.className = 'row-number';
      line.textContent = rowLines[i];
      tr.classList.toggle('malformed', warningLines.has(rowLines[i]));
      tr.append(line);
      for (let col = 0; col < width; col++) tr.insertCell().textContent = row[col] ?? '';
      body.append(tr);
    });
    get('grid-body').replaceChildren(body);
    get('stats').textContent = rows.length + ' rows · ' + width + ' columns';
    get('status').textContent = headers.length ?
      `Delimiter: ${delimiterName(delimiter)} · ${warnings.length} warning(s)` : 'Paste CSV or load the sample to begin.';
    const list = get('warnings');
    list.replaceChildren();
    for (const warning of warnings) {
      const item = document.createElement('li');
      item.textContent = 'Line ' + warning.line + ' · ' + warning.message;
      list.append(item);
    }
    list.hidden = warnings.length === 0;
  }

  get('preview').addEventListener('click', render);
  select.addEventListener('change', render);
  get('sample').addEventListener('click', () => {
    input.value = sample;
    select.value = 'auto';
    render();
  });
  input.addEventListener('input', () => {
    get('status').textContent = 'Source changed. Select Preview CSV to update the grid.';
  });
  render();
}

if (typeof document !== 'undefined' && document.getElementById('csv-explorer')) mountPreview();
