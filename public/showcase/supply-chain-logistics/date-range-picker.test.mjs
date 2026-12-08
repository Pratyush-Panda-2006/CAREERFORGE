import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SupplyChainLogisticsDateRangePicker,
  PAGE_CONFIG,
  addDays,
  addMonths,
  buildMonthGrid,
  formatValue,
  clampRange,
  daysInMonth,
  fromDayNumber,
  inclusiveDayCount,
  isLeapYear,
  materializeRows,
  presetRange,
  summarizeRows,
  toDay,
  toISO,
  weekdayOf
} from './date-range-picker.js';

const day = (iso) => toDay(iso);
// Local noon, so the calendar day is the same in every timezone.
const clockAt = (y, m, d) => () => new Date(y, m - 1, d, 12, 0, 0);
const make = (options = {}) => new SupplyChainLogisticsDateRangePicker({ clock: clockAt(2026, 3, 15), ...options });

test('leap years and month lengths', () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2100), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(daysInMonth(2024, 1), 29);
  assert.equal(daysInMonth(2025, 1), 28);
  assert.equal(daysInMonth(2026, 3), 30);
  assert.equal(daysInMonth(2026, 11), 31);
  assert.equal(daysInMonth(2025, 12), 31, 'month 12 rolls into January');
});

test('toDay rejects impossible dates and round-trips real ones', () => {
  assert.equal(toDay('2025-02-29'), null);
  assert.equal(toDay('2024-02-29') !== null, true);
  assert.equal(toDay('2026-13-01'), null);
  assert.equal(toDay('2026-4-1'), null);
  assert.equal(toDay('not a date'), null);
  assert.equal(toISO(day('2026-03-08')), '2026-03-08');
  assert.equal(toDay(new Date(Date.UTC(2026, 2, 8, 23, 59))), day('2026-03-08'));
});

test('weekday lookup matches the calendar', () => {
  assert.equal(weekdayOf(day('1970-01-01')), 4);
  assert.equal(weekdayOf(day('2026-03-15')), 0);
  assert.equal(weekdayOf(day('2024-02-29')), 4);
  assert.equal(weekdayOf(day('1969-12-31')), 3);
});

test('February 2024 (leap) grid starts on Thursday with a 4 day offset', () => {
  const grid = buildMonthGrid(2024, 1);
  assert.equal(grid.daysInMonth, 29);
  assert.equal(grid.offset, 4);
  assert.equal(grid.weeks.length, 5);
  const inMonth = grid.weeks.flat().filter((c) => c.inMonth);
  assert.equal(inMonth.length, 29);
  assert.equal(inMonth.at(-1).iso, '2024-02-29');
  assert.equal(grid.weeks[0][4].iso, '2024-02-01');
  assert.equal(grid.weeks[0][0].iso, '2024-01-28');
});

test('February 2025 is 28 days and 2026 February fits exactly four weeks', () => {
  assert.equal(buildMonthGrid(2025, 1).daysInMonth, 28);
  const feb2026 = buildMonthGrid(2026, 1);
  assert.equal(feb2026.offset, 0);
  assert.equal(feb2026.weeks.length, 4);
});

test('week start option moves the offset and the header order', () => {
  const sunday = buildMonthGrid(2026, 2, { weekStart: 0 });
  const monday = buildMonthGrid(2026, 2, { weekStart: 1 });
  assert.equal(sunday.offset, 0);
  assert.equal(monday.offset, 6);
  assert.deepEqual(sunday.weekdays.slice(0, 2), ['Sunday', 'Monday']);
  assert.deepEqual(monday.weekdays.slice(0, 2), ['Monday', 'Tuesday']);
  assert.equal(monday.weeks[0][0].iso, '2026-02-23');
  assert.equal(monday.weeks.every((week) => week.length === 7), true);
});

test('grid handles month and year boundaries', () => {
  const dec = buildMonthGrid(2025, 11);
  assert.equal(dec.label, 'December 2025');
  assert.equal(dec.weeks.at(-1).at(-1).iso, '2026-01-03');
  const rolled = buildMonthGrid(2025, 12);
  assert.equal(rolled.label, 'January 2026');
  const before = buildMonthGrid(2026, -1);
  assert.equal(before.label, 'December 2025');
});

