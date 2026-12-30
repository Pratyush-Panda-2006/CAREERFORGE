import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FESTIVAL_EVENTS,
  PAGE_CONFIG,
  TIMEZONES,
  FestivalHubCountdown,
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
const parts = (r) => [r.days, r.hours, r.minutes, r.seconds];

// A fake clock and scheduler so the engine is tested without waiting.
function harness(opts = {}) {
  const clock = { now: T0, timers: new Map(), nextId: 1 };
  const ticks = [];
  const completes = [];
  const cd = new FestivalHubCountdown({
    timezone: opts.timezone || 'UTC',
    now: () => clock.now,
    setTimeout: (fn, ms) => { const id = clock.nextId++; clock.timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => clock.timers.delete(id),
    onTick: (rem) => ticks.push(rem),
    onComplete: (t) => completes.push(t)
  });
  // fire the pending timer `lateBy` ms after it was due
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
  const r = computeRemaining(T0 + (2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000, T0);
  assert.deepEqual(parts(r), [2, 3, 4, 5]);
  assert.equal(r.expired, false);
  assert.equal(r.totalSeconds, 2 * 86400 + 3 * 3600 + 4 * 60 + 5);
});

test('computeRemaining rounds partial seconds up and reaches zero exactly at gates open', () => {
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
    assert.deepEqual(parts(r), [0, 0, 0, 0]);
  }
  assert.equal(computeRemaining(T0 + 1000, NaN).expired, true);
});

test('computeRemaining carries across minute, hour and day boundaries', () => {
  assert.deepEqual(parts(computeRemaining(T0 + 59 * 1000, T0)), [0, 0, 0, 59]);
  assert.deepEqual(parts(computeRemaining(T0 + 60 * 1000, T0)), [0, 0, 1, 0]);
  assert.deepEqual(parts(computeRemaining(T0 + 3600 * 1000, T0)), [0, 1, 0, 0]);
  assert.deepEqual(parts(computeRemaining(T0 + 86400 * 1000, T0)), [1, 0, 0, 0]);
  assert.equal(computeRemaining(T0 + 400 * 86400 * 1000, T0).days, 400);
});

test('computeRemaining is deterministic and does not mutate anything', () => {
  assert.deepEqual(computeRemaining(T0 + 123456, T0), computeRemaining(T0 + 123456, T0));
});

test('nextTickDelay lands on the next shown-second boundary', () => {
  assert.equal(nextTickDelay(T0 + 5000, T0), 1000);
  assert.equal(nextTickDelay(T0 + 5000, T0 + 250), 750);
  assert.equal(nextTickDelay(T0 + 5000, T0 + 999), 1);
  assert.equal(nextTickDelay(T0 + 5000, T0 + 5000), 0);
  assert.equal(nextTickDelay(T0 + 5000, T0 + 6000), 0);
  assert.equal(nextTickDelay(NaN, T0), 0);
});

test('pad2 pads, truncates and clamps', () => {
  assert.equal(pad2(0), '00');
  assert.equal(pad2(7), '07');
  assert.equal(pad2(59), '59');
  assert.equal(pad2(123), '123');
  assert.equal(pad2(-4), '00');
  assert.equal(pad2(5.9), '05');
});

test('isValidTimezone accepts every listed zone and rejects junk', () => {
  for (const z of TIMEZONES) assert.equal(isValidTimezone(z.id), true, z.id);
  for (const bad of ['', '   ', 'Mars/Olympus', 'not a zone', null, undefined, 42]) {
    assert.equal(isValidTimezone(bad), false, String(bad));
  }
});

test('getZoneOffsetMs returns known fixed and daylight-saving offsets', () => {
  const jan = Date.UTC(2027, 0, 15, 12);
  const jul = Date.UTC(2027, 6, 15, 12);
  assert.equal(getZoneOffsetMs(jan, 'UTC'), 0);
  assert.equal(getZoneOffsetMs(jan, 'Asia/Kolkata'), 5.5 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Asia/Tokyo'), 9 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'America/New_York'), -5 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'America/New_York'), -4 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Europe/London'), 0);
  assert.equal(getZoneOffsetMs(jul, 'Europe/London'), 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Australia/Sydney'), 11 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'Australia/Sydney'), 10 * 3600000);
  assert.equal(getZoneOffsetMs(jan, 'Bad/Zone'), 0);
});

test('festival event destinations resolve to their expected offsets', () => {
  const jan = Date.UTC(2027, 0, 15, 12);
  const jul = Date.UTC(2027, 6, 15, 12);
  assert.equal(getZoneOffsetMs(jan, 'Europe/Lisbon'), 0);
  assert.equal(getZoneOffsetMs(jul, 'Europe/Lisbon'), 3600000);
  assert.equal(getZoneOffsetMs(jan, 'America/Los_Angeles'), -8 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'America/Los_Angeles'), -7 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'Asia/Tokyo'), 9 * 3600000);
  assert.equal(getZoneOffsetMs(jul, 'Asia/Kolkata'), 5.5 * 3600000);
});

