import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RingBuffer,
  createStreamGenerator,
  mean,
  stdDev,
  median,
  mad,
  detectAnomalyIndices,
  plotPoints,
  buildLinePath,
  SPARKLINE_METRICS,
  AgritechPrecisionFarmingSparklineMonitor
} from './sparkline-monitor.js';

const bruteMean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const bruteStd = (a) => {
  const m = bruteMean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};
const noNaN = (s) => assert.ok(!/NaN|Infinity/.test(s), `unexpected NaN/Infinity in: ${s}`);

function seededSeries(n, seed = 2) {
  const gen = createStreamGenerator({ seed, base: 50, noise: 2, drift: 0.5, period: 25, decimals: 3 });
  return Array.from({ length: n }, () => gen.next(false));
}

test('RingBuffer keeps only the latest N items and wraps in order', () => {
  const ring = new RingBuffer(4);
  for (let i = 1; i <= 3; i += 1) assert.equal(ring.push(i), undefined);
  assert.deepEqual(ring.toArray(), [1, 2, 3]);
  assert.equal(ring.push(4), undefined);
  assert.equal(ring.push(5), 1);
  assert.equal(ring.push(6), 2);
  assert.deepEqual(ring.toArray(), [3, 4, 5, 6]);
  assert.equal(ring.length, 4);
  assert.equal(ring.get(0), 3);
  assert.equal(ring.get(3), 6);
  assert.equal(ring.get(4), undefined);
  for (let i = 7; i < 30; i += 1) ring.push(i);
  assert.deepEqual(ring.toArray(), [26, 27, 28, 29]);
  ring.clear();
  assert.deepEqual(ring.toArray(), []);
  assert.throws(() => new RingBuffer(0), RangeError);
  assert.throws(() => new RingBuffer(2.5), RangeError);
});

test('rolling mean and std match a brute-force computation over the sliding window', () => {
  const monitor = new AgritechPrecisionFarmingSparklineMonitor({ capacity: 20 });
  const series = seededSeries(75);
  series.forEach((v, i) => {
    assert.equal(monitor.pushSample(v), true);
    const window = series.slice(Math.max(0, i + 1 - 20), i + 1);
    const s = monitor.getSummaryStats();
    assert.equal(s.count, window.length);
    assert.ok(Math.abs(s.mean - bruteMean(window)) < 1e-9);
    assert.ok(Math.abs(s.std - bruteStd(window)) < 1e-9);
    assert.equal(s.min, Math.min(...window));
    assert.equal(s.max, Math.max(...window));
    assert.equal(s.latest, v);
  });
});

test('median and MAD helpers', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(mad([1, 1, 2, 2, 4, 6, 9]), 1);
  assert.equal(mean([]), 0);
  assert.equal(stdDev([5]), 0);
});

test('injected spikes are flagged (positive and negative), calm samples are not', () => {
  const series = seededSeries(50);
  series[30] += 40;
  series[44] -= 40;
  const hits = detectAnomalyIndices(series, { thresholdZ: 3, warmup: 10 });
  const idx = hits.map((h) => h.index);
  assert.ok(idx.includes(30));
  assert.ok(idx.includes(44));
  assert.ok(hits.find((h) => h.index === 30).z > 3);
  assert.ok(hits.find((h) => h.index === 44).z < -3);
  assert.ok(idx.length <= 4, `too many false positives: ${idx}`);
});

test('class flags the latest spike, counts alerts and respects the threshold argument', () => {
  const monitor = new AgritechPrecisionFarmingSparklineMonitor({ capacity: 40, warmup: 10, mode: 'z' });
  for (const v of seededSeries(30)) monitor.pushSample(v);
  assert.equal(monitor.getSummaryStats().anomalyCount, 0);
  monitor.pushSample(200);
  const stats = monitor.getSummaryStats();
  assert.equal(stats.anomalyCount, 1);
  assert.equal(stats.alerts, 1);
  assert.equal(stats.lastAnomaly.value, 200);
  assert.equal(monitor.detectAnomalies(1000).length, 0);
  assert.equal(monitor.detectAnomalies(3).length, 1);
});

