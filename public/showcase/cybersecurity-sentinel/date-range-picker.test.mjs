import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CybersecuritySentinelDateRangePicker,
  PAGE_CONFIG,
  addDays,
  addMonths,
  buildConstraintOptions,
  buildMonthGrid,
  compareISO,
  countEnabled,
  daysInMonth,
  disabledReason,
  formatLong,
  fromDayNumber,
  hasDisabledBetween,
  inclusiveDays,
  isLeapYear,
  keyTarget,
  materializeItems,
  matchesRule,
  nextEnabled,
  normalizeConstraints,
  normalizeDate,
  parseISO,
  presetRange,
  summarizeItems,
  trimRange,
  weekdayOf
} from './date-range-picker.js';

const clockAt = (y, m, d) => () => new Date(y, m - 1, d, 12, 0, 0);
const make = (extra = {}) => new CybersecuritySentinelDateRangePicker({ clock: clockAt(2026, 12, 8), ...extra });

test('leap years follow the 4/100/400 rule', () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(1900), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(2026), false);
});

test('daysInMonth handles February and month overflow', () => {
  assert.equal(daysInMonth(2024, 1), 29);
  assert.equal(daysInMonth(2026, 1), 28);
  assert.equal(daysInMonth(2026, 3), 30);
  assert.equal(daysInMonth(2026, 12), 31);
  assert.equal(daysInMonth(2026, -1), 31);
});

test('parseISO is strict and round-trips through day numbers', () => {
  assert.equal(parseISO('2026-02-29'), null);
  assert.equal(parseISO('2024-02-29') !== null, true);
  assert.equal(parseISO('2026-13-01'), null);
  assert.equal(parseISO('2026-1-1'), null);
  assert.equal(parseISO(''), null);
  assert.equal(parseISO(undefined), null);
  assert.equal(fromDayNumber(parseISO('2026-12-08')), '2026-12-08');
  assert.equal(fromDayNumber(0), '1970-01-01');
});

test('normalizeDate reads a Date as the visible calendar day', () => {
  assert.equal(normalizeDate(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(normalizeDate(new Date('nope')), null);
  assert.equal(normalizeDate('2026-01-05'), '2026-01-05');
  assert.equal(normalizeDate('2026-02-30'), null);
});

test('addDays crosses month, year and leap day boundaries', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2024-03-01', -1), '2024-02-29');
  assert.equal(addDays('2026-03-08', 1), '2026-03-09');
});

test('addMonths clamps to the end of shorter months', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(addMonths('2026-01-15', -2), '2025-11-15');
  assert.equal(addMonths('2026-05-10', -12), '2025-05-10');
});

test('weekdayOf and inclusiveDays are correct', () => {
  assert.equal(weekdayOf('2026-12-08'), 2);
  assert.equal(weekdayOf('2000-01-01'), 6);
  assert.equal(inclusiveDays('2026-12-08', '2026-12-08'), 1);
  assert.equal(inclusiveDays('2026-12-01', '2026-12-31'), 31);
  assert.equal(inclusiveDays('2024-02-01', '2024-03-01'), 30);
});

test('buildMonthGrid returns whole weeks with the right weekday offset', () => {
  const sun = buildMonthGrid(2026, 11, 0);
  assert.equal(sun.weeks.length, 5);
  assert.equal(sun.weeks[0][0].iso, '2026-11-29');
  assert.equal(sun.weeks[0][0].inMonth, false);
  assert.equal(sun.weeks[0][2].iso, '2026-12-01');
  assert.equal(sun.weeks[0][2].inMonth, true);
  const mon = buildMonthGrid(2026, 11, 1);
  assert.equal(mon.weeks[0][0].iso, '2026-11-30');
  assert.ok(mon.weeks.every((w) => w.length === 7));
});

test('buildMonthGrid handles a February that fits four rows and month overflow', () => {
  const feb = buildMonthGrid(2026, 1, 0);
  assert.equal(feb.weeks.length, 4);
  assert.equal(feb.weeks[0][0].iso, '2026-02-01');
  const wrapped = buildMonthGrid(2026, 12, 0);
  assert.equal(wrapped.year, 2027);
  assert.equal(wrapped.month, 0);
  const back = buildMonthGrid(2026, -1, 0);
  assert.equal(back.year, 2025);
  assert.equal(back.month, 11);
});

