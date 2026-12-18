import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumForgeStatusIndicator, formatDuration, simulatePing } from './status-badge.js';

// A clock the test moves by hand.
function manualClock(start = 0) {
  const clock = () => clock.now;
  clock.now = start;
  clock.advance = (ms) => { clock.now += ms; };
  return clock;
}

test('setStatus moves between states, ignores repeats and reports each change', () => {
  const changes = [];
  const clock = manualClock();
  const status = new QuantumForgeStatusIndicator({ clock, onChange: (change) => changes.push(change) });
  clock.advance(1000);
  assert.equal(status.setStatus('degraded'), true);
  assert.equal(status.setStatus('Degraded'), false);
  assert.equal(status.setStatus('maintenance'), true);
  assert.equal(status.state, 'maintenance');
  assert.deepEqual(changes, [
    { state: 'degraded', previous: 'operational', label: 'Degraded' },
    { state: 'maintenance', previous: 'degraded', label: 'Maintenance' },
  ]);
  assert.deepEqual(status.periods.map((p) => [p.state, p.start, p.end]), [
    ['operational', 0, 1000],
    ['degraded', 1000, 1000],
    ['maintenance', 1000, null],
  ]);
});

test('setStatus and the constructor reject unknown states', () => {
  const status = new QuantumForgeStatusIndicator({ clock: manualClock() });
  for (const bad of ['offline', '', 42, null]) assert.throws(() => status.setStatus(bad), RangeError);
  assert.equal(status.state, 'operational');
  assert.throws(() => new QuantumForgeStatusIndicator({ state: 'up' }), RangeError);
});

test('recordPing stores latency or a timeout, tags the state and keeps the newest pings', () => {
  const clock = manualClock(500);
  const status = new QuantumForgeStatusIndicator({ clock, maxPings: 3 });
  assert.deepEqual(status.recordPing(18.26), { at: 500, state: 'operational', latencyMs: 18.3 });
  status.setStatus('maintenance');
  assert.deepEqual(status.recordPing(null), { at: 500, state: 'maintenance', latencyMs: null });
  status.recordPing(20);
  status.recordPing(21);
  assert.deepEqual(status.pings.map((p) => p.latencyMs), [null, 20, 21]);
  for (const bad of [-5, Number.NaN, Infinity, '20', undefined]) assert.throws(() => status.recordPing(bad), TypeError);
});

test('getUptimeStats is time based: degraded counts as up, maintenance as down', () => {
  const clock = manualClock();
  const status = new QuantumForgeStatusIndicator({ clock });
  clock.advance(60_000);
  status.setStatus('degraded');
  clock.advance(20_000);
  status.setStatus('maintenance');
  clock.advance(20_000);
  const stats = status.getUptimeStats();
  assert.deepEqual(stats.timeInState, { operational: 60_000, degraded: 20_000, maintenance: 20_000 });
  assert.equal(stats.observedMs, 100_000);
  assert.equal(stats.uptimePercent, 80);
  assert.equal(stats.since, 80_000);
  clock.advance(100_000);
  assert.equal(status.getUptimeStats().uptimePercent, 40, 'the open period keeps growing with the clock');
});

test('getUptimeStats ping numbers: average, 95th percentile, jitter and timeouts', () => {
  const status = new QuantumForgeStatusIndicator({ clock: manualClock() });
  [10, 20, null, 30, 20].forEach((ms) => status.recordPing(ms));
  const stats = status.getUptimeStats();
  assert.equal(stats.pings, 5);
  assert.equal(stats.timeouts, 1);
  assert.equal(stats.averageMs, 20);
  assert.equal(stats.p95Ms, 30);
  assert.equal(stats.jitterMs, 10, 'mean of |20-10|, |30-20|, |20-30|');
  assert.equal(stats.lastMs, 20);
});

test('getUptimeStats before any time or pings gives nulls, not made-up numbers', () => {
  const stats = new QuantumForgeStatusIndicator({ clock: manualClock() }).getUptimeStats();
  assert.equal(stats.uptimePercent, null);
  assert.equal(stats.averageMs, null);
  assert.equal(stats.p95Ms, null);
  assert.equal(stats.jitterMs, null);
  assert.equal(stats.lastMs, null);
  assert.equal(stats.label, 'Operational');
});

test('simulatePing stays inside each state range', () => {
  assert.equal(simulatePing('operational', () => 0), 12);
  assert.equal(simulatePing('operational', () => 1), 30);
  assert.equal(simulatePing('degraded', () => 0.05), null);
  const rolls = [0.5, 1];
  assert.equal(simulatePing('degraded', () => rolls.shift()), 260);
  assert.equal(simulatePing('maintenance'), null);
});

test('formatDuration picks a short readable unit', () => {
  assert.equal(formatDuration(0), '0s');
  assert.equal(formatDuration(-50), '0s');
  assert.equal(formatDuration(45_400), '45s');
  assert.equal(formatDuration(125_000), '2m 5s');
  assert.equal(formatDuration(3_780_000), '1h 3m');
});

test('isOperational reflects current service state', () => {
  const indicator = new QuantumForgeStatusIndicator();
  assert.equal(indicator.isOperational(), true);
  indicator.setStatus('degraded');
  assert.equal(indicator.isOperational(), false);
});
