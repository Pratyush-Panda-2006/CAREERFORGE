import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FitnessCrossfitProNetworkRadar,
  GAUGE_TICKS,
  STATUS,
  latencyToRatio,
} from './network-radar.js';

const TARGET_PAGE = '/showcase/fitness-crossfit-pro/network-radar.html';

function makeRadar({ latencies = [], failAt = [], statuses = [], online = true, ...options } = {}) {
  let clock = 0;
  const requests = [];
  const navigatorRef = { onLine: online };
  const fetchImpl = async (url, init) => {
    requests.push({ url, init });
    const index = requests.length - 1;
    clock += latencies[index] ?? 0;
    if (failAt.includes(index)) throw new TypeError('Network failure');
    return { status: statuses[index] ?? 200 };
  };
  const radar = new FitnessCrossfitProNetworkRadar({
    target: TARGET_PAGE,
    fetchImpl,
    now: () => clock,
    navigatorRef,
    ...options,
  });
  return { radar, requests, navigatorRef };
}

function makeFakeTimers() {
  const intervals = new Map();
  let nextId = 0;
  return {
    intervals,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: (fn, ms) => {
      nextId += 1;
      intervals.set(nextId, { fn, ms });
      return nextId;
    },
    clearInterval: (id) => intervals.delete(id),
  };
}

function makeFakeContext() {
  const calls = [];
  const ctx = { calls };
  for (const fn of ['clearRect', 'beginPath', 'arc', 'stroke', 'fill', 'moveTo', 'lineTo', 'fillText']) {
    ctx[fn] = (...args) => calls.push([fn, ...args]);
  }
  return ctx;
}