test('grid marks today, bounds and disabled dates', () => {
  const grid = buildMonthGrid(2026, 2, {
    today: day('2026-03-15'),
    min: day('2026-03-05'),
    max: day('2026-03-25'),
    disabledDates: ['2026-03-10', 'bogus']
  });
  const cells = Object.fromEntries(grid.weeks.flat().map((c) => [c.iso, c]));
  assert.equal(cells['2026-03-15'].isToday, true);
  assert.equal(cells['2026-03-04'].disabled, true);
  assert.equal(cells['2026-03-26'].disabled, true);
  assert.equal(cells['2026-03-10'].disabled, true);
  assert.equal(cells['2026-03-11'].disabled, false);
});

test('inclusive day count and swapped order', () => {
  assert.equal(inclusiveDayCount(day('2026-03-01'), day('2026-03-01')), 1);
  assert.equal(inclusiveDayCount(day('2026-03-01'), day('2026-03-07')), 7);
  assert.equal(inclusiveDayCount(day('2026-03-07'), day('2026-03-01')), 7);
  assert.equal(inclusiveDayCount(day('2024-02-01'), day('2024-03-01')), 30);
  assert.equal(inclusiveDayCount(day('2025-12-31'), day('2026-01-01')), 2);
});

test('DST transition days stay one day apart', () => {
  // US spring forward 2026-03-08, fall back 2026-11-01; EU 2026-03-29 and 2026-10-25.
  for (const [before, after] of [
    ['2026-03-07', '2026-03-08'], ['2026-03-08', '2026-03-09'],
    ['2026-10-31', '2026-11-01'], ['2026-11-01', '2026-11-02'],
    ['2026-03-28', '2026-03-29'], ['2026-10-24', '2026-10-25']
  ]) {
    assert.equal(addDays(day(before), 1), day(after), `${before} + 1 day`);
    assert.equal(inclusiveDayCount(day(before), day(after)), 2);
  }
  assert.equal(inclusiveDayCount(day('2026-03-01'), day('2026-03-31')), 31);
  assert.equal(inclusiveDayCount(day('2026-11-01'), day('2026-11-01')), 1);
  const grid = buildMonthGrid(2026, 10);
  assert.equal(grid.weeks.flat().filter((c) => c.inMonth).map((c) => c.day).join(','), Array.from({ length: 30 }, (_, i) => i + 1).join(','));
  assert.deepEqual(fromDayNumber(day('2026-03-08')), { year: 2026, month: 2, day: 8 });
});

test('addMonths clamps to the end of shorter months', () => {
  assert.equal(addMonths(day('2026-01-31'), 1), day('2026-02-28'));
  assert.equal(addMonths(day('2024-01-31'), 1), day('2024-02-29'));
  assert.equal(addMonths(day('2026-03-15'), -3), day('2025-12-15'));
  assert.equal(addMonths(day('2026-03-15'), 12), day('2027-03-15'));
});

test('presets from a fixed clock (15 Mar 2026)', () => {
  const today = day('2026-03-15');
  const iso = (r) => r && [toISO(r.start), toISO(r.end)];
  assert.deepEqual(iso(presetRange('last7', today)), ['2026-03-09', '2026-03-15']);
  assert.deepEqual(iso(presetRange('last30', today)), ['2026-02-14', '2026-03-15']);
  assert.deepEqual(iso(presetRange('thisMonth', today)), ['2026-03-01', '2026-03-31']);
  assert.deepEqual(iso(presetRange('lastMonth', today)), ['2026-02-01', '2026-02-28']);
  assert.deepEqual(iso(presetRange('thisQuarter', today)), ['2026-01-01', '2026-03-31']);
  assert.equal(presetRange('nonsense', today), null);
});

