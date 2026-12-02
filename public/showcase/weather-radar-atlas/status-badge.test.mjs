import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WeatherRadarAtlasStatusIndicator, simulateHeartbeat } from './status-badge.js';

// A clock the test moves by hand.
function handClock(start = 0) {
  const clock = () => clock.t;
  clock.t = start;
  clock.tick = (ms) => { clock.t += ms; };
  return clock;
}

test('setStatus switches state, ignores repeats and reports each change once', () => {
  const clock = handClock(1000);
  const seen = [];
  const feed = new WeatherRadarAtlasStatusIndicator({ now: clock, onStateChange: (change) => seen.push(change) });
  clock.tick(500);
  assert.deepEqual(feed.setStatus('Degraded'), { from: 'operational', to: 'degraded', label: 'Degraded', at: 1500 });
  assert.equal(feed.setStatus(' degraded '), null, 'same state again is not a change');
  clock.tick(500);
  feed.setStatus('maintenance');
  assert.equal(feed.state, 'maintenance');
  assert.equal(feed.since, 2000);
  assert.deepEqual(seen.map((c) => c.to), ['degraded', 'maintenance']);
  assert.equal(feed.changes.length, 2);
});

test('setStatus and the constructor reject states that do not exist', () => {
  const feed = new WeatherRadarAtlasStatusIndicator({ now: handClock() });
  for (const bad of ['offline', '', null, undefined, 3]) assert.throws(() => feed.setStatus(bad), RangeError);
  assert.equal(feed.state, 'operational');
  assert.throws(() => new WeatherRadarAtlasStatusIndicator({ state: 'down' }), RangeError);
  assert.throws(() => new WeatherRadarAtlasStatusIndicator({ timeoutMs: 0 }), RangeError);
});

test('recordPing: on-time answers are ok, late answers and no answer are missed', () => {
  const feed = new WeatherRadarAtlasStatusIndicator({ now: handClock(42), timeoutMs: 800 });
  assert.deepEqual(feed.recordPing(96.4), { at: 42, state: 'operational', latencyMs: 96, ok: true, late: false });
  assert.equal(feed.recordPing(800).ok, true, 'exactly at the timeout still counts');
  assert.deepEqual(feed.recordPing(950), { at: 42, state: 'operational', latencyMs: 950, ok: false, late: true });
  assert.deepEqual(feed.recordPing(null), { at: 42, state: 'operational', latencyMs: null, ok: false, late: false });
  for (const bad of [-1, Number.NaN, Infinity, '90', undefined, {}]) assert.throws(() => feed.recordPing(bad), TypeError);
  assert.equal(feed.beats.length, 4, 'rejected input is not stored');
});

test('recordPing keeps only the newest windowSize beats', () => {
  const feed = new WeatherRadarAtlasStatusIndicator({ now: handClock(), windowSize: 3 });
  [10, 20, 30, 40, 50].forEach((ms) => feed.recordPing(ms));
  assert.deepEqual(feed.beats.map((b) => b.latencyMs), [30, 40, 50]);
});

test('getUptimeStats: uptime, median, slowest and streak over the window', () => {
  const clock = handClock();
  const feed = new WeatherRadarAtlasStatusIndicator({ now: clock, timeoutMs: 800 });
  [60, null, 120, 900, 80].forEach((ms) => { clock.tick(1500); feed.recordPing(ms); });
  const stats = feed.getUptimeStats();
  assert.equal(stats.beats, 5);
  assert.equal(stats.answered, 3);
  assert.equal(stats.missed, 2);
  assert.equal(stats.late, 1);
  assert.equal(stats.uptimePercent, 60);
  assert.equal(stats.medianMs, 80, 'median of 60, 80, 120');
  assert.equal(stats.worstMs, 120, 'a late beat is not counted as an answer time');
  assert.equal(stats.lastMs, 80);
  assert.equal(stats.lastGoodAt, 7500);
  assert.equal(stats.streak, 1);
});

test('getUptimeStats: median of an even count, streak reset and a lost window', () => {
  const feed = new WeatherRadarAtlasStatusIndicator({ now: handClock() });
  [100, 50, 70, 40].forEach((ms) => feed.recordPing(ms));
  assert.equal(feed.getUptimeStats().medianMs, 60);
  assert.equal(feed.getUptimeStats().streak, 4);
  feed.recordPing(null);
  assert.equal(feed.getUptimeStats().streak, 0);
  assert.equal(feed.getUptimeStats().uptimePercent, 80);
});

test('getUptimeStats before any heartbeat gives nulls, not a made-up 100%', () => {
  const stats = new WeatherRadarAtlasStatusIndicator({ now: handClock() }).getUptimeStats();
  assert.equal(stats.beats, 0);
  assert.equal(stats.uptimePercent, null);
  assert.equal(stats.medianMs, null);
  assert.equal(stats.worstMs, null);
  assert.equal(stats.lastMs, null);
  assert.equal(stats.lastGoodAt, null);
  assert.equal(stats.label, 'Operational');
});

test('getUptimeStats rounds uptime to one decimal', () => {
  const feed = new WeatherRadarAtlasStatusIndicator({ now: handClock() });
  [50, 50, null].forEach((ms) => feed.recordPing(ms));
  assert.equal(feed.getUptimeStats().uptimePercent, 66.7);
});

test('simulateHeartbeat stays inside the range for each state', () => {
  assert.equal(simulateHeartbeat('operational', () => 0), 45);
  assert.equal(simulateHeartbeat('operational', () => 1), 140);
  assert.equal(simulateHeartbeat('degraded', () => 0.05), null, '1 in 10 degraded beats get no answer');
  const rolls = [0.5, 1];
  assert.equal(simulateHeartbeat('degraded', () => rolls.shift()), 1100);
  assert.equal(simulateHeartbeat('maintenance', () => 0.9), null);
});
