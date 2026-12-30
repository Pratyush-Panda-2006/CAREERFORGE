import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VrMetaverseHubDataTable, COLUMNS, WORLD_ROWS, parseDate, toSortable, compareValues, csvEscape, clampInt
} from './sortable-table.js';

const cols = [
  { key: 'tag', label: 'Tag', type: 'string' },
  { key: 'users', label: 'Visitors', type: 'number' },
  { key: 'seen', label: 'Patched', type: 'date' }
];
const rows = [
  { tag: 'P-10', users: 20, seen: '2026-03-01' },
  { tag: 'P-2', users: 5, seen: '2026-01-15' },
  { tag: 'a-3', users: 20, seen: '2025-12-31' },
  { tag: 'Z-1', users: null, seen: null },
  { tag: 'M-4', users: 7.5, seen: 'not a date' }
];
const make = (extra = {}) => new VrMetaverseHubDataTable(rows, cols, { pageSize: 2, ...extra });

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
  assert.equal(toSortable('1,250', 'number'), 1250);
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
  assert.equal(compareValues('lumen', 'LUMEN', 'string'), 0);
});

test('sortBy ascending and descending on a number column, stable on ties', () => {
  const t = make();
  t.sortBy('users', 'asc');
  assert.deepEqual(t.getView().map((r) => r.tag), ['P-2', 'M-4', 'P-10', 'a-3', 'Z-1']);
  t.sortBy('users', 'desc');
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
  t.sortBy('users', 'desc');
  t.sortBy('tag', 'asc', { append: true });
  assert.deepEqual(t.getSorts(), [
    { column: 'users', direction: 'desc', priority: 1 },
    { column: 'tag', direction: 'asc', priority: 2 }
  ]);
  assert.deepEqual(t.getView().map((r) => r.tag).slice(0, 2), ['a-3', 'P-10']);
  t.sortBy('tag', 'desc', { append: true });
  assert.deepEqual(t.getView().map((r) => r.tag).slice(0, 2), ['P-10', 'a-3']);
  assert.equal(t.getSorts().length, 2);
});

test('sortBy without append replaces earlier keys; none removes a key', () => {
  const t = make();
  t.sortBy('users', 'asc');
  t.sortBy('tag', 'asc', { append: true });
  t.sortBy('seen', 'desc');
  assert.deepEqual(t.getSorts().map((s) => s.column), ['seen']);
  t.sortBy('users', 'asc', { append: true });
  t.sortBy('seen', 'none', { append: true });
  assert.deepEqual(t.getSorts().map((s) => s.column), ['users']);
  t.sortBy('users', 'none');
  assert.deepEqual(t.getSorts(), []);
  assert.deepEqual(t.getView().map((r) => r.tag), rows.map((r) => r.tag));
});

test('cycleSort goes asc, desc, off, and clearSort resets everything', () => {
  const t = make();
  assert.equal(t.cycleSort('users')[0].direction, 'asc');
  assert.equal(t.cycleSort('users')[0].direction, 'desc');
  assert.deepEqual(t.cycleSort('users'), []);
  t.cycleSort('users');
  t.cycleSort('tag', { append: true });
  assert.equal(t.getSorts().length, 2);
  assert.deepEqual(t.clearSort(), []);
});

test('sortBy rejects unknown columns and directions', () => {
  const t = make();
  assert.throws(() => t.sortBy('nope', 'asc'), RangeError);
  assert.throws(() => t.sortBy('users', 'sideways'), RangeError);
  assert.throws(() => t.cycleSort('nope'), RangeError);
});

test('sorting does not mutate the source rows or leak internal fields', () => {
  const copy = JSON.stringify(rows);
  const t = make();
  t.sortBy('users', 'desc');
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
  t.sortBy('users', 'desc');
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
  const none = new VrMetaverseHubDataTable([], cols);
  assert.equal(none.getPage(1).total, 0);
  assert.equal(none.toCsv(), 'Tag,Visitors,Patched\r\n');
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
  const t = new VrMetaverseHubDataTable(WORLD_ROWS, COLUMNS, { pageSize: 7 });
  t.sortBy('latency', 'asc');
  t.sortBy('name', 'asc', { append: true });
  const seen = [];
  for (let p = 1; p <= t.pageCount; p++) seen.push(...t.getPage(p).rows.map((r) => r.id));
  assert.equal(seen.length, WORLD_ROWS.length);
  assert.equal(new Set(seen).size, WORLD_ROWS.length);
  const rates = t.getView().map((r) => r.latency);
  for (let i = 1; i < rates.length; i++) assert.ok(rates[i - 1] <= rates[i]);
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
  assert.equal(lines[0], 'Tag,Visitors,Patched');
  assert.equal(lines.length, rows.length + 2);
  assert.equal(lines[lines.length - 1], '');
  assert.equal(lines[4], 'Z-1,,');
  assert.ok(!/(?<!\r)\n/.test(csv), 'no bare LF');
});

