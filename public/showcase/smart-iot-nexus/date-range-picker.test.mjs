import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SmartIotNexusDateRangePicker,
  isLeapYear,
  daysInMonth,
  normalizeMonth,
  toDayNumber,
  fromDayNumber,
  toISO,
  parseDay,
  weekdayOf,
  addMonths,
  inclusiveDayCount,
  orderRange,
  presetRange,
  describeSpan,
  countBusinessDays,
  formatLong,
  formatShort
} from './date-range-picker.js';

const make = (today, extra = {}) => new SmartIotNexusDateRangePicker({ clock: () => today, ...extra });
const flat = (model) => model.weeks.flat();

test('leap years follow the 4/100/400 rule', () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(1900), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(2100), false);
  assert.equal(daysInMonth(2024, 1), 29);
  assert.equal(daysInMonth(2023, 1), 28);
  assert.equal(daysInMonth(2024, 3), 30);
  assert.equal(daysInMonth(2024, 11), 31);
});

test('month indices outside 0-11 roll into neighbouring years', () => {
  assert.deepEqual(normalizeMonth(2024, 12), { year: 2025, month: 0 });
  assert.deepEqual(normalizeMonth(2024, -1), { year: 2023, month: 11 });
  assert.deepEqual(normalizeMonth(2024, -13), { year: 2022, month: 11 });
});

test('day numbers round trip and weekdays are correct', () => {
  assert.equal(toDayNumber(1970, 0, 1), 0);
  assert.equal(weekdayOf(0), 4); // Thursday
  assert.equal(weekdayOf(toDayNumber(2024, 1, 29)), 4); // Thu 29 Feb 2024
  assert.equal(weekdayOf(toDayNumber(1969, 11, 31)), 3); // negative day numbers
  assert.deepEqual(fromDayNumber(toDayNumber(2024, 1, 29)), { year: 2024, month: 1, day: 29 });
  assert.equal(toISO(toDayNumber(2024, 1, 29)), '2024-02-29');
});

test('parseDay accepts ISO strings, Dates and objects and rejects impossible dates', () => {
  assert.equal(toISO(parseDay('2024-02-29')), '2024-02-29');
  assert.equal(parseDay('2023-02-29'), null);
  assert.equal(parseDay('2024-13-01'), null);
  assert.equal(parseDay('24-1-1'), null);
  assert.equal(parseDay(new Date('nope')), null);
  assert.equal(toISO(parseDay(new Date(Date.UTC(2024, 2, 10, 23, 59)))), '2024-03-10');
  assert.equal(toISO(parseDay({ year: 2024, month: 1, day: 29 })), '2024-02-29');
  assert.equal(parseDay({ year: 2023, month: 1, day: 29 }), null);
  assert.equal(parseDay(undefined), null);
});

test('February 2024 grid has 29 days and the right weekday offset (Sunday start)', () => {
  const model = make('2024-02-15').renderMonth(2024, 1);
  const inMonth = flat(model).filter((c) => c.inMonth);
  assert.equal(inMonth.length, 29);
  assert.equal(inMonth[0].iso, '2024-02-01');
  assert.equal(inMonth.at(-1).iso, '2024-02-29');
  // 1 Feb 2024 is a Thursday, so four leading days from January.
  assert.equal(model.weeks[0].findIndex((c) => c.inMonth), 4);
  assert.equal(model.weeks[0][0].iso, '2024-01-28');
  assert.equal(model.weeks.length, 5);
  assert.equal(model.label, 'February 2024');
});

test('February 2023 is 28 days and starts on a Wednesday', () => {
  const model = make('2023-02-10').renderMonth(2023, 1);
  assert.equal(flat(model).filter((c) => c.inMonth).length, 28);
  assert.equal(model.weeks[0].findIndex((c) => c.inMonth), 3);
});