test('matchesRule supports yearly and monthly rules', () => {
  assert.equal(matchesRule('2026-12-25', '12-25'), true);
  assert.equal(matchesRule('2027-12-25', '12-25'), true);
  assert.equal(matchesRule('2026-11-25', '12-25'), false);
  assert.equal(matchesRule('2026-03-01', '*-01'), true);
  assert.equal(matchesRule('2026-03-02', '*-01'), false);
});

test('disabledReason reports bounds, weekdays, rules and blocked dates in order', () => {
  const c = normalizeConstraints({
    min: '2026-01-01',
    max: '2026-12-31',
    disabledWeekdays: [0],
    disabledRules: ['12-25'],
    disabledDates: ['2026-06-10']
  });
  assert.equal(disabledReason('2025-12-31', c), 'before-min');
  assert.equal(disabledReason('2027-01-01', c), 'after-max');
  assert.equal(disabledReason('2026-06-10', c), 'blocked');
  assert.equal(disabledReason('2026-12-06', c), 'weekday');
  assert.equal(disabledReason('2026-12-25', c), 'holiday');
  assert.equal(disabledReason('2026-12-08', c), null);
  assert.equal(disabledReason('2026-01-01', c), null);
  assert.equal(disabledReason('2026-12-31', c), null);
});

test('countEnabled, hasDisabledBetween and trimRange skip closed days', () => {
  const c = normalizeConstraints({ disabledWeekdays: [0] });
  assert.equal(countEnabled('2026-12-07', '2026-12-13', c), 6);
  assert.equal(hasDisabledBetween('2026-12-07', '2026-12-13', c), true);
  assert.equal(hasDisabledBetween('2026-12-07', '2026-12-12', c), false);
  assert.deepEqual(trimRange({ start: '2026-12-06', end: '2026-12-13' }, c), { start: '2026-12-07', end: '2026-12-12' });
  assert.equal(trimRange({ start: '2026-12-06', end: '2026-12-06' }, c), null);
  assert.equal(nextEnabled('2026-12-06', c), '2026-12-07');
  assert.equal(nextEnabled('2026-12-07', c), '2026-12-07');
});

test('presetRange resolves each preset type from a fixed today', () => {
  const today = '2026-12-08';
  assert.deepEqual(presetRange({ type: 'lastDays', n: 7 }, today), { start: '2026-12-02', end: '2026-12-08' });
  assert.deepEqual(presetRange({ type: 'lastDays', n: 30 }, today), { start: '2026-11-09', end: '2026-12-08' });
  assert.deepEqual(presetRange({ type: 'nextDays', n: 14 }, today), { start: '2026-12-08', end: '2026-12-21' });
  assert.deepEqual(presetRange({ type: 'thisMonth' }, today), { start: '2026-12-01', end: '2026-12-31' });
  assert.deepEqual(presetRange({ type: 'lastMonth' }, today), { start: '2026-11-01', end: '2026-11-30' });
  assert.deepEqual(presetRange({ type: 'thisQuarter' }, today), { start: '2026-10-01', end: '2026-12-31' });
  assert.deepEqual(presetRange({ type: 'lastQuarter' }, today), { start: '2026-07-01', end: '2026-09-30' });
  assert.deepEqual(presetRange({ type: 'thisYear' }, today), { start: '2026-01-01', end: today });
  assert.deepEqual(presetRange({ type: 'thisHalf' }, today), { start: '2026-07-01', end: '2026-12-31' });
  assert.deepEqual(presetRange({ type: 'since', monthDay: '09-01' }, today), { start: '2026-09-01', end: today });
  assert.equal(presetRange({ type: 'nope' }, today), null);
});

test('presetRange handles year edges and leap February', () => {
  assert.deepEqual(presetRange({ type: 'lastMonth' }, '2027-01-10'), { start: '2026-12-01', end: '2026-12-31' });
  assert.deepEqual(presetRange({ type: 'lastQuarter' }, '2027-02-10'), { start: '2026-10-01', end: '2026-12-31' });
  assert.deepEqual(presetRange({ type: 'thisMonth' }, '2024-02-10'), { start: '2024-02-01', end: '2024-02-29' });
  assert.deepEqual(presetRange({ type: 'lastDays', n: 7 }, '2024-03-03'), { start: '2024-02-26', end: '2024-03-03' });
  assert.deepEqual(presetRange({ type: 'since', monthDay: '12-15' }, '2026-03-01'), { start: '2025-12-15', end: '2026-03-01' });
  assert.deepEqual(presetRange({ type: 'since', monthDay: '02-29' }, '2026-03-01'), { start: '2026-02-28', end: '2026-03-01' });
});

