import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VirtualMuseum3dDataTable, COLUMNS, SAMPLE_ROWS, parseDate, toSortable, compareValues, csvEscape, clampInt
} from './sortable-table.js';

const cols = [
  { key: 'acc', label: 'Accession', type: 'string' },
  { key: 'value', label: 'Value', type: 'number' },
  { key: 'acquired', label: 'Acquired', type: 'date' }
];
const rows = [
  { acc: 'B-10', value: 20, acquired: '2026-03-01' },
  { acc: 'B-2', value: 5, acquired: '2026-01-15' },
  { acc: 'a-3', value: 20, acquired: '2025-12-31' },
  { acc: 'C-1', value: null, acquired: null },
  { acc: 'D-4', value: 7.5, acquired: 'not a date' }
];
const make = (extra = {}) => new VirtualMuseum3dDataTable(rows, cols, { pageSize: 2, ...extra });

test('parseDate accepts ISO dates and rejects impossible ones', () => {
  assert.equal(parseDate('2026-02-28'), Date.UTC(2026, 1, 28));
  assert.equal(parseDate('2028-02-29'), Date.UTC(2028, 1, 29));
  assert.ok(Number.isNaN(parseDate('2026-02-29')));
  assert.ok(Number.isNaN(parseDate('2026-13-01')));
  assert.ok(Number.isNaN(parseDate('yesterday')));
  assert.ok(Number.isNaN(parseDate(null)));
  assert.equal(parseDate('2026-05-01T10:00:00Z'), Date.UTC(2026, 4, 1));
});

test('toSortable normalises each column type and nulls bad values', () => {
  assert.equal(toSortable('$1,299.50', 'number'), 1299.5);
  assert.equal(toSortable('abc', 'number'), null);
  assert.equal(toSortable(0, 'number'), 0);
  assert.equal(toSortable('', 'string'), null);
  assert.equal(toSortable(undefined, 'date'), null);
  assert.equal(toSortable('2026-01-02', 'date'), Date.UTC(2026, 0, 2));
  assert.equal(toSortable(42, 'string'), '42');
});

test('compareValues orders numbers, dates and strings (natural, case-insensitive)', () => {
  assert.equal(compareValues(1, 2, 'number'), -1);
  assert.equal(compareValues(2, 2, 'number'), 0);
  assert.equal(compareValues(3, 2, 'date'), 1);
  assert.ok(compareValues('B-2', 'B-10', 'string') < 0, 'natural numeric order');
  assert.equal(compareValues('abc', 'ABC', 'string'), 0);
});

test('sortBy ascending and descending on a number column, stable on ties', () => {
  const t = make();
  t.sortBy('value', 'asc');
  assert.deepEqual(t.getView().map((r) => r.acc), ['B-2', 'D-4', 'B-10', 'a-3', 'C-1']);
  t.sortBy('value', 'desc');
  assert.deepEqual(t.getView().map((r) => r.acc), ['B-10', 'a-3', 'D-4', 'B-2', 'C-1']);
});

test('empty values sink to the bottom in both directions', () => {
  const t = make();
  t.sortBy('acquired', 'asc');
  assert.deepEqual(t.getView().map((r) => r.acc).slice(-2).sort(), ['C-1', 'D-4']);
  t.sortBy('acquired', 'desc');
  assert.deepEqual(t.getView().map((r) => r.acc).slice(-2).sort(), ['C-1', 'D-4']);
  assert.equal(t.getView()[0].acc, 'B-10');
});

test('date column sorts chronologically, not alphabetically', () => {
  const t = make();
  t.sortBy('acquired', 'asc');
  assert.deepEqual(t.getView().slice(0, 3).map((r) => r.acc), ['a-3', 'B-2', 'B-10']);
});

test('string column uses natural, case-insensitive order', () => {
  const t = make();
  t.sortBy('acc', 'asc');
  assert.deepEqual(t.getView().map((r) => r.acc), ['a-3', 'B-2', 'B-10', 'C-1', 'D-4']);
});

test('multi-column sort uses later keys as tie-breakers and reports priorities', () => {
  const t = make();
  t.sortBy('value', 'desc');
  t.sortBy('acc', 'asc', { append: true });
  assert.deepEqual(t.getSorts(), [
    { column: 'value', direction: 'desc', priority: 1 },
    { column: 'acc', direction: 'asc', priority: 2 }
  ]);
  assert.deepEqual(t.getView().map((r) => r.acc).slice(0, 2), ['a-3', 'B-10']);
  t.sortBy('acc', 'desc', { append: true });
  assert.deepEqual(t.getView().map((r) => r.acc).slice(0, 2), ['B-10', 'a-3']);
  assert.equal(t.getSorts().length, 2);
});

test('sortBy without append replaces earlier keys; none removes a key', () => {
  const t = make();
  t.sortBy('value', 'asc');
  t.sortBy('acc', 'asc', { append: true });
  t.sortBy('acquired', 'desc');
  assert.deepEqual(t.getSorts().map((s) => s.column), ['acquired']);
  t.sortBy('value', 'asc', { append: true });
  t.sortBy('acquired', 'none', { append: true });
  assert.deepEqual(t.getSorts().map((s) => s.column), ['value']);
  t.sortBy('value', 'none');
  assert.deepEqual(t.getSorts(), []);
  assert.deepEqual(t.getView().map((r) => r.acc), rows.map((r) => r.acc));
});

