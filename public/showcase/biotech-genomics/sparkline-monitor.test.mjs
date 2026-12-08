import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BiotechGenomicsSparklineMonitor,
  SPARKLINE_PROFILE,
  METHODS,
  createRng,
  createStreamGenerator,
  createAnnouncer,
  buildAriaLabel,
  describeAnomaly,
  formatValue,
  safeScore,
  welford,
  valueToY,
  buildBand
} from './sparkline-monitor.js';

const Monitor = BiotechGenomicsSparklineMonitor;

function bruteStats(values) {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  return { mean, variance, std: Math.sqrt(variance) };
}

function noisy(seed, n, base = 50, spread = 4) {
  const rng = createRng(seed);
  return Array.from({ length: n }, () => base + (rng() - 0.5) * spread * 2);
}

test('ring buffer keeps only the latest N samples after wrapping', () => {
  const m = new Monitor({ capacity: 5, warmup: 2 });
  for (let i = 1; i <= 12; i += 1) m.pushSample(i);
  assert.deepEqual(m.toArray(), [8, 9, 10, 11, 12]);
  assert.equal(m.size, 5);
  assert.equal(m.total, 12);
});

test('ring buffer is oldest-first before it is full', () => {
  const m = new Monitor({ capacity: 5 });
  [3, 1, 2].forEach((v) => m.pushSample(v));
  assert.deepEqual(m.toArray(), [3, 1, 2]);
});

test('non-finite input is ignored', () => {
  const m = new Monitor({ capacity: 4 });
  for (const bad of [NaN, Infinity, -Infinity, undefined, null, '', 'abc', true, false]) {
    assert.equal(m.pushSample(bad), null);
  }
  assert.equal(m.size, 0);
  assert.equal(m.total, 0);
  assert.equal(m.pushSample('12.5').value, 12.5);
});

test('constructor clamps bad options', () => {
  const m = new Monitor({ capacity: -3, warmup: 999, threshold: -1, method: 'nope' });
  assert.ok(m.capacity >= 2);
  assert.ok(m.warmup <= m.capacity);
  assert.equal(m.threshold, SPARKLINE_PROFILE.threshold);
  assert.equal(m.method, 'either');
  assert.deepEqual(METHODS, ['either', 'both', 'z', 'mad']);
});

