import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DroneDeliverySkywayDataTable, COLUMNS, SAMPLE_ROWS, parseDate, toSortable, compareValues, csvEscape, clampInt
} from './sortable-table.js';

const cols = [
  { key: 'flight', label: 'Flight', type: 'string' },
  { key: 'payload', label: 'Payload', type: 'number' },
  { key: 'launched', label: 'Launched', type: 'date' }
];
const rows = [
  { flight: 'SW-10', payload: 2, launched: '2026-03-01' },
  { flight: 'SW-2', payload: 0.5, launched: '2026-01-15' },
  { flight: 'sw-3', payload: 2, launched: '2025-12-31' },
  { flight: 'SW-1', payload: null, launched: null },
  { flight: 'SW-4', payload: 7.5, launched: 'not a date' }
];
const make = (extra = {}) => new DroneDeliverySkywayDataTable(rows, cols, { pageSize: 2, ...extra });

test('parseDate accepts ISO dates and rejects impossible ones', () => {
  assert.equal(parseDate('2026-02-28'), Date.UTC(2026, 1, 28));
  assert.equal(parseDate('2028-02-29'), Date.UTC(2028, 1, 29));
  assert.ok(Number.isNaN(parseDate('2026-02-29')));
  assert.ok(Number.isNaN(parseDate('2026-13-01')));
  assert.ok(Number.isNaN(parseDate('next week')));
  assert.ok(Number.isNaN(parseDate(null)));
  assert.equal(parseDate('2026-05-01T10:00:00Z'), Date.UTC(2026, 4, 1));
});

test('toSortable normalises each column type and nulls bad values', () => {
  assert.equal(toSortable('1,299.50', 'number'), 1299.5);
  assert.equal(toSortable('61%', 'number'), 61);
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
  assert.ok(compareValues('SW-2', 'SW-10', 'string') < 0, 'natural numeric order');
  assert.equal(compareValues('sw-1', 'SW-1', 'string'), 0);
});

test('sortBy ascending and descending on a number column, stable on ties', () => {
  const t = make();
  t.sortBy('payload', 'asc');
  assert.deepEqual(t.getView().map((r) => r.flight), ['SW-2', 'SW-10', 'sw-3', 'SW-4', 'SW-1']);
  t.sortBy('payload', 'desc');
  assert.deepEqual(t.getView().map((r) => r.flight), ['SW-4', 'SW-10', 'sw-3', 'SW-2', 'SW-1']);
});

test('empty readings sink to the bottom in both directions', () => {
  const t = make();
  t.sortBy('launched', 'asc');
  assert.deepEqual(t.getView().map((r) => r.flight).slice(-2).sort(), ['SW-1', 'SW-4']);
  t.sortBy('launched', 'desc');
  assert.deepEqual(t.getView().map((r) => r.flight).slice(-2).sort(), ['SW-1', 'SW-4']);
  assert.equal(t.getView()[0].flight, 'SW-10');
});

test('date column sorts chronologically, not alphabetically', () => {
  const t = make();
  t.sortBy('launched', 'asc');
  assert.deepEqual(t.getView().slice(0, 3).map((r) => r.flight), ['sw-3', 'SW-2', 'SW-10']);
});

test('string column uses natural, case-insensitive order', () => {
  const t = make();
  t.sortBy('flight', 'asc');
  assert.deepEqual(t.getView().map((r) => r.flight), ['SW-1', 'SW-2', 'sw-3', 'SW-4', 'SW-10']);
});

test('multi-column sort uses later keys as tie-breakers and reports priorities', () => {
  const t = make();
  t.sortBy('payload', 'desc');
  t.sortBy('flight', 'asc', { append: true });
  assert.deepEqual(t.getSorts(), [
    { column: 'payload', direction: 'desc', priority: 1 },
    { column: 'flight', direction: 'asc', priority: 2 }
  ]);
  assert.deepEqual(t.getView().map((r) => r.flight).slice(0, 3), ['SW-4', 'sw-3', 'SW-10']);
  t.sortBy('flight', 'desc', { append: true });
  assert.deepEqual(t.getView().map((r) => r.flight).slice(1, 3), ['SW-10', 'sw-3']);
  assert.equal(t.getSorts().length, 2);
});

test('sortBy without append replaces earlier keys; none removes a key', () => {
  const t = make();
  t.sortBy('payload', 'asc');
  t.sortBy('flight', 'asc', { append: true });
  t.sortBy('launched', 'desc');
  assert.deepEqual(t.getSorts().map((s) => s.column), ['launched']);
  t.sortBy('payload', 'asc', { append: true });
  t.sortBy('launched', 'none', { append: true });
  assert.deepEqual(t.getSorts().map((s) => s.column), ['payload']);
  t.sortBy('payload', 'none');
  assert.deepEqual(t.getSorts(), []);
  assert.deepEqual(t.getView().map((r) => r.flight), rows.map((r) => r.flight));
});

test('cycleSort goes asc, desc, off, and clearSort resets', () => {
  const t = make();
  assert.equal(t.cycleSort('payload')[0].direction, 'asc');
  assert.equal(t.cycleSort('payload')[0].direction, 'desc');
  assert.deepEqual(t.cycleSort('payload'), []);
  t.sortBy('flight', 'desc');
  assert.deepEqual(t.clearSort(), []);
});

test('sortBy rejects unknown columns and directions', () => {
  const t = make();
  assert.throws(() => t.sortBy('nope', 'asc'), RangeError);
  assert.throws(() => t.sortBy('payload', 'sideways'), RangeError);
  assert.throws(() => t.cycleSort('nope'), RangeError);
});

