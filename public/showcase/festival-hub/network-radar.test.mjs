import test from 'node:test';
import assert from 'node:assert/strict';
import { FestivalHubNetworkRadar, GAUGE_COLORS, latencyToRatio } from './network-radar.js';

const TARGET = '/showcase/festival-hub/network-radar.html';

// Fake clock that moves forward by the next queued latency each time a request goes out.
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
  const radar = new FestivalHubNetworkRadar({ target: TARGET, fetchImpl, now: () => clock, navigatorRef: nav, ...options });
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
function fakeCanvas() {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (target, prop) => (prop in target ? target[prop] : (...args) => calls.push([prop, ...args])),
    set: (target, prop, value) => { target[prop] = value; if (prop === 'strokeStyle') calls.push(['strokeStyle', value]); return true; }
  });
  const attrs = {};
  return { calls, attrs, canvas: { width: 520, height: 300, getContext: () => ctx, setAttribute: (k, v) => { attrs[k] = v; } } };
}

test('calculateJitter is the mean change between back-to-back samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([30, 50, 40]), 15);
  assert.equal(radar.calculateJitter([25, 25, 25]), 0);
  assert.equal(radar.calculateJitter([80]), 0);
  assert.equal(radar.calculateJitter(undefined), 0);
  assert.equal(radar.calculateJitter([10, null, 40]), 30);
});

test('measurePing sends a same-origin HEAD with a cache buster and times it', async () => {
  const { radar, calls } = setup({ latencies: [64] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 64);
  assert.equal(stats.status, 'online');
  assert.equal(calls[0].url, `${TARGET}?ping=1`);
  assert.equal(calls[0].init.method, 'HEAD');
  assert.equal(calls[0].init.cache, 'no-store');
  await radar.measurePing();
  assert.match(calls[1].url, /\?ping=2$/);
});

test('overlapping measurePing calls share a single request', async () => {
  const { radar, calls } = setup({ latencies: [30] });
  const [first, second] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(first, second);
});

test('stats cover average, min, max, jitter and loss over the window', async () => {
  const { radar } = setup({ latencies: [99, 40, 60, 50, 0], fail: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 4);
  assert.equal(stats.avgMs, 50);
  assert.equal(stats.minMs, 40);
  assert.equal(stats.maxMs, 60);
  assert.equal(stats.jitterMs, 15);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
});

test('status goes slow on high latency or jitter and back to online', async () => {
  const { radar } = setup({ latencies: [420, 20, 280] });
  assert.equal((await radar.measurePing()).status, 'slow');
  assert.equal((await radar.measurePing()).status, 'slow');
  const { radar: steady } = setup({ latencies: [35, 38, 36] });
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

test('a request that never answers times out and gets aborted', async () => {
  let signal;
  const radar = new FestivalHubNetworkRadar({
    timeoutMs: 20,
    navigatorRef: { onLine: true },
    fetchImpl: (url, init) => { signal = init.signal; return new Promise(() => {}); }
  });
  const stats = await radar.measurePing();
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(signal.aborted, true);
});

test('renderGauge maps latency to the arc and draws on the canvas', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(250), 0.5);
  assert.equal(latencyToRatio(4000), 1);
  assert.equal(latencyToRatio(NaN), 0);

  const { calls, attrs, canvas } = fakeCanvas();
  const value = { textContent: '' };
  const radar = new FestivalHubNetworkRadar({ elements: { canvas, latencyValue: value } });
  const result = radar.renderGauge(250);
  assert.equal(result.ratio, 0.5);
  assert.equal(result.angle, Math.round(Math.PI * 1.5 * 10) / 10);
  assert.equal(result.zone, 'online');
  assert.deepEqual(calls.find(([name]) => name === 'setTransform'), ['setTransform', 2, 0, 0, 2, 0, 0]);
  assert.equal(calls.filter(([name]) => name === 'fillText').length, 5);
  assert.ok(calls.some(([name, color]) => name === 'strokeStyle' && color === GAUGE_COLORS.online));
  assert.equal(value.textContent, '250');
  assert.equal(attrs['aria-label'], 'Latency gauge at 250 milliseconds');

  assert.equal(radar.renderGauge(640).zone, 'slow');
  calls.length = 0;
  const empty = radar.renderGauge(null);
  assert.equal(empty.zone, 'offline');
  assert.equal(value.textContent, '--');
  // Only the grey track arc and the needle hub are drawn without a reading.
  assert.equal(calls.filter(([name]) => name === 'arc').length, 2);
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

test('bindNetworkListeners reacts to offline and online and can be removed', async () => {
  const timers = fakeTimers();
  const { radar, calls, nav } = setup({ timers, latencies: [22, 22] });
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
  await radar.pending;
  assert.equal(calls.length, 1);
  assert.equal(radar.getStats().status, 'online');

  unbind();
  win.dispatchEvent(new Event('online'));
  assert.equal(calls.length, 1);
});
