import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DroneDeliverySkywayDateRangePicker as Picker,
  addMonthsClamped,
  countDays,
  foldMonth,
  formatLong,
  formatShort,
  fromDay,
  isLeapYear,
  monthLength,
  orderPair,
  parseDay,
  presetBounds,
  seededRandom,
  startOfWeek,
  toDay,
  toISO,
  weekdayHeads,
  weekdayOf
} from './date-range-picker.js';

const TODAY = '2026-12-08'; // a Tuesday
const make = (options = {}) => new Picker({ clock: () => TODAY, ...options });
const d = (iso) => parseDay(iso);

test('day numbers round-trip and are UTC based', () => {
  assert.equal(toDay(1970, 0, 1), 0);
  assert.equal(toISO(0), '1970-01-01');
  assert.equal(toISO(toDay(2026, 11, 8)), '2026-12-08');
  assert.deepEqual(fromDay(toDay(2024, 1, 29)), { year: 2024, month: 1, day: 29 });
  assert.equal(toISO(toDay(2026, 12, 1)), '2027-01-01'); // month overflow folds
  assert.equal(toISO(toDay(2026, 2, 0)), '2026-02-28'); // day 0 is the previous month end
});

test('weekday numbers match the calendar', () => {
  assert.equal(weekdayOf(d('1970-01-01')), 4); // Thursday
  assert.equal(weekdayOf(d('2026-12-08')), 2); // Tuesday
  assert.equal(weekdayOf(d('2024-02-29')), 4);
  assert.equal(weekdayOf(d('1969-12-28')), 0); // before the epoch, Sunday
});

test('leap years and month lengths', () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(1900), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(2026), false);
  assert.equal(monthLength(2024, 1), 29);
  assert.equal(monthLength(2026, 1), 28);
  assert.equal(monthLength(2026, 3), 30);
  assert.equal(monthLength(2026, 11), 31);
  assert.equal(monthLength(2026, 13), 28); // folds into February 2027
});

test('foldMonth wraps in both directions', () => {
  assert.deepEqual(foldMonth(2026, 12), { year: 2027, month: 0 });
  assert.deepEqual(foldMonth(2026, -1), { year: 2025, month: 11 });
  assert.deepEqual(foldMonth(2026, -13), { year: 2024, month: 11 });
  assert.deepEqual(foldMonth(2026, 5), { year: 2026, month: 5 });
});

test('parseDay accepts strict ISO strings, Dates, numbers and parts', () => {
  assert.equal(parseDay('2026-02-29'), null); // not a real day
  assert.equal(parseDay('2024-02-29') !== null, true);
  assert.equal(parseDay('26-1-1'), null);
  assert.equal(parseDay('2026-13-01'), null);
  assert.equal(parseDay(' 2026-12-08 '), d('2026-12-08'));
  assert.equal(parseDay(new Date(Date.UTC(2026, 11, 8, 23, 59))), d('2026-12-08'));
  assert.equal(parseDay(new Date('nope')), null);
  assert.equal(parseDay(12.5), null);
  assert.equal(parseDay(20000), 20000);
  assert.equal(parseDay({ year: 2026, month: 11, day: 8 }), d('2026-12-08'));
  assert.equal(parseDay({ year: 2026, month: 1, day: 30 }), null);
  assert.equal(parseDay(null), null);
  assert.equal(parseDay(undefined), null);
});

test('addMonthsClamped clamps to the end of shorter months', () => {
  assert.equal(toISO(addMonthsClamped(d('2026-01-31'), 1)), '2026-02-28');
  assert.equal(toISO(addMonthsClamped(d('2024-01-31'), 1)), '2024-02-29');
  assert.equal(toISO(addMonthsClamped(d('2026-03-31'), -1)), '2026-02-28');
  assert.equal(toISO(addMonthsClamped(d('2026-12-15'), 1)), '2027-01-15');
  assert.equal(toISO(addMonthsClamped(d('2026-12-15'), -12)), '2025-12-15');
});

test('countDays is inclusive and symmetric; orderPair swaps', () => {
  assert.equal(countDays(10, 10), 1);
  assert.equal(countDays(10, 16), 7);
  assert.equal(countDays(16, 10), 7);
  assert.deepEqual(orderPair(5, 9), { start: 5, end: 9, swapped: false });
  assert.deepEqual(orderPair(9, 5), { start: 5, end: 9, swapped: true });
  assert.deepEqual(orderPair(5, 5), { start: 5, end: 5, swapped: false });
});

