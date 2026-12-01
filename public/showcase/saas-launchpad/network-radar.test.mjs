import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SaasLaunchpadNetworkRadar,
  arcPath,
  gradeWorkloads,
  historyBars,
  latencyToRatio,
  percentile,
  standardDeviation
} from './network-radar.js';

const PAGE = '/showcase/saas-launchpad/network-radar.html';

// The fake clock jumps forward by the next queued latency each time a request goes out.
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
  const radar = new SaasLaunchpadNetworkRadar({ target: PAGE, fetchImpl, now: () => clock, navigatorRef: nav, ...options });
  return { radar, calls, nav };
}

function fakeTimers() {
  const intervals = new Map();
  let id = 0;
  return {
    intervals,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: (fn, ms) => {
      id += 1;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval: (key) => intervals.delete(key)
  };
}

const fakePage = () => ({ win: new EventTarget(), doc: Object.assign(new EventTarget(), { visibilityState: 'visible' }) });

test('calculateJitter averages the change between consecutive samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([40, 70, 50]), 25);
  assert.equal(radar.calculateJitter([12, 12, 12, 12]), 0);
  assert.equal(radar.calculateJitter([90]), 0);
  assert.equal(radar.calculateJitter(null), 0);
  assert.equal(radar.calculateJitter([10, Number.NaN, 25]), 15);
});

test('measurePing sends a same-origin HEAD to the page with a cache buster', async () => {
  const { radar, calls } = setup({ latencies: [48] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 48);
  assert.equal(stats.status, 'online');
  assert.equal(calls[0].url, `${PAGE}?radar=1`);
  assert.deepEqual([calls[0].init.method, calls[0].init.cache, calls[0].init.credentials], ['HEAD', 'no-store', 'same-origin']);
  await radar.measurePing();
  assert.equal(calls[1].url, `${PAGE}?radar=2`);

  const { radar: withQuery, calls: queryCalls } = setup({ target: `${PAGE}?ws=acme` });
  await withQuery.measurePing();
  assert.equal(queryCalls[0].url, `${PAGE}?ws=acme&radar=1`);
});

test('overlapping measurePing calls share a single request', async () => {
  const { radar, calls } = setup({ latencies: [20] });
  const [a, b] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(a, b);
});

test('stats cover average, p95, jitter, spread and loss over the window', async () => {
  const { radar } = setup({ latencies: [900, 40, 60, 50, 0], fail: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 4, 'the oldest check drops out of the window');
  assert.equal(stats.avgMs, 50);
  assert.equal(stats.p95Ms, 60);
  assert.equal(stats.jitterMs, 15);
  assert.equal(stats.spreadMs, 8.2);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline', 'the last check failed');
  assert.equal(stats.reason, 'network');
});

test('percentile and standardDeviation helpers', () => {
  assert.equal(percentile([30, 10, 20, 40], 50), 20);
  assert.equal(percentile([30, 10, 20, 40], 95), 40);
  assert.equal(percentile([5], 95), 5);
  assert.equal(percentile([], 95), null);
  assert.equal(standardDeviation([2, 4, 4, 4, 5, 5, 7, 9]), 2);
  assert.equal(standardDeviation([7]), 0);
});

test('status turns slow on high latency or jitter and online when steady', async () => {
  const { radar } = setup({ latencies: [450, 20, 120] });
  assert.equal((await radar.measurePing()).status, 'slow');
  assert.equal((await radar.measurePing()).status, 'slow', 'jitter of 430 ms');
  const { radar: steady } = setup({ latencies: [30, 34, 31] });
  for (let i = 0; i < 2; i += 1) await steady.measurePing();
  assert.equal((await steady.measurePing()).status, 'online');
});

test('an offline browser skips the request and a hung request times out', async () => {
  const { radar, calls } = setup({ online: false });
  assert.equal(radar.getStats().status, 'offline');
  assert.equal((await radar.measurePing()).reason, 'offline');
  assert.equal(calls.length, 0);

  let signal;
  const hung = new SaasLaunchpadNetworkRadar({
    timeoutMs: 20,
    navigatorRef: { onLine: true },
    fetchImpl: (url, init) => {
      signal = init.signal;
      return new Promise(() => {});
    }
  });
  const stats = await hung.measurePing();
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(signal.aborted, true);
});

test('renderGauge maps latency onto a square root scaled arc and needle', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(Number.NaN), 0);
  assert.equal(latencyToRatio(200), 0.5);
  assert.equal(latencyToRatio(800), 1);
  assert.equal(latencyToRatio(5000), 1);

  const attrs = {};
  const needle = { style: {} };
  const value = { textContent: '' };
  const radar = new SaasLaunchpadNetworkRadar({
    elements: { gaugeArc: { setAttribute: (name, v) => { attrs[name] = v; } }, gaugeNeedle: needle, gaugeValue: value }
  });
  assert.deepEqual(radar.renderGauge(200), { ratio: 0.5, angle: 270, dashOffset: 50 });
  assert.equal(attrs['stroke-dashoffset'], '50');
  assert.equal(attrs['stroke-opacity'], '1');
  assert.equal(needle.style.transform, 'rotate(270deg)');
  assert.equal(value.textContent, '200');
  assert.equal(radar.renderGauge(2000).angle, 405);
  radar.renderGauge(null);
  assert.equal(value.textContent, '--');
  assert.equal(needle.style.transform, 'rotate(135deg)');
  assert.equal(attrs['stroke-opacity'], '0', 'an empty arc is hidden');
});

