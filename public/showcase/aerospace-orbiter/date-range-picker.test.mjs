import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AerospaceOrbiterDateRangePicker as Picker,
  PRESETS,
  isLeapYear,
  daysInMonth,
  toIso,
  toDayNumber,
  fromDayNumber,
  addDays,
  addMonths,
  diffDays,
  weekdayOf,
  contactsOn,
  orbitsIn,
  ORBITS_PER_DAY,
  describeRange,
  formatLong
} from './date-range-picker.js';

const make = (opts = {}) => new Picker({ today: '2026-12-08', ...opts });

test('module imports in node without a DOM', () => {
  assert.equal(typeof document, 'undefined');
  assert.ok(PRESETS.length >= 3);
});

test('leap years follow the 4 / 100 / 400 rule', () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2100), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(2026), false);
  assert.equal(daysInMonth(2024, 1), 29);
  assert.equal(daysInMonth(2026, 1), 28);
  assert.equal(daysInMonth(2026, 3), 30);
});

test('toIso validates strings and reads Dates in UTC', () => {
  assert.equal(toIso('2026-02-28'), '2026-02-28');
  assert.equal(toIso('2026-02-29'), null);
  assert.equal(toIso('2024-02-29'), '2024-02-29');
  assert.equal(toIso('2026-13-01'), null);
  assert.equal(toIso('2026-1-1'), null);
  assert.equal(toIso(''), null);
  assert.equal(toIso(null), null);
  assert.equal(toIso(42), null);
  assert.equal(toIso(new Date('invalid')), null);
  assert.equal(toIso(new Date(Date.UTC(2026, 11, 31, 23, 59))), '2026-12-31');
});

test('day numbers round-trip and are timezone free', () => {
  assert.equal(toDayNumber('1970-01-01'), 0);
  assert.equal(toDayNumber('1970-01-02'), 1);
  assert.equal(toDayNumber('1969-12-31'), -1);
  for (const iso of ['2000-02-29', '2024-12-31', '2026-03-29', '2026-10-25', '1999-01-01', '2100-03-01']) {
    assert.equal(fromDayNumber(toDayNumber(iso)), iso);
  }
  // across a leap day
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2024-02-28', 2), '2024-03-01');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
});

test('weekday and day difference are correct', () => {
  assert.equal(weekdayOf('1970-01-01'), 4);
  assert.equal(weekdayOf('2026-12-08'), 2); // Tuesday
  assert.equal(weekdayOf('2024-02-29'), 4); // Thursday
  assert.equal(weekdayOf('1969-12-28'), 0); // Sunday, before the epoch
  assert.equal(diffDays('2026-12-01', '2026-12-08'), 7);
  assert.equal(diffDays('2024-02-28', '2024-03-01'), 2);
});

test('addMonths clamps the day to the target month', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(addMonths('2026-01-15', -2), '2025-11-15');
  assert.equal(addMonths('2026-03-31', -12), '2025-03-31');
});

test('renderMonth returns six rows of seven with the right weekday offset', () => {
  const m = make().renderMonth(2026, 11); // December 2026 starts on a Tuesday
  assert.equal(m.label, 'December 2026');
  assert.equal(m.weeks.length, 6);
  assert.ok(m.weeks.every((w) => w.length === 7));
  assert.equal(m.weeks[0][2].iso, '2026-12-01');
  assert.equal(m.weeks[0][2].inMonth, true);
  assert.equal(m.weeks[0][1].iso, '2026-11-30');
  assert.equal(m.weeks[0][1].inMonth, false);
  assert.equal(m.weekdays[0].name, 'Sunday');
  assert.equal(m.weeks.flat().filter((c) => c.inMonth).length, 31);
});

test('week start option shifts the grid and headers', () => {
  const m = make({ weekStart: 1 }).renderMonth(2026, 11);
  assert.equal(m.weekdays[0].name, 'Monday');
  assert.equal(m.weekdays[6].name, 'Sunday');
  assert.equal(m.weeks[0][1].iso, '2026-12-01');
  assert.equal(make({ weekStart: 8 }).weekStart, 1);
  assert.equal(make({ weekStart: -1 }).weekStart, 6);
  assert.equal(make({ weekStart: 'x' }).weekStart, 0);
});

test('a month that starts on the week start has no leading days', () => {
  const m = make({ weekStart: 0 }).renderMonth(2026, 1); // 1 Feb 2026 is a Sunday
  assert.equal(m.weeks[0][0].iso, '2026-02-01');
  assert.equal(m.weeks[0][0].inMonth, true);
  assert.equal(m.weeks.flat().filter((c) => c.inMonth).length, 28);
});