test('rolling mean and std match brute force across wraps', () => {
  const m = new Monitor({ capacity: 20, warmup: 5 });
  const all = noisy(7, 75);
  all.forEach((v, i) => {
    m.pushSample(v);
    const window = all.slice(Math.max(0, i + 1 - 20), i + 1);
    const expected = bruteStats(window);
    const got = m.getRollingStats();
    assert.equal(got.count, window.length);
    assert.ok(Math.abs(got.mean - expected.mean) < 1e-9);
    assert.ok(Math.abs(got.std - expected.std) < 1e-9);
  });
  const w = welford([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(w.mean, 5);
  assert.equal(w.std, 2);
  assert.deepEqual(welford([]), { count: 0, mean: 0, variance: 0, std: 0 });
});

test('an injected spike is flagged once warm-up is over', () => {
  const m = new Monitor({ capacity: 40, warmup: 10, threshold: 3.5 });
  noisy(3, 30).forEach((v) => m.pushSample(v));
  assert.equal(m.detectAnomalies().length, 0);
  const result = m.pushSample(200);
  assert.equal(result.anomaly, true);
  assert.equal(result.direction, 'high');
  assert.ok(result.z > 3.5);
  assert.ok(result.mad > 3.5);
  const found = m.detectAnomalies();
  assert.equal(found.length, 1);
  assert.equal(found[0].value, 200);
  assert.equal(found[0].index, m.size - 1);
  assert.equal(found[0].id, 30);
});

test('a downward spike is flagged as low', () => {
  const m = new Monitor({ capacity: 40, warmup: 10 });
  noisy(11, 30).forEach((v) => m.pushSample(v));
  const r = m.pushSample(-150);
  assert.equal(r.anomaly, true);
  assert.equal(r.direction, 'low');
  assert.equal(m.detectAnomalies().at(-1).direction, 'low');
});

test('warm-up suppresses flags on the first samples', () => {
  const m = new Monitor({ capacity: 30, warmup: 12 });
  for (let i = 0; i < 11; i += 1) m.pushSample(50);
  const early = m.pushSample(500);
  assert.equal(early.scored, false);
  assert.equal(early.anomaly, false);
  assert.equal(m.detectAnomalies().length, 0);
});

test('threshold is configurable per call and per instance', () => {
  const m = new Monitor({ capacity: 40, warmup: 10, threshold: 3.5 });
  noisy(5, 30).forEach((v) => m.pushSample(v));
  m.pushSample(62);
  const loose = m.detectAnomalies(1.5).length;
  const strict = m.detectAnomalies(50).length;
  assert.ok(loose >= strict);
  assert.equal(strict, 0);
  assert.equal(m.detectAnomalies(-4).length, m.detectAnomalies().length);
  assert.equal(m.detectAnomalies(0).length, m.detectAnomalies().length);
});

test('detector methods can be selected', () => {
  const data = noisy(2, 30);
  const make = (method) => {
    const m = new Monitor({ capacity: 40, warmup: 10, method });
    data.forEach((v) => m.pushSample(v));
    return m.pushSample(300);
  };
  for (const method of METHODS) assert.equal(make(method).anomaly, true, method);

  const m = new Monitor({ capacity: 40, warmup: 10 });
  data.forEach((v) => m.pushSample(v));
  m.pushSample(300);
  assert.equal(m.detectAnomalies(3.5, 'z').length, 1);
  assert.equal(m.detectAnomalies(3.5, 'bogus').length, 1);
});

test('constant series never produces NaN or false alarms', () => {
  const m = new Monitor({ capacity: 30, warmup: 5 });
  for (let i = 0; i < 40; i += 1) {
    const r = m.pushSample(42);
    assert.ok(Number.isFinite(r.z) && Number.isFinite(r.mad));
    assert.equal(r.anomaly, false);
  }
  const stats = m.getSummaryStats();
  assert.equal(stats.std, 0);
  assert.equal(stats.anomalyCount, 0);
  assert.ok(Object.values(stats).every((v) => Number.isFinite(v)));
  const spike = m.pushSample(60);
  assert.equal(spike.anomaly, true);
  assert.ok(Number.isFinite(spike.z));
});

test('safeScore is finite for zero spread', () => {
  assert.equal(safeScore(0, 0), 0);
  assert.equal(safeScore(5, 0), 99);
  assert.equal(safeScore(-5, 0), -99);
  assert.equal(safeScore(10, 2), 5);
  assert.equal(safeScore(1e9, 1e-12), 99);
});

test('summary stats on empty and single-sample buffers are finite', () => {
  const m = new Monitor({ capacity: 10 });
  const empty = m.getSummaryStats();
  assert.deepEqual(empty, { count: 0, total: 0, latest: 0, min: 0, max: 0, avg: 0, std: 0, anomalyCount: 0 });
  m.pushSample(7);
  const one = m.getSummaryStats();
  assert.equal(one.count, 1);
  assert.equal(one.latest, 7);
  assert.equal(one.min, 7);
  assert.equal(one.max, 7);
  assert.equal(one.avg, 7);
  assert.equal(one.anomalyCount, 0);
});

test('summary stats report latest, min, max and average', () => {
  const m = new Monitor({ capacity: 10, warmup: 2 });
  [4, 8, 6, 2, 10].forEach((v) => m.pushSample(v));
  const s = m.getSummaryStats();
  assert.equal(s.count, 5);
  assert.equal(s.latest, 10);
  assert.equal(s.min, 2);
  assert.equal(s.max, 10);
  assert.equal(s.avg, 6);
});

test('buildSvgPath is empty for an empty buffer', () => {
  const m = new Monitor({ capacity: 10 });
  assert.equal(m.buildSvgPath(300, 100), '');
  const geo = m.buildSvgGeometry(300, 100);
  assert.deepEqual(geo.points, []);
  assert.equal(geo.area, '');
});

test('buildSvgPath gives exact output with min/max scaling', () => {
  const m = new Monitor({ capacity: 3, warmup: 2 });
  [0, 10, 5].forEach((v) => m.pushSample(v));
  // width 100, padding 0: slots at x = 0, 50, 100. y: min -> 100, max -> 0.
  assert.equal(m.buildSvgPath(100, 100, { padding: 0 }), 'M0 100 L50 0 L100 50');
  const geo = m.buildSvgGeometry(100, 100, { padding: 0 });
  assert.equal(geo.area, 'M0 100 L50 0 L100 50 L100 100 L0 100 Z');
  assert.equal(geo.min, 0);
  assert.equal(geo.max, 10);
});

test('padding keeps every point inside the viewbox', () => {
  const m = new Monitor({ capacity: 20, warmup: 4 });
  noisy(9, 20).forEach((v) => m.pushSample(v));
  const geo = m.buildSvgGeometry(600, 160, { padding: 12 });
  for (const p of geo.points) {
    assert.ok(p.x >= 12 && p.x <= 588);
    assert.ok(p.y >= 12 - 1e-9 && p.y <= 148 + 1e-9);
  }
});

test('flat and single-sample paths contain no NaN', () => {
  const flat = new Monitor({ capacity: 6, warmup: 2 });
  for (let i = 0; i < 6; i += 1) flat.pushSample(33);
  const geo = flat.buildSvgGeometry(600, 160, { padding: 10 });
  assert.ok(!/NaN|Infinity/.test(geo.line + geo.area));
  assert.ok(geo.points.every((p) => p.y === 80));

  const single = new Monitor({ capacity: 6 });
  single.pushSample(5);
  const path = single.buildSvgPath(600, 160);
  assert.ok(/^M[\d.]+ [\d.]+$/.test(path));
  assert.equal(single.buildSvgGeometry(600, 160).area, '');
});

test('bad dimensions fall back to defaults', () => {
  const m = new Monitor({ capacity: 5, warmup: 2 });
  [1, 2, 3].forEach((v) => m.pushSample(v));
  const path = m.buildSvgPath(-1, 0, { padding: 'x' });
  assert.ok(path.startsWith('M'));
  assert.ok(!/NaN/.test(path));
});

test('anomaly points are marked in the geometry', () => {
  const m = new Monitor({ capacity: 40, warmup: 10 });
  noisy(4, 30).forEach((v) => m.pushSample(v));
  m.pushSample(400);
  const geo = m.buildSvgGeometry(600, 160);
  const flagged = geo.points.filter((p) => p.anomaly);
  assert.equal(flagged.length, 1);
  assert.equal(flagged[0].index, geo.points.length - 1);
  assert.equal(flagged[0].direction, 'high');
});

test('reset empties the buffer', () => {
  const m = new Monitor({ capacity: 8, warmup: 2 });
  noisy(1, 12).forEach((v) => m.pushSample(v));
  m.reset();
  assert.equal(m.size, 0);
  assert.equal(m.total, 0);
  assert.deepEqual(m.toArray(), []);
  assert.equal(m.pushSample(5).scored, false);
});

test('seeded generator is deterministic and respects the floor', () => {
  const a = createStreamGenerator({ seed: 99 });
  const b = createStreamGenerator({ seed: 99 });
  const c = createStreamGenerator({ seed: 100 });
  const sa = Array.from({ length: 80 }, () => a.next());
  const sb = Array.from({ length: 80 }, () => b.next());
  const sc = Array.from({ length: 80 }, () => c.next());
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, sc);
  assert.ok(sa.every((v) => Number.isFinite(v) && v >= SPARKLINE_PROFILE.stream.floor));
  assert.equal(a.step, 80);
});

test('demo stream starts calm: no flags in the first samples with default settings', () => {
  const gen = createStreamGenerator();
  const m = new Monitor({ capacity: 60, warmup: 12, threshold: SPARKLINE_PROFILE.threshold });
  const calm = SPARKLINE_PROFILE.stream.calmSteps;
  let flagged = 0;
  for (let i = 0; i < calm; i += 1) {
    if (m.pushSample(gen.next()).anomaly) flagged += 1;
  }
  assert.equal(flagged, 0);
});

test('random spikes can be switched off and produce no flags over a long run', () => {
  const gen = createStreamGenerator({ spikeRate: 0 });
  const m = new Monitor({ capacity: 60, warmup: 12, threshold: SPARKLINE_PROFILE.threshold });
  for (let i = 0; i < 400; i += 1) m.pushSample(gen.next());
  assert.equal(m.detectAnomalies().length, 0);
});

test('inject queues a one-off offset that the monitor flags', () => {
  const gen = createStreamGenerator({ spikeRate: 0 });
  const m = new Monitor({ capacity: 60, warmup: 12, threshold: SPARKLINE_PROFILE.threshold });
  for (let i = 0; i < 40; i += 1) m.pushSample(gen.next());
  gen.inject(SPARKLINE_PROFILE.stream.spikeSize);
  const up = m.pushSample(gen.next());
  assert.equal(up.anomaly, true);
  assert.equal(up.direction, 'high');
  const after = m.pushSample(gen.next());
  assert.equal(after.anomaly, false);
  gen.inject(-SPARKLINE_PROFILE.stream.spikeSize);
  const down = m.pushSample(gen.next());
  assert.equal(down.anomaly, true);
  assert.equal(down.direction, 'low');
});

test('announcer throttles, de-duplicates and lets forced text through', () => {
  let now = 0;
  const a = createAnnouncer({ gapMs: 1000, now: () => now });
  assert.equal(a.next('first'), 'first');
  now = 500;
  assert.equal(a.next('second'), null);
  now = 1500;
  assert.equal(a.next('second'), 'second');
  now = 1600;
  assert.equal(a.next('second', { force: true }), null);
  assert.equal(a.next('third', { force: true }), 'third');
  assert.equal(a.next(''), null);
});

test('aria label and anomaly text use the project wording', () => {
  assert.ok(buildAriaLabel({ count: 0 }).includes('no samples yet'));
  const label = buildAriaLabel({ count: 12, latest: 5, min: 1, max: 9, anomalyCount: 2 });
  assert.ok(label.includes(SPARKLINE_PROFILE.metric));
  assert.ok(label.includes('2 anomalies'));
  assert.ok(buildAriaLabel({ count: 3, latest: 5, min: 1, max: 9, anomalyCount: 1 }).includes('1 anomaly'));
  const high = describeAnomaly({ value: 100, score: 5.25, direction: 'high' });
  const low = describeAnomaly({ value: 1, score: 4, direction: 'low' });
  assert.ok(high.includes('above normal') && high.includes(SPARKLINE_PROFILE.notes.high));
  assert.ok(low.includes('below normal') && low.includes(SPARKLINE_PROFILE.notes.low));
  assert.notEqual(SPARKLINE_PROFILE.notes.high, SPARKLINE_PROFILE.notes.low);
});

test('formatValue groups digits and keeps the project precision', () => {
  assert.equal(formatValue(1234.5, 0), '1,235');
  assert.equal(formatValue(1234.5, 2), '1,234.50');
  assert.equal(formatValue(NaN, 1), '0.0');
});

test('createRng is repeatable and stays in [0, 1)', () => {
  const a = createRng(5);
  const b = createRng(5);
  for (let i = 0; i < 100; i += 1) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

test('genomics profile: pore counts are whole numbers and the stream stays plausible', () => {
  assert.equal(SPARKLINE_PROFILE.decimals, 0);
  assert.equal(SPARKLINE_PROFILE.unit, 'pores');
  const gen = createStreamGenerator({ spikeRate: 0 });
  const values = Array.from({ length: 300 }, () => gen.next());
  assert.ok(values.every((v) => Number.isInteger(v)));
  assert.ok(values.every((v) => v > 1100 && v < 1260));
});

test('genomics profile: an air bubble drop reads as a low anomaly in plain words', () => {
  const gen = createStreamGenerator({ spikeRate: 0 });
  const m = new Monitor({ capacity: 60, warmup: 12, threshold: SPARKLINE_PROFILE.threshold });
  for (let i = 0; i < 40; i += 1) m.pushSample(gen.next());
  gen.inject(-SPARKLINE_PROFILE.stream.spikeSize);
  const hit = m.pushSample(gen.next());
  assert.equal(hit.anomaly, true);
  const text = describeAnomaly({ value: hit.value, score: Math.max(Math.abs(hit.z), Math.abs(hit.mad)), direction: hit.direction });
  assert.ok(text.includes('pores'));
  assert.ok(text.includes('air bubble'));
  assert.ok(text.includes('below normal'));
});

test('valueToY maps min to the bottom, max to the top and clamps outliers', () => {
  assert.equal(valueToY(0, 0, 10, 100, 0), 100);
  assert.equal(valueToY(10, 0, 10, 100, 0), 0);
  assert.equal(valueToY(5, 0, 10, 100, 0), 50);
  assert.equal(valueToY(5, 0, 10, 100, 10), 50);
  assert.equal(valueToY(0, 0, 10, 100, 10), 90);
  assert.equal(valueToY(10, 0, 10, 100, 10), 10);
  assert.equal(valueToY(50, 0, 10, 100, 0), 0);
  assert.equal(valueToY(-50, 0, 10, 100, 0), 100);
});

test('valueToY copes with flat ranges, NaN and bad sizes', () => {
  assert.equal(valueToY(5, 5, 5, 160, 10), 80);
  assert.equal(valueToY(NaN, 0, 10, 160, 10), 80);
  assert.equal(valueToY(3, 0, 10, 0, 10), 108); // height 0 falls back to 160
  assert.ok(Number.isFinite(valueToY(3, 0, 10, -4, 'x')));
});

test('valueToY agrees with the points buildSvgGeometry draws', () => {
  const m = new Monitor({ capacity: 20, warmup: 4 });
  noisy(21, 20, 1180, 8).forEach((v) => m.pushSample(v));
  const geo = m.buildSvgGeometry(640, 170, { padding: 10 });
  for (const p of geo.points) {
    assert.ok(Math.abs(valueToY(p.value, geo.min, geo.max, 170, 10) - p.y) < 1e-9);
  }
});

test('buildBand draws the mean plus or minus the threshold and skips degenerate windows', () => {
  const m = new Monitor({ capacity: 30, warmup: 5 });
  noisy(8, 30, 1180, 6).forEach((v) => m.pushSample(v));
  const geo = m.buildSvgGeometry(640, 170, { padding: 10 });
  const stats = m.getRollingStats();
  const band = buildBand(stats, geo, 2, 170, 10);
  assert.ok(band.height > 0);
  assert.ok(band.top >= 0 && band.top + band.height <= 170);
  const wider = buildBand(stats, geo, 3, 170, 10);
  assert.ok(wider.height >= band.height);
  assert.equal(buildBand(null, geo, 2), null);
  assert.equal(buildBand({ count: 1, std: 4, mean: 1 }, geo, 2), null);
  assert.equal(buildBand({ count: 9, std: 0, mean: 1 }, geo, 2), null);
  assert.equal(buildBand(stats, { points: [] }, 2), null);
  const flat = new Monitor({ capacity: 6 });
  for (let i = 0; i < 6; i += 1) flat.pushSample(7);
  assert.equal(buildBand(flat.getRollingStats(), flat.buildSvgGeometry(640, 170), 3, 170, 10), null);
});
