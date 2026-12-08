import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NeurotechInterfaceDateRangePicker,
  MAX_SESSIONS_PER_DAY,
  PRESET_LABELS,
  addMonths,
  bucketRange,
  daysInMonth,
  formatLong,
  formatShort,
  fromDayNumber,
  inclusiveDays,
  isLeapYear,
  normalizeMonth,
  orderRange,
  parseDay,
  presetRange,
  sessionsFor,
  summarizeRange,
  toDayNumber,
  toISO,
  weekdayLabels,
  weekdayOf
} from './date-range-picker.js';

const D = (iso) => parseDay(iso);
const make = (extra = {}) => new NeurotechInterfaceDateRangePicker({ clock: () => '2026-12-08', ...extra });

/* ---------- calendar maths ---------- */

test('leap years follow the 4/100/400 rule', () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(1900), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(2026), false);
});

test('daysInMonth knows 28, 29, 30 and 31 day months', () => {
  assert.equal(daysInMonth(2026, 1), 28);
  assert.equal(daysInMonth(2028, 1), 29);
  assert.equal(daysInMonth(2026, 3), 30);
  assert.equal(daysInMonth(2026, 4), 31);
  assert.equal(daysInMonth(2026, 11), 31);
  assert.equal(daysInMonth(2026, 13), 28);
});

test('normalizeMonth folds overflow and negatives', () => {
  assert.deepEqual(normalizeMonth(2026, 12), { year: 2027, month: 0 });
  assert.deepEqual(normalizeMonth(2026, -1), { year: 2025, month: 11 });
  assert.deepEqual(normalizeMonth(2026, -13), { year: 2024, month: 11 });
  assert.deepEqual(normalizeMonth(2026, 5), { year: 2026, month: 5 });
});

test('day numbers round trip and start at the epoch', () => {
  assert.equal(toDayNumber(1970, 0, 1), 0);
  assert.equal(toISO(0), '1970-01-01');
  assert.deepEqual(fromDayNumber(toDayNumber(2028, 1, 29)), { year: 2028, month: 1, day: 29 });
  assert.equal(toISO(toDayNumber(2026, 11, 31)), '2026-12-31');
  assert.equal(toISO(toDayNumber(2026, 0, 0)), '2025-12-31');
});

test('weekdayOf is correct for known dates', () => {
  assert.equal(weekdayOf(D('1970-01-01')), 4);
  assert.equal(weekdayOf(D('2026-12-08')), 2);
  assert.equal(weekdayOf(D('2024-02-29')), 4);
  assert.equal(weekdayOf(D('1969-12-31')), 3);
});

test('parseDay accepts ISO, Date, object and day numbers and rejects junk', () => {
  assert.equal(parseDay('2026-12-08'), D('2026-12-08'));
  assert.equal(parseDay(' 2026-12-08 '), D('2026-12-08'));
  assert.equal(parseDay(new Date(Date.UTC(2026, 11, 8, 23, 59))), D('2026-12-08'));
  assert.equal(parseDay({ year: 2026, month: 11, day: 8 }), D('2026-12-08'));
  assert.equal(parseDay(20000), 20000);
  assert.equal(parseDay('2026-02-30'), null);
  assert.equal(parseDay('2025-02-29'), null);
  assert.equal(parseDay('2024-02-29') !== null, true);
  assert.equal(parseDay('12/08/2026'), null);
  assert.equal(parseDay(new Date('nope')), null);
  assert.equal(parseDay(1.5), null);
  assert.equal(parseDay(null), null);
  assert.equal(parseDay({ year: 2026, month: 12, day: 1 }), null);
});

test('addMonths clamps to the end of shorter months', () => {
  assert.equal(toISO(addMonths(D('2026-01-31'), 1)), '2026-02-28');
  assert.equal(toISO(addMonths(D('2028-01-31'), 1)), '2028-02-29');
  assert.equal(toISO(addMonths(D('2026-03-15'), -1)), '2026-02-15');
  assert.equal(toISO(addMonths(D('2026-12-08'), 12)), '2027-12-08');
  assert.equal(toISO(addMonths(D('2026-12-08'), -12)), '2025-12-08');
});

