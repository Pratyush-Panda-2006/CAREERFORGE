import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  StreamingCinemaHubDateRangePicker,
  PAGE,
  PRESET_LABELS,
  MONTH_NAMES,
  addMonths,
  countDays,
  daysInMonth,
  formatLong,
  formatShort,
  fromDayNumber,
  hashDay,
  inclusiveDayCount,
  isLeapYear,
  mountPicker,
  normalizeMonth,
  orderRange,
  parseDay,
  parseIntervalText,
  presetRange,
  toDayNumber,
  toISO,
  weekdayLabels,
  weekdayOf
} from './date-range-picker.js';

const D = (iso) => parseDay(iso);
const make = (today = '2026-12-08', extra = {}) => new StreamingCinemaHubDateRangePicker({ clock: () => today, ...extra });

test('leap years follow the 4 / 100 / 400 rule and daysInMonth agrees', () => {
  for (const [y, leap] of [[2024, true], [2026, false], [1900, false], [2000, true], [2100, false], [2400, true]]) {
    assert.equal(isLeapYear(y), leap, String(y));
    assert.equal(daysInMonth(y, 1), leap ? 29 : 28);
  }
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((m) => daysInMonth(2026, m)), [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  assert.equal(daysInMonth(2026, 12), 31, 'month 12 folds into January of the next year');
  assert.equal(daysInMonth(2026, -1), 31, 'month -1 is December');
});

test('normalizeMonth folds negative and overflowing months', () => {
  assert.deepEqual(normalizeMonth(2026, 12), { year: 2027, month: 0 });
  assert.deepEqual(normalizeMonth(2026, -1), { year: 2025, month: 11 });
  assert.deepEqual(normalizeMonth(2026, -13), { year: 2024, month: 11 });
  assert.deepEqual(normalizeMonth(2026, 25), { year: 2028, month: 1 });
});

test('day numbers round-trip over a wide range, including before 1970', () => {
  assert.equal(toDayNumber(1970, 0, 1), 0);
  assert.equal(toDayNumber(1969, 11, 31), -1);
  for (let n = -800000; n <= 800000; n += 997) {
    const d = fromDayNumber(n);
    assert.equal(toDayNumber(d.year, d.month, d.day), n);
  }
  let prev = toDayNumber(1999, 11, 20);
  for (let i = 0; i < 800; i += 1) {
    const next = prev + 1;
    const a = fromDayNumber(prev);
    const b = fromDayNumber(next);
    assert.ok(b.year > a.year || b.month > a.month || b.day === a.day + 1 || b.day === 1);
    prev = next;
  }
});

test('toDayNumber accepts day 0 and month overflow (last day of a month)', () => {
  assert.equal(toISO(toDayNumber(2028, 2, 0)), '2028-02-29');
  assert.equal(toISO(toDayNumber(2027, 2, 0)), '2027-02-28');
  assert.equal(toISO(toDayNumber(2026, 12, 1)), '2027-01-01');
  assert.equal(toISO(toDayNumber(2026, -1, 15)), '2025-12-15');
});

test('weekdayOf matches known dates', () => {
  assert.equal(weekdayOf(D('1970-01-01')), 4);
  assert.equal(weekdayOf(D('2000-02-29')), 2);
  assert.equal(weekdayOf(D('2024-02-29')), 4);
  assert.equal(weekdayOf(D('2026-12-08')), 2);
  assert.equal(weekdayOf(D('1969-12-31')), 3);
  assert.equal(weekdayOf(D('2026-12-06')), 0);
});

test('parseDay validates ISO strings, Dates, objects and numbers', () => {
  assert.equal(toISO(parseDay('2028-02-29')), '2028-02-29');
  assert.equal(parseDay('2027-02-29'), null);
  assert.equal(parseDay('2026-02-30'), null);
  assert.equal(parseDay('2026-13-01'), null);
  assert.equal(parseDay('2026-1-5'), null);
  assert.equal(parseDay('not a date'), null);
  assert.equal(parseDay(''), null);
  assert.equal(parseDay(' 2026-12-08 '), D('2026-12-08'));
  assert.equal(parseDay(new Date(Date.UTC(2026, 11, 8, 23, 59))), D('2026-12-08'));
  assert.equal(parseDay(new Date('nope')), null);
  assert.equal(parseDay({ year: 2026, month: 11, day: 8 }), D('2026-12-08'));
  assert.equal(parseDay({ year: 2026, month: 1, day: 30 }), null);
  assert.equal(parseDay(5), 5);
  assert.equal(parseDay(1.5), null);
  assert.equal(parseDay(null), null);
  assert.equal(parseDay(undefined), null);
});

test('addMonths clamps to the end of the target month and handles year changes', () => {
  assert.equal(toISO(addMonths(D('2026-01-31'), 1)), '2026-02-28');
  assert.equal(toISO(addMonths(D('2028-01-31'), 1)), '2028-02-29');
  assert.equal(toISO(addMonths(D('2026-03-31'), -1)), '2026-02-28');
  assert.equal(toISO(addMonths(D('2026-12-15'), 1)), '2027-01-15');
  assert.equal(toISO(addMonths(D('2026-01-15'), -1)), '2025-12-15');
  assert.equal(toISO(addMonths(D('2028-02-29'), 12)), '2029-02-28');
  assert.equal(toISO(addMonths(D('2026-06-10'), 0)), '2026-06-10');
});

test('inclusiveDayCount, orderRange and formatters', () => {
  assert.equal(inclusiveDayCount(10, 10), 1);
  assert.equal(inclusiveDayCount(10, 16), 7);
  assert.equal(inclusiveDayCount(16, 10), 7);
  assert.deepEqual(orderRange(5, 3), { start: 3, end: 5, swapped: true });
  assert.deepEqual(orderRange(3, 5), { start: 3, end: 5, swapped: false });
  assert.deepEqual(orderRange(4, 4), { start: 4, end: 4, swapped: false });
  assert.equal(formatShort(D('2026-12-08')), '8 Dec 2026');
  assert.equal(formatLong(D('2026-12-08')), 'Tuesday, 8 December 2026');
  assert.equal(MONTH_NAMES.length, 12);
  assert.deepEqual(weekdayLabels(1).map((w) => w.short), ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
  assert.deepEqual(weekdayLabels(0).map((w) => w.index), [0, 1, 2, 3, 4, 5, 6]);
});

test('day counts stay exact across daylight-saving changes and year ends', () => {
  assert.equal(D('2026-03-09') - D('2026-03-08'), 1);
  assert.equal(D('2026-11-02') - D('2026-11-01'), 1);
  assert.equal(inclusiveDayCount(D('2026-12-31'), D('2027-01-01')), 2);
  assert.equal(inclusiveDayCount(D('2028-02-28'), D('2028-03-01')), 3);
  assert.equal(inclusiveDayCount(D('2027-02-28'), D('2027-03-01')), 2);
  assert.equal(inclusiveDayCount(D('2026-01-01'), D('2026-12-31')), 365);
  assert.equal(inclusiveDayCount(D('2028-01-01'), D('2028-12-31')), 366);
});

test('renderMonth: weekday offset for Sunday and Monday week starts', () => {
  const sun = make('2026-12-08', { weekStart: 0 }).renderMonth(2026, 11);
  assert.equal(sun.label, 'December 2026');
  assert.equal(sun.weeks.length, 5);
  assert.equal(sun.weeks[0][0].iso, '2026-11-29');
  assert.equal(sun.weeks[0][2].iso, '2026-12-01');
  assert.equal(sun.weeks[0][2].inMonth, true);
  assert.equal(sun.weeks[0][1].inMonth, false);
  const mon = make('2026-12-08', { weekStart: 1 }).renderMonth(2026, 11);
  assert.equal(mon.weeks[0][0].iso, '2026-11-30');
  assert.equal(mon.weeks[0][1].iso, '2026-12-01');
  assert.deepEqual(mon.weekdays.map((w) => w.short)[0], 'Mo');
  for (const week of mon.weeks) assert.equal(week.length, 7);
});

test('renderMonth: exactly four rows for a 28-day February starting on the week start, six when fixed', () => {
  const p = make('2027-02-10', { weekStart: 1 });
  const m = p.renderMonth(2027, 1);
  assert.equal(m.weeks.length, 4);
  assert.equal(m.weeks[0][0].iso, '2027-02-01');
  assert.ok(m.weeks.flat().every((c) => c.inMonth));
  assert.equal(p.renderMonth(2027, 1, { fixedRows: true }).weeks.length, 6);
});

test('renderMonth: leap February has 29 in-month days and month overflow is normalised', () => {
  const p = make('2028-02-10');
  const m = p.renderMonth(2028, 1);
  assert.equal(m.weeks.flat().filter((c) => c.inMonth).length, 29);
  const wrapped = p.renderMonth(2026, 12);
  assert.equal(wrapped.label, 'January 2027');
  assert.equal(p.viewYear, 2027);
  assert.equal(p.viewMonth, 0);
  assert.equal(p.renderMonth(2026, -1).label, 'December 2025');
});

test('renderMonth with keepView renders another month without moving the visible one', () => {
  const p = make('2026-12-08');
  p.renderMonth(2027, 3, { keepView: true });
  assert.deepEqual([p.viewYear, p.viewMonth], [2026, 11]);
  p.renderMonth(2027, 3);
  assert.deepEqual([p.viewYear, p.viewMonth], [2027, 3]);
});

test('renderMonth flags today, weekends and the disabled window', () => {
  const p = make('2026-12-08', { min: '2026-12-03', max: '2026-12-20' });
  const cells = p.renderMonth(2026, 11).weeks.flat();
  const byIso = Object.fromEntries(cells.map((c) => [c.iso, c]));
  assert.equal(byIso['2026-12-08'].today, true);
  assert.equal(cells.filter((c) => c.today).length, 1);
  assert.equal(byIso['2026-12-02'].disabled, true);
  assert.equal(byIso['2026-12-03'].disabled, false);
  assert.equal(byIso['2026-12-20'].disabled, false);
  assert.equal(byIso['2026-12-21'].disabled, true);
  assert.equal(byIso['2026-12-06'].weekday, 0);
});

test('selectDate: start, end, and a third click starts over', () => {
  const p = make();
  let r = p.selectDate('2026-12-02');
  assert.equal(r.status, 'start');
  assert.deepEqual(p.getSelectedRange(), { start: '2026-12-02', end: null, days: 0, interval: null, complete: false, phase: 'picking' });
  r = p.selectDate('2026-12-05');
  assert.equal(r.status, 'complete');
  assert.equal(r.swapped, false);
  assert.deepEqual(p.getSelectedRange(), { start: '2026-12-02', end: '2026-12-05', days: 4, interval: '2026-12-02/2026-12-05', complete: true, phase: 'done' });
  r = p.selectDate('2026-12-20');
  assert.equal(r.status, 'start');
  assert.equal(p.getSelectedRange().end, null);
  assert.equal(p.phase, 'picking');
});

test('selectDate swaps an end that is earlier than the start', () => {
  const p = make();
  p.selectDate('2026-12-10');
  const r = p.selectDate('2026-12-04');
  assert.equal(r.swapped, true);
  assert.equal(p.getSelectedRange().interval, '2026-12-04/2026-12-10');
  assert.equal(p.getSelectedRange().days, 7);
});

test('selectDate: same day twice gives a one-day range', () => {
  const p = make();
  p.selectDate('2026-12-10');
  p.selectDate('2026-12-10');
  const r = p.getSelectedRange();
  assert.equal(r.days, 1);
  assert.equal(r.interval, '2026-12-10/2026-12-10');
  assert.match(p.describe(), /1 day\./);
});

test('selectDate rejects invalid and disabled days without touching the state', () => {
  const p = make('2026-12-08', { min: '2026-12-01', max: '2026-12-31', disabledDates: ['2026-12-25'] });
  p.selectDate('2026-12-05');
  for (const bad of ['nope', '2026-12-25', '2026-11-30', '2027-01-01', null]) {
    const r = p.selectDate(bad);
    assert.equal(r.ok, false, String(bad));
    assert.equal(r.status, 'rejected');
    assert.ok(r.message.length > 0);
  }
  assert.equal(p.phase, 'picking');
  assert.equal(p.getSelectedRange().start, '2026-12-05');
});

test('hover preview paints a range only while picking, in either direction', () => {
  const p = make();
  p.hoverDate('2026-12-12');
  assert.equal(p.hover, null, 'hover is ignored before a start is chosen');
  p.selectDate('2026-12-10');
  p.hoverDate('2026-12-13');
  let row = p.renderMonth(2026, 11).weeks.flat();
  assert.deepEqual(row.filter((c) => c.inRange).map((c) => c.iso), ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
  assert.ok(row.filter((c) => c.inRange).every((c) => c.preview));
  p.hoverDate('2026-12-08');
  row = p.renderMonth(2026, 11).weeks.flat();
  assert.deepEqual(row.filter((c) => c.inRange).map((c) => c.iso), ['2026-12-08', '2026-12-09', '2026-12-10']);
  assert.equal(row.find((c) => c.iso === '2026-12-08').edge, 'start');
  assert.equal(row.find((c) => c.iso === '2026-12-10').edge, 'end');
  p.hoverDate(null);
  assert.equal(p.renderMonth(2026, 11).weeks.flat().filter((c) => c.inRange).length, 1);
  p.selectDate('2026-12-14');
  assert.equal(p.hover, null, 'finishing the range clears the hover');
  assert.ok(p.renderMonth(2026, 11).weeks.flat().every((c) => !c.preview));
});

test('hover outside the allowed window does not stretch the preview', () => {
  const p = make('2026-12-08', { max: '2026-12-20' });
  p.selectDate('2026-12-15');
  p.hoverDate('2026-12-28');
  const lit = p.renderMonth(2026, 11).weeks.flat().filter((c) => c.inRange);
  assert.deepEqual(lit.map((c) => c.iso), ['2026-12-15']);
});

test('edge flags: single, start, end', () => {
  const p = make();
  p.selectDate('2026-12-10');
  assert.equal(p.cellInfo(D('2026-12-10')).edge, 'single');
  p.selectDate('2026-12-12');
  assert.equal(p.cellInfo(D('2026-12-10')).edge, 'start');
  assert.equal(p.cellInfo(D('2026-12-12')).edge, 'end');
  assert.equal(p.cellInfo(D('2026-12-11')).edge, null);
  assert.equal(p.cellInfo(D('2026-12-11')).inRange, true);
  assert.equal(p.cellInfo(D('2026-12-13')).inRange, false);
});

test('presets come from the injected clock', () => {
  const t = D('2026-12-08');
  const iso = (r) => `${toISO(r.start)}/${toISO(r.end)}`;
  assert.equal(iso(presetRange('last7', t)), '2026-12-02/2026-12-08');
  assert.equal(iso(presetRange('last30', t)), '2026-11-09/2026-12-08');
  assert.equal(iso(presetRange('last90', t)), '2026-09-10/2026-12-08');
  assert.equal(iso(presetRange('next7', t)), '2026-12-08/2026-12-14');
  assert.equal(iso(presetRange('next30', t)), '2026-12-08/2027-01-06');
  assert.equal(iso(presetRange('thisMonth', t)), '2026-12-01/2026-12-31');
  assert.equal(iso(presetRange('lastMonth', t)), '2026-11-01/2026-11-30');
  assert.equal(iso(presetRange('thisQuarter', t)), '2026-10-01/2026-12-31');
  assert.equal(iso(presetRange('lastQuarter', t)), '2026-07-01/2026-09-30');
  assert.equal(iso(presetRange('yearToDate', t)), '2026-01-01/2026-12-08');
  assert.equal(iso(presetRange('season', t)), '2026-06-01/2026-12-08');
  assert.equal(presetRange('nope', t), null);
  assert.ok(Object.keys(PRESET_LABELS).length >= 10);
});

test('presets around year boundaries, leap days and the quarter edges', () => {
  const iso = (key, today) => {
    const r = presetRange(key, D(today));
    return `${toISO(r.start)}/${toISO(r.end)}`;
  };
  assert.equal(iso('lastMonth', '2027-01-15'), '2026-12-01/2026-12-31');
  assert.equal(iso('lastQuarter', '2027-01-15'), '2026-10-01/2026-12-31');
  assert.equal(iso('lastMonth', '2028-03-01'), '2028-02-01/2028-02-29');
  assert.equal(iso('lastMonth', '2027-03-01'), '2027-02-01/2027-02-28');
  assert.equal(iso('last30', '2028-03-01'), '2028-02-01/2028-03-01');
  assert.equal(iso('last7', '2026-01-03'), '2025-12-28/2026-01-03');
  assert.equal(iso('thisQuarter', '2026-03-31'), '2026-01-01/2026-03-31');
  assert.equal(iso('thisQuarter', '2026-04-01'), '2026-04-01/2026-06-30');
  assert.equal(iso('season', '2027-03-10'), '2026-06-01/2027-03-10');
  assert.equal(iso('season', '2026-06-01'), '2026-06-01/2026-06-01');
  assert.equal(iso('yearToDate', '2028-02-29'), '2028-01-01/2028-02-29');
});

test('applyPreset commits the range and moves the visible month', () => {
  const p = make('2026-12-08');
  const r = p.applyPreset('lastMonth');
  assert.equal(r.ok, true);
  assert.equal(r.status, 'preset');
  assert.equal(r.range.interval, '2026-11-01/2026-11-30');
  assert.equal(r.range.days, 30);
  assert.equal(p.viewMonth, 10);
  assert.equal(p.viewYear, 2026);
  assert.equal(p.phase, 'done');
  assert.equal(p.activePreset(), 'lastMonth');
  p.selectDate('2026-11-05');
  assert.equal(p.activePreset(), null);
});

test('applyPreset clips to min and max and reports presets with nothing selectable', () => {
  const p = make('2026-12-08', { max: '2026-12-08', min: '2026-12-05' });
  const q = p.applyPreset('thisQuarter');
  assert.equal(q.range.interval, '2026-12-05/2026-12-08');
  assert.equal(p.applyPreset('next30').ok, true);
  assert.equal(p.getSelectedRange().interval, '2026-12-08/2026-12-08');
  const future = make('2026-12-08', { min: '2027-06-01' });
  const bad = future.applyPreset('last7');
  assert.equal(bad.ok, false);
  assert.match(bad.message, /no selectable days/);
  assert.equal(p.applyPreset('mystery').ok, false);
});

test('applyPreset skips disabled dates at the ends', () => {
  const p = make('2026-12-08', { disabledDates: ['2026-12-02', '2026-12-03'] });
  assert.equal(p.applyPreset('last7').range.interval, '2026-12-04/2026-12-08');
});

test('presets use the clock at call time, so a moving clock moves the preset', () => {
  let now = '2026-12-08';
  const p = new StreamingCinemaHubDateRangePicker({ clock: () => now });
  assert.equal(p.applyPreset('last7').range.end, '2026-12-08');
  now = '2026-12-20';
  assert.equal(p.applyPreset('last7').range.end, '2026-12-20');
  now = new Date(Date.UTC(2026, 11, 25, 23, 59));
  assert.equal(p.today(), D('2026-12-25'));
  now = 'garbage';
  assert.throws(() => p.today(), TypeError);
});

test('setRange commits typed input, swaps order and respects the allowed window', () => {
  const p = make('2026-12-08', { min: '2026-06-01', max: '2026-12-08' });
  let r = p.setRange('2026-09-20', '2026-09-10');
  assert.equal(r.ok, true);
  assert.equal(r.swapped, true);
  assert.equal(r.range.interval, '2026-09-10/2026-09-20');
  assert.equal(p.viewMonth, 8);
  assert.equal(p.setRange('2026-12-01', '2026-12-30').ok, false);
  assert.equal(p.setRange('nope', '2026-12-01').ok, false);
  assert.equal(p.getSelectedRange().interval, '2026-09-10/2026-09-20', 'a rejected range leaves the old one');
  r = p.setRange('2026-10-01', '2026-10-01');
  assert.equal(r.range.days, 1);
});

test('parseIntervalText understands slashes, "to", dashes and either order', () => {
  const ok = (t) => {
    const r = parseIntervalText(t);
    return r && `${toISO(r.start)}/${toISO(r.end)}`;
  };
  assert.equal(ok('2026-03-01/2026-03-09'), '2026-03-01/2026-03-09');
  assert.equal(ok('2026-03-09 / 2026-03-01'), '2026-03-01/2026-03-09');
  assert.equal(ok('2026-03-01 to 2026-03-09'), '2026-03-01/2026-03-09');
  assert.equal(ok('2026-03-01, 2026-03-09'), '2026-03-01/2026-03-09');
  assert.equal(parseIntervalText('2026-03-01'), null);
  assert.equal(parseIntervalText('2026-03-01/2026-02-30'), null);
  assert.equal(parseIntervalText('a/b'), null);
  assert.equal(parseIntervalText(''), null);
  assert.equal(parseIntervalText(42), null);
  assert.equal(parseIntervalText('2026-03-01/2026-03-05/2026-03-09'), null);
});

test('getSelectedRange on an empty picker and after clear', () => {
  const p = make();
  assert.deepEqual(p.getSelectedRange(), { start: null, end: null, days: 0, interval: null, complete: false, phase: 'idle' });
  p.selectDate('2026-12-01');
  p.selectDate('2026-12-02');
  p.clear();
  assert.equal(p.getSelectedRange().phase, 'idle');
  assert.equal(p.describe(), 'No dates chosen yet.');
});

test('cancelPick only cancels a half-finished pick', () => {
  const p = make();
  assert.equal(p.cancelPick(), false);
  p.selectDate('2026-12-01');
  assert.equal(p.cancelPick(), true);
  assert.equal(p.phase, 'idle');
  p.selectDate('2026-12-01');
  p.selectDate('2026-12-03');
  assert.equal(p.cancelPick(), false, 'a finished range stays');
  assert.equal(p.phase, 'done');
});

test('describe gives readable sentences for each phase', () => {
  const p = make();
  p.selectDate('2026-12-01');
  assert.match(p.describe(), /Start date Tuesday, 1 December 2026\. Now choose an end date\./);
  p.selectDate('2026-12-03');
  assert.equal(p.describe(), 'Range Tuesday, 1 December 2026 to Thursday, 3 December 2026, 3 days.');
});

test('keyboard map: arrows, Home/End by week start, paging by month and year', () => {
  const p = make('2026-12-08', { weekStart: 0 });
  const day = D('2026-12-09'); // Wednesday
  const f = (key, shift) => toISO(p.nextFocus(day, key, shift));
  assert.equal(f('ArrowLeft'), '2026-12-08');
  assert.equal(f('ArrowRight'), '2026-12-10');
  assert.equal(f('ArrowUp'), '2026-12-02');
  assert.equal(f('ArrowDown'), '2026-12-16');
  assert.equal(f('Home'), '2026-12-06');
  assert.equal(f('End'), '2026-12-12');
  assert.equal(f('PageUp'), '2026-11-09');
  assert.equal(f('PageDown'), '2027-01-09');
  assert.equal(f('PageUp', true), '2025-12-09');
  assert.equal(f('PageDown', true), '2027-12-09');
  assert.equal(p.nextFocus(day, 'x'), null);
  assert.equal(p.nextFocus('nope', 'ArrowLeft'), null);
  p.setWeekStart(1);
  assert.equal(toISO(p.nextFocus(day, 'Home')), '2026-12-07');
  assert.equal(toISO(p.nextFocus(day, 'End')), '2026-12-13');
  assert.equal(toISO(p.nextFocus(D('2027-01-31'), 'PageDown')), '2027-02-28', 'paging clamps to the shorter month');
});

test('keyboard map clamps to the allowed window', () => {
  const p = make('2026-12-08', { min: '2026-12-01', max: '2026-12-31' });
  assert.equal(toISO(p.nextFocus(D('2026-12-01'), 'ArrowLeft')), '2026-12-01');
  assert.equal(toISO(p.nextFocus(D('2026-12-31'), 'ArrowDown')), '2026-12-31');
  assert.equal(toISO(p.nextFocus(D('2026-12-15'), 'PageDown')), '2026-12-31');
  assert.equal(toISO(p.nextFocus(D('2026-12-15'), 'PageUp')), '2026-12-01');
});

test('month navigation: shiftMonth and canShift against min and max', () => {
  const p = make('2026-12-08', { min: '2026-10-15', max: '2026-12-08' });
  assert.equal(p.canShift(0), true);
  assert.equal(p.canShift(-2), true);
  assert.equal(p.canShift(-3), false);
  assert.equal(p.canShift(1), false);
  assert.deepEqual(p.shiftMonth(-2), { year: 2026, month: 9 });
  assert.equal(p.viewMonth, 9);
  assert.equal(p.canShift(-1), false);
  assert.equal(p.canShift(1), true);
  p.shiftMonth(5);
  assert.deepEqual([p.viewYear, p.viewMonth], [2027, 2]);
  assert.equal(make().canShift(100), true, 'no bounds means unlimited');
});

test('weekStart is normalised and can change after construction', () => {
  assert.equal(make('2026-12-08', { weekStart: 8 }).weekStart, 1);
  assert.equal(make('2026-12-08', { weekStart: -1 }).weekStart, 6);
  assert.equal(make('2026-12-08', { weekStart: 'x' }).weekStart, 0);
  const p = make();
  p.setWeekStart(1);
  assert.equal(p.renderMonth(2026, 11).weeks[0][0].iso, '2026-11-30');
});

test('hashDay is deterministic, in [0, 1) and well spread; countDays counts inclusively', () => {
  assert.equal(hashDay(20000, 1), hashDay(20000, 1));
  assert.notEqual(hashDay(20000, 1), hashDay(20000, 2));
  let low = 0;
  for (let n = 0; n < 2000; n += 1) {
    const h = hashDay(n, 7);
    assert.ok(h >= 0 && h < 1);
    if (h < 0.5) low += 1;
  }
  assert.ok(low > 800 && low < 1200, `skewed hash: ${low}`);
  assert.equal(countDays(5, 9, () => true), 5);
  assert.equal(countDays(9, 5, () => true), 5, 'order does not matter');
  assert.equal(countDays(5, 9, (d) => d % 2 === 0), 2);
});

test('page settings: window functions, markers and the summary sentence', () => {
  const today = D('2026-12-08');
  assert.ok(PAGE.min(today) < today);
  assert.ok(PAGE.max(today) >= today);
  assert.ok(PAGE.presets.length >= 5);
  for (const key of PAGE.presets) assert.ok(PRESET_LABELS[key], key);
  const kinds = new Set();
  for (let d = today; d < today + 400; d += 1) {
    const mark = PAGE.markers(d);
    assert.deepEqual(mark, PAGE.markers(d), 'markers are deterministic');
    if (mark) {
      kinds.add(mark.kind);
      assert.ok(mark.label);
    }
  }
  assert.ok(kinds.size >= 2, 'both marker kinds occur');
  const text = PAGE.summarize(today - 6, today);
  assert.equal(typeof text, 'string');
  assert.ok(!/NaN|undefined/.test(text));
  assert.ok(!/NaN|undefined/.test(PAGE.summarize(today, today)));
  for (const k of ['startWord', 'endWord', 'emptyIso', 'typedInvalid', 'cancelled']) assert.ok(PAGE.text[k], k);
});

test('constructor defaults: today from a Date clock, view starts on today, default presets', () => {
  const p = new StreamingCinemaHubDateRangePicker({ clock: () => new Date(Date.UTC(2027, 1, 14)) });
  assert.equal(toISO(p.today()), '2027-02-14');
  assert.equal(p.viewYear, 2027);
  assert.equal(p.viewMonth, 1);
  assert.ok(p.presets.includes('last7') && p.presets.includes('last30') && p.presets.includes('thisQuarter'));
  const real = new StreamingCinemaHubDateRangePicker();
  assert.match(toISO(real.today()), /^\d{4}-\d{2}-\d{2}$/);
});

test('invalid min, max and disabled entries are ignored instead of throwing', () => {
  const p = make('2026-12-08', { min: 'garbage', max: undefined, disabledDates: ['bad', '2026-12-10'] });
  assert.equal(p.min, null);
  assert.equal(p.max, null);
  assert.equal(p.isDisabled(D('2026-12-10')), true);
  assert.equal(p.isDisabled(D('2026-12-11')), false);
});

test('mountPicker returns null when the page has no picker markup', () => {
  assert.equal(mountPicker({ querySelector: () => null }, make(), PAGE), null);
});