test('cycleSort goes asc, desc, off', () => {
  const t = make();
  assert.equal(t.cycleSort('value')[0].direction, 'asc');
  assert.equal(t.cycleSort('value')[0].direction, 'desc');
  assert.deepEqual(t.cycleSort('value'), []);
});

test('sortBy rejects unknown columns and directions', () => {
  const t = make();
  assert.throws(() => t.sortBy('nope', 'asc'), RangeError);
  assert.throws(() => t.sortBy('value', 'sideways'), RangeError);
  assert.throws(() => t.cycleSort('nope'), RangeError);
});

test('sorting does not mutate the source rows or leak internal fields', () => {
  const copy = JSON.stringify(rows);
  const t = make();
  t.sortBy('value', 'desc');
  assert.equal(JSON.stringify(rows), copy);
  assert.ok(!('__i' in t.getPage(1).rows[0]));
  assert.ok(!('__i' in t.filterRows('B')[0]));
});

test('filterRows matches every term, case-insensitively, across all columns', () => {
  const t = make();
  assert.deepEqual(t.filterRows('b-').map((r) => r.acc), ['B-10', 'B-2']);
  assert.deepEqual(t.filterRows('B- 2026-03').map((r) => r.acc), ['B-10']);
  assert.deepEqual(t.filterRows('  A-3  ').map((r) => r.acc), ['a-3']);
  assert.deepEqual(t.filterRows('2026-01').map((r) => r.acc), ['B-2']);
  assert.deepEqual(t.filterRows('zzz'), []);
  assert.equal(t.filterRows('').length, rows.length);
  assert.equal(t.filterRows(null).length, rows.length);
});

test('filter and sort combine, and clearing the filter restores all rows', () => {
  const t = make();
  t.sortBy('value', 'desc');
  t.filterRows('b-');
  assert.deepEqual(t.getView().map((r) => r.acc), ['B-10', 'B-2']);
  t.filterRows('');
  assert.equal(t.filteredCount, 5);
  assert.equal(t.totalRows, 5);
});

test('getPage slices the view and reports ranges', () => {
  const t = make();
  const p1 = t.getPage(1);
  assert.deepEqual([p1.page, p1.pageCount, p1.total, p1.from, p1.to, p1.rows.length], [1, 3, 5, 1, 2, 2]);
  const p3 = t.getPage(3);
  assert.deepEqual([p3.from, p3.to, p3.rows.length], [5, 5, 1]);
});

test('getPage clamps out-of-range and junk page numbers', () => {
  const t = make();
  assert.equal(t.getPage(99).page, 3);
  assert.equal(t.getPage(0).page, 1);
  assert.equal(t.getPage(-4).page, 1);
  assert.equal(t.getPage('2').page, 2);
  assert.equal(t.getPage(NaN).page, 1);
  assert.equal(t.getPage(2.9).page, 2);
});

test('empty result gives one empty page and zero range', () => {
  const t = make();
  t.filterRows('nothing matches');
  const p = t.getPage(5);
  assert.deepEqual([p.page, p.pageCount, p.total, p.from, p.to, p.rows.length], [1, 1, 0, 0, 0, 0]);
  const empty = new VirtualMuseum3dDataTable([], cols);
  assert.equal(empty.getPage(1).total, 0);
  assert.equal(empty.toCsv(), 'Accession,Value,Acquired\r\n');
});

test('page size changes the page count and is clamped', () => {
  const t = make();
  t.setPageSize(5);
  assert.equal(t.pageCount, 1);
  assert.equal(t.setPageSize(0), 1);
  assert.equal(t.setPageSize('abc'), 1);
  assert.equal(t.setPageSize(9999), 500);
});

test('pages after sorting are consistent and cover every row exactly once', () => {
  const t = new VirtualMuseum3dDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 7 });
  t.sortBy('value', 'desc');
  t.sortBy('title', 'asc', { append: true });
  const seen = [];
  for (let p = 1; p <= t.pageCount; p++) seen.push(...t.getPage(p).rows.map((r) => r.acc));
  assert.equal(seen.length, SAMPLE_ROWS.length);
  assert.equal(new Set(seen).size, SAMPLE_ROWS.length);
  const values = t.getView().map((r) => r.value);
  for (let i = 1; i < values.length; i++) assert.ok(values[i - 1] >= values[i]);
});

test('csvEscape follows RFC 4180', () => {
  assert.equal(csvEscape('plain'), 'plain');
  assert.equal(csvEscape('a,b'), '"a,b"');
  assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
  assert.equal(csvEscape('line1\nline2'), '"line1\nline2"');
  assert.equal(csvEscape('cr\rhere'), '"cr\rhere"');
  assert.equal(csvEscape(null), '');
  assert.equal(csvEscape(undefined), '');
  assert.equal(csvEscape(0), '0');
  assert.equal(csvEscape(''), '');
});

