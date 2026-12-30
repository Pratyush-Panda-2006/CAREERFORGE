import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RenewableMicrogridCountdown,
  TIMEZONES,
  computeRemaining,
  describeForAnnouncement,
  formatInTimezone,
  getZoneOffsetMs,
  isValidTimezone,
  nextTickDelay,
  pad2,
  parseWallClock,
  shouldAnnounce,
  toWallClockInput,
  windowProgress,
  zonedWallClockToUtcMs
} from './countdown-timer.js';

const T0 = Date.UTC(2027, 0, 1, 0, 0, 0);

// A fake clock and scheduler so the engine is tested without waiting.
function harness(opts = {}) {
  const clock = { now: T0, timers: new Map(), nextId: 1 };
  const ticks = [];
  const completes = [];
  const cd = new RenewableMicrogridCountdown({
    timezone: opts.timezone || 'UTC',
    now: () => clock.now,
    setTimeout: (fn, ms) => { const id = clock.nextId++; clock.timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => clock.timers.delete(id),
    onTick: (rem) => ticks.push(rem),
    onComplete: (t) => completes.push(t)
  });
  // advance the clock by `ms` of real time, but fire the pending timer `lateBy` ms late
  clock.fire = (lateBy = 0) => {
    const [id, t] = [...clock.timers.entries()][0];
    clock.timers.delete(id);
    clock.now += t.ms + lateBy;
    t.fn();
    return t.ms;
  };
  return { clock, cd, ticks, completes };
}

test('computeRemaining splits days, hours, minutes and seconds', () => {
  const target = T0 + (2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000;
  const r = computeRemaining(target, T0);
  assert.deepEqual([r.days, r.hours, r.minutes, r.seconds], [2, 3, 4, 5]);
  assert.equal(r.expired, false);
  assert.equal(r.totalSeconds, 2 * 86400 + 3 * 3600 + 4 * 60 + 5);
});

test('computeRemaining rounds partial seconds up and hits zero exactly at the target', () => {
  assert.equal(computeRemaining(T0 + 1, T0).seconds, 1);
  assert.equal(computeRemaining(T0 + 999, T0).seconds, 1);
  assert.equal(computeRemaining(T0 + 1000, T0).seconds, 1);
  assert.equal(computeRemaining(T0 + 1001, T0).seconds, 2);
  const zero = computeRemaining(T0, T0);
  assert.equal(zero.expired, true);
  assert.equal(zero.totalSeconds, 0);
});

test('computeRemaining clamps past, NaN and missing targets to an expired zero state', () => {
  for (const bad of [T0 - 5000, NaN, undefined, null, Infinity, 'abc']) {
    const r = computeRemaining(bad, T0);
    assert.equal(r.expired, true, String(bad));
    assert.deepEqual([r.days, r.hours, r.minutes, r.seconds], [0, 0, 0, 0]);
  }
  assert.equal(computeRemaining(T0 + 1000, NaN).expired, true);
});

test('computeRemaining carries across minute, hour and day boundaries', () => {
  assert.deepEqual(
    (({ days, hours, minutes, seconds }) => [days, hours, minutes, seconds])(computeRemaining(T0 + 59 * 1000, T0)),
    [0, 0, 0, 59]
  );
  assert.deepEqual(
    (({ days, hours, minutes, seconds }) => [days, hours, minutes, seconds])(computeRemaining(T0 + 60 * 1000, T0)),
    [0, 0, 1, 0]
  );
  assert.deepEqual(
    (({ days, hours, minutes, seconds }) => [days, hours, minutes, seconds])(computeRemaining(T0 + 86400 * 1000, T0)),
    [1, 0, 0, 0]
  );
  assert.equal(computeRemaining(T0 + 400 * 86400 * 1000, T0).days, 400);
});

test('computeRemaining is deterministic', () => {
  assert.deepEqual(computeRemaining(T0 + 123456, T0), computeRemaining(T0 + 123456, T0));
});

test('nextTickDelay lands on the next displayed-second boundary', () => {
  assert.equal(nextTickDelay(T0 + 5000, T0), 1000);
  assert.equal(nextTickDelay(T0 + 5000, T0 + 250), 750);
  assert.equal(nextTickDelay(T0 + 5000, T0 + 999), 1);
  assert.equal(nextTickDelay(T0 + 5000, T0 + 5000), 0);
  assert.equal(nextTickDelay(T0 + 5000, T0 + 6000), 0);
  assert.equal(nextTickDelay(NaN, T0), 0);
});

test('pad2 pads and clamps', () => {
  assert.equal(pad2(0), '00');
  assert.equal(pad2(7), '07');
  assert.equal(pad2(59), '59');
  assert.equal(pad2(123), '123');
  assert.equal(pad2(-4), '00');
  assert.equal(pad2(5.9), '05');
});

test('isValidTimezone accepts IANA ids and rejects junk', () => {
  for (const z of TIMEZONES) assert.equal(isValidTimezone(z.id), true, z.id);
  for (const bad of ['', '   ', 'Mars/Olympus', 'not a zone', null, undefined, 42]) {
    assert.equal(isValidTimezone(bad), false, String(bad));
  }
});

test('getZoneOffsetMs returns known fixed and DST offsets', () => {
  const jan = Date.UTC(2027, 0, 15, 12);
  const jul = Date.UTC(2027, 6, 15, 12);
  assert.equal(getZoneOffsetMs(jan, 'UTC'), 0);
  assert.equal(getZoneOffsetMs(jan, 'Asia/Kolkata'), 5.5 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Asia/Dubai'), 4 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'America/Chicago'), -6 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'America/Chicago'), -5 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Europe/Madrid'), 3600000);
  assert.equal(getZoneOffsetMs(jul, 'Europe/Madrid'), 2 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'America/Phoenix'), -7 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'America/Phoenix'), -7 * 3600000); // no daylight saving
  assert.equal(getZoneOffsetMs(jan, 'Australia/Perth'), 8 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'Africa/Johannesburg'), 2 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Bad/Zone'), 0);
});

