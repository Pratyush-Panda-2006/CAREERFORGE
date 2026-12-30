const DELIMITERS = [',', '\t', ';'];
const DELIMITER_NAMES = { ',': 'comma', '\t': 'tab', ';': 'semicolon' };
const NUMBER_PATTERN = /^[-+]?(?:[$€£₹]\s?)?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:[eE][-+]?\d+)?%?$/;
const BOOLEAN_WORDS = new Set(['true', 'false', 'yes', 'no']);

const isLeap = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const daysIn = (year, month) => [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
const validDay = (year, month, day) => month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month);

export const SAMPLES = {
  'Subscription export (comma)': 'workspace,plan,seats,mrr,auto_renew,renews_on\nacme-labs,"Growth, annual",24,"$1,188.00",true,2027-01-14\nnorthwind,Starter,5,$145.00,true,2027-02-02\n"Pixel ""Forge"" Studio",Scale,60,"$4,320.00",false,2027-03-21\nhelio-health,"Growth, monthly",18,$891.00,yes,2027-01-30\nbluebird,Starter,3,$87.00,no,2027-02-11',
  'Usage events (semicolon)': 'event_id;tenant;api_calls;overage_cost;billed;logged_at\nev-90211;acme-labs;48,200;0.00;true;2026-12-01\nev-90212;northwind;9,310;12.40;true;2026-12-01\nev-90213;"Lumen; Inc";120,560;310.75;false;2026-12-02\nev-90214;helio-health;31,044;0.00;true;2026-12-03',
  'Feature flags (tab, with bad rows)': 'flag\trollout\ttenants\tkill_switch\tupdated\nsso-saml\t100\t412\tfalse\t2026-12-10\nusage-alerts\t35\t96\tfalse\t2026-12-12\naudit-export\t10\ttrue\nwebhooks-v2\t60\t"Beta, invite only"\tfalse\t2026-12-14\tspare\ndark-mode\tfull\t890\tfalse\t2026-12-15',
};