test('startOfWeek honours the week start', () => {
  assert.equal(toISO(startOfWeek(d('2026-12-08'), 1)), '2026-12-07'); // Monday
  assert.equal(toISO(startOfWeek(d('2026-12-08'), 0)), '2026-12-06'); // Sunday
  assert.equal(toISO(startOfWeek(d('2026-12-07'), 1)), '2026-12-07');
  assert.equal(toISO(startOfWeek(d('2026-12-13'), 1)), '2026-12-07'); // Sunday belongs to the week before
});

test('formatting helpers and weekday headings', () => {
  assert.equal(formatShort(d('2026-12-08')), '8 Dec 2026');
  assert.equal(formatLong(d('2026-12-08')), 'Tuesday, 8 December 2026');
  assert.deepEqual(weekdayHeads(1).map((w) => w.short), ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
  assert.equal(weekdayHeads(0)[0].name, 'Sunday');
  assert.equal(weekdayHeads(1).length, 7);
});

test('presets are computed from the injected clock', () => {
  const t = d(TODAY);
  const iso = (key, ws) => {
    const b = presetBounds(key, t, ws);
    return `${toISO(b.start)}/${toISO(b.end)}`;
  };
  assert.equal(iso('last7'), '2026-12-02/2026-12-08');
  assert.equal(iso('last14'), '2026-11-25/2026-12-08');
  assert.equal(iso('last30'), '2026-11-09/2026-12-08');
  assert.equal(iso('last90'), '2026-09-10/2026-12-08');
  assert.equal(iso('next7'), '2026-12-08/2026-12-14');
  assert.equal(iso('next14'), '2026-12-08/2026-12-21');
  assert.equal(iso('next30'), '2026-12-08/2027-01-06');
  assert.equal(iso('thisWeek', 1), '2026-12-07/2026-12-13');
  assert.equal(iso('thisWeek', 0), '2026-12-06/2026-12-12');
  assert.equal(iso('thisMonth'), '2026-12-01/2026-12-31');
  assert.equal(iso('lastMonth'), '2026-11-01/2026-11-30');
  assert.equal(iso('thisQuarter'), '2026-10-01/2026-12-31');
  assert.equal(iso('lastQuarter'), '2026-07-01/2026-09-30');
  assert.equal(iso('yearToDate'), '2026-01-01/2026-12-08');
  assert.equal(presetBounds('nope', t), null);
});

test('presets cross year and leap-day boundaries', () => {
  const jan = presetBounds('lastMonth', d('2026-01-15'));
  assert.equal(`${toISO(jan.start)}/${toISO(jan.end)}`, '2025-12-01/2025-12-31');
  const q1 = presetBounds('lastQuarter', d('2026-02-10'));
  assert.equal(`${toISO(q1.start)}/${toISO(q1.end)}`, '2025-10-01/2025-12-31');
  const feb = presetBounds('thisMonth', d('2024-02-10'));
  assert.equal(toISO(feb.end), '2024-02-29');
  assert.equal(toISO(presetBounds('last30', d('2024-03-01')).start), '2024-02-01'); // 29 Feb exists
  assert.equal(toISO(presetBounds('last30', d('2023-03-01')).start), '2023-01-31'); // no 29 Feb
});

test('renderMonth: six rows, weekday offset and week start', () => {
  const p = make({ weekStart: 1 });
  const m = p.renderMonth(2026, 11); // 1 Dec 2026 is a Tuesday
  assert.equal(m.title, 'December 2026');
  assert.equal(m.weeks.length, 6);
  assert.ok(m.weeks.every((row) => row.length === 7));
  assert.equal(m.weeks[0][0].iso, '2026-11-30'); // Monday before
  assert.equal(m.weeks[0][0].inMonth, false);
  assert.equal(m.weeks[0][1].iso, '2026-12-01');
  assert.equal(m.weeks[0][1].inMonth, true);
  assert.equal(m.weekdays[0].name, 'Monday');
  const sun = make({ weekStart: 0 }).renderMonth(2026, 11);
  assert.equal(sun.weeks[0][0].iso, '2026-11-29');
  assert.equal(sun.weekdays[0].name, 'Sunday');
});

test('renderMonth marks today, folds months and leaves the view alone', () => {
  const p = make();
  const before = { ...p.view };
  const m = p.renderMonth(2026, 12); // folds to January 2027
  assert.equal(m.title, 'January 2027');
  assert.deepEqual(p.view, before);
  const today = p.renderMonth(2026, 11).weeks.flat().filter((c) => c.today);
  assert.equal(today.length, 1);
  assert.equal(today[0].iso, TODAY);
  const feb = p.renderMonth(2024, 1).weeks.flat().filter((c) => c.inMonth);
  assert.equal(feb.length, 29);
});

test('every month fits in six rows for several years', () => {
  const p = make();
  for (let y = 2023; y <= 2028; y += 1) {
    for (let m = 0; m < 12; m += 1) {
      for (const ws of [0, 1, 6]) {
        p.setWeekStart(ws);
        const cells = p.renderMonth(y, m).weeks.flat().filter((c) => c.inMonth);
        assert.equal(cells.length, monthLength(y, m));
      }
    }
  }
});

test('state machine: anchor, complete, start over', () => {
  const p = make();
  assert.equal(p.stage, 'empty');
  assert.equal(p.getSelectedRange().complete, false);
  const a = p.selectDate('2026-12-03');
  assert.equal(a.status, 'anchor');
  assert.equal(p.stage, 'anchored');
  assert.equal(p.getSelectedRange().end, null);
  const b = p.selectDate('2026-12-10');
  assert.equal(b.status, 'complete');
  assert.equal(b.swapped, false);
  assert.deepEqual(p.getSelectedRange(), {
    start: '2026-12-03', end: '2026-12-10', days: 8, interval: '2026-12-03/2026-12-10', complete: true, stage: 'complete'
  });
  const c = p.selectDate('2026-12-20');
  assert.equal(c.status, 'anchor');
  assert.equal(p.getSelectedRange().complete, false);
  assert.equal(p.start, d('2026-12-20'));
  assert.equal(p.end, null);
});

test('second pick before the first swaps the ends', () => {
  const p = make();
  p.selectDate('2026-12-10');
  const r = p.selectDate('2026-12-03');
  assert.equal(r.swapped, true);
  assert.equal(r.range.start, '2026-12-03');
  assert.equal(r.range.end, '2026-12-10');
});

test('same day twice gives a one day range', () => {
  const p = make();
  p.selectDate('2026-12-03');
  const r = p.selectDate('2026-12-03');
  assert.equal(r.range.days, 1);
  assert.equal(r.range.interval, '2026-12-03/2026-12-03');
  assert.match(p.describe(), /1 day\.$/);
  const cells = p.renderMonth(2026, 11).weeks.flat().filter((c) => c.edge);
  assert.deepEqual(cells.map((c) => c.edge), ['single']);
});

test('hover previews a range but never commits it', () => {
  const p = make();
  assert.equal(p.hoverDate('2026-12-10'), null); // nothing anchored yet
  p.selectDate('2026-12-05');
  p.hoverDate('2026-12-09');
  let cells = p.renderMonth(2026, 11).weeks.flat();
  assert.equal(cells.filter((c) => c.inRange).length, 5);
  assert.equal(cells.filter((c) => c.inRange && c.preview).length, 5);
  assert.equal(p.getSelectedRange().complete, false);
  p.hoverDate('2026-12-02'); // hovering earlier previews the swapped range
  cells = p.renderMonth(2026, 11).weeks.flat();
  assert.deepEqual(cells.filter((c) => c.edge).map((c) => c.iso), ['2026-12-02', '2026-12-05']);
  p.hoverDate(null);
  assert.equal(p.renderMonth(2026, 11).weeks.flat().filter((c) => c.inRange).length, 1);
});

test('hover over an unavailable day is ignored in the preview', () => {
  const p = make({ blockedDates: ['2026-12-09'] });
  p.selectDate('2026-12-05');
  p.hoverDate('2026-12-09');
  assert.equal(p.renderMonth(2026, 11).weeks.flat().filter((c) => c.inRange).length, 1);
});

test('selection survives repeated hover and render cycles (click handling model)', () => {
  const p = make();
  p.selectDate('2026-12-02');
  for (let i = 0; i < 25; i += 1) {
    p.hoverDate(`2026-12-${String(3 + (i % 10)).padStart(2, '0')}`);
    p.renderMonth(2026, 11);
  }
  const r = p.selectDate('2026-12-12');
  assert.equal(r.status, 'complete');
  assert.equal(r.range.interval, '2026-12-02/2026-12-12');
});

test('selectDate rejects invalid, out of bounds and blocked days without changing state', () => {
  const p = make({ min: '2026-12-01', max: '2026-12-31', blockedDates: ['2026-12-25'], blockedWeekdays: [0] });
  p.selectDate('2026-12-03');
  const before = p.getSelectedRange();
  for (const bad of ['nonsense', '2026-02-30', '2026-11-30', '2027-01-01', '2026-12-25', '2026-12-13']) {
    const r = p.selectDate(bad);
    assert.equal(r.ok, false, bad);
    assert.equal(r.status, 'rejected');
    assert.deepEqual(p.getSelectedRange(), before);
  }
  assert.match(p.selectDate('2026-12-25').message, /25 Dec 2026 is not available/);
  assert.match(p.selectDate('2027-01-01').message, /outside the available dates/);
});

test('a range may span blocked days and reports how many', () => {
  const p = make({ blockedDates: ['2026-12-05'], blockedWeekdays: [0] });
  p.selectDate('2026-12-03');
  p.selectDate('2026-12-10');
  assert.equal(p.getSelectedRange().days, 8);
  assert.equal(p.blockedInside(), 2); // the 5th and Sunday the 6th
  assert.equal(make().blockedInside(), 0);
});

test('min and max clamp presets and keyboard targets', () => {
  const p = make({ min: '2026-12-05', max: '2026-12-20' });
  assert.equal(p.applyPreset('last7').range.start, '2026-12-05');
  assert.equal(p.applyPreset('last30').range.start, '2026-12-05');
  assert.equal(p.applyPreset('thisMonth').range.end, '2026-12-20');
  assert.equal(toISO(p.nextFocus('2026-12-05', 'ArrowLeft')), '2026-12-05');
  assert.equal(toISO(p.nextFocus('2026-12-20', 'ArrowRight')), '2026-12-20');
  assert.equal(toISO(p.nextFocus('2026-12-10', 'PageDown')), '2026-12-20');
});

test('presets snap inwards past blocked ends and refuse when nothing is left', () => {
  const p = make({ blockedWeekdays: [0] });
  const r = p.applyPreset('thisWeek'); // Monday 7 to Sunday 13, Sunday is blocked
  assert.equal(r.range.start, '2026-12-07');
  assert.equal(r.range.end, '2026-12-12');
  const q = make({ blockedDates: ['2026-12-08'], min: '2026-12-08', max: '2026-12-08' });
  const none = q.applyPreset('last7');
  assert.equal(none.ok, false);
  assert.match(none.message, /no days that can be picked/);
  assert.equal(q.applyPreset('bogus').ok, false);
});

test('applyPreset commits a complete range, moves the view and flags the active preset', () => {
  const p = make({ presets: ['last7', 'last30', 'thisQuarter'] });
  assert.equal(p.activePreset(), null);
  const r = p.applyPreset('last30');
  assert.equal(r.ok, true);
  assert.equal(r.status, 'preset');
  assert.deepEqual(p.view, { year: 2026, month: 10 });
  assert.equal(p.activePreset(), 'last30');
  assert.equal(p.getSelectedRange().days, 30);
  p.selectDate('2026-12-01'); // a manual pick drops the preset
  assert.equal(p.activePreset(), null);
  p.applyPreset('thisQuarter');
  assert.equal(p.getSelectedRange().interval, '2026-10-01/2026-12-31');
  assert.equal(p.activePreset(), 'thisQuarter');
});

test('presets follow a changing clock', () => {
  let now = '2026-12-08';
  const p = new Picker({ clock: () => now });
  assert.equal(p.applyPreset('thisMonth').range.interval, '2026-12-01/2026-12-31');
  now = '2024-02-10';
  assert.equal(p.applyPreset('thisMonth').range.interval, '2024-02-01/2024-02-29');
  assert.equal(p.today(), d('2024-02-10'));
});

test('clock may return a Date and bad clocks throw', () => {
  const p = new Picker({ clock: () => new Date(Date.UTC(2026, 11, 8)) });
  assert.equal(toISO(p.today()), TODAY);
  assert.throws(() => new Picker({ clock: () => 'tomorrow' }), TypeError);
});

test('clear returns to the empty stage', () => {
  const p = make();
  p.applyPreset('last7');
  p.clear();
  assert.equal(p.stage, 'empty');
  assert.equal(p.getSelectedRange().interval, null);
  assert.equal(p.describe(), 'No dates selected.');
  assert.equal(p.notice, 'No dates selected.');
});

test('describe reads naturally in every stage', () => {
  const p = make();
  assert.equal(p.describe(), 'No dates selected.');
  p.selectDate('2026-12-03');
  assert.equal(p.describe(), 'Starting Thursday, 3 December 2026. Pick the last day.');
  p.selectDate('2026-12-04');
  assert.equal(p.describe(), 'Thursday, 3 December 2026 to Friday, 4 December 2026, 2 days.');
});

test('month navigation respects min and max', () => {
  const p = make({ min: '2026-11-15', max: '2027-01-10' });
  assert.equal(p.canShift(-1), true); // November still holds days from the 15th
  assert.equal(p.canShift(-2), false);
  assert.equal(p.canShift(1), true);
  assert.equal(p.canShift(2), false);
  assert.equal(p.shift(1), true);
  assert.deepEqual(p.view, { year: 2027, month: 0 });
  assert.equal(p.shift(1), false);
  assert.deepEqual(p.view, { year: 2027, month: 0 });
  assert.equal(p.canShift(1, 2), false);
  assert.equal(p.canShift(-1, 2), true);
  const free = make();
  assert.equal(free.canShift(-500), true);
});

test('keyboard navigation map', () => {
  const p = make({ weekStart: 1 });
  const go = (from, key, shift) => toISO(p.nextFocus(from, key, shift));
  assert.equal(go('2026-12-08', 'ArrowLeft'), '2026-12-07');
  assert.equal(go('2026-12-08', 'ArrowRight'), '2026-12-09');
  assert.equal(go('2026-12-08', 'ArrowUp'), '2026-12-01');
  assert.equal(go('2026-12-08', 'ArrowDown'), '2026-12-15');
  assert.equal(go('2026-12-08', 'Home'), '2026-12-07'); // Monday
  assert.equal(go('2026-12-08', 'End'), '2026-12-13'); // Sunday
  assert.equal(go('2026-12-31', 'ArrowRight'), '2027-01-01');
  assert.equal(go('2026-01-31', 'PageDown'), '2026-02-28');
  assert.equal(go('2026-12-08', 'PageUp'), '2026-11-08');
  assert.equal(go('2026-12-08', 'PageDown', true), '2027-12-08');
  assert.equal(go('2026-12-08', 'PageUp', true), '2025-12-08');
  assert.equal(p.nextFocus('2026-12-08', 'x'), null);
  assert.equal(p.nextFocus('bad', 'ArrowLeft'), null);
  p.setWeekStart(0);
  assert.equal(go('2026-12-08', 'Home'), '2026-12-06');
  assert.equal(go('2026-12-08', 'End'), '2026-12-12');
});

test('setWeekStart normalises odd values', () => {
  const p = make();
  p.setWeekStart(8);
  assert.equal(p.weekStart, 1);
  p.setWeekStart(-1);
  assert.equal(p.weekStart, 6);
  p.setWeekStart('abc');
  assert.equal(p.weekStart, 0);
});

test('seededRandom is deterministic and stays in [0, 1)', () => {
  const a = seededRandom(42);
  const b = seededRandom(42);
  const seq = Array.from({ length: 50 }, () => a());
  assert.deepEqual(seq, Array.from({ length: 50 }, () => b()));
  assert.ok(seq.every((n) => n >= 0 && n < 1));
  assert.notDeepEqual(seq.slice(0, 5), Array.from({ length: 5 }, seededRandom(43)));
});

/* ---- SKYWAY-EXPRESS flight windows ---- */
import {
  WIND, DELIVERIES_PER_DAY, DELIVERIES_PER_BATTERY, WINDOW_SPAN, CLOSURE_OFFSETS,
  closureDays, buildAirSchedule, planFlights, PAGE_OPTIONS
} from './date-range-picker.js';

test('closure days are offsets from today', () => {
  const today = d(TODAY);
  const days = closureDays(today);
  assert.equal(days.length, CLOSURE_OFFSETS.length);
  assert.equal(toISO(days.find((c) => c.reason === 'City marathon').day), '2026-12-11');
  assert.equal(new Set(days.map((c) => c.day)).size, days.length);
});

test('air schedule spans the window, is deterministic and carries the closures', () => {
  const today = d(TODAY);
  const a = buildAirSchedule(today);
  const b = buildAirSchedule(today);
  assert.equal(a.size, WINDOW_SPAN.back + WINDOW_SPAN.ahead + 1);
  assert.deepEqual([...a.values()], [...b.values()]);
  assert.ok([...a.values()].every((e) => e.wind in WIND));
  const shut = [...a.values()].filter((e) => e.closedFor);
  assert.equal(shut.length, CLOSURE_OFFSETS.length);
  assert.equal(a.get(today + 3).closedFor, 'City marathon');
  assert.equal(a.get(today).closedFor, null);
});

test('closed airspace days cannot be chosen but can be flown over', () => {
  const today = d(TODAY);
  const p = make({ ...PAGE_OPTIONS, blockedDates: closureDays(today).map((c) => c.day) });
  const marathon = toISO(today + 3);
  const r = p.selectDate(marathon);
  assert.equal(r.ok, false);
  assert.equal(p.stage, 'empty');
  p.selectDate(toISO(today + 1));
  const done = p.selectDate(toISO(today + 6));
  assert.equal(done.ok, true);
  assert.equal(p.blockedInside(), 1);
});

test('planFlights counts open days, volume and battery packs', () => {
  const today = d(TODAY);
  const schedule = buildAirSchedule(today);
  const plan = planFlights(schedule, today - 6, today);
  assert.equal(plan.days, 7);
  assert.equal(plan.openDays + plan.closedDays, 7);
  assert.equal(plan.strip.length, 7);
  assert.equal(plan.batteries, Math.ceil(plan.deliveries / DELIVERIES_PER_BATTERY));
  let expected = 0;
  for (let day = today - 6; day <= today; day += 1) {
    const e = schedule.get(day);
    if (!e.closedFor) expected += Math.round(DELIVERIES_PER_DAY * WIND[e.wind].factor);
  }
  assert.equal(plan.deliveries, expected);
});

test('planFlights skips closed days and reports the busiest open day', () => {
  const today = d(TODAY);
  const schedule = buildAirSchedule(today);
  const plan = planFlights(schedule, today + 3, today + 3); // the marathon
  assert.equal(plan.openDays, 0);
  assert.equal(plan.closedDays, 1);
  assert.equal(plan.deliveries, 0);
  assert.equal(plan.best, null);
  assert.equal(plan.closures[0].closedFor, 'City marathon');
  const quarter = planFlights(schedule, d('2026-10-01'), d('2026-12-31'));
  assert.equal(quarter.days, 92);
  assert.ok(quarter.best.deliveries <= DELIVERIES_PER_DAY);
  assert.equal(quarter.windy + quarter.gusty + quarter.closedDays <= quarter.days, true);
});

test('planFlights marks days outside the schedule as unknown', () => {
  const today = d(TODAY);
  const schedule = buildAirSchedule(today);
  const plan = planFlights(schedule, today + WINDOW_SPAN.ahead - 1, today + WINDOW_SPAN.ahead + 2);
  assert.deepEqual(plan.strip.map((s) => s.status).slice(-2), ['unknown', 'unknown']);
  assert.equal(plan.days, 4);
  assert.equal(planFlights(new Map(), 10, 12).deliveries, 0);
});

test('page options offer the issue presets and Monday weeks', () => {
  assert.equal(PAGE_OPTIONS.weekStart, 1);
  for (const k of ['last7', 'last30', 'thisQuarter']) assert.ok(PAGE_OPTIONS.presets.includes(k));
  const today = d(TODAY);
  const p = make({
    ...PAGE_OPTIONS,
    min: today - WINDOW_SPAN.back,
    max: today + WINDOW_SPAN.ahead,
    blockedDates: closureDays(today).map((c) => c.day)
  });
  for (const k of PAGE_OPTIONS.presets) assert.equal(p.applyPreset(k).ok, true, k);
  // this quarter stays inside the 90 day window around the clock
  assert.equal(p.applyPreset('thisQuarter').range.interval, '2026-10-01/2026-12-31');
});

test('a preset whose end lands on a closure snaps inwards', () => {
  const today = d(TODAY);
  const p = make({ blockedDates: [today + 6] }); // next7 would end on the closed day
  const r = p.applyPreset('next7');
  assert.equal(r.range.end, toISO(today + 5));
});

