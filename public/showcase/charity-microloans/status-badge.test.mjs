import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CharityMicroloansStatusIndicator, SLOW_MS, formatSpan, simulateCheck } from './status-badge.js';

// Fake clock moved by hand.
function stepClock(start = 0) {
  const clock = () => clock.value;
  clock.value = start;
  clock.step = (ms) => { clock.value += ms; };
  return clock;
}

test('setStatus changes state case-insensitively and skips repeats', () => {
  const clock = stepClock(100);
  const changes = [];
  const gateway = new CharityMicroloansStatusIndicator({ clock, onStatusChange: (c) => changes.push(c) });
  assert.equal(gateway.setStatus('MAINTENANCE'), true);
  assert.equal(gateway.setStatus('maintenance'), false);
  clock.step(400);
  assert.equal(gateway.setStatus('operational'), true);
  assert.equal(gateway.since, 500);
  assert.deepEqual(changes, [
    { state: 'maintenance', previous: 'operational', label: 'Maintenance' },
    { state: 'operational', previous: 'maintenance', label: 'Operational' },
  ]);
});

test('setStatus and the constructor reject unknown states', () => {
  const gateway = new CharityMicroloansStatusIndicator({ clock: stepClock() });
  for (const bad of ['down', '', null, 7, undefined]) assert.throws(() => gateway.setStatus(bad), RangeError);
  assert.equal(gateway.state, 'operational');
  assert.throws(() => new CharityMicroloansStatusIndicator({ state: 'paused' }), RangeError);
});

test('recordPing sorts each check into ok, slow, failed or planned', () => {
  const gateway = new CharityMicroloansStatusIndicator({ clock: stepClock(9) });
  assert.deepEqual(gateway.recordPing(84.6), { id: 1, at: 9, state: 'operational', latencyMs: 85, result: 'ok' });
  assert.equal(gateway.recordPing(SLOW_MS).result, 'ok', 'exactly at the limit is not slow yet');
  assert.equal(gateway.recordPing(SLOW_MS + 1).result, 'slow');
  assert.equal(gateway.recordPing(null).result, 'failed');
  gateway.setStatus('maintenance');
  assert.deepEqual(gateway.recordPing(null), { id: 5, at: 9, state: 'maintenance', latencyMs: null, result: 'planned' });
  for (const bad of [-3, Number.NaN, Infinity, '120', undefined]) assert.throws(() => gateway.recordPing(bad), TypeError);
  assert.equal(gateway.checks.length, 5);
});

test('recordPing keeps only the newest maxChecks', () => {
  const gateway = new CharityMicroloansStatusIndicator({ clock: stepClock(), maxChecks: 2 });
  [100, 110, 120].forEach((ms) => gateway.recordPing(ms));
  assert.deepEqual(gateway.checks.map((c) => [c.id, c.latencyMs]), [[2, 110], [3, 120]]);
});

test('getUptimeStats leaves planned maintenance checks out of uptime', () => {
  const gateway = new CharityMicroloansStatusIndicator({ clock: stepClock() });
  [90, 1200, null, 110].forEach((ms) => gateway.recordPing(ms));
  gateway.setStatus('maintenance');
  [null, null, null].forEach((ms) => gateway.recordPing(ms));
  const stats = gateway.getUptimeStats();
  assert.equal(stats.checks, 7);
  assert.equal(stats.counted, 4);
  assert.equal(stats.planned, 3);
  assert.deepEqual([stats.ok, stats.slow, stats.failed], [2, 1, 1]);
  assert.equal(stats.uptimePercent, 75, 'slow counts as up, the failed one does not');
  assert.equal(stats.averageMs, 467, 'average of 90, 1200 and 110');
  assert.equal(stats.lastMs, null);
  assert.equal(stats.lastResult, 'planned');
});

test('getUptimeStats adds up time spent in planned maintenance', () => {
  const clock = stepClock();
  const gateway = new CharityMicroloansStatusIndicator({ clock });
  clock.step(5000);
  gateway.setStatus('maintenance');
  clock.step(30_000);
  gateway.setStatus('degraded');
  clock.step(10_000);
  assert.equal(gateway.getUptimeStats().maintenanceMs, 30_000);
  gateway.setStatus('maintenance');
  clock.step(4000);
  assert.equal(gateway.getUptimeStats().maintenanceMs, 34_000, 'the open maintenance period counts too');
});

test('getUptimeStats with nothing counted yet gives nulls, not 100%', () => {
  const empty = new CharityMicroloansStatusIndicator({ clock: stepClock() }).getUptimeStats();
  assert.equal(empty.uptimePercent, null);
  assert.equal(empty.averageMs, null);
  assert.equal(empty.lastResult, null);
  assert.equal(empty.maintenanceMs, 0);

  const onlyPlanned = new CharityMicroloansStatusIndicator({ state: 'maintenance', clock: stepClock() });
  onlyPlanned.recordPing(null);
  assert.equal(onlyPlanned.getUptimeStats().uptimePercent, null, 'planned checks alone do not make an uptime number');
});

test('simulateCheck stays inside each state range', () => {
  assert.equal(simulateCheck('operational', () => 0), 70);
  assert.equal(simulateCheck('operational', () => 1), 160);
  assert.equal(simulateCheck('degraded', () => 0.1), null, '1 in 5 degraded checks fail');
  const rolls = [0.9, 1];
  assert.equal(simulateCheck('degraded', () => rolls.shift()), 1600);
  assert.equal(simulateCheck('maintenance', () => 0.5), null);
});

test('formatSpan shows seconds, then minutes and seconds', () => {
  assert.equal(formatSpan(0), '0s');
  assert.equal(formatSpan(-200), '0s');
  assert.equal(formatSpan(42_900), '42s');
  assert.equal(formatSpan(125_000), '2m 05s');
});
