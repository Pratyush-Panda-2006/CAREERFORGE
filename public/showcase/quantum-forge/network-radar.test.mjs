import test from 'node:test';
import assert from 'node:assert/strict';
import { DIAL_START, DIAL_SWEEP, QuantumForgeNetworkRadar, latencyToRatio, percentile } from './network-radar.js';

// The fake clock jumps by the queued latency each time a request goes out.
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
  const radar = new QuantumForgeNetworkRadar({ target: '/showcase/quantum-forge/network-radar.html', fetchImpl, now: () => clock, navigatorRef: nav, ...options });
  return { radar, calls, nav };
}

function fakeIntervals() {
  const active = new Map();
  let next = 0;
  return {
    active,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: (fn, ms) => { next += 1; active.set(next, { fn, ms }); return next; },
    clearInterval: (id) => active.delete(id),
  };
}

function recordingContext() {
  const calls = [];
  const ctx = { calls };
  for (const name of ['clearRect', 'beginPath', 'arc', 'stroke', 'fillText', 'moveTo', 'lineTo', 'fill']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  return ctx;
}

test('calculateJitter averages the change between back to back samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([10, 30, 20]), 15);
  assert.equal(radar.calculateJitter([25, 25, 25]), 0);
  assert.equal(radar.calculateJitter([8]), 0);
  assert.equal(radar.calculateJitter([]), 0);
  assert.equal(radar.calculateJitter([10, null, Number.NaN, 40]), 30);
});

test('spread is the standard deviation and percentile picks by rank', () => {
  const { radar } = setup();
  assert.equal(radar.calculateSpread([2, 4, 4, 4, 5, 5, 7, 9]), 2);
  assert.equal(radar.calculateSpread([50]), 0);
  assert.equal(percentile([30, 10, 20, 40], 50), 20);
  assert.equal(percentile([30, 10, 20, 40], 95), 40);
  assert.equal(percentile([], 50), null);
});

test('measurePing times a same-origin HEAD request with a cache buster', async () => {
  const { radar, calls } = setup({ latencies: [37] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 37);
  assert.equal(stats.status, 'online');
  assert.equal(calls[0].url, '/showcase/quantum-forge/network-radar.html?radar=1');
  assert.equal(calls[0].init.method, 'HEAD');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.credentials, 'same-origin');
  await radar.measurePing();
  assert.ok(calls[1].url.endsWith('?radar=2'));

  const { radar: withQuery, calls: queryCalls } = setup({ target: '/page.html?x=1' });
  await withQuery.measurePing();
  assert.equal(queryCalls[0].url, '/page.html?x=1&radar=1');
});

test('calls made while a check is running share that check', async () => {
  const { radar, calls } = setup({ latencies: [15] });
  const [first, second] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(first, second);
});

test('stats cover median, p95, jitter, spread and loss over the window', async () => {
  const { radar } = setup({ latencies: [999, 20, 40, 30, 0], fail: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 4, 'the oldest sample drops out of the window');
  assert.equal(stats.medianMs, 30);
  assert.equal(stats.p95Ms, 40);
  assert.equal(stats.jitterMs, 15);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
});

test('status goes slow on high latency or jitter and back to online when calm', async () => {
  const { radar } = setup({ latencies: [420, 25, 220] });
  assert.equal((await radar.measurePing()).status, 'slow');
  assert.equal((await radar.measurePing()).status, 'slow', 'jitter of 395 ms is still slow');
  assert.equal(radar.explain(radar.getStats()), 'Slow because jitter is over 80 ms.');
  const third = await radar.measurePing();
  assert.equal(radar.explain(third), 'Slow because jitter is over 80 ms.');
  const { radar: calm } = setup({ latencies: [30, 34, 31] });
  for (let i = 0; i < 2; i += 1) await calm.measurePing();
  assert.equal((await calm.measurePing()).status, 'online');
});

test('an offline browser skips the request', async () => {
  const { radar, calls } = setup({ online: false });
  assert.equal(radar.getStats().status, 'offline');
  const stats = await radar.measurePing();
  assert.equal(calls.length, 0);
  assert.equal(stats.reason, 'offline');
  assert.equal(stats.status, 'offline');
});

test('a request that never answers times out and gets aborted', async () => {
  let signal;
  const radar = new QuantumForgeNetworkRadar({
    timeoutMs: 25,
    navigatorRef: { onLine: true },
    fetchImpl: (url, init) => { signal = init.signal; return new Promise(() => {}); },
  });
  const stats = await radar.measurePing();
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(signal.aborted, true);
});

test('the dial uses a log scale between 5 ms and 2 s', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(5), 0);
  assert.equal(latencyToRatio(2000), 1);
  assert.equal(latencyToRatio(9000), 1);
  assert.equal(latencyToRatio(Number.NaN), 0);
  assert.ok(Math.abs(latencyToRatio(100) - Math.log(20) / Math.log(400)) < 1e-12);
  assert.ok(latencyToRatio(40) - latencyToRatio(10) > 0.2, 'small latencies stay readable');
});