test('week start option shifts the columns', () => {
  const sunday = make('2024-02-15').renderMonth(2024, 1);
  const monday = make('2024-02-15', { weekStart: 1 }).renderMonth(2024, 1);
  assert.equal(sunday.weekdays[0].name, 'Sunday');
  assert.equal(monday.weekdays[0].name, 'Monday');
  assert.equal(monday.weeks[0].findIndex((c) => c.inMonth), 3);
  assert.equal(monday.weeks[0][0].iso, '2024-01-29');
  // A month starting on the first column has no leading days.
  assert.equal(make('2024-04-01', { weekStart: 1 }).renderMonth(2024, 3).weeks[0][0].iso, '2024-04-01');
});

test('fixedRows always yields six rows and every row has seven cells', () => {
  const p = make('2024-02-15');
  const model = p.renderMonth(2026, 1, { fixedRows: true }); // Feb 2026 fits in four rows
  assert.equal(model.weeks.length, 6);
  assert.ok(model.weeks.every((w) => w.length === 7));
  assert.equal(p.renderMonth(2026, 1).weeks.length, 4);
});

test('renderMonth rolls month 12 and -1 across year boundaries', () => {
  const p = make('2024-06-15');
  assert.equal(p.renderMonth(2024, 12).label, 'January 2025');
  assert.equal(p.renderMonth(2024, -1).label, 'December 2023');
  assert.equal(p.viewYear, 2023);
});

test('today and disabled flags appear in the grid', () => {
  const p = make('2024-02-15', { disabledWeekdays: [0, 6], disabledDates: ['2024-02-14'], max: '2024-02-27' });
  const cells = flat(p.renderMonth(2024, 1));
  assert.equal(cells.filter((c) => c.today).length, 1);
  assert.equal(cells.find((c) => c.today).iso, '2024-02-15');
  assert.equal(cells.find((c) => c.iso === '2024-02-17').disabled, true); // Saturday
  assert.equal(cells.find((c) => c.iso === '2024-02-14').disabled, true); // listed date
  assert.equal(cells.find((c) => c.iso === '2024-02-28').disabled, true); // after max
  assert.equal(cells.find((c) => c.iso === '2024-02-16').disabled, false);
});

test('state machine: start, end, then a fresh start', () => {
  const p = make('2024-03-15');
  assert.equal(p.getSelectedRange().phase, 'idle');
  const a = p.selectDate('2024-03-04');
  assert.equal(a.status, 'start');
  assert.deepEqual([p.getSelectedRange().start, p.getSelectedRange().end, p.getSelectedRange().complete], ['2024-03-04', null, false]);
  const b = p.selectDate('2024-03-10');
  assert.equal(b.status, 'complete');
  assert.equal(b.swapped, false);
  assert.deepEqual(p.getSelectedRange(), {
    start: '2024-03-04', end: '2024-03-10', days: 7, interval: '2024-03-04/2024-03-10', complete: true, phase: 'done'
  });
  const c = p.selectDate('2024-03-20');
  assert.equal(c.status, 'start');
  assert.equal(p.getSelectedRange().end, null);
});

test('picking the end before the start swaps the order', () => {
  const p = make('2024-03-15');
  p.selectDate('2024-03-20');
  const r = p.selectDate('2024-03-05');
  assert.equal(r.swapped, true);
  assert.equal(p.getSelectedRange().interval, '2024-03-05/2024-03-20');
  assert.equal(p.getSelectedRange().days, 16);
  assert.deepEqual(orderRange(9, 3), { start: 3, end: 9, swapped: true });
});

test('clicking the same day twice makes a one-day range', () => {
  const p = make('2024-03-15');
  p.selectDate('2024-03-08');
  p.selectDate('2024-03-08');
  assert.equal(p.getSelectedRange().days, 1);
  assert.match(p.describe(), /1 day\./);
  const cell = flat(p.renderMonth(2024, 2)).find((c) => c.iso === '2024-03-08');
  assert.equal(cell.edge, 'single');
});

