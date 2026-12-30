import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WeatherRadarAtlasDataTable, COLUMNS, STATION_ROWS, parseDate, toSortable, compareValues, csvEscape, clampInt
} from './sortable-table.js';

const cols = [
  { key: 'tag', label: 'Tag', type: 'string' },
  { key: 'mm', label: 'Rain', type: 'number' },
  { key: 'seen', label: 'Seen', type: 'date' }
];
const rows = [
  { tag: 'P-10', mm: 20, seen: '2026-03-01' },
  { tag: 'P-2', mm: 5, seen: '2026-01-15' },
  { tag: 'a-3', mm: 20, seen: '2025-12-31' },
  { tag: 'Z-1', mm: null, seen: null },
  { tag: 'M-4', mm: 7.5, seen: 'not a date' }
];
const make = (extra = {}) => new WeatherRadarAtlasDataTable(rows, cols, { pageSize: 2, ...extra });

test('parseDate accepts ISO dates and rejects impossible ones', () => {
  assert.equal(parseDate('2026-02-28'), Date.UTC(2026, 1, 28));
  assert.equal(parseDate('2028-02-29'), Date.UTC(2028, 1, 29));
  assert.ok(Number.isNaN(parseDate('2026-02-29')));
  assert.ok(Number.isNaN(parseDate('2026-13-01')));
  assert.ok(Number.isNaN(parseDate('last week')));
  assert.ok(Number.isNaN(parseDate(null)));
  assert.equal(parseDate('2026-05-01T10:00:00Z'), Date.UTC(2026, 4, 1));
});

test('toSortable normalises each column type and nulls bad values', () => {
  assert.equal(toSortable('$12,500', 'number'), 12500);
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
  assert.ok(compareValues('P-2', 'P-10', 'string') < 0);
  assert.equal(compareValues('nyx', 'NYX', 'string'), 0);
});

test('sortBy ascending and descending on a number column, stable on ties', () => {
  const t = make();
  t.sortBy('mm', 'asc');
  assert.deepEqual(t.getView().map((r) => r.tag), ['P-2', 'M-4', 'P-10', 'a-3', 'Z-1']);
  t.sortBy('mm', 'desc');
  assert.deepEqual(t.getView().map((r) => r.tag), ['P-10', 'a-3', 'M-4', 'P-2', 'Z-1']);
});

test('empty values sink to the bottom in both directions', () => {
  const t = make();
  t.sortBy('seen', 'asc');
  assert.deepEqual(t.getView().map((r) => r.tag).slice(-2).sort(), ['M-4', 'Z-1']);
  t.sortBy('seen', 'desc');
  assert.deepEqual(t.getView().map((r) => r.tag).slice(-2).sort(), ['M-4', 'Z-1']);
  assert.equal(t.getView()[0].tag, 'P-10');
});

test('date column sorts chronologically, not alphabetically', () => {
  const t = make();
  t.sortBy('seen', 'asc');
  assert.deepEqual(t.getView().slice(0, 3).map((r) => r.tag), ['a-3', 'P-2', 'P-10']);
});

test('string column uses natural, case-insensitive order', () => {
  const t = make();
  t.sortBy('tag', 'asc');
  assert.deepEqual(t.getView().map((r) => r.tag), ['a-3', 'M-4', 'P-2', 'P-10', 'Z-1']);
});

test('multi-column sort uses later keys as tie-breakers and reports priorities', () => {
  const t = make();
  t.sortBy('mm', 'desc');
  t.sortBy('tag', 'asc', { append: true });
  assert.deepEqual(t.getSorts(), [
    { column: 'mm', direction: 'desc', priority: 1 },
    { column: 'tag', direction: 'asc', priority: 2 }
  ]);
  assert.deepEqual(t.getView().map((r) => r.tag).slice(0, 2), ['a-3', 'P-10']);
  t.sortBy('tag', 'desc', { append: true });
  assert.deepEqual(t.getView().map((r) => r.tag).slice(0, 2), ['P-10', 'a-3']);
  assert.equal(t.getSorts().length, 2);
});

