import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GamingEsportsHubSparklineMonitor,
  SPARKLINE_PROFILE,
  createRng,
  createStreamGenerator,
  createAnnouncer,
  buildAriaLabel,
  anomalyDirection,
  describeAnomaly,
  safeScore,
  welford
} from './sparkline-monitor.js';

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
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 5, warmup: 2 });
  for (let i = 1; i <= 12; i += 1) m.pushSample(i);
  assert.deepEqual(m.toArray(), [8, 9, 10, 11, 12]);
  assert.equal(m.size, 5);
  assert.equal(m.total, 12);
});

test('ring buffer is oldest-first before it is full', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 5 });
  [3, 1, 2].forEach((v) => m.pushSample(v));
  assert.deepEqual(m.toArray(), [3, 1, 2]);
});

test('non-finite input is ignored', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 4 });
  for (const bad of [NaN, Infinity, -Infinity, undefined, null, '', 'abc', true]) {
    assert.equal(m.pushSample(bad), null);
  }
  assert.equal(m.size, 0);
  assert.equal(m.pushSample('12.5').value, 12.5);
});

test('constructor clamps bad options', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: -3, warmup: 999, threshold: -1, method: 'nope' });
  assert.ok(m.capacity >= 2);
  assert.ok(m.warmup <= m.capacity);
  assert.equal(m.threshold, 3.5);
  assert.equal(m.method, 'either');
});

test('rolling mean and std match brute force across wraps', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 20, warmup: 5 });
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
});

test('an injected spike is flagged once warm-up is over', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 40, warmup: 10, threshold: 3.5 });
  noisy(3, 30).forEach((v) => m.pushSample(v));
  assert.equal(m.detectAnomalies().length, 0);
  const result = m.pushSample(200);
  assert.equal(result.anomaly, true);
  assert.ok(result.z > 3.5);
  assert.ok(result.mad > 3.5);
  const found = m.detectAnomalies();
  assert.equal(found.length, 1);
  assert.equal(found[0].value, 200);
  assert.equal(found[0].index, m.size - 1);
});

test('a downward spike is flagged too', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 40, warmup: 10 });
  noisy(11, 30).forEach((v) => m.pushSample(v));
  assert.equal(m.pushSample(-150).anomaly, true);
});

test('warm-up suppresses flags on the first samples', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 30, warmup: 12 });
  for (let i = 0; i < 11; i += 1) m.pushSample(50);
  const early = m.pushSample(500);
  assert.equal(early.scored, false);
  assert.equal(early.anomaly, false);
  assert.equal(m.detectAnomalies().length, 0);
});

test('threshold is configurable per call and per instance', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 40, warmup: 10, threshold: 3.5 });
  noisy(5, 30).forEach((v) => m.pushSample(v));
  m.pushSample(62);
  const loose = m.detectAnomalies(1.5).length;
  const strict = m.detectAnomalies(50).length;
  assert.ok(loose >= strict);
  assert.equal(strict, 0);
  assert.equal(m.detectAnomalies(-4).length, m.detectAnomalies().length);
});

test('z and mad methods can be selected', () => {
  const data = noisy(2, 30);
  const make = (method) => {
    const m = new GamingEsportsHubSparklineMonitor({ capacity: 40, warmup: 10, method });
    data.forEach((v) => m.pushSample(v));
    return m.pushSample(300);
  };
  assert.equal(make('z').anomaly, true);
  assert.equal(make('mad').anomaly, true);
  assert.equal(make('both').anomaly, true);
});

test('constant series never produces NaN or false alarms', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 30, warmup: 5 });
  for (let i = 0; i < 40; i += 1) {
    const r = m.pushSample(42);
    assert.ok(Number.isFinite(r.z) && Number.isFinite(r.mad));
    assert.equal(r.anomaly, false);
  }
  const stats = m.getSummaryStats();
  assert.equal(stats.std, 0);
  assert.equal(stats.anomalyCount, 0);
  assert.ok(Object.values(stats).every((v) => v === null || typeof v === 'boolean' || typeof v === 'object' || Number.isFinite(v)));
  const spike = m.pushSample(60);
  assert.equal(spike.anomaly, true);
  assert.ok(Number.isFinite(spike.z));
});

test('safeScore is finite for zero spread', () => {
  assert.equal(safeScore(0, 0), 0);
  assert.equal(safeScore(5, 0), 99);
  assert.equal(safeScore(-5, 0), -99);
  assert.equal(safeScore(10, 2), 5);
});