test('hover previews the range while picking and is ignored otherwise', () => {
  const p = make('2024-03-15');
  p.selectDate('2024-03-10');
  p.hoverDate('2024-03-13');
  let cells = flat(p.renderMonth(2024, 2));
  assert.deepEqual(cells.filter((c) => c.preview).map((c) => c.iso), ['2024-03-10', '2024-03-11', '2024-03-12', '2024-03-13']);
  p.hoverDate('2024-03-07'); // hovering before the start previews the swapped range
  cells = flat(p.renderMonth(2024, 2));
  assert.equal(cells.find((c) => c.preview && c.edge === 'start').iso, '2024-03-07');
  p.selectDate('2024-03-12');
  assert.equal(p.hover, null);
  p.hoverDate('2024-03-01');
  assert.equal(p.hover, null); // not picking, hover ignored
});

test('disabled and invalid dates are rejected without changing state', () => {
  const p = make('2024-03-15', { disabledWeekdays: [0, 6], disabledDates: ['2024-03-12'], min: '2024-03-01', max: '2024-03-29' });
  assert.equal(p.selectDate('2024-03-09').ok, false); // Saturday
  assert.equal(p.selectDate('2024-03-12').ok, false); // listed
  assert.equal(p.selectDate('2024-02-28').ok, false); // before min
  assert.equal(p.selectDate('2024-04-02').ok, false); // after max
  assert.equal(p.selectDate('not a date').ok, false);
  assert.equal(p.phase, 'idle');
  assert.equal(p.selectDate('2024-03-11').ok, true);
  const bad = p.selectDate('2024-03-16'); // Saturday as an end
  assert.equal(bad.ok, false);
  assert.equal(p.phase, 'picking');
  assert.equal(p.start, parseDay('2024-03-11'));
});

test('a range may span a disabled day inside it', () => {
  const p = make('2024-03-15', { disabledWeekdays: [0, 6] });
  p.selectDate('2024-03-04');
  assert.equal(p.selectDate('2024-03-18').ok, true);
  assert.equal(p.getSelectedRange().days, 15);
});

test('presets use the injected clock: last 7 and last 30 days are inclusive', () => {
  const p = make('2024-03-15');
  assert.deepEqual(p.applyPreset('last7').range, {
    start: '2024-03-09', end: '2024-03-15', days: 7, interval: '2024-03-09/2024-03-15', complete: true, phase: 'done'
  });
  assert.equal(p.applyPreset('last30').range.start, '2024-02-15'); // crosses leap Feb
  assert.equal(p.getSelectedRange().days, 30);
});

test('last 30 days across a year boundary', () => {
  const p = make('2024-01-10');
  const r = p.applyPreset('last30').range;
  assert.equal(r.start, '2023-12-12');
  assert.equal(r.end, '2024-01-10');
});

test('this month and last month at month and leap boundaries', () => {
  assert.deepEqual(rangeIso(presetRange('thisMonth', parseDay('2024-02-10'))), ['2024-02-01', '2024-02-29']);
  assert.deepEqual(rangeIso(presetRange('lastMonth', parseDay('2024-03-01'))), ['2024-02-01', '2024-02-29']);
  assert.deepEqual(rangeIso(presetRange('lastMonth', parseDay('2023-03-31'))), ['2023-02-01', '2023-02-28']);
  assert.deepEqual(rangeIso(presetRange('lastMonth', parseDay('2024-01-05'))), ['2023-12-01', '2023-12-31']);
  assert.deepEqual(rangeIso(presetRange('thisMonth', parseDay('2024-12-31'))), ['2024-12-01', '2024-12-31']);
});

function rangeIso(r) {
  return [toISO(r.start), toISO(r.end)];
}

test('quarter presets: start of each quarter, year boundary, leap day', () => {
  assert.deepEqual(rangeIso(presetRange('thisQuarter', parseDay('2024-01-01'))), ['2024-01-01', '2024-03-31']);
  assert.deepEqual(rangeIso(presetRange('thisQuarter', parseDay('2024-03-31'))), ['2024-01-01', '2024-03-31']);
  assert.deepEqual(rangeIso(presetRange('thisQuarter', parseDay('2024-04-01'))), ['2024-04-01', '2024-06-30']);
  assert.deepEqual(rangeIso(presetRange('thisQuarter', parseDay('2024-11-20'))), ['2024-10-01', '2024-12-31']);
  assert.deepEqual(rangeIso(presetRange('lastQuarter', parseDay('2024-02-29'))), ['2023-10-01', '2023-12-31']);
  assert.deepEqual(rangeIso(presetRange('lastQuarter', parseDay('2024-07-04'))), ['2024-04-01', '2024-06-30']);
  assert.deepEqual(rangeIso(presetRange('yearToDate', parseDay('2024-02-29'))), ['2024-01-01', '2024-02-29']);
  assert.equal(presetRange('nope', 0), null);
});

