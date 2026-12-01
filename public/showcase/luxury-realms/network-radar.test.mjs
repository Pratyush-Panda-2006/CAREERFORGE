import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latencyToArc, LuxuryRealmsNetworkRadar, pingUrl, standardDeviation, zoneFor } from './network-radar.js';

const PAGE = '/showcase/luxury-realms/network-radar.html';

// The fake clock jumps by the queued latency each time a request goes out.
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
  const radar = new LuxuryRealmsNetworkRadar({ target: PAGE, fetchImpl, now: () => clock, navigatorRef: nav, ...options });
  return { radar, calls, nav };
}

function fakeTimers({ fireTimeouts = false } = {}) {
  const intervals = new Map();
  let id = 0;
  return {
    intervals,
    setTimeout: (fn, ms) => (fireTimeouts ? globalThis.setTimeout(fn, 0) : globalThis.setTimeout(fn, ms)),
    clearTimeout: (handle) => globalThis.clearTimeout(handle),
    setInterval: (fn, ms) => { id += 1; intervals.set(id, { fn, ms }); return id; },
    clearInterval: (handle) => intervals.delete(handle)
  };
}

test('gauge zones: under 150 ms fills half the arc, 400 ms reaches 80%, anything past 1 s is full', () => {
  assert.equal(latencyToArc(0), 0);
  assert.equal(latencyToArc(75), 0.25);
  assert.equal(latencyToArc(150), 0.5);
  assert.ok(Math.abs(latencyToArc(275) - 0.65) < 1e-9);
  assert.equal(latencyToArc(400), 0.8);
  assert.equal(latencyToArc(1000), 1);
  assert.equal(latencyToArc(5000), 1);
  assert.equal(latencyToArc(NaN), 0);
  assert.deepEqual([zoneFor(20).id, zoneFor(150).id, zoneFor(151).id, zoneFor(9000).id], ['good', 'good', 'fair', 'poor']);
});

test('calculateJitter is the mean change between consecutive round trips', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([40, 60, 50]), 15);
  assert.equal(radar.calculateJitter([30, 30, 30]), 0);
  assert.equal(radar.calculateJitter([90]), 0);
  assert.equal(radar.calculateJitter([]), 0);
  assert.equal(radar.calculateJitter([10, null, 40, NaN]), 30);
  assert.equal(standardDeviation([10, 20, 30, 40]), 11.2);
  assert.equal(standardDeviation([7]), 0);
});

test('pings never leave the page origin', () => {
  assert.equal(pingUrl(PAGE, 3), `${PAGE}?ping=3`);
  assert.equal(pingUrl('network-radar.html?lang=en', 1), 'network-radar.html?lang=en&ping=1');
  for (const bad of ['https://example.com/', 'HTTP://example.com', '//cdn.example.com/x', 'javascript:alert(1)', '\\\\host', '']) {
    assert.throws(() => pingUrl(bad, 1), TypeError, bad);
  }
  assert.throws(() => new LuxuryRealmsNetworkRadar({ target: 'https://example.com/ping' }), TypeError);
});

test('measurePing times an uncached same-origin HEAD request', async () => {
  const { radar, calls } = setup({ latencies: [48.26] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 48.3);
  assert.equal(stats.status, 'online');
  assert.equal(stats.httpStatus, 200);
  assert.equal(calls[0].url, `${PAGE}?ping=1`);
  assert.equal(calls[0].init.method, 'HEAD');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.credentials, 'same-origin');
  await radar.measurePing();
  assert.equal(calls[1].url, `${PAGE}?ping=2`);
});

test('overlapping checks share one request', async () => {
  const { radar, calls } = setup({ latencies: [30] });
  const [a, b] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(a, b);
});

