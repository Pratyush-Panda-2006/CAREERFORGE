import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GamingEsportsHubStatusIndicator, STATES, overallStatus, simulateLatency } from './status-badge.js';

// Clock that moves 1 second every time it is read.
function clock(start = 1_000_000) {
  let t = start;
  return () => (t += 1000);
}

const indicator = (options = {}) => new GamingEsportsHubStatusIndicator({ service: 'Match servers', now: clock(), ...options });

test('setStatus switches between the three states, any casing, and reports changes', () => {
  const changes = [];
  const ind = indicator({ onChange: (change) => changes.push(change) });
  const startedAt = ind.since;
  assert.equal(ind.setStatus('Degraded'), true);
  assert.equal(ind.state, 'degraded');
  assert.ok(ind.since > startedAt, 'since moves to the time of the change');
  assert.equal(ind.setStatus('degraded'), false, 'same state is not a change');
  assert.equal(ind.setStatus(' MAINTENANCE '), true);
  assert.deepEqual(changes.map((c) => [c.previous, c.state, c.label]), [
    ['operational', 'degraded', 'Degraded'],
    ['degraded', 'maintenance', 'Maintenance'],
  ]);
});

test('setStatus and the constructor reject unknown states', () => {
  const ind = indicator();
  assert.throws(() => ind.setStatus('offline'), RangeError);
  assert.throws(() => ind.setStatus(undefined), RangeError);
  assert.equal(ind.state, 'operational');
  assert.throws(() => new GamingEsportsHubStatusIndicator({ state: 'green' }), RangeError);
});

test('recordPing stores rounded latency, lost pings as null, and rejects bad input', () => {
  const ind = indicator();
  assert.deepEqual(ind.recordPing(23.6), { at: ind.samples[0].at, latencyMs: 24, ok: true, state: 'operational' });
  assert.equal(ind.recordPing(null).ok, false);
  assert.equal(ind.recordPing(0).latencyMs, 0);
  for (const bad of [-1, Number.NaN, Infinity, '30', undefined]) {
    assert.throws(() => ind.recordPing(bad), TypeError);
  }
  assert.equal(ind.samples.length, 3);
});

test('recordPing keeps only the newest maxSamples pings', () => {
  const ind = indicator({ maxSamples: 3 });
  [10, 20, 30, 40, 50].forEach((ms) => ind.recordPing(ms));
  assert.deepEqual(ind.samples.map((s) => s.latencyMs), [30, 40, 50]);
});

test('getUptimeStats with no pings gives nulls instead of a fake 100%', () => {
  const stats = indicator().getUptimeStats();
  assert.equal(stats.samples, 0);
  assert.equal(stats.uptimePercent, null);
  assert.equal(stats.avgLatencyMs, null);
  assert.equal(stats.lastLatencyMs, null);
  assert.equal(stats.label, STATES.operational.label);
});

test('getUptimeStats counts lost pings and maintenance time as down', () => {
  const ind = indicator();
  [20, 30, 40].forEach((ms) => ind.recordPing(ms));
  ind.setStatus('degraded');
  ind.recordPing(210);
  ind.recordPing(null);
  ind.setStatus('maintenance');
  ind.recordPing(25); // answered, but planned downtime does not count as up
  const stats = ind.getUptimeStats();
  assert.equal(stats.samples, 6);
  assert.equal(stats.up, 4);
  assert.equal(stats.lost, 1);
  assert.equal(stats.uptimePercent, 66.7);
  assert.equal(stats.avgLatencyMs, 65); // (20 + 30 + 40 + 210 + 25) / 5
  assert.equal(stats.minLatencyMs, 20);
  assert.equal(stats.maxLatencyMs, 210);
  assert.equal(stats.lastLatencyMs, 25);
  assert.equal(stats.state, 'maintenance');
});

test('simulateLatency follows the state ranges', () => {
  assert.equal(simulateLatency('operational', () => 0), 18);
  assert.equal(simulateLatency('operational', () => 0.999), 45);
  assert.equal(simulateLatency('degraded', () => 0.1), null, 'low roll is a lost ping');
  const rolls = [0.5, 0.5];
  assert.equal(simulateLatency('degraded', () => rolls.shift()), 260);
  assert.equal(simulateLatency('maintenance', () => 0.5), null);
});

test('overallStatus picks the worst state', () => {
  assert.equal(overallStatus([]), 'operational');
  assert.equal(overallStatus(['operational', 'degraded', 'operational']), 'degraded');
  assert.equal(overallStatus(['degraded', 'maintenance']), 'maintenance');
});
