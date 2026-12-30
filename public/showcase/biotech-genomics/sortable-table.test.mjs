import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BiotechGenomicsDataTable, COLUMNS, SAMPLE_ROWS, parseDate, toSortable, compareValues, csvEscape, clampInt
} from './sortable-table.js';

const cols = [
  { key: 'gene', label: 'Gene', type: 'string' },
  { key: 'chrom', label: 'Chromosome', type: 'string' },
  { key: 'freq', label: 'Freq', type: 'number' },
  { key: 'seen', label: 'Seen', type: 'date' }
];
const rows = [
  { gene: 'TP53', chrom: 'chr17', freq: 0.2, seen: '2026-03-01' },
  { gene: 'brca2', chrom: 'chr13', freq: 0.05, seen: '2026-01-15' },
  { gene: 'APC', chrom: 'chr5', freq: 0.2, seen: '2025-12-31' },
  { gene: 'G6PD', chrom: 'chrX', freq: null, seen: null },
  { gene: 'MTHFR', chrom: 'chr1', freq: 0.31, seen: 'not a date' }
];
const make = (extra = {}) => new BiotechGenomicsDataTable(rows, cols, { pageSize: 2, ...extra });
const genes = (t) => t.getPage(1).rows.map((r) => r.gene);
const allGenes = (t) => { t.setPageSize(500); return t.getPage(1).rows.map((r) => r.gene); };

test('parseDate accepts real dates and rejects impossible ones', () => {
  assert.equal(parseDate('2028-02-29'), Date.UTC(2028, 1, 29));
  assert.ok(Number.isNaN(parseDate('2026-02-29')));
  assert.ok(Number.isNaN(parseDate('2026-13-01')));
  assert.ok(Number.isNaN(parseDate('26-01-01')));
  assert.ok(Number.isNaN(parseDate('')));
  assert.ok(Number.isNaN(parseDate(null)));
  assert.equal(parseDate('2026-06-09T10:00:00Z'), Date.UTC(2026, 5, 9));
  assert.equal(parseDate(new Date(Date.UTC(2026, 0, 2))), Date.UTC(2026, 0, 2));
});

test('toSortable normalises each column type and nulls out blanks', () => {
  assert.equal(toSortable('1,250', 'number'), 1250);
  assert.equal(toSortable(' 0.5 ', 'number'), 0.5);
  assert.equal(toSortable('abc', 'number'), null);
  assert.equal(toSortable(undefined, 'number'), null);
  assert.equal(toSortable('', 'string'), null);
  assert.equal(toSortable(null, 'date'), null);
  assert.equal(toSortable('2026-01-01', 'date'), Date.UTC(2026, 0, 1));
  assert.equal(toSortable('nonsense', 'date'), null);
  assert.equal(toSortable(42, 'string'), '42');
});

test('compareValues orders numbers, dates and natural strings', () => {
  assert.equal(compareValues(1, 2, 'number'), -1);
  assert.equal(compareValues(2, 2, 'number'), 0);
  assert.equal(compareValues(3, 2, 'date'), 1);
  assert.ok(compareValues('chr2', 'chr10', 'string') < 0);
  assert.ok(compareValues('chr22', 'chrX', 'string') < 0);
  assert.equal(compareValues('Gene', 'gene', 'string'), 0);
});

test('csvEscape follows RFC 4180', () => {
  assert.equal(csvEscape('plain'), 'plain');
  assert.equal(csvEscape('a,b'), '"a,b"');
  assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
  assert.equal(csvEscape('two\nlines'), '"two\nlines"');
  assert.equal(csvEscape('cr\rhere'), '"cr\rhere"');
  assert.equal(csvEscape(null), '');
  assert.equal(csvEscape(undefined), '');
  assert.equal(csvEscape(0), '0');
  assert.equal(csvEscape('c.68_69delAG'), 'c.68_69delAG');
});