test('empty and single-sample stats and paths have no NaN', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 10 });
  assert.equal(m.buildSvgPath(300, 80), '');
  const empty = m.getSummaryStats();
  assert.equal(empty.count, 0);
  assert.equal(empty.latest, 0);
  m.pushSample(7);
  const path = m.buildSvgPath(300, 80);
  assert.match(path, /^M[\d.]+ [\d.]+$/);
  assert.ok(!/NaN|Infinity/.test(path));
  const geo = m.buildSvgGeometry(300, 80);
  assert.equal(geo.area, '');
  assert.equal(geo.points[0].y, 40);
  assert.equal(m.getSummaryStats().std, 0);
});

test('svg path scales min and max to the padded box', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 3, warmup: 2 });
  [10, 30, 20].forEach((v) => m.pushSample(v));
  const geo = m.buildSvgGeometry(100, 50, { padding: 5 });
  assert.equal(geo.line, 'M5.00 45.00 L50.00 5.00 L95.00 25.00');
  assert.equal(geo.area, 'M5.00 45.00 L50.00 5.00 L95.00 25.00 L95.00 45.00 L5.00 45.00 Z');
  assert.equal(m.buildSvgPath(100, 50, { padding: 5 }), geo.line);
  assert.equal(geo.min, 10);
  assert.equal(geo.max, 30);
});

test('flat series is drawn as a centred line', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 6, warmup: 2 });
  for (let i = 0; i < 6; i += 1) m.pushSample(9);
  const geo = m.buildSvgGeometry(120, 60, { padding: 10 });
  assert.equal(geo.flat, true);
  assert.ok(geo.points.every((p) => p.y === 30));
  assert.ok(!/NaN/.test(geo.line));
});

test('bad sizes fall back to defaults and points never go NaN', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 5 });
  noisy(9, 5).forEach((v) => m.pushSample(v));
  for (const [w, h] of [[0, 0], [NaN, -5], [undefined, undefined], [10, 10]]) {
    const geo = m.buildSvgGeometry(w, h, { padding: 100 });
    assert.ok(geo.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  }
});

test('geometry marks anomaly points', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 40, warmup: 10 });
  noisy(4, 30).forEach((v) => m.pushSample(v));
  m.pushSample(250);
  const geo = m.buildSvgGeometry(600, 170);
  const hot = geo.points.filter((p) => p.anomaly);
  assert.equal(hot.length, 1);
  assert.equal(hot[0].value, 250);
  assert.equal(hot[0].y, 6);
  assert.equal(geo.points.length, 31);
});

test('same seed gives the same stream, different seed differs', () => {
  const take = (seed) => {
    const g = createStreamGenerator({ seed });
    return Array.from({ length: 80 }, () => g.next());
  };
  assert.deepEqual(take(5), take(5));
  assert.notDeepEqual(take(5), take(6));
  assert.ok(take(5).every((v) => Number.isFinite(v) && v >= SPARKLINE_PROFILE.stream.floor));
});

test('injectSpike lifts only the next sample and the monitor flags it', () => {
  const g = createStreamGenerator({ seed: 21, spikeRate: 0 });
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 60, warmup: 12 });
  for (let i = 0; i < 45; i += 1) m.pushSample(g.next());
  assert.equal(m.detectAnomalies().length, 0);
  g.injectSpike();
  const r = m.pushSample(g.next());
  assert.equal(r.anomaly, true);
  const after = m.pushSample(g.next());
  assert.equal(after.anomaly, false);
});

test('createRng is deterministic and within [0, 1)', () => {
  const a = createRng(99);
  const b = createRng(99);
  for (let i = 0; i < 50; i += 1) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

test('announcer stays quiet inside the gap and for repeated text', () => {
  let t = 0;
  const a = createAnnouncer({ gapMs: 5000, now: () => t });
  assert.equal(a.next('one'), 'one');
  t = 1000;
  assert.equal(a.next('two'), null);
  t = 6000;
  assert.equal(a.next('two'), 'two');
  t = 6100;
  assert.equal(a.next('forced', { force: true }), 'forced');
  t = 99999;
  assert.equal(a.next('forced'), null);
  assert.equal(a.next(''), null);
});

test('aria label summarises latest value and anomaly count', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 40, warmup: 10 });
  assert.match(buildAriaLabel(m.getSummaryStats()), /no samples yet/);
  noisy(8, 30).forEach((v) => m.pushSample(v));
  assert.match(buildAriaLabel(m.getSummaryStats()), /no anomalies/);
  m.pushSample(300);
  const label = buildAriaLabel(m.getSummaryStats());
  assert.match(label, /Latest 300/);
  assert.match(label, /1 anomaly\./);
});

test('summary stats agree with the window', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 4, warmup: 2 });
  [5, 1, 9, 3, 7].forEach((v) => m.pushSample(v));
  const s = m.getSummaryStats();
  assert.equal(s.count, 4);
  assert.equal(s.total, 5);
  assert.equal(s.latest, 7);
  assert.equal(s.min, 1);
  assert.equal(s.max, 9);
  assert.equal(s.avg, 5);
});

