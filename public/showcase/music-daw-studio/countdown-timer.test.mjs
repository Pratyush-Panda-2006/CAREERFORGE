import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MusicDawStudioCountdown,
  PAGE_CONFIG,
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
  zonedWallClockToUtcMs
} from './countdown-timer.js';

const T0 = Date.UTC(2027, 2, 5, 20, 0, 0);
const parts = (r) => [r.days, r.hours, r.minutes, r.seconds];

// Fake clock and scheduler, so the engine is tested without waiting.
function harness(opts = {}) {
  const clock = { now: T0, timers: new Map(), nextId: 1 };
  const ticks = [];
  const completes = [];
  const cd = new MusicDawStudioCountdown({
    timezone: opts.timezone || 'UTC',
    now: () => clock.now,
    setTimeout: (fn, ms) => { const id = clock.nextId++; clock.timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => clock.timers.delete(id),
    onTick: (rem) => ticks.push(rem),
    onComplete: (t) => completes.push(t)
  });
  // Move the clock past the pending timer, firing it lateBy ms late.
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
  const r = computeRemaining(T0 + (3 * 86400 + 7 * 3600 + 21 * 60 + 9) * 1000, T0);
  assert.deepEqual(parts(r), [3, 7, 21, 9]);
  assert.equal(r.expired, false);
  assert.equal(r.totalSeconds, 3 * 86400 + 7 * 3600 + 21 * 60 + 9);
});

test('computeRemaining rounds partial seconds up and reaches zero exactly at the target', () => {
  assert.equal(computeRemaining(T0 + 1, T0).seconds, 1);
  assert.equal(computeRemaining(T0 + 999, T0).seconds, 1);
  assert.equal(computeRemaining(T0 + 1000, T0).seconds, 1);
  assert.equal(computeRemaining(T0 + 1001, T0).seconds, 2);
  const zero = computeRemaining(T0, T0);
  assert.equal(zero.expired, true);
  assert.equal(zero.totalMs, 0);
});

test('computeRemaining clamps past, NaN and missing targets to an expired zero state', () => {
  for (const bad of [T0 - 1, T0 - 86400000, NaN, undefined, null, Infinity, -Infinity, 'abc']) {
    const r = computeRemaining(bad, T0);
    assert.equal(r.expired, true, String(bad));
    assert.deepEqual(parts(r), [0, 0, 0, 0]);
  }
  assert.equal(computeRemaining(T0 + 1000, NaN).expired, true);
});

test('computeRemaining carries over minute, hour and day boundaries', () => {
  assert.deepEqual(parts(computeRemaining(T0 + 59000, T0)), [0, 0, 0, 59]);
  assert.deepEqual(parts(computeRemaining(T0 + 60000, T0)), [0, 0, 1, 0]);
  assert.deepEqual(parts(computeRemaining(T0 + 3599000, T0)), [0, 0, 59, 59]);
  assert.deepEqual(parts(computeRemaining(T0 + 3600000, T0)), [0, 1, 0, 0]);
  assert.deepEqual(parts(computeRemaining(T0 + 86399000, T0)), [0, 23, 59, 59]);
  assert.deepEqual(parts(computeRemaining(T0 + 86400000, T0)), [1, 0, 0, 0]);
  assert.equal(computeRemaining(T0 + 500 * 86400000, T0).days, 500);
});

test('computeRemaining is deterministic and pure', () => {
  const a = computeRemaining(T0 + 987654, T0);
  const b = computeRemaining(T0 + 987654, T0);
  assert.deepEqual(a, b);
  assert.equal(a.totalMs, 987654);
});

test('nextTickDelay lands on the next displayed-second boundary', () => {
  assert.equal(nextTickDelay(T0 + 8000, T0), 1000);
  assert.equal(nextTickDelay(T0 + 8000, T0 + 400), 600);
  assert.equal(nextTickDelay(T0 + 8000, T0 + 999), 1);
  assert.equal(nextTickDelay(T0 + 8000, T0 + 8000), 0);
  assert.equal(nextTickDelay(T0 + 8000, T0 + 9000), 0);
  assert.equal(nextTickDelay(NaN, T0), 0);
});

