import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RingBuffer,
  RollingStats,
  AnnouncementThrottle,
  createStreamGenerator,
  mulberry32,
  mean,
  stdDev,
  median,
  mad,
  scoreAgainst,
  classifyScore,
  detectAnomalyIndices,
  plotPoints,
  buildLinePath,
  buildAreaPath,
  formatValue,
  mountSparklineMonitor,
  SPARKLINE_METRICS,
  CharityMicroloansSparklineMonitor
} from './sparkline-monitor.js';

const bruteMean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const bruteStd = (a) => {
  const m = bruteMean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};
const noBadNumbers = (s) => assert.ok(!/NaN|Infinity|undefined/.test(s), `bad number in: ${s}`);
const series = (n, seed = 3, extra = {}) => {
  const g = createStreamGenerator({ seed, base: 50, noise: 2, drift: 0.5, period: 25, decimals: 3, ...extra });
  return Array.from({ length: n }, () => g.next(false));
};

test('RingBuffer keeps the newest items, returns the evicted one and wraps in order', () => {
  const ring = new RingBuffer(4);
  assert.equal(ring.push(1), undefined);
  ring.push(2);
  ring.push(3);
  assert.equal(ring.push(4), undefined);
  assert.equal(ring.push(5), 1);
  assert.equal(ring.push(6), 2);
  assert.deepEqual(ring.toArray(), [3, 4, 5, 6]);
  assert.equal(ring.get(0), 3);
  assert.equal(ring.get(3), 6);
  assert.equal(ring.get(4), undefined);
  assert.equal(ring.get(-1), undefined);
  for (let i = 7; i < 40; i += 1) ring.push(i);
  assert.deepEqual(ring.toArray(), [36, 37, 38, 39]);
  ring.clear();
  assert.equal(ring.length, 0);
  assert.deepEqual(ring.toArray(), []);
  assert.throws(() => new RingBuffer(0), RangeError);
  assert.throws(() => new RingBuffer(1.5), RangeError);
  assert.equal(new RingBuffer(1).push(9), undefined);
});

test('mulberry32 and the stream generator are deterministic per seed', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 20; i += 1) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
  assert.deepEqual(series(50, 9), series(50, 9));
  assert.notDeepEqual(series(50, 9), series(50, 10));
});

test('stream generator is calm for the first calmTicks samples even with certain spikes', () => {
  const g = createStreamGenerator({ seed: 5, base: 100, noise: 0.5, spikeProbability: 1, spikeSize: 80, calmTicks: 40 });
  const first = Array.from({ length: 40 }, () => g.next(true));
  assert.ok(Math.max(...first) < 105, `calm period contained a spike: ${Math.max(...first)}`);
  const after = Array.from({ length: 5 }, () => g.next(true));
  assert.ok(after.every((v) => v > 150), 'spikes resume after the calm period');
});

test('stream generator clamps to min/max and rounds to the requested decimals', () => {
  const g = createStreamGenerator({ seed: 2, base: 5, noise: 50, min: 0, max: 10, decimals: 1 });
  for (let i = 0; i < 200; i += 1) {
    const v = g.next(false);
    assert.ok(v >= 0 && v <= 10);
    assert.equal(v, Math.round(v * 10) / 10);
  }
});

test('injecting a spike does not change the samples that follow it', () => {
  const plain = createStreamGenerator({ seed: 8, base: 20, noise: 1 });
  const injected = createStreamGenerator({ seed: 8, base: 20, noise: 1 });
  for (let i = 0; i < 5; i += 1) {
    plain.next(false);
    injected.next(false);
  }
  const spike = injected.inject(30);
  const baseValue = plain.next(false);
  assert.ok(Math.abs(spike - baseValue - 30) < 0.02);
  for (let i = 0; i < 10; i += 1) assert.equal(injected.next(false), plain.next(false));
  assert.equal(plain.tick, injected.tick);
});