test('last 90 days and yesterday presets are inclusive and cross month ends', () => {
  assert.deepEqual(rangeIso(presetRange('last90', parseDay('2024-03-31'))), ['2024-01-02', '2024-03-31']);
  assert.equal(inclusiveDayCount(...Object.values(presetRange('last90', parseDay('2024-03-31')))), 90);
  assert.deepEqual(rangeIso(presetRange('yesterday', parseDay('2024-03-01'))), ['2024-02-29', '2024-02-29']);
  assert.deepEqual(rangeIso(presetRange('yearToDate', parseDay('2024-02-29'))), ['2024-01-01', '2024-02-29']);
});


test('presets are clamped to min and max, and rejected when nothing is left', () => {
  const p = make('2024-03-15', { max: '2024-03-15', min: '2024-03-01' });
  const month = p.applyPreset('thisMonth').range;
  assert.deepEqual([month.start, month.end], ['2024-03-01', '2024-03-15']);
  const q = make('2024-03-15', { min: '2024-03-20' });
  const r = q.applyPreset('last7');
  assert.equal(r.ok, false);
  assert.equal(q.phase, 'idle');
  assert.equal(make('2024-03-15').applyPreset('bogus').ok, false);
});

test('preset ends snap inwards off disabled weekdays', () => {
  // 2024-03-16 is a Saturday, 2024-03-10 a Sunday: last7 from Sat 16 March = 10..16.
  const p = make('2024-03-16', { disabledWeekdays: [0, 6] });
  const r = p.applyPreset('last7').range;
  assert.deepEqual([r.start, r.end], ['2024-03-11', '2024-03-15']);
  const off = make('2024-03-16', { disabledWeekdays: [0, 6], snapPresets: false });
  assert.equal(off.applyPreset('last7').ok, false);
});

test('applyPreset moves the visible month to the start of the range', () => {
  const p = make('2024-03-15');
  p.applyPreset('lastMonth');
  assert.equal(p.viewMonth, 1);
  assert.equal(p.viewYear, 2024);
  assert.equal(p.activePreset(), 'lastMonth');
  p.selectDate('2024-03-01');
  assert.equal(p.activePreset(), null);
});

test('DST edge dates: day counts and navigation never gain or lose an hour', () => {
  // US spring forward 2024-03-10, fall back 2024-11-03; EU 2024-03-31 and 2024-10-27.
  assert.equal(inclusiveDayCount(parseDay('2024-03-09'), parseDay('2024-03-11')), 3);
  assert.equal(inclusiveDayCount(parseDay('2024-11-02'), parseDay('2024-11-04')), 3);
  assert.equal(inclusiveDayCount(parseDay('2024-03-30'), parseDay('2024-04-01')), 3);
  assert.equal(inclusiveDayCount(parseDay('2024-10-26'), parseDay('2024-10-28')), 3);
  assert.equal(inclusiveDayCount(parseDay('2024-01-01'), parseDay('2024-12-31')), 366);
  assert.equal(toISO(parseDay('2024-03-10') + 1), '2024-03-11');
  assert.equal(toISO(parseDay('2024-11-03') - 1), '2024-11-02');
  const p = make('2024-03-10');
  p.selectDate('2024-03-09');
  p.selectDate('2024-03-11');
  assert.equal(p.getSelectedRange().days, 3);
  const cells = flat(p.renderMonth(2024, 2)).filter((c) => c.inMonth);
  assert.equal(cells.length, 31);
  assert.equal(new Set(cells.map((c) => c.iso)).size, 31);
});