test('pad2 pads, truncates and clamps', () => {
  assert.equal(pad2(0), '00');
  assert.equal(pad2(4), '04');
  assert.equal(pad2(59), '59');
  assert.equal(pad2(365), '365');
  assert.equal(pad2(-9), '00');
  assert.equal(pad2(8.7), '08');
});

test('isValidTimezone accepts every listed zone and rejects junk', () => {
  for (const z of TIMEZONES) assert.equal(isValidTimezone(z.id), true, z.id);
  assert.equal(isValidTimezone(PAGE_CONFIG.defaultTimezone), true);
  for (const bad of ['', '  ', 'Mars/Olympus', 'not a zone', null, undefined, 7, {}]) {
    assert.equal(isValidTimezone(bad), false, String(bad));
  }
});

test('the timezone list has unique ids and labels', () => {
  assert.equal(new Set(TIMEZONES.map((z) => z.id)).size, TIMEZONES.length);
  assert.equal(new Set(TIMEZONES.map((z) => z.label)).size, TIMEZONES.length);
});

test('quick studio events are positive and have unique ids', () => {
  const ids = PAGE_CONFIG.quickEvents.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const q of PAGE_CONFIG.quickEvents) assert.ok(q.offsetMs > 0, q.id);
});

test('getZoneOffsetMs returns known fixed and DST offsets', () => {
  const jan = Date.UTC(2027, 0, 20, 12);
  const jul = Date.UTC(2027, 6, 20, 12);
  assert.equal(getZoneOffsetMs(jan, 'UTC'), 0);
  assert.equal(getZoneOffsetMs(jan, 'Asia/Kolkata'), 5.5 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Asia/Seoul'), 9 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'America/Los_Angeles'), -8 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'America/Los_Angeles'), -7 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'America/Chicago'), -6 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'Europe/Berlin'), 2 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Australia/Sydney'), 11 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'Australia/Sydney'), 10 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Bad/Zone'), 0);
});

test('parseWallClock accepts real dates and rejects impossible ones', () => {
  assert.deepEqual(parseWallClock('2027-03-05T20:15'), { y: 2027, mo: 3, d: 5, h: 20, mi: 15, s: 0 });
  assert.deepEqual(parseWallClock('2027-03-05 20:15:42'), { y: 2027, mo: 3, d: 5, h: 20, mi: 15, s: 42 });
  assert.ok(parseWallClock('2028-02-29T00:00'));
  for (const bad of ['2027-02-29T10:00', '2027-00-10T10:00', '2027-13-01T10:00', '2027-06-31T10:00', '2027-01-01T24:00', '2027-01-01T10:60', '2027-01-01T10:00:61', 'friday', '', '2027-01-01']) {
    assert.equal(parseWallClock(bad), null, bad);
  }
});

test('zonedWallClockToUtcMs converts a zone wall clock to UTC', () => {
  assert.equal(zonedWallClockToUtcMs('2027-03-05T20:15', 'UTC'), Date.UTC(2027, 2, 5, 20, 15));
  assert.equal(zonedWallClockToUtcMs('2027-01-10T18:00', 'Asia/Kolkata'), Date.UTC(2027, 0, 10, 12, 30));
  assert.equal(zonedWallClockToUtcMs('2027-01-10T18:00', 'Asia/Seoul'), Date.UTC(2027, 0, 10, 9, 0));
  assert.equal(zonedWallClockToUtcMs('2027-01-10T18:00', 'America/Los_Angeles'), Date.UTC(2027, 0, 11, 2, 0));
  assert.equal(zonedWallClockToUtcMs('2027-07-10T18:00', 'Europe/London'), Date.UTC(2027, 6, 10, 17, 0));
  assert.ok(Number.isNaN(zonedWallClockToUtcMs('whenever', 'UTC')));
});

test('zonedWallClockToUtcMs handles the days the clocks change', () => {
  // London springs forward on 2027-03-28: 00:30 is GMT, 02:30 is BST.
  assert.equal(zonedWallClockToUtcMs('2027-03-28T00:30', 'Europe/London'), Date.UTC(2027, 2, 28, 0, 30));
  assert.equal(zonedWallClockToUtcMs('2027-03-28T02:30', 'Europe/London'), Date.UTC(2027, 2, 28, 1, 30));
  // Clocks go back on 2027-10-31: noon is plain GMT.
  assert.equal(zonedWallClockToUtcMs('2027-10-31T12:00', 'Europe/London'), Date.UTC(2027, 9, 31, 12, 0));
  // The skipped hour (01:30 on 28 March) lands just after the gap.
  assert.equal(zonedWallClockToUtcMs('2027-03-28T01:30', 'Europe/London'), Date.UTC(2027, 2, 28, 1, 30));
});

