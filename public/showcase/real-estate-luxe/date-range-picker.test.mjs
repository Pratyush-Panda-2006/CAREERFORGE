import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RealEstateLuxeDateRangePicker as Picker,
  DateRangeEngine, MONTH_NAMES, WEEKDAY_NAMES, PRESET_LABELS,
  isLeapYear, normalizeMonth, daysInMonth, toDayNumber, fromDayNumber, toISO, parseISO, toDay,
  weekdayOf, dayCount, longDate, shortDate, seeded, buildMonthGrid, presetRange
,
  SLOTS_PER_DAY, PROJECT
} from './date-range-picker.js';

const D = (iso) => parseISO(iso);
const TODAY = '2026-12-08'; // a Tuesday

/* ---------------- pure date maths ---------------- */

test('leap years follow the 4 / 100 / 400 rule', () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2100), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(2026), false);
});

test('daysInMonth handles February in leap and common years and overflowing months', () => {
  assert.equal(daysInMonth(2024, 1), 29);
  assert.equal(daysInMonth(2026, 1), 28);
  assert.equal(daysInMonth(2100, 1), 28);
  assert.equal(daysInMonth(2026, 3), 30);
  assert.equal(daysInMonth(2026, 11), 31);
  assert.equal(daysInMonth(2026, 13), 28); // February 2027
  assert.equal(daysInMonth(2026, -11), 28); // February 2025
});

test('normalizeMonth rolls over both ways', () => {
  assert.deepEqual(normalizeMonth(2026, 12), { year: 2027, month: 0 });
  assert.deepEqual(normalizeMonth(2026, -1), { year: 2025, month: 11 });
  assert.deepEqual(normalizeMonth(2026, 25), { year: 2028, month: 1 });
  assert.deepEqual(normalizeMonth(2026, 5), { year: 2026, month: 5 });
});

test('day numbers round trip and ISO formatting is zero padded', () => {
  assert.equal(toDayNumber(1970, 0, 1), 0);
  assert.equal(toISO(0), '1970-01-01');
  assert.equal(toISO(D('2026-03-09')), '2026-03-09');
  assert.deepEqual(fromDayNumber(D('2024-02-29')), { year: 2024, month: 1, day: 29 });
  assert.equal(toISO(toDayNumber(2026, 0, 0)), '2025-12-31');
});

test('parseISO is strict', () => {
  assert.equal(parseISO('2026-02-30'), null);
  assert.equal(parseISO('2026-13-01'), null);
  assert.equal(parseISO('2026-00-10'), null);
  assert.equal(parseISO('2026-1-5'), null);
  assert.equal(parseISO('not a date'), null);
  assert.equal(parseISO(''), null);
  assert.notEqual(parseISO('2024-02-29'), null);
  assert.equal(parseISO('2025-02-29'), null);
  assert.equal(parseISO(' 2026-05-04 '), D('2026-05-04'));
});

test('toDay accepts numbers, ISO strings and Dates and rejects the rest', () => {
  assert.equal(toDay(20000), 20000);
  assert.equal(toDay(1.5), null);
  assert.equal(toDay('2026-12-08'), D('2026-12-08'));
  assert.equal(toDay(new Date(2026, 11, 8, 23, 59)), D('2026-12-08'));
  assert.equal(toDay(new Date('nope')), null);
  assert.equal(toDay(null), null);
  assert.equal(toDay({}), null);
});

test('weekdayOf matches known dates', () => {
  assert.equal(weekdayOf(0), 4); // Thursday
  assert.equal(weekdayOf(D('2026-12-08')), 2); // Tuesday
  assert.equal(weekdayOf(D('2024-02-29')), 4);
  assert.equal(weekdayOf(D('1969-12-31')), 3); // negative day numbers still work
  assert.equal(WEEKDAY_NAMES[weekdayOf(D('2026-01-01'))], 'Thursday');
});

