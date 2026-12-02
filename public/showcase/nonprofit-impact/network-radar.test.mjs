import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NonprofitImpactNetworkRadar, SWEEP_DEGREES, SWEEP_START, gaugeGeometry, latencyToRatio, standardDeviation
} from './network-radar.js';

const PAGE = '/showcase/nonprofit-impact/network-radar.html';

// Fake clock that moves on by the next queued latency each time a request goes out.
function setup({ latencies = [], fail = [], online = true, ...options } = {}) {
  let clock = 5000;
  const calls = [];
  const nav = { onLine: online };
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const index = calls.length - 1;
    clock += latencies[index] ?? 0;
    if (fail.includes(index)) throw new TypeError('Failed to fetch');
    return { status: 200 };
  };
  const radar = new NonprofitImpactNetworkRadar({ target: PAGE, fetchImpl, now: () => clock, clock: () => 1_700_000_000_000, navigatorRef: nav, ...options });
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

// Records canvas calls so the drawing can be checked without a browser.
function recordingCanvas() {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (target, name) => (name in target ? target[name] : (...args) => calls.push([name, ...args])),
    set: (target, name, value) => { target[name] = value; return true; }
  });
  return { calls, canvas: { width: 300, height: 216, dataset: {}, getContext: () => ctx } };
}

test('calculateJitter is the mean change between back to back samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([10, 20, 15]), 7.5);
  assert.equal(radar.calculateJitter([60, 60, 60]), 0);
  assert.equal(radar.calculateJitter([30]), 0);
  assert.equal(radar.calculateJitter([]), 0);
  assert.equal(radar.calculateJitter([10, null, Infinity, 30]), 20);
});

test('standardDeviation gives the spread of the samples', () => {
  assert.equal(standardDeviation([2, 4, 4, 4, 5, 5, 7, 9]), 2);
  assert.equal(standardDeviation([42]), 0);
  assert.equal(standardDeviation([]), 0);
});

test('measurePing sends a same-origin HEAD request with a cache buster', async () => {
  const { radar, calls } = setup({ latencies: [38] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 38);
  assert.equal(stats.status, 'online');
  assert.equal(calls[0].url, `${PAGE}?probe=1`);
  assert.equal(calls[0].init.method, 'HEAD');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.credentials, 'same-origin');
  await radar.measurePing();
  assert.equal(calls[1].url, `${PAGE}?probe=2`);
});

test('overlapping checks share one request', async () => {
  const { radar, calls } = setup({ latencies: [20] });
  const [first, second] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(first, second);
});

test('stats cover average, extremes, jitter, spread and loss in the window', async () => {
  const { radar } = setup({ latencies: [99, 20, 40, 30, 0], fail: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 4);
  assert.equal(stats.avgMs, 30);
  assert.equal(stats.minMs, 20);
  assert.equal(stats.maxMs, 40);
  assert.equal(stats.jitterMs, 15);
  assert.equal(stats.spreadMs, 8.2);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
  assert.equal(stats.advice, 'offline');
});

test('status and sync advice follow latency, jitter and loss', async () => {
  const { radar } = setup({ latencies: [40, 200, 700] });
  let stats = await radar.measurePing();
  assert.deepEqual([stats.status, stats.advice], ['online', 'good']);
  stats = await radar.measurePing();
  assert.deepEqual([stats.status, stats.advice], ['slow', 'fair']); // jitter 160 ms
  stats = await radar.measurePing();
  assert.deepEqual([stats.status, stats.advice], ['slow', 'poor']);

  const { radar: steady } = setup({ latencies: [180, 182, 181] });
  for (let i = 0; i < 2; i += 1) await steady.measurePing();
  stats = await steady.measurePing();
  assert.deepEqual([stats.status, stats.advice], ['online', 'fair']);
});

test('an offline browser skips the request', async () => {
  const { radar, calls } = setup({ online: false });
  assert.equal(radar.getStats().status, 'offline');
  const stats = await radar.measurePing();
  assert.equal(calls.length, 0);
  assert.equal(stats.reason, 'offline');
  assert.equal(stats.status, 'offline');
});

test('a check with no answer times out and aborts the request', async () => {
  let signal;
  const radar = new NonprofitImpactNetworkRadar({
    timeoutMs: 15,
    navigatorRef: { onLine: true },
    fetchImpl: (url, init) => { signal = init.signal; return new Promise(() => {}); }
  });
  const stats = await radar.measurePing();
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(signal.aborted, true);
});

test('gauge geometry uses a log scale across a 240 degree sweep', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(-5), 0);
  assert.equal(latencyToRatio(NaN), 0);
  assert.equal(latencyToRatio(1000), 1);
  assert.equal(latencyToRatio(9000), 1);
  assert.ok(latencyToRatio(50) > 0.5 && latencyToRatio(50) < 0.6);
  assert.deepEqual(gaugeGeometry(null), { ratio: 0, angle: SWEEP_START });
  assert.deepEqual(gaugeGeometry(1000), { ratio: 1, angle: SWEEP_START + SWEEP_DEGREES });
});

test('renderGauge draws on the canvas and updates the readout', () => {
  const { calls, canvas } = recordingCanvas();
  const latencyValue = { textContent: '' };
  const radar = new NonprofitImpactNetworkRadar({ ui: { canvas, latencyValue } });
  const geometry = radar.renderGauge(100);
  assert.equal(latencyValue.textContent, '100');
  assert.equal(geometry.angle, gaugeGeometry(100).angle);
  assert.ok(calls.some(([name]) => name === 'clearRect'));
  const arcs = calls.filter(([name]) => name === 'arc');
  // track, three zone bands, value arc and needle hub
  assert.equal(arcs.length, 6);
  assert.equal(calls.filter(([name]) => name === 'fillText').length, 6);

  calls.length = 0;
  radar.renderGauge(null);
  assert.equal(latencyValue.textContent, '--');
  assert.equal(calls.filter(([name]) => name === 'arc').length, 5);
});

test('render fills the stats, history list and advice', async () => {
  const text = () => ({ textContent: '', dataset: {} });
  const ui = { root: { dataset: {} }, statusText: text(), statusDetail: text(), advice: text(), jitterBadge: text(), avgValue: text(), checksValue: text() };
  const { radar } = setup({ latencies: [30, 50], ui });
  await radar.measurePing();
  assert.equal(ui.root.dataset.status, 'online');
  assert.equal(ui.statusText.textContent, 'Online');
  assert.equal(ui.jitterBadge.textContent, 'Jitter -- ms');
  await radar.measurePing();
  assert.equal(ui.jitterBadge.textContent, 'Jitter 20 ms');
  assert.equal(ui.avgValue.textContent, '40 ms');
  assert.equal(ui.checksValue.textContent, '2');
  assert.equal(ui.advice.dataset.level, 'good');
  assert.match(ui.advice.textContent, /photo uploads/);
});

test('auto checks run on an interval and pause while the tab is hidden', () => {
  const timers = fakeTimers();
  const { radar } = setup({ timers, intervalMs: 8000 });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  radar.bindNetworkListeners(win, doc);
  radar.startAuto();
  assert.equal(timers.intervals.size, 1);
  assert.equal([...timers.intervals.values()][0].ms, 8000);

  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.intervals.size, 0);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.intervals.size, 1);
  radar.stopAuto();
  assert.equal(timers.intervals.size, 0);
});

test('bindNetworkListeners reacts to offline and online and can be removed', async () => {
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