test('toWallClockInput round-trips with zonedWallClockToUtcMs in every zone', () => {
  for (const z of TIMEZONES) {
    for (const instant of [Date.UTC(2027, 1, 3, 4, 5, 6), Date.UTC(2027, 7, 19, 23, 59, 59)]) {
      const text = toWallClockInput(instant, z.id);
      assert.match(text, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
      assert.equal(zonedWallClockToUtcMs(text, z.id), instant, z.id);
    }
  }
});

test('formatInTimezone shows zone-local time and survives bad input', () => {
  const d = new Date(Date.UTC(2027, 0, 10, 12, 30, 0));
  assert.match(formatInTimezone(d, 'Asia/Kolkata'), /18:00:00/);
  assert.match(formatInTimezone(d, 'Asia/Kolkata'), /2027/);
  assert.match(formatInTimezone(d, 'UTC'), /12:30:00/);
  assert.match(formatInTimezone(d, 'America/Los_Angeles'), /04:30:00/);
  assert.equal(formatInTimezone(d, 'Mars/Olympus'), formatInTimezone(d, 'UTC'));
  assert.equal(formatInTimezone(new Date('nope'), 'UTC'), 'Invalid date');
  assert.equal(formatInTimezone(d.getTime(), 'UTC'), formatInTimezone(d, 'UTC'));
});

test('describeForAnnouncement words the remaining time and the on-air state', () => {
  assert.equal(describeForAnnouncement(computeRemaining(T0 + (2 * 86400 + 3600) * 1000, T0)), '2 days 1 hour to go.');
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 180 * 1000, T0)), '3 minutes to go.');
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 6000, T0)), '6 seconds to go.');
  assert.equal(describeForAnnouncement(computeRemaining(T0, T0)), 'The track is on air.');
});

test('shouldAnnounce keeps the live region quiet', () => {
  let prev = null;
  let spoken = 0;
  for (let s = 7200; s >= 0; s -= 1) {
    const rem = computeRemaining(T0 + s * 1000, T0);
    if (shouldAnnounce(rem, prev)) spoken += 1;
    prev = rem;
  }
  // about one per minute for two hours plus the final minute: far fewer than 7200
  assert.ok(spoken > 115 && spoken < 160, `spoken ${spoken}`);
  assert.equal(shouldAnnounce(computeRemaining(T0 + 5000, T0), null), true);
  assert.equal(shouldAnnounce(computeRemaining(T0 + 5000, T0), computeRemaining(T0 + 5000, T0)), false);
});

test('start throws on invalid targets and never schedules a timer', () => {
  const { cd, clock } = harness();
  for (const bad of ['', '   ', 'garbage', '2027-02-30T10:00', null, undefined]) {
    assert.throws(() => cd.start(bad), RangeError, String(bad));
  }
  assert.equal(clock.timers.size, 0);
  assert.equal(cd.running, false);
});

test('start with an offset ISO string ignores the selected timezone', () => {
  const { cd } = harness({ timezone: 'Asia/Seoul' });
  assert.equal(cd.start('2027-03-06T10:00:00Z').targetMs, Date.UTC(2027, 2, 6, 10));
  assert.equal(cd.start('2027-03-06T10:00:00+05:30').targetMs, Date.UTC(2027, 2, 6, 4, 30));
  assert.equal(cd.start('2027-03-06T10:00:00-0800').targetMs, Date.UTC(2027, 2, 6, 18));
});

test('start with a bare wall-clock string uses the selected timezone', () => {
  const { cd } = harness({ timezone: 'Asia/Kolkata' });
  assert.equal(cd.start('2027-03-06T10:00').targetMs, Date.UTC(2027, 2, 6, 4, 30));
  cd.setTimezone('America/Chicago');
  assert.equal(cd.start('2027-03-06T10:00').targetMs, Date.UTC(2027, 2, 6, 16, 0));
  assert.throws(() => cd.setTimezone('Nowhere/Land'), RangeError);
  assert.equal(cd.timezone, 'America/Chicago');
});