test('clampInt keeps page numbers in range', () => {
  assert.equal(clampInt('7', 1, 5), 5);
  assert.equal(clampInt(-3, 1, 5), 1);
  assert.equal(clampInt('x', 1, 5), 1);
  assert.equal(clampInt(2.9, 1, 5), 2);
  assert.equal(clampInt(Infinity, 1, 5), 1);
});

test('unsorted table keeps the original order', () => {
  assert.deepEqual(allGenes(make()), ['TP53', 'brca2', 'APC', 'G6PD', 'MTHFR']);
});

test('numeric sort: blanks sink in both directions and ties keep input order', () => {
  const t = make();
  t.sortBy('freq', 'asc');
  assert.deepEqual(allGenes(t), ['brca2', 'TP53', 'APC', 'MTHFR', 'G6PD']);
  t.sortBy('freq', 'desc');
  assert.deepEqual(allGenes(t), ['MTHFR', 'TP53', 'APC', 'brca2', 'G6PD']);
});

test('date sort treats invalid and missing dates as blanks', () => {
  const t = make();
  t.sortBy('seen', 'asc');
  assert.deepEqual(allGenes(t).slice(0, 3), ['APC', 'brca2', 'TP53']);
  t.sortBy('seen', 'desc');
  assert.deepEqual(allGenes(t).slice(0, 3), ['TP53', 'brca2', 'APC']);
  assert.deepEqual(allGenes(t).slice(3).sort(), ['G6PD', 'MTHFR']);
});

test('string sort is natural and case-insensitive: chr2 before chr10, chrX last', () => {
  const t = make();
  t.sortBy('chrom', 'asc');
  assert.deepEqual(allGenes(t), ['MTHFR', 'APC', 'brca2', 'TP53', 'G6PD']);
  t.sortBy('gene', 'asc');
  assert.deepEqual(allGenes(t), ['APC', 'brca2', 'G6PD', 'MTHFR', 'TP53']);
});

test('multi-column sort uses later keys only to break ties', () => {
  const t = make();
  t.sortBy('freq', 'desc');
  t.sortBy('gene', 'desc', { append: true });
  assert.deepEqual(t.getSorts(), [
    { column: 'freq', direction: 'desc', priority: 1 },
    { column: 'gene', direction: 'desc', priority: 2 }
  ]);
  assert.deepEqual(allGenes(t), ['MTHFR', 'TP53', 'APC', 'brca2', 'G6PD']);
  t.sortBy('gene', 'asc', { append: true });
  assert.deepEqual(allGenes(t), ['MTHFR', 'APC', 'TP53', 'brca2', 'G6PD']);
});

test('sortBy without append replaces earlier keys; none removes one key', () => {
  const t = make();
  t.sortBy('freq', 'asc');
  t.sortBy('gene', 'asc', { append: true });
  t.sortBy('chrom', 'desc');
  assert.deepEqual(t.getSorts(), [{ column: 'chrom', direction: 'desc', priority: 1 }]);
  t.sortBy('freq', 'asc', { append: true });
  t.sortBy('freq', 'none', { append: true });
  assert.deepEqual(t.getSorts().map((s) => s.column), ['chrom']);
  t.sortBy('chrom', 'none');
  assert.deepEqual(t.getSorts(), []);
});

test('cycleSort goes asc, desc, off', () => {
  const t = make();
  assert.equal(t.cycleSort('freq')[0].direction, 'asc');
  assert.equal(t.cycleSort('freq')[0].direction, 'desc');
  assert.deepEqual(t.cycleSort('freq'), []);
  t.cycleSort('gene');
  t.cycleSort('freq', { append: true });
  assert.equal(t.getSorts().length, 2);
  t.cycleSort('gene', { append: true });
  t.cycleSort('gene', { append: true });
  assert.deepEqual(t.getSorts().map((s) => s.column), ['freq']);
});

test('unknown columns and bad directions throw', () => {
  const t = make();
  assert.throws(() => t.sortBy('nope'), RangeError);
  assert.throws(() => t.sortBy('gene', 'sideways'), RangeError);
  assert.throws(() => t.cycleSort('nope'), RangeError);
});