test('dayCount is inclusive and symmetric', () => {
  assert.equal(dayCount(D('2026-12-08'), D('2026-12-08')), 1);
  assert.equal(dayCount(D('2026-12-01'), D('2026-12-08')), 8);
  assert.equal(dayCount(D('2026-12-08'), D('2026-12-01')), 8);
  assert.equal(dayCount(D('2024-02-01'), D('2024-03-01')), 30);
  assert.equal(dayCount(D('2026-02-01'), D('2026-03-01')), 29);
});

test('date labels are locale independent', () => {
  assert.equal(longDate(D('2026-12-08')), 'Tuesday 8 December 2026');
  assert.equal(shortDate(D('2026-03-02')), '2 Mar 2026');
  assert.equal(MONTH_NAMES.length, 12);
});

test('day counting is not shifted by daylight saving changes', () => {
  assert.equal(dayCount(D('2026-03-07'), D('2026-03-09')), 3); // US spring forward on the 8th
  assert.equal(dayCount(D('2026-03-28'), D('2026-03-30')), 3); // EU spring forward on the 29th
  assert.equal(dayCount(D('2026-10-24'), D('2026-10-26')), 3); // EU fall back on the 25th
  assert.equal(dayCount(D('2026-11-01'), D('2026-11-02')), 2); // US fall back on the 1st
  assert.equal(toISO(D('2026-03-08') + 1), '2026-03-09');
});

test('seeded is deterministic, spread out and an unsigned 32-bit integer', () => {
  assert.equal(seeded(100, 1), seeded(100, 1));
  assert.notEqual(seeded(100, 1), seeded(100, 2));
  assert.notEqual(seeded(100, 1), seeded(101, 1));
  const seen = new Set();
  for (let i = 0; i < 200; i += 1) {
    const v = seeded(20000 + i, 3);
    assert.ok(Number.isInteger(v) && v >= 0 && v <= 0xffffffff);
    seen.add(v % 10);
  }
  assert.ok(seen.size >= 8);
});

/* ---------------- month grid ---------------- */

test('February 2026 starts on a Sunday: no leading blanks with Sunday weeks, six with Monday weeks', () => {
  const sun = buildMonthGrid(2026, 1, 0);
  assert.equal(sun.weeks.length, 4);
  assert.equal(sun.weeks[0][0], D('2026-02-01'));
  const mon = buildMonthGrid(2026, 1, 1);
  assert.equal(mon.weeks.length, 5);
  assert.deepEqual(mon.weeks[0].slice(0, 6), [null, null, null, null, null, null]);
  assert.equal(mon.weeks[0][6], D('2026-02-01'));
  assert.deepEqual(mon.headers, [1, 2, 3, 4, 5, 6, 0]);
  assert.deepEqual(sun.headers, [0, 1, 2, 3, 4, 5, 6]);
});

test('leap February 2024 shows 29 days; common February shows 28', () => {
  const count = (g) => g.weeks.flat().filter((c) => c !== null).length;
  assert.equal(count(buildMonthGrid(2024, 1, 0)), 29);
  assert.equal(count(buildMonthGrid(2025, 1, 0)), 28);
  assert.equal(buildMonthGrid(2024, 1, 0).last, D('2024-02-29'));
});

test('every grid row has seven cells and days are consecutive', () => {
  for (let m = 0; m < 24; m += 1) {
    const g = buildMonthGrid(2025, m, m % 2);
    const days = g.weeks.flat().filter((c) => c !== null);
    g.weeks.forEach((w) => assert.equal(w.length, 7));
    days.forEach((dn, i) => assert.equal(dn, g.first + i));
    assert.equal(days.length, g.last - g.first + 1);
  }
});

test('grid month overflow lands in the next or previous year', () => {
  const g = buildMonthGrid(2026, 12, 0);
  assert.equal(g.year, 2027);
  assert.equal(g.month, 0);
  assert.equal(g.first, D('2027-01-01'));
  const back = buildMonthGrid(2026, -1, 0);
  assert.equal(back.year, 2025);
  assert.equal(back.month, 11);
});