test('arcPath and historyBars build the SVG geometry', () => {
  assert.equal(arcPath(0, 0, 10, 0, 90), 'M 10 0 A 10 10 0 0 1 0 10');
  assert.equal(arcPath(120, 120, 86, 135, 405), 'M 59.19 180.81 A 86 86 0 1 1 180.81 180.81');
  const bars = historyBars([{ ok: true, latencyMs: 200 }, { ok: false, latencyMs: null }, { ok: true, latencyMs: 0 }], 300, 60);
  assert.deepEqual(bars, [
    { x: 15, width: 70, height: 30, y: 30, ok: true },
    { x: 115, width: 70, height: 60, y: 0, ok: false },
    { x: 215, width: 70, height: 2, y: 58, ok: true }
  ]);
  assert.deepEqual(historyBars([], 200, 60), []);
  const fixed = historyBars([{ ok: true, latencyMs: 800 }], 200, 60, 20);
  assert.deepEqual(fixed, [{ x: 1.5, width: 7, height: 60, y: 0, ok: true }], 'one check fills one of 20 slots');
});

test('gradeWorkloads rates each dashboard feature', () => {
  const grades = (stats) => Object.fromEntries(gradeWorkloads(stats).map((item) => [item.id, item.grade]));
  assert.deepEqual(grades({ status: 'online', avgMs: 40, jitterMs: 5, lossPercent: 0 }), { stream: 'smooth', tokens: 'smooth', reports: 'smooth' });
  assert.deepEqual(grades({ status: 'slow', avgMs: 200, jitterMs: 50, lossPercent: 0 }), { stream: 'usable', tokens: 'smooth', reports: 'smooth' });
  assert.deepEqual(grades({ status: 'slow', avgMs: 700, jitterMs: 200, lossPercent: 15 }), { stream: 'poor', tokens: 'poor', reports: 'usable' });
  assert.deepEqual(grades({ status: 'offline', avgMs: 40, jitterMs: 5, lossPercent: 50 }), { stream: 'offline', tokens: 'offline', reports: 'offline' });
  assert.deepEqual(grades({ status: 'checking', avgMs: null }), { stream: 'pending', tokens: 'pending', reports: 'pending' });
  assert.equal(gradeWorkloads(null)[0].text, 'Waiting');
});

test('auto refresh runs on an interval and pauses while the tab is hidden', () => {
  const timers = fakeTimers();
  const { radar } = setup({ timers, intervalMs: 5000 });
  const { win, doc } = fakePage();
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
  const { win, doc } = fakePage();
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
