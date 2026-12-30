const DELIMITERS = [',', '\t', ';'];
const DELIMITER_NAMES = { ',': 'comma', '\t': 'tab', ';': 'semicolon' };
const NUMBER_PATTERN = /^[-+]?(?:[$€£₹]\s?)?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:[eE][-+]?\d+)?%?$/;
const BOOLEAN_WORDS = new Set(['true', 'false', 'yes', 'no']);

const isLeap = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const daysIn = (year, month) => [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
const validDay = (year, month, day) => month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month);

export class RealEstateLuxeCsvParser {
  // Walks `raw` once and splits it into records per RFC 4180: a quoted field can carry the
  // delimiter, a line break or a doubled quote. Each record keeps the line it starts on so a
  // warning can name the exact line of the pasted feed.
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
    if (inQuotes) warnings.push({ line: startLine, message: 'Quoted field is never closed; the rest of the feed was read into it' });
    if (field !== '' || record.length > 0 || pending) endRecord();
    return { records, warnings };
  }

  // Gives back the feed as rows of strings (row 0 is the header) plus warnings.
  // Leave the delimiter out to have it detected.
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

  // Chooses the delimiter whose split gives the most records the same, widest column count.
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
  const SAMPLES = {
    'Listing feed (comma)': 'ref,address,asking_price,bedrooms,furnished,listed_on\nLX-2041,"Penthouse 14, Harbour Crest",4250000,4,true,2026-09-14\nLX-2042,"Villa ""Aurelia"", Cap Ferrat",12800000,7,true,2026-10-02\nLX-2043,"Mews house\nBelgravia",3100000,3,false,2026-10-21\nLX-2044,"Loft 6, Foundry Row",1890000,2,yes,2026-11-05\nLX-2045,Lakeside chalet,2650000,5,false,2026-11-19',
    'Rent roll (semicolon)': 'unit;tenant;monthly_rent;deposit_paid;lease_start\nA-12;Imogen Hale;"8,400.00";true;2026-01-01\nA-14;Rafael Duarte;9250.00;true;2026-02-15\nB-03;"Okafor; Chidi";6,150.00;false;2026-03-01\nB-07;Sofia Lindqvist;7,800.00;true;2026-04-10',
    'Viewing diary (tab, with bad rows)': 'slot\tproperty\tguests\tconfirmed\tdate\nV-01\tPenthouse 14\t2\ttrue\t2026-12-04\nV-02\tVilla Aurelia\t3\tfalse\t2026-12-05\nV-03\tLoft 6\t1\ttrue\nV-04\t"Chalet, lake side"\t4\ttrue\t2026-12-07\toverflow\nV-05\tMews house\ttwo\tfalse\t2026-12-08',
  };
  const MAX_ROWS = 200;
  const parser = new RealEstateLuxeCsvParser();
  const $ = (id) => document.getElementById(id);

  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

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

    $('detected').textContent = chosen === 'auto' ? `Auto-detected: ${result.delimiterName}` : `Using: ${result.delimiterName}`;
    $('summary').textContent = result.rows.length
      ? `${plural(summary.dataRows, 'record')}, ${plural(width, 'column')}, ${plural(result.warnings.length, 'warning')}`
      : 'Nothing to preview yet. Paste a feed or pick a sample.';

    $('types').replaceChildren(...types.map((info, index) => {
      const item = element('li', undefined, 'type-card');
      const top = element('div', undefined, 'type-top');
      top.append(element('span', info.name, 'type-name'), element('span', info.type, `badge badge-${info.type}`));
      item.append(top, element('span', statText(summary.columns[index]), 'type-stat'));
      if (summary.columns[index].empty) item.append(element('span', `${summary.columns[index].empty} blank`, 'type-stat type-blank'));
      return item;
    }));

    $('warnings').replaceChildren(...result.warnings.map((warning) => element('li', `Line ${warning.line}: ${warning.message}`)));
    $('warnings-wrap').hidden = result.warnings.length === 0;

    const head = element('tr');
    const corner = element('th', '#');
    corner.scope = 'col';
    head.append(corner);
    types.forEach((info) => {
      const cell = element('th', info.name);
      cell.scope = 'col';
      head.append(cell);
    });
    const body = result.rows.slice(1, MAX_ROWS + 1).map((cells, index) => {
      const row = element('tr', undefined, flagged.has(index + 1) ? 'bad-row' : '');
      const number = element('th', String(index + 1), 'row-number');
      number.scope = 'row';
      row.append(number);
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