export class SaasLaunchpadCsvParser {
  // Splits `raw` into records following RFC 4180: quoted fields may hold the delimiter,
  // line breaks and doubled quotes. Records come back with the line they start on, so a
  // warning can point at the exact spot in the pasted text.
  scan(raw, delimiter = ',') {
    const text = String(raw ?? '').replace(/^\uFEFF/, '');
    const records = [];
    const warnings = [];
    let record = [];
    let field = '';
    let inQuotes = false;
    let afterQuote = false;
    let fieldQuoted = false;
    let line = 1;
    let startLine = 1;
    let pending = false;

    const endField = () => {
      record.push(field);
      field = '';
      inQuotes = false;
      afterQuote = false;
      fieldQuoted = false;
    };
    const endRecord = () => {
      endField();
      if (record.length === 1 && record[0] === '' && !pending) {
        record = [];
      } else {
        records.push({ cells: record, line: startLine });
      }
      record = [];
      pending = false;
      startLine = line;
    };

    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      if (inQuotes) {
        if (char === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            inQuotes = false;
            afterQuote = true;
          }
        } else {
          if (char === '\n') line += 1;
          field += char;
        }
        continue;
      }
      if (char === delimiter) {
        pending = true;
        endField();
      } else if (char === '\r' || char === '\n') {
        if (char === '\r' && text[i + 1] === '\n') i += 1;
        line += 1;
        endRecord();
      } else if (char === '"' && field === '' && !fieldQuoted) {
        inQuotes = true;
        fieldQuoted = true;
        pending = true;
      } else {
        if (afterQuote) {
          warnings.push({ line: startLine, message: 'Text after a closing quote was kept as part of the field' });
          afterQuote = false;
        } else if (char === '"') {
          warnings.push({ line: startLine, message: 'Quote inside an unquoted field was kept as typed' });
        }
        field += char;
        pending = true;
      }
    }
    if (inQuotes) warnings.push({ line: startLine, message: 'Quoted field is never closed; the rest of the text was read into it' });
    if (field !== '' || record.length > 0 || pending) endRecord();
    return { records, warnings };
  }

  // Returns the table as an array of rows (each an array of strings) plus warnings.
  // Pass no delimiter to have it detected from the text.
  parseCsv(raw, delimiter) {
    const used = delimiter || this.detectDelimiter(raw);
    const { records, warnings } = this.scan(raw, used);
    const rows = records.map((record) => record.cells);
    const lines = records.map((record) => record.line);
    const found = warnings.map((warning) => ({ ...warning, row: lines.indexOf(warning.line) }));
    const width = rows.length ? rows[0].length : 0;
    rows.forEach((cells, index) => {
      if (index > 0 && cells.length !== width) {
        found.push({
          row: index,
          line: lines[index],
          message: `Row has ${cells.length} ${cells.length === 1 ? 'field' : 'fields'}, the header has ${width}`,
        });
      }
    });
    const seen = new Set();
    const unique = found.filter((item) => {
      const key = item.line + item.message;
      return seen.has(key) ? false : seen.add(key);
    });
    unique.sort((a, b) => a.line - b.line);
    return { rows, lines, warnings: unique, delimiter: used, delimiterName: DELIMITER_NAMES[used] ?? used };
  }

  // Picks the delimiter that splits the first records into the most consistent number of columns.
  detectDelimiter(sample, maxRecords = 20) {
    const text = String(sample ?? '');
    let best = ',';
    let bestScore = 0;
    for (const candidate of DELIMITERS) {
      const { records } = this.scan(text, candidate);
      const sizes = records.slice(0, maxRecords).map((record) => record.cells.length);
      const tally = new Map();
      sizes.forEach((size) => tally.set(size, (tally.get(size) ?? 0) + 1));
      let modeSize = 0;
      let modeCount = 0;
      tally.forEach((count, size) => {
        if (count > modeCount || (count === modeCount && size > modeSize)) {
          modeSize = size;
          modeCount = count;
        }
      });
      if (modeSize < 2) continue;
      const score = modeCount * 1000 + modeSize;
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    return best;
  }

  classifyCell(value) {
    const text = String(value ?? '').trim();
    if (text === '') return 'empty';
    if (BOOLEAN_WORDS.has(text.toLowerCase())) return 'boolean';
    if (/\d/.test(text) && NUMBER_PATTERN.test(text)) return 'number';
    if (this.isDate(text)) return 'date';
    return 'string';
  }

  isDate(text) {
    let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(text);
    if (match) return validDay(Number(match[1]), Number(match[2]), Number(match[3]));
    match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
    if (!match) return false;
    const [first, second, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
    return validDay(year, first, second) || validDay(year, second, first);
  }

  toNumber(value) {
    const text = String(value ?? '').trim().replace(/[$€£₹,\s]/g, '');
    const percent = text.endsWith('%');
    const number = Number(percent ? text.slice(0, -1) : text);
    return Number.isFinite(number) ? number : NaN;
  }

  // `rows[0]` is the header. A column takes a type only when every filled cell agrees;
  // anything mixed is a string. A column with no filled cells is "empty".
  inferColumnTypes(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const [header, ...body] = rows;
    const width = Math.max(header.length, ...body.map((row) => row.length));
    return Array.from({ length: width }, (_, column) => {
      const counts = { number: 0, date: 0, boolean: 0, string: 0, empty: 0 };
      body.forEach((row) => {
        counts[this.classifyCell(row[column])] += 1;
      });
      const seen = ['number', 'date', 'boolean', 'string'].filter((type) => counts[type] > 0);
      let type = 'empty';
      if (seen.length === 1) [type] = seen;
      else if (seen.length > 1) type = 'string';
      return { name: (header[column] ?? '').trim() || `column ${column + 1}`, type, counts };
    });
  }

  // Per column facts for the summary strip: filled and empty cells, distinct values and a range.
  summarize(rows, types = this.inferColumnTypes(rows)) {
    const body = (rows ?? []).slice(1);
    const columns = types.map((info, column) => {
      const filled = body.map((row) => String(row[column] ?? '').trim()).filter((cell) => cell !== '');
      const summary = { name: info.name, type: info.type, filled: filled.length, empty: body.length - filled.length, unique: new Set(filled).size };
      if (info.type === 'number' && filled.length) {
        const numbers = filled.map((cell) => this.toNumber(cell));
        summary.min = Math.min(...numbers);
        summary.max = Math.max(...numbers);
        summary.mean = Math.round((numbers.reduce((sum, n) => sum + n, 0) / numbers.length) * 100) / 100;
      }
      if (info.type === 'date' && filled.length) {
        const sorted = [...filled].sort();
        [summary.min] = sorted;
        summary.max = sorted[sorted.length - 1];
      }
      return summary;
    });
    return { dataRows: body.length, columnCount: types.length, columns };
  }
}

if (typeof document !== 'undefined') {
  const MAX_ROWS = 200;
  const parser = new SaasLaunchpadCsvParser();
  const $ = (id) => document.getElementById(id);

  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  const statText = (summary) => {
    if (summary.min === undefined) return `${summary.unique} distinct`;
    const mean = summary.mean === undefined ? '' : `, mean ${summary.mean}`;
    return `${summary.min} to ${summary.max}${mean}`;
  };

  const render = () => {
    const raw = $('csv-input').value;
    const chosen = $('delimiter').value;
    const result = parser.parseCsv(raw, chosen === 'auto' ? undefined : chosen);
    const types = parser.inferColumnTypes(result.rows);
    const summary = parser.summarize(result.rows, types);
    const flagged = new Set(result.warnings.map((warning) => warning.row));
    const width = types.length;

    $('detected').textContent = chosen === 'auto' ? `Auto-detected delimiter: ${result.delimiterName}` : `Delimiter: ${result.delimiterName}`;
    $('summary').textContent = result.rows.length
      ? `${summary.dataRows} data ${summary.dataRows === 1 ? 'row' : 'rows'}, ${width} ${width === 1 ? 'column' : 'columns'}, ${result.warnings.length} ${result.warnings.length === 1 ? 'warning' : 'warnings'}`
      : 'Nothing to preview yet. Paste a CSV export or load a sample.';

    $('types').replaceChildren(...types.map((info, index) => {
      const item = element('li', undefined, 'type-card');
      item.append(element('span', info.name, 'type-name'), element('span', info.type, `badge badge-${info.type}`), element('span', statText(summary.columns[index]), 'type-stat'));
      if (summary.columns[index].empty) item.append(element('span', `${summary.columns[index].empty} empty`, 'type-stat'));
      return item;
    }));

    $('warnings').replaceChildren(...result.warnings.map((warning) => element('li', `Line ${warning.line}: ${warning.message}`)));
    $('warnings-wrap').hidden = result.warnings.length === 0;

    const head = element('tr');
    head.append(element('th', '#'));
    types.forEach((info) => {
      const cell = element('th', info.name);
      cell.scope = 'col';
      head.append(cell);
    });
    const body = result.rows.slice(1, MAX_ROWS + 1).map((cells, index) => {
      const row = element('tr', undefined, flagged.has(index + 1) ? 'bad-row' : '');
      row.append(element('th', String(index + 1), 'row-number'));
      for (let column = 0; column < width; column += 1) {
        const value = cells[column];
        const cell = element('td', value ?? '', value === undefined ? 'missing' : `cell-${types[column].type}`);
        if (value === undefined) cell.title = 'Missing field';
        row.append(cell);
      }
      return row;
    });
    $('grid-head').replaceChildren(...(width ? [head] : []));
    $('grid-body').replaceChildren(...body);
    $('limit-note').hidden = result.rows.length - 1 <= MAX_ROWS;
  };

  $('sample').replaceChildren(...Object.keys(SAMPLES).map((name) => new Option(name)));
  $('sample').addEventListener('change', () => {
    $('csv-input').value = SAMPLES[$('sample').value];
    $('delimiter').value = 'auto';
    render();
  });
  $('csv-input').addEventListener('input', render);
  $('delimiter').addEventListener('change', render);
  $('csv-input').value = SAMPLES[$('sample').value];
  render();
}
