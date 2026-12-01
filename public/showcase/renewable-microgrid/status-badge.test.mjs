import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RenewableMicrogridStatusIndicator,
  STATUS_STATES,
  simulateLatency,
  formatPercent,
  formatLatency,
} from './status-badge.js';

const clock = () => {
  let t = 1_700_000_000_000;
  return () => (t += 1000);
};

test('setStatus accepts the three states, ignores case and flags real changes', () => {
  const indicator = new RenewableMicrogridStatusIndicator();
  assert.equal(indicator.state, 'operational');
  assert.deepEqual(indicator.setStatus('Degraded'), { state: 'degraded', label: 'Degraded', changed: true });
  assert.equal(indicator.setStatus('degraded').changed, false);
  assert.equal(indicator.setStatus(' maintenance ').label, 'Maintenance');
  assert.deepEqual(Object.keys(STATUS_STATES), ['operational', 'degraded', 'maintenance']);
});

test('setStatus rejects unknown states and keeps the old one', () => {
  const indicator = new RenewableMicrogridStatusIndicator({ state: 'degraded' });
  assert.throws(() => indicator.setStatus('offline'), RangeError);
  assert.throws(() => indicator.setStatus(undefined), RangeError);
  assert.equal(indicator.state, 'degraded');
});

test('recordPing stores latency, state, time and the slow flag', () => {
  const indicator = new RenewableMicrogridStatusIndicator({ now: clock(), slowMs: 250 });
  const fast = indicator.recordPing(31.6);
  assert.equal(fast.latencyMs, 32);
  assert.equal(fast.state, 'operational');
  assert.equal(fast.slow, false);
  assert.equal(fast.missed, false);
  assert.equal(typeof fast.at, 'number');
  assert.equal(indicator.recordPing(400).slow, true);
  const missed = indicator.recordPing(null);
  assert.equal(missed.missed, true);
  assert.equal(missed.latencyMs, null);
});

test('recordPing throws on bad latency values', () => {
  const indicator = new RenewableMicrogridStatusIndicator();
  for (const bad of [-1, Number.NaN, Infinity, '20', undefined]) {
    assert.throws(() => indicator.recordPing(bad), TypeError);
  }
  assert.equal(indicator.pings.length, 0);
});

test('getUptimeStats with no pings returns null figures instead of a fake 100%', () => {
  const stats = new RenewableMicrogridStatusIndicator().getUptimeStats();
  assert.equal(stats.totalPings, 0);
  assert.equal(stats.uptimePercent, null);
  assert.equal(stats.avgLatencyMs, null);
  assert.equal(stats.lastLatencyMs, null);
  assert.equal(formatPercent(stats.uptimePercent), 'No data');
  assert.equal(formatLatency(stats.avgLatencyMs), 'n/a');
});

test('getUptimeStats counts misses as downtime and leaves maintenance pings out', () => {
  const indicator = new RenewableMicrogridStatusIndicator();
  indicator.recordPing(20);
  indicator.recordPing(40);
  indicator.recordPing(null);
  indicator.setStatus('degraded');
  indicator.recordPing(300);
  indicator.setStatus('maintenance');
  indicator.recordPing(null);
  indicator.recordPing(null);

  const stats = indicator.getUptimeStats();
  assert.equal(stats.totalPings, 6);
  assert.equal(stats.countedPings, 4);
  assert.equal(stats.maintenancePings, 2);
  assert.equal(stats.missedPings, 1);
  assert.equal(stats.slowPings, 1);
  assert.equal(stats.uptimePercent, 75);
  assert.equal(stats.avgLatencyMs, 120);
  assert.equal(stats.maxLatencyMs, 300);
  assert.equal(stats.lastLatencyMs, null);
  assert.equal(stats.label, 'Maintenance');
});

test('the ping window keeps only the newest pings', () => {
  const indicator = new RenewableMicrogridStatusIndicator({ windowSize: 3 });
  [10, 20, 30, 40, 50].forEach((ms) => indicator.recordPing(ms));
  assert.deepEqual(indicator.pings.map((p) => p.latencyMs), [30, 40, 50]);
  indicator.clear();
  assert.equal(indicator.getUptimeStats().totalPings, 0);
});

test('simulateLatency follows the state profile', () => {
  assert.equal(simulateLatency('operational', () => 0.5), 33);
  assert.equal(simulateLatency('degraded', () => 0.5), 340);
  assert.equal(simulateLatency('maintenance', () => 0.1), null);
  assert.equal(simulateLatency('operational', () => 0.01), null);
});