test('sorting does not mutate the source rows or leak internal fields', () => {
  const copy = JSON.stringify(rows);
  const t = make();
  t.sortBy('payload', 'desc');
  assert.equal(JSON.stringify(rows), copy);
  assert.ok(!('__i' in t.getPage(1).rows[0]));
  assert.ok(!('__i' in t.filterRows('SW')[0]));
});

test('filterRows matches every term, case-insensitively, across all columns', () => {
  const t = make();
  assert.deepEqual(t.filterRows('sw-1').map((r) => r.flight), ['SW-10', 'SW-1']);
  assert.deepEqual(t.filterRows('SW-1 2026-03').map((r) => r.flight), ['SW-10']);
  assert.deepEqual(t.filterRows('  SW-3  ').map((r) => r.flight), ['sw-3']);
  assert.deepEqual(t.filterRows('2026-01').map((r) => r.flight), ['SW-2']);
  assert.deepEqual(t.filterRows('zzz'), []);
  assert.equal(t.filterRows('').length, rows.length);
  assert.equal(t.filterRows(null).length, rows.length);
});

test('filter and sort combine, and clearing the filter restores all rows', () => {
  const t = make();
  t.sortBy('payload', 'desc');
  t.filterRows('sw-1');
  assert.deepEqual(t.getView().map((r) => r.flight), ['SW-10', 'SW-1']);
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
  const empty = new DroneDeliverySkywayDataTable([], cols);
  assert.equal(empty.getPage(1).total, 0);
  assert.equal(empty.toCsv(), 'Flight,Payload,Launched\r\n');
});

test('page size changes the page count and is clamped', () => {
  const t = make();
  t.setPageSize(5);
  assert.equal(t.pageCount, 1);
  assert.equal(t.setPageSize(0), 1);
  assert.equal(t.setPageSize('abc'), 1);
  assert.equal(t.setPageSize(9999), 500);
});

test('pages after sorting cover every row exactly once', () => {
  const t = new DroneDeliverySkywayDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 7 });
  t.sortBy('payload', 'desc');
  t.sortBy('flight', 'asc', { append: true });
  const seen = [];
  for (let p = 1; p <= t.pageCount; p++) seen.push(...t.getPage(p).rows.map((r) => r.flight));
  assert.equal(seen.length, SAMPLE_ROWS.length);
  assert.equal(new Set(seen).size, SAMPLE_ROWS.length);
  const loads = t.getView().map((r) => r.payload);
  for (let i = 1; i < loads.length; i++) assert.ok(loads[i - 1] >= loads[i]);
});

test('csvEscape follows RFC 4180', () => {
  assert.equal(csvEscape('plain'), 'plain');
  assert.equal(csvEscape('a,b'), '"a,b"');
  assert.equal(csvEscape('say "go"'), '"say ""go"""');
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
  assert.equal(lines[0], 'Flight,Payload,Launched');
  assert.equal(lines.length, rows.length + 2);
  assert.equal(lines[lines.length - 1], '');
  assert.equal(lines[4], 'SW-1,,');
  assert.ok(!/(?<!\r)\n/.test(csv), 'no bare LF');
});

test('toCsv exports the filtered and sorted view across all pages, or everything with { all: true }', () => {
  const t = make();
  t.sortBy('payload', 'desc');
  t.filterRows('sw-1');
  assert.equal(t.toCsv(), 'Flight,Payload,Launched\r\nSW-10,2,2026-03-01\r\nSW-1,,\r\n');
  assert.equal(t.toCsv({ all: true }).split('\r\n').length, rows.length + 2);
});

test('toCsv quotes quoted lane names with commas and round-trips through a parser', () => {
  const t = new DroneDeliverySkywayDataTable(SAMPLE_ROWS, COLUMNS);
  t.filterRows('SW-1010');
  const csv = t.toCsv();
  assert.ok(csv.includes('"Clinic Row, ""Priority"" lane"'));
  const parsed = parseCsv(csv);
  assert.equal(parsed[0].length, COLUMNS.length);
  assert.equal(parsed[1][2], 'Clinic Row, "Priority" lane');
  assert.equal(parsed[1][3], '3.4');
});

test('full sample export parses back to the same number of rows and columns', () => {
  const t = new DroneDeliverySkywayDataTable(SAMPLE_ROWS, COLUMNS);
  const parsed = parseCsv(t.toCsv());
  assert.equal(parsed.length, SAMPLE_ROWS.length + 1);
  assert.ok(parsed.every((r) => r.length === COLUMNS.length));
});

test('sample data is well formed and the output is deterministic', () => {
  assert.ok(SAMPLE_ROWS.length >= 30);
  assert.equal(new Set(SAMPLE_ROWS.map((r) => r.flight)).size, SAMPLE_ROWS.length);
  assert.ok(SAMPLE_ROWS.every((r) => Number.isFinite(parseDate(r.launched))));
  const a = new DroneDeliverySkywayDataTable(SAMPLE_ROWS, COLUMNS);
  const b = new DroneDeliverySkywayDataTable(SAMPLE_ROWS, COLUMNS);
  a.sortBy('battery', 'asc'); b.sortBy('battery', 'asc');
  assert.equal(a.toCsv(), b.toCsv());
  assert.equal(a.getView().at(-1).battery, null, 'flights without a battery reading sort last');
  assert.equal(a.getView()[0].battery, 24);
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
