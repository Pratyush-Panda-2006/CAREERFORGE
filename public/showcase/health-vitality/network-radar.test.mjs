import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityNetworkRadar, latencyToRatio, sparkline } from './network-radar.js';

// Fake clock that moves forward by the next queued latency each time a request goes out.
function setup({ latencies = [], fail = [], online = true, ...options } = {}) {
  let clock = 500;
  const calls = [];
  const nav = { onLine: online };
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const index = calls.length - 1;
    clock += latencies[index] ?? 0;
    if (fail.includes(index)) throw new TypeError('Failed to fetch');
    return { status: 200 };
  };
  const radar = new HealthVitalityNetworkRadar({
    target: '/showcase/health-vitality/network-radar.html',
    fetchImpl,
    now: () => clock,
    clock: () => 0,
    navigatorRef: nav,
    ...options
  });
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

const fakeDoc = () => Object.assign(new EventTarget(), { visibilityState: 'visible' });

test('calculateJitter averages the change between neighbouring samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([30, 50, 40]), 15);
  assert.equal(radar.calculateJitter([22, 22, 22]), 0);
  assert.equal(radar.calculateJitter([80]), 0);
  assert.equal(radar.calculateJitter(undefined), 0);
  assert.equal(radar.calculateJitter([10, null, 40, Infinity]), 30);
});

test('measurePing sends a same-origin HEAD request with a cache buster', async () => {
  const { radar, calls } = setup({ latencies: [37.25] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 37.3);
  assert.equal(stats.status, 'online');
  assert.equal(calls[0].url, '/showcase/health-vitality/network-radar.html?rtt=1');
  assert.equal(calls[0].init.method, 'HEAD');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.credentials, 'same-origin');
  await radar.measurePing();
  assert.equal(calls[1].url.endsWith('?rtt=2'), true);

  const { radar: withQuery, calls: queryCalls } = setup({ target: '/page.html?x=1' });
  await withQuery.measurePing();
  assert.equal(queryCalls[0].url, '/page.html?x=1&rtt=1');
});

test('a second call while a check runs reuses the same request', async () => {
  const { radar, calls } = setup({ latencies: [15] });
  const [first, second] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(first, second);
  assert.equal(radar.pending, null);
});

test('stats cover average, best, worst, jitter and loss over the window', async () => {
  const { radar } = setup({ latencies: [99, 20, 40, 30, 0], fail: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 4);
  assert.equal(stats.avgMs, 30);
  assert.equal(stats.bestMs, 20);
  assert.equal(stats.worstMs, 40);
  assert.equal(stats.jitterMs, 15);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
  assert.equal(stats.latencyMs, null);
});

test('status turns slow on high latency, jitter or loss', async () => {
  const { radar } = setup({ latencies: [400] });
  assert.equal((await radar.measurePing()).status, 'slow');

  const { radar: jumpy } = setup({ latencies: [20, 220] });
  await jumpy.measurePing();
  const stats = await jumpy.measurePing();
  assert.equal(stats.jitterMs, 200);
  assert.equal(stats.status, 'slow');

  const { radar: lossy } = setup({ latencies: [20, 0, 20, 20], fail: [1] });
  for (let i = 0; i < 4; i += 1) await lossy.measurePing();
  assert.equal(lossy.getStats().lossPercent, 25);
  assert.equal(lossy.getStats().status, 'slow');

  const { radar: calm } = setup({ latencies: [18, 21, 19] });
  for (let i = 0; i < 3; i += 1) await calm.measurePing();
  assert.equal(calm.getStats().status, 'online');
});

test('an offline browser skips the request', async () => {
  const { radar, calls } = setup({ online: false });
  assert.equal(radar.getStats().status, 'offline');
  const stats = await radar.measurePing();
  assert.equal(calls.length, 0);
  assert.equal(stats.reason, 'offline');
  assert.match(radar.explain(stats), /offline/);
});

test('a check with no reply times out and aborts the request', async () => {
  let signal;
  const radar = new HealthVitalityNetworkRadar({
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
  assert.match(radar.explain(stats), /0.025 seconds/);
});

test('renderGauge maps latency onto the ring and needle', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(-5), 0);
  assert.equal(latencyToRatio(1000), 1);
  assert.equal(latencyToRatio(9000), 1);
  assert.equal(latencyToRatio(NaN), 0);
  assert.ok(latencyToRatio(10) < latencyToRatio(80));
  assert.ok(Math.abs(latencyToRatio(Math.sqrt(1001) - 1) - 0.5) < 1e-9);

  const attrs = {};
  const needle = { style: {} };
  const value = { textContent: '' };
  const radar = new HealthVitalityNetworkRadar({
    elements: { gaugeValue: { setAttribute: (k, v) => { attrs[k] = v; } }, gaugeNeedle: needle, latencyValue: value }
  });
  assert.deepEqual(radar.renderGauge(1000), { ratio: 1, angle: 135, filled: 75 });
  assert.equal(attrs['stroke-dasharray'], '75 100');
  assert.equal(needle.style.transform, 'rotate(135deg)');
  assert.equal(value.textContent, '1000');
  radar.renderGauge(null);
  assert.equal(attrs['stroke-dasharray'], '0 100');
  assert.equal(needle.style.transform, 'rotate(-135deg)');
  assert.equal(value.textContent, '--');
});

test('sparkline breaks the line at failed checks', () => {
  const history = [
    { ok: true, latencyMs: 1000 },
    { ok: true, latencyMs: 0 },
    { ok: false, latencyMs: null },
    { ok: true, latencyMs: 1000 }
  ];
  const { segments, failures } = sparkline(history, { width: 30, height: 10, slots: 4 });
  assert.deepEqual(segments, ['0,0 10,10', '30,0']);
  assert.deepEqual(failures, [20]);
  // A short history is pushed to the right edge.
  assert.deepEqual(sparkline([{ ok: true, latencyMs: 0 }], { width: 30, height: 10, slots: 4 }).segments, ['30,10']);
});

test('auto refresh runs on an interval and pauses while the tab is hidden', () => {
  const timers = fakeTimers();
  const { radar } = setup({ timers, intervalMs: 5000 });
  const doc = fakeDoc();
  radar.bindNetworkListeners(new EventTarget(), doc);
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
  const win = new EventTarget();
  const unbind = radar.bindNetworkListeners(win, fakeDoc());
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

test('the status live region only changes when the status changes', async () => {
  const writes = [];
  const statusText = {
    set textContent(value) { writes.push(value); },
    get textContent() { return writes.at(-1); }
  };
  const { radar } = setup({ latencies: [20, 22, 600], elements: { statusText } });
  radar.render();
  await radar.measurePing();
  await radar.measurePing();
  await radar.measurePing();
  assert.deepEqual(writes, ['Checking', 'Online', 'Slow']);
});