test('inclusive day count is symmetric and counts both ends', () => {
  assert.equal(inclusiveDayCount(10, 10), 1);
  assert.equal(inclusiveDayCount(10, 16), 7);
  assert.equal(inclusiveDayCount(16, 10), 7);
  assert.equal(inclusiveDayCount(parseDay('2024-02-28'), parseDay('2024-03-01')), 3); // leap day inside
  assert.equal(inclusiveDayCount(parseDay('2023-02-28'), parseDay('2023-03-01')), 2);
});

test('addMonths clamps to the end of shorter months', () => {
  assert.equal(toISO(addMonths(parseDay('2024-01-31'), 1)), '2024-02-29');
  assert.equal(toISO(addMonths(parseDay('2023-01-31'), 1)), '2023-02-28');
  assert.equal(toISO(addMonths(parseDay('2024-03-31'), -1)), '2024-02-29');
  assert.equal(toISO(addMonths(parseDay('2024-12-15'), 1)), '2025-01-15');
  assert.equal(toISO(addMonths(parseDay('2024-02-29'), 12)), '2025-02-28');
});

test('describeSpan breaks a range into months and days', () => {
  const s = describeSpan(parseDay('2024-01-15'), parseDay('2024-04-14'));
  assert.deepEqual([s.months, s.extraDays, s.days], [3, 0, 91]);
  const t = describeSpan(parseDay('2024-01-31'), parseDay('2024-03-05'));
  assert.equal(t.days, 35);
  assert.equal(describeSpan(parseDay('2024-03-01'), parseDay('2024-03-01')).months, 0);
});

test('countBusinessDays skips weekends and listed holidays', () => {
  assert.equal(countBusinessDays(parseDay('2024-03-04'), parseDay('2024-03-10')), 5);
  assert.equal(countBusinessDays(parseDay('2024-03-04'), parseDay('2024-03-10'), [parseDay('2024-03-06')]), 4);
  assert.equal(countBusinessDays(parseDay('2024-03-09'), parseDay('2024-03-10')), 0);
});

test('keyboard map: arrows, week edges, page keys and clamping', () => {
  const p = make('2024-03-15', { weekStart: 1, min: '2024-01-01', max: '2024-12-31' });
  const go = (from, key, shift) => toISO(p.nextFocus(from, key, shift));
  assert.equal(go('2024-03-15', 'ArrowRight'), '2024-03-16');
  assert.equal(go('2024-03-15', 'ArrowLeft'), '2024-03-14');
  assert.equal(go('2024-03-15', 'ArrowDown'), '2024-03-22');
  assert.equal(go('2024-03-15', 'ArrowUp'), '2024-03-08');
  assert.equal(go('2024-03-15', 'Home'), '2024-03-11'); // Monday
  assert.equal(go('2024-03-15', 'End'), '2024-03-17'); // Sunday
  assert.equal(go('2024-03-31', 'PageDown'), '2024-04-30');
  assert.equal(go('2024-03-31', 'PageUp'), '2024-02-29');
  assert.equal(go('2024-03-15', 'PageDown', true), '2024-12-31'); // a year ahead is clamped to max
  assert.equal(go('2024-03-15', 'PageUp', true), '2024-01-01'); // a year back is clamped to min
  assert.equal(go('2024-01-02', 'ArrowUp'), '2024-01-01'); // clamped at min
  assert.equal(go('2024-12-30', 'ArrowDown'), '2024-12-31'); // clamped at max
  assert.equal(p.nextFocus('2024-03-15', 'x'), null);
  assert.equal(p.nextFocus('garbage', 'ArrowLeft'), null);
  p.setWeekStart(0);
  assert.equal(toISO(p.nextFocus('2024-03-15', 'Home')), '2024-03-10');
});

test('month navigation respects the bounds', () => {
  const p = make('2024-03-15', { min: '2024-02-10', max: '2024-04-20' });
  assert.equal(p.canShift(-1), true);
  assert.equal(p.canShift(-2), false);
  assert.equal(p.canShift(1), true);
  assert.equal(p.canShift(2), false);
  p.shiftMonth(-1);
  assert.equal(p.viewMonth, 1);
});

