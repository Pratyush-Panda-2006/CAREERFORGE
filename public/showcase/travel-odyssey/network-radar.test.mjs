import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TravelOdysseyNetworkRadar, latencyToRatio } from './network-radar.js';

const PAGE = '/showcase/travel-odyssey/network-radar.html';

// The fake clock moves forward by the queued latency each time a request goes out.
function rig({ latencies = [], failAt = [], online = true, ...options } = {}) {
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
  const radar = new TravelOdysseyNetworkRadar({ url: PAGE, fetchImpl, now: () => clock, navigatorRef: nav, ...options });
  return { radar, requests, nav };
}

function manualTimers() {
  const intervals = new Map();
  let next = 0;
  return {
    intervals,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: (fn, ms) => { next += 1; intervals.set(next, { fn, ms }); return next; },
    clearInterval: (id) => intervals.delete(id)
  };
}

const pageStubs = () => ({ win: new EventTarget(), doc: Object.assign(new EventTarget(), { visibilityState: 'visible' }) });

test('calculateJitter averages the change between back-to-back samples', () => {
  const { radar } = rig();
  assert.equal(radar.calculateJitter([30, 50, 40]), 15);
  assert.equal(radar.calculateJitter([80, 80, 80]), 0);
  assert.equal(radar.calculateJitter([25]), 0);
  assert.equal(radar.calculateJitter(undefined), 0);
  assert.equal(radar.calculateJitter([10, Number.NaN, 40, null]), 30);
});

test('measurePing sends a same-origin HEAD request with a cache buster', async () => {
  const { radar, requests } = rig({ latencies: [64] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 64);
  assert.equal(stats.status, 'online');
  assert.equal(requests[0].url, `${PAGE}?radar=1`);
  assert.equal(requests[0].init.method, 'HEAD');
  assert.equal(requests[0].init.cache, 'no-store');
  await radar.measurePing();
  assert.equal(requests[1].url, `${PAGE}?radar=2`);
});

test('two clicks while a check runs only send one request', async () => {
  const { radar, requests } = rig({ latencies: [18] });
  const [first, second] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(requests.length, 1);
  assert.equal(first, second);
});

test('stats cover average, best, worst, jitter and loss in the window', async () => {
  const { radar } = rig({ latencies: [99, 20, 60, 40, 0], failAt: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 4);
  assert.equal(stats.avgMs, 40);
  assert.equal(stats.bestMs, 20);
  assert.equal(stats.worstMs, 60);
  assert.equal(stats.jitterMs, 30);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
});

test('high latency or jitter marks the link slow, steady checks bring it back', async () => {
  const { radar } = rig({ latencies: [650, 40, 300, 45, 42, 44, 43] });
  assert.equal((await radar.measurePing()).status, 'slow');
  assert.equal((await radar.measurePing()).status, 'slow');
  const { radar: calm } = rig({ latencies: [40, 42, 41] });
  await calm.measurePing();
  await calm.measurePing();
  assert.equal((await calm.measurePing()).status, 'online');
});

test('an offline device skips the request', async () => {
  const { radar, requests } = rig({ online: false });
  assert.equal(radar.getStats().status, 'offline');
  const stats = await radar.measurePing();
  assert.equal(requests.length, 0);
  assert.equal(stats.reason, 'offline');
});

test('a request with no answer times out and gets aborted', async () => {
  let signal;
  const radar = new TravelOdysseyNetworkRadar({
    timeoutMs: 15,
    navigatorRef: { onLine: true },
    fetchImpl: (url, init) => { signal = init.signal; return new Promise(() => {}); }
  });
  const stats = await radar.measurePing();
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(signal.aborted, true);
});

test('renderGauge places the needle on a 270 degree log dial', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(2000), 1);
  assert.equal(latencyToRatio(9000), 1);
  assert.equal(latencyToRatio(-4), 0);
  assert.ok(latencyToRatio(50) > 0.5 && latencyToRatio(50) < 0.55);

  const attrs = {};
  const needle = { style: {} };
  const text = { textContent: '' };
  const radar = new TravelOdysseyNetworkRadar({
    navigatorRef: null,
    elements: { gaugeValue: { setAttribute: (k, v) => { attrs[k] = v; } }, gaugeNeedle: needle, latencyText: text }
  });
  assert.deepEqual(radar.renderGauge(2000), { ratio: 1, angle: 135, offset: 0 });
  assert.equal(needle.style.transform, 'rotate(135deg)');
  assert.equal(attrs['stroke-dashoffset'], '0');
  assert.equal(text.textContent, '2000');
  const mid = radar.renderGauge(Math.sqrt(2001) - 1);
  assert.equal(mid.angle, 0);
  radar.renderGauge(null);
  assert.equal(text.textContent, '--');
  assert.equal(needle.style.transform, 'rotate(-135deg)');
});

test('use case guide grades messaging, uploads and video calls', () => {
  const { radar } = rig();
  const grades = (stats) => Object.fromEntries(radar.assessUseCases(stats).map((u) => [u.id, u.grade]));
  assert.deepEqual(grades({ status: 'online', latencyMs: 60, jitterMs: 8, lossPercent: 0 }), { messages: 'good', uploads: 'good', video: 'good' });
  assert.deepEqual(grades({ status: 'slow', latencyMs: 320, jitterMs: 70, lossPercent: 0 }), { messages: 'good', uploads: 'good', video: 'patchy' });
  assert.deepEqual(grades({ status: 'slow', latencyMs: 900, jitterMs: 200, lossPercent: 25 }), { messages: 'patchy', uploads: 'patchy', video: 'no' });
  assert.deepEqual(grades({ status: 'offline', latencyMs: null, jitterMs: 0, lossPercent: 100 }), { messages: 'no', uploads: 'no', video: 'no' });
});

test('auto checks run on an interval and stop while the tab is hidden', () => {
  const timers = manualTimers();
  const { radar } = rig({ timers, intervalMs: 5000 });
  const { win, doc } = pageStubs();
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

test('bindNetworkListeners follows offline and online events and unbinds cleanly', async () => {
  const timers = manualTimers();
  const { radar, requests, nav } = rig({ timers, latencies: [30, 30] });
  const { win, doc } = pageStubs();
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
  assert.equal(requests.length, 1);
  assert.equal(radar.getStats().status, 'online');

  unbind();
  win.dispatchEvent(new Event('online'));
  assert.equal(requests.length, 1);
});