test('inclusiveDays and orderRange', () => {
  assert.equal(inclusiveDays(10, 10), 1);
  assert.equal(inclusiveDays(10, 16), 7);
  assert.equal(inclusiveDays(16, 10), 7);
  assert.deepEqual(orderRange(3, 9), { start: 3, end: 9, swapped: false });
  assert.deepEqual(orderRange(9, 3), { start: 3, end: 9, swapped: true });
  assert.deepEqual(orderRange(4, 4), { start: 4, end: 4, swapped: false });
});

test('formatShort and formatLong', () => {
  assert.equal(formatShort(D('2026-12-08')), '8 Dec 2026');
  assert.equal(formatLong(D('2026-12-08')), 'Tuesday 8 December 2026');
});

test('weekdayLabels rotates with the week start', () => {
  assert.deepEqual(weekdayLabels(0).map((w) => w.short), ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']);
  assert.deepEqual(weekdayLabels(1).map((w) => w.short), ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
  assert.equal(weekdayLabels(1)[6].index, 0);
});

/* ---------- presets ---------- */

test('presets are computed from the injected today', () => {
  const t = D('2026-12-08');
  assert.deepEqual(presetRange('last7', t), { start: D('2026-12-02'), end: t });
  assert.deepEqual(presetRange('last30', t), { start: D('2026-11-09'), end: t });
  assert.deepEqual(presetRange('last90', t), { start: D('2026-09-10'), end: t });
  assert.deepEqual(presetRange('thisMonth', t), { start: D('2026-12-01'), end: D('2026-12-31') });
  assert.deepEqual(presetRange('lastMonth', t), { start: D('2026-11-01'), end: D('2026-11-30') });
  assert.deepEqual(presetRange('thisQuarter', t), { start: D('2026-10-01'), end: D('2026-12-31') });
  assert.deepEqual(presetRange('lastQuarter', t), { start: D('2026-07-01'), end: D('2026-09-30') });
  assert.deepEqual(presetRange('yearToDate', t), { start: D('2026-01-01'), end: t });
  assert.equal(presetRange('nope', t), null);
});

test('presets cross year boundaries and leap days', () => {
  const jan = D('2026-01-10');
  assert.deepEqual(presetRange('lastMonth', jan), { start: D('2025-12-01'), end: D('2025-12-31') });
  assert.deepEqual(presetRange('lastQuarter', jan), { start: D('2025-10-01'), end: D('2025-12-31') });
  assert.deepEqual(presetRange('last7', jan), { start: D('2026-01-04'), end: jan });
  const mar = D('2028-03-02');
  assert.deepEqual(presetRange('lastMonth', mar), { start: D('2028-02-01'), end: D('2028-02-29') });
  assert.equal(inclusiveDays(presetRange('last30', mar).start, mar), 30);
});

test('every preset label has a preset', () => {
  for (const key of Object.keys(PRESET_LABELS)) assert.ok(presetRange(key, D('2026-12-08')), key);
});

/* ---------- archive data ---------- */

test('sessionsFor is deterministic and bounded', () => {
  for (let d = D('2026-01-01'); d < D('2026-04-01'); d += 1) {
    const s = sessionsFor(d);
    assert.deepEqual(s, sessionsFor(d));
    assert.ok(s.count >= 0 && s.count <= MAX_SESSIONS_PER_DAY, 'count ' + d);
    if (s.count === 0) assert.deepEqual(s, { count: 0, hours: 0, focus: null });
    else {
      assert.ok(s.hours > 0 && s.hours <= s.count * 2.2, 'hours ' + d);
      assert.ok(s.focus >= 52 && s.focus <= 92);
    }
  }
});

test('weekends record at most two sessions and every count occurs', () => {
  const seen = new Set();
  for (let d = D('2025-01-01'); d < D('2026-12-01'); d += 1) {
    const s = sessionsFor(d);
    seen.add(s.count);
    if (weekdayOf(d) === 0 || weekdayOf(d) === 6) assert.ok(s.count <= 2);
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4]);
});

test('a different seed gives a different archive', () => {
  let diff = 0;
  for (let d = 20000; d < 20060; d += 1) if (sessionsFor(d).count !== sessionsFor(d, 1).count) diff += 1;
  assert.ok(diff > 10);
});

test('summarizeRange totals match the per-day data', () => {
  const a = D('2026-12-01');
  const b = D('2026-12-07');
  let sessions = 0;
  for (let d = a; d <= b; d += 1) sessions += sessionsFor(d).count;
  const sum = summarizeRange(a, b);
  assert.equal(sum.days, 7);
  assert.equal(sum.sessions, sessions);
  assert.ok(sum.activeDays <= 7);
  assert.ok(sum.avgFocus === null || (sum.avgFocus >= 52 && sum.avgFocus <= 92));
});

test('summarizeRange accepts swapped ends and skip days', () => {
  const a = D('2026-11-02');
  const b = D('2026-11-20');
  assert.deepEqual(summarizeRange(b, a), summarizeRange(a, b));
  const all = summarizeRange(a, b);
  const skipAll = summarizeRange(a, b, { skip: new Set(Array.from({ length: 19 }, (_, i) => a + i)) });
  assert.equal(skipAll.sessions, 0);
  assert.equal(skipAll.avgFocus, null);
  assert.equal(skipAll.busiest, null);
  assert.equal(skipAll.hours, 0);
  assert.ok(all.sessions > 0);
});

test('a one day range summarises that day', () => {
  const day = D('2026-11-03');
  const sum = summarizeRange(day, day);
  assert.equal(sum.days, 1);
  assert.equal(sum.sessions, sessionsFor(day).count);
});

test('bucketRange gives one bar per day when it fits and groups otherwise', () => {
  const a = D('2026-12-01');
  const week = bucketRange(a, a + 6);
  assert.equal(week.length, 7);
  assert.ok(week.every((b) => b.start === b.end));
  const year = bucketRange(D('2026-01-01'), D('2026-12-31'), { maxBars: 36 });
  assert.ok(year.length <= 36);
  assert.equal(year[0].start, D('2026-01-01'));
  assert.equal(year[year.length - 1].end, D('2026-12-31'));
  for (let i = 1; i < year.length; i += 1) assert.equal(year[i].start, year[i - 1].end + 1);
  const total = year.reduce((n, b) => n + b.sessions, 0);
  assert.equal(total, summarizeRange(D('2026-01-01'), D('2026-12-31')).sessions);
});

test('bucketRange respects skip days and swapped ends', () => {
  const a = D('2026-12-01');
  const skip = new Set([a, a + 1, a + 2]);
  const bars = bucketRange(a + 3, a, { skip });
  assert.equal(bars.length, 4);
  assert.deepEqual(bars.slice(0, 3).map((b) => b.sessions), [0, 0, 0]);
});

/* ---------- picker: grid ---------- */

test('renderMonth lays out December 2026 for a Monday start', () => {
  const grid = make().renderMonth(2026, 11);
  assert.equal(grid.label, 'December 2026');
  assert.equal(grid.weeks.length, 5);
  assert.equal(grid.weeks[0][0].inMonth, false);
  assert.equal(grid.weeks[0][1].iso, '2026-12-01');
  assert.equal(grid.weeks[0][1].inMonth, true);
  assert.equal(grid.weekdays[0].short, 'Mo');
});

test('a Sunday start shifts the first column and can change the row count', () => {
  const monday = make({ weekStart: 1 }).renderMonth(2026, 11);
  const sunday = make({ weekStart: 0 }).renderMonth(2026, 11);
  assert.equal(sunday.weeks[0][2].iso, '2026-12-01');
  assert.equal(monday.weeks.length, 5);
  assert.equal(sunday.weeks.length, 5);
  assert.equal(make({ weekStart: 0 }).renderMonth(2026, 2).weeks.length, 5);
  assert.equal(make({ weekStart: 1 }).renderMonth(2026, 2).weeks.length, 6);
});

test('renderMonth handles February in leap and common years', () => {
  const inMonth = (g) => g.weeks.flat().filter((c) => c.inMonth).length;
  assert.equal(inMonth(make().renderMonth(2028, 1)), 29);
  assert.equal(inMonth(make().renderMonth(2026, 1)), 28);
  assert.equal(make().renderMonth(2026, 1, { fixedRows: true }).weeks.length, 6);
});

test('renderMonth folds month overflow and does not move the view', () => {
  const p = make();
  const before = [p.viewYear, p.viewMonth];
  assert.equal(p.renderMonth(2026, 12).label, 'January 2027');
  assert.equal(p.renderMonth(2026, -1).label, 'December 2025');
  assert.deepEqual([p.viewYear, p.viewMonth], before);
});

test('today is flagged exactly once', () => {
  const grid = make().renderMonth(2026, 11);
  const todays = grid.weeks.flat().filter((c) => c.today);
  assert.equal(todays.length, 1);
  assert.equal(todays[0].iso, '2026-12-08');
});

test('capAtToday disables the future and min disables the past', () => {
  const p = make({ capAtToday: true, min: '2026-12-02' });
  assert.equal(p.isDisabled(D('2026-12-09')), true);
  assert.equal(p.isDisabled(D('2026-12-08')), false);
  assert.equal(p.isDisabled(D('2026-12-01')), true);
  assert.equal(p.isDisabled(D('2026-12-02')), false);
  const cells = p.renderMonth(2026, 11).weeks.flat().filter((c) => c.inMonth);
  assert.equal(cells.filter((c) => !c.disabled).length, 7);
});

test('max combines with capAtToday using the earlier bound', () => {
  assert.equal(make({ capAtToday: true, max: '2026-12-05' }).upperBound(), D('2026-12-05'));
  assert.equal(make({ capAtToday: true, max: '2027-01-05' }).upperBound(), D('2026-12-08'));
  assert.equal(make({ max: '2027-01-05' }).upperBound(), D('2027-01-05'));
  assert.equal(make().upperBound(), null);
});

/* ---------- picker: state machine ---------- */

test('first pick starts, second completes, third restarts', () => {
  const p = make();
  assert.equal(p.getSelectedRange(), null);
  const a = p.selectDate('2026-12-02');
  assert.equal(a.status, 'start');
  assert.equal(p.phase, 'picking');
  assert.equal(p.getSelectedRange(), null);
  const b = p.selectDate('2026-12-06');
  assert.equal(b.status, 'complete');
  assert.equal(b.swapped, false);
  assert.deepEqual(p.getSelectedRange(), {
    start: D('2026-12-02'), end: D('2026-12-06'), startISO: '2026-12-02', endISO: '2026-12-06', days: 5, iso: '2026-12-02/2026-12-06'
  });
  const c = p.selectDate('2026-12-20');
  assert.equal(c.status, 'start');
  assert.equal(p.getSelectedRange(), null);
});

test('an earlier second pick swaps the ends', () => {
  const p = make();
  p.selectDate('2026-12-06');
  const r = p.selectDate('2026-12-02');
  assert.equal(r.swapped, true);
  assert.equal(p.getSelectedRange().iso, '2026-12-02/2026-12-06');
});

test('picking the same day twice gives a one day range', () => {
  const p = make();
  p.selectDate('2026-12-03');
  p.selectDate('2026-12-03');
  const r = p.getSelectedRange();
  assert.equal(r.days, 1);
  assert.equal(r.iso, '2026-12-03/2026-12-03');
  assert.equal(p.renderMonth(2026, 11).weeks.flat().find((c) => c.iso === '2026-12-03').edge, 'single');
});

test('invalid and disabled picks are rejected without changing state', () => {
  const p = make({ capAtToday: true, disabledDates: ['2026-12-01'] });
  const bad = p.selectDate('not a date');
  assert.equal(bad.ok, false);
  assert.equal(p.selectDate('2026-12-20').ok, false);
  assert.equal(p.selectDate('2026-12-01').ok, false);
  assert.match(p.message, /not available/);
  assert.equal(p.phase, 'idle');
  p.selectDate('2026-12-03');
  assert.equal(p.selectDate('2026-12-30').ok, false);
  assert.equal(p.phase, 'picking');
  assert.equal(p.start, D('2026-12-03'));
});

test('a disabled day inside a range is allowed, only the ends are checked', () => {
  const p = make({ disabledDates: ['2026-12-03'] });
  p.selectDate('2026-12-02');
  assert.equal(p.selectDate('2026-12-05').ok, true);
  const mid = p.renderMonth(2026, 11).weeks.flat().find((c) => c.iso === '2026-12-03');
  assert.equal(mid.inRange, true);
  assert.equal(mid.disabled, true);
});

test('hover previews the range only while picking and survives repainting', () => {
  const p = make();
  assert.equal(p.hoverDate('2026-12-05'), null);
  p.selectDate('2026-12-02');
  p.hoverDate('2026-12-05');
  const g = () => p.renderMonth(2026, 11).weeks.flat();
  assert.equal(g().filter((c) => c.inRange).length, 4);
  assert.ok(g().filter((c) => c.preview).length === 4);
  p.hoverDate('2026-11-30');
  assert.equal(g().filter((c) => c.inRange && c.inMonth).length, 2);
  p.hoverDate(null);
  assert.equal(g().filter((c) => c.inRange).length, 1);
  p.hoverDate('2026-12-05');
  const result = p.selectDate('2026-12-04');
  assert.equal(result.status, 'complete');
  assert.equal(p.hover, null);
  assert.equal(p.getSelectedRange().iso, '2026-12-02/2026-12-04');
});

test('hovering a disabled day does not stretch the preview', () => {
  const p = make({ capAtToday: true });
  p.selectDate('2026-12-02');
  p.hoverDate('2026-12-25');
  assert.equal(p.renderMonth(2026, 11).weeks.flat().filter((c) => c.inRange).length, 1);
});

test('edges are marked start, end and in between', () => {
  const p = make();
  p.selectDate('2026-12-02');
  p.selectDate('2026-12-04');
  const cells = p.renderMonth(2026, 11).weeks.flat();
  const by = (iso) => cells.find((c) => c.iso === iso);
  assert.equal(by('2026-12-02').edge, 'start');
  assert.equal(by('2026-12-03').edge, null);
  assert.equal(by('2026-12-03').inRange, true);
  assert.equal(by('2026-12-04').edge, 'end');
  assert.equal(by('2026-12-05').inRange, false);
});

test('cancel drops a half made pick, then a finished range', () => {
  const p = make();
  assert.equal(p.cancel(), false);
  p.selectDate('2026-12-02');
  assert.equal(p.cancel(), true);
  assert.equal(p.phase, 'idle');
  p.selectDate('2026-12-02');
  p.selectDate('2026-12-03');
  assert.equal(p.clear(), true);
  assert.equal(p.getSelectedRange(), null);
  assert.equal(p.message, 'Range cleared.');
});

/* ---------- picker: presets and navigation ---------- */

test('applyPreset sets the range and moves the view', () => {
  const p = make();
  const r = p.applyPreset('last7');
  assert.equal(r.ok, true);
  assert.equal(r.status, 'preset');
  assert.equal(p.getSelectedRange().iso, '2026-12-02/2026-12-08');
  assert.equal(p.getSelectedRange().days, 7);
  assert.equal(p.phase, 'done');
  assert.match(r.message, /7 days/);
});

test('applyPreset clamps to the bounds when the future is capped', () => {
  const p = make({ capAtToday: true });
  assert.equal(p.applyPreset('thisMonth').ok, true);
  assert.equal(p.getSelectedRange().iso, '2026-12-01/2026-12-08');
  p.applyPreset('thisQuarter');
  assert.equal(p.getSelectedRange().iso, '2026-10-01/2026-12-08');
  p.applyPreset('lastQuarter');
  assert.equal(p.getSelectedRange().iso, '2026-07-01/2026-09-30');
});

test('applyPreset snaps ends off disabled days and fails when nothing is left', () => {
  const p = make({ capAtToday: true, disabledDates: ['2026-12-08'] });
  p.applyPreset('last7');
  assert.equal(p.getSelectedRange().iso, '2026-12-02/2026-12-07');
  const none = make({ min: '2026-12-20', capAtToday: true });
  const r = none.applyPreset('last7');
  assert.equal(r.ok, false);
  assert.match(r.message, /no days available/);
  assert.equal(none.getSelectedRange(), null);
});

test('snapPresets false rejects a preset that ends on a disabled day', () => {
  const p = make({ capAtToday: true, snapPresets: false, disabledDates: ['2026-12-08'] });
  assert.equal(p.applyPreset('last7').ok, false);
});

test('unknown presets are rejected and keep the old range', () => {
  const p = make();
  p.applyPreset('last30');
  const before = p.getSelectedRange();
  const r = p.applyPreset('fortnight');
  assert.equal(r.ok, false);
  assert.deepEqual(p.getSelectedRange(), before);
});

test('a preset replaces a half made pick', () => {
  const p = make();
  p.selectDate('2026-12-03');
  p.applyPreset('last30');
  assert.equal(p.phase, 'done');
  assert.equal(p.getSelectedRange().days, 30);
});

test('presets follow an injected clock', () => {
  let now = '2026-12-08';
  const p = new NeurotechInterfaceDateRangePicker({ clock: () => now });
  p.applyPreset('last7');
  assert.equal(p.getSelectedRange().endISO, '2026-12-08');
  now = '2027-03-01';
  p.applyPreset('last7');
  assert.equal(p.getSelectedRange().iso, '2027-02-23/2027-03-01');
  assert.equal(p.today(), D('2027-03-01'));
});

test('clock may return a Date and a bad clock throws', () => {
  const p = new NeurotechInterfaceDateRangePicker({ clock: () => new Date(Date.UTC(2026, 11, 8, 23, 30)) });
  assert.equal(p.today(), D('2026-12-08'));
  assert.throws(() => new NeurotechInterfaceDateRangePicker({ clock: () => 'tomorrow' }), TypeError);
});

test('shiftMonth and goToMonth wrap across years', () => {
  const p = make();
  assert.deepEqual([p.viewYear, p.viewMonth], [2026, 11]);
  p.shiftMonth(1);
  assert.deepEqual([p.viewYear, p.viewMonth], [2027, 0]);
  p.shiftMonth(-14);
  assert.deepEqual([p.viewYear, p.viewMonth], [2025, 10]);
  p.shiftMonth('x');
  assert.deepEqual([p.viewYear, p.viewMonth], [2025, 10]);
  assert.deepEqual(p.goToMonth(2024, 1), { year: 2024, month: 1 });
});

test('describe covers every phase and the singular day', () => {
  const p = make();
  assert.equal(p.describe(), 'No range selected.');
  p.selectDate('2026-12-03');
  assert.match(p.describe(), /Pick the last day/);
  p.selectDate('2026-12-03');
  assert.equal(p.describe(), '3 Dec 2026 to 3 Dec 2026, 1 day.');
  p.selectDate('2026-12-03');
  p.selectDate('2026-12-30');
  assert.equal(p.describe(), '3 Dec 2026 to 30 Dec 2026, 28 days.');
});

test('constructor tolerates junk options', () => {
  const p = new NeurotechInterfaceDateRangePicker({ clock: () => '2026-12-08', weekStart: -1, min: 'bad', disabledDates: ['x', '2026-12-01'] });
  assert.equal(p.weekStart, 6);
  assert.equal(p.min, null);
  assert.equal(p.disabledDates.size, 1);
});