test('clearSort restores the original order', () => {
  const t = make();
  t.sortBy('gene', 'asc');
  t.clearSort();
  assert.deepEqual(allGenes(t), ['TP53', 'brca2', 'APC', 'G6PD', 'MTHFR']);
});

test('filterRows needs every term, ignores case and searches all columns', () => {
  const t = make();
  assert.deepEqual(t.filterRows('chr1').map((r) => r.gene), ['TP53', 'brca2', 'MTHFR']);
  assert.deepEqual(t.filterRows('chr1 tp').map((r) => r.gene), ['TP53']);
  assert.deepEqual(t.filterRows('  BRCA2 ').map((r) => r.gene), ['brca2']);
  assert.deepEqual(t.filterRows('2026-01').map((r) => r.gene), ['brca2']);
  assert.deepEqual(t.filterRows('zzz'), []);
  assert.equal(t.filteredCount, 0);
  assert.equal(t.filterRows('').length, 5);
  assert.equal(t.filterRows(null).length, 5);
});

test('filter and sort work together', () => {
  const t = make();
  t.filterRows('chr1');
  t.sortBy('gene', 'asc');
  assert.deepEqual(t.getPage(1).rows.map((r) => r.gene), ['brca2', 'MTHFR']);
  assert.equal(t.getPage(1).total, 3);
});

test('getPage slices, reports ranges and clamps page numbers', () => {
  const t = make();
  const p1 = t.getPage(1);
  assert.equal(p1.rows.length, 2);
  assert.equal(p1.pageCount, 3);
  assert.equal(p1.from, 1);
  assert.equal(p1.to, 2);
  const p3 = t.getPage(3);
  assert.equal(p3.rows.length, 1);
  assert.equal(p3.from, 5);
  assert.equal(p3.to, 5);
  assert.equal(t.getPage(99).page, 3);
  assert.equal(t.getPage(0).page, 1);
  assert.equal(t.getPage('abc').page, 1);
  assert.equal(t.getPage().page, 1);
});

test('an empty result still has one page and zero ranges', () => {
  const t = make();
  t.filterRows('zzz');
  const p = t.getPage(4);
  assert.deepEqual([p.page, p.pageCount, p.total, p.from, p.to, p.rows.length], [1, 1, 0, 0, 0, 0]);
});

test('setPageSize changes the page count and is clamped', () => {
  const t = make();
  assert.equal(t.setPageSize(5), 5);
  assert.equal(t.pageCount, 1);
  assert.equal(t.setPageSize(0), 1);
  assert.equal(t.pageCount, 5);
  assert.equal(t.setPageSize(100000), 500);
});

test('returned rows are copies and never leak internals', () => {
  const t = make();
  const row = t.getPage(1).rows[0];
  assert.deepEqual(Object.keys(row), ['gene', 'chrom', 'freq', 'seen']);
  row.gene = 'CHANGED';
  assert.equal(t.getPage(1).rows[0].gene, 'TP53');
  rows[0].gene = 'MUTATED';
  assert.equal(t.getPage(1).rows[0].gene, 'TP53');
  rows[0].gene = 'TP53';
});

test('toCsv writes a header, CRLF endings and honours filter and sort', () => {
  const t = make();
  t.filterRows('chr1');
  t.sortBy('freq', 'desc');
  const lines = t.toCsv().split('\r\n');
  assert.equal(lines[0], 'Gene,Chromosome,Freq,Seen');
  assert.equal(lines[1], 'MTHFR,chr1,0.31,not a date');
  assert.equal(lines[2], 'TP53,chr17,0.2,2026-03-01');
  assert.equal(lines[3], 'brca2,chr13,0.05,2026-01-15');
  assert.equal(lines[4], '');
  assert.equal(lines.length, 5);
});