test('ticks are drift compensated: a late timer does not push later ticks late', () => {
  const { cd, clock, ticks } = harness();
  cd.start(new Date(T0 + 12000).toISOString());
  assert.equal(ticks.length, 1);
  assert.equal(ticks[0].seconds, 12);
  const delays = [];
  for (let i = 0; i < 6; i += 1) delays.push(clock.fire(41)); // every timer 41 ms late
  assert.equal(delays[0], 1000);
  for (const d of delays.slice(1)) assert.equal(d, 959);
  assert.equal(ticks[ticks.length - 1].seconds, computeRemaining(T0 + 12000, clock.now).seconds);
  assert.equal(clock.now - T0, 1041 + 5 * 1000);
});

test('the countdown completes once, then stops scheduling', () => {
  const { cd, clock, ticks, completes } = harness();
  cd.start(new Date(T0 + 4000).toISOString());
  while (clock.timers.size) clock.fire(0);
  assert.equal(completes.length, 1);
  assert.equal(completes[0], T0 + 4000);
  assert.deepEqual(ticks.map((t) => t.seconds), [4, 3, 2, 1, 0]);
  assert.equal(ticks[ticks.length - 1].expired, true);
  assert.equal(cd.running, false);
  assert.equal(cd.completed, true);
  assert.equal(cd.tick(), null);
});

test('a very late timer jumps straight to completion', () => {
  const { cd, clock, completes } = harness();
  cd.start(new Date(T0 + 45000).toISOString());
  clock.fire(300000); // the tab slept five minutes past the target
  assert.equal(completes.length, 1);
  assert.equal(clock.timers.size, 0);
});

test('starting with a past target completes at once', () => {
  const { cd, clock, ticks, completes } = harness();
  const state = cd.start(new Date(T0 - 8000).toISOString());
  assert.equal(completes.length, 1);
  assert.equal(ticks.length, 1);
  assert.equal(state.completed, true);
  assert.equal(state.remaining.expired, true);
  assert.equal(clock.timers.size, 0);
});

test('restarting replaces the old timer so no ticks leak', () => {
  const { cd, clock } = harness();
  cd.start(new Date(T0 + 60000).toISOString());
  cd.start(new Date(T0 + 120000).toISOString());
  assert.equal(clock.timers.size, 1);
  assert.equal(cd.getState().remaining.totalSeconds, 120);
});

test('stop and reset clear the timer and the state', () => {
  const { cd, clock } = harness();
  cd.start(new Date(T0 + 60000).toISOString());
  cd.stop();
  assert.equal(clock.timers.size, 0);
  assert.equal(cd.running, false);
  assert.equal(cd.getState().targetMs !== null, true);
  cd.start(new Date(T0 + 60000).toISOString());
  cd.reset();
  assert.equal(clock.timers.size, 0);
  assert.equal(cd.targetMs, null);
  assert.equal(cd.getState().remaining, null);
  assert.equal(cd.tick(), null);
});

test('resync re-reads the clock after a long sleep and keeps a single timer', () => {
  const { cd, clock, ticks } = harness();
  cd.start(new Date(T0 + 900000).toISOString());
  clock.now += 600000; // the tab was frozen for ten minutes, no timer fired
  const rem = cd.resync();
  assert.equal(rem.minutes, 5);
  assert.equal(ticks.length, 2);
  assert.equal(clock.timers.size, 1);
  assert.equal(harness().cd.resync(), null);
});

test('the class exposes computeRemaining and formatInTimezone as methods', () => {
  const { cd } = harness({ timezone: 'Asia/Seoul' });
  assert.equal(cd.computeRemaining(T0 + 9000, T0).seconds, 9);
  assert.match(cd.formatInTimezone(new Date(Date.UTC(2027, 0, 1, 0, 30))), /09:30:00/);
  assert.match(cd.formatInTimezone(new Date(Date.UTC(2027, 0, 1, 0, 30)), 'UTC'), /00:30:00/);
});

test('an unknown starting timezone falls back to UTC', () => {
  const cd = new MusicDawStudioCountdown({ timezone: 'Not/AZone', now: () => T0 });
  assert.equal(cd.timezone, 'UTC');
  assert.equal(new MusicDawStudioCountdown().timezone, 'UTC');
});
