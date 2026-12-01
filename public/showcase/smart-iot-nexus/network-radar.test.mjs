import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartIotNexusNetworkRadar, latencyToRatio } from './network-radar.js';

// Fake clock that jumps by the next queued latency whenever a request is sent.
function setup({ latencies = [], fail = [], online = true, ...options } = {}) {
  let clock = 1000;
  const calls = [];
  const nav = { onLine: online };
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const index = calls.length - 1;
    clock += latencies[index] ?? 0;
    if (fail.includes(index)) throw new TypeError('Failed to fetch');
    return { status: 200 };
  };
  const radar = new SmartIotNexusNetworkRadar({ target: '/showcase/smart-iot-nexus/network-radar.html', fetchImpl, now: () => clock, navigatorRef: nav, ...options });
  return { radar, calls, nav };
}

function fakeTimers() {
  const intervals = new Map();
  let id = 0;
  return {
    intervals,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: (fn, ms) => { id += 1; intervals.set(id, { fn, ms }); return id; },
    clearInterval: (handle) => intervals.delete(handle)
  };
}

test('calculateJitter is the mean change between consecutive samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([10, 20, 15]), 7.5);
  assert.equal(radar.calculateJitter([40, 40, 40]), 0);
  assert.equal(radar.calculateJitter([12]), 0);
  assert.equal(radar.calculateJitter([]), 0);
  assert.equal(radar.calculateJitter([10, NaN, 30]), 20);
});

test('measurePing times a same-origin HEAD request with a cache buster', async () => {
  const { radar, calls } = setup({ latencies: [42] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 42);
  assert.equal(stats.status, 'online');
  assert.equal(calls[0].url, '/showcase/smart-iot-nexus/network-radar.html?ping=1');
  assert.equal(calls[0].init.method, 'HEAD');
  assert.equal(calls[0].init.cache, 'no-store');
  await radar.measurePing();
  assert.equal(calls[1].url.endsWith('?ping=2'), true);
});

test('overlapping measurePing calls share one request', async () => {
  const { radar, calls } = setup({ latencies: [20] });
  const [a, b] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(a, b);
});

test('stats track average, min, max, jitter and loss over the window', async () => {
  const { radar } = setup({ latencies: [20, 40, 30, 0], fail: [3], windowSize: 4 });
  for (let i = 0; i < 4; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.avgMs, 30);
  assert.equal(stats.minMs, 20);
  assert.equal(stats.maxMs, 40);
  assert.equal(stats.jitterMs, 15);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
});

test('status turns slow on high latency or jitter and back to online', async () => {
  const { radar } = setup({ latencies: [450, 30, 260, 30, 30], slowJitterMs: 100 });
  assert.equal((await radar.measurePing()).status, 'slow');
  assert.equal((await radar.measurePing()).status, 'slow'); // jitter 420
  const { radar: calm } = setup({ latencies: [30, 32, 31] });
  for (let i = 0; i < 2; i += 1) await calm.measurePing();
  assert.equal((await calm.measurePing()).status, 'online');
});

test('offline browser skips the request and reports offline', async () => {
  const { radar, calls } = setup({ online: false });
  assert.equal(radar.getStats().status, 'offline');
  const stats = await radar.measurePing();
  assert.equal(calls.length, 0);
  assert.equal(stats.reason, 'offline');
  assert.equal(stats.status, 'offline');
});

test('a request that never answers times out and is aborted', async () => {
  let signal;
  const radar = new SmartIotNexusNetworkRadar({
    timeoutMs: 20,
    navigatorRef: { onLine: true },
    fetchImpl: (url, init) => { signal = init.signal; return new Promise(() => {}); }
  });
  const stats = await radar.measurePing();
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(signal.aborted, true);
});

test('renderGauge maps latency onto the arc and needle', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(250), 0.5);
  assert.equal(latencyToRatio(1000), 1);
  assert.equal(latencyToRatio(5000), 1);
  assert.equal(latencyToRatio(NaN), 0);

  const attrs = {};
  const needle = { style: {} };
  const value = { textContent: '' };
  const radar = new SmartIotNexusNetworkRadar({
    elements: { gaugeArc: { setAttribute: (k, v) => { attrs[k] = v; } }, gaugeNeedle: needle, latencyValue: value }
  });
  assert.deepEqual(radar.renderGauge(250), { ratio: 0.5, angle: 0, dashOffset: 50 });
  assert.equal(attrs['stroke-dashoffset'], '50');
  assert.equal(needle.style.transform, 'rotate(0deg)');
  assert.equal(value.textContent, '250');
  radar.renderGauge(null);
  assert.equal(value.textContent, '--');
  assert.equal(needle.style.transform, 'rotate(-90deg)');
});

test('auto refresh polls on an interval and pauses while the tab is hidden', () => {
  const timers = fakeTimers();
  const { radar } = setup({ timers, intervalMs: 5000 });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  radar.bindNetworkListeners(win, doc);
  radar.startAuto();
  assert.equal(timers.intervals.size, 1);
  assert.equal([...timers.intervals.values()][0].ms, 5000);

  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.intervals.size, 0);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.intervals.size, 1);
  radar.stopAuto();
  assert.equal(timers.intervals.size, 0);
});

test('bindNetworkListeners reacts to offline and online events and can unbind', async () => {
  const timers = fakeTimers();
  const { radar, calls, nav } = setup({ timers, latencies: [25, 25] });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const unbind = radar.bindNetworkListeners(win, doc);
  radar.startAuto();

  nav.onLine = false;
  win.dispatchEvent(new Event('offline'));
  assert.equal(radar.getStats().status, 'offline');
  assert.equal(timers.intervals.size, 0);

  nav.onLine = true;
  win.dispatchEvent(new Event('online'));
  assert.equal(timers.intervals.size, 1);
  await radar.inFlight;
  assert.equal(calls.length, 1);
  assert.equal(radar.getStats().status, 'online');

  unbind();
  win.dispatchEvent(new Event('online'));
  assert.equal(calls.length, 1);
});