/* ---------------- raw presets from a clock ---------------- */

test('presets from a fixed clock (Tuesday 8 December 2026)', () => {
  const t = D(TODAY);
  const iso = (key) => presetRange(key, t).map(toISO);
  assert.deepEqual(iso('last7'), ['2026-12-02', '2026-12-08']);
  assert.deepEqual(iso('last30'), ['2026-11-09', '2026-12-08']);
  assert.deepEqual(iso('thisMonth'), ['2026-12-01', '2026-12-31']);
  assert.deepEqual(iso('lastMonth'), ['2026-11-01', '2026-11-30']);
  assert.deepEqual(iso('thisQuarter'), ['2026-10-01', '2026-12-31']);
  assert.deepEqual(iso('lastQuarter'), ['2026-07-01', '2026-09-30']);
  assert.deepEqual(iso('yearToDate'), ['2026-01-01', '2026-12-08']);
  assert.deepEqual(iso('thisWeek'), ['2026-12-07', '2026-12-13']);
  assert.deepEqual(iso('next7'), ['2026-12-08', '2026-12-14']);
  assert.deepEqual(iso('next14'), ['2026-12-08', '2026-12-21']);
  assert.deepEqual(iso('next28'), ['2026-12-08', '2027-01-04']);
  assert.equal(presetRange('nope', t), null);
});

test('presets at calendar edges: leap February, new year and quarter boundaries', () => {
  const at = (key, day) => presetRange(key, D(day)).map(toISO);
  assert.deepEqual(at('lastMonth', '2024-03-15'), ['2024-02-01', '2024-02-29']);
  assert.deepEqual(at('lastMonth', '2026-03-15'), ['2026-02-01', '2026-02-28']);
  assert.deepEqual(at('lastMonth', '2026-01-10'), ['2025-12-01', '2025-12-31']);
  assert.deepEqual(at('lastQuarter', '2026-01-01'), ['2025-10-01', '2025-12-31']);
  assert.deepEqual(at('thisQuarter', '2026-03-31'), ['2026-01-01', '2026-03-31']);
  assert.deepEqual(at('thisQuarter', '2026-04-01'), ['2026-04-01', '2026-06-30']);
  assert.deepEqual(at('last30', '2024-03-01'), ['2024-02-01', '2024-03-01']);
  assert.deepEqual(at('last7', '2026-01-03'), ['2025-12-28', '2026-01-03']);
});

test('thisWeek honours the week start', () => {
  const t = D(TODAY);
  assert.deepEqual(presetRange('thisWeek', t, 0).map(toISO), ['2026-12-06', '2026-12-12']);
  assert.deepEqual(presetRange('thisWeek', D('2026-12-06'), 1).map(toISO), ['2026-11-30', '2026-12-06']);
});

test('every preset has a label', () => {
  ['last7', 'last30', 'thisWeek', 'thisMonth', 'lastMonth', 'thisQuarter', 'lastQuarter', 'yearToDate', 'next7', 'next14', 'next28']
    .forEach((k) => assert.ok(PRESET_LABELS[k], k));
});

/* ---------------- range state machine ---------------- */

const open = (extra = {}) => new DateRangeEngine({ today: TODAY, presets: ['last7', 'last30', 'thisQuarter', 'next7', 'lastMonth'], ...extra });

test('first pick sets the start, second the end, third starts over', () => {
  const e = open();
  assert.deepEqual(e.pick('2026-12-01'), { ok: true, stage: 'start' });
  assert.equal(e.pending, true);
  assert.deepEqual(e.pick('2026-12-05'), { ok: true, stage: 'end', swapped: false });
  assert.equal(e.complete, true);
  assert.deepEqual(e.pick('2026-12-20'), { ok: true, stage: 'start' });
  assert.equal(e.end, null);
  assert.equal(toISO(e.start), '2026-12-20');
});