test('parseWallClock accepts valid text and rejects impossible dates', () => {
  assert.deepEqual(parseWallClock('2027-01-01T09:30'), { y: 2027, mo: 1, d: 1, h: 9, mi: 30, s: 0 });
  assert.deepEqual(parseWallClock('2027-01-01 09:30:15'), { y: 2027, mo: 1, d: 1, h: 9, mi: 30, s: 15 });
  assert.ok(parseWallClock('2028-02-29T00:00'));
  for (const bad of ['2027-02-29T10:00', '2027-13-01T10:00', '2027-04-31T10:00', '2027-01-01T24:00', '2027-01-01T10:60', 'tomorrow', '', '2027-01-01']) {
    assert.equal(parseWallClock(bad), null, bad);
  }
});

test('zonedWallClockToUtcMs converts wall-clock time of a zone to UTC', () => {
  assert.equal(zonedWallClockToUtcMs('2027-01-01T09:30', 'UTC'), Date.UTC(2027, 0, 1, 9, 30));
  assert.equal(zonedWallClockToUtcMs('2027-01-01T09:30', 'Asia/Kolkata'), Date.UTC(2027, 0, 1, 4, 0));
  assert.equal(zonedWallClockToUtcMs('2027-01-01T09:30', 'Asia/Dubai'), Date.UTC(2027, 0, 1, 5, 30));
  assert.equal(zonedWallClockToUtcMs('2027-01-01T09:30', 'Africa/Johannesburg'), Date.UTC(2027, 0, 1, 7, 30));
  assert.equal(zonedWallClockToUtcMs('2027-01-01T09:30', 'America/Chicago'), Date.UTC(2027, 0, 1, 15, 30));
  assert.equal(zonedWallClockToUtcMs('2027-07-01T09:30', 'America/Chicago'), Date.UTC(2027, 6, 1, 14, 30));
  assert.ok(Number.isNaN(zonedWallClockToUtcMs('nonsense', 'UTC')));
});

test('zonedWallClockToUtcMs handles the day the clocks change', () => {
  // Chicago springs forward on 2027-03-14: 01:30 is CST, 03:30 is CDT.
  assert.equal(zonedWallClockToUtcMs('2027-03-14T01:30', 'America/Chicago'), Date.UTC(2027, 2, 14, 7, 30));
  assert.equal(zonedWallClockToUtcMs('2027-03-14T03:30', 'America/Chicago'), Date.UTC(2027, 2, 14, 8, 30));
  // Clocks go back on 2027-11-07: 12:00 noon is plain CST.
  assert.equal(zonedWallClockToUtcMs('2027-11-07T12:00', 'America/Chicago'), Date.UTC(2027, 10, 7, 18, 0));
  // Phoenix never changes its clocks, so the same wall time is the same UTC time all year.
  assert.equal(zonedWallClockToUtcMs('2027-03-14T03:30', 'America/Phoenix'), Date.UTC(2027, 2, 14, 10, 30));
});

