import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DefiYieldMatrixStatusIndicator, STATES, simulateLatency } from './status-badge.js';

function clock(start = 1000) {
  let t = start;
  const now = () => t;
  now.tick = (ms) => { t += ms; };
  return now;
}

// Returns the given values in order, like a scripted Math.random.
const rolls = (...values) => () => values.shift();

test('starts operational with a green lamp and no pings', () => {
  const indicator = new DefiYieldMatrixStatusIndicator({ now: clock() });
  const status = indicator.getStatus();
  assert.equal(status.key, 'operational');
  assert.equal(status.label, 'Operational');
  assert.equal(status.lamp, 'green');
  assert.equal(status.since, 1000);
  assert.equal(indicator.getUptimeStats().uptimePercent, null);
  assert.deepEqual(Object.keys(STATES), ['operational', 'degraded', 'maintenance']);
});

test('setStatus accepts any casing, keeps since on repeats and rejects unknown states', () => {
  const now = clock();
  const indicator = new DefiYieldMatrixStatusIndicator({ now });
  now.tick(500);
  assert.equal(indicator.setStatus(' Degraded '), 'degraded');
  assert.equal(indicator.getStatus().lamp, 'amber');
  assert.equal(indicator.getStatus().since, 1500);
  now.tick(500);
  indicator.setStatus('degraded');
  assert.equal(indicator.getStatus().since, 1500);
  for (const bad of ['down', '', null, 'constructor', 'toString']) {
    assert.throws(() => indicator.setStatus(bad), RangeError);
  }
  assert.equal(indicator.state, 'degraded');
});

test('recordPing stores rounded replies and treats bad values as failed pings', () => {
  const indicator = new DefiYieldMatrixStatusIndicator({ now: clock() });
  assert.deepEqual(indicator.recordPing(87.6), { at: 1000, ok: true, latencyMs: 88 });
  assert.equal(indicator.recordPing(0).ok, true);
  for (const bad of [null, undefined, Number.NaN, -5, Infinity, '120']) {
    assert.equal(indicator.recordPing(bad).ok, false, `value ${String(bad)}`);
  }
  const stats = indicator.getUptimeStats();
  assert.equal(stats.total, 8);
  assert.equal(stats.successful, 2);
  assert.equal(stats.failed, 6);
  assert.equal(stats.uptimePercent, 25);
  assert.equal(stats.lastOk, false);
  assert.equal(stats.lastLatencyMs, null);
});

test('getUptimeStats works out uptime, average, slowest and slow count', () => {
  const indicator = new DefiYieldMatrixStatusIndicator({ slowMs: 500 });
  [120, 80, null, 640].forEach((ms) => indicator.recordPing(ms));
  assert.deepEqual(indicator.getUptimeStats(), {
    total: 4,
    successful: 3,
    failed: 1,
    uptimePercent: 75,
    averageLatencyMs: 280,
    maxLatencyMs: 640,
    lastLatencyMs: 640,
    lastOk: true,
    slow: 1,
  });
  indicator.reset();
  indicator.recordPing(100);
  indicator.recordPing(100);
  indicator.recordPing(null);
  assert.equal(indicator.getUptimeStats().uptimePercent, 66.67);
});

test('only failed pings give no average but a 0% uptime', () => {
  const indicator = new DefiYieldMatrixStatusIndicator();
  indicator.recordPing(null);
  const stats = indicator.getUptimeStats();
  assert.equal(stats.uptimePercent, 0);
  assert.equal(stats.averageLatencyMs, null);
  assert.equal(stats.maxLatencyMs, null);
});

test('pings during maintenance are skipped and the window keeps the newest ones', () => {
  const indicator = new DefiYieldMatrixStatusIndicator({ windowSize: 3 });
  indicator.setStatus('maintenance');
  assert.equal(indicator.recordPing(50), null);
  assert.equal(indicator.getUptimeStats().total, 0);
  indicator.setStatus('operational');
  [10, 20, 30, 40, 50].forEach((ms) => indicator.recordPing(ms));
  assert.deepEqual(indicator.pings.map((p) => p.latencyMs), [30, 40, 50]);
  indicator.reset();
  assert.equal(indicator.getUptimeStats().total, 0);
});

test('simulateLatency follows the profile of each state', () => {
  assert.equal(simulateLatency('operational', rolls(0.5, 0)), 60);
  assert.equal(simulateLatency('operational', rolls(0.5, 1)), 180);
  assert.equal(simulateLatency('operational', rolls(0.01)), null);
  assert.equal(simulateLatency('degraded', rolls(0.5, 0.5)), 900);
  assert.equal(simulateLatency('degraded', rolls(0.19)), null);
  assert.equal(new DefiYieldMatrixStatusIndicator().slowMs, 800);
  assert.equal(simulateLatency('maintenance', rolls(0.5, 0.5)), undefined);
  assert.equal(simulateLatency('unknown'), undefined);
});