test('sortBy without append replaces earlier keys; none removes a key', () => {
  const t = make();
  t.sortBy('mm', 'asc');
  t.sortBy('tag', 'asc', { append: true });
  t.sortBy('seen', 'desc');
  assert.deepEqual(t.getSorts().map((s) => s.column), ['seen']);
  t.sortBy('mm', 'asc', { append: true });
  t.sortBy('seen', 'none', { append: true });
  assert.deepEqual(t.getSorts().map((s) => s.column), ['mm']);
  t.sortBy('mm', 'none');
  assert.deepEqual(t.getSorts(), []);
  assert.deepEqual(t.getView().map((r) => r.tag), rows.map((r) => r.tag));
});

test('cycleSort goes asc, desc, off, and clearSort resets everything', () => {
  const t = make();
  assert.equal(t.cycleSort('mm')[0].direction, 'asc');
  assert.equal(t.cycleSort('mm')[0].direction, 'desc');
  assert.deepEqual(t.cycleSort('mm'), []);
  t.cycleSort('mm');
  t.cycleSort('tag', { append: true });
  assert.equal(t.getSorts().length, 2);
  assert.deepEqual(t.clearSort(), []);
});

test('sortBy rejects unknown columns and directions', () => {
  const t = make();
  assert.throws(() => t.sortBy('nope', 'asc'), RangeError);
  assert.throws(() => t.sortBy('mm', 'sideways'), RangeError);
  assert.throws(() => t.cycleSort('nope'), RangeError);
});

test('sorting does not mutate the source rows or leak internal fields', () => {
  const copy = JSON.stringify(rows);
  const t = make();
  t.sortBy('mm', 'desc');
  assert.equal(JSON.stringify(rows), copy);
  assert.ok(!('__i' in t.getPage(1).rows[0]));
  assert.ok(!('__i' in t.filterRows('P')[0]));
});

test('filterRows matches every term, case-insensitively, across all columns', () => {
  const t = make();
  assert.deepEqual(t.filterRows('p-').map((r) => r.tag), ['P-10', 'P-2']);
  assert.deepEqual(t.filterRows('P- 2026-03').map((r) => r.tag), ['P-10']);
  assert.deepEqual(t.filterRows('  A-3  ').map((r) => r.tag), ['a-3']);
  assert.deepEqual(t.filterRows('2026-01').map((r) => r.tag), ['P-2']);
  assert.deepEqual(t.filterRows('zzz'), []);
  assert.equal(t.filterRows('').length, rows.length);
  assert.equal(t.filterRows(null).length, rows.length);
});

test('filter and sort combine, and clearing the filter restores all rows', () => {
  const t = make();
  t.sortBy('mm', 'desc');
  t.filterRows('p-');
  assert.deepEqual(t.getView().map((r) => r.tag), ['P-10', 'P-2']);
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
  const none = new WeatherRadarAtlasDataTable([], cols);
  assert.equal(none.getPage(1).total, 0);
  assert.equal(none.toCsv(), 'Tag,Rain,Seen\r\n');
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
  const t = new WeatherRadarAtlasDataTable(STATION_ROWS, COLUMNS, { pageSize: 7 });
  t.sortBy('rainRate', 'desc');
  t.sortBy('station', 'asc', { append: true });
  const seen = [];
  for (let p = 1; p <= t.pageCount; p++) seen.push(...t.getPage(p).rows.map((r) => r.id));
  assert.equal(seen.length, STATION_ROWS.length);
  assert.equal(new Set(seen).size, STATION_ROWS.length);
  const rates = t.getView().map((r) => r.rainRate).filter((v) => v !== null);
  for (let i = 1; i < rates.length; i++) assert.ok(rates[i - 1] >= rates[i]);
});

test('csvEscape follows RFC 4180', () => {
  assert.equal(csvEscape('plain'), 'plain');
  assert.equal(csvEscape('a,b'), '"a,b"');
  assert.equal(csvEscape('say "hail"'), '"say ""hail"""');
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
  assert.equal(lines[0], 'Tag,Rain,Seen');
  assert.equal(lines.length, rows.length + 2);
  assert.equal(lines[lines.length - 1], '');
  assert.equal(lines[4], 'Z-1,,');
  assert.ok(!/(?<!\r)\n/.test(csv), 'no bare LF');
});

test('toCsv exports the filtered and sorted view across all pages, or everything with { all: true }', () => {
  const t = make();
  t.sortBy('mm', 'desc');
  t.filterRows('p-');
  assert.equal(t.toCsv(), 'Tag,Rain,Seen\r\nP-10,20,2026-03-01\r\nP-2,5,2026-01-15\r\n');
  assert.equal(t.toCsv({ all: true }).split('\r\n').length, rows.length + 2);
});