test('RollingStats (Welford) matches brute force while sliding and after removals', () => {
  const stats = new RollingStats();
  const data = series(120, 4);
  const win = [];
  for (const v of data) {
    stats.add(v);
    win.push(v);
    if (win.length > 25) stats.remove(win.shift());
    assert.ok(Math.abs(stats.mean - bruteMean(win)) < 1e-9);
    assert.ok(Math.abs(stats.std - (win.length > 1 ? bruteStd(win) : 0)) < 1e-7);
  }
  assert.equal(stats.n, 25);
});

test('RollingStats handles empty, single, constant and drained windows without NaN', () => {
  const s = new RollingStats();
  assert.equal(s.mean, 0);
  assert.equal(s.std, 0);
  s.add(7);
  assert.equal(s.mean, 7);
  assert.equal(s.std, 0);
  s.add(7);
  s.add(7);
  assert.equal(s.std, 0);
  s.remove(7);
  s.remove(7);
  s.remove(7);
  assert.equal(s.n, 0);
  assert.equal(s.mean, 0);
  s.remove(3);
  assert.equal(s.n, 0);
  assert.ok(Number.isFinite(s.variance));
});

test('mean, stdDev, median and mad on small known inputs', () => {
  assert.equal(mean([]), 0);
  assert.equal(mean([2, 4, 6]), 4);
  assert.equal(stdDev([5]), 0);
  assert.ok(Math.abs(stdDev([2, 4, 4, 4, 5, 5, 7, 9]) - 2) < 1e-12);
  assert.equal(median([]), 0);
  assert.equal(median([9, 1, 5]), 5);
  assert.equal(median([1, 2, 3, 10]), 2.5);
  assert.equal(mad([1, 2, 3, 4, 100]), 1);
  assert.equal(mad([]), 0);
});

test('scoreAgainst never returns NaN, including for a constant or empty baseline', () => {
  for (const baseline of [[], [4], [4, 4, 4, 4, 4, 4]]) {
    for (const value of [4, 9, -3]) {
      const { z, modifiedZ } = scoreAgainst(baseline, value);
      assert.ok(Number.isFinite(z) && Number.isFinite(modifiedZ), `${baseline.length}/${value}`);
    }
  }
  const same = scoreAgainst([4, 4, 4, 4, 4, 4], 4);
  assert.equal(same.z, 0);
  assert.equal(same.modifiedZ, 0);
  assert.ok(scoreAgainst([4, 4, 4, 4, 4, 4], 9).z > 100);
});

test('classifyScore honours warm-up, threshold boundaries and modes', () => {
  const score = { z: 3.01, modifiedZ: 0, baselineCount: 20 };
  assert.equal(classifyScore(score, { thresholdZ: 3 }), 'z');
  assert.equal(classifyScore({ ...score, z: 3 }, { thresholdZ: 3 }), null, 'exactly at the threshold is not flagged');
  assert.equal(classifyScore({ ...score, baselineCount: 5 }, { warmup: 10 }), null);
  assert.equal(classifyScore({ ...score, baselineCount: 1 }, { warmup: 0 }), null, 'needs at least two baseline points');
  assert.equal(classifyScore({ z: 0, modifiedZ: -4, baselineCount: 20 }, { madThreshold: 3.5 }), 'mad');
  assert.equal(classifyScore({ z: 4, modifiedZ: 4, baselineCount: 20 }), 'z+mad');
  assert.equal(classifyScore({ z: 4, modifiedZ: 1, baselineCount: 20 }, { mode: 'both' }), null);
  assert.equal(classifyScore({ z: 4, modifiedZ: 1, baselineCount: 20 }, { mode: 'mad' }), null);
  assert.equal(classifyScore({ z: -5, modifiedZ: 1, baselineCount: 20 }, { mode: 'z' }), 'z');
});

