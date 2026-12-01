import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FEED_STATES, NonprofitImpactStatusIndicator, simulatePingLatency } from './status-badge.js';

function makeIndicator(options = {}) {
  let clock = 1_700_000_000_000;
  const changes = [];
  const indicator = new NonprofitImpactStatusIndicator({
    now: () => (clock += 1000),
    onStatusChange: (change) => changes.push(change),
    ...options,
  });
  return { indicator, changes };
}

// Returns the given numbers in order, so the simulator is predictable.
const sequence = (...values) => {
  let i = 0;
  return () => values[i++ % values.length];
};

test('starts Operational with the green lamp and no pings', () => {
  const { indicator } = makeIndicator();
  assert.deepEqual(indicator.getStatus(), { state: 'operational', ...FEED_STATES.operational });
  assert.equal(indicator.getStatus().lamp, 'green');
  assert.equal(indicator.pings.length, 0);
});

test('setStatus switches states, ignores case and only reports real changes', () => {
  const { indicator, changes } = makeIndicator();
  assert.equal(indicator.setStatus('Degraded'), true);
  assert.equal(indicator.setStatus('degraded'), false);
  assert.equal(indicator.setStatus('  MAINTENANCE '), true);
  assert.equal(indicator.state, 'maintenance');
  assert.deepEqual(changes.map((c) => `${c.previous}->${c.state}:${c.label}:${c.lamp}`), [
    'operational->degraded:Degraded:amber',
    'degraded->maintenance:Maintenance:red',
  ]);
});

test('setStatus rejects unknown states and keeps the current one', () => {
  const { indicator, changes } = makeIndicator();
  assert.throws(() => indicator.setStatus('offline'), RangeError);
  assert.throws(() => indicator.setStatus(''), RangeError);
  assert.throws(() => indicator.setStatus(undefined), RangeError);
  assert.throws(() => indicator.setStatus('toString'), RangeError);
  assert.equal(indicator.state, 'operational');
  assert.equal(changes.length, 0);
  assert.throws(() => new NonprofitImpactStatusIndicator({ state: 'down' }), RangeError);
});

test('recordPing keeps good latencies and counts bad ones as failed', () => {
  const { indicator } = makeIndicator({ timeoutMs: 1500 });
  assert.deepEqual(indicator.recordPing(142.6), { ok: true, latencyMs: 143, at: 1_700_000_001_000 });
  assert.equal(indicator.recordPing(0).ok, true);
  assert.equal(indicator.recordPing(1500).ok, true);
  for (const bad of [1501, -5, Number.NaN, Infinity, null, undefined, '120']) {
    const entry = indicator.recordPing(bad);
    assert.equal(entry.ok, false, `expected ${String(bad)} to fail`);
    assert.equal(entry.latencyMs, null);
  }
  const stats = indicator.getUptimeStats();
  assert.equal(stats.ok, 3);
  assert.equal(stats.failed, 7);
});

test('getUptimeStats reports no data before the first ping instead of 100%', () => {
  const { indicator } = makeIndicator();
  const stats = indicator.getUptimeStats();
  assert.equal(stats.total, 0);
  assert.equal(stats.uptimePercent, null);
  assert.equal(stats.averageLatencyMs, null);
  assert.equal(stats.fastestLatencyMs, null);
  assert.equal(stats.lastPing, null);
  assert.deepEqual(stats.history, []);
});

test('getUptimeStats works out uptime, latency range and the last ping', () => {
  const { indicator } = makeIndicator();
  [120, 80, null, 200, 2000, 100].forEach((ms) => indicator.recordPing(ms));
  const stats = indicator.getUptimeStats();
  assert.equal(stats.total, 6);
  assert.equal(stats.ok, 4);
  assert.equal(stats.uptimePercent, 66.7);
  assert.equal(stats.averageLatencyMs, 125);
  assert.equal(stats.fastestLatencyMs, 80);
  assert.equal(stats.slowestLatencyMs, 200);
  assert.deepEqual(stats.lastPing, { ok: true, latencyMs: 100, at: 1_700_000_006_000 });
  // The history is a copy, so callers can't change the stored pings.
  stats.history[0].ok = false;
  assert.equal(indicator.pings[0].ok, true);
});

test('only the last windowSize pings count towards uptime', () => {
  const { indicator } = makeIndicator({ windowSize: 4 });
  [null, null, 90, 95, 100, 105].forEach((ms) => indicator.recordPing(ms));
  const stats = indicator.getUptimeStats();
  assert.equal(stats.total, 4);
  assert.equal(stats.uptimePercent, 100);
  assert.deepEqual(stats.history.map((p) => p.latencyMs), [90, 95, 100, 105]);
});

test('simulatePingLatency follows the status: quick, slow and paused', () => {
  assert.equal(simulatePingLatency('operational', sequence(0.5, 0.5)), 145);
  assert.equal(simulatePingLatency('operational', sequence(0.01)), null);
  assert.equal(simulatePingLatency('degraded', sequence(0.9, 0)), 450);
  assert.equal(simulatePingLatency('degraded', sequence(0.9, 1)), 1400);
  assert.equal(simulatePingLatency('degraded', sequence(0.1)), null);
  assert.equal(simulatePingLatency('maintenance', sequence(0.5)), null);

  // Simulated degraded pings stay under the default timeout, so they count as slow, not failed.
  const { indicator } = makeIndicator();
  assert.equal(indicator.recordPing(simulatePingLatency('degraded', sequence(0.9, 1))).ok, true);
});
