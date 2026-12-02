import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutomotiveHypercarNetworkRadar, latencyToRatio } from './network-radar.js';

const TARGET = '/showcase/automotive-hypercar/network-radar.html';

// Fake fetch plus a fake clock that moves on by the queued latency for each request.
function setup({ latencies = [], fail = [], online = true, ...options } = {}) {
  let clock = 500;
  const calls = [];
  const nav = { onLine: online };
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const index = calls.length - 1;
    clock += latencies[index] ?? 0;
    if (fail.includes(index)) throw new TypeError('Failed to fetch');
    return { status: 200 };
  };
  const radar = new AutomotiveHypercarNetworkRadar({ target: TARGET, fetchImpl, now: () => clock, navigatorRef: nav, ...options });
  return { radar, calls, nav };
}

function fakeTimers() {
  const intervals = new Map();
  let id = 0;
  return {
    intervals,
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle),
    setInterval: (fn, ms) => { id += 1; intervals.set(id, { fn, ms }); return id; },
    clearInterval: (handle) => intervals.delete(handle),
  };
}

// Records every 2D context call so the drawing can be checked without a browser.
function recordingContext() {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (target, key) => (key in target ? target[key] : (...args) => calls.push([key, ...args])),
    set: (target, key, value) => { target[key] = value; return true; },
  });
  return { ctx, calls };
}

test('calculateJitter is the mean change between consecutive samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([20, 60, 20]), 40);
  assert.equal(radar.calculateJitter([40, 40, 40]), 0);
  assert.equal(radar.calculateJitter([10, 15, 12]), 4);
  assert.equal(radar.calculateJitter([33]), 0);
  assert.equal(radar.calculateJitter(undefined), 0);
  assert.equal(radar.calculateJitter([10, NaN, 30]), 20);
});

test('measurePing times a same-origin HEAD request with a cache buster', async () => {
  const { radar, calls } = setup({ latencies: [38, 41] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 38);
  assert.equal(stats.status, 'online');
  assert.equal(calls[0].url, `${TARGET}?ping=1`);
  assert.equal(calls[0].init.method, 'HEAD');
  assert.equal(calls[0].init.cache, 'no-store');
  await radar.measurePing();
  assert.equal(calls[1].url, `${TARGET}?ping=2`);
});

test('calls made during a running check share it', async () => {
  const { radar, calls } = setup({ latencies: [25] });
  const [first, second] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(first, second);
});

test('stats cover average, best, worst, jitter and loss over the window', async () => {
  const { radar } = setup({ latencies: [90, 20, 40, 30, 0], fail: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(radar.history.length, 4);
  assert.equal(stats.avgMs, 30);
  assert.equal(stats.bestMs, 20);
  assert.equal(stats.worstMs, 40);
  assert.equal(stats.jitterMs, 15);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
});

test('status is slow on high latency or jitter and online when steady', async () => {
  const { radar } = setup({ latencies: [400, 30, 200] });
  assert.equal((await radar.measurePing()).status, 'slow');
  assert.equal((await radar.measurePing()).status, 'slow');
  assert.equal((await radar.measurePing()).jitterMs, 270);
  const { radar: steady } = setup({ latencies: [30, 34, 31] });
  for (let i = 0; i < 2; i += 1) await steady.measurePing();
  assert.equal((await steady.measurePing()).status, 'online');
});

test('an offline browser skips the request', async () => {
  const { radar, calls } = setup({ online: false });
  assert.equal(radar.getStats().status, 'offline');
  const stats = await radar.measurePing();
  assert.equal(calls.length, 0);
  assert.equal(stats.reason, 'offline');
});

test('a check that never answers times out and aborts the request', async () => {
  let signal;
  const radar = new AutomotiveHypercarNetworkRadar({
    timeoutMs: 15,
    navigatorRef: { onLine: true },
    fetchImpl: (url, init) => { signal = init.signal; return new Promise(() => {}); },
  });
  const stats = await radar.measurePing();
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(signal.aborted, true);
});

test('renderGauge maps latency onto the 270 degree sweep and draws it', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(250), 0.5);
  assert.equal(latencyToRatio(4000), 1);
  assert.equal(latencyToRatio(NaN), 0);

  const { ctx, calls } = recordingContext();
  const latency = { textContent: '' };
  const radar = new AutomotiveHypercarNetworkRadar({ context: ctx, elements: { latency } });
  assert.deepEqual(radar.renderGauge(250), { ratio: 0.5, angleDeg: 270, zone: 'ok' });
  assert.equal(latency.textContent, '250');
  assert.equal(calls[0][0], 'clearRect');
  const arcs = calls.filter(([name]) => name === 'arc');
  // Track, value arc (ends straight up at 270 degrees), redline band, needle hub.
  assert.equal(arcs.length, 4);
  assert.ok(Math.abs(arcs[1][5] - (3 * Math.PI) / 2) < 1e-9);
  assert.deepEqual(calls.filter(([name]) => name === 'fillText').map((call) => call[1]), ['0', '50', '200', '500', '1000']);

  assert.equal(radar.renderGauge(600).zone, 'slow');
  calls.length = 0;
  assert.deepEqual(radar.renderGauge(null), { ratio: 0, angleDeg: 135, zone: 'idle' });
  assert.equal(calls.filter(([name]) => name === 'arc').length, 3);
  assert.equal(latency.textContent, '--');
});

test('auto refresh runs on an interval and pauses while the tab is hidden', () => {
  const timers = fakeTimers();
  const { radar } = setup({ timers, intervalMs: 5000 });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  radar.bindNetworkListeners(win, doc);
  radar.setAuto(true);
  assert.equal(timers.intervals.size, 1);
  assert.equal([...timers.intervals.values()][0].ms, 5000);
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.intervals.size, 0);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.intervals.size, 1);
  radar.setAuto(false);
  assert.equal(timers.intervals.size, 0);
});

test('bindNetworkListeners follows offline and online events and can unbind', async () => {
  const timers = fakeTimers();
  const { radar, calls, nav } = setup({ timers, latencies: [22, 22] });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const unbind = radar.bindNetworkListeners(win, doc);
  radar.setAuto(true);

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