test('keyTarget maps keys with week start and shift', () => {
  assert.equal(keyTarget('ArrowRight', '2026-12-08'), '2026-12-09');
  assert.equal(keyTarget('ArrowUp', '2026-12-08'), '2026-12-01');
  assert.equal(keyTarget('Home', '2026-12-08', 0), '2026-12-06');
  assert.equal(keyTarget('End', '2026-12-08', 0), '2026-12-12');
  assert.equal(keyTarget('Home', '2026-12-08', 1), '2026-12-07');
  assert.equal(keyTarget('End', '2026-12-08', 1), '2026-12-13');
  assert.equal(keyTarget('PageDown', '2026-01-31'), '2026-02-28');
  assert.equal(keyTarget('PageUp', '2026-12-08', 0, true), '2025-12-08');
  assert.equal(keyTarget('x', '2026-12-08'), null);
});

test('selection state machine: start, end, then restart', () => {
  const p = make();
  assert.deepEqual(p.selectDate('2026-12-03'), { ok: true, complete: false, range: p.getSelectedRange() });
  assert.equal(p.isPicking(), true);
  const done = p.selectDate('2026-12-10');
  assert.equal(done.complete, true);
  assert.deepEqual(p.getSelectedRange(), { start: '2026-12-03', end: '2026-12-10', days: 8, enabledDays: 8, iso: '2026-12-03/2026-12-10' });
  p.selectDate('2026-12-20');
  assert.equal(p.start, '2026-12-20');
  assert.equal(p.end, null);
  assert.equal(p.getSelectedRange().iso, null);
});

test('picking the end before the start swaps the order; same day is one day', () => {
  const p = make();
  p.selectDate('2026-12-20');
  p.selectDate('2026-12-05');
  assert.equal(p.getSelectedRange().iso, '2026-12-05/2026-12-20');
  p.selectDate('2026-12-09');
  p.selectDate('2026-12-09');
  assert.equal(p.getSelectedRange().days, 1);
  assert.equal(p.getSelectedRange().iso, '2026-12-09/2026-12-09');
});

test('selectDate accepts Date objects and rejects invalid input without changing state', () => {
  const p = make();
  assert.equal(p.selectDate(new Date(2026, 11, 4)).ok, true);
  assert.equal(p.start, '2026-12-04');
  const bad = p.selectDate('2026-02-31');
  assert.deepEqual(bad, { ok: false, reason: 'invalid' });
  assert.equal(p.start, '2026-12-04');
  assert.equal(p.selectDate(null).ok, false);
});

test('min, max, weekday and holiday rules refuse a pick', () => {
  const p = make({ min: '2026-12-01', max: '2026-12-20', disabledWeekdays: [0], disabledRules: ['12-25'] });
  assert.equal(p.selectDate('2026-11-30').reason, 'before-min');
  assert.equal(p.selectDate('2026-12-21').reason, 'after-max');
  assert.equal(p.selectDate('2026-12-06').reason, 'weekday');
  assert.equal(p.start, null);
  assert.equal(make({ disabledRules: ['12-25'] }).selectDate('2026-12-25').reason, 'holiday');
  assert.equal(p.selectDate('2026-12-01').ok, true);
  assert.equal(p.selectDate('2026-12-19').ok, true);
});

test('blockSpanning refuses ranges that cross a closed day; otherwise they are allowed', () => {
  const blocked = make({ disabledDates: ['2026-12-10'], blockSpanning: true });
  blocked.selectDate('2026-12-08');
  const refused = blocked.selectDate('2026-12-12');
  assert.deepEqual(refused, { ok: false, reason: 'spans-disabled' });
  assert.equal(blocked.isPicking(), true);
  assert.equal(blocked.selectDate('2026-12-09').complete, true);

  const loose = make({ disabledDates: ['2026-12-10'] });
  loose.selectDate('2026-12-08');
  loose.selectDate('2026-12-12');
  assert.equal(loose.getSelectedRange().days, 5);
  assert.equal(loose.getSelectedRange().enabledDays, 4);
});

test('hover previews the range while picking and is ignored otherwise', () => {
  const p = make();
  assert.equal(p.setHover('2026-12-12'), null);
  p.selectDate('2026-12-10');
  assert.deepEqual(p.setHover('2026-12-14'), { start: '2026-12-10', end: '2026-12-14', preview: true });
  assert.equal(p.cellState('2026-12-12').inRange, true);
  assert.equal(p.cellState('2026-12-14').end, true);
  assert.deepEqual(p.setHover('2026-12-07'), { start: '2026-12-07', end: '2026-12-10', preview: true });
  assert.equal(p.cellState('2026-12-12').inRange, false);
  p.setHover(null);
  assert.equal(p.displayRange().start, '2026-12-10');
  p.selectDate('2026-12-13');
  assert.equal(p.hover, null);
  assert.equal(p.cellState('2026-12-13').end, true);
});

