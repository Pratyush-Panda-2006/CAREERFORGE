import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  RoboticsAutomataStatusIndicator,
  STATES,
  percentile,
  summarizeFleet,
  simulatePing,
  formatDuration,
  formatMs,
} from './status-badge.js';

// A clock the test moves by hand.
const manualClock = (start = 1_000_000) => {
  let t = start;
  const now = () => t;
  now.advance = (ms) => { t += ms; };
  return now;
};

test('setStatus switches between the three states and reports real changes', () => {
  const arm = new RoboticsAutomataStatusIndicator();
  assert.equal(arm.state, 'operational');
  assert.equal(arm.setStatus('degraded'), true);
  assert.equal(arm.setStatus('degraded'), false);
  assert.equal(arm.setStatus('maintenance'), true);
  assert.deepEqual(Object.keys(STATES), ['operational', 'degraded', 'maintenance']);
  assert.deepEqual(Object.values(STATES).map((s) => s.tone), ['green', 'amber', 'red']);
});

test('setStatus throws on an unknown state and keeps the current one', () => {
  const arm = new RoboticsAutomataStatusIndicator({ state: 'degraded' });
  for (const bad of ['offline', 'Operational', '', undefined, 'toString']) {
    assert.throws(() => arm.setStatus(bad), RangeError);
  }
  assert.equal(arm.state, 'degraded');
});

test('time in each state adds up, including the state it is in now', () => {
  const now = manualClock();
  const arm = new RoboticsAutomataStatusIndicator({ now });
  now.advance(30_000);
  arm.setStatus('degraded');
  now.advance(5_000);
  arm.setStatus('maintenance');
  now.advance(12_000);
  arm.setStatus('operational');
  now.advance(3_000);
  assert.deepEqual(arm.getUptimeStats().timeInState, { operational: 33_000, degraded: 5_000, maintenance: 12_000 });
});

test('recordPing stores rounded latency, timeouts and the slow flag', () => {
  const vision = new RoboticsAutomataStatusIndicator({ slowMs: 100 });
  assert.deepEqual(
    (({ latencyMs, ok, slow, state }) => ({ latencyMs, ok, slow, state }))(vision.recordPing(54.6)),
    { latencyMs: 55, ok: true, slow: false, state: 'operational' },
  );
  assert.equal(vision.recordPing(240).slow, true);
  const lost = vision.recordPing(null);
  assert.equal(lost.ok, false);
  assert.equal(lost.latencyMs, null);
});

test('recordPing rejects negative, non-finite and non-number latency', () => {
  const plc = new RoboticsAutomataStatusIndicator();
  for (const bad of [-5, Number.NaN, Infinity, '30', undefined, {}]) {
    assert.throws(() => plc.recordPing(bad), TypeError);
  }
  assert.equal(plc.pings.length, 0);
});

test('getUptimeStats: no pings means no numbers, not a made up 100%', () => {
  const stats = new RoboticsAutomataStatusIndicator().getUptimeStats();
  assert.equal(stats.uptimePercent, null);
  assert.equal(stats.p50Ms, null);
  assert.equal(stats.p95Ms, null);
  assert.equal(stats.lastPing, null);
  assert.equal(formatMs(stats.p95Ms), 'n/a');
});

test('getUptimeStats counts timeouts as downtime and skips maintenance pings', () => {
  const arm = new RoboticsAutomataStatusIndicator();
  [10, 12, 14, null, 40].forEach((ms) => arm.recordPing(ms));
  arm.setStatus('maintenance');
  arm.recordPing(null);
  arm.recordPing(null);
  const stats = arm.getUptimeStats();
  assert.equal(stats.pings, 7);
  assert.equal(stats.counted, 5);
  assert.equal(stats.missed, 1);
  assert.equal(stats.uptimePercent, 80);
  assert.equal(stats.p50Ms, 12);
  assert.equal(stats.p95Ms, 40);
  assert.equal(stats.lastPing.ok, false);
});

test('the ping window keeps only the newest maxPings', () => {
  const arm = new RoboticsAutomataStatusIndicator({ maxPings: 3 });
  [1, 2, 3, 4, 5].forEach((ms) => arm.recordPing(ms));
  assert.deepEqual(arm.pings.map((p) => p.latencyMs), [3, 4, 5]);
});

test('percentile uses the nearest rank', () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([7], 95), 7);
  assert.equal(percentile([5, 1, 4, 2, 3], 50), 3);
  const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(hundred, 95), 95);
  assert.equal(percentile(hundred, 0), 1);
});

test('summarizeFleet lets the worst state set the colour and lists the counts', () => {
  const make = (state) => new RoboticsAutomataStatusIndicator({ state });
  assert.deepEqual(summarizeFleet([make('operational'), make('operational')]).text, 'All systems operational');
  const one = summarizeFleet([make('operational'), make('degraded'), make('operational')]);
  assert.equal(one.text, '1 service degraded');
  assert.equal(one.tone, 'amber');
  const mixed = summarizeFleet([make('degraded'), make('maintenance'), make('degraded')]);
  assert.equal(mixed.text, '2 services degraded, 1 in maintenance');
  assert.equal(mixed.state, 'maintenance');
  assert.equal(mixed.tone, 'red');
});

test('simulatePing follows the state and formatDuration reads well', () => {
  assert.equal(simulatePing(20, 'operational', () => 0.5), 20);
  assert.equal(simulatePing(20, 'degraded', () => 0.5), 100);
  assert.equal(simulatePing(20, 'maintenance', () => 0.2), null);
  assert.equal(formatDuration(9_400), '9s');
  assert.equal(formatDuration(125_000), '2m 05s');
});
