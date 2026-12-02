import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiVoiceStudioNetworkRadar, latencyToRatio, suggestBufferMs } from './network-radar.js';

// Manual timers: nothing fires until the test calls run().
function fakeTimers() {
  let nextId = 1;
  const pending = new Map();
  return {
    pending,
    setTimeout(fn, ms) { const id = nextId++; pending.set(id, { fn, ms }); return id; },
    clearTimeout(id) { pending.delete(id); },
    run(id) { const job = pending.get(id); pending.delete(id); job.fn(); },
    only() { assert.equal(pending.size, 1); return [...pending.keys()][0]; }
  };
}

// A clock the fake fetch moves forward, so latency is exact.
function setup({ delays = [], navigatorRef = { onLine: true }, ...options } = {}) {
  let clock = 0;
  const calls = [];
  const timers = fakeTimers();
  const fetchImpl = (url, init) => {
    calls.push({ url, init });
    const delay = delays.shift();
    if (delay === 'fail') return Promise.reject(new TypeError('Failed to fetch'));
    if (delay === 'hang') {
      return new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    }
    clock += delay ?? 20;
    return Promise.resolve({ status: 200 });
  };
  const radar = new AiVoiceStudioNetworkRadar({ fetchImpl, timers, navigatorRef, now: () => clock, wallClock: () => 1700000000000, ...options });
  return { radar, calls, timers };
}

test('measurePing sends a same-origin HEAD to the page itself with a cache buster', async () => {
  const { radar, calls } = setup({ delays: [42], target: '/showcase/ai-voice-studio/network-radar.html' });
  const stats = await radar.measurePing();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/showcase/ai-voice-studio/network-radar.html?ping=1');
  assert.equal(calls[0].init.method, 'HEAD');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(stats.latencyMs, 42);
  assert.equal(stats.status, 'online');
});

test('overlapping calls share one request', async () => {
  const { radar, calls } = setup({ delays: [30] });
  const [a, b] = [radar.measurePing(), radar.measurePing()];
  assert.equal(a, b);
  await a;
  assert.equal(calls.length, 1);
  await radar.measurePing();
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /ping=2$/);
});

test('a check with no answer is aborted after the timeout and counts as lost', async () => {
  const { radar, timers } = setup({ delays: ['hang'], timeoutMs: 3000 });
  const promise = radar.measurePing();
  const id = timers.only();
  assert.equal(timers.pending.get(id).ms, 3000);
  timers.run(id);
  const stats = await promise;
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(stats.lossPercent, 100);
  assert.equal(timers.pending.size, 0, 'no auto check is scheduled while auto is off');
});

test('a network error is a failed check, and the browser being offline skips fetch', async () => {
  const { radar, calls } = setup({ delays: ['fail'] });
  assert.equal((await radar.measurePing()).reason, 'network');
  const offline = setup({ navigatorRef: { onLine: false } });
  const stats = await offline.radar.measurePing();
  assert.equal(offline.calls.length, 0);
  assert.equal(stats.reason, 'offline');
  assert.equal(stats.status, 'offline');
  assert.equal(calls.length, 1);
});

test('calculateJitter is the mean change between consecutive samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([]), 0);
  assert.equal(radar.calculateJitter([80]), 0);
  assert.equal(radar.calculateJitter([40, 60, 50, 50]), 10);
  assert.equal(radar.calculateJitter([10, null, 20, NaN, 40]), 15);
});

test('stats cover the rolling window and mark slow links', async () => {
  const { radar } = setup({ delays: [40, 'fail', 300, 60], windowSize: 3 });
  for (let i = 0; i < 4; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 3, 'the first sample fell out of the window');
  assert.equal(stats.avgMs, 180);
  assert.equal(stats.bestMs, 60);
  assert.equal(stats.worstMs, 300);
  assert.equal(stats.lossPercent, 33);
  assert.equal(stats.jitterMs, 240);
  assert.equal(stats.status, 'slow', 'jitter and loss are over the limits even though the last check was fast');
  assert.equal(stats.bufferMs, 500);
});

test('suggestBufferMs rounds up to 20 ms frames with a floor of two frames', () => {
  assert.equal(suggestBufferMs(0), 40);
  assert.equal(suggestBufferMs(10), 40);
  assert.equal(suggestBufferMs(25), 80);
  assert.equal(suggestBufferMs(-5), 40);
  assert.equal(suggestBufferMs(undefined), 40);
});

test('renderGauge maps latency onto a half circle and draws on the canvas', () => {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (target, name) => (name in target ? target[name] : (...args) => calls.push([name, ...args])),
    set: (target, name, value) => { target[name] = value; return true; }
  });
  const { radar } = setup({ ctx });
  assert.deepEqual(radar.renderGauge(0), { ratio: 0, angle: Math.PI });
  assert.equal(radar.renderGauge(1000).angle, Math.PI * 2);
  assert.equal(radar.renderGauge(5000).ratio, 1, 'values past the end stop are pinned');
  const mid = radar.renderGauge(100);
  assert.ok(mid.ratio > 0.6 && mid.ratio < 0.7, `100 ms should sit about two thirds along, got ${mid.ratio}`);
  assert.ok(latencyToRatio(10) > 0.3, 'small values still move the needle');
  assert.ok(calls.some(([name]) => name === 'arc'));
  assert.ok(calls.filter(([name]) => name === 'fillText').length >= 6, 'tick labels are drawn');
});

test('auto checks chain one after another and pause while the tab is hidden', async () => {
  const { radar, timers, calls } = setup({ delays: [20, 20, 20] });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const unbind = radar.bindNetworkListeners(win, doc);
  radar.setAutoInterval(5000);
  const first = timers.only();
  assert.equal(timers.pending.get(first).ms, 5000);
  timers.run(first);
  await radar.pending;
  assert.equal(calls.length, 1);
  assert.equal(timers.pending.size, 1, 'the next check is queued once the last one ends');

  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.pending.size, 0);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  await radar.pending;
  assert.equal(calls.length, 2, 'coming back checks straight away');

  radar.setAutoInterval(0);
  assert.equal(timers.pending.size, 0);
  unbind();
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(radar.hidden, false, 'listeners are gone after unbind');
});

test('offline and online events update the status', async () => {
  const navigatorRef = { onLine: true };
  const { radar, calls } = setup({ navigatorRef, delays: [50, 50] });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const root = { dataset: {} };
  const statusText = { textContent: '' };
  radar.el = { root, statusText };
  radar.bindNetworkListeners(win, doc);
  await radar.measurePing();
  assert.equal(statusText.textContent, 'Online');
  navigatorRef.onLine = false;
  win.dispatchEvent(new Event('offline'));
  assert.equal(root.dataset.status, 'offline');
  assert.equal(statusText.textContent, 'Offline');
  navigatorRef.onLine = true;
  win.dispatchEvent(new Event('online'));
  await radar.pending;
  assert.equal(calls.length, 2);
  assert.equal(root.dataset.status, 'online');
});