test('applyPreset uses the injected clock and marks the preset active', () => {
  const p = make();
  const r = p.applyPreset('last7');
  assert.equal(r.ok, true);
  assert.equal(p.getSelectedRange().iso, '2026-12-02/2026-12-08');
  assert.equal(p.activePreset, 'last7');
  p.applyPreset('last30');
  assert.equal(p.getSelectedRange().iso, '2026-11-09/2026-12-08');
  p.selectDate('2026-12-01');
  assert.equal(p.activePreset, null);
  assert.deepEqual(p.applyPreset('missing'), { ok: false, reason: 'unknown-preset' });
});

test('applyPreset trims to the allowed window and reports clipping', () => {
  const p = make({ max: '2026-12-08' });
  const r = p.applyPreset('thisQuarter');
  assert.equal(r.clipped, true);
  assert.equal(p.getSelectedRange().iso, '2026-10-01/2026-12-08');
  const closed = make({ min: '2026-12-09' });
  assert.deepEqual(closed.applyPreset('last7'), { ok: false, reason: 'empty' });
  assert.equal(closed.start, null);
  const sundays = make({ disabledWeekdays: [0] });
  sundays.applyPreset('last7');
  assert.equal(sundays.getSelectedRange().iso, '2026-12-02/2026-12-08');
  const trimmedStart = make({ clock: clockAt(2026, 12, 9), disabledWeekdays: [3] });
  trimmedStart.applyPreset('last7');
  assert.equal(trimmedStart.getSelectedRange().iso, '2026-12-03/2026-12-08');
});

test('applyPreset refuses a preset that spans a blocked day when spanning is blocked', () => {
  const p = make({ disabledDates: ['2026-12-05'], blockSpanning: true });
  assert.deepEqual(p.applyPreset('last7'), { ok: false, reason: 'spans-disabled' });
  assert.equal(p.start, null);
});

test('renderMonth returns a model with states and follows month changes', () => {
  const p = make();
  p.selectDate('2026-12-03');
  p.selectDate('2026-12-05');
  const model = p.renderMonth(2026, 11);
  assert.equal(model.title, 'December 2026');
  const flat = model.weeks.flat();
  assert.equal(flat.find((c) => c.iso === '2026-12-03').start, true);
  assert.equal(flat.find((c) => c.iso === '2026-12-04').inRange, true);
  assert.equal(flat.find((c) => c.iso === '2026-12-05').end, true);
  assert.equal(flat.find((c) => c.iso === '2026-12-08').today, true);
  assert.equal(flat.find((c) => c.iso === '2026-11-29').inMonth, false);
  const next = p.renderMonth(2026, 12);
  assert.equal(next.title, 'January 2027');
  assert.equal(p.viewYear, 2027);
  assert.equal(p.renderMonth(2024, 1).weeks.flat().filter((c) => c.inMonth).length, 29);
});

test('setWeekStart reshapes the grid and rejects bad values', () => {
  const p = make();
  assert.equal(p.renderMonth(2026, 11).weeks[0][0].iso, '2026-11-29');
  assert.equal(p.setWeekStart(1), true);
  assert.equal(p.model.weeks[0][0].iso, '2026-11-30');
  assert.equal(p.setWeekStart(9), false);
  assert.equal(p.setWeekStart('x'), false);
  assert.equal(p.weekStart, 1);
});

test('clear and cancel reset the selection and notify listeners', () => {
  const seen = [];
  const p = make({ onChange: (range) => seen.push(range.iso) });
  p.selectDate('2026-12-01');
  p.selectDate('2026-12-04');
  p.clear();
  assert.equal(p.start, null);
  assert.equal(p.getSelectedRange().days, 0);
  assert.deepEqual(seen, [null, '2026-12-01/2026-12-04', null]);
  p.selectDate('2026-12-02');
  p.cancel();
  assert.equal(p.isPicking(), false);
});

test('moveFocus walks across months and stops at the bounds', () => {
  const p = make({ min: '2026-12-01', max: '2027-01-31' });
  assert.equal(p.moveFocus('2026-12-31', false), true);
  assert.equal(p.moveFocus('2027-01-01', false), true);
  assert.equal(p.viewMonth, 0);
  assert.equal(p.moveFocus('2027-02-01', false), false);
  assert.equal(p.moveFocus('2026-11-30', false), false);
  assert.equal(p.focusIso, '2027-01-01');
});

