import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeveloperPortfolioNetworkRadar, latencyToRatio, STATUS_COLORS } from './network-radar.js';

// The fake clock jumps by the next queued latency every time a request goes out.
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
  const radar = new DeveloperPortfolioNetworkRadar({
    target: '/showcase/developer-portfolio/network-radar.html',
    fetchImpl,
    now: () => clock,
    navigatorRef: nav,
    ...options,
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
    setInterval: (fn, ms) => {
      id += 1;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval: (handle) => intervals.delete(handle),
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

const fakeDoc = () => Object.assign(new EventTarget(), { visibilityState: 'visible' });

test('calculateJitter is the mean change between consecutive samples', () => {
  const { radar } = setup();
  assert.equal(radar.calculateJitter([10, 20, 15]), 7.5);
  assert.equal(radar.calculateJitter([40, 40, 40]), 0);
  assert.equal(radar.calculateJitter([12]), 0);
  assert.equal(radar.calculateJitter([]), 0);
  assert.equal(radar.calculateJitter(undefined), 0);
  assert.equal(radar.calculateJitter([10, Number.NaN, 30]), 20);
});

test('measurePing times a same-origin HEAD request with a cache buster', async () => {
  const { radar, calls } = setup({ latencies: [42, 18] });
  const stats = await radar.measurePing();
  assert.equal(stats.latencyMs, 42);
  assert.equal(stats.status, 'online');
  assert.equal(calls[0].url, '/showcase/developer-portfolio/network-radar.html?ping=1');
  assert.equal(calls[0].init.method, 'HEAD');
  assert.equal(calls[0].init.cache, 'no-store');
  await radar.measurePing();
  assert.ok(calls[1].url.endsWith('?ping=2'));
  assert.deepEqual(radar.logLines(), ['seq=2 HEAD 200 time=18 ms', 'seq=1 HEAD 200 time=42 ms']);
});

test('pressing ping twice during one check sends a single request', async () => {
  const { radar, calls } = setup({ latencies: [20] });
  const [a, b] = await Promise.all([radar.measurePing(), radar.measurePing()]);
  assert.equal(calls.length, 1);
  assert.equal(a, b);
});

test('stats cover average, best, worst, jitter and loss over the window', async () => {
  const { radar } = setup({ latencies: [99, 20, 40, 30, 0], fail: [4], windowSize: 4 });
  for (let i = 0; i < 5; i += 1) await radar.measurePing();
  const stats = radar.getStats();
  assert.equal(stats.checks, 4, 'the first sample fell out of the window');
  assert.equal(stats.avgMs, 30);
  assert.equal(stats.minMs, 20);
  assert.equal(stats.maxMs, 40);
  assert.equal(stats.jitterMs, 15);
  assert.equal(stats.lossPercent, 25);
  assert.equal(stats.status, 'offline');
  assert.equal(stats.reason, 'network');
  assert.equal(radar.logLines()[0], 'seq=5 request failed');
});

test('status turns slow on high latency or jitter and back to online when it settles', async () => {
  const { radar } = setup({ latencies: [450, 30, 31, 30, 31, 30, 30, 31, 30, 31, 30] });
  assert.equal((await radar.measurePing()).status, 'slow');
  assert.equal((await radar.measurePing()).status, 'slow', 'a 420 ms swing is too much jitter');
  for (let i = 0; i < 8; i += 1) await radar.measurePing();
  assert.equal((await radar.measurePing()).status, 'online');
});

test('an offline browser skips the request and reports offline', async () => {
  const { radar, calls } = setup({ online: false });
  assert.equal(radar.getStats().status, 'offline');
  const stats = await radar.measurePing();
  assert.equal(calls.length, 0);
  assert.equal(stats.reason, 'offline');
  assert.equal(radar.logLines()[0], 'seq=1 skipped, browser offline');
});

test('a request that never answers times out and is aborted', async () => {
  let signal;
  const radar = new DeveloperPortfolioNetworkRadar({
    timeoutMs: 20,
    navigatorRef: { onLine: true },
    fetchImpl: (url, init) => {
      signal = init.signal;
      return new Promise(() => {});
    },
  });
  const stats = await radar.measurePing();
  assert.equal(stats.reason, 'timeout');
  assert.equal(stats.status, 'offline');
  assert.equal(signal.aborted, true);
  assert.equal(radar.logLines()[0], 'seq=1 timed out after 0.02 s');
});

test('renderGauge maps latency onto the arc, needle and readout', () => {
  assert.equal(latencyToRatio(0), 0);
  assert.equal(latencyToRatio(250), 0.5);
  assert.equal(latencyToRatio(1000), 1);
  assert.equal(latencyToRatio(5000), 1);
  assert.equal(latencyToRatio(Number.NaN), 0);

  const ctx = fakeContext();
  const readout = { textContent: '' };
  const radar = new DeveloperPortfolioNetworkRadar({ context: ctx, elements: { latencyValue: readout } });
  assert.deepEqual(radar.renderGauge(250, 'slow'), { ratio: 0.5, angle: 0, color: STATUS_COLORS.slow });
  assert.equal(readout.textContent, '250');
  const arcs = ctx.calls.filter((call) => call[0] === 'arc');
  // Track, value arc, needle hub. The value arc ends half way round the top half.
  assert.equal(arcs.length, 3);
  assert.ok(Math.abs(arcs[1][5] - Math.PI * 1.5) < 1e-9);
  assert.equal(ctx.calls.filter((call) => call[0] === 'fillText').length, 5);

  ctx.calls.length = 0;
  assert.equal(radar.renderGauge(null).angle, -90);
  assert.equal(readout.textContent, '--');
  assert.equal(ctx.calls.filter((call) => call[0] === 'arc').length, 2, 'no value arc at zero');
});

test('auto refresh polls on an interval and pauses while the tab is hidden', () => {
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

test('bindNetworkListeners reacts to offline and online events and can unbind', async () => {
  const timers = fakeTimers();
  const { radar, calls, nav } = setup({ timers, latencies: [25, 25] });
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
  await radar.inFlight;
  assert.equal(calls.length, 1);
  assert.equal(radar.getStats().status, 'online');

  unbind();
  win.dispatchEvent(new Event('online'));
  assert.equal(calls.length, 1);
});

test('the status text only changes when the status does', async () => {
  let writes = 0;
  let text = '';
  const statusText = {
    get textContent() { return text; },
    set textContent(value) { writes += 1; text = value; },
  };
  const { radar } = setup({ latencies: [20, 22, 21], elements: { statusText } });
  for (let i = 0; i < 3; i += 1) await radar.measurePing();
  assert.equal(text, 'Online');
  assert.equal(writes, 1);
});