test('warm-up: nothing is flagged before enough baseline samples exist', () => {
  const monitor = new AgritechPrecisionFarmingSparklineMonitor({ capacity: 30, warmup: 10 });
  for (let i = 0; i < 5; i += 1) monitor.pushSample(10);
  monitor.pushSample(500);
  assert.equal(monitor.detectAnomalies().length, 0);
  const sooner = new AgritechPrecisionFarmingSparklineMonitor({ capacity: 30, warmup: 3 });
  [10, 11, 10, 11, 500].forEach((v) => sooner.pushSample(v));
  assert.equal(sooner.detectAnomalies().length, 1);
});

test('MAD mode catches a spike on a quantised series; modes z, mad and both behave', () => {
  const quantised = [5, 5, 6, 5, 5, 6, 5, 5, 5, 6, 5, 5, 6, 5, 40];
  const either = detectAnomalyIndices(quantised, { warmup: 8, mode: 'either' });
  const madOnly = detectAnomalyIndices(quantised, { warmup: 8, mode: 'mad' });
  const both = detectAnomalyIndices(quantised, { warmup: 8, mode: 'both' });
  assert.ok(either.some((h) => h.index === 14));
  assert.ok(madOnly.some((h) => h.index === 14));
  assert.ok(both.some((h) => h.index === 14));
  assert.ok(detectAnomalyIndices(quantised, { warmup: 8, mode: 'z' }).some((h) => h.index === 14));
});

test('a flagged spike does not inflate the baseline for the next spike', () => {
  const series = seededSeries(40);
  series[25] += 60;
  series[26] += 60;
  const idx = detectAnomalyIndices(series, { warmup: 10 }).map((h) => h.index);
  assert.ok(idx.includes(25) && idx.includes(26));
});

test('constant, single-sample and empty inputs never produce NaN', () => {
  const flat = new AgritechPrecisionFarmingSparklineMonitor({ capacity: 20, warmup: 5 });
  for (let i = 0; i < 20; i += 1) flat.pushSample(42);
  const s = flat.getSummaryStats();
  assert.equal(s.anomalyCount, 0);
  assert.equal(s.std, 0);
  for (const v of Object.values(s)) assert.ok(v === null || typeof v === 'object' || Number.isFinite(v));
  const path = flat.buildSvgPath(300, 100);
  noNaN(path);
  const ys = new Set(flat.getPlotPoints(300, 100).map((p) => p.y));
  assert.deepEqual([...ys], [50], 'flat line is drawn on the middle');
  flat.pushSample(43);
  assert.equal(flat.detectAnomalies().length, 1, 'a step away from a constant baseline is flagged');

  const one = new AgritechPrecisionFarmingSparklineMonitor({ capacity: 10 });
  assert.equal(one.buildSvgPath(300, 100), '');
  assert.equal(one.getSummaryStats().count, 0);
  one.pushSample(7);
  const onePath = one.buildSvgPath(300, 100);
  noNaN(onePath);
  assert.match(onePath, /^M[\d.]+ 50$/);
  const st = one.getSummaryStats();
  assert.deepEqual([st.min, st.max, st.mean, st.std, st.anomalyCount], [7, 7, 7, 0, 0]);
});

test('invalid samples are rejected without corrupting the window', () => {
  const m = new AgritechPrecisionFarmingSparklineMonitor({ capacity: 5 });
  assert.equal(m.pushSample(NaN), false);
  assert.equal(m.pushSample(Infinity), false);
  assert.equal(m.pushSample('abc'), false);
  assert.equal(m.pushSample(undefined), false);
  assert.equal(m.pushSample('3.5'), true);
  assert.deepEqual(m.values, [3.5]);
});