test('every festival event names a listed timezone and a positive default offset', () => {
  assert.equal(FESTIVAL_EVENTS.length, 3);
  const ids = new Set(FESTIVAL_EVENTS.map((e) => e.id));
  assert.equal(ids.size, FESTIVAL_EVENTS.length);
  for (const e of FESTIVAL_EVENTS) {
    assert.ok(TIMEZONES.some((z) => z.id === e.timezone), e.id);
    assert.ok(e.offsetMs > 0, e.id);
    assert.ok(e.name && e.tagline, e.id);
  }
  assert.ok(FESTIVAL_EVENTS.some((e) => e.id === PAGE_CONFIG.defaultEvent));
  const quickIds = PAGE_CONFIG.quickPresets.map((q) => q.id);
  assert.deepEqual(quickIds, ['in30s', 'in5m', 'in3h', 'in14d']);
  assert.deepEqual(FESTIVAL_EVENTS.map((e) => e.id), ['neon-nights', 'sunrise-bazaar', 'lantern-parade']);
});

test('parseWallClock accepts valid text and rejects impossible dates', () => {
  assert.deepEqual(parseWallClock('2027-01-01T09:30'), { y: 2027, mo: 1, d: 1, h: 9, mi: 30, s: 0 });
  assert.deepEqual(parseWallClock('2027-01-01 09:30:15'), { y: 2027, mo: 1, d: 1, h: 9, mi: 30, s: 15 });
  assert.ok(parseWallClock('2028-02-29T00:00'));
  for (const bad of ['2027-02-29T10:00', '2027-13-01T10:00', '2027-04-31T10:00', '2027-01-01T24:00', '2027-01-01T10:60', 'tomorrow', '', '2027-01-01']) {
    assert.equal(parseWallClock(bad), null, bad);
  }
});

test('zonedWallClockToUtcMs converts the wall-clock time of a zone to UTC', () => {
  assert.equal(zonedWallClockToUtcMs('2027-01-01T09:30', 'UTC'), Date.UTC(2027, 0, 1, 9, 30));
  assert.equal(zonedWallClockToUtcMs('2027-01-01T09:30', 'Asia/Kolkata'), Date.UTC(2027, 0, 1, 4, 0));
  assert.equal(zonedWallClockToUtcMs('2027-01-01T09:30', 'Asia/Tokyo'), Date.UTC(2027, 0, 1, 0, 30));
  assert.equal(zonedWallClockToUtcMs('2027-01-01T09:30', 'America/New_York'), Date.UTC(2027, 0, 1, 14, 30));
  assert.equal(zonedWallClockToUtcMs('2027-07-01T09:30', 'America/New_York'), Date.UTC(2027, 6, 1, 13, 30));
  assert.ok(Number.isNaN(zonedWallClockToUtcMs('nonsense', 'UTC')));
});

test('zonedWallClockToUtcMs handles the days the clocks change', () => {
  // New York springs forward on 2027-03-14: 01:30 is EST, 03:30 is EDT.
  assert.equal(zonedWallClockToUtcMs('2027-03-14T01:30', 'America/New_York'), Date.UTC(2027, 2, 14, 6, 30));
  assert.equal(zonedWallClockToUtcMs('2027-03-14T03:30', 'America/New_York'), Date.UTC(2027, 2, 14, 7, 30));
  // Clocks go back on 2027-11-07: noon is plain EST.
  assert.equal(zonedWallClockToUtcMs('2027-11-07T12:00', 'America/New_York'), Date.UTC(2027, 10, 7, 17, 0));
});

test('a Lantern Parade call time just after midnight in Tokyo maps to the previous UTC day', () => {
  assert.equal(zonedWallClockToUtcMs('2027-10-20T07:15', 'Asia/Tokyo'), Date.UTC(2027, 9, 19, 22, 15));
});

test('toWallClockInput round-trips with zonedWallClockToUtcMs for every zone', () => {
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
  assert.match(formatInTimezone(d, 'America/New_York'), /23:00:00/);
  assert.equal(formatInTimezone(d, 'Mars/Olympus'), formatInTimezone(d, 'UTC'));
  assert.equal(formatInTimezone(new Date('nope'), 'UTC'), 'Invalid date');
  assert.equal(formatInTimezone(d.getTime(), 'UTC'), formatInTimezone(d, 'UTC'));
});

test('describeForAnnouncement names the festival event and shouldAnnounce keeps the live region quiet', () => {
  const name = 'Neon Nights Main Stage';
  assert.equal(describeForAnnouncement(computeRemaining(T0 + (86400 + 3600) * 1000, T0), name), `1 day 1 hour until ${name}.`);
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 125 * 1000, T0), name), `2 minutes until ${name}.`);
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 5000, T0), name), `5 seconds until ${name}.`);
  assert.equal(describeForAnnouncement(computeRemaining(T0, T0), name), `${name}: the gates are open!`);
  assert.equal(describeForAnnouncement(computeRemaining(T0, T0)), 'The festival: the gates are open!');

  let prev = null;
  let spoken = 0;
  for (let s = 3600; s >= 0; s -= 1) {
    const rem = computeRemaining(T0 + s * 1000, T0);
    if (shouldAnnounce(rem, prev)) spoken += 1;
    prev = rem;
  }
  // about one per minute for an hour, plus the last minute: far fewer than 3600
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
  const { cd } = harness({ timezone: 'Asia/Tokyo' });
  assert.equal(cd.start('2027-01-01T10:00:00Z').targetMs, Date.UTC(2027, 0, 1, 10));
  assert.equal(cd.start('2027-01-01T10:00:00+05:30').targetMs, Date.UTC(2027, 0, 1, 4, 30));
});