test('an earlier second pick swaps the order', () => {
  const e = open();
  e.pick('2026-12-10');
  const r = e.pick('2026-12-03');
  assert.equal(r.swapped, true);
  assert.deepEqual(e.getRange(), { start: '2026-12-03', end: '2026-12-10', days: 8, iso: '2026-12-03/2026-12-10', complete: true });
});

test('a same-day range is allowed and counts as one day', () => {
  const e = open();
  e.pick('2026-12-04');
  e.pick('2026-12-04');
  assert.equal(e.getRange().days, 1);
  assert.equal(e.getRange().iso, '2026-12-04/2026-12-04');
});

test('getRange before and during a selection', () => {
  const e = open();
  assert.deepEqual(e.getRange(), { start: null, end: null, days: 0, iso: null, complete: false });
  e.pick('2026-12-04');
  assert.deepEqual(e.getRange(), { start: '2026-12-04', end: null, days: 0, iso: null, complete: false });
});

test('hover previews only while the end is pending', () => {
  const e = open();
  assert.equal(e.hover('2026-12-05'), false);
  assert.equal(e.visibleRange(), null);
  e.pick('2026-12-03');
  assert.equal(e.hover('2026-12-06'), true);
  assert.deepEqual(e.visibleRange().map(toISO), ['2026-12-03', '2026-12-06']);
  assert.equal(e.hover('2026-12-06'), false); // unchanged
  e.hover('2026-12-01'); // hovering before the start previews the swapped range
  assert.deepEqual(e.visibleRange().map(toISO), ['2026-12-01', '2026-12-03']);
  e.hover(null);
  assert.deepEqual(e.visibleRange().map(toISO), ['2026-12-03', '2026-12-03']);
  e.pick('2026-12-07');
  assert.equal(e.hoverDay, null);
});

test('describe flags start, end, in-range, preview and today', () => {
  const e = open();
  e.pick('2026-12-06');
  e.hover('2026-12-10');
  assert.equal(e.describe(D('2026-12-06')).isStart, true);
  assert.equal(e.describe(D('2026-12-08')).inRange, true);
  assert.equal(e.describe(D('2026-12-08')).isToday, true);
  assert.equal(e.describe(D('2026-12-08')).isPreview, true);
  assert.equal(e.describe(D('2026-12-10')).isEnd, true);
  assert.equal(e.describe(D('2026-12-11')).inRange, false);
  e.pick('2026-12-10');
  assert.equal(e.describe(D('2026-12-08')).isPreview, false);
  assert.equal(e.describe(D('2026-12-08')).inRange, true);
});

test('min, max and invalid input are refused without changing state', () => {
  const e = open({ min: '2026-12-01', max: '2026-12-20' });
  assert.deepEqual(e.pick('2026-11-30'), { ok: false, reason: 'before-min' });
  assert.deepEqual(e.pick('2026-12-21'), { ok: false, reason: 'after-max' });
  assert.deepEqual(e.pick('garbage'), { ok: false, reason: 'invalid' });
  assert.deepEqual(e.pick(null), { ok: false, reason: 'invalid' });
  assert.equal(e.start, null);
  assert.equal(e.pick('2026-12-01').ok, true); // bounds are inclusive
  assert.equal(e.pick('2026-12-20').ok, true);
});

test('disabled dates, weekdays and rules are refused', () => {
  const e = open({ disabled: ['2026-12-10'], disabledWeekdays: [0], isDisabled: (dn) => dn === D('2026-12-12') });
  assert.equal(e.pick('2026-12-10').reason, 'disabled');
  assert.equal(e.pick('2026-12-13').reason, 'disabled'); // a Sunday
  assert.equal(e.pick('2026-12-12').reason, 'disabled');
  assert.equal(e.pick('2026-12-11').ok, true);
  assert.equal(e.countDisabledIn(D('2026-12-09'), D('2026-12-14')), 3);
  assert.equal(e.countDisabledIn(D('2026-12-14'), D('2026-12-09')), 3);
});

