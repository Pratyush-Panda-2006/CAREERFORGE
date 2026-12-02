import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioStatusIndicator, STATES, createPingSimulator, mulberry32 } from './status-badge.js';

test('starts operational with no pings and empty stats', () => {
  const indicator = new AgencyStudioStatusIndicator({ name: 'Client Portal' });
  assert.equal(indicator.state, 'operational');
  assert.equal(indicator.label, 'Operational');
  assert.deepEqual(indicator.getUptimeStats(), {
    total: 0, answered: 0, failed: 0, slow: 0, uptime: null, averageMs: null, p95Ms: null, lastMs: null,
  });
});

test('every state has a text label and a lamp colour', () => {
  assert.deepEqual(Object.keys(STATES), ['operational', 'degraded', 'maintenance']);
  assert.deepEqual(Object.values(STATES).map((s) => s.lamp), ['green', 'amber', 'red']);
});

test('setStatus accepts the three states and rejects anything else', () => {
  const indicator = new AgencyStudioStatusIndicator();
  assert.equal(indicator.setStatus('degraded'), 'degraded');
  assert.equal(indicator.setStatus('maintenance'), 'maintenance');
  for (const bad of ['down', '', 'toString', undefined]) assert.throws(() => indicator.setStatus(bad), RangeError);
  assert.equal(indicator.state, 'maintenance');
});

test('recordPing: one slow ping is a blip, two bad pings out of the last three is degraded', () => {
  const indicator = new AgencyStudioStatusIndicator({ slowMs: 300 });
  assert.equal(indicator.recordPing(120), 'operational');
  assert.equal(indicator.recordPing(300), 'operational');
  assert.equal(indicator.recordPing(301), 'operational');
  assert.equal(indicator.recordPing(null), 'degraded');
  assert.equal(indicator.recordPing(90), 'degraded');
  assert.equal(indicator.recordPing(80), 'operational');
});

test('the degraded rule can be tuned, e.g. any single bad ping', () => {
  const strict = new AgencyStudioStatusIndicator({ recent: 1, badLimit: 1 });
  assert.equal(strict.recordPing(null), 'degraded');
  assert.equal(strict.recordPing(40), 'operational');
});

test('recordPing rejects negative, NaN, infinite and non-number latencies', () => {
  const indicator = new AgencyStudioStatusIndicator();
  for (const bad of [-1, Number.NaN, Infinity, '120', undefined]) assert.throws(() => indicator.recordPing(bad), RangeError);
  assert.equal(indicator.getUptimeStats().total, 0);
});

test('pings during maintenance are not counted, and pings take over again afterwards', () => {
  const indicator = new AgencyStudioStatusIndicator();
  indicator.recordPing(50);
  indicator.setStatus('maintenance');
  assert.equal(indicator.recordPing(null), 'maintenance');
  assert.equal(indicator.getUptimeStats().total, 1);
  indicator.setStatus('operational');
  indicator.recordPing(900);
  assert.equal(indicator.recordPing(null), 'degraded');
  assert.equal(indicator.getUptimeStats().total, 3);
});

test('getUptimeStats works out uptime, failures, slow pings, average and p95', () => {
  const indicator = new AgencyStudioStatusIndicator({ slowMs: 300 });
  for (const ms of [100, 200, null, 400, 50, 60, 70, 80, 90, 1000]) indicator.recordPing(ms);
  assert.deepEqual(indicator.getUptimeStats(), {
    total: 10,
    answered: 9,
    failed: 1,
    slow: 2,
    uptime: 90,
    averageMs: 228,
    p95Ms: 1000,
    lastMs: 1000,
  });
});

test('uptime rounds to one decimal and only the last windowSize pings count', () => {
  const indicator = new AgencyStudioStatusIndicator({ windowSize: 3 });
  indicator.recordPing(null);
  indicator.recordPing(null);
  indicator.recordPing(10);
  assert.equal(indicator.getUptimeStats().uptime, 33.3);
  indicator.recordPing(12.6);
  indicator.recordPing(20);
  assert.deepEqual(indicator.pings, [10, 13, 20]);
  assert.equal(indicator.getUptimeStats().uptime, 100);
});

test('the simulator is repeatable for a seed and stays in range', () => {
  const a = createPingSimulator({ seed: 7 });
  const b = createPingSimulator({ seed: 7 });
  const first = Array.from({ length: 200 }, a);
  assert.deepEqual(first, Array.from({ length: 200 }, b));
  assert.ok(first.every((ms) => ms === null || (Number.isInteger(ms) && ms >= 80)));
  assert.ok(first.some((ms) => ms === null));
  assert.ok(first.some((ms) => ms !== null && ms > 300));
  const random = mulberry32(1);
  assert.ok(Array.from({ length: 50 }, random).every((n) => n >= 0 && n < 1));
});

test('a simulator with no failure or spike chance always answers fast', () => {
  const steady = createPingSimulator({ seed: 3, baseMs: 20, jitterMs: 10, slowChance: 0, failChance: 0 });
  const indicator = new AgencyStudioStatusIndicator();
  for (let i = 0; i < 40; i += 1) indicator.recordPing(steady());
  assert.equal(indicator.state, 'operational');
  assert.equal(indicator.getUptimeStats().uptime, 100);
  assert.ok(indicator.getUptimeStats().p95Ms <= 30);
});