test('toCsv exports the filtered and sorted view across all pages, or everything with { all: true }', () => {
  const t = make();
  t.sortBy('users', 'desc');
  t.filterRows('p-');
  assert.equal(t.toCsv(), 'Tag,Visitors,Patched\r\nP-10,20,2026-03-01\r\nP-2,5,2026-01-15\r\n');
  assert.equal(t.toCsv({ all: true }).split('\r\n').length, rows.length + 2);
});

test('toCsv quotes tricky world names and round-trips through a parser', () => {
  const t = new VrMetaverseHubDataTable(WORLD_ROWS, COLUMNS);
  t.filterRows('Plaza');
  const csv = t.toCsv();
  assert.ok(csv.includes('"Pixel ""Plaza"""'));
  const parsed = parseCsv(csv);
  assert.equal(parsed[0].length, COLUMNS.length);
  assert.equal(parsed[1][1], 'Pixel "Plaza"');
  t.filterRows('East');
  assert.equal(parseCsv(t.toCsv())[1][1], 'Mosaic Gallery, East');
});

test('full directory export parses back to the same number of rows and columns', () => {
  const t = new VrMetaverseHubDataTable(WORLD_ROWS, COLUMNS);
  const parsed = parseCsv(t.toCsv());
  assert.equal(parsed.length, WORLD_ROWS.length + 1);
  assert.ok(parsed.every((r) => r.length === COLUMNS.length));
});

test('world data is well formed and the output is deterministic', () => {
  assert.ok(WORLD_ROWS.length >= 30);
  assert.equal(new Set(WORLD_ROWS.map((r) => r.id)).size, WORLD_ROWS.length);
  assert.ok(WORLD_ROWS.every((r) => Number.isFinite(parseDate(r.updated))));
  assert.ok(WORLD_ROWS.every((r) => ['Social', 'Gaming', 'Education', 'Art', 'Commerce', 'Events'].includes(r.category)));
  assert.ok(WORLD_ROWS.every((r) => ['Quest', 'SteamVR', 'WebXR', 'Pico', 'Vision Pro'].includes(r.platform)));
  const a = new VrMetaverseHubDataTable(WORLD_ROWS, COLUMNS);
  const b = new VrMetaverseHubDataTable(WORLD_ROWS, COLUMNS);
  a.sortBy('rating', 'desc');
  b.sortBy('rating', 'desc');
  assert.equal(a.toCsv(), b.toCsv());
  assert.equal(a.getView().at(-1).rating, null, 'unrated worlds sort last');
});

test('clampInt guards against junk', () => {
  assert.equal(clampInt('7', 1, 10), 7);
  assert.equal(clampInt(Infinity, 1, 10), 1);
  assert.equal(clampInt(50, 1, 10), 10);
  assert.equal(clampInt(undefined, 3, 10), 3);
});

test('directory: offline worlds sort last and category then comfort tie-break works', () => {
  const t = new VrMetaverseHubDataTable(WORLD_ROWS, COLUMNS, { pageSize: 50 });
  t.sortBy('users', 'desc');
  const view = t.getView();
  const firstEmpty = view.findIndex((r) => r.users === null);
  assert.ok(firstEmpty > 0 && view.slice(firstEmpty).every((r) => r.users === null));
  const top = view.slice(0, firstEmpty).map((r) => r.users);
  assert.deepEqual(top, [...top].sort((a, b) => b - a));
  t.sortBy('category', 'asc');
  t.sortBy('rating', 'desc', { append: true });
  const art = t.getView().filter((r) => r.category === 'Art' && r.rating !== null).map((r) => r.rating);
  assert.deepEqual(art, [...art].sort((a, b) => b - a));
  assert.equal(t.getView()[0].category, 'Art');
});

test('directory: search matches category, headset and world name, and CSV keeps the comma in a quoted name', () => {
  const t = new VrMetaverseHubDataTable(WORLD_ROWS, COLUMNS);
  assert.ok(t.filterRows('steamvr').every((r) => r.platform === 'SteamVR'));
  assert.ok(t.filterRows('events').every((r) => JSON.stringify(r).toLowerCase().includes('events')));
  assert.equal(t.filterRows('wld-2001').length, 1);
  t.filterRows('gallery, east');
  assert.ok(t.toCsv().includes('"Mosaic Gallery, East"'));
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
