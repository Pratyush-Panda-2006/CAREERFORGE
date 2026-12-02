import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CulinaryBistroNetworkRadar,
  arcPath,
  latencyToRatio,
  polarPoint,
  ratioToAngle,
  sparklinePoints,
  standardDeviation
} from './network-radar.js';

const PAGE = '/showcase/culinary-bistro/network-radar.html';

// Fake fetch and clock: each request moves the clock by the next queued latency.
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
  const radar = new CulinaryBistroNetworkRadar({ target: PAGE, fetchImpl, now: () => clock, navigatorRef: nav, ...options });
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

const page = () => ({ win: new EventTarget(), doc: Object.assign(new EventTarget(), { visibilityState: 'visible' }) });

test('calculateJitter averages the change between consecutive samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([12, 20, 14]), 7);
  assert.equal(radar.calculateJitter([30, 30, 30]), 0);
  assert.equal(radar.calculateJitter([9]), 0);
  assert.equal(radar.calculateJitter(undefined), 0);
  assert.equal(radar.calculateJitter([10, null, 40]), 30);
});

test('standardDeviation gives the spread of the samples', () => {
  assert.equal(standardDeviation([2, 4, 4, 4, 5, 5, 7, 9]), 2);
  assert.equal(standardDeviation([50]), 0);
  assert.equal(standardDeviation([]), 0);
});

