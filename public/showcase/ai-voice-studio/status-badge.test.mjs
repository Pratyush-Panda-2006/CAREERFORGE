import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiVoiceStudioStatusIndicator, STATES, formatUptime, percentile } from './status-badge.js';

// A clock that moves one second per ping, so lastAt is predictable.
const clock = (start = 1_700_000_000_000) => {
  let t = start;
  return () => (t += 1000);
};

const make = (options = {}) => {
  const changes = [];
  const indicator = new AiVoiceStudioStatusIndicator({ now: clock(), slowMs: 200, onChange: (change) => changes.push(change), ...options });
  return { indicator, changes };
};

test('starts operational with empty stats and no fake 100% uptime', () => {
  const { indicator } = make({ service: 'Speech synthesis' });
  const stats = indicator.getUptimeStats();
  assert.equal(indicator.state, 'operational');
  assert.equal(stats.label, 'Operational');
  assert.equal(stats.service, 'Speech synthesis');
  assert.deepEqual([stats.total, stats.uptime, stats.avgMs, stats.p95Ms, stats.lastAt], [0, null, null, null, null]);
  assert.equal(formatUptime(stats.uptime), 'No pings yet');
});

test('the three states map to green, amber and red lamps', () => {
  assert.deepEqual(Object.keys(STATES), ['operational', 'degraded', 'maintenance']);
  assert.deepEqual(Object.values(STATES).map((s) => s.lamp), ['green', 'amber', 'red']);
});

test('setStatus accepts known states in any case and reports real changes only', () => {
  const { indicator, changes } = make();
  assert.equal(indicator.setStatus('Maintenance'), true);
  assert.equal(indicator.state, 'maintenance');
  assert.equal(indicator.setStatus('maintenance'), false, 'same state is not a change');
  assert.equal(indicator.setStatus('offline'), false);
  assert.equal(indicator.setStatus(null), false);
  assert.equal(indicator.state, 'maintenance');
  assert.deepEqual(changes, [{ service: 'Speech synthesis', state: 'maintenance', previous: 'operational', auto: false }]);
});

test('recordPing stores rounded latency and counts junk or slow answers as failures', () => {
  const { indicator } = make({ timeoutMs: 2000 });
  assert.deepEqual(indicator.recordPing(41.6), { at: 1_700_000_001_000, ok: true, ms: 42 });
  for (const bad of [null, undefined, Number.NaN, -5, Infinity, 2500, '40']) {
    assert.equal(indicator.recordPing(bad).ok, false, `latency ${String(bad)}`);
  }
  const stats = indicator.getUptimeStats();
  assert.deepEqual([stats.total, stats.succeeded, stats.failed], [8, 1, 7]);
});

test('getUptimeStats works out uptime, average, p95 and the last ping', () => {
  const { indicator } = make({ slowMs: 1000 });
  [40, 60, 50, null, 70, 30, 45, 55, 65, 35].forEach((ms) => indicator.recordPing(ms));
  const stats = indicator.getUptimeStats();
  assert.equal(stats.uptime, 90);
  assert.equal(stats.avgMs, 50);
  assert.equal(stats.p95Ms, 70);
  assert.equal(stats.lastMs, 35);
  assert.equal(stats.lastOk, true);
  assert.equal(stats.lastAt, 1_700_000_010_000);
  assert.equal(formatUptime(stats.uptime), '90.00% up');
});

test('uptime keeps two decimals', () => {
  const { indicator } = make({ slowMs: 1000 });
  [10, 10, null].forEach((ms) => indicator.recordPing(ms));
  assert.equal(indicator.getUptimeStats().uptime, 66.67);
});

test('the ping window is capped and old pings fall off', () => {
  const { indicator } = make({ windowSize: 10, slowMs: 1000 });
  for (let i = 0; i < 4; i += 1) indicator.recordPing(null);
  for (let i = 0; i < 10; i += 1) indicator.recordPing(20);
  const stats = indicator.getUptimeStats();
  assert.equal(stats.total, 10);
  assert.equal(stats.uptime, 100, 'the early failures are outside the window now');
});

test('two failures in the last five pings turn it degraded, three clean pings bring it back', () => {
  const { indicator, changes } = make();
  [50, null, 50, null].forEach((ms) => indicator.recordPing(ms));
  assert.equal(indicator.state, 'degraded');
  assert.equal(changes.at(-1).auto, true);
  [50, 50].forEach((ms) => indicator.recordPing(ms));
  assert.equal(indicator.state, 'degraded', 'two clean pings are not enough yet');
  indicator.recordPing(50);
  assert.equal(indicator.state, 'operational', 'three clean pings in a row clear it');
  assert.deepEqual(changes.map((c) => c.state), ['degraded', 'operational']);
});

test('slow answers alone are enough to mark it degraded', () => {
  const { indicator } = make({ slowMs: 200 });
  [180, 190, 900].forEach((ms) => indicator.recordPing(ms));
  assert.equal(indicator.state, 'degraded');
});

test('a Degraded set by hand stays until someone changes it', () => {
  const { indicator } = make();
  indicator.setStatus('degraded');
  for (let i = 0; i < 8; i += 1) indicator.recordPing(40);
  assert.equal(indicator.state, 'degraded');
  indicator.setStatus('operational');
  assert.equal(indicator.state, 'operational');
});

test('maintenance skips pings so planned downtime does not hurt uptime', () => {
  const { indicator } = make({ slowMs: 1000 });
  [40, 40].forEach((ms) => indicator.recordPing(ms));
  indicator.setStatus('maintenance');
  assert.equal(indicator.recordPing(null), null);
  assert.equal(indicator.recordPing(40), null);
  assert.equal(indicator.getUptimeStats().total, 2);
  assert.equal(indicator.getUptimeStats().uptime, 100);
  indicator.setStatus('operational');
  indicator.recordPing(40);
  assert.equal(indicator.getUptimeStats().total, 3);
});

test('maintenance is never cleared by pings', () => {
  const { indicator } = make();
  indicator.setStatus('maintenance');
  [null, null, null].forEach((ms) => indicator.recordPing(ms));
  assert.equal(indicator.state, 'maintenance');
});

test('percentile uses nearest rank and ignores order', () => {
  assert.equal(percentile([], 0.95), null);
  assert.equal(percentile([30], 0.95), 30);
  assert.equal(percentile([5, 1, 4, 2, 3], 0.5), 3);
  assert.equal(percentile([5, 1, 4, 2, 3], 0.95), 5);
});