test('toCsv quotes tricky station names and round-trips through a parser', () => {
  const t = new WeatherRadarAtlasDataTable(STATION_ROWS, COLUMNS);
  t.filterRows('Gale');
  const csv = t.toCsv();
  assert.ok(csv.includes('"Cape ""Gale"" Point"'));
  const parsed = parseCsv(csv);
  assert.equal(parsed[0].length, COLUMNS.length);
  assert.equal(parsed[1][1], 'Cape "Gale" Point');
  t.filterRows('Mount Hale');
  assert.equal(parseCsv(t.toCsv())[1][1], 'Mount Hale, North');
});

test('full network export parses back to the same number of rows and columns', () => {
  const t = new WeatherRadarAtlasDataTable(STATION_ROWS, COLUMNS);
  const parsed = parseCsv(t.toCsv());
  assert.equal(parsed.length, STATION_ROWS.length + 1);
  assert.ok(parsed.every((r) => r.length === COLUMNS.length));
});

test('station data is well formed and the output is deterministic', () => {
  assert.ok(STATION_ROWS.length >= 30);
  assert.equal(new Set(STATION_ROWS.map((r) => r.id)).size, STATION_ROWS.length);
  assert.ok(STATION_ROWS.every((r) => Number.isFinite(parseDate(r.lastSweep))));
  assert.ok(STATION_ROWS.every((r) => ['S-band', 'C-band', 'X-band'].includes(r.band)));
  assert.ok(STATION_ROWS.every((r) => (r.peakDbz === null) === (r.rainRate === null)), 'clear air has no rain rate');
  const a = new WeatherRadarAtlasDataTable(STATION_ROWS, COLUMNS);
  const b = new WeatherRadarAtlasDataTable(STATION_ROWS, COLUMNS);
  a.sortBy('peakDbz', 'desc');
  b.sortBy('peakDbz', 'desc');
  assert.equal(a.toCsv(), b.toCsv());
  assert.equal(a.getView().at(-1).peakDbz, null, 'clear-air stations sort last');
});

test('clampInt guards against junk', () => {
  assert.equal(clampInt('7', 1, 10), 7);
  assert.equal(clampInt(Infinity, 1, 10), 1);
  assert.equal(clampInt(50, 1, 10), 10);
  assert.equal(clampInt(undefined, 3, 10), 3);
});

test('network: silent anemometers sort last, band then peak dBZ tie-break works', () => {
  const t = new WeatherRadarAtlasDataTable(STATION_ROWS, COLUMNS, { pageSize: 50 });
  t.sortBy('gust', 'desc');
  const view = t.getView();
  const firstEmpty = view.findIndex((r) => r.gust === null);
  assert.ok(firstEmpty > 0 && view.slice(firstEmpty).every((r) => r.gust === null));
  assert.equal(view[0].gust, Math.max(...STATION_ROWS.map((r) => r.gust ?? -1)));
  t.sortBy('band', 'asc');
  t.sortBy('peakDbz', 'desc', { append: true });
  const xband = t.getView().filter((r) => r.band === 'X-band' && r.peakDbz !== null).map((r) => r.peakDbz);
  assert.deepEqual(xband, [...xband].sort((a, b) => b - a));
  assert.equal(t.getView()[0].band, 'C-band');
});

test('network: search matches region, band and name, and CSV keeps the comma in a quoted name', () => {
  const t = new WeatherRadarAtlasDataTable(STATION_ROWS, COLUMNS);
  assert.ok(t.filterRows('coastal shelf').every((r) => r.region === 'Coastal Shelf'));
  assert.ok(t.filterRows('x-band').every((r) => r.band === 'X-band'));
  assert.ok(t.filterRows('2026-12').every((r) => r.lastSweep.startsWith('2026-12')));
  t.filterRows('hale, north');
  assert.equal(t.filteredCount, 1);
  assert.ok(t.toCsv().includes('"Mount Hale, North"'));
});

test('network: the date column orders sweeps chronologically', () => {
  const t = new WeatherRadarAtlasDataTable(STATION_ROWS, COLUMNS, { pageSize: 50 });
  t.sortBy('lastSweep', 'desc');
  const days = t.getView().map((r) => parseDate(r.lastSweep));
  for (let i = 1; i < days.length; i++) assert.ok(days[i - 1] >= days[i]);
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
