import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FestivalHubStatusIndicator } from './status-badge.js';

test('setStatus accepts the three states and rejects anything else', () => {
  const indicator = new FestivalHubStatusIndicator();
  assert.equal(indicator.state, 'operational');
  for (const state of ['degraded', 'maintenance', 'operational']) assert.equal(indicator.setStatus(state), state);
  assert.throws(() => indicator.setStatus('offline'), RangeError);
  assert.throws(() => indicator.setStatus(undefined), RangeError);
  assert.equal(indicator.state, 'operational');
});

test('recordPing rejects latencies that are not a time or null', () => {
  const indicator = new FestivalHubStatusIndicator();
  for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, '120', undefined]) {
    assert.throws(() => indicator.recordPing(bad), RangeError);
  }
  assert.equal(indicator.getUptimeStats().total, 0);
});

test('a missed ping or a slow average turns the pill degraded, and it recovers', () => {
  const indicator = new FestivalHubStatusIndicator({ slowMs: 300, recentWindow: 3 });
  assert.equal(indicator.recordPing(80), 'operational');
  assert.equal(indicator.recordPing(null), 'degraded');
  indicator.recordPing(90);
  assert.equal(indicator.recordPing(100), 'degraded'); // the miss is still in the last 3
  assert.equal(indicator.recordPing(110), 'operational');
  indicator.recordPing(500);
  assert.equal(indicator.recordPing(500), 'degraded'); // average of 110, 500, 500 is over 300
});

test('maintenance sticks through pings and those pings do not count against uptime', () => {
  const indicator = new FestivalHubStatusIndicator();
  indicator.recordPing(50);
  indicator.setStatus('maintenance');
  assert.equal(indicator.recordPing(null), 'maintenance');
  assert.equal(indicator.recordPing(900), 'maintenance');
  const stats = indicator.getUptimeStats();
  assert.deepEqual([stats.total, stats.missed, stats.duringMaintenance, stats.uptime], [1, 0, 2, 100]);
  assert.equal(stats.lastMs, 900);
  // Leaving maintenance goes back to whatever the counted pings say.
  assert.equal(indicator.setStatus(indicator.evaluate()), 'operational');
});

test('getUptimeStats reports uptime, average, slowest and last ping', () => {
  const indicator = new FestivalHubStatusIndicator();
  assert.deepEqual(indicator.getUptimeStats(), {
    total: 0, answered: 0, missed: 0, duringMaintenance: 0, uptime: null, averageMs: null, slowestMs: null, lastMs: null,
  });
  for (const latency of [40, 60.4, null, 200, 99.6, null]) indicator.recordPing(latency);
  assert.deepEqual(indicator.getUptimeStats(), {
    total: 6, answered: 4, missed: 2, duringMaintenance: 0, uptime: 66.7, averageMs: 100, slowestMs: 200, lastMs: null,
  });
});

test('history is capped at historySize', () => {
  const indicator = new FestivalHubStatusIndicator({ historySize: 3 });
  for (const latency of [null, null, 10, 20, 30]) indicator.recordPing(latency);
  assert.equal(indicator.pings.length, 3);
  assert.equal(indicator.getUptimeStats().uptime, 100);
  assert.equal(indicator.state, 'operational');
});
