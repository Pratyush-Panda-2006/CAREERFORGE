import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CulinaryBistroStatusIndicator, STATES, formatAgo, simulatePing } from './status-badge.js';

function build(options = {}) {
  let clock = 1000;
  const indicator = new CulinaryBistroStatusIndicator({ now: () => clock, ...options });
  return { indicator, tick: (ms) => { clock += ms; } };
}

// Repeats the given values, so simulatePing can be checked without real randomness.
const sequence = (...values) => {
  let i = 0;
  return () => values[i++ % values.length];
};

test('starts operational with no ping data', () => {
  const { indicator } = build();
  assert.equal(indicator.getStatus().label, 'Operational');
  assert.equal(indicator.getStatus().tone, 'green');
  const stats = indicator.getUptimeStats();
  assert.equal(stats.total, 0);
  assert.equal(stats.uptimePercent, null);
  assert.equal(stats.avgLatencyMs, null);
  assert.equal(stats.lastPing, null);
});

test('setStatus switches state, accepts any case and records when it changed', () => {
  const { indicator, tick } = build();
  tick(500);
  assert.equal(indicator.setStatus('Degraded').tone, 'amber');
  assert.equal(indicator.getStatus().changedAt, 1500);
  tick(500);
  indicator.setStatus('degraded');
  assert.equal(indicator.getStatus().changedAt, 1500, 'same state keeps the old time');
  assert.equal(indicator.setStatus('maintenance').label, 'Maintenance');
  assert.equal(STATES.maintenance.tone, 'red');
});

test('setStatus rejects unknown states and leaves the badge as it was', () => {
  const { indicator } = build();
  assert.throws(() => indicator.setStatus('on fire'), RangeError);
  assert.throws(() => indicator.setStatus('toString'), RangeError);
  assert.throws(() => indicator.setStatus(), RangeError);
  assert.equal(indicator.state, 'operational');
});

test('recordPing counts timeouts and bad values as failed pings', () => {
  const { indicator } = build({ timeoutMs: 1000 });
  assert.deepEqual(indicator.recordPing(120.4), { ok: true, latencyMs: 120, at: 1000 });
  assert.equal(indicator.recordPing(0).ok, true);
  assert.equal(indicator.recordPing(1000).ok, true);
  for (const bad of [1001, -5, NaN, Infinity, null, undefined, 'abc']) {
    assert.equal(indicator.recordPing(bad).ok, false, `${bad} should fail`);
  }
  const stats = indicator.getUptimeStats();
  assert.equal(stats.total, 10);
  assert.equal(stats.successful, 3);
  assert.equal(stats.failed, 7);
  assert.equal(stats.uptimePercent, 30);
});

test('getUptimeStats works out uptime, average and slowest ping', () => {
  const { indicator } = build();
  [100, 200, null, 300].forEach((ms) => indicator.recordPing(ms));
  const stats = indicator.getUptimeStats();
  assert.equal(stats.uptimePercent, 75);
  assert.equal(stats.avgLatencyMs, 200);
  assert.equal(stats.maxLatencyMs, 300);
  assert.deepEqual(stats.lastPing, { ok: true, latencyMs: 300, at: 1000 });
});

test('only the last windowSize pings count', () => {
  const { indicator } = build({ windowSize: 3 });
  [null, null, 50, 60, 70].forEach((ms) => indicator.recordPing(ms));
  const stats = indicator.getUptimeStats();
  assert.equal(stats.total, 3);
  assert.equal(stats.uptimePercent, 100);
  assert.deepEqual(indicator.getPings().map((p) => p.latencyMs), [50, 60, 70]);
});

test('uptime is rounded to one decimal', () => {
  const { indicator } = build();
  [10, 10, null].forEach((ms) => indicator.recordPing(ms));
  assert.equal(indicator.getUptimeStats().uptimePercent, 66.7);
});

test('simulatePing follows the state', () => {
  assert.equal(simulatePing('maintenance', () => 0.5), null);
  assert.equal(simulatePing('operational', sequence(0.5, 0.5)), 110);
  assert.equal(simulatePing('operational', () => 0.01), null);
  assert.equal(simulatePing('degraded', sequence(0.5, 0.5)), 730);
  assert.equal(simulatePing('degraded', () => 0.1), null);
});

test('formatAgo gives short relative times', () => {
  assert.equal(formatAgo(1200), 'just now');
  assert.equal(formatAgo(-50), 'just now');
  assert.equal(formatAgo(12_000), '12 s ago');
  assert.equal(formatAgo(150_000), '3 min ago');
});