test('detectAnomalyIndices finds a planted spike and dip and nothing in a clean series', () => {
  const clean = series(80, 6);
  assert.deepEqual(detectAnomalyIndices(clean, { thresholdZ: 4, warmup: 15 }), []);
  const data = [...clean];
  data[50] += 40;
  data[65] -= 35;
  const hits = detectAnomalyIndices(data, { thresholdZ: 4, warmup: 15 }).map((h) => h.index);
  assert.deepEqual(hits, [50, 65]);
  assert.deepEqual(detectAnomalyIndices([]), []);
});

test('plotPoints scales min/max, keeps higher values higher and handles flat/single/empty input', () => {
  const pts = plotPoints([0, 5, 10], 100, 50, { padding: 5, capacity: 3 });
  assert.equal(pts[0].x, 5);
  assert.equal(pts[2].x, 95);
  assert.equal(pts[0].y, 45);
  assert.equal(pts[2].y, 5);
  assert.ok(pts[1].y < pts[0].y);
  const flat = plotPoints([3, 3, 3], 100, 50, { padding: 5 });
  assert.ok(flat.every((p) => p.y === 25));
  const one = plotPoints([8], 100, 50, { padding: 5, capacity: 1 });
  assert.equal(one.length, 1);
  assert.ok(Number.isFinite(one[0].x) && Number.isFinite(one[0].y));
  assert.deepEqual(plotPoints([], 100, 50), []);
  const pinned = plotPoints([5], 100, 50, { padding: 0, domain: [0, 10] });
  assert.equal(pinned[0].y, 25);
});

test('path builders produce valid, NaN-free path data', () => {
  assert.equal(buildLinePath([]), '');
  assert.equal(buildAreaPath([], 100), '');
  const one = plotPoints([4], 100, 50, { capacity: 1 });
  assert.match(buildLinePath(one), /^M[\d.]+ [\d.]+$/);
  const pts = plotPoints(series(30), 300, 80, { capacity: 30 });
  for (const smooth of [false, true]) {
    const d = buildLinePath(pts, smooth);
    assert.match(d, /^M/);
    noBadNumbers(d);
    const area = buildAreaPath(pts, 80, smooth);
    assert.match(area, /Z$/);
    noBadNumbers(area);
  }
  assert.equal((buildLinePath(pts).match(/L/g) || []).length, 29);
  const two = plotPoints([1, 2], 100, 50);
  assert.ok(buildLinePath(two, true).includes('L'));
});

test('AnnouncementThrottle lets one message per gap through and releases the newest held one', () => {
  let now = 1000;
  const t = new AnnouncementThrottle(4000, () => now);
  assert.equal(t.offer('first'), 'first');
  now = 2000;
  assert.equal(t.offer('second'), null);
  assert.equal(t.offer('third'), null);
  assert.equal(t.waitMs(), 3000);
  assert.equal(t.flush(), null, 'not due yet');
  now = 5000;
  assert.equal(t.waitMs(), 0);
  assert.equal(t.flush(), 'third');
  assert.equal(t.flush(), null);
  now = 9500;
  assert.equal(t.offer('fourth'), 'fourth');
  assert.equal(new AnnouncementThrottle().waitMs(), 0);
});

test('monitor: empty state returns empty path and null stats without throwing', () => {
  const m = new CharityMicroloansSparklineMonitor();
  assert.equal(m.buildSvgPath(300, 100), '');
  const s = m.getSummaryStats();
  assert.equal(s.count, 0);
  assert.equal(s.min, null);
  assert.equal(s.latest, null);
  assert.equal(s.anomalyCount, 0);
  assert.deepEqual(m.detectAnomalies(), []);
});

test('monitor: rejects non-numeric samples and accepts numeric strings', () => {
  const m = new CharityMicroloansSparklineMonitor({ capacity: 5 });
  for (const bad of [NaN, Infinity, -Infinity, 'abc', undefined, null, {}, '']) assert.equal(m.pushSample(bad), false);
  assert.equal(m.getSummaryStats().count, 0);
  assert.equal(m.pushSample('12.5'), true);
  assert.equal(m.pushSample(3), true);
  assert.deepEqual(m.values, [12.5, 3]);
});