test('preset boundaries: leap February, January and quarter edges', () => {
  const iso = (r) => r && [toISO(r.start), toISO(r.end)];
  assert.deepEqual(iso(presetRange('lastMonth', day('2024-03-01'))), ['2024-02-01', '2024-02-29']);
  assert.deepEqual(iso(presetRange('lastMonth', day('2026-01-10'))), ['2025-12-01', '2025-12-31']);
  assert.deepEqual(iso(presetRange('last7', day('2026-01-03'))), ['2025-12-28', '2026-01-03']);
  assert.deepEqual(iso(presetRange('last30', day('2024-03-01'))), ['2024-02-01', '2024-03-01']);
  assert.deepEqual(iso(presetRange('thisQuarter', day('2026-04-01'))), ['2026-04-01', '2026-06-30']);
  assert.deepEqual(iso(presetRange('thisQuarter', day('2026-12-31'))), ['2026-10-01', '2026-12-31']);
  assert.deepEqual(iso(presetRange('thisQuarter', day('2026-09-30'))), ['2026-07-01', '2026-09-30']);
});

test('presets are clamped to min and max', () => {
  const today = day('2026-03-15');
  const bounds = { min: day('2026-03-01'), max: today };
  assert.deepEqual([toISO(presetRange('thisMonth', today, bounds).start), toISO(presetRange('thisMonth', today, bounds).end)], ['2026-03-01', '2026-03-15']);
  assert.deepEqual(toISO(presetRange('last30', today, bounds).start), '2026-03-01');
  assert.equal(presetRange('lastMonth', today, bounds), null, 'last month is entirely before min');
  assert.equal(clampRange({ start: 10, end: 20 }, 25, null), null);
  assert.equal(clampRange({ start: 10, end: 20 }, null, 5), null);
  assert.deepEqual(clampRange({ start: 10, end: 20 }, 12, 18), { start: 12, end: 18 });
});

test('selection state machine: start, end, restart', () => {
  const picker = make();
  assert.equal(picker.phase, 'idle');
  assert.deepEqual(picker.getSelectedRange(), { start: null, end: null, days: 0, iso: null });
  assert.equal(picker.selectDate('2026-03-10').status, 'start');
  assert.equal(picker.phase, 'picking');
  assert.equal(picker.getSelectedRange().end, null);
  const done = picker.selectDate('2026-03-14');
  assert.equal(done.status, 'range');
  assert.deepEqual(picker.getSelectedRange(), { start: '2026-03-10', end: '2026-03-14', days: 5, iso: '2026-03-10/2026-03-14' });
  assert.equal(picker.selectDate('2026-03-20').status, 'start', 'a third pick starts over');
  assert.equal(picker.getSelectedRange().end, null);
});

test('second pick before the first is swapped', () => {
  const picker = make();
  picker.selectDate('2026-03-14');
  const result = picker.selectDate('2026-03-10');
  assert.equal(result.status, 'swapped');
  assert.equal(picker.getSelectedRange().iso, '2026-03-10/2026-03-14');
});

test('same day twice gives a one day range', () => {
  const picker = make();
  picker.selectDate('2026-03-10');
  picker.selectDate('2026-03-10');
  assert.equal(picker.getSelectedRange().days, 1);
});

test('Date objects and bad input are handled', () => {
  const picker = make();
  assert.equal(picker.selectDate(new Date(Date.UTC(2026, 2, 10))).accepted, true);
  assert.equal(picker.selectDate('2026-02-30').status, 'invalid');
  assert.equal(picker.selectDate(undefined).accepted, false);
  assert.equal(picker.phase, 'picking', 'rejected input does not change the state');
});

test('hover previews a range without committing it', () => {
  const picker = make();
  picker.selectDate('2026-03-10');
  picker.hoverDate('2026-03-06');
  assert.deepEqual(picker.effectiveRange(), { start: day('2026-03-06'), end: day('2026-03-10') });
  assert.equal(picker.getSelectedRange().end, null);
  picker.hoverDate(null);
  assert.deepEqual(picker.effectiveRange(), { start: day('2026-03-10'), end: day('2026-03-10') });
});

test('min and max refuse dates outside the bounds', () => {
  const picker = make({ min: '2026-03-05', max: '2026-03-25' });
  assert.equal(picker.selectDate('2026-03-04').status, 'disabled');
  assert.equal(picker.selectDate('2026-03-26').status, 'disabled');
  assert.equal(picker.phase, 'idle');
  assert.equal(picker.selectDate('2026-03-05').accepted, true);
  assert.equal(picker.selectDate('2026-03-25').accepted, true);
  assert.equal(picker.getSelectedRange().days, 21);
});