test('February in a leap year has 29 cells and out-of-range months normalise', () => {
  const p = make();
  assert.equal(p.renderMonth(2024, 1).weeks.flat().filter((c) => c.inMonth).length, 29);
  const wrapped = p.renderMonth(2026, 12);
  assert.equal(wrapped.label, 'January 2027');
  assert.equal(p.renderMonth(2026, -1).label, 'December 2025');
});

test('today is marked from the injected clock', () => {
  const m = make().renderMonth(2026, 11);
  const todays = m.weeks.flat().filter((c) => c.today);
  assert.equal(todays.length, 1);
  assert.equal(todays[0].iso, '2026-12-08');
  const fn = new Picker({ today: () => new Date(Date.UTC(2024, 1, 29)) });
  assert.equal(fn.today(), '2024-02-29');
  assert.equal(new Picker({ today: 'garbage' }).today().length, 10);
});

test('selectDate: first pick sets the start, second sets the end', () => {
  const p = make();
  assert.equal(p.phase, 'idle');
  const a = p.selectDate('2026-12-02');
  assert.deepEqual([a.ok, a.phase], [true, 'picking']);
  assert.equal(p.getSelectedRange().complete, false);
  const b = p.selectDate('2026-12-06');
  assert.deepEqual([b.ok, b.phase], [true, 'complete']);
  assert.deepEqual(p.getSelectedRange(), { start: '2026-12-02', end: '2026-12-06', complete: true, days: 5, iso: '2026-12-02/2026-12-06' });
});

test('selecting an earlier second date swaps start and end', () => {
  const p = make();
  p.selectDate('2026-12-06');
  p.selectDate('2026-12-02');
  const r = p.getSelectedRange();
  assert.equal(r.start, '2026-12-02');
  assert.equal(r.end, '2026-12-06');
});

test('clicking the same day twice gives a one day range', () => {
  const p = make();
  p.selectDate('2026-12-03');
  p.selectDate('2026-12-03');
  const r = p.getSelectedRange();
  assert.equal(r.days, 1);
  assert.equal(r.iso, '2026-12-03/2026-12-03');
});

test('a pick after a complete range starts a new range', () => {
  const p = make();
  p.selectDate('2026-12-01');
  p.selectDate('2026-12-05');
  const r = p.selectDate('2026-12-07');
  assert.equal(r.phase, 'picking');
  assert.equal(p.start, '2026-12-07');
  assert.equal(p.end, null);
});

test('day count is inclusive across month, year and leap boundaries', () => {
  const p = make({ max: '2030-01-01' });
  p.selectDate('2026-12-30');
  p.selectDate('2027-01-02');
  assert.equal(p.getSelectedRange().days, 4);
  p.selectDate('2024-02-28');
  p.selectDate('2024-03-01');
  assert.equal(p.getSelectedRange().days, 3);
  p.selectDate('2026-02-28');
  p.selectDate('2026-03-01');
  assert.equal(p.getSelectedRange().days, 2);
});

test('invalid dates and bad input are rejected without changing state', () => {
  const p = make();
  assert.equal(p.selectDate('nope').reason, 'invalid');
  assert.equal(p.selectDate(undefined).reason, 'invalid');
  assert.equal(p.selectDate('2026-02-30').reason, 'invalid');
  assert.equal(p.getSelectedRange(), null);
});

test('min, max and disabled dates cannot be selected', () => {
  const p = make({ min: '2026-12-01', max: '2026-12-20', disabled: ['2026-12-10', 'bad'] });
  assert.equal(p.selectDate('2026-11-30').reason, 'disabled');
  assert.equal(p.selectDate('2026-12-21').reason, 'disabled');
  assert.equal(p.selectDate('2026-12-10').reason, 'disabled');
  assert.equal(p.selectDate('2026-12-01').ok, true);
  assert.equal(p.selectDate('2026-12-20').ok, true);
  // a range may span a disabled day when both ends are enabled
  assert.equal(p.getSelectedRange().days, 20);
  assert.equal(p.isDisabled('2026-12-10'), true);
  assert.equal(p.isDisabled('nonsense'), true);
});

test('disabled can be a predicate and swapped min/max are repaired', () => {
  const p = make({ disabled: (iso) => weekdayOf(iso) === 0, min: '2026-12-31', max: '2026-12-01' });
  assert.equal(p.min, '2026-12-01');
  assert.equal(p.max, '2026-12-31');
  assert.equal(p.isDisabled('2026-12-06'), true); // Sunday
  assert.equal(p.isDisabled('2026-12-07'), false);
});