test('toWallClockInput round-trips with zonedWallClockToUtcMs', () => {
  for (const z of TIMEZONES) {
    const instant = Date.UTC(2027, 5, 20, 13, 45, 12);
    const text = toWallClockInput(instant, z.id);
    assert.match(text, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    assert.equal(zonedWallClockToUtcMs(text, z.id), instant, z.id);
  }
});

test('formatInTimezone shows the zone-local time and survives bad input', () => {
  const d = new Date(Date.UTC(2027, 0, 1, 4, 0, 0));
  const kolkata = formatInTimezone(d, 'Asia/Kolkata');
  assert.match(kolkata, /09:30:00/);
  assert.match(kolkata, /2027/);
  assert.match(formatInTimezone(d, 'UTC'), /04:00:00/);
  assert.match(formatInTimezone(d, 'America/Chicago'), /22:00:00/); // Dec 31, 22:00
  assert.match(formatInTimezone(d, 'Asia/Dubai'), /08:00:00/);
  assert.equal(formatInTimezone(d, 'Mars/Olympus'), formatInTimezone(d, 'UTC'));
  assert.equal(formatInTimezone(new Date('nope'), 'UTC'), 'Invalid date');
  assert.equal(formatInTimezone(d.getTime(), 'UTC'), formatInTimezone(d, 'UTC'));
});

test('describeForAnnouncement and shouldAnnounce keep the live region quiet', () => {
  assert.equal(describeForAnnouncement(computeRemaining(T0 + (86400 + 3600) * 1000, T0)), '1 day 1 hour until the grid event.');
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 125 * 1000, T0)), '2 minutes until the grid event.');
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 5000, T0)), '5 seconds until the grid event.');
  assert.equal(describeForAnnouncement(computeRemaining(T0, T0)), 'The grid event window is open.');

  let prev = null;
  let spoken = 0;
  for (let s = 3600; s >= 0; s -= 1) {
    const rem = computeRemaining(T0 + s * 1000, T0);
    if (shouldAnnounce(rem, prev)) spoken += 1;
    prev = rem;
  }
  // roughly one per minute for an hour, plus the last minute: far fewer than 3600
  assert.ok(spoken > 55 && spoken < 90, `spoken ${spoken}`);
});

test('start throws on invalid targets and never schedules a timer', () => {
  const { cd, clock } = harness();
  for (const bad of ['', '   ', 'garbage', '2027-02-30T10:00', null, undefined]) {
    assert.throws(() => cd.start(bad), RangeError, String(bad));
  }
  assert.equal(clock.timers.size, 0);
  assert.equal(cd.running, false);
});

test('start with an ISO string carrying an offset ignores the selected timezone', () => {
  const { cd } = harness({ timezone: 'Asia/Dubai' });
  const state = cd.start('2027-01-01T10:00:00Z');
  assert.equal(state.targetMs, Date.UTC(2027, 0, 1, 10));
  assert.equal(cd.start('2027-01-01T10:00:00+05:30').targetMs, Date.UTC(2027, 0, 1, 4, 30));
});

test('start with a bare wall-clock string uses the selected timezone', () => {
  const { cd } = harness({ timezone: 'Asia/Kolkata' });
  assert.equal(cd.start('2027-01-01T09:30').targetMs, Date.UTC(2027, 0, 1, 4, 0));
  cd.setTimezone('America/Chicago');
  assert.equal(cd.start('2027-01-01T09:30').targetMs, Date.UTC(2027, 0, 1, 15, 30));
  assert.throws(() => cd.setTimezone('Nowhere/Land'), RangeError);
  assert.equal(cd.timezone, 'America/Chicago');
});

test('ticking is drift compensated: a late timer does not push later ticks late', () => {
  const { cd, clock, ticks } = harness();
  cd.start(new Date(T0 + 10000).toISOString());
  assert.equal(ticks.length, 1);
  assert.equal(ticks[0].seconds, 10);
  // every timer fires 37 ms late; the next delay must shrink to compensate
  const delays = [];
  for (let i = 0; i < 5; i += 1) delays.push(clock.fire(37));
  assert.equal(delays[0], 1000);
  for (const d of delays.slice(1)) assert.equal(d, 963);
  // after five late ticks the displayed value still follows the real clock
  assert.equal(ticks[ticks.length - 1].seconds, computeRemaining(T0 + 10000, clock.now).seconds);
  assert.equal(clock.now - T0, 1037 + 4 * 1000);
});

test('the countdown completes exactly once and then stops scheduling', () => {
  const { cd, clock, ticks, completes } = harness();
  cd.start(new Date(T0 + 3000).toISOString());
  while (clock.timers.size) clock.fire(0);
  assert.equal(completes.length, 1);
  assert.equal(completes[0], T0 + 3000);
  assert.equal(ticks[ticks.length - 1].expired, true);
  assert.equal(cd.running, false);
  assert.equal(cd.completed, true);
  assert.deepEqual(ticks.map((t) => t.seconds), [3, 2, 1, 0]);
});