test('describe and clear produce readable live-region text', () => {
  const p = make('2024-03-15');
  assert.equal(p.describe(), 'No dates selected.');
  p.selectDate('2024-03-04');
  assert.equal(p.describe(), 'Start Monday 4 March 2024 chosen. Pick an end date.');
  p.selectDate('2024-03-10');
  assert.equal(p.describe(), 'Selected Monday 4 March 2024 to Sunday 10 March 2024, 7 days.');
  p.clear();
  assert.equal(p.getSelectedRange().interval, null);
  assert.equal(p.phase, 'idle');
  assert.equal(formatShort(parseDay('2024-02-29')), '29 Feb 2024');
  assert.equal(formatLong(parseDay('2024-02-29')), 'Thursday 29 February 2024');
});

test('clock can return a Date and is read on every call', () => {
  let now = new Date(Date.UTC(2024, 1, 29, 23, 30));
  const p = new SmartIotNexusDateRangePicker({ clock: () => now });
  assert.equal(toISO(p.today()), '2024-02-29');
  now = new Date(Date.UTC(2024, 2, 1, 0, 30));
  assert.equal(toISO(p.today()), '2024-03-01');
  assert.throws(() => new SmartIotNexusDateRangePicker({ clock: () => 'bad' }), TypeError);
});


import {
  SENSOR_COUNT,
  BYTES_PER_ROW,
  RETENTION_DAYS,
  RESOLUTIONS,
  PICKER_OPTIONS,
  resolutionFor,
  isGatewayGap,
  countGapDays,
  formatBytes,
  formatCount,
  estimateExport,
  exportFileName,
  initDateRangePicker
} from './date-range-picker.js';

const D = (iso) => parseDay(iso);

test('export window: resolution steps up at 2, 14 and 45 days', () => {
  assert.equal(resolutionFor(1).key, 'raw');
  assert.equal(resolutionFor(2).key, 'raw');
  assert.equal(resolutionFor(3).key, '1m');
  assert.equal(resolutionFor(14).key, '1m');
  assert.equal(resolutionFor(15).key, '15m');
  assert.equal(resolutionFor(45).key, '15m');
  assert.equal(resolutionFor(46).key, '1h');
  assert.equal(resolutionFor(90).key, '1h');
});

test('export window: odd day counts fall back to a single day', () => {
  assert.equal(resolutionFor(0).key, 'raw');
  assert.equal(resolutionFor(-5).key, 'raw');
  assert.equal(resolutionFor(NaN).key, 'raw');
  assert.equal(resolutionFor('7').key, '1m');
  assert.equal(RESOLUTIONS.at(-1).maxDays, Infinity);
});

test('export window: gateway outages are deterministic and about one day in seventeen', () => {
  assert.equal(isGatewayGap(D('2026-11-20')), isGatewayGap(D('2026-11-20')));
  let gaps = 0;
  for (let d = D('2024-01-01'); d < D('2024-01-01') + 1700; d += 1) if (isGatewayGap(d)) gaps += 1;
  assert.ok(gaps > 60 && gaps < 140, `gaps ${gaps}`);
  assert.equal(countGapDays(D('2026-11-02'), D('2026-11-02')), isGatewayGap(D('2026-11-02')) ? 1 : 0);
  assert.equal(countGapDays(10, 9), 0);
});

test('export window: one clean day of raw data is 64 sensors times 8,640 rows', () => {
  let day = D('2026-11-01');
  while (isGatewayGap(day)) day += 1;
  const e = estimateExport(day, day);
  assert.equal(e.days, 1);
  assert.equal(e.resolution.key, 'raw');
  assert.equal(e.gapDays, 0);
  assert.equal(e.coverage, 1);
  assert.equal(e.rows, SENSOR_COUNT * 8640);
  assert.equal(e.bytes, e.rows * BYTES_PER_ROW);
  assert.equal(e.reduction, 0);
});

