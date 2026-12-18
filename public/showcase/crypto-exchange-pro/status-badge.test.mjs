import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CryptoExchangeProStatusIndicator, STATUS, percentile, simulateHeartbeat } from './status-badge.js';

// A clock that only moves when the test says so.
function tick(start = 1_000) {
  let now = start;
  const clock = () => now;
  clock.advance = (ms) => { now += ms; };
  return clock;
}

// Returns the given values in order, like a scripted Math.random.
const scripted = (...values) => () => values.shift();

test('starts operational and setStatus accepts known states in any case', () => {
  const clock = tick();
  const engine = new CryptoExchangeProStatusIndicator({ clock });
  assert.equal(engine.describe().key, 'operational');
  assert.equal(engine.describe().lamp, 'green');
  assert.equal(engine.describe().changedAt, 1_000);

  clock.advance(500);
  assert.equal(engine.setStatus('  Degraded '), 'degraded');
  assert.equal(engine.describe().lamp, 'amber');
  assert.equal(engine.describe().changedAt, 1_500);

  // Setting the same state again does not reset the "since" time.
  clock.advance(500);
  engine.setStatus('DEGRADED');
  assert.equal(engine.describe().changedAt, 1_500);

  engine.setStatus('maintenance');
  assert.equal(engine.describe().lamp, 'red');
  assert.deepEqual(Object.keys(STATUS), ['operational', 'degraded', 'maintenance']);
});

test('setStatus throws on unknown or empty states and keeps the old one', () => {
  const engine = new CryptoExchangeProStatusIndicator({ status: 'degraded' });
  for (const bad of ['down', '', null, undefined, 3, 'toString']) {
    assert.throws(() => engine.setStatus(bad), RangeError);
  }
  assert.equal(engine.status, 'degraded');
  assert.throws(() => new CryptoExchangeProStatusIndicator({ status: 'offline' }), RangeError);
});

test('recordPing stores replies and treats bad values as missed heartbeats', () => {
  const engine = new CryptoExchangeProStatusIndicator({ clock: tick(42) });
  assert.deepEqual(engine.recordPing(31.6), { at: 42, ok: true, ms: 32 });
  assert.deepEqual(engine.recordPing(0), { at: 42, ok: true, ms: 0 });
  for (const bad of [null, undefined, -5, Number.NaN, Infinity, '40']) {
    assert.equal(engine.recordPing(bad).ok, false);
  }
  assert.equal(engine.getUptimeStats().total, 8);
  assert.equal(engine.getUptimeStats().missed, 6);
});

test('getUptimeStats works out uptime, average, p95 and slow replies', () => {
  const engine = new CryptoExchangeProStatusIndicator({ slowMs: 250 });
  assert.deepEqual(engine.getUptimeStats(), { total: 0, replies: 0, missed: 0, uptimePercent: null, avgMs: null, p95Ms: null, slow: 0, last: null });

  [20, 40, 60, 300, null, 30].forEach((ms) => engine.recordPing(ms));
  const stats = engine.getUptimeStats();
  assert.equal(stats.total, 6);
  assert.equal(stats.replies, 5);
  assert.equal(stats.uptimePercent, 83.33);
  assert.equal(stats.avgMs, 90);
  assert.equal(stats.p95Ms, 300);
  assert.equal(stats.slow, 1);
  assert.equal(stats.last.ms, 30);

  // Only missed heartbeats: uptime is 0, the latency numbers stay empty.
  const dead = new CryptoExchangeProStatusIndicator();
  dead.recordPing(null);
  assert.equal(dead.getUptimeStats().uptimePercent, 0);
  assert.equal(dead.getUptimeStats().avgMs, null);
  assert.equal(dead.getUptimeStats().last.ok, false);
});

test('maintenance pauses heartbeats so they never count against uptime', () => {
  const engine = new CryptoExchangeProStatusIndicator();
  engine.recordPing(25);
  engine.setStatus('maintenance');
  assert.equal(engine.recordPing(null), null);
  assert.equal(engine.recordPing(25), null);
  assert.equal(engine.getUptimeStats().total, 1);
  assert.equal(engine.getUptimeStats().uptimePercent, 100);
});

test('only the newest heartbeats are kept, and clearHistory empties them', () => {
  const engine = new CryptoExchangeProStatusIndicator({ keep: 3 });
  [10, 20, 30, 40, 50].forEach((ms) => engine.recordPing(ms));
  assert.deepEqual(engine.beats.map((beat) => beat.ms), [30, 40, 50]);
  engine.clearHistory();
  assert.equal(engine.getUptimeStats().total, 0);
});

test('percentile uses nearest rank and handles small lists', () => {
  assert.equal(percentile([], 95), null);
  assert.equal(percentile([7], 95), 7);
  assert.equal(percentile([5, 1, 3], 50), 3);
  const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(hundred, 95), 95);
  assert.equal(percentile(hundred, 0), 1);
});

test('simulateHeartbeat follows the profile for each state', () => {
  assert.equal(simulateHeartbeat('operational', scripted(0.5, 0)), 18);
  assert.equal(simulateHeartbeat('operational', scripted(0.5, 1)), 60);
  assert.equal(simulateHeartbeat('operational', scripted(0.005)), null);
  assert.equal(simulateHeartbeat('degraded', scripted(0.5, 0.5)), 510);
  assert.equal(simulateHeartbeat('degraded', scripted(0.1)), null);
  assert.equal(simulateHeartbeat('maintenance', scripted(0.5)), undefined);
});

test('isOperational reflects current service state', () => {
  const indicator = new CryptoExchangeProStatusIndicator();
  assert.equal(indicator.isOperational(), true);
  indicator.setStatus('degraded');
  assert.equal(indicator.isOperational(), false);
});