test('a range may cross a disabled day, but hover and pick on one are refused', () => {
  const e = open({ disabled: ['2026-12-10'] });
  e.pick('2026-12-08');
  assert.equal(e.hover('2026-12-10'), false);
  assert.equal(e.pick('2026-12-12').ok, true);
});

test('maxDays refuses a too-long end and trims presets', () => {
  const e = open({ maxDays: 10 });
  e.pick('2026-12-01');
  assert.deepEqual(e.pick('2026-12-11'), { ok: false, reason: 'too-long' });
  assert.equal(e.hover('2026-12-11'), false);
  assert.equal(e.pick('2026-12-10').ok, true); // exactly 10 days
  assert.deepEqual(e.presetRange('last30').map(toISO), ['2026-11-29', '2026-12-08']);
  assert.deepEqual(e.presetRange('next7').map(toISO), ['2026-12-08', '2026-12-14']);
  const f = open({ maxDays: 3 });
  assert.deepEqual(f.presetRange('next7').map(toISO), ['2026-12-08', '2026-12-10']); // future presets keep their start
});

test('swapped order also respects maxDays', () => {
  const e = open({ maxDays: 5 });
  e.pick('2026-12-20');
  assert.equal(e.pick('2026-12-10').reason, 'too-long');
  assert.equal(e.pick('2026-12-16').ok, true);
});

test('presets are clamped to the bounds and refuse when nothing is left', () => {
  const e = open({ max: '2026-12-08', min: '2026-11-20' });
  assert.deepEqual(e.applyPreset('last30'), { ok: true, key: 'last30', start: D('2026-11-20'), end: D('2026-12-08') });
  assert.deepEqual(e.presetRange('thisQuarter').map(toISO), ['2026-11-20', '2026-12-08']);
  assert.equal(e.presetRange('next7')[1], D('2026-12-08'));
  const past = open({ max: '2026-09-01' });
  assert.deepEqual(past.applyPreset('last7'), { ok: false, reason: 'empty-preset' });
  assert.equal(past.start, null);
  assert.deepEqual(open().applyPreset('bogus'), { ok: false, reason: 'unknown-preset' });
  assert.deepEqual(open({ presets: ['last7'] }).applyPreset('last30'), { ok: false, reason: 'unknown-preset' });
});

test('applying a preset replaces any selection in progress', () => {
  const e = open();
  e.pick('2026-12-01');
  e.hover('2026-12-04');
  e.applyPreset('last7');
  assert.equal(e.complete, true);
  assert.equal(e.hoverDay, null);
  assert.equal(e.getRange().iso, '2026-12-02/2026-12-08');
  assert.equal(e.getRange().days, 7);
});

test('clear resets everything and reports whether there was anything to clear', () => {
  const e = open();
  assert.equal(e.clear(), false);
  e.pick('2026-12-01');
  assert.equal(e.clear(), true);
  assert.equal(e.getRange().complete, false);
});

test('onChange reports each transition', () => {
  const seen = [];
  const e = open({ onChange: (type, range) => seen.push([type, range.iso]) });
  e.pick('2026-12-01');
  e.pick('2026-12-02');
  e.applyPreset('last7');
  e.clear();
  assert.deepEqual(seen.map((s) => s[0]), ['start', 'end', 'preset', 'clear']);
  assert.equal(seen[1][1], '2026-12-01/2026-12-02');
});

test('the clock can be a function, a date string or a day number, and drives the presets', () => {
  let now = D('2026-12-08');
  const e = new DateRangeEngine({ today: () => now, presets: ['last7'] });
  assert.equal(toISO(e.today), '2026-12-08');
  now = D('2024-03-01');
  assert.deepEqual(e.presetRange('last7').map(toISO), ['2024-02-24', '2024-03-01']);
  assert.equal(new DateRangeEngine({ today: D('2026-01-01') }).today, D('2026-01-01'));
  assert.equal(toISO(new DateRangeEngine({ today: '2025-05-05' }).today), '2025-05-05');
});

