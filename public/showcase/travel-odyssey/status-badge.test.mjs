import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TravelOdysseyStatusIndicator, STATES, simulatePing, formatAgo } from './status-badge.js';

// A clock the test moves by hand.
function clock(start = 1_000_000) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => { t += ms; };
  return now;
}

// Returns the values in order, then repeats the last one.
const sequence = (...values) => {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
};

test('starts operational with no checks and a null uptime', () => {
  const indicator = new TravelOdysseyStatusIndicator({ service: 'Voyage booking' });
  const stats = indicator.getUptimeStats();
  assert.equal(stats.state, 'operational');
  assert.equal(stats.label, 'Operational');
  assert.equal(stats.checks, 0);
  assert.equal(stats.uptimePercent, null);
  assert.equal(stats.averageMs, null);
  assert.equal(stats.lastOk, null);
  assert.equal(new TravelOdysseyStatusIndicator({ state: 'exploded' }).state, 'operational', 'unknown start state falls back');
});

test('setStatus switches state, tells the listener and records when it changed', () => {
  const now = clock();
  const events = [];
  const indicator = new TravelOdysseyStatusIndicator({ service: 'Itinerary sync', now, onStatusChange: (event) => events.push(event) });
  now.advance(5000);
  assert.equal(indicator.setStatus('  Degraded '), true, 'trims and ignores case');
  assert.equal(indicator.state, 'degraded');
  assert.equal(indicator.getUptimeStats().changedAt, 1_005_000);
  assert.deepEqual(events, [{ service: 'Itinerary sync', state: 'degraded', previous: 'operational', label: 'Degraded' }]);
  assert.equal(indicator.setStatus('degraded'), false, 'same state is not a change');
  assert.equal(indicator.setStatus('offline'), false, 'unknown names are ignored');
  assert.equal(indicator.setStatus(undefined), false);
  assert.equal(events.length, 1);
  assert.deepEqual(Object.keys(STATES), ['operational', 'degraded', 'maintenance']);
});

test('recordPing stores answers and timeouts, rounds latency and marks slow pings', () => {
  const indicator = new TravelOdysseyStatusIndicator({ slowMs: 800, now: clock() });
  assert.deepEqual(indicator.recordPing(72.6), { at: 1_000_000, state: 'operational', ok: true, latencyMs: 73, slow: false });
  assert.equal(indicator.recordPing(950).slow, true);
  assert.deepEqual(indicator.recordPing(null), { at: 1_000_000, state: 'operational', ok: false, latencyMs: null, slow: false });
  assert.equal(indicator.recordPing(0).ok, true, '0 ms is a valid answer');
});

test('recordPing rejects values that are not a latency or null', () => {
  const indicator = new TravelOdysseyStatusIndicator();
  for (const bad of [-1, Number.NaN, Infinity, '80', undefined, {}]) {
    assert.throws(() => indicator.recordPing(bad), TypeError, `value ${String(bad)}`);
  }
  assert.equal(indicator.pings.length, 0);
});

test('getUptimeStats works out uptime and latency numbers from the window', () => {
  const indicator = new TravelOdysseyStatusIndicator();
  [60, 80, null, 100].forEach((ms) => indicator.recordPing(ms));
  const stats = indicator.getUptimeStats();
  assert.equal(stats.uptimePercent, 75);
  assert.equal(stats.missed, 1);
  assert.equal(stats.averageMs, 80);
  assert.equal(stats.fastestMs, 60);
  assert.equal(stats.slowestMs, 100);
  assert.equal(stats.lastMs, 100);
  assert.equal(stats.lastOk, true);
});

test('uptime rounds down, so one missed check never shows as 100%', () => {
  const indicator = new TravelOdysseyStatusIndicator({ windowSize: 2000 });
  for (let i = 0; i < 1999; i += 1) indicator.recordPing(50);
  indicator.recordPing(null);
  assert.equal(indicator.getUptimeStats().uptimePercent, 99.9);
  const third = new TravelOdysseyStatusIndicator();
  [50, 50, null].forEach((ms) => third.recordPing(ms));
  assert.equal(third.getUptimeStats().uptimePercent, 66.6);
});

test('checks during maintenance are kept but not counted against uptime', () => {
  const indicator = new TravelOdysseyStatusIndicator();
  indicator.recordPing(70);
  indicator.recordPing(90);
  indicator.setStatus('maintenance');
  indicator.recordPing(null);
  indicator.recordPing(null);
  let stats = indicator.getUptimeStats();
  assert.equal(stats.checks, 4);
  assert.equal(stats.maintenanceChecks, 2);
  assert.equal(stats.countedChecks, 2);
  assert.equal(stats.uptimePercent, 100);
  assert.equal(stats.lastOk, false);

  const fresh = new TravelOdysseyStatusIndicator({ state: 'maintenance' });
  fresh.recordPing(null);
  stats = fresh.getUptimeStats();
  assert.equal(stats.uptimePercent, null, 'nothing counted yet');
  assert.equal(stats.missed, 0);
});

test('the window keeps only the newest checks', () => {
  const indicator = new TravelOdysseyStatusIndicator({ windowSize: 3 });
  [null, null, 40, 50, 60].forEach((ms) => indicator.recordPing(ms));
  const stats = indicator.getUptimeStats();
  assert.equal(stats.checks, 3);
  assert.equal(stats.uptimePercent, 100, 'the two old timeouts dropped out');
  assert.deepEqual(indicator.pings.map((ping) => ping.latencyMs), [40, 50, 60]);
});

test('simulatePing follows the state: normal range, slower and lossy, or silent', () => {
  assert.equal(simulatePing('operational', [45, 110], sequence(0.5, 0.5)), 78);
  assert.equal(simulatePing('operational', [45, 110], sequence(0.01)), null, '2% of operational pings get lost');
  assert.equal(simulatePing('degraded', [45, 110], sequence(0.5, 0, 0)), 135, 'base 45 times 3');
  assert.equal(simulatePing('degraded', [45, 110], sequence(0.1)), null, '15% of degraded pings get lost');
  assert.equal(simulatePing('maintenance', [45, 110], () => 0.9), null);
});

test('formatAgo gives short durations', () => {
  assert.equal(formatAgo(0), '0s');
  assert.equal(formatAgo(-500), '0s');
  assert.equal(formatAgo(42_000), '42s');
  assert.equal(formatAgo(125_000), '2m 5s');
  assert.equal(formatAgo(3_780_000), '1h 3m');
});