test('path output: min/max scaling, bounds, point count, smooth variant, area path', () => {
  const pts = plotPoints([0, 5, 10], 100, 50, { padding: 5, capacity: 3 });
  assert.deepEqual(pts.map((p) => [p.x, p.y]), [[5, 45], [50, 25], [95, 5]]);
  assert.equal(buildLinePath(pts), 'M5 45 L50 25 L95 5');
  assert.equal(buildLinePath(pts, true), 'M5 45 Q50 25 72.5 15 L95 5');
  const m = new AgritechPrecisionFarmingSparklineMonitor({ capacity: 30, padding: 4 });
  for (const v of seededSeries(30)) m.pushSample(v);
  const d = m.buildSvgPath(600, 200);
  noNaN(d);
  assert.equal(d.match(/[ML]/g).length, 30);
  for (const p of m.getPlotPoints(600, 200)) {
    assert.ok(p.x >= 4 && p.x <= 596 && p.y >= 4 && p.y <= 196);
  }
  const area = m.buildAreaPath(600, 200);
  assert.ok(area.endsWith('Z'));
  noNaN(area);
  assert.equal(plotPoints([], 100, 50).length, 0);
});

test('stream generator is deterministic per seed, differs across seeds, spikes do not shift later samples', () => {
  const opts = { base: 100, noise: 2, drift: 4, period: 30, decimals: 2 };
  const take = (gen, n) => Array.from({ length: n }, () => gen.next(false));
  assert.deepEqual(take(createStreamGenerator({ ...opts, seed: 11 }), 40), take(createStreamGenerator({ ...opts, seed: 11 }), 40));
  assert.notDeepEqual(take(createStreamGenerator({ ...opts, seed: 11 }), 40), take(createStreamGenerator({ ...opts, seed: 12 }), 40));
  const plain = createStreamGenerator({ ...opts, seed: 3 });
  const spiked = createStreamGenerator({ ...opts, seed: 3 });
  const a = take(plain, 10);
  const b = take(spiked, 4);
  b.push(spiked.inject(25));
  b.push(...take(spiked, 5));
  assert.equal(b[4] - a[4] > 24 && b[4] - a[4] < 26, true);
  assert.deepEqual(b.slice(5), a.slice(5));
});

test('generator respects min/max clamping and decimals', () => {
  const gen = createStreamGenerator({ seed: 5, base: 1, noise: 5, min: 0, max: 3, decimals: 1 });
  for (let i = 0; i < 200; i += 1) {
    const v = gen.next();
    assert.ok(v >= 0 && v <= 3);
    assert.equal(v, Math.round(v * 10) / 10);
  }
});

test('this showcase metrics define a stream, spike and wording for the UI', () => {
  assert.ok(SPARKLINE_METRICS.length >= 2);
  const ids = new Set();
  for (const metric of SPARKLINE_METRICS) {
    ids.add(metric.id);
    assert.ok(metric.label && metric.unit !== undefined && metric.injectLabel && metric.noteHigh && metric.noteLow);
    const gen = createStreamGenerator({ ...metric.stream, decimals: metric.decimals });
    const m = new AgritechPrecisionFarmingSparklineMonitor({ capacity: 60, warmup: 20 });
    for (let i = 0; i < 52; i += 1) m.pushSample(gen.next(false));
    const before = m.getSummaryStats().anomalyCount;
    m.pushSample(gen.inject(metric.stream.spikeSize));
    const after = m.getSummaryStats();
    assert.equal(after.lastAnomaly.index, m.values.length - 1, `${metric.id}: injected spike must be flagged`);
    assert.equal(after.anomalyCount, before + 1);
  }
  assert.equal(ids.size, SPARKLINE_METRICS.length);
});

test('resetting clears window and alert counter', () => {
  const m = new AgritechPrecisionFarmingSparklineMonitor({ capacity: 20, warmup: 10 });
  for (const v of seededSeries(15)) m.pushSample(v);
  m.pushSample(999);
  assert.equal(m.alerts, 1);
  m.clear();
  assert.equal(m.getSummaryStats().count, 0);
  assert.equal(m.alerts, 0);
});