test('toCsv writes a header, CRLF line breaks and a trailing CRLF', () => {
  const t = make();
  const csv = t.toCsv();
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'Accession,Value,Acquired');
  assert.equal(lines.length, rows.length + 2);
  assert.equal(lines[lines.length - 1], '');
  assert.equal(lines[4], 'C-1,,');
  assert.ok(!/(?<!\r)\n/.test(csv), 'no bare LF');
});

test('toCsv exports the filtered and sorted view across all pages, or everything with { all: true }', () => {
  const t = make();
  t.sortBy('value', 'desc');
  t.filterRows('b-');
  assert.equal(t.toCsv(), 'Accession,Value,Acquired\r\nB-10,20,2026-03-01\r\nB-2,5,2026-01-15\r\n');
  assert.equal(t.toCsv({ all: true }).split('\r\n').length, rows.length + 2);
});

test('toCsv quotes tricky artefact titles and round-trips through a parser', () => {
  const t = new VirtualMuseum3dDataTable(SAMPLE_ROWS, COLUMNS);
  t.filterRows('Maenads');
  const csv = t.toCsv();
  assert.ok(csv.includes('"Red-figure Amphora ""Dancing Maenads"""'));
  const parsed = parseCsv(csv);
  assert.equal(parsed[0].length, COLUMNS.length);
  assert.equal(parsed[1][1], 'Red-figure Amphora "Dancing Maenads"');
  assert.equal(parsed[1][3], '-440');
  assert.equal(parsed[1][4], '240000');
});

test('full sample export parses back to the same number of rows and columns', () => {
  const t = new VirtualMuseum3dDataTable(SAMPLE_ROWS, COLUMNS);
  const parsed = parseCsv(t.toCsv());
  assert.equal(parsed.length, SAMPLE_ROWS.length + 1);
  assert.ok(parsed.every((r) => r.length === COLUMNS.length));
});

test('sample data is well formed and the output is deterministic', () => {
  assert.ok(SAMPLE_ROWS.length >= 30);
  assert.equal(new Set(SAMPLE_ROWS.map((r) => r.acc)).size, SAMPLE_ROWS.length);
  assert.ok(SAMPLE_ROWS.every((r) => Number.isFinite(parseDate(r.acquired))));
  const a = new VirtualMuseum3dDataTable(SAMPLE_ROWS, COLUMNS);
  const b = new VirtualMuseum3dDataTable(SAMPLE_ROWS, COLUMNS);
  a.sortBy('score', 'desc'); b.sortBy('score', 'desc');
  assert.equal(a.toCsv(), b.toCsv());
  assert.equal(a.getView().at(-1).score, null, 'unrated artefacts sort last');
});

test('clampInt guards against junk', () => {
  assert.equal(clampInt('7', 1, 10), 7);
  assert.equal(clampInt(Infinity, 1, 10), 1);
  assert.equal(clampInt(50, 1, 10), 10);
  assert.equal(clampInt(undefined, 3, 10), 3);
});

/* Minimal RFC 4180 reader used only to prove the writer round-trips. */
function parseCsv(text) {
  const out = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { row.push(field); out.push(row); row = []; field = ''; i++; }
    else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); out.push(row); }
  return out;
}

test('BCE years are negative numbers and sort before the common era', () => {
  const t = new VirtualMuseum3dDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 50 });
  t.sortBy('year', 'asc');
  const years = t.getView().map((r) => r.year);
  assert.equal(years[0], -1850);
  assert.equal(years.at(-1), 1968);
  for (let i = 1; i < years.length; i++) assert.ok(years[i - 1] <= years[i]);
  assert.ok(years.indexOf(-50) < years.indexOf(60), '50 BCE comes before 60 CE');
});

test('sorting by gallery then insured value keeps each gallery together, priciest first', () => {
  const t = new VirtualMuseum3dDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 50 });
  t.sortBy('gallery', 'asc');
  t.sortBy('value', 'desc', { append: true });
  const view = t.getView();
  assert.equal(view[0].gallery, 'Americas Wing');
  assert.equal(view[0].acc, 'AME-0702');
  const egypt = view.filter((r) => r.gallery === 'Egyptian Hall').map((r) => r.value);
  assert.deepEqual(egypt, [...egypt].sort((a, b) => b - a));
});

test('search matches accession prefixes and the gallery name together', () => {
  const t = new VirtualMuseum3dDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 50 });
  assert.equal(t.filterRows('egy-').length, 5);
  assert.equal(t.filterRows('roman bronze').length, 1);
  assert.equal(t.filterRows('no such relic').length, 0);
  assert.equal(t.getPage(1).from, 0);
  assert.equal(t.toCsv().split('\r\n').length, 2, 'empty result still exports the header');
});

test('unrated artefacts stay at the bottom when sorting visitor rating either way', () => {
  const t = new VirtualMuseum3dDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 50 });
  const unrated = SAMPLE_ROWS.filter((r) => r.score === null).length;
  for (const dir of ['asc', 'desc']) {
    t.sortBy('score', dir);
    const tail = t.getView().slice(-unrated);
    assert.ok(tail.every((r) => r.score === null));
  }
});