test('reset empties the buffer', () => {
  const m = new GamingEsportsHubSparklineMonitor({ capacity: 4 });
  [1, 2, 3].forEach((v) => m.pushSample(v));
  m.reset();
  assert.equal(m.size, 0);
  assert.deepEqual(m.toArray(), []);
  assert.equal(m.getSummaryStats().anomalyCount, 0);
});

test('the demo stream without spikes rarely trips the detector', () => {
  for (const seed of [1, 2, 3]) {
    const g = createStreamGenerator({ seed, spikeRate: 0 });
    const m = new GamingEsportsHubSparklineMonitor({ capacity: 60, warmup: 12 });
    let flagged = 0;
    for (let i = 0; i < 2000; i += 1) if (m.pushSample(g.next()).anomaly) flagged += 1;
    assert.ok(flagged <= 10, `seed ${seed} flagged ${flagged}`);
  }
});

test('random spikes stay off during the calm start and stay deterministic', () => {
  const calm = createStreamGenerator({ seed: 3, spikeRate: 1, calmSteps: 6 });
  const first = Array.from({ length: 6 }, () => calm.next());
  const { base, amplitude, noise, spikeSize } = SPARKLINE_PROFILE.stream;
  assert.ok(first.every((v) => Math.abs(v - base) < amplitude + noise * 6));
  const spiky = calm.next();
  assert.ok(Math.abs(spiky - base) > Math.abs(spikeSize) * 0.5);
  const again = createStreamGenerator({ seed: 3, spikeRate: 1, calmSteps: 6 });
  assert.deepEqual(Array.from({ length: 7 }, () => again.next()), [...first, spiky]);
});

test('profile stream settings are sane for this project', () => {
  const p = SPARKLINE_PROFILE;
  assert.ok(p.stream.calmSteps >= 40);
  assert.ok(p.monitor.warmup <= p.monitor.capacity);
  assert.ok(p.monitor.threshold > 0);
  assert.ok(p.notes.high.length > 10 && p.notes.low.length > 10);
  assert.notEqual(p.notes.high, p.notes.low);
});

test('anomaly direction follows the larger score sign', () => {
  assert.equal(anomalyDirection({ z: 5, mad: 1 }), 'high');
  assert.equal(anomalyDirection({ z: -5, mad: 1 }), 'low');
  assert.equal(anomalyDirection({ z: 1, mad: -6 }), 'low');
  assert.equal(anomalyDirection({ z: 0, mad: 0 }), 'high');
  assert.equal(anomalyDirection(null), 'high');
  assert.equal(anomalyDirection({ z: NaN, mad: undefined }), 'high');
});

test('describeAnomaly picks the domain note and tolerates a missing profile note', () => {
  assert.equal(describeAnomaly({ z: 6, mad: 6 }), SPARKLINE_PROFILE.notes.high);
  assert.equal(describeAnomaly({ z: -6, mad: -6 }), SPARKLINE_PROFILE.notes.low);
  assert.equal(describeAnomaly({ z: 6, mad: 6 }, { notes: {} }), '');
  assert.equal(describeAnomaly({ z: 6, mad: 6 }, {}), '');
});

test('inject spike in the profile direction is flagged with the matching note', () => {
  const g = createStreamGenerator({ spikeRate: 0 });
  const m = new GamingEsportsHubSparklineMonitor(SPARKLINE_PROFILE.monitor);
  for (let i = 0; i < 50; i += 1) m.pushSample(g.next());
  g.injectSpike();
  const r = m.pushSample(g.next());
  assert.equal(r.anomaly, true);
  const dir = SPARKLINE_PROFILE.stream.spikeSize < 0 ? 'low' : 'high';
  assert.equal(anomalyDirection(r), dir);
  assert.equal(describeAnomaly(r), SPARKLINE_PROFILE.notes[dir]);
});

test('stream generator honours floor and ceiling', () => {
  const g = createStreamGenerator({ seed: 4, base: 50, amplitude: 0, noise: 30, floor: 40, ceil: 60, spikeRate: 0 });
  const values = Array.from({ length: 300 }, () => g.next());
  assert.ok(values.every((v) => v >= 40 && v <= 60));
  assert.ok(values.some((v) => v === 40) && values.some((v) => v === 60));
});

test('a stream without a ceiling is unbounded above', () => {
  const g = createStreamGenerator({ seed: 4, base: 50, amplitude: 0, noise: 0, spikeRate: 0, ceil: undefined });
  g.injectSpike(500);
  assert.equal(g.next(), 550);
});