test('minOffset and maxOffset are relative to the clock', () => {
  const e = new DateRangeEngine({ today: TODAY, minOffset: -10, maxOffset: 5 });
  assert.equal(toISO(e.min), '2026-11-28');
  assert.equal(toISO(e.max), '2026-12-13');
});

test('the same inputs always give the same ranges', () => {
  const run = () => {
    const e = open();
    e.pick('2026-12-09');
    e.pick('2026-12-01');
    e.applyPreset('thisQuarter');
    return JSON.stringify([e.getRange(), e.presetRange('lastMonth')]);
  };
  assert.equal(run(), run());
});

/* ---------------- the picker class, headless ---------------- */

const make = (extra = {}) => new Picker(null, { today: TODAY, ...extra });

test('renderMonth returns the month model and accepts overflowing months', () => {
  const p = make();
  const v = p.renderMonth(2026, 1);
  assert.equal(v.first, D('2026-02-01'));
  assert.equal(v.weeks.flat().filter((c) => c !== null).length, 28);
  const next = p.renderMonth(2026, 12);
  assert.equal(next.year, 2027);
  assert.equal(next.month, 0);
});

// Two selectable days at or before today (skips closed or unavailable days).
const freeDays = (p, n = 2) => {
  const out = [];
  for (let dn = p.clampToBounds(p.today); out.length < n; dn -= 1) if (!p.blockReason(dn)) out.push(dn);
  return out;
};

test('selectDate runs the state machine and returns the range', () => {
  const p = make();
  const [newer, older] = freeDays(p);
  const a = p.selectDate(toISO(newer));
  assert.equal(a.ok, true);
  assert.equal(a.stage, 'start');
  assert.equal(a.range.complete, false);
  const b = p.selectDate(toISO(older));
  assert.equal(b.ok, true);
  assert.equal(b.swapped, true);
  assert.equal(b.range.days, dayCount(older, newer));
  assert.equal(p.getSelectedRange().iso, b.range.iso);
  assert.match(p.message, /Range selected/);
});

test('selectDate refuses invalid dates and explains why', () => {
  const p = make();
  const r = p.selectDate('2026-02-31');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'invalid');
  assert.match(p.message, /not a valid date/);
  assert.equal(p.getSelectedRange().start, null);
});

test('selectDate accepts Date objects and day numbers', () => {
  const p = make();
  const [t] = freeDays(p, 1);
  assert.equal(p.selectDate(t).ok, true);
  const f = fromDayNumber(t);
  assert.equal(p.selectDate(new Date(f.year, f.month, f.day)).ok, true);
  assert.equal(p.getSelectedRange().days, 1);
});

test('applyPreset fills the range and moves the view to its first month', () => {
  const p = make();
  const keys = p.presetKeys;
  assert.ok(keys.includes('last7') && keys.includes('last30') && keys.includes('thisQuarter'));
  const r = p.applyPreset('last7');
  assert.equal(r.ok, true);
  assert.equal(r.range.complete, true);
  assert.ok(r.range.days >= 1 && r.range.days <= 7);
  const first = fromDayNumber(r.start);
  assert.equal(p.view.month, first.month);
  assert.equal(p.view.year, first.year);
  assert.equal(p.applyPreset('nonsense').ok, false);
  assert.match(p.message, /Unknown preset/);
});

test('clearSelection empties the range', () => {
  const p = make();
  p.applyPreset('last7');
  p.clearSelection();
  assert.equal(p.getSelectedRange().complete, false);
  assert.match(p.message, /cleared/);
});

test('week start can be switched and changes the grid', () => {
  const p = make({ weekStart: 1 });
  assert.equal(p.renderMonth(2026, 1).weeks.length, 5);
  p.setWeekStart(0);
  assert.equal(p.renderMonth(2026, 1).weeks.length, 4);
});

