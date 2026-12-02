import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FintechVaultNetworkRadar, latencyToRatio, GAUGE_TICKS, STATUS } from './network-radar.js';

const PAGE = '/showcase/fintech-vault/network-radar.html';

// The fake clock moves forward by the next queued latency each time a request goes out.
function makeRadar({ latencies = [], failAt = [], online = true, ...options } = {}) {
  let clock = 0;
  const requests = [];
  const nav = { onLine: online };
  const fetchImpl = async (url, init) => {
    requests.push({ url, init });
    const index = requests.length - 1;
    clock += latencies[index] ?? 0;
    if (failAt.includes(index)) throw new TypeError('Failed to fetch');
    return { status: 200 };
  };
  const radar = new FintechVaultNetworkRadar({ target: PAGE, fetchImpl, now: () => clock, navigatorRef: nav, ...options });
  return { radar, requests, nav };
}

function fakeTimers() {
  const intervals = new Map();
  let next = 0;
  return {
    intervals,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: (fn, ms) => {
      next += 1;
      intervals.set(next, { fn, ms });
      return next;
    },
    clearInterval: (id) => intervals.delete(id),
  };
}

function fakeContext() {
  const calls = [];
  const ctx = { calls };
  for (const name of ['clearRect', 'beginPath', 'arc', 'stroke', 'fill', 'moveTo', 'lineTo', 'fillText']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  return ctx;
}

describe('FintechVaultNetworkRadar', () => {
  it('calculateJitter returns the standard deviation of the samples', () => {
    const { radar } = makeRadar();
    assert.equal(radar.calculateJitter([10, 20, 30]), 8.2);
    assert.equal(radar.calculateJitter([40, 40, 40]), 0);
    assert.equal(radar.calculateJitter([25]), 0);
    assert.equal(radar.calculateJitter([]), 0);
    assert.equal(radar.calculateJitter([10, NaN, 30, undefined]), 10);
  });

  it('measurePing times a same-origin HEAD request with a cache buster', async () => {
    const { radar, requests } = makeRadar({ latencies: [48, 52] });
    const stats = await radar.measurePing();
    assert.equal(stats.latencyMs, 48);
    assert.equal(stats.status, 'online');
    assert.equal(requests[0].url, `${PAGE}?rtt=1`);
    assert.equal(requests[0].init.method, 'HEAD');
    assert.equal(requests[0].init.cache, 'no-store');
    assert.equal(requests[0].init.credentials, 'same-origin');
    await radar.measurePing();
    assert.equal(requests[1].url, `${PAGE}?rtt=2`);
  });

  it('a click during a running check joins it instead of sending a second request', async () => {
    const { radar, requests } = makeRadar({ latencies: [30] });
    const [first, second] = await Promise.all([radar.measurePing(), radar.measurePing()]);
    assert.equal(requests.length, 1);
    assert.equal(first, second);
  });

  it('keeps average, best, worst, jitter and loss over a rolling window', async () => {
    const { radar } = makeRadar({ latencies: [999, 20, 40, 30, 0], failAt: [4], windowSize: 4 });
    for (let i = 0; i < 5; i += 1) await radar.measurePing();
    const stats = radar.getStats();
    assert.equal(stats.checks, 4, 'the oldest check should fall out of the window');
    assert.equal(stats.avgMs, 30);
    assert.equal(stats.minMs, 20);
    assert.equal(stats.maxMs, 40);
    assert.equal(stats.jitterMs, 8.2);
    assert.equal(stats.lossPercent, 25);
    assert.equal(stats.reason, 'network');
    assert.equal(stats.status, 'offline');
  });

  it('turns slow on high latency or high jitter, and online again when it settles', async () => {
    const { radar } = makeRadar({ latencies: [450] });
    assert.equal((await radar.measurePing()).status, 'slow');

    // 250 ms is under the 300 ms line, but the jump from 20 ms gives 115 ms of jitter.
    const { radar: shaky } = makeRadar({ latencies: [20, 250], slowJitterMs: 80 });
    assert.equal((await shaky.measurePing()).status, 'online');
    const stats = await shaky.measurePing();
    assert.equal(stats.jitterMs, 115);
    assert.equal(stats.status, 'slow');

    const { radar: calm } = makeRadar({ latencies: [30, 32, 31] });
    for (let i = 0; i < 3; i += 1) await calm.measurePing();
    assert.equal(calm.getStats().status, 'online');
  });

  it('skips the request while the browser is offline', async () => {
    const { radar, requests } = makeRadar({ online: false });
    assert.equal(radar.getStats().status, 'offline');
    const stats = await radar.measurePing();
    assert.equal(requests.length, 0);
    assert.equal(stats.reason, 'offline');
    assert.equal(stats.status, 'offline');
  });

  it('gives up after the timeout and aborts the request', async () => {
    let signal;
    const radar = new FintechVaultNetworkRadar({
      timeoutMs: 15,
      navigatorRef: { onLine: true },
      fetchImpl: (url, init) => {
        signal = init.signal;
        return new Promise(() => {});
      },
    });
    const stats = await radar.measurePing();
    assert.equal(stats.reason, 'timeout');
    assert.equal(stats.status, 'offline');
    assert.equal(signal.aborted, true);
  });

  it('latencyToRatio is a clamped log scale', () => {
    assert.equal(latencyToRatio(0), 0);
    assert.equal(latencyToRatio(-5), 0);
    assert.equal(latencyToRatio(NaN), 0);
    assert.equal(latencyToRatio(1000), 1);
    assert.equal(latencyToRatio(8000), 1);
    const ratios = GAUGE_TICKS.map((tick) => latencyToRatio(tick));
    assert.deepEqual([...ratios].sort((a, b) => a - b), ratios, 'ticks should increase along the dial');
    assert.ok(latencyToRatio(300) > 0.6 && latencyToRatio(300) < 0.8);
  });

  it('renderGauge draws the dial, points the needle and labels the canvas', () => {
    const ctx = fakeContext();
    const label = {};
    const readout = { textContent: '' };
    const radar = new FintechVaultNetworkRadar({
      context: ctx,
      elements: { gauge: { setAttribute: (k, v) => { label[k] = v; } }, latencyValue: readout },
    });

    const empty = radar.renderGauge(null);
    assert.equal(empty.ratio, 0);
    assert.deepEqual(empty.tip, { x: 50, y: 160 }, 'no reading parks the needle on the left');
    assert.equal(readout.textContent, '--');
    assert.equal(label['aria-label'], 'Latency gauge, no reading');

    ctx.calls.length = 0;
    const full = radar.renderGauge(1000);
    assert.equal(full.ratio, 1);
    assert.deepEqual(full.tip, { x: 250, y: 160 });
    assert.equal(full.color, STATUS.slow.color);
    assert.equal(readout.textContent, '1000');
    assert.equal(label['aria-label'], 'Latency gauge, 1000 milliseconds');
    assert.equal(ctx.calls.filter((c) => c[0] === 'fillText').length, GAUGE_TICKS.length);
    assert.equal(ctx.calls[0][0], 'clearRect');

    assert.equal(radar.renderGauge(40).color, STATUS.online.color);
  });

  it('auto refresh runs on an interval and pauses while the tab is hidden', () => {
    const timers = fakeTimers();
    const { radar } = makeRadar({ timers, intervalMs: 5000 });
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    radar.bindNetworkListeners(win, doc);
    radar.setAutoRefresh(true);
    assert.equal(timers.intervals.size, 1);
    assert.equal([...timers.intervals.values()][0].ms, 5000);

    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(timers.intervals.size, 0);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(timers.intervals.size, 1);

    radar.setAutoRefresh(false);
    assert.equal(timers.intervals.size, 0);
  });

  it('bindNetworkListeners follows offline and online events and can be removed', async () => {
    const timers = fakeTimers();
    const { radar, requests, nav } = makeRadar({ timers, latencies: [25, 25] });
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const unbind = radar.bindNetworkListeners(win, doc);
    radar.setAutoRefresh(true);

    nav.onLine = false;
    win.dispatchEvent(new Event('offline'));
    assert.equal(radar.getStats().status, 'offline');
    assert.equal(timers.intervals.size, 0);

    nav.onLine = true;
    win.dispatchEvent(new Event('online'));
    assert.equal(timers.intervals.size, 1);
    await radar.pending;
    assert.equal(requests.length, 1);
    assert.equal(radar.getStats().status, 'online');

    unbind();
    win.dispatchEvent(new Event('online'));
    assert.equal(requests.length, 1);
  });

  it('only rewrites the status text when the status changes', async () => {
    const writes = [];
    const statusText = {
      set textContent(value) { writes.push(value); },
    };
    const { radar } = makeRadar({ latencies: [20, 22, 600], elements: { statusText } });
    await radar.measurePing();
    await radar.measurePing();
    await radar.measurePing();
    assert.deepEqual(writes, ['Online', 'Slow']);
  });
});
