import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DeveloperPortfolioStatusIndicator, STATUS_STATES } from './status-badge.js';

function makeIndicator(options = {}) {
  let clock = 1000;
  const indicator = new DeveloperPortfolioStatusIndicator({ name: 'hyper-mesh-router', now: () => clock, ...options });
  return { indicator, tick: (ms) => { clock += ms; } };
}

describe('DeveloperPortfolioStatusIndicator', () => {
  it('has a text label and a lamp colour for every state', () => {
    assert.deepEqual(Object.keys(STATUS_STATES), ['operational', 'degraded', 'outage', 'maintenance']);
    assert.deepEqual(Object.values(STATUS_STATES).map((s) => s.lamp), ['green', 'amber', 'red', 'blue']);
    const { indicator } = makeIndicator({ state: 'nonsense' });
    assert.equal(indicator.state, 'operational', 'unknown start state falls back');
    assert.equal(indicator.label, 'Operational');
  });

  it('setStatus switches state, ignores case and rejects unknown values', () => {
    const { indicator, tick } = makeIndicator();
    tick(500);
    assert.equal(indicator.setStatus('Degraded'), true);
    assert.equal(indicator.state, 'degraded');
    assert.equal(indicator.changedAt, 1500);
    tick(500);
    assert.equal(indicator.setStatus('degraded'), true);
    assert.equal(indicator.changedAt, 1500, 'same state does not reset the timestamp');
    for (const bad of ['down', '', null, 'toString', '__proto__']) {
      assert.equal(indicator.setStatus(bad), false, `rejects ${String(bad)}`);
    }
    assert.equal(indicator.state, 'degraded');
  });

  it('recordPing stores replies and treats null, negative and junk values as failed pings', () => {
    const { indicator } = makeIndicator({ slowMs: 300 });
    assert.deepEqual(indicator.recordPing(42.4), { at: 1000, ok: true, latency: 42, slow: false });
    assert.equal(indicator.recordPing(0).ok, true, '0 ms is a valid reply');
    assert.equal(indicator.recordPing(450).slow, true);
    for (const bad of [null, undefined, -5, Number.NaN, 'fast']) {
      const ping = indicator.recordPing(bad);
      assert.equal(ping.ok, false, `fails for ${String(bad)}`);
      assert.equal(ping.latency, null);
    }
    assert.equal(indicator.pings.length, 8);
  });

  it('does not record pings during maintenance', () => {
    const { indicator } = makeIndicator();
    indicator.recordPing(30);
    indicator.setStatus('maintenance');
    assert.equal(indicator.recordPing(null), null);
    assert.equal(indicator.getUptimeStats().total, 1);
    indicator.setStatus('operational');
    assert.equal(indicator.recordPing(25).ok, true);
  });

  it('keeps only the last windowSize pings', () => {
    const { indicator } = makeIndicator({ windowSize: 5 });
    for (let i = 1; i <= 8; i++) indicator.recordPing(i * 10);
    assert.deepEqual(indicator.pings.map((p) => p.latency), [40, 50, 60, 70, 80]);
  });

  it('getUptimeStats returns nulls before the first ping', () => {
    const { indicator } = makeIndicator();
    assert.deepEqual(indicator.getUptimeStats(), {
      total: 0, ok: 0, failed: 0, slow: 0, uptime: null,
      avgLatency: null, p95Latency: null, lastLatency: null, lastOk: null,
    });
  });

  it('getUptimeStats works out uptime, average, nearest-rank p95 and the last ping', () => {
    const { indicator } = makeIndicator();
    const latencies = [20, 30, 40, 50, 60, 70, 80, 90, 100, 900];
    latencies.forEach((ms) => indicator.recordPing(ms));
    indicator.recordPing(null);
    indicator.recordPing(null);
    indicator.recordPing(null);
    const stats = indicator.getUptimeStats();
    assert.equal(stats.total, 13);
    assert.equal(stats.ok, 10);
    assert.equal(stats.failed, 3);
    assert.equal(stats.slow, 1);
    assert.equal(stats.uptime, 76.92);
    assert.equal(stats.avgLatency, 144);
    assert.equal(stats.p95Latency, 900);
    assert.equal(stats.lastLatency, null);
    assert.equal(stats.lastOk, false);

    indicator.recordPing(35);
    assert.equal(indicator.getUptimeStats().lastLatency, 35);
  });
});