test('hover previews the range and never changes the selection', () => {
  const p = make();
  assert.equal(p.setHover('2026-12-05'), null); // nothing picked yet
  p.selectDate('2026-12-04');
  assert.deepEqual(p.setHover('2026-12-08'), { start: '2026-12-04', end: '2026-12-08' });
  assert.deepEqual(p.setHover('2026-12-01'), { start: '2026-12-01', end: '2026-12-04' });
  assert.equal(p.end, null);
  const mid = p.classify('2026-12-02');
  assert.equal(mid.inRange, true);
  assert.equal(mid.preview, true);
  p.setHover(null);
  assert.equal(p.previewRange(), null);
  p.selectDate('2026-12-06');
  assert.equal(p.setHover('2026-12-01'), null); // complete: no preview
});

test('renderMonth flags start, end and in-range cells', () => {
  const p = make();
  p.selectDate('2026-12-02');
  p.selectDate('2026-12-05');
  const cells = p.renderMonth(2026, 11).weeks.flat().filter((c) => c.inMonth);
  const by = (iso) => cells.find((c) => c.iso === iso);
  assert.equal(by('2026-12-02').start, true);
  assert.equal(by('2026-12-05').end, true);
  assert.equal(by('2026-12-03').inRange, true);
  assert.equal(by('2026-12-04').inRange, true);
  assert.equal(by('2026-12-06').inRange, false);
  assert.equal(cells.filter((c) => c.inRange || c.start || c.end).length, 4);
});

test('navigation moves months and respects min and max', () => {
  const p = make({ min: '2026-10-15', max: '2026-12-08' });
  assert.equal(p.canNavigate(1), false);
  assert.equal(p.navigate(1), false);
  assert.equal(p.navigate(-1), true);
  assert.equal(p.renderMonth().label, 'November 2026');
  assert.equal(p.navigate(-1), true);
  assert.equal(p.canNavigate(-1), false);
  assert.equal(p.renderMonth().label, 'October 2026');
  assert.equal(p.setView(Number.NaN, 0), false);
});

test('preset last 7 and last 30 days are inclusive of today', () => {
  const p = make();
  const r7 = p.applyPreset('last7');
  assert.deepEqual([r7.start, r7.end, r7.days], ['2026-12-02', '2026-12-08', 7]);
  const r30 = p.applyPreset('last30');
  assert.deepEqual([r30.start, r30.end, r30.days], ['2026-11-09', '2026-12-08', 30]);
  assert.equal(p.phase, 'complete');
});

test('preset this quarter, last quarter and year to date', () => {
  const p = make({ max: null });
  assert.deepEqual([p.applyPreset('thisQuarter').start, p.getSelectedRange().end], ['2026-10-01', '2026-12-31']);
  assert.deepEqual([p.applyPreset('lastQuarter').start, p.getSelectedRange().end], ['2026-07-01', '2026-09-30']);
  assert.deepEqual([p.applyPreset('yearToDate').start, p.getSelectedRange().end], ['2026-01-01', '2026-12-08']);
  const jan = new Picker({ today: '2027-02-10' });
  assert.deepEqual([jan.applyPreset('lastQuarter').start, jan.getSelectedRange().end], ['2026-10-01', '2026-12-31']);
});

test('preset this month and last month, including year rollover and leap February', () => {
  const p = make();
  assert.equal(p.applyPreset('lastMonth').start, '2026-11-01');
  assert.equal(p.getSelectedRange().end, '2026-11-30');
  const jan = new Picker({ today: '2026-01-15' });
  assert.equal(jan.applyPreset('lastMonth').start, '2025-12-01');
  const mar = new Picker({ today: '2024-03-10' });
  assert.equal(mar.applyPreset('lastMonth').end, '2024-02-29');
  assert.equal(mar.getSelectedRange().days, 29);
});

test('presets clamp to max, honour min and skip disabled ends', () => {
  const p = make({ max: '2026-12-08' });
  assert.equal(p.applyPreset('thisMonth').end, '2026-12-08');
  const q = make({ min: '2026-12-05', max: '2026-12-08' });
  assert.equal(q.applyPreset('last30').start, '2026-12-05');
  const d = make({ disabled: ['2026-12-08', '2026-12-07'] });
  assert.equal(d.applyPreset('last7').end, '2026-12-06');
  const none = make({ min: '2027-01-01', max: '2027-01-31' });
  assert.equal(none.applyPreset('last7'), null);
  assert.equal(make().applyPreset('unknown'), null);
});

test('applyPreset moves the visible month to the end of the range', () => {
  const p = make();
  p.setView(2020, 0);
  p.applyPreset('lastMonth');
  assert.equal(p.renderMonth().label, 'November 2026');
});

