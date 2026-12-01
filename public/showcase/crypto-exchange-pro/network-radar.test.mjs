import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CryptoExchangeProNetworkRadar, GAUGE_START, GAUGE_SWEEP, latencyToRatio, percentile95 } from './network-radar.js';

const PAGE = '/showcase/crypto-exchange-pro/network-radar.html';

// Each request moves the fake clock forward by the next queued latency. Indexes in `fail`
// throw like a dropped connection, indexes in `hang` never answer.
function makeRadar({ latencies = [], fail = [], hang = [], online = true, ...options } = {}) {
  let clock = 0;
  const requests = [];
  const nav = { onLine: online };
  const fetchImpl = (url, init) => {
    const index = requests.length;
    requests.push({ url, init });
    if (hang.includes(index)) {
      return new Promise((resolve, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    }
    clock += latencies[index] ?? 0;
    return fail.includes(index) ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve({ status: 200 });
  };
  const radar = new CryptoExchangeProNetworkRadar({ target: PAGE, fetchImpl, now: () => clock, clock: () => 1_700_000_000_000, navigatorRef: nav, ...options });
  return { radar, requests, nav };
}

function fakeTimers() {
  let next = 0;
  const timeouts = new Map();
  const intervals = new Map();
  return {
    timeouts,
    intervals,
    setTimeout: (fn, ms) => { next += 1; timeouts.set(next, { fn, ms }); return next; },
    clearTimeout: (id) => timeouts.delete(id),
    setInterval: (fn, ms) => { next += 1; intervals.set(next, { fn, ms }); return next; },
    clearInterval: (id) => intervals.delete(id)
  };
}

function fakeContext() {
  const calls = [];
  const ctx = { calls };
  for (const name of ['clearRect', 'beginPath', 'arc', 'stroke', 'fill', 'moveTo', 'lineTo', 'fillText']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  return ctx;
}

class FakeTarget {
  constructor() { this.listeners = {}; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
  emit(type) { (this.listeners[type] || []).forEach((fn) => fn()); }
}

test('calculateJitter averages the change between back-to-back samples', () => {
  const { radar } = makeRadar();
  assert.equal(radar.calculateJitter([20, 30, 25, 45]), 11.7);
  assert.equal(radar.calculateJitter([50, 50, 50]), 0);
  assert.equal(radar.calculateJitter([80]), 0);
  assert.equal(radar.calculateJitter(undefined), 0);
  assert.equal(radar.calculateJitter([10, Number.NaN, 40]), 30);
});

test('measurePing sends a same-origin HEAD with a cache buster and times it', async () => {
  const { radar, requests } = makeRadar({ latencies: [38, 41] });
  const sample = await radar.measurePing();
  assert.equal(sample.ok, true);
  assert.equal(sample.latencyMs, 38);
  assert.equal(requests[0].url, `${PAGE}?rtt=1`);
  assert.deepEqual([requests[0].init.method, requests[0].init.cache, requests[0].init.credentials], ['HEAD', 'no-store', 'same-origin']);
  await radar.measurePing();
  assert.equal(requests[1].url, `${PAGE}?rtt=2`);
  assert.equal(radar.getStats().status, 'online');
});

test('calls made while a ping is running share it', async () => {
  const { radar, requests } = makeRadar({ latencies: [25] });
  const [a, b] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(requests.length, 1);
  assert.equal(a, b);
});

test('a ping with no answer is aborted after the timeout', async () => {
  const timers = fakeTimers();
  const { radar, requests } = makeRadar({ hang: [0], timers, timeoutMs: 3000 });
  const running = radar.measurePing();
  assert.equal(timers.timeouts.size, 1);
  const [[, { fn, ms }]] = timers.timeouts;
  assert.equal(ms, 3000);
  fn();
  const sample = await running;
  assert.equal(sample.ok, false);
  assert.equal(sample.reason, 'timeout');
  assert.equal(requests[0].init.signal.aborted, true);
  assert.equal(timers.timeouts.size, 0, 'the timer is cleared');
});

test('stats cover average, p95, best, worst and loss', async () => {
  const { radar } = makeRadar({ latencies: [40, 60, 0, 50, 250], fail: [2] });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 5);
  assert.equal(stats.avgMs, 100);
  assert.equal(stats.bestMs, 40);
  assert.equal(stats.worstMs, 250);
  assert.equal(stats.p95Ms, 250);
  assert.equal(stats.lossPercent, 20);
  assert.equal(stats.jitterMs, 76.7);
  assert.equal(percentile95([5, 1, 3, 2, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]), 19);
  assert.equal(percentile95([]), null);
});

test('status goes online, slow and offline', async () => {
  const fast = makeRadar({ latencies: [30, 35] });
  await fast.radar.measurePing();
  await fast.radar.measurePing();
  assert.equal(fast.radar.getStats().status, 'online');

  const laggy = makeRadar({ latencies: [450] });
  await laggy.radar.measurePing();
  assert.equal(laggy.radar.getStats().status, 'slow');

  const flaky = makeRadar({ latencies: [30, 30, 30], fail: [1, 2] });
  await flaky.radar.measurePing();
  await flaky.radar.measurePing();
  assert.equal(flaky.radar.getStats().status, 'slow', 'one lost check is loss, not offline');
  await flaky.radar.measurePing();
  assert.equal(flaky.radar.getStats().status, 'offline', 'two in a row is offline');

  const { radar, requests } = makeRadar({ online: false });
  const sample = await radar.measurePing();
  assert.equal(sample.reason, 'offline');
  assert.equal(requests.length, 0, 'nothing is sent while the browser is offline');
  assert.equal(radar.getStats().status, 'offline');
});

test('the history window keeps only the newest samples', async () => {
  const { radar } = makeRadar({ latencies: [10, 20, 30, 40], windowSize: 3 });
  for (let i = 0; i < 4; i += 1) await radar.measurePing();
  assert.deepEqual(radar.samples.map((s) => s.latencyMs), [20, 30, 40]);
});

test('renderGauge maps latency onto the 270 degree dial and colours the zone', () => {
  const ctx = fakeContext();
  const { radar } = makeRadar({ context: ctx });
  const low = radar.renderGauge(50);
  assert.equal(low.zone, 'green');
  assert.ok(Math.abs(low.angle - (GAUGE_START + latencyToRatio(50) * GAUGE_SWEEP)) < 1e-9);
  assert.equal(radar.renderGauge(600).zone, 'amber');
  assert.equal(radar.renderGauge(1500).zone, 'rose');
  const top = radar.renderGauge(99999);
  assert.equal(top.ratio, 1);
  const none = radar.renderGauge(null);
  assert.deepEqual([none.ratio, none.zone, none.angle], [0, null, GAUGE_START]);
  assert.ok(ctx.calls.filter((c) => c[0] === 'clearRect').length >= 5);
  assert.equal(ctx.calls.filter((c) => c[0] === 'fillText').length, 6 * 5, 'six tick labels per frame');
});

test('latencyToRatio is a log scale clamped to the dial', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(-5), 0);
  assert.equal(latencyToRatio(2000), 1);
  assert.equal(latencyToRatio(5000), 1);
  assert.ok(latencyToRatio(20) > 0.35 && latencyToRatio(20) < latencyToRatio(80));
});

test('auto refresh pauses while the tab is hidden or the browser is offline', async () => {
  const timers = fakeTimers();
  const win = new FakeTarget();
  const doc = Object.assign(new FakeTarget(), { visibilityState: 'visible' });
  const { radar, requests, nav } = makeRadar({ timers, latencies: [20, 20, 20] });
  const unbind = radar.bindNetworkListeners(win, doc);
  radar.setAuto(true);
  assert.equal(timers.intervals.size, 1);
  assert.equal([...timers.intervals.values()][0].ms, 5000);

  doc.visibilityState = 'hidden';
  doc.emit('visibilitychange');
  assert.equal(timers.intervals.size, 0);
  doc.visibilityState = 'visible';
  doc.emit('visibilitychange');
  assert.equal(timers.intervals.size, 1);
  assert.equal(requests.length, 1, 'coming back to the tab checks at once');
  await radar.pending;

  nav.onLine = false;
  win.emit('offline');
  assert.equal(timers.intervals.size, 0);
  assert.equal(radar.getStats().status, 'offline');
  nav.onLine = true;
  win.emit('online');
  assert.equal(timers.intervals.size, 1);
  assert.equal(requests.length, 2);
  await radar.pending;

  radar.setAuto(false);
  assert.equal(timers.intervals.size, 0);
  unbind();
  assert.equal(win.listeners.online.length + win.listeners.offline.length + doc.listeners.visibilitychange.length, 0);
});

test('render fills the readout, pill, advice and recent log', async () => {
  const text = () => ({ textContent: '' });
  const doc = {
    createElement: (tag) => ({ tag, className: '', textContent: '', children: [], append(...kids) { this.children.push(...kids); } })
  };
  const log = { ownerDocument: doc, items: [], replaceChildren(...items) { this.items = items; } };
  const elements = { root: { dataset: {} }, latencyValue: text(), statusText: text(), advice: text(), jitterBadge: text(), avgValue: text(), lossValue: text(), log };
  const { radar } = makeRadar({ latencies: [120, 480], elements });
  await radar.measurePing();
  assert.equal(elements.latencyValue.textContent, '120');
  assert.equal(elements.statusText.textContent, 'Online');
  assert.equal(elements.root.dataset.status, 'online');
  await radar.measurePing();
  assert.equal(elements.statusText.textContent, 'Slow');
  assert.match(elements.advice.textContent, /Limit orders are safer/);
  assert.equal(elements.jitterBadge.textContent, 'Jitter 360 ms');
  assert.equal(elements.avgValue.textContent, '300 ms');
  assert.equal(log.items.length, 2);
  assert.equal(log.items[0].children[1].textContent, '480 ms', 'newest first');
  assert.equal(log.items[0].children[1].className, 'log-value is-amber');
});
