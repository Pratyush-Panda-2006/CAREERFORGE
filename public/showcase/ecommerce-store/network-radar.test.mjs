import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHECKOUT_STEPS,
  EcommerceStoreNetworkRadar,
  assessReadiness,
  describeArc,
  estimateCheckoutWait,
  latencyToRatio,
  sparklinePoints
} from './network-radar.js';

const PAGE = '/showcase/ecommerce-store/network-radar.html';

// Fake clock that jumps ahead by the next queued latency each time a request goes out.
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
  const radar = new EcommerceStoreNetworkRadar({ target: PAGE, fetchImpl, now: () => clock, navigatorRef: nav, ...options });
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

test('calculateJitter averages the change between back to back samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([30, 50, 20]), 25);
  assert.equal(radar.calculateJitter([42, 42, 42]), 0);
  assert.equal(radar.calculateJitter([75]), 0);
  assert.equal(radar.calculateJitter(undefined), 0);
  assert.equal(radar.calculateJitter([10, Number.NaN, 40]), 30);
});

test('measurePing times a same-origin HEAD request with a cache buster', async () => {
  const { radar, calls } = setup({ latencies: [58] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 58);
  assert.equal(stats.status, 'online');
  assert.equal(calls[0].url, `${PAGE}?ping=1`);
  assert.equal(calls[0].init.method, 'HEAD');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.credentials, 'same-origin');
  await radar.measurePing();
  assert.equal(calls[1].url, `${PAGE}?ping=2`);
});

test('a target with a query string gets &ping appended', async () => {
  const { radar, calls } = setup({ target: `${PAGE}?sale=winter` });
  await radar.measurePing();
  assert.equal(calls[0].url, `${PAGE}?sale=winter&ping=1`);
});

test('overlapping measurePing calls share one request', async () => {
  const { radar, calls } = setup({ latencies: [12] });
  const [first, second] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(first, second);
});

test('stats track average, best, worst, jitter and loss over the window', async () => {
  const { radar } = setup({ latencies: [999, 40, 60, 50, 0], fail: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 4, 'the oldest ping drops out of the window');
  assert.equal(stats.avgMs, 50);
  assert.equal(stats.minMs, 40);
  assert.equal(stats.maxMs, 60);
  assert.equal(stats.jitterMs, 15);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
});

test('status turns slow on high latency or jitter and online when steady', async () => {
  const { radar } = setup({ latencies: [520, 20, 240] });
  assert.equal((await radar.measurePing()).status, 'slow');
  assert.equal((await radar.measurePing()).status, 'slow', 'jitter of 500 ms');
  const { radar: steady } = setup({ latencies: [22, 25, 24] });
  await steady.measurePing();
  await steady.measurePing();
  assert.equal((await steady.measurePing()).status, 'online');
});

test('an offline browser skips the request and reports offline', async () => {
  const { radar, calls } = setup({ online: false });
  assert.equal(radar.getStats().status, 'offline');
  const stats = await radar.measurePing();
  assert.equal(calls.length, 0);
  assert.equal(stats.reason, 'offline');
});

test('a ping with no answer times out and the request is aborted', async () => {
  let signal;
  const radar = new EcommerceStoreNetworkRadar({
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
  assert.equal(latencyToRatio(9000), 1);
  assert.ok(Math.abs(latencyToRatio(100) - 0.52) < 0.01, '100 ms is about halfway');

  const attrs = {};
  const needle = { style: {} };
  const value = { textContent: '' };
  const radar = new EcommerceStoreNetworkRadar({
    elements: { gaugeFill: { setAttribute: (name, v) => { attrs[name] = v; } }, gaugeNeedle: needle, latencyValue: value }
  });
  assert.deepEqual(radar.renderGauge(100), { ratio: 0.52, angle: 274.8, dashOffset: 48 });
  assert.equal(attrs['stroke-dashoffset'], '48');
  assert.equal(needle.style.transform, 'rotate(274.8deg)');
  assert.equal(value.textContent, '100');
  assert.equal(radar.renderGauge(4000).angle, 390);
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

test('assessReadiness grades each store activity from the averaged stats', () => {
  const levels = (stats) => Object.fromEntries(assessReadiness(stats).map((item) => [item.id, item.level]));
  assert.deepEqual(levels({ status: 'online', avgMs: 40, jitterMs: 5, lossPercent: 0 }), { flash: 'ready', checkout: 'ready', browse: 'ready' });
  assert.deepEqual(levels({ status: 'slow', avgMs: 250, jitterMs: 60, lossPercent: 0 }), { flash: 'limited', checkout: 'ready', browse: 'ready' });
  assert.deepEqual(levels({ status: 'slow', avgMs: 700, jitterMs: 200, lossPercent: 0 }), { flash: 'blocked', checkout: 'limited', browse: 'ready' });
  assert.deepEqual(levels({ status: 'slow', avgMs: 900, jitterMs: 300, lossPercent: 30 }), { flash: 'blocked', checkout: 'blocked', browse: 'limited' });
  assert.deepEqual(levels({ status: 'offline', avgMs: 40, jitterMs: 5, lossPercent: 50 }), { flash: 'offline', checkout: 'offline', browse: 'offline' });
  assert.deepEqual(levels({ status: 'checking', avgMs: null }), { flash: 'unknown', checkout: 'unknown', browse: 'unknown' });
  assert.deepEqual(levels(null), { flash: 'unknown', checkout: 'unknown', browse: 'unknown' });
  assert.equal(assessReadiness({ status: 'online', avgMs: 40, jitterMs: 5, lossPercent: 0 })[1].text, 'Smooth');
});

test('estimateCheckoutWait adds one round trip per checkout step', () => {
  assert.equal(CHECKOUT_STEPS.length, 4);
  assert.deepEqual(estimateCheckoutWait(50, 15), { typicalMs: 200, worstMs: 260, steps: 4 });
  assert.deepEqual(estimateCheckoutWait(80, 0, 2), { typicalMs: 160, worstMs: 160, steps: 2 });
  assert.deepEqual(estimateCheckoutWait(30, Number.NaN), { typicalMs: 120, worstMs: 120, steps: 4 });
  assert.equal(estimateCheckoutWait(null), null);
  assert.equal(estimateCheckoutWait(-1), null);
  assert.equal(estimateCheckoutWait(50, 10, 0), null);
});

test('render fills the stats, readiness list and checkout estimate', async () => {
  const text = () => ({ textContent: '' });
  const elements = { avgValue: text(), lossValue: text(), checksValue: text(), jitterBadge: text(), checkoutEstimate: text(), statusLabel: text() };
  const { radar } = setup({ latencies: [40, 60], elements });
  await radar.measurePing();
  assert.equal(elements.jitterBadge.textContent, 'Jitter -- ms');
  await radar.measurePing();
  assert.equal(elements.avgValue.textContent, '50 ms');
  assert.equal(elements.lossValue.textContent, '0%');
  assert.equal(elements.checksValue.textContent, '2');
  assert.equal(elements.jitterBadge.textContent, 'Jitter 20 ms');
  assert.equal(elements.statusLabel.textContent, 'Online');
  assert.match(elements.checkoutEstimate.textContent, /about 200 ms on the network, up to 280 ms/);
});

test('auto ping runs on an interval and pauses while the tab is hidden', () => {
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
