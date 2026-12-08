import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BiotechGenomicsDateRangePicker,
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

const make = (today, extra = {}) => new BiotechGenomicsDateRangePicker({ clock: () => today, ...extra });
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
  const p = new BiotechGenomicsDateRangePicker({ clock: () => now });
  assert.equal(toISO(p.today()), '2024-02-29');
  now = new Date(Date.UTC(2024, 2, 1, 0, 30));
  assert.equal(toISO(p.today()), '2024-03-01');
  assert.throws(() => new BiotechGenomicsDateRangePicker({ clock: () => 'bad' }), TypeError);
});

import {
  INSTRUMENTS,
  YIELD_GB,
  PICKER_OPTIONS,
  hashDay,
  isMaintenanceDay,
  runsOn,
  runsInRange,
  summariseRuns,
  formatYield,
  formatPercent,
  initDateRangePicker
} from './date-range-picker.js';

const D = (iso) => parseDay(iso);

test('run planner: the first Monday of every month is a maintenance day', () => {
  assert.equal(isMaintenanceDay(D('2026-12-07')), true); // Monday 7 Dec
  assert.equal(isMaintenanceDay(D('2026-12-14')), false); // second Monday
  assert.equal(isMaintenanceDay(D('2026-12-01')), false); // a Tuesday
  assert.equal(isMaintenanceDay(D('2024-01-01')), true); // Monday 1 Jan
  assert.equal(isMaintenanceDay(D('2024-02-05')), true);
  assert.equal(isMaintenanceDay(D('2024-03-04')), true);
  // Exactly one per calendar month.
  let count = 0;
  for (let d = D('2024-01-01'); d <= D('2024-12-31'); d += 1) if (isMaintenanceDay(d)) count += 1;
  assert.equal(count, 12);
});

test('run planner: runs are deterministic and never start on maintenance days', () => {
  const day = D('2026-11-17');
  assert.deepEqual(runsOn(day), runsOn(day));
  assert.deepEqual(runsOn(D('2026-12-07')), []);
  assert.equal(hashDay(5, 1), hashDay(5, 1));
  assert.notEqual(hashDay(5, 1), hashDay(6, 1));
  for (let d = D('2026-01-01'); d <= D('2026-12-31'); d += 1) {
    const runs = runsOn(d);
    assert.ok(runs.length <= 2);
    runs.forEach((r) => {
      assert.ok(INSTRUMENTS.includes(r.instrument));
      assert.ok(r.yieldGb > 0 && r.yieldGb <= YIELD_GB[r.instrument] * 1.1);
      assert.equal(r.day, d);
      assert.equal(typeof r.qcPass, 'boolean');
    });
  }
});

test('run planner: runsInRange concatenates days and handles a single day', () => {
  const a = D('2026-11-02');
  const b = D('2026-11-15');
  const all = runsInRange(a, b);
  let expected = 0;
  for (let d = a; d <= b; d += 1) expected += runsOn(d).length;
  assert.equal(all.length, expected);
  assert.deepEqual(runsInRange(a, a), runsOn(a));
  assert.deepEqual(runsInRange(b, a), []);
});

test('run planner: summary adds up output, pass rate and per-instrument counts', () => {
  const runs = [
    { instrument: 'NovaSeq-A', yieldGb: 2500, qcPass: true },
    { instrument: 'NovaSeq-A', yieldGb: 2600, qcPass: false },
    { instrument: 'NextSeq-C', yieldGb: 300, qcPass: true }
  ];
  const s = summariseRuns(runs, D('2026-11-02'), D('2026-11-08'));
  assert.equal(s.days, 7);
  assert.equal(s.runs, 3);
  assert.equal(s.yieldGb, 5400);
  assert.equal(s.failed, 1);
  assert.equal(s.byInstrument['NovaSeq-A'], 2);
  assert.equal(s.byInstrument['NovaSeq-B'], 0);
  assert.ok(Math.abs(s.qcRate - 2 / 3) < 1e-9);
  assert.ok(Math.abs(s.runsPerDay - 3 / 7) < 1e-9);
  assert.equal(s.maintenanceDays, 1); // 2 Nov 2026 is the first Monday
});

test('run planner: an empty window never divides by zero', () => {
  const s = summariseRuns([], D('2026-11-03'), D('2026-11-03'));
  assert.equal(s.runs, 0);
  assert.equal(s.qcRate, null);
  assert.equal(s.runsPerDay, 0);
  assert.equal(formatPercent(s.qcRate), 'n/a');
  assert.equal(s.maintenanceDays, 0);
});

test('run planner: output and percentage formatting', () => {
  assert.equal(formatYield(850), '850 Gb');
  assert.equal(formatYield(999.4), '999 Gb');
  assert.equal(formatYield(1000), '1.00 Tb');
  assert.equal(formatYield(12345), '12.35 Tb');
  assert.equal(formatPercent(0.9375), '93.8%');
  assert.equal(formatPercent(1), '100.0%');
});

test('run planner: options pin the weekday, the retention window and the preset list', () => {
  assert.equal(PICKER_OPTIONS.weekStart, 1);
  assert.ok(PICKER_OPTIONS.presets.includes('last7'));
  assert.ok(PICKER_OPTIONS.presets.includes('last30'));
  assert.ok(PICKER_OPTIONS.presets.includes('thisQuarter'));
  const p = new BiotechGenomicsDateRangePicker({
    ...PICKER_OPTIONS,
    clock: () => '2026-12-08',
    disabledDates: [D('2026-12-07')],
    min: D('2026-12-08') - PICKER_OPTIONS.pastDays,
    max: D('2026-12-08')
  });
  assert.equal(p.selectDate('2026-12-09').ok, false); // after today
  assert.equal(p.selectDate('2026-12-07').ok, false); // maintenance Monday
  assert.equal(p.selectDate('2026-12-03').ok, true);
  const r = p.applyPreset('last7');
  assert.equal(r.ok, true);
  // last7 is 2 Dec to 8 Dec: neither end is disabled.
  assert.deepEqual([r.range.start, r.range.end], ['2026-12-02', '2026-12-08']);
});

test('run planner: a preset that ends on a maintenance Monday snaps to the day before', () => {
  const p = new BiotechGenomicsDateRangePicker({ clock: () => '2026-12-07', disabledDates: [D('2026-12-07')] });
  const r = p.applyPreset('last7').range;
  assert.deepEqual([r.start, r.end], ['2026-12-01', '2026-12-06']);
});

test('run planner: initDateRangePicker is a no-op without a document', () => {
  assert.equal(initDateRangePicker(null), null);
});
