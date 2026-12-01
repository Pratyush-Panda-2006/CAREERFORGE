import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STATES, VrMetaverseHubStatusIndicator } from './status-badge.js';

test('each state has a text label and a lamp colour', () => {
  assert.deepEqual(Object.keys(STATES), ['operational', 'degraded', 'maintenance']);
  assert.deepEqual(Object.values(STATES).map((s) => s.lamp), ['green', 'amber', 'red']);
});

test('setStatus accepts known states in any case and rejects the rest', () => {
  const indicator = new VrMetaverseHubStatusIndicator();
  assert.equal(indicator.setStatus('Degraded'), true);
  assert.equal(indicator.state, 'degraded');
  for (const bad of ['offline', '', null, undefined, 'toString', '__proto__']) {
    assert.equal(indicator.setStatus(bad), false);
  }
  assert.equal(indicator.state, 'degraded');
});

test('recordPing rejects bad latencies without storing them', () => {
  const indicator = new VrMetaverseHubStatusIndicator();
  for (const bad of [-1, Number.NaN, Infinity, '80', undefined, {}]) {
    assert.equal(indicator.recordPing(bad), false);
  }
  assert.equal(indicator.pings.length, 0);
  assert.equal(indicator.recordPing(0), true);
});

test('a slow or lost ping degrades, and it takes a few good pings to recover', () => {
  const indicator = new VrMetaverseHubStatusIndicator({ slowMs: 200, recent: 3 });
  indicator.recordPing(80);
  assert.equal(indicator.state, 'operational');
  indicator.recordPing(201);
  assert.equal(indicator.state, 'degraded');
  indicator.recordPing(90);
  indicator.recordPing(90);
  assert.equal(indicator.state, 'degraded');
  indicator.recordPing(90);
  assert.equal(indicator.state, 'operational');
  indicator.recordPing(null);
  assert.equal(indicator.state, 'degraded');
});

test('maintenance sticks through pings, and once it ends the recent pings decide again', () => {
  const indicator = new VrMetaverseHubStatusIndicator();
  indicator.setStatus('maintenance');
  indicator.recordPing(40);
  indicator.recordPing(null);
  assert.equal(indicator.state, 'maintenance');
  indicator.setStatus('operational');
  indicator.recordPing(40);
  assert.equal(indicator.state, 'degraded');
});

test('getUptimeStats starts empty', () => {
  assert.deepEqual(new VrMetaverseHubStatusIndicator().getUptimeStats(), {
    pings: 0, lost: 0, uptime: null, averageMs: null, slowestMs: null, lastMs: null,
  });
});

test('getUptimeStats reports uptime and latency, leaving out maintenance pings', () => {
  const indicator = new VrMetaverseHubStatusIndicator();
  [50, 70.4, null, 300].forEach((ms) => indicator.recordPing(ms));
  indicator.setStatus('maintenance');
  indicator.recordPing(null);
  indicator.recordPing(null);
  assert.deepEqual(indicator.getUptimeStats(), {
    pings: 4, lost: 1, uptime: 75, averageMs: 140, slowestMs: 300, lastMs: null,
  });
});

test('only the newest pings are kept', () => {
  const indicator = new VrMetaverseHubStatusIndicator({ windowSize: 3 });
  [null, null, 10, 20, 30].forEach((ms) => indicator.recordPing(ms));
  const stats = indicator.getUptimeStats();
  assert.equal(stats.pings, 3);
  assert.equal(stats.uptime, 100);
  assert.equal(stats.lastMs, 30);
});