test('disabled dates: endpoints mode refuses a disabled end but allows spanning', () => {
  const picker = make({ disabledDates: ['2026-03-12'] });
  picker.selectDate('2026-03-10');
  assert.equal(picker.selectDate('2026-03-12').status, 'disabled');
  assert.equal(picker.phase, 'picking');
  assert.equal(picker.selectDate('2026-03-14').status, 'range');
  assert.equal(picker.getSelectedRange().days, 5);
});

test('disabled dates: block mode refuses ranges that contain one', () => {
  const picker = make({ disabledDates: ['2026-03-12'], disabledMode: 'block' });
  picker.selectDate('2026-03-10');
  const refused = picker.selectDate('2026-03-14');
  assert.equal(refused.status, 'blocked');
  assert.equal(refused.accepted, false);
  assert.equal(picker.getSelectedRange().end, null);
  assert.equal(picker.selectDate('2026-03-11').status, 'range');
  assert.equal(picker.getSelectedRange().iso, '2026-03-10/2026-03-11');
});

test('applyPreset uses the injected clock and returns the range', () => {
  const picker = make();
  assert.deepEqual(picker.applyPreset('last7'), { start: '2026-03-09', end: '2026-03-15', days: 7, iso: '2026-03-09/2026-03-15' });
  assert.equal(picker.activePreset, 'last7');
  assert.equal(picker.applyPreset('thisQuarter').days, 90);
  assert.equal(picker.applyPreset('lastMonth').days, 28);
  assert.equal(picker.applyPreset('bogus'), null);
  assert.equal(picker.getSelectedRange().days, 28, 'unknown preset keeps the previous range');
  const leap = new SupplyChainLogisticsDateRangePicker({ clock: clockAt(2024, 3, 10) });
  assert.equal(leap.applyPreset('lastMonth').days, 29);
});

test('applyPreset respects bounds and shows the preset month', () => {
  const picker = make({ min: '2026-03-01', max: '2026-03-15' });
  assert.equal(picker.applyPreset('thisMonth').iso, '2026-03-01/2026-03-15');
  assert.equal(picker.applyPreset('lastMonth'), null);
  assert.deepEqual(picker.view, { year: 2026, month: 2 });
});

test('block mode disables presets that would cross a disabled day', () => {
  const picker = make({ disabledDates: ['2026-03-12'], disabledMode: 'block' });
  assert.equal(picker.applyPreset('last7'), null);
  assert.equal(picker.applyPreset('lastMonth').days, 28);
});

test('renderMonth and month navigation', () => {
  const picker = make({ weekStart: 1 });
  const grid = picker.renderMonth(2024, 1);
  assert.equal(grid.label, 'February 2024');
  assert.equal(grid.offset, 3);
  assert.equal(picker.shiftMonth(1).label, 'March 2024');
  assert.equal(picker.shiftMonth(-14).label, 'January 2023');
  assert.equal(picker.renderMonth(2026, 12).label, 'January 2027');
  const bounded = make({ min: '2026-03-01', max: '2026-04-30' });
  assert.equal(bounded.canShift(-1), false);
  assert.equal(bounded.canShift(1), true);
  bounded.renderMonth(2026, 3);
  assert.equal(bounded.canShift(1), false);
});

test('keyboard: arrows, home/end, paging, enter, escape', () => {
  const picker = make();
  const press = (key, extra = {}) => picker.handleKey({ key, preventDefault() {}, ...extra });
  assert.equal(picker.focusDay, day('2026-03-15'));
  press('ArrowRight');
  assert.equal(picker.focusDay, day('2026-03-16'));
  press('ArrowDown');
  assert.equal(picker.focusDay, day('2026-03-23'));
  press('ArrowUp'); press('ArrowUp');
  assert.equal(picker.focusDay, day('2026-03-09'));
  press('ArrowLeft');
  assert.equal(picker.focusDay, day('2026-03-08'));
  press('Home');
  assert.equal(picker.focusDay, day('2026-03-08'), 'Sunday is the week start');
  press('End');
  assert.equal(picker.focusDay, day('2026-03-14'));
  press('PageDown');
  assert.equal(picker.focusDay, day('2026-04-14'));
  assert.deepEqual(picker.view, { year: 2026, month: 3 });
  press('PageUp', { shiftKey: true });
  assert.equal(picker.focusDay, day('2025-04-14'));
  assert.equal(press('Enter'), true);
  assert.equal(picker.phase, 'picking');
  press('ArrowRight'); press('ArrowRight');
  assert.equal(picker.effectiveRange().end, day('2025-04-16'), 'focus previews the range');
  press(' ');
  assert.equal(picker.getSelectedRange().iso, '2025-04-14/2025-04-16');
  press('Escape');
  assert.equal(picker.getSelectedRange().iso, null);
  assert.equal(press('x'), false);
});

