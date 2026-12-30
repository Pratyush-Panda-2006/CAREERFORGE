import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgencyStudioCsvParser } from './csv-preview-grid.js';

const parser = new AgencyStudioCsvParser();

test('parses plain comma separated rows', () => {
  const { rows, warnings } = parser.parseCsv('sku,qty\nAZ-1,4\nAZ-2,9\n', ',');
  assert.deepEqual(rows, [['sku', 'qty'], ['AZ-1', '4'], ['AZ-2', '9']]);
  assert.deepEqual(warnings, []);
});

test('keeps delimiters, doubled quotes and line breaks inside quoted fields', () => {
  const raw = 'title,note\n"Pack, large","He said ""hi"""\n"Two\nlines",ok';
  const { rows } = parser.parseCsv(raw, ',');
  assert.deepEqual(rows, [['title', 'note'], ['Pack, large', 'He said "hi"'], ['Two\nlines', 'ok']]);
});

test('accepts CRLF, lone CR and LF line endings and an optional trailing newline', () => {
  const expected = [['a', 'b'], ['1', '2']];
  assert.deepEqual(parser.parseCsv('a,b\r\n1,2\r\n', ',').rows, expected);
  assert.deepEqual(parser.parseCsv('a,b\r1,2', ',').rows, expected);
  assert.deepEqual(parser.parseCsv('a,b\n1,2', ',').rows, expected);
});

test('skips blank lines and strips a byte order mark', () => {
  const { rows } = parser.parseCsv('\uFEFFa,b\n\n1,2\n\n', ',');
  assert.deepEqual(rows, [['a', 'b'], ['1', '2']]);
});

test('keeps empty fields, including a trailing one and an empty quoted field', () => {
  const { rows } = parser.parseCsv('a,b,c\n1,,\n,"",3', ',');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['1', '', ''], ['', '', '3']]);
});

test('handles empty and missing input', () => {
  assert.deepEqual(parser.parseCsv('').rows, []);
  assert.deepEqual(parser.parseCsv(undefined).rows, []);
  assert.deepEqual(parser.parseCsv('\n\n').rows, []);
  assert.deepEqual(parser.inferColumnTypes([]), []);
  assert.deepEqual(parser.inferColumnTypes(undefined), []);
});

test('flags rows whose field count differs from the header', () => {
  const { rows, warnings } = parser.parseCsv('a,b,c\n1,2,3\n4,5\n6,7,8,9', ',');
  assert.equal(rows.length, 4);
  assert.deepEqual(warnings.map((w) => [w.row, w.line]), [[2, 3], [3, 4]]);
  assert.match(warnings[0].message, /2 fields, the header has 3/);
});

test('reports the line a multi-line record starts on', () => {
  const { warnings } = parser.parseCsv('a,b\n"x\ny",1\n2', ',');
  assert.deepEqual(warnings.map((w) => [w.row, w.line]), [[2, 4]]);
});

test('warns about an unterminated quote and keeps the text', () => {
  const { rows, warnings } = parser.parseCsv('a,b\n1,"open\n2,3', ',');
  assert.deepEqual(rows[1], ['1', 'open\n2,3']);
  assert.ok(warnings.some((w) => /never closed/.test(w.message)));
});

test('warns about stray text after a closing quote and about a bare quote', () => {
  const stray = parser.parseCsv('a,b\n"x"y,1', ',');
  assert.deepEqual(stray.rows[1], ['xy', '1']);
  assert.ok(stray.warnings.some((w) => /after a closing quote/.test(w.message)));
  const bare = parser.parseCsv('a,b\nab"c,1', ',');
  assert.deepEqual(bare.rows[1], ['ab"c', '1']);
  assert.equal(bare.warnings.filter((w) => /Quote inside/.test(w.message)).length, 1);
});