test('renderGauge draws the arc, ticks and needle and fills the readout', () => {
  const ctx = recordingContext();
  const value = { textContent: '' };
  const radar = new QuantumForgeNetworkRadar({ context: ctx, elements: { latencyValue: value } });
  const fast = radar.renderGauge(100);
  assert.equal(fast.zone, 'online');
  assert.ok(Math.abs(fast.angle - (DIAL_START + fast.ratio * DIAL_SWEEP)) < 1e-12);
  assert.equal(value.textContent, '100');
  const arcs = ctx.calls.filter(([name]) => name === 'arc');
  assert.equal(arcs.length, 3, 'track, value arc and needle hub');
  assert.equal(arcs[1][5], fast.angle);
  assert.deepEqual(ctx.calls.filter(([name]) => name === 'fillText').map((call) => call[1]), ['5', '20', '100', '500', '2s']);

  ctx.calls.length = 0;
  const parked = radar.renderGauge(null);
  assert.deepEqual(parked, { ratio: 0, angle: DIAL_START, zone: 'offline' });
  assert.equal(value.textContent, '--');
  assert.equal(ctx.calls.filter(([name]) => name === 'arc').length, 2, 'no value arc at zero');
  assert.equal(radar.renderGauge(800).zone, 'slow');
});

test('auto refresh polls on an interval and pauses while the tab is hidden', () => {
  const timers = fakeIntervals();
  const { radar } = setup({ timers, intervalMs: 5000 });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  radar.bindNetworkListeners(win, doc);
  radar.startAuto();
  assert.equal(timers.active.size, 1);
  assert.equal([...timers.active.values()][0].ms, 5000);

  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.active.size, 0);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.active.size, 1);
  radar.stopAuto();
  assert.equal(timers.active.size, 0);
});

test('bindNetworkListeners follows offline and online events and can be removed', async () => {
  const timers = fakeIntervals();
  const { radar, calls, nav } = setup({ timers, latencies: [22, 22] });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const unbind = radar.bindNetworkListeners(win, doc);
  radar.startAuto();

  nav.onLine = false;
  win.dispatchEvent(new Event('offline'));
  assert.equal(radar.getStats().status, 'offline');
  assert.equal(timers.active.size, 0);

  nav.onLine = true;
  win.dispatchEvent(new Event('online'));
  assert.equal(timers.active.size, 1);
  await radar.pending;
  assert.equal(calls.length, 1);
  assert.equal(radar.getStats().status, 'online');

  unbind();
  win.dispatchEvent(new Event('online'));
  assert.equal(calls.length, 1);
});

test('the status text only changes when the status does', async () => {
  const writes = [];
  const statusText = { set textContent(v) { writes.push(v); }, get textContent() { return writes.at(-1); } };
  const { radar } = setup({ latencies: [20, 22, 21, 500], elements: { statusText } });
  for (let i = 0; i < 4; i += 1) await radar.measurePing();
  assert.deepEqual(writes, ['Online', 'Slow']);
});
