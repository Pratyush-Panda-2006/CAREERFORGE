import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MusicDawStudioDataTable, COLUMNS, SAMPLE_ROWS, parseDate, toSortable, compareValues, csvEscape, clampInt
} from './sortable-table.js';

const cols = [
  { key: 'clip', label: 'Clip', type: 'string' },
  { key: 'bpm', label: 'BPM', type: 'number' },
  { key: 'added', label: 'Added', type: 'date' }
];
const rows = [
  { clip: 'B-10', bpm: 20, added: '2026-03-01' },
  { clip: 'B-2', bpm: 5, added: '2026-01-15' },
  { clip: 'a-3', bpm: 20, added: '2025-12-31' },
  { clip: 'C-1', bpm: null, added: null },
  { clip: 'D-4', bpm: 7.5, added: 'not a date' }
];
const make = (extra = {}) => new MusicDawStudioDataTable(rows, cols, { pageSize: 2, ...extra });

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
  t.sortBy('bpm', 'asc');
  assert.deepEqual(t.getView().map((r) => r.clip), ['B-2', 'D-4', 'B-10', 'a-3', 'C-1']);
  t.sortBy('bpm', 'desc');
  assert.deepEqual(t.getView().map((r) => r.clip), ['B-10', 'a-3', 'D-4', 'B-2', 'C-1']);
});

test('empty values sink to the bottom in both directions', () => {
  const t = make();
  t.sortBy('added', 'asc');
  assert.deepEqual(t.getView().map((r) => r.clip).slice(-2).sort(), ['C-1', 'D-4']);
  t.sortBy('added', 'desc');
  assert.deepEqual(t.getView().map((r) => r.clip).slice(-2).sort(), ['C-1', 'D-4']);
  assert.equal(t.getView()[0].clip, 'B-10');
});

test('date column sorts chronologically, not alphabetically', () => {
  const t = make();
  t.sortBy('added', 'asc');
  assert.deepEqual(t.getView().slice(0, 3).map((r) => r.clip), ['a-3', 'B-2', 'B-10']);
});

test('string column uses natural, case-insensitive order', () => {
  const t = make();
  t.sortBy('clip', 'asc');
  assert.deepEqual(t.getView().map((r) => r.clip), ['a-3', 'B-2', 'B-10', 'C-1', 'D-4']);
});

test('multi-column sort uses later keys as tie-breakers and reports priorities', () => {
  const t = make();
  t.sortBy('bpm', 'desc');
  t.sortBy('clip', 'asc', { append: true });
  assert.deepEqual(t.getSorts(), [
    { column: 'bpm', direction: 'desc', priority: 1 },
    { column: 'clip', direction: 'asc', priority: 2 }
  ]);
  assert.deepEqual(t.getView().map((r) => r.clip).slice(0, 2), ['a-3', 'B-10']);
  t.sortBy('clip', 'desc', { append: true });
  assert.deepEqual(t.getView().map((r) => r.clip).slice(0, 2), ['B-10', 'a-3']);
  assert.equal(t.getSorts().length, 2);
});

test('sortBy without append replaces earlier keys; none removes a key', () => {
  const t = make();
  t.sortBy('bpm', 'asc');
  t.sortBy('clip', 'asc', { append: true });
  t.sortBy('added', 'desc');
  assert.deepEqual(t.getSorts().map((s) => s.column), ['added']);
  t.sortBy('bpm', 'asc', { append: true });
  t.sortBy('added', 'none', { append: true });
  assert.deepEqual(t.getSorts().map((s) => s.column), ['bpm']);
  t.sortBy('bpm', 'none');
  assert.deepEqual(t.getSorts(), []);
  assert.deepEqual(t.getView().map((r) => r.clip), rows.map((r) => r.clip));
});

test('cycleSort goes asc, desc, off', () => {
  const t = make();
  assert.equal(t.cycleSort('bpm')[0].direction, 'asc');
  assert.equal(t.cycleSort('bpm')[0].direction, 'desc');
  assert.deepEqual(t.cycleSort('bpm'), []);
});

test('sortBy rejects unknown columns and directions', () => {
  const t = make();
  assert.throws(() => t.sortBy('nope', 'asc'), RangeError);
  assert.throws(() => t.sortBy('bpm', 'sideways'), RangeError);
  assert.throws(() => t.cycleSort('nope'), RangeError);
});

test('sorting does not mutate the source rows or leak internal fields', () => {
  const copy = JSON.stringify(rows);
  const t = make();
  t.sortBy('bpm', 'desc');
  assert.equal(JSON.stringify(rows), copy);
  assert.ok(!('__i' in t.getPage(1).rows[0]));
  assert.ok(!('__i' in t.filterRows('B')[0]));
});

test('filterRows matches every term, case-insensitively, across all columns', () => {
  const t = make();
  assert.deepEqual(t.filterRows('b-').map((r) => r.clip), ['B-10', 'B-2']);
  assert.deepEqual(t.filterRows('B- 2026-03').map((r) => r.clip), ['B-10']);
  assert.deepEqual(t.filterRows('  A-3  ').map((r) => r.clip), ['a-3']);
  assert.deepEqual(t.filterRows('2026-01').map((r) => r.clip), ['B-2']);
  assert.deepEqual(t.filterRows('zzz'), []);
  assert.equal(t.filterRows('').length, rows.length);
  assert.equal(t.filterRows(null).length, rows.length);
});