test('detects comma, tab and semicolon files', () => {
  assert.equal(parser.detectDelimiter('a,b,c\n1,2,3'), ',');
  assert.equal(parser.detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');
  assert.equal(parser.detectDelimiter('a;b;c\n1;2;3'), ';');
});

test('ignores delimiters that sit inside quotes when detecting', () => {
  assert.equal(parser.detectDelimiter('name;note\n"a, b, c, d";x\n"e, f, g";y'), ';');
});

test('prefers the delimiter that gives consistent columns over one that appears more often', () => {
  const sample = 'item;price\nLamp, desk;12,5\nChair, wood;40,0';
  assert.equal(parser.detectDelimiter(sample), ';');
});

test('falls back to a comma when nothing splits the text', () => {
  assert.equal(parser.detectDelimiter(''), ',');
  assert.equal(parser.detectDelimiter('just one column\nof words'), ',');
  assert.equal(parser.detectDelimiter(null), ',');
});

test('parseCsv detects the delimiter when none is given and reports its name', () => {
  const result = parser.parseCsv('a;b\n1;2');
  assert.equal(result.delimiter, ';');
  assert.equal(result.delimiterName, 'semicolon');
  assert.deepEqual(result.rows, [['a', 'b'], ['1', '2']]);
  assert.equal(parser.parseCsv('a\tb\n1\t2', '\t').delimiterName, 'tab');
});

test('is deterministic for the same input', () => {
  const raw = 'a;b\n"x;y";2\n3';
  assert.deepEqual(parser.parseCsv(raw), parser.parseCsv(raw));
});

test('classifies single cells', () => {
  assert.equal(parser.classifyCell('42'), 'number');
  assert.equal(parser.classifyCell('-3.5'), 'number');
  assert.equal(parser.classifyCell('1,249.50'), 'number');
  assert.equal(parser.classifyCell('$118.90'), 'number');
  assert.equal(parser.classifyCell('12%'), 'number');
  assert.equal(parser.classifyCell('1e3'), 'number');
  assert.equal(parser.classifyCell('TRUE'), 'boolean');
  assert.equal(parser.classifyCell('no'), 'boolean');
  assert.equal(parser.classifyCell('2026-02-28'), 'date');
  assert.equal(parser.classifyCell('2026-03-04T10:15:00Z'), 'date');
  assert.equal(parser.classifyCell('31/12/2026'), 'date');
  assert.equal(parser.classifyCell('  '), 'empty');
  assert.equal(parser.classifyCell('AZ-101'), 'string');
  assert.equal(parser.classifyCell('.'), 'string');
  assert.equal(parser.classifyCell('-'), 'string');
});

test('validates calendar dates including leap years', () => {
  assert.equal(parser.isDate('2028-02-29'), true);
  assert.equal(parser.isDate('2026-02-29'), false);
  assert.equal(parser.isDate('2100-02-29'), false);
  assert.equal(parser.isDate('2000-02-29'), true);
  assert.equal(parser.isDate('2026-13-01'), false);
  assert.equal(parser.isDate('2026-04-31'), false);
  assert.equal(parser.isDate('02/30/2026'), false);
});

test('infers one type per column and names the columns', () => {
  const rows = [
    ['sku', 'price', 'in_stock', 'listed', 'note'],
    ['A', '1.5', 'true', '2026-01-02', 'x'],
    ['B', '2', 'false', '2026-01-03', ''],
    ['C', '', 'yes', '2026-01-04', '7'],
  ];
  const types = parser.inferColumnTypes(rows);
  assert.deepEqual(types.map((t) => t.type), ['string', 'number', 'boolean', 'date', 'string']);
  assert.deepEqual(types.map((t) => t.name), ['sku', 'price', 'in_stock', 'listed', 'note']);
  assert.equal(types[1].counts.empty, 1);
});

test('treats 0 and 1 as numbers, not booleans', () => {
  const types = parser.inferColumnTypes([['flag'], ['1'], ['0']]);
  assert.equal(types[0].type, 'number');
});

test('falls back to string for mixed columns and empty for blank columns', () => {
  const types = parser.inferColumnTypes([['qty', 'spare'], ['4', ''], ['many', ' ']]);
  assert.equal(types[0].type, 'string');
  assert.equal(types[1].type, 'empty');
});

test('covers header-only input and short rows', () => {
  assert.deepEqual(parser.inferColumnTypes([['a', 'b']]).map((t) => t.type), ['empty', 'empty']);
  const types = parser.inferColumnTypes([['a'], ['1', '2025-01-01']]);
  assert.equal(types.length, 2);
  assert.equal(types[1].name, 'column 2');
  assert.equal(types[1].type, 'date');
});

test('converts numeric text', () => {
  assert.equal(parser.toNumber('1,249.50'), 1249.5);
  assert.equal(parser.toNumber('$118.90'), 118.9);
  assert.equal(parser.toNumber('12%'), 12);
  assert.ok(Number.isNaN(parser.toNumber('abc')));
});

test('summarizes counts, ranges and distinct values', () => {
  const rows = [
    ['sku', 'price', 'listed'],
    ['A', '10', '2026-03-04'],
    ['B', '$20.50', '2026-01-02'],
    ['A', '', '2026-02-01'],
  ];
  const summary = parser.summarize(rows);
  assert.equal(summary.dataRows, 3);
  assert.equal(summary.columnCount, 3);
  assert.equal(summary.columns[0].unique, 2);
  assert.deepEqual(
    [summary.columns[1].min, summary.columns[1].max, summary.columns[1].mean, summary.columns[1].empty],
    [10, 20.5, 15.25, 1],
  );
  assert.deepEqual([summary.columns[2].min, summary.columns[2].max], ['2026-01-02', '2026-03-04']);
  assert.deepEqual(parser.summarize([]), { dataRows: 0, columnCount: 0, columns: [] });
});

test('a full export round trip: parse then infer', () => {
  const raw = 'order_id;total;paid;placed_at\nA-1;"1,249.50";true;2026-11-02\nA-2;86;false;2026-11-03';
  const { rows, delimiter } = parser.parseCsv(raw);
  assert.equal(delimiter, ';');
  assert.deepEqual(parser.inferColumnTypes(rows).map((t) => t.type), ['string', 'number', 'boolean', 'date']);
});

test('parses a client retainer sheet with quoted names and a multi-line note', () => {
  const raw = 'client,lead,retainer\nNorthwind Coffee,"Ito, Priya",4800\nLumen Dental,"Mensah, Kofi","Renewal call\n(bring case study)"';
  const result = parser.parseCsv(raw);
  assert.equal(result.delimiter, ',');
  assert.deepEqual(result.rows[1], ['Northwind Coffee', 'Ito, Priya', '4800']);
  assert.equal(result.rows[2][2], 'Renewal call\n(bring case study)');
  assert.deepEqual(result.warnings, []);
});

test('infers types for a timesheet with fractional hours and a billable flag', () => {
  const raw = 'campaign;hours;billable;logged_on\nSpring launch;6.5;true;2026-11-02\nHoliday reel;11.25;false;2026-11-03';
  const { rows } = parser.parseCsv(raw);
  assert.deepEqual(parser.inferColumnTypes(rows).map((t) => t.type), ['string', 'number', 'boolean', 'date']);
  const summary = parser.summarize(rows);
  assert.deepEqual([summary.columns[1].min, summary.columns[1].max, summary.columns[1].mean], [6.5, 11.25, 8.88]);
});

test('a tab separated invoice export flags the short and the long row', () => {
  const raw = 'invoice\tclient\tamount\nINV-1\tNorthwind\t$4,800.00\nINV-2\tLumen\nINV-3\tBlue Harbor\t$9,200.00\textra';
  const { warnings, delimiterName } = parser.parseCsv(raw);
  assert.equal(delimiterName, 'tab');
  assert.deepEqual(warnings.map((w) => w.line), [3, 4]);
});

test('a currency column with one text entry falls back to string', () => {
  const rows = [['amount'], ['$4,800.00'], ['pending'], ['$2,650.00']];
  assert.equal(parser.inferColumnTypes(rows)[0].type, 'string');
});

test('an ampersand and a comma inside a quoted client name stay in one field', () => {
  const { rows, warnings } = parser.parseCsv('client,amount\n"Sable & Finch, Ltd",3100', ',');
  assert.deepEqual(rows[1], ['Sable & Finch, Ltd', '3100']);
  assert.deepEqual(warnings, []);
});

test('repeated plus signs in a field parse without slowing down', () => {
  const pattern = ['(a+', ')+$'].join('');
  const { rows } = parser.parseCsv('pattern,note\n"' + pattern + '",ok', ',');
  assert.equal(rows[1][0], pattern);
  const long = 'a'.repeat(5000) + '!';
  assert.equal(parser.classifyCell(long), 'string');
});