test('toCsv includes every page, and { all: true } ignores the filter', () => {
  const t = make();
  assert.equal(t.toCsv().split('\r\n').length, 7);
  t.filterRows('apc');
  assert.equal(t.toCsv().split('\r\n').length, 3);
  assert.equal(t.toCsv({ all: true }).split('\r\n').length, 7);
});

test('toCsv escapes commas, quotes and newlines and leaves blanks empty', () => {
  const t = new BiotechGenomicsDataTable(
    [{ gene: 'A,B', chrom: 'say "x"', freq: null, seen: 'l1\nl2' }],
    cols
  );
  assert.equal(t.toCsv(), 'Gene,Chromosome,Freq,Seen\r\n"A,B","say ""x""",,"l1\nl2"\r\n');
});

test('toCsv of an empty view is just the header', () => {
  const t = make();
  t.filterRows('zzz');
  assert.equal(t.toCsv(), 'Gene,Chromosome,Freq,Seen\r\n');
});

test('results are deterministic for the same input', () => {
  const a = make();
  const b = make();
  for (const t of [a, b]) {
    t.filterRows('chr');
    t.sortBy('freq', 'desc');
    t.sortBy('gene', 'asc', { append: true });
  }
  assert.deepEqual(a.getPage(1), b.getPage(1));
  assert.equal(a.toCsv(), b.toCsv());
});

test('a repeated sort neither reorders nor mutates the source rows', () => {
  const t = make();
  const before = JSON.stringify(rows);
  t.sortBy('freq', 'desc');
  const first = allGenes(t);
  t.sortBy('freq', 'desc');
  assert.deepEqual(allGenes(t), first);
  assert.equal(JSON.stringify(rows), before);
});

test('an empty table behaves', () => {
  const t = new BiotechGenomicsDataTable([], cols);
  assert.equal(t.totalRows, 0);
  assert.equal(t.pageCount, 1);
  t.sortBy('gene', 'asc');
  assert.deepEqual(t.getPage(1).rows, []);
  assert.equal(t.toCsv(), 'Gene,Chromosome,Freq,Seen\r\n');
});

test('bundled sample panel is well formed', () => {
  assert.equal(SAMPLE_ROWS.length, 36);
  const ids = new Set(SAMPLE_ROWS.map((r) => r.variant));
  assert.equal(ids.size, SAMPLE_ROWS.length);
  const keys = COLUMNS.map((c) => c.key);
  for (const r of SAMPLE_ROWS) assert.deepEqual(Object.keys(r), keys);
  for (const r of SAMPLE_ROWS) {
    if (r.reviewed !== null) assert.ok(Number.isFinite(parseDate(r.reviewed)), r.variant);
    if (r.freq !== null) assert.ok(r.freq >= 0 && r.freq <= 1, r.variant);
  }
});

test('sample panel: sorting by chromosome is natural and the CSV round-trips the row count', () => {
  const t = new BiotechGenomicsDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 50 });
  t.sortBy('chrom', 'asc');
  const chroms = t.getPage(1).rows.map((r) => r.chrom);
  assert.equal(chroms[0], 'chr1');
  assert.equal(chroms[chroms.length - 1], 'chrX');
  assert.ok(chroms.indexOf('chr2') < chroms.indexOf('chr10'));
  assert.ok(chroms.indexOf('chr13') < chroms.indexOf('chr22'));
  assert.equal(t.toCsv().split('\r\n').length, 36 + 2);
  t.filterRows('frameshift');
  t.sortBy('freq', 'desc');
  const top = t.getPage(1).rows[0];
  assert.equal(top.consequence, 'Frameshift');
  assert.equal(top.gene, 'CHEK2');
});

test('sample panel: blank depth and review date sink to the bottom', () => {
  const t = new BiotechGenomicsDataTable(SAMPLE_ROWS, COLUMNS, { pageSize: 50 });
  t.sortBy('depth', 'desc');
  assert.equal(t.getPage(1).rows.at(-1).gene, 'VHL');
  t.sortBy('reviewed', 'asc');
  assert.equal(t.getPage(1).rows.at(-1).gene, 'VHL');
});
