import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RealEstateLuxeStatusIndicator, simulateLatency, STATES } from './status-badge.js';

function clock(start = 1000) {
  let t = start;
  const now = () => t;
  now.tick = (ms) => { t += ms; };
  return now;
}

test('starts operational with no checks', () => {
  const indicator = new RealEstateLuxeStatusIndicator({ now: clock() });
  const stats = indicator.getUptimeStats();
  assert.equal(stats.state, 'operational');
  assert.equal(stats.label, 'Operational');
  assert.equal(stats.checks, 0);
  assert.equal(stats.uptimePercent, null);
  assert.equal(stats.averageMs, null);
  assert.equal(stats.lastPing, null);
});

test('setStatus accepts the three states, reports real changes and rejects others', () => {
  const now = clock();
  const indicator = new RealEstateLuxeStatusIndicator({ now });
  assert.equal(indicator.since, 1000);
  now.tick(500);
  assert.equal(indicator.setStatus('operational'), false);
  assert.equal(indicator.since, 1000);
  assert.equal(indicator.setStatus('degraded'), true);
  assert.equal(indicator.since, 1500);
  assert.deepEqual(Object.keys(STATES), ['operational', 'degraded', 'maintenance']);
  assert.throws(() => indicator.setStatus('down'), RangeError);
  assert.throws(() => indicator.setStatus('toString'), RangeError);
  assert.equal(indicator.state, 'degraded');
});

test('recordPing stores rounded reply times and null for no reply', () => {
  const indicator = new RealEstateLuxeStatusIndicator({ now: clock() });
  assert.deepEqual(indicator.recordPing(120.4), { ok: true, latencyMs: 120, planned: false, at: 1000 });
  assert.deepEqual(indicator.recordPing(null), { ok: false, latencyMs: null, planned: false, at: 1000 });
  assert.equal(indicator.recordPing(0).latencyMs, 0);
});

test('recordPing rejects values that are not a reply time', () => {
  const indicator = new RealEstateLuxeStatusIndicator();
  for (const bad of [-1, NaN, Infinity, '80', undefined, {}]) {
    assert.throws(() => indicator.recordPing(bad), TypeError, `value ${String(bad)}`);
  }
  assert.equal(indicator.pings.length, 0);
});

test('getUptimeStats works out uptime and reply times', () => {
  const indicator = new RealEstateLuxeStatusIndicator();
  [100, 200, null, 300].forEach((ms) => indicator.recordPing(ms));
  const stats = indicator.getUptimeStats();
  assert.equal(stats.checks, 4);
  assert.equal(stats.failed, 1);
  assert.equal(stats.uptimePercent, 75);
  assert.equal(stats.averageMs, 200);
  assert.equal(stats.fastestMs, 100);
  assert.equal(stats.slowestMs, 300);
  assert.equal(stats.lastPing.latencyMs, 300);
});

test('uptime is rounded to one decimal', () => {
  const indicator = new RealEstateLuxeStatusIndicator();
  [80, 90, null].forEach((ms) => indicator.recordPing(ms));
  assert.equal(indicator.getUptimeStats().uptimePercent, 66.7);
});

test('pings during maintenance are logged but not counted', () => {
  const indicator = new RealEstateLuxeStatusIndicator();
  indicator.recordPing(90);
  indicator.setStatus('maintenance');
  indicator.recordPing(null);
  indicator.recordPing(null);
  const stats = indicator.getUptimeStats();
  assert.equal(stats.checks, 1);
  assert.equal(stats.planned, 2);
  assert.equal(stats.uptimePercent, 100);
  assert.equal(stats.lastPing.planned, true);
});

test('only the latest pings are kept', () => {
  const indicator = new RealEstateLuxeStatusIndicator({ keep: 3 });
  [null, null, 50, 60, 70].forEach((ms) => indicator.recordPing(ms));
  assert.deepEqual(indicator.pings.map((p) => p.latencyMs), [50, 60, 70]);
  assert.equal(indicator.getUptimeStats().uptimePercent, 100);
});

test('simulateLatency gives replies that match each state', () => {
  assert.equal(simulateLatency('maintenance', () => 0.5), null);
  assert.equal(simulateLatency('operational', () => 0), 60);
  assert.equal(simulateLatency('operational', () => 1), 180);
  assert.equal(simulateLatency('degraded', () => 0.1), null);
  const values = [0.5, 1];
  assert.equal(simulateLatency('degraded', () => values.shift()), 1300);
});