test('monitor: single sample and constant series give finite geometry', () => {
  const m = new CharityMicroloansSparklineMonitor({ capacity: 10 });
  m.pushSample(5);
  noBadNumbers(m.buildSvgPath(200, 80));
  noBadNumbers(m.buildAreaPath(200, 80));
  for (let i = 0; i < 30; i += 1) m.pushSample(5);
  const d = m.buildSvgPath(200, 80);
  noBadNumbers(d);
  const ys = [...d.matchAll(/ ([\d.]+)/g)].map((x) => x[1]);
  assert.ok(ys.every((y) => y === ys[0]), 'flat series is a horizontal line');
  const s = m.getSummaryStats();
  assert.equal(s.std, 0);
  assert.equal(s.anomalyCount, 0);
});

test('monitor: rolling window stats equal a brute-force pass over the visible window', () => {
  const m = new CharityMicroloansSparklineMonitor({ capacity: 20 });
  const data = series(90, 11);
  data.forEach((v, i) => {
    m.pushSample(v);
    const win = data.slice(Math.max(0, i + 1 - 20), i + 1);
    const s = m.getSummaryStats();
    assert.equal(s.count, win.length);
    assert.equal(s.min, Math.min(...win));
    assert.equal(s.max, Math.max(...win));
    assert.ok(Math.abs(s.mean - bruteMean(win)) < 1e-8);
    assert.ok(Math.abs(s.std - (win.length > 1 ? bruteStd(win) : 0)) < 1e-6);
    assert.equal(s.latest, v);
  });
});

test('monitor: warm-up suppresses flags, then a spike and a dip are caught', () => {
  const m = new CharityMicroloansSparklineMonitor({ capacity: 60, warmup: 20 });
  const base = series(60, 7);
  for (let i = 0; i < 19; i += 1) m.pushSample(i % 2 ? 1000 : -1000);
  assert.equal(m.detectAnomalies().length, 0, 'wild values during warm-up are not flagged');
  m.clear();
  base.forEach((v) => m.pushSample(v));
  assert.equal(m.detectAnomalies().length, 0, 'calm series has no anomalies');
  m.pushSample(base[0] + 45);
  let hits = m.detectAnomalies();
  assert.equal(hits.length, 1);
  assert.equal(hits[0].index, m.getSummaryStats().count - 1);
  assert.ok(hits[0].z > 3);
  m.pushSample(50);
  m.pushSample(50 - 45);
  hits = m.detectAnomalies();
  assert.equal(hits.length, 2);
  assert.ok(hits[1].z < -3);
  assert.equal(m.getSummaryStats().alerts, 2);
});

test('monitor: an earlier spike does not hide a later one (outliers stay out of the baseline)', () => {
  const m = new CharityMicroloansSparklineMonitor({ capacity: 80, warmup: 15 });
  series(50, 13).forEach((v) => m.pushSample(v));
  m.pushSample(50 + 60);
  series(10, 14).forEach((v) => m.pushSample(v));
  m.pushSample(50 + 60);
  assert.equal(m.detectAnomalies().length, 2);
});

test('monitor: detectAnomalies(thresholdZ) is monotonic and a lower threshold flags at least as many', () => {
  const m = new CharityMicroloansSparklineMonitor({ capacity: 60, warmup: 15 });
  series(70, 17).forEach((v, i) => m.pushSample(i === 40 ? 59 : v));
  const loose = m.detectAnomalies(8).length;
  const mid = m.detectAnomalies(3).length;
  const tight = m.detectAnomalies(1.5).length;
  assert.ok(tight >= mid && mid >= loose);
  assert.equal(loose, 0);
  assert.ok(mid >= 1);
});