test('handleKey drives selection from the keyboard model', () => {
  const p = make();
  const press = (key, extra = {}) => p.handleKey({ key, shiftKey: false, preventDefault() {}, ...extra });
  press('ArrowRight');
  assert.equal(p.focusIso, '2026-12-09');
  press('Enter');
  assert.equal(p.start, '2026-12-09');
  press('ArrowDown');
  assert.equal(p.hover, '2026-12-16');
  press(' ');
  assert.equal(p.getSelectedRange().iso, '2026-12-09/2026-12-16');
  press('Escape');
  assert.equal(p.start, null);
  assert.equal(press('q'), false);
});

test('results are deterministic: same clock and config give identical item dates', () => {
  const a = buildConstraintOptions(PAGE_CONFIG, '2026-12-08');
  const b = buildConstraintOptions(PAGE_CONFIG, '2026-12-08');
  assert.deepEqual(a, b);
  const c = normalizeConstraints(a);
  const first = materializeItems(PAGE_CONFIG.items, '2026-12-08', c);
  const second = materializeItems(PAGE_CONFIG.items, '2026-12-08', c);
  assert.deepEqual(first, second);
  assert.equal(first.length, PAGE_CONFIG.items.length);
  const sorted = [...first].sort((x, y) => compareISO(x.date, y.date));
  assert.deepEqual(first.map((i) => i.date), sorted.map((i) => i.date));
});

test('demo items never sit on a closed day, and shift when the clock shifts', () => {
  for (const today of ['2026-12-08', '2027-02-28', '2024-02-29', '2026-07-04']) {
    const c = normalizeConstraints(buildConstraintOptions(PAGE_CONFIG, today));
    for (const item of materializeItems(PAGE_CONFIG.items, today, c)) {
      const reason = disabledReason(item.date, c);
      assert.ok(reason === null || reason === 'before-min' || reason === 'after-max', `${today}: ${item.title} on ${item.date} is ${reason}`);
    }
  }
  const c = normalizeConstraints(buildConstraintOptions(PAGE_CONFIG, '2026-12-08'));
  const a = materializeItems(PAGE_CONFIG.items, '2026-12-08', c)[0].date;
  const b = materializeItems(PAGE_CONFIG.items, '2026-12-09', normalizeConstraints(buildConstraintOptions(PAGE_CONFIG, '2026-12-09')))[0].date;
  assert.notEqual(a, b);
});

test('summarizeItems filters by inclusive range and handles empty input', () => {
  const items = [
    { date: '2026-12-01', value: 10 },
    { date: '2026-12-05', value: 5 },
    { date: '2026-12-09', value: 2 }
  ];
  assert.deepEqual(summarizeItems(items, { start: '2026-12-01', end: '2026-12-05' }), { items: items.slice(0, 2), count: 2, total: 15 });
  assert.equal(summarizeItems(items, { start: '2026-12-02', end: '2026-12-04' }).count, 0);
  assert.equal(summarizeItems(items, null).count, 0);
  assert.equal(summarizeItems([], { start: '2026-12-01', end: '2026-12-05' }).total, 0);
});

test('the shipped config resolves every preset to a usable range on the demo date', () => {
  const p = new CybersecuritySentinelDateRangePicker({
    clock: clockAt(2026, 12, 8),
    weekStart: PAGE_CONFIG.weekStart,
    presets: PAGE_CONFIG.presets,
    ...buildConstraintOptions(PAGE_CONFIG, '2026-12-08')
  });
  const keys = PAGE_CONFIG.presets.map((x) => x.key);
  assert.ok(keys.includes('last7') && keys.includes('last30') && keys.includes('thisQuarter'));
  for (const key of keys) {
    const r = p.applyPreset(key);
    if (r.ok) {
      const range = p.getSelectedRange();
      assert.ok(range.start <= range.end, key);
      assert.equal(disabledReason(range.start, p.constraints), null, key);
      assert.equal(disabledReason(range.end, p.constraints), null, key);
    } else {
      assert.ok(['empty', 'spans-disabled'].includes(r.reason), key);
    }
  }
});

test('formatLong is locale independent', () => {
  assert.equal(formatLong('2026-12-08'), 'Tue 8 Dec 2026');
  assert.equal(formatLong('2024-02-29'), 'Thu 29 Feb 2024');
});
