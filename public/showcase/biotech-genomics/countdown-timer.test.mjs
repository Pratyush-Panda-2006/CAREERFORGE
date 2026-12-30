import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BiotechGenomicsCountdown,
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

const T0 = Date.UTC(2027, 0, 1, 0, 0, 0);

// A fake clock and scheduler so the engine is tested without waiting.
function harness(opts = {}) {
  const clock = { now: T0, timers: new Map(), nextId: 1 };
  const ticks = [];
  const completes = [];
  const cd = new BiotechGenomicsCountdown({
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
  assert.equal(getZoneOffsetMs(jan, 'Asia/Shanghai'), 8 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Asia/Singapore'), 8 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'America/New_York'), -5 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'America/New_York'), -4 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Europe/London'), 0);
  assert.equal(getZoneOffsetMs(jul, 'Europe/London'), 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Europe/Zurich'), 3600000);
  assert.equal(getZoneOffsetMs(jul, 'Europe/Zurich'), 2 * 3600000);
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
  assert.equal(zonedWallClockToUtcMs('2027-01-01T09:30', 'Asia/Shanghai'), Date.UTC(2027, 0, 1, 1, 30));
  assert.equal(zonedWallClockToUtcMs('2027-01-01T09:30', 'America/New_York'), Date.UTC(2027, 0, 1, 14, 30));
  assert.equal(zonedWallClockToUtcMs('2027-07-01T09:30', 'America/New_York'), Date.UTC(2027, 6, 1, 13, 30));
  assert.ok(Number.isNaN(zonedWallClockToUtcMs('nonsense', 'UTC')));
});

test('zonedWallClockToUtcMs handles the day the clocks change', () => {
  // New York springs forward on 2027-03-14: 01:30 is EST, 03:30 is EDT.
  assert.equal(zonedWallClockToUtcMs('2027-03-14T01:30', 'America/New_York'), Date.UTC(2027, 2, 14, 6, 30));
  assert.equal(zonedWallClockToUtcMs('2027-03-14T03:30', 'America/New_York'), Date.UTC(2027, 2, 14, 7, 30));
  // Clocks go back on 2027-11-07: 12:00 noon is plain EST.
  assert.equal(zonedWallClockToUtcMs('2027-11-07T12:00', 'America/New_York'), Date.UTC(2027, 10, 7, 17, 0));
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
  assert.match(formatInTimezone(d, 'America/New_York'), /23:00:00/); // Dec 31, 23:00
  assert.equal(formatInTimezone(d, 'Mars/Olympus'), formatInTimezone(d, 'UTC'));
  assert.equal(formatInTimezone(new Date('nope'), 'UTC'), 'Invalid date');
  assert.equal(formatInTimezone(d.getTime(), 'UTC'), formatInTimezone(d, 'UTC'));
});

test('describeForAnnouncement and shouldAnnounce keep the live region quiet', () => {
  assert.equal(describeForAnnouncement(computeRemaining(T0 + (86400 + 3600) * 1000, T0)), '1 day 1 hour until the run completes.');
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 125 * 1000, T0)), '2 minutes until the run completes.');
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 5000, T0)), '5 seconds until the run completes.');
  assert.equal(describeForAnnouncement(computeRemaining(T0, T0)), 'Sequencing run complete.');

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
  const { cd } = harness({ timezone: 'Asia/Shanghai' });
  const state = cd.start('2027-01-01T10:00:00Z');
  assert.equal(state.targetMs, Date.UTC(2027, 0, 1, 10));
  assert.equal(cd.start('2027-01-01T10:00:00+05:30').targetMs, Date.UTC(2027, 0, 1, 4, 30));
});

test('start with a bare wall-clock string uses the selected timezone', () => {
  const { cd } = harness({ timezone: 'Asia/Kolkata' });
  assert.equal(cd.start('2027-01-01T09:30').targetMs, Date.UTC(2027, 0, 1, 4, 0));
  cd.setTimezone('America/New_York');
  assert.equal(cd.start('2027-01-01T09:30').targetMs, Date.UTC(2027, 0, 1, 14, 30));
  assert.throws(() => cd.setTimezone('Nowhere/Land'), RangeError);
  assert.equal(cd.timezone, 'America/New_York');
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
  const { cd } = harness({ timezone: 'Asia/Shanghai' });
  assert.equal(cd.computeRemaining(T0 + 5000, T0).seconds, 5);
  assert.match(cd.formatInTimezone(new Date(Date.UTC(2027, 0, 1, 1, 30))), /09:30:00/);
  assert.match(cd.formatInTimezone(new Date(Date.UTC(2027, 0, 1, 1, 30)), 'UTC'), /01:30:00/);
});

test('an unknown starting timezone falls back to UTC', () => {
  const cd = new BiotechGenomicsCountdown({ timezone: 'Not/AZone', now: () => T0 });
  assert.equal(cd.timezone, 'UTC');
});

test('Basel wall-clock times follow the European clock change', () => {
  // Central Europe leaves summer time on 2027-10-31: 12:00 is plain CET (UTC+1).
  assert.equal(zonedWallClockToUtcMs('2027-10-30T12:00', 'Europe/Zurich'), Date.UTC(2027, 9, 30, 10, 0));
  assert.equal(zonedWallClockToUtcMs('2027-10-31T12:00', 'Europe/Zurich'), Date.UTC(2027, 9, 31, 11, 0));
});

test('a run that spans the Boston clock change keeps the true elapsed time', () => {
  const { cd } = harness({ timezone: 'America/New_York' });
  // 2027-03-13 22:00 EST to 2027-03-14 08:00 EDT is nine real hours, not ten.
  const start = zonedWallClockToUtcMs('2027-03-13T22:00', 'America/New_York');
  const end = zonedWallClockToUtcMs('2027-03-14T08:00', 'America/New_York');
  assert.equal(end - start, 9 * 3600000);
  assert.equal(computeRemaining(end, start).hours, 9);
  assert.equal(cd.start('2027-03-14T08:00').targetMs, end);
});

test('the lab timezone list is unique, valid and names the partner sites', () => {
  const ids = TIMEZONES.map((z) => z.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('Europe/Zurich') && ids.includes('Asia/Singapore') && ids.includes('UTC'));
  assert.ok(ids.includes(PAGE_CONFIG.defaultTimezone));
});

test('run milestones are ordered, unique and positive', () => {
  const runs = PAGE_CONFIG.quickRuns;
  assert.equal(new Set(runs.map((r) => r.id)).size, runs.length);
  for (let i = 0; i < runs.length; i += 1) {
    assert.ok(runs[i].offsetMs > 0);
    if (i) assert.ok(runs[i].offsetMs > runs[i - 1].offsetMs);
  }
});

test('the page markup offers a button for every run milestone', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('./countdown-timer.html', import.meta.url), 'utf8');
  for (const r of PAGE_CONFIG.quickRuns) assert.ok(html.includes(`data-quick="${r.id}"`), r.id);
});

test('announcements use singular and plural wording for the last minute', () => {
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 1000, T0)), '1 second until the run completes.');
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 3600 * 1000, T0)), '1 hour until the run completes.');
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 2 * 3600 * 1000, T0)), '2 hours until the run completes.');
});