test('monitor: anomalies slide out of the window with their sample', () => {
  const m = new CharityMicroloansSparklineMonitor({ capacity: 30, warmup: 10 });
  series(30, 21).forEach((v) => m.pushSample(v));
  m.pushSample(50 + 50);
  assert.equal(m.detectAnomalies().length, 1);
  for (let i = 0; i < 29; i += 1) m.pushSample(50);
  assert.equal(m.detectAnomalies().length, 1);
  m.pushSample(50);
  assert.equal(m.detectAnomalies().length, 0);
  assert.equal(m.getSummaryStats().alerts, 1, 'alerts is a lifetime counter');
});

test('monitor: buildSvgPath is deterministic and stays inside the box', () => {
  const run = () => {
    const m = new CharityMicroloansSparklineMonitor({ capacity: 40, smooth: true });
    series(60, 25).forEach((v) => m.pushSample(v));
    return m;
  };
  const a = run();
  assert.equal(a.buildSvgPath(300, 100), run().buildSvgPath(300, 100));
  for (const p of a.getPlotPoints(300, 100)) {
    assert.ok(p.x >= 0 && p.x <= 300 && p.y >= 0 && p.y <= 100);
  }
  assert.ok(a.buildAreaPath(300, 100).endsWith('Z'));
});

test('monitor: clear resets everything', () => {
  const m = new CharityMicroloansSparklineMonitor({ capacity: 10 });
  series(25).forEach((v) => m.pushSample(v));
  m.clear();
  const s = m.getSummaryStats();
  assert.equal(s.count, 0);
  assert.equal(s.alerts, 0);
  assert.equal(m.buildSvgPath(100, 50), '');
});

test('demo metrics: unique ids, sane config and a calm first 40 live samples', () => {
  assert.ok(SPARKLINE_METRICS.length >= 2);
  assert.equal(new Set(SPARKLINE_METRICS.map((m) => m.id)).size, SPARKLINE_METRICS.length);
  for (const metric of SPARKLINE_METRICS) {
    assert.ok(metric.label && metric.hint && metric.injectLabel && metric.noteHigh && metric.noteLow);
    assert.ok(Number.isInteger(metric.decimals));
    const gen = createStreamGenerator({ ...metric.stream, decimals: metric.decimals, calmTicks: 52 + 40 });
    const warm = Array.from({ length: 52 }, () => gen.next(false));
    const m = new CharityMicroloansSparklineMonitor({ capacity: 60, warmup: 20 });
    warm.forEach((v) => m.pushSample(v));
    const live = Array.from({ length: 40 }, () => gen.next(true));
    live.forEach((v) => m.pushSample(v));
    assert.equal(m.detectAnomalies().length, 0, `${metric.id}: first 40 live samples must be calm`);
    const spread = Math.max(...warm, ...live) - Math.min(...warm, ...live);
    assert.ok(spread < Math.abs(metric.stream.spikeSize) * 0.9, `${metric.id}: calm trace stays below the spike size`);
    noBadNumbers(formatValue(metric, 12.345));
  }
  assert.equal(formatValue(SPARKLINE_METRICS[0], null), '-');
});

test('demo metrics: an injected spike on each stream is flagged at once', () => {
  for (const metric of SPARKLINE_METRICS) {
    const gen = createStreamGenerator({ ...metric.stream, decimals: metric.decimals, calmTicks: 1000 });
    const m = new CharityMicroloansSparklineMonitor({ capacity: 60, warmup: 20 });
    for (let i = 0; i < 52; i += 1) m.pushSample(gen.next(false));
    m.pushSample(gen.inject(metric.stream.spikeSize));
    const hits = m.detectAnomalies();
    assert.equal(hits.length, 1, `${metric.id}: injected spike should be flagged`);
    assert.equal(hits[0].index, m.getSummaryStats().count - 1);
  }
});

test('mountSparklineMonitor returns null when there is no DOM host', () => {
  const fakeRoot = { querySelector: () => null };
  assert.equal(mountSparklineMonitor(fakeRoot), null);
});