test('every advertised preset resolves to a valid range', () => {
  for (const { key } of PRESETS) {
    const r = make().applyPreset(key);
    assert.ok(r && r.days >= 1, key);
    assert.ok(toIso(r.start) && toIso(r.end), key);
  }
});

test('injectable clock changes presets deterministically', () => {
  let now = '2026-12-08';
  const p = new Picker({ today: () => now });
  assert.equal(p.applyPreset('last7').end, '2026-12-08');
  now = '2027-01-03';
  assert.equal(p.applyPreset('last7').end, '2027-01-03');
  assert.equal(p.getSelectedRange().start, '2026-12-28');
});

test('keyboard moves stay inside bounds and respect the week start', () => {
  const p = make({ min: '2026-01-01', max: '2026-12-08' });
  assert.equal(p.moveFocus('2026-12-08', 'ArrowRight'), '2026-12-08'); // clamped at max
  assert.equal(p.moveFocus('2026-12-08', 'ArrowLeft'), '2026-12-07');
  assert.equal(p.moveFocus('2026-12-08', 'ArrowUp'), '2026-12-01');
  assert.equal(p.moveFocus('2026-12-01', 'ArrowDown'), '2026-12-08');
  assert.equal(p.moveFocus('2026-12-08', 'Home'), '2026-12-06'); // Sunday start
  assert.equal(p.moveFocus('2026-12-02', 'End'), '2026-12-05');
  assert.equal(make({ weekStart: 1 }).moveFocus('2026-12-08', 'Home'), '2026-12-07');
  assert.equal(p.moveFocus('2026-03-31', 'PageDown'), '2026-04-30');
  assert.equal(p.moveFocus('2026-03-31', 'PageUp'), '2026-02-28');
  assert.equal(p.moveFocus('2026-03-31', 'PageDown', { shift: true }), '2026-12-08');
  assert.equal(p.moveFocus('2026-01-02', 'PageUp', { shift: true }), '2026-01-01');
  assert.equal(p.moveFocus('2026-06-10', 'x'), '2026-06-10');
  assert.equal(p.moveFocus('bad', 'ArrowLeft'), null);
});

test('clearSelection resets everything', () => {
  const p = make();
  p.selectDate('2026-12-01');
  p.setHover('2026-12-04');
  p.clearSelection();
  assert.equal(p.phase, 'idle');
  assert.equal(p.getSelectedRange(), null);
  assert.equal(p.previewRange(), null);
});

test('contact counts are deterministic, bounded and skip disabled days', () => {
  assert.equal(contactsOn('2026-12-02'), contactsOn('2026-12-02'));
  for (let i = 0; i < 400; i += 1) {
    const n = contactsOn(addDays('2026-01-01', i));
    assert.ok(Number.isInteger(n) && n >= 4 && n <= 9, String(n));
  }
  const p = make({ disabled: ['2026-12-03'] });
  p.selectDate('2026-12-02');
  assert.equal(p.countContacts(), 0); // incomplete
  p.selectDate('2026-12-04');
  assert.equal(p.countContacts(), contactsOn('2026-12-02') + contactsOn('2026-12-04'));
});

test('next 7 days preset runs forward from today and clamps to max', () => {
  const p = make();
  const r = p.applyPreset('next7');
  assert.deepEqual([r.start, r.end, r.days], ['2026-12-08', '2026-12-14', 7]);
  const capped = make({ max: '2026-12-10' });
  assert.equal(capped.applyPreset('next7').end, '2026-12-10');
  const closed = make({ disabled: ['2026-12-08'] });
  assert.equal(closed.applyPreset('next7').start, '2026-12-09');
  assert.ok(PRESETS.some((x) => x.key === 'next7'));
});

test('orbitsIn estimates revolutions for a window', () => {
  assert.equal(ORBITS_PER_DAY, 15.6);
  assert.equal(orbitsIn(1), 16);
  assert.equal(orbitsIn(10), 156);
  assert.equal(orbitsIn(0), 0);
  assert.equal(orbitsIn(-3), 0);
  assert.equal(orbitsIn('x'), 0);
});

test('describeRange covers each state', () => {
  assert.equal(describeRange(null), 'No window selected.');
  assert.match(describeRange({ start: '2026-12-02', end: null, complete: false }), /Choose the closing date/);
  const text = describeRange({ start: '2026-12-02', end: '2026-12-12', complete: true, days: 11 }, 64);
  assert.match(text, /11 days/);
  assert.match(text, /about 172 orbits/);
  assert.match(text, /64 ground contacts/);
  assert.match(describeRange({ start: '2026-12-02', end: '2026-12-02', complete: true, days: 1 }, 5), /1 day,/);
  assert.equal(formatLong('2026-12-08'), 'Tuesday, 8 December 2026');
});