test('start with a bare wall-clock string uses the selected timezone', () => {
  const { cd } = harness({ timezone: 'Europe/Lisbon' });
  assert.equal(cd.start('2027-01-01T09:30').targetMs, Date.UTC(2027, 0, 1, 9, 30));
  cd.setTimezone('America/Los_Angeles');
  assert.equal(cd.start('2027-01-01T09:30').targetMs, Date.UTC(2027, 0, 1, 17, 30));
  assert.throws(() => cd.setTimezone('Nowhere/Land'), RangeError);
  assert.equal(cd.timezone, 'America/Los_Angeles');
});

test('ticking is drift compensated: a late timer does not push later ticks late', () => {
  const { cd, clock, ticks } = harness();
  cd.start(new Date(T0 + 10000).toISOString());
  assert.equal(ticks.length, 1);
  assert.equal(ticks[0].seconds, 10);
  const delays = [];
  for (let i = 0; i < 5; i += 1) delays.push(clock.fire(37));
  assert.equal(delays[0], 1000);
  for (const d of delays.slice(1)) assert.equal(d, 963);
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

test('a very late timer jumps straight to gates open', () => {
  const { cd, clock, completes } = harness();
  cd.start(new Date(T0 + 60000).toISOString());
  clock.fire(120000); // tab slept two minutes past the start
  assert.equal(completes.length, 1);
  assert.equal(clock.timers.size, 0);
});

test('starting with a past start time completes immediately', () => {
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
  clock.now += 300000; // tab frozen for five minutes with no timer firing
  const rem = cd.resync();
  assert.equal(rem.minutes, 5);
  assert.equal(ticks.length, 2);
  assert.equal(clock.timers.size, 1);
  assert.equal(harness().cd.resync(), null);
});

test('the class exposes computeRemaining and formatInTimezone as methods', () => {
  const { cd } = harness({ timezone: 'Asia/Tokyo' });
  assert.equal(cd.computeRemaining(T0 + 5000, T0).seconds, 5);
  assert.match(cd.formatInTimezone(new Date(Date.UTC(2027, 0, 1, 0, 30))), /09:30:00/);
  assert.match(cd.formatInTimezone(new Date(Date.UTC(2027, 0, 1, 0, 30)), 'UTC'), /00:30:00/);
});

test('an unknown starting timezone falls back to UTC', () => {
  assert.equal(new FestivalHubCountdown({ timezone: 'Not/AZone', now: () => T0 }).timezone, 'UTC');
});

test('the engine also runs with the real clock and timers and cleans up', async () => {
  const seen = [];
  const cd = new FestivalHubCountdown({ timezone: 'UTC', onTick: (r) => seen.push(r.expired) });
  cd.start(new Date(Date.now() + 1200).toISOString());
  assert.equal(cd.running, true);
  cd.stop();
  assert.equal(cd.timerId, null);
  assert.deepEqual(seen, [false]);
});

test('each festival stage opens in the zone of its own city', () => {
  const byId = Object.fromEntries(FESTIVAL_EVENTS.map((e) => [e.id, e]));
  assert.equal(byId['neon-nights'].timezone, 'Europe/Lisbon');
  assert.equal(byId['sunrise-bazaar'].timezone, 'Asia/Kolkata');
  assert.equal(byId['lantern-parade'].timezone, 'Asia/Tokyo');
  // Doors at 21:00 Lisbon in July (summer time) are 20:00 UTC.
  assert.equal(zonedWallClockToUtcMs('2027-07-16T21:00', byId['neon-nights'].timezone), Date.UTC(2027, 6, 16, 20, 0));
  // Dawn DJ at 05:30 in Goa is midnight UTC the same day.
  assert.equal(zonedWallClockToUtcMs('2027-01-10T05:30', byId['sunrise-bazaar'].timezone), Date.UTC(2027, 0, 10, 0, 0));
});

test('a countdown to a festival gate reports the expected whole days and hours', () => {
  const { cd } = harness({ timezone: 'Europe/Lisbon' });
  const state = cd.start('2027-01-03T06:30');
  assert.deepEqual(parts(state.remaining), [2, 6, 30, 0]);
  assert.equal(cd.formatInTimezone(new Date(state.targetMs)).includes('03 Jan 2027'), true);
});

test('the gates-open announcement uses the festival wording', () => {
  const text = describeForAnnouncement(computeRemaining(T0, T0), 'Lantern Parade Finale');
  assert.equal(text, 'Lantern Parade Finale: the gates are open!');
  assert.equal(describeForAnnouncement(computeRemaining(T0 + 60000, T0), 'Lantern Parade Finale'), '1 minute 60 seconds until Lantern Parade Finale.');
});