test('two pickers with the same clock behave identically', () => {
  const a = make();
  const b = make();
  assert.deepEqual(a.applyPreset('thisQuarter').range, b.applyPreset('thisQuarter').range);
});

/* ---------------- Vanguard viewing window specifics ---------------- */

test('Sundays, holidays and the agent away days are blocked', () => {
  const p = make();
  assert.equal(p.blockReason(D('2026-12-06')), 'disabled'); // Sunday
  assert.equal(p.blockReason(D('2026-12-25')), 'disabled'); // Friday holiday
  ['2026-12-17', '2026-12-18', '2026-12-19'].forEach((d) => assert.equal(p.blockReason(D(d)), 'disabled', d));
  assert.equal(p.blockReason(D('2026-12-16')), null);
  assert.equal(p.blockReason(D('2026-12-21')), null); // Monday
  assert.equal(make({ today: '2026-06-30' }).blockReason(D('2026-07-04')), 'disabled');
  assert.equal(make({ today: '2026-12-30' }).blockReason(D('2027-01-01')), 'disabled');
});

test('the away days travel with the clock', () => {
  const p = make({ today: '2026-03-02' });
  assert.equal(p.blockReason(D('2026-03-11')), 'disabled');
  assert.equal(p.blockReason(D('2026-03-13')), 'disabled');
  assert.equal(p.blockReason(D('2026-03-14')), null);
  assert.equal(p.blockReason(D('2026-03-10')), null);
});

test('the window spans eighteen months back and sixty days ahead', () => {
  const p = make();
  assert.equal(toISO(p.min), '2025-06-16');
  assert.equal(toISO(p.max), '2027-02-06');
  assert.equal(p.blockReason(D('2025-06-15')), 'before-min');
  assert.equal(p.blockReason(D('2027-02-07')), 'after-max');
  assert.equal(p.selectDate('2027-02-08').ok, false);
  assert.match(p.message, /60 days ahead/);
});

test('presets include the next fortnight and trim long ones to 45 days', () => {
  const p = make();
  assert.deepEqual(p.presetKeys, ['last7', 'last30', 'thisQuarter', 'lastQuarter', 'next14']);
  assert.equal(p.applyPreset('next14').range.iso, '2026-12-08/2026-12-21');
  assert.equal(p.applyPreset('lastQuarter').range.iso, '2026-08-17/2026-09-30'); // trimmed to 45 days
  assert.equal(p.applyPreset('thisQuarter').range.iso, '2026-11-17/2026-12-31');
  assert.equal(p.applyPreset('thisQuarter').range.days, 45);
});

test('a window longer than 45 days is refused', () => {
  const p = make();
  p.selectDate('2026-12-08');
  assert.equal(p.selectDate('2027-01-22').reason, 'too-long'); // 46 days
  assert.equal(p.selectDate('2027-01-21').ok, true);
  assert.equal(p.getSelectedRange().days, 45);
});

test('the summary counts open days and four slots a day', () => {
  const p = make();
  p.selectDate('2026-12-08');
  p.selectDate('2026-12-14'); // Tuesday to Monday, one Sunday inside
  const rows = Object.fromEntries(PROJECT.summarize(p));
  assert.equal(SLOTS_PER_DAY, 4);
  assert.equal(rows['Calendar days'], '7');
  assert.equal(rows['Viewing days open'], '6');
  assert.equal(rows['Viewing slots'], '24');
  assert.equal(rows['Unavailable days'], '1');
  assert.equal(rows['Expected enquiries'], '8');
});

test('disabled notes explain each kind of blocked day', () => {
  const p = make();
  assert.equal(PROJECT.disabledNote(D('2026-12-06'), p), 'no Sunday viewings');
  assert.equal(PROJECT.disabledNote(D('2026-12-18'), p), 'agent away on a private showing');
  assert.equal(PROJECT.disabledNote(D('2026-12-25'), p), 'office closed for the holiday');
});