test('stats cover average, best, worst, jitter, spread and loss over the window', async () => {
  const { radar } = setup({ latencies: [999, 40, 60, 50, 0], fail: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  // The 999 ms check fell out of the 4 check window.
  assert.equal(stats.checks, 4);
  assert.deepEqual([stats.avgMs, stats.bestMs, stats.worstMs, stats.jitterMs, stats.spreadMs], [50, 40, 60, 15, 8.2]);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
});

test('slow means high latency, uneven round trips or heavy loss', async () => {
  const highLatency = setup({ latencies: [520] });
  assert.equal((await highLatency.radar.measurePing()).status, 'slow');

  const uneven = setup({ latencies: [20, 200, 20] });
  for (let i = 0; i < 3; i += 1) await uneven.radar.measurePing();
  assert.equal(uneven.radar.getStats().jitterMs, 180);
  assert.equal(uneven.radar.getStats().status, 'slow');

  const lossy = setup({ latencies: [20, 0, 20, 20], fail: [1] });
  for (let i = 0; i < 4; i += 1) await lossy.radar.measurePing();
  assert.equal(lossy.radar.getStats().lossPercent, 25);
  assert.equal(lossy.radar.getStats().status, 'slow');
});

test('a check with no answer times out and aborts the request', async () => {
  let signal;
  const radar = new LuxuryRealmsNetworkRadar({
    target: PAGE,
    timeoutMs: 2500,
    timers: fakeTimers({ fireTimeouts: true }),
    navigatorRef: { onLine: true },
    fetchImpl: (url, init) => { signal = init.signal; return new Promise(() => {}); }
  });
  const stats = await radar.measurePing();
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(signal.aborted, true);
  assert.equal(radar.describe(stats), 'The last check got no answer within 2.5 seconds.');
});

test('offline browsers skip the request and the gauge drops to zero', async () => {
  const { radar, calls } = setup({ online: false });
  const stats = await radar.measurePing();
  assert.equal(calls.length, 0);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'offline');
  assert.deepEqual(radar.renderGauge(null), { arc: 0, angleDeg: 180, zone: null });
});

test('renderGauge returns the needle geometry and labels the canvas', () => {
  const attrs = {};
  const canvas = { setAttribute: (name, value) => { attrs[name] = value; } };
  const { radar } = setup({ canvas });
  assert.deepEqual(radar.renderGauge(150), { arc: 0.5, angleDeg: 270, zone: 'good' });
  assert.equal(attrs['aria-label'], 'Latency gauge: 150 milliseconds');
  assert.deepEqual(radar.renderGauge(400), { arc: 0.8, angleDeg: 324, zone: 'fair' });
  assert.equal(radar.renderGauge(1800).zone, 'poor');
  assert.equal(radar.renderGauge(1800).angleDeg, 360);
});

test('the needle glides with requestAnimationFrame but jumps under reduced motion', () => {
  const drawn = [];
  const ctx = new Proxy({}, { get: (target, key) => (key in target ? target[key] : () => {}), set: (target, key, value) => { target[key] = value; return true; } });
  const canvas = { clientWidth: 300, width: 0, height: 0, getContext: () => ctx, setAttribute() {} };
  let clock = 0;
  const frames = [];
  const radar = new LuxuryRealmsNetworkRadar({ target: PAGE, canvas, now: () => clock, raf: (fn) => { frames.push(fn); return frames.length; } });
  const draw = radar.drawGauge.bind(radar);
  radar.drawGauge = (c, arc, ms) => { drawn.push(Math.round(arc * 100) / 100); draw(c, arc, ms); };

  radar.renderGauge(150);
  assert.equal(drawn.at(-1), 0);
  clock = 225;
  frames.shift()();
  assert.ok(drawn.at(-1) > 0 && drawn.at(-1) < 0.5);
  clock = 450;
  frames.shift()();
  assert.equal(drawn.at(-1), 0.5);
  assert.equal(frames.length, 0);
  assert.equal(canvas.width, 300 * (globalThis.devicePixelRatio || 1));

  radar.reducedMotion = () => true;
  radar.renderGauge(400);
  assert.equal(drawn.at(-1), 0.8);
  assert.equal(frames.length, 0);
});

test('render fills the readouts and only rewrites the status pill when it changes', async () => {
  const names = ['latencyValue', 'statusDetail', 'jitterBadge', 'spreadValue', 'avgValue', 'lossValue', 'checksValue', 'adviceTitle', 'adviceText'];
  const elements = Object.fromEntries(names.map((n) => [n, { textContent: '' }]));
  let pillWrites = 0;
  let pill = '';
  elements.statusText = { get textContent() { return pill; }, set textContent(v) { pill = v; pillWrites += 1; } };
  elements.root = { dataset: {} };
  const { radar } = setup({ latencies: [42, 44, 700], elements });

  await radar.measurePing();
  await radar.measurePing();
  assert.equal(pill, 'Online');
  assert.equal(pillWrites, 1);
  assert.equal(elements.root.dataset.status, 'online');
  assert.equal(elements.latencyValue.textContent, '44');
  assert.equal(elements.jitterBadge.textContent, 'Jitter 2 ms');
  assert.equal(elements.checksValue.textContent, '2');
  assert.equal(elements.adviceTitle.textContent, 'Video walkthrough');

  await radar.measurePing();
  assert.equal(pill, 'Slow');
  assert.equal(pillWrites, 2);
  assert.equal(elements.adviceTitle.textContent, 'Voice call');
});

test('auto checks pause for hidden tabs and offline browsers, and listeners unbind', async () => {
  const timers = fakeTimers();
  const { radar, calls, nav } = setup({ timers, latencies: [10, 10, 10, 10] });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const unbind = radar.bindNetworkListeners(win, doc);

  radar.setAuto(true);
  assert.equal(timers.intervals.size, 1);
  assert.equal([...timers.intervals.values()][0].ms, 6000);

  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.intervals.size, 0);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.intervals.size, 1);
  await radar.pending;
  assert.equal(calls.length, 1);

  nav.onLine = false;
  win.dispatchEvent(new Event('offline'));
  assert.equal(timers.intervals.size, 0);
  assert.equal(radar.getStats().status, 'offline');
  nav.onLine = true;
  win.dispatchEvent(new Event('online'));
  await radar.pending;
  assert.equal(timers.intervals.size, 1);
  assert.equal(calls.length, 2);

  radar.setAuto(false);
  assert.equal(timers.intervals.size, 0);
  unbind();
  win.dispatchEvent(new Event('online'));
  assert.equal(radar.pending, null);
  assert.equal(calls.length, 2);
});