test('measurePing sends a same-origin HEAD with a cache buster and times it', async () => {
  const { radar, calls } = setup({ latencies: [38, 41] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 38);
  assert.equal(stats.status, 'online');
  assert.equal(calls[0].url, `${PAGE}?radar=1`);
  assert.deepEqual({ method: calls[0].init.method, cache: calls[0].init.cache, credentials: calls[0].init.credentials },
    { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' });
  await radar.measurePing();
  assert.equal(calls[1].url, `${PAGE}?radar=2`);
  const { radar: withQuery, calls: queryCalls } = setup({ target: '/menu?lang=fr' });
  await withQuery.measurePing();
  assert.equal(queryCalls[0].url, '/menu?lang=fr&radar=1');
});

test('two measurePing calls at once share one request', async () => {
  const { radar, calls } = setup({ latencies: [15] });
  const [first, second] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(first, second);
});

test('stats cover average, best, worst, spread, jitter and loss over the window', async () => {
  const { radar } = setup({ latencies: [999, 20, 40, 30, 0], fail: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 4);
  assert.equal(stats.avgMs, 30);
  assert.equal(stats.bestMs, 20);
  assert.equal(stats.worstMs, 40);
  assert.equal(stats.jitterMs, 15);
  assert.equal(stats.spreadMs, 8.2);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
});

test('status goes slow on high latency, jitter or loss and back to online', async () => {
  const { radar } = setup({ latencies: [300, 20, 260] });
  assert.equal((await radar.measurePing()).status, 'slow');
  assert.equal((await radar.measurePing()).status, 'slow');
  const { radar: calm } = setup({ latencies: [22, 25, 24] });
  for (let i = 0; i < 2; i += 1) await calm.measurePing();
  assert.equal((await calm.measurePing()).status, 'online');
  const { radar: lossy } = setup({ latencies: [20, 0, 20, 20], fail: [1] });
  for (let i = 0; i < 3; i += 1) await lossy.measurePing();
  assert.equal((await lossy.measurePing()).status, 'slow');
});

test('an offline device skips the request and reports offline', async () => {
  const { radar, calls } = setup({ online: false });
  assert.equal(radar.getStats().status, 'offline');
  const stats = await radar.measurePing();
  assert.equal(calls.length, 0);
  assert.equal(stats.reason, 'offline');
  assert.equal(radar.explain(stats), 'This device says it has no network. Checks start again when it reconnects.');
});

test('a request that never answers times out and gets aborted', async () => {
  let signal;
  const radar = new CulinaryBistroNetworkRadar({
    timeoutMs: 25,
    navigatorRef: { onLine: true },
    fetchImpl: (url, init) => { signal = init.signal; return new Promise(() => {}); }
  });
  const stats = await radar.measurePing();
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(signal.aborted, true);
});

test('gauge helpers map latency onto a 240 degree dial', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(-4), 0);
  assert.equal(latencyToRatio(NaN), 0);
  assert.equal(latencyToRatio(1500), 1);
  assert.equal(latencyToRatio(9000), 1);
  assert.ok(latencyToRatio(50) > 0.5 && latencyToRatio(50) < 0.55);
  assert.equal(ratioToAngle(0), -120);
  assert.equal(ratioToAngle(0.5), 0);
  assert.equal(ratioToAngle(2), 120);
  assert.deepEqual(polarPoint(0), { x: 120, y: 28 });
  assert.deepEqual(polarPoint(90), { x: 212, y: 120 });
  assert.equal(arcPath(-120, 120), 'M 40.3 166 A 92 92 0 1 1 199.7 166');
  assert.match(arcPath(-120, 0), / 0 0 1 /);
});

test('renderGauge moves the needle, arc, readout and meter values', () => {
  const arcAttrs = {};
  const meterAttrs = {};
  const needle = { style: {} };
  const value = { textContent: '' };
  const radar = new CulinaryBistroNetworkRadar({
    elements: {
      gaugeArc: { setAttribute: (k, v) => { arcAttrs[k] = v; } },
      gaugeMeter: { setAttribute: (k, v) => { meterAttrs[k] = v; } },
      gaugeNeedle: needle,
      latencyValue: value
    }
  });
  const result = radar.renderGauge(1500);
  assert.deepEqual(result, { ratio: 1, angle: 120, dashOffset: 0 });
  assert.equal(needle.style.transform, 'rotate(120deg)');
  assert.equal(arcAttrs['stroke-dashoffset'], '0');
  assert.equal(value.textContent, '1500');
  assert.equal(meterAttrs['aria-valuetext'], '1500 milliseconds');
  radar.renderGauge(4000);
  assert.equal(meterAttrs['aria-valuenow'], '1500');
  radar.renderGauge(null);
  assert.equal(value.textContent, '--');
  assert.equal(needle.style.transform, 'rotate(-120deg)');
  assert.equal(meterAttrs['aria-valuetext'], 'No reading');
});

test('sparklinePoints spreads samples across the width and pins failures to the top', () => {
  assert.deepEqual(sparklinePoints([]), []);
  const points = sparklinePoints([{ ok: true, latencyMs: 0 }, { ok: false, latencyMs: null }, { ok: true, latencyMs: 1500 }], 200, 50);
  assert.deepEqual(points.map((p) => p.x), [0, 100, 200]);
  assert.deepEqual(points.map((p) => p.y), [48, 2, 2]);
  assert.deepEqual(points.map((p) => p.ok), [true, false, true]);
  assert.equal(sparklinePoints([{ ok: true, latencyMs: 10 }], 200, 50)[0].x, 100);
});

test('auto refresh runs on an interval and pauses while the tab is hidden', () => {
  const timers = fakeTimers();
  const { radar, nav } = setup({ timers, intervalMs: 6000 });
  const { win, doc } = page();
  radar.bindNetworkListeners(win, doc);
  radar.startAuto();
  assert.equal(timers.intervals.size, 1);
  assert.equal([...timers.intervals.values()][0].ms, 6000);
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.intervals.size, 0);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.intervals.size, 1);
  nav.onLine = false;
  radar.reschedule();
  assert.equal(timers.intervals.size, 0);
  nav.onLine = true;
  radar.stopAuto();
  assert.equal(timers.intervals.size, 0);
});

test('bindNetworkListeners reacts to offline and online and can be removed', async () => {
  const timers = fakeTimers();
  const { radar, calls, nav } = setup({ timers, latencies: [18, 18] });
  const { win, doc } = page();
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

test('connection hint uses the Network Information API only when it exists', () => {
  const target = { textContent: '' };
  const radar = new CulinaryBistroNetworkRadar({ navigatorRef: { onLine: true, connection: { effectiveType: '4g', rtt: 50, downlink: 10 } }, elements: { connectionInfo: target } });
  radar.renderConnectionHint();
  assert.equal(target.textContent, 'Browser estimate: 4g class, about 50 ms round trip, 10 Mb/s down.');
  const plain = new CulinaryBistroNetworkRadar({ navigatorRef: { onLine: true }, elements: { connectionInfo: target } });
  plain.renderConnectionHint();
  assert.match(target.textContent, /does not share/);
  const unknown = new CulinaryBistroNetworkRadar({ navigatorRef: { onLine: true, connection: { effectiveType: '3g', rtt: 0, downlink: 0 } }, elements: { connectionInfo: target } });
  unknown.renderConnectionHint();
  assert.equal(target.textContent, 'Browser estimate: 3g class.');
});
