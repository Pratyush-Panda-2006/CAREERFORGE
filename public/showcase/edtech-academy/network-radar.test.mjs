import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EdtechAcademyNetworkRadar,
  assessReadiness,
  describeArc,
  latencyToRatio,
  sparklinePoints
} from './network-radar.js';

const PAGE = '/showcase/edtech-academy/network-radar.html';

// Fake clock that moves forward by the next queued latency every time a request goes out.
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
  const radar = new EdtechAcademyNetworkRadar({ target: PAGE, fetchImpl, now: () => clock, navigatorRef: nav, ...options });
  return { radar, calls, nav };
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
    clearInterval: (id) => intervals.delete(id)
  };
}

const fakePage = () => ({
  win: new EventTarget(),
  doc: Object.assign(new EventTarget(), { visibilityState: 'visible' })
});

test('calculateJitter is the mean change between consecutive samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([30, 50, 20]), 25);
  assert.equal(radar.calculateJitter([18, 18, 18]), 0);
  assert.equal(radar.calculateJitter([90]), 0);
  assert.equal(radar.calculateJitter(undefined), 0);
  assert.equal(radar.calculateJitter([10, Number.NaN, 40]), 30);
});

test('measurePing times a same-origin HEAD request with a cache buster', async () => {
  const { radar, calls } = setup({ latencies: [64] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 64);
  assert.equal(stats.status, 'online');
  assert.equal(calls[0].url, `${PAGE}?ping=1`);
  assert.equal(calls[0].init.method, 'HEAD');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.credentials, 'same-origin');
  await radar.measurePing();
  assert.equal(calls[1].url, `${PAGE}?ping=2`);
});

test('a target that already has a query string gets &ping', async () => {
  const { radar, calls } = setup({ target: `${PAGE}?cohort=7` });
  await radar.measurePing();
  assert.equal(calls[0].url, `${PAGE}?cohort=7&ping=1`);
});

test('overlapping measurePing calls share one request', async () => {
  const { radar, calls } = setup({ latencies: [15] });
  const [first, second] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(first, second);
});

test('stats track average, fastest, slowest, jitter and loss over the window', async () => {
  const { radar } = setup({ latencies: [999, 40, 60, 50, 0], fail: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 4, 'the oldest check falls out of the window');
  assert.equal(stats.avgMs, 50);
  assert.equal(stats.minMs, 40);
  assert.equal(stats.maxMs, 60);
  assert.equal(stats.jitterMs, 15);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
});

test('status is slow on high latency or jitter and online when calm', async () => {
  const { radar } = setup({ latencies: [420, 20, 240] });
  assert.equal((await radar.measurePing()).status, 'slow');
  assert.equal((await radar.measurePing()).status, 'slow', 'jitter of 400 ms');
  const { radar: calm } = setup({ latencies: [22, 25, 24] });
  await calm.measurePing();
  await calm.measurePing();
  assert.equal((await calm.measurePing()).status, 'online');
});

test('an offline browser skips the request and reports offline', async () => {
  const { radar, calls } = setup({ online: false });
  assert.equal(radar.getStats().status, 'offline');
  const stats = await radar.measurePing();
  assert.equal(calls.length, 0);
  assert.equal(stats.reason, 'offline');
});

test('a request with no answer times out and is aborted', async () => {
  let signal;
  const radar = new EdtechAcademyNetworkRadar({
    timeoutMs: 25,
    navigatorRef: { onLine: true },
    fetchImpl: (url, init) => {
      signal = init.signal;
      return new Promise(() => {});
    }
  });
  const stats = await radar.measurePing();
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(signal.aborted, true);
});

test('renderGauge maps latency onto a log scaled arc and needle', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(-5), 0);
  assert.equal(latencyToRatio(Number.NaN), 0);
  assert.equal(latencyToRatio(1000), 1);
  assert.equal(latencyToRatio(8000), 1);
  assert.ok(Math.abs(latencyToRatio(100) - 0.52) < 0.01, '100 ms sits about halfway');

  const attrs = {};
  const needle = { style: {} };
  const value = { textContent: '' };
  const radar = new EdtechAcademyNetworkRadar({
    elements: { gaugeFill: { setAttribute: (name, v) => { attrs[name] = v; } }, gaugeNeedle: needle, latencyValue: value }
  });
  assert.deepEqual(radar.renderGauge(100), { ratio: 0.52, angle: 274.8, dashOffset: 48 });
  assert.equal(attrs['stroke-dashoffset'], '48');
  assert.equal(needle.style.transform, 'rotate(274.8deg)');
  assert.equal(value.textContent, '100');
  assert.equal(radar.renderGauge(5000).angle, 390);
  radar.renderGauge(null);
  assert.equal(value.textContent, '--');
  assert.equal(needle.style.transform, 'rotate(150deg)');
});

test('describeArc and sparklinePoints build the SVG geometry', () => {
  assert.equal(describeArc(120, 120, 88, 150, 390), 'M 43.79 164 A 88 88 0 1 1 196.21 164');
  assert.equal(describeArc(0, 0, 10, 0, 90), 'M 10 0 A 10 10 0 0 1 0 10');

  const points = sparklinePoints([{ ok: true, latencyMs: 0 }, { ok: false, latencyMs: null }, { ok: true, latencyMs: 1000 }], 200, 48);
  assert.deepEqual(points, [{ x: 0, y: 48, ok: true }, { x: 100, y: 0, ok: false }, { x: 200, y: 0, ok: true }]);
  assert.deepEqual(sparklinePoints([], 200, 48), []);
  assert.equal(sparklinePoints([{ ok: true, latencyMs: 10 }], 200, 48)[0].x, 100);
});

test('assessReadiness grades each class activity from the averaged stats', () => {
  const levels = (stats) => Object.fromEntries(assessReadiness(stats).map((item) => [item.id, item.level]));
  assert.deepEqual(levels({ status: 'online', avgMs: 40, jitterMs: 5, lossPercent: 0 }), { video: 'ready', audio: 'ready', recorded: 'ready' });
  assert.deepEqual(levels({ status: 'slow', avgMs: 250, jitterMs: 60, lossPercent: 0 }), { video: 'limited', audio: 'ready', recorded: 'ready' });
  assert.deepEqual(levels({ status: 'slow', avgMs: 700, jitterMs: 200, lossPercent: 0 }), { video: 'blocked', audio: 'blocked', recorded: 'ready' });
  assert.deepEqual(levels({ status: 'offline', avgMs: 40, jitterMs: 5, lossPercent: 50 }), { video: 'offline', audio: 'offline', recorded: 'offline' });
  assert.deepEqual(levels({ status: 'checking', avgMs: null }), { video: 'unknown', audio: 'unknown', recorded: 'unknown' });
  assert.equal(assessReadiness({ status: 'online', avgMs: 40, jitterMs: 5, lossPercent: 0 })[0].text, 'Good to go');
});

test('auto refresh polls on an interval and pauses while the tab is hidden', () => {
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

test('bindNetworkListeners follows offline and online events and can unbind', async () => {
  const timers = fakeTimers();
  const { radar, calls, nav } = setup({ timers, latencies: [30, 30] });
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
  await radar.pending;
  assert.equal(calls.length, 1);
  assert.equal(radar.getStats().status, 'online');

  unbind();
  win.dispatchEvent(new Event('online'));
  assert.equal(calls.length, 1);
});