test('export window: coarser resolutions cut the row count and report the reduction', () => {
  const a = D('2026-10-01');
  const b = D('2026-10-30'); // 30 days -> 15 minute buckets
  const e = estimateExport(a, b);
  assert.equal(e.resolution.key, '15m');
  assert.ok(e.rows < e.rawRows);
  assert.ok(Math.abs(e.rows / e.rawRows - 10 / 900) < 1e-6);
  const hourly = estimateExport(a, b, { resolution: '1h' });
  assert.ok(hourly.rows < e.rows);
  const fallback = estimateExport(a, b, { resolution: 'nope' });
  assert.equal(fallback.resolution.key, '15m');
});

test('export window: gap days lower coverage by four hours each', () => {
  let start = D('2026-09-01');
  while (!isGatewayGap(start)) start += 1;
  const e = estimateExport(start, start); // exactly one gap day
  assert.equal(e.gapDays, 1);
  assert.ok(Math.abs(e.coverage - (1 - 4 / 24)) < 1e-9);
  assert.ok(e.rows < SENSOR_COUNT * 8640);
});

test('export window: sensor count is respected and clamped to at least one', () => {
  let day = D('2026-11-01');
  while (isGatewayGap(day)) day += 1;
  assert.equal(estimateExport(day, day, { sensors: 8 }).rows, 8 * 8640);
  assert.equal(estimateExport(day, day, { sensors: 0 }).sensors, 1);
});

test('export window: byte and row formatting', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1023), '1023 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
  assert.equal(formatBytes(250 * 1024 * 1024), '250 MB');
  assert.equal(formatBytes(3 * 1024 ** 3), '3.0 GB');
  assert.equal(formatBytes(-4), '0 B');
  assert.equal(formatBytes('x'), '0 B');
  assert.equal(formatCount(999), '999');
  assert.equal(formatCount(1500), '1.5 k');
  assert.equal(formatCount(2_340_000), '2.3 M');
  assert.equal(formatCount(3_100_000_000), '3.10 B');
  assert.equal(formatCount(null), '0');
});

test('export window: file names carry the dates and the resolution', () => {
  assert.equal(exportFileName(D('2026-11-09'), D('2026-12-08'), RESOLUTIONS[2]), 'nexus-iot_2026-11-09_2026-12-08_15m.csv');
  assert.equal(exportFileName(D('2024-02-29'), D('2024-02-29'), 'raw'), 'nexus-iot_2024-02-29_2024-02-29_raw.csv');
});

test('export window: the picker only offers the 90 day retention window', () => {
  assert.equal(RETENTION_DAYS, 90);
  assert.equal(PICKER_OPTIONS.pastDays, 90);
  assert.equal(PICKER_OPTIONS.weekStart, 1);
  ['last7', 'last30', 'thisQuarter'].forEach((k) => assert.ok(PICKER_OPTIONS.presets.includes(k)));
  const today = D('2026-12-08');
  const p = new SmartIotNexusDateRangePicker({ ...PICKER_OPTIONS, clock: () => '2026-12-08', min: today - 90, max: today });
  assert.equal(p.selectDate('2026-12-09').ok, false);
  assert.equal(p.selectDate('2026-09-01').ok, false); // older than 90 days
  assert.equal(p.selectDate('2026-09-09').ok, true); // exactly 90 days back
  const last90 = p.applyPreset('last90');
  assert.equal(last90.ok, true);
  assert.equal(last90.range.days, 90);
  assert.equal(last90.range.start, '2026-09-10');
});

test('export window: yesterday is a one-day range and quarter presets are clamped to the window', () => {
  const today = D('2026-12-08');
  const p = new SmartIotNexusDateRangePicker({ ...PICKER_OPTIONS, clock: () => '2026-12-08', min: today - 90, max: today });
  const y = p.applyPreset('yesterday').range;
  assert.deepEqual([y.start, y.end, y.days], ['2026-12-07', '2026-12-07', 1]);
  const q = p.applyPreset('thisQuarter').range;
  assert.deepEqual([q.start, q.end], ['2026-10-01', '2026-12-08']);
});

test('export window: initDateRangePicker is a no-op without a document', () => {
  assert.equal(initDateRangePicker(null), null);
});