describe('FitnessCrossfitProNetworkRadar', () => {
  it('calculateJitter computes standard deviation and handles edge inputs', () => {
    const { radar } = makeRadar();
    assert.equal(radar.calculateJitter([10, 20, 30]), 8.2);
    assert.equal(radar.calculateJitter([45, 45, 45]), 0);
    assert.equal(radar.calculateJitter([25]), 0);
    assert.equal(radar.calculateJitter([]), 0);
    assert.equal(radar.calculateJitter([10, NaN, -5, undefined, 30]), 10);
  });

  it('measurePing sends same-origin HEAD request with cache buster and deduplicates concurrent calls', async () => {
    const { radar, requests } = makeRadar({ latencies: [34, 42] });
    const [first, second] = await Promise.all([radar.measurePing(), radar.measurePing()]);
    assert.equal(requests.length, 1);
    assert.equal(first, second);
    assert.equal(first.latencyMs, 34);
    assert.equal(first.status, 'online');
    assert.equal(requests[0].url, `${TARGET_PAGE}?rtt=1`);
    assert.equal(requests[0].init.method, 'HEAD');
    assert.equal(requests[0].init.cache, 'no-store');
    assert.equal(requests[0].init.credentials, 'same-origin');

    const third = await radar.measurePing();
    assert.equal(third.latencyMs, 42);
    assert.equal(requests[1].url, `${TARGET_PAGE}?rtt=2`);
  });

  it('maintains rolling stats (avg, min, max, jitter, loss) and transitions across Online/Slow/Offline', async () => {
    const { radar } = makeRadar({ latencies: [999, 20, 40, 30, 0], failAt: [4], windowSize: 4 });
    for (let i = 0; i < 5; i += 1) {
      await radar.measurePing();
    }
    const stats = radar.getStats();
    assert.equal(stats.checks, 4);
    assert.equal(stats.avgMs, 30);
    assert.equal(stats.minMs, 20);
    assert.equal(stats.maxMs, 40);
    assert.equal(stats.jitterMs, 8.2);
    assert.equal(stats.lossPercent, 25);
    assert.equal(stats.reason, 'network');
    assert.equal(stats.status, 'offline');

    const { radar: slowRadar } = makeRadar({ latencies: [420] });
    assert.equal((await slowRadar.measurePing()).status, 'slow');

    const { radar: jitteryRadar } = makeRadar({ latencies: [20, 250], slowJitterMs: 80 });
    assert.equal((await jitteryRadar.measurePing()).status, 'online');
    const second = await jitteryRadar.measurePing();
    assert.equal(second.jitterMs, 115);
    assert.equal(second.status, 'slow');
  });

  it('short-circuits when navigator is offline and aborts on timeout', async () => {
    const { radar, requests } = makeRadar({ online: false });
    const offlineStats = await radar.measurePing();
    assert.equal(requests.length, 0);
    assert.equal(offlineStats.reason, 'offline');
    assert.equal(offlineStats.status, 'offline');

    let capturedSignal;
    const timeoutRadar = new FitnessCrossfitProNetworkRadar({
      timeoutMs: 15,
      navigatorRef: { onLine: true },
      fetchImpl: (_url, init) => {
        capturedSignal = init.signal;
        return new Promise(() => {});
      },
    });
    const timedOut = await timeoutRadar.measurePing();
    assert.equal(timedOut.reason, 'timeout');
    assert.equal(timedOut.status, 'offline');
    assert.equal(capturedSignal.aborted, true);
  });

  it('treats 5xx HTTP responses as offline probe failures', async () => {
    const { radar } = makeRadar({ latencies: [18], statuses: [503] });
    const stats = await radar.measurePing();
    assert.equal(stats.reason, 'http');
    assert.equal(stats.status, 'offline');
  });

  it('latencyToRatio maps values monotonically on a clamped logarithmic scale', () => {
    assert.equal(latencyToRatio(0), 0);
    assert.equal(latencyToRatio(-10), 0);
    assert.equal(latencyToRatio(NaN), 0);
    assert.equal(latencyToRatio(1000), 1);
    assert.equal(latencyToRatio(5000), 1);
    const tickRatios = GAUGE_TICKS.map((t) => latencyToRatio(t));
    assert.deepEqual([...tickRatios].sort((a, b) => a - b), tickRatios);
  });

  it('renderGauge draws ticks, needle, zone color, and updates DOM readout/aria-label', () => {
    const ctx = makeFakeContext();
    const attrs = {};
    const latencyValue = { textContent: '' };
    const radar = new FitnessCrossfitProNetworkRadar({
      context: ctx,
      elements: {
        gauge: { setAttribute: (k, v) => { attrs[k] = v; } },
        latencyValue,
      },
    });

    const empty = radar.renderGauge(null);
    assert.equal(empty.ratio, 0);
    assert.equal(latencyValue.textContent, '--');
    assert.equal(attrs['aria-label'], 'Radial ping latency gauge, no reading');

    ctx.calls.length = 0;
    const fast = radar.renderGauge(42);
    assert.equal(fast.color, STATUS.online.color);
    assert.equal(latencyValue.textContent, '42');
    assert.equal(attrs['aria-label'], 'Radial ping latency gauge, 42 milliseconds');
    assert.equal(ctx.calls[0][0], 'clearRect');
    assert.equal(ctx.calls.filter((c) => c[0] === 'fillText').length, GAUGE_TICKS.length);

    const slow = radar.renderGauge(650);
    assert.equal(slow.color, STATUS.slow.color);
  });

  it('bindNetworkListeners tracks online, offline, visibilitychange, and unbinds cleanly', async () => {
    const timers = makeFakeTimers();
    const { radar, requests, navigatorRef } = makeRadar({ timers, latencies: [22, 24] });
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });

    const unbind = radar.bindNetworkListeners(win, doc);
    assert.equal(radar.listenersBound, true);
    radar.setAutoRefresh(true);
    assert.equal(timers.intervals.size, 1);

    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(timers.intervals.size, 0);

    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(timers.intervals.size, 1);
    await radar.pending;
    assert.equal(requests.length, 1);

    navigatorRef.onLine = false;
    win.dispatchEvent(new Event('offline'));
    assert.equal(timers.intervals.size, 0);
    assert.equal(radar.getStats().status, 'offline');

    navigatorRef.onLine = true;
    win.dispatchEvent(new Event('online'));
    assert.equal(timers.intervals.size, 1);
    await radar.pending;
    assert.equal(requests.length, 2);
    assert.equal(radar.getStats().status, 'online');

    unbind();
    assert.equal(radar.listenersBound, false);
    win.dispatchEvent(new Event('online'));
    assert.equal(requests.length, 2);
  });

  it('HTML and CSS include required gauge, button, jitter badge, status pill, and beacon selectors', () => {
    const html = readFileSync(new URL('./network-radar.html', import.meta.url), 'utf8');
    const css = readFileSync(new URL('./network-radar.css', import.meta.url), 'utf8');
    assert.match(html, /id="latencyGauge"/);
    assert.match(html, /id="pingBtn"/);
    assert.match(html, /id="jitterBadge"/);
    assert.match(html, /id="statusPill"/);
    assert.match(html, /network-radar\.css/);
    assert.match(html, /network-radar\.js/);
    assert.match(css, /\.beacon/);
    assert.match(css, /\.status-online/);
    assert.match(css, /\.status-slow/);
    assert.match(css, /\.status-offline/);
  });
});