test('a very late timer jumps straight to the finish', () => {
  const { cd, clock, completes } = harness();
  cd.start(new Date(T0 + 60000).toISOString());
  clock.fire(120000); // tab slept two minutes past the target
  assert.equal(completes.length, 1);
  assert.equal(clock.timers.size, 0);
});

test('starting with a past target completes immediately', () => {
  const { cd, clock, ticks, completes } = harness();
  const state = cd.start(new Date(T0 - 5000).toISOString());
  assert.equal(completes.length, 1);
  assert.equal(ticks.length, 1);
  assert.equal(state.completed, true);
  assert.equal(state.remaining.expired, true);
  assert.equal(clock.timers.size, 0);
});

test('restarting replaces the old timer so no ticks leak', () => {
  const { cd, clock } = harness();
  cd.start(new Date(T0 + 60000).toISOString());
  cd.start(new Date(T0 + 90000).toISOString());
  assert.equal(clock.timers.size, 1);
  assert.equal(cd.getState().remaining.totalSeconds, 90);
});

test('reset and stop clear the timer and state', () => {
  const { cd, clock } = harness();
  cd.start(new Date(T0 + 60000).toISOString());
  cd.stop();
  assert.equal(clock.timers.size, 0);
  assert.equal(cd.running, false);
  cd.start(new Date(T0 + 60000).toISOString());
  cd.reset();
  assert.equal(clock.timers.size, 0);
  assert.equal(cd.targetMs, null);
  assert.equal(cd.getState().remaining, null);
  assert.equal(cd.tick(), null);
});

test('resync re-reads the clock after a long sleep and keeps a single timer', () => {
  const { cd, clock, ticks } = harness();
  cd.start(new Date(T0 + 600000).toISOString());
  clock.now += 300000; // tab was frozen for five minutes with no timer firing
  const rem = cd.resync();
  assert.equal(rem.minutes, 5);
  assert.equal(ticks.length, 2);
  assert.equal(clock.timers.size, 1);
  const idle = harness().cd;
  assert.equal(idle.resync(), null);
});

test('the class exposes computeRemaining and formatInTimezone as methods', () => {
  const { cd } = harness({ timezone: 'Asia/Dubai' });
  assert.equal(cd.computeRemaining(T0 + 5000, T0).seconds, 5);
  assert.match(cd.formatInTimezone(new Date(Date.UTC(2027, 0, 1, 5, 30))), /09:30:00/);
  assert.match(cd.formatInTimezone(new Date(Date.UTC(2027, 0, 1, 5, 30)), 'UTC'), /05:30:00/);
});

test('an unknown starting timezone falls back to UTC', () => {
  const cd = new RenewableMicrogridCountdown({ timezone: 'Not/AZone', now: () => T0 });
  assert.equal(cd.timezone, 'UTC');
});

test('windowProgress reports how much of the wait has passed, clamped to 0..1', () => {
  assert.equal(windowProgress(T0, T0 + 10000, T0), 0);
  assert.equal(windowProgress(T0, T0 + 10000, T0 + 2500), 0.25);
  assert.equal(windowProgress(T0, T0 + 10000, T0 + 10000), 1);
  assert.equal(windowProgress(T0, T0 + 10000, T0 + 99999), 1);
  assert.equal(windowProgress(T0, T0 + 10000, T0 - 500), 0);
  // an event at or before the arming moment is already reached
  assert.equal(windowProgress(T0, T0, T0), 1);
  assert.equal(windowProgress(T0, T0 - 5, T0), 1);
  assert.equal(windowProgress(NaN, T0, T0), 0);
  assert.equal(windowProgress(T0, undefined, T0), 0);
});

test('the grid event preset zones are unique and include Dubai', () => {
  assert.ok(TIMEZONES.some((z) => z.id === 'Asia/Dubai'));
  assert.equal(new Set(TIMEZONES.map((z) => z.id)).size, TIMEZONES.length);
});

test('a full run reaches zero once and fires the completion callback exactly once', () => {
  const { cd, clock, completes, ticks } = harness();
  cd.start(new Date(T0 + 3000).toISOString());
  while (clock.timers.size) clock.fire(0);
  assert.equal(completes.length, 1);
  assert.equal(completes[0], T0 + 3000);
  assert.equal(ticks[ticks.length - 1].expired, true);
  assert.equal(cd.completed, true);
  assert.equal(cd.running, false);
});