test('keyboard focus stays inside min and max and Home/End follow week start', () => {
  const picker = make({ min: '2026-03-01', max: '2026-03-31', weekStart: 1 });
  const press = (key) => picker.handleKey({ key, preventDefault() {} });
  press('End');
  assert.equal(picker.focusDay, day('2026-03-15'), 'Sunday is the last day of a Monday week');
  press('Home');
  assert.equal(picker.focusDay, day('2026-03-09'));
  for (let i = 0; i < 6; i += 1) press('PageUp');
  assert.equal(picker.focusDay, day('2026-03-01'));
});

test('onChange fires on every completed change', () => {
  const calls = [];
  const picker = make({ onChange: (range) => calls.push(range.iso) });
  picker.selectDate('2026-03-10');
  picker.selectDate('2026-03-12');
  picker.applyPreset('last7');
  picker.clear();
  assert.deepEqual(calls, [null, '2026-03-10/2026-03-12', '2026-03-09/2026-03-15', null]);
});

test('FREIGHT-FLOW manifest data summarises by range', () => {
  const today = day('2026-03-15');
  const rows = materializeRows(PAGE_CONFIG.rows, today);
  assert.equal(rows.every((row, i) => i === 0 || rows[i - 1].day <= row.day), true, 'rows are sorted by day');
  assert.equal(summarizeRows(rows, null, PAGE_CONFIG.stats).rows.length, 0);
  const all = summarizeRows(rows, { start: rows[0].day, end: rows.at(-1).day }, PAGE_CONFIG.stats);
  assert.equal(all.rows.length, rows.length);
  assert.equal(all.stats[1].value, PAGE_CONFIG.rows.reduce((sum, row) => sum + row.amount, 0));
  assert.equal(all.stats[2].value, Math.max(...PAGE_CONFIG.rows.map((row) => row.amount)));
  const none = summarizeRows(rows, { start: rows[0].day - 400, end: rows[0].day - 399 }, PAGE_CONFIG.stats);
  assert.equal(none.rows.length, 0);
  assert.equal(none.stats.every((s) => s.value === 0), true);
  const week = summarizeRows(rows, { start: today - 6, end: today }, PAGE_CONFIG.stats);
  assert.equal(week.stats[0].value, week.rows.length);
  assert.equal(week.rows.length, 3);
  const planned = summarizeRows(rows, { start: today + 1, end: today + 7 }, PAGE_CONFIG.stats);
  assert.equal(planned.rows.length, 3, 'future manifests are included');
});

test('container volume formats as TEU', () => {
  assert.equal(formatValue(48, 'teu'), '48 TEU');
  assert.equal(formatValue(2.4, 'teu'), '2 TEU');
});

test('page config allows planning ahead but greys out port closure days', () => {
  assert.equal(PAGE_CONFIG.weekStart, 1);
  assert.equal(PAGE_CONFIG.disabledDates.length, 3);
  const p = make({ min: PAGE_CONFIG.min, max: PAGE_CONFIG.max, disabledDates: PAGE_CONFIG.disabledDates, weekStart: 1 });
  p.selectDate('2026-12-24');
  p.selectDate('2026-12-25');
  assert.equal(p.getSelectedRange().end, null, 'closure day cannot end a range');
  p.selectDate('2026-12-29');
  assert.equal(p.getSelectedRange().iso, '2026-12-24/2026-12-29', 'a range may pass over a closure');
  const future = make({ min: PAGE_CONFIG.min, max: PAGE_CONFIG.max });
  future.selectDate('2027-06-01');
  future.selectDate('2027-06-05');
  assert.equal(future.getSelectedRange().days, 5);
  future.clear();
  future.selectDate('2028-01-01');
  assert.equal(future.getSelectedRange().start, null, 'after the planning horizon');
});