test('filter and sort combine, and clearing the filter restores all rows', () => {
  const t = make();
  t.sortBy('bpm', 'desc');
  t.filterRows('b-');
  assert.deepEqual(t.getView().map((r) => r.clip), ['B-10', 'B-2']);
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
  const empty = new MusicDawStudioDataTable([], cols);
  assert.equal(empty.getPage(1).total, 0);
  assert.equal(empty.toCsv(), 'Clip,BPM,Added\r\n');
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
  const t = new MusicDawStudioDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 7 });
  t.sortBy('bpm', 'desc');
  t.sortBy('name', 'asc', { append: true });
  const seen = [];
  for (let p = 1; p <= t.pageCount; p++) seen.push(...t.getPage(p).rows.map((r) => r.id));
  assert.equal(seen.length, SAMPLE_ROWS.length);
  assert.equal(new Set(seen).size, SAMPLE_ROWS.length);
  const tempos = t.getView().map((r) => r.bpm);
  for (let i = 1; i < tempos.length; i++) assert.ok(tempos[i - 1] >= tempos[i]);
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
  assert.equal(lines[0], 'Clip,BPM,Added');
  assert.equal(lines.length, rows.length + 2);
  assert.equal(lines[lines.length - 1], '');
  assert.equal(lines[4], 'C-1,,');
  assert.ok(!/(?<!\r)\n/.test(csv), 'no bare LF');
});

test('toCsv exports the filtered and sorted view across all pages, or everything with { all: true }', () => {
  const t = make();
  t.sortBy('bpm', 'desc');
  t.filterRows('b-');
  assert.equal(t.toCsv(), 'Clip,BPM,Added\r\nB-10,20,2026-03-01\r\nB-2,5,2026-01-15\r\n');
  assert.equal(t.toCsv({ all: true }).split('\r\n').length, rows.length + 2);
});

test('toCsv quotes tricky sample names and round-trips through a parser', () => {
  const t = new MusicDawStudioDataTable(SAMPLE_ROWS, COLUMNS);
  t.filterRows('Sub Drop');
  const csv = t.toCsv();
  assert.ok(csv.includes('"Kick ""Sub Drop"", long tail"'));
  const parsed = parseCsv(csv);
  assert.equal(parsed[0].length, COLUMNS.length);
  assert.equal(parsed[1][1], 'Kick "Sub Drop", long tail');
  assert.equal(parsed[1][3], '124');
});

test('full sample export parses back to the same number of rows and columns', () => {
  const t = new MusicDawStudioDataTable(SAMPLE_ROWS, COLUMNS);
  const parsed = parseCsv(t.toCsv());
  assert.equal(parsed.length, SAMPLE_ROWS.length + 1);
  assert.ok(parsed.every((r) => r.length === COLUMNS.length));
});

test('sample data is well formed and the output is deterministic', () => {
  assert.ok(SAMPLE_ROWS.length >= 30);
  assert.equal(new Set(SAMPLE_ROWS.map((r) => r.id)).size, SAMPLE_ROWS.length);
  assert.ok(SAMPLE_ROWS.every((r) => Number.isFinite(parseDate(r.added))));
  const a = new MusicDawStudioDataTable(SAMPLE_ROWS, COLUMNS);
  const b = new MusicDawStudioDataTable(SAMPLE_ROWS, COLUMNS);
  a.sortBy('rating', 'desc'); b.sortBy('rating', 'desc');
  assert.equal(a.toCsv(), b.toCsv());
  assert.equal(a.getView().at(-1).rating, null, 'unrated samples sort last');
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

test('sample library: tempo-less clips sort last and category then BPM tie-break works', () => {
  const t = new MusicDawStudioDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 50 });
  t.sortBy('bpm', 'asc');
  const view = t.getView();
  const firstEmpty = view.findIndex((r) => r.bpm === null);
  assert.ok(firstEmpty > 0 && view.slice(firstEmpty).every((r) => r.bpm === null));
  t.sortBy('category', 'asc');
  t.sortBy('bpm', 'desc', { append: true });
  const drums = t.getView().filter((r) => r.category === 'Drums').map((r) => r.bpm);
  assert.deepEqual(drums, [...drums].sort((a, b) => b - a));
  assert.equal(t.getView()[0].category, 'Bass');
});

test('sample library: search matches id, name and category, and CSV keeps the comma in a quoted name', () => {
  const t = new MusicDawStudioDataTable(SAMPLE_ROWS, COLUMNS);
  assert.ok(t.filterRows('fx-').every((r) => r.id.startsWith('FX-')));
  assert.ok(t.filterRows('pads').length >= 3);
  t.filterRows('long tail');
  assert.ok(t.toCsv().includes('"Kick ""Sub Drop"", long tail"'));
});
