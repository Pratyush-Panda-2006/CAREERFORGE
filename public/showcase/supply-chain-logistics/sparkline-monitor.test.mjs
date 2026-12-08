import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SupplyChainLogisticsSparklineMonitor as Monitor,
  SPARKLINE_PROFILE as P,
  MODES,
  RingBuffer,
  RollingStats,
  createRng,
  createStreamGenerator,
  createAnnouncer,
  buildAriaLabel,
  buildSummaryLine,
  describeAnomaly,
  formatValue,
  safeScore
} from './sparkline-monitor.js';

function brute(values) {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  return { mean, variance, std: Math.sqrt(variance) };
}

function calmRun(seed, n) {
  const gen = createStreamGenerator({ seed });
  return Array.from({ length: n }, () => gen.next());
}

/* ---------- ring buffer ---------- */

test('RingBuffer keeps the newest N items oldest-first after wrapping', () => {
  const rb = new RingBuffer(4);
  const evicted = [];
  for (let i = 1; i <= 9; i += 1) {
    const out = rb.push(i);
    if (out !== null) evicted.push(out);
  }
  assert.deepEqual(rb.toArray(), [6, 7, 8, 9]);
  assert.deepEqual(evicted, [1, 2, 3, 4, 5]);
  assert.equal(rb.size, 4);
});

test('RingBuffer returns null while filling and answers get() by logical index', () => {
  const rb = new RingBuffer(3);
  assert.equal(rb.push('a'), null);
  assert.equal(rb.push('b'), null);
  assert.equal(rb.get(0), 'a');
  assert.equal(rb.get(1), 'b');
  assert.equal(rb.get(2), undefined);
  assert.equal(rb.get(-1), undefined);
  assert.equal(rb.get(0.5), undefined);
});

test('RingBuffer clear empties it and capacity is clamped', () => {
  const rb = new RingBuffer(3);
  rb.push(1);
  rb.push(2);
  rb.clear();
  assert.equal(rb.size, 0);
  assert.deepEqual(rb.toArray(), []);
  assert.equal(new RingBuffer(0).capacity, 1);
  assert.equal(new RingBuffer('x').capacity, 32);
});

/* ---------- rolling stats ---------- */

test('RollingStats add() matches a brute-force mean and variance', () => {
  const values = calmRun(11, 80);
  const rs = new RollingStats();
  values.forEach((v) => rs.add(v));
  const b = brute(values);
  assert.ok(Math.abs(rs.mean - b.mean) < 1e-9);
  assert.ok(Math.abs(rs.variance - b.variance) < 1e-9);
  assert.ok(Math.abs(rs.std - b.std) < 1e-9);
});

test('RollingStats remove() follows a sliding window exactly', () => {
  const values = calmRun(23, 300);
  const size = 40;
  const rs = new RollingStats();
  values.forEach((v, i) => {
    rs.add(v);
    if (i >= size) rs.remove(values[i - size]);
    if (i >= size - 1) {
      const b = brute(values.slice(i - size + 1, i + 1));
      assert.ok(Math.abs(rs.mean - b.mean) < 1e-7, `mean at ${i}`);
      assert.ok(Math.abs(rs.variance - b.variance) < 1e-6, `variance at ${i}`);
    }
  });
});

test('RollingStats empty state and removing the last item reset cleanly', () => {
  const rs = new RollingStats();
  assert.equal(rs.count, 0);
  assert.equal(rs.std, 0);
  rs.add(5);
  rs.remove(5);
  assert.equal(rs.count, 0);
  assert.equal(rs.mean, 0);
  assert.equal(rs.variance, 0);
});

test('RollingStats variance never goes negative after many removals', () => {
  const rs = new RollingStats();
  for (let i = 0; i < 50; i += 1) rs.add(1.1);
  for (let i = 0; i < 49; i += 1) rs.remove(1.1);
  assert.ok(rs.variance >= 0);
  assert.ok(Number.isFinite(rs.std));
});

/* ---------- helpers ---------- */

test('safeScore is finite for zero scale and caps at 99', () => {
  assert.equal(safeScore(0, 0, 5), 0);
  assert.equal(safeScore(3, 0, 5), 99);
  assert.equal(safeScore(-3, 0, 5), -99);
  assert.equal(safeScore(1000, 1, 0), 99);
  assert.equal(safeScore(2, 4), 0.5);
});

test('createRng is deterministic and stays inside [0, 1)', () => {
  const a = createRng(7);
  const b = createRng(7);
  const c = createRng(8);
  const seqA = Array.from({ length: 20 }, a);
  assert.deepEqual(seqA, Array.from({ length: 20 }, b));
  assert.notDeepEqual(seqA, Array.from({ length: 20 }, c));
  assert.ok(seqA.every((n) => n >= 0 && n < 1));
});

test('formatValue honours decimals and survives non-finite input', () => {
  assert.equal(formatValue(1234.5, 1), '1,234.5');
  assert.equal(formatValue(2, 2), '2.00');
  assert.equal(formatValue(NaN, 1), (0).toFixed(1));
  assert.equal(formatValue(Infinity, 0), '0');
});

/* ---------- monitor: input and window ---------- */

test('pushSample ignores non-finite and non-numeric input', () => {
  const m = new Monitor({ capacity: 6 });
  for (const bad of [NaN, Infinity, -Infinity, undefined, null, '', 'abc', true, false]) {
    assert.equal(m.pushSample(bad), null);
  }
  assert.equal(m.size, 0);
  assert.equal(m.total, 0);
  assert.equal(m.pushSample('12.5').value, 12.5);
});

test('window keeps only the newest samples and total keeps counting', () => {
  const m = new Monitor({ capacity: 5, warmup: 2 });
  for (let i = 1; i <= 12; i += 1) m.pushSample(i);
  assert.deepEqual(m.toArray(), [8, 9, 10, 11, 12]);
  assert.equal(m.size, 5);
  assert.equal(m.total, 12);
});

test('constructor clamps capacity, warm-up, threshold and mode', () => {
  const m = new Monitor({ capacity: 1, warmup: 99, threshold: -3, mode: 'nope' });
  assert.equal(m.capacity, 2);
  assert.equal(m.warmup, 2);
  assert.equal(m.threshold, P.threshold);
  assert.equal(m.mode, 'either');
  assert.deepEqual(MODES, ['either', 'both', 'z', 'mad']);
});

test('reset clears window, statistics and the running total', () => {
  const m = new Monitor({ capacity: 5 });
  [1, 2, 3].forEach((v) => m.pushSample(v));
  m.reset();
  assert.equal(m.size, 0);
  assert.equal(m.total, 0);
  assert.equal(m.getSummaryStats().count, 0);
  assert.equal(m.pushSample(9).id, 0);
});

test('internal rolling stats track the window across many wraps', () => {
  const m = new Monitor({ capacity: 30 });
  const values = calmRun(5, 1300);
  values.forEach((v) => m.pushSample(v));
  const b = brute(m.toArray());
  assert.ok(Math.abs(m.stats.mean - b.mean) < 1e-8);
  assert.ok(Math.abs(m.stats.std - b.std) < 1e-6);
});

/* ---------- monitor: scoring ---------- */

test('nothing is scored or flagged during warm-up', () => {
  const m = new Monitor({ capacity: 20, warmup: 8 });
  for (let i = 0; i < 7; i += 1) {
    const r = m.pushSample(i === 6 ? 9999 : 10 + (i % 2));
    assert.equal(r.scored, false);
    assert.equal(r.anomaly, false);
    assert.equal(r.z, 0);
  }
  assert.equal(m.detectAnomalies().length, 0);
});

test('a spike after warm-up is flagged with the right direction', () => {
  const m = new Monitor({ capacity: 30, warmup: 10 });
  const base = calmRun(3, 20);
  base.forEach((v) => m.pushSample(v));
  const up = m.pushSample(P.stream.base + P.stream.spikeSize);
  assert.equal(up.anomaly, true);
  assert.equal(up.direction, 'high');
  assert.ok(up.z > m.threshold);
  const down = m.pushSample(P.stream.base - P.stream.spikeSize);
  assert.equal(down.anomaly, true);
  assert.equal(down.direction, 'low');
  assert.ok(down.z < -m.threshold || down.mad < -m.threshold);
});

test('a spike is scored against the window before it, not itself', () => {
  const m = new Monitor({ capacity: 30, warmup: 5 });
  [10, 10.1, 9.9, 10, 10.05, 9.95, 10, 10.1].forEach((v) => m.pushSample(v));
  const r = m.pushSample(40);
  assert.equal(r.anomaly, true);
  assert.ok(r.z > 10);
});

test('detectAnomalies honours the threshold argument', () => {
  const m = new Monitor({ capacity: 40, warmup: 8 });
  calmRun(9, 25).forEach((v) => m.pushSample(v));
  m.pushSample(P.stream.base + P.stream.spikeSize * 0.6);
  const loose = m.detectAnomalies(2);
  const strict = m.detectAnomalies(60);
  assert.ok(loose.length >= strict.length);
  assert.equal(strict.length, 0);
  assert.ok(loose.length >= 1);
});

test('mode selects z only, MAD only, either or both', () => {
  const m = new Monitor({ capacity: 40, warmup: 8 });
  const entry = { scored: true, z: 4, mad: 1 };
  assert.equal(m.isFlagged(entry, 3, 'z'), true);
  assert.equal(m.isFlagged(entry, 3, 'mad'), false);
  assert.equal(m.isFlagged(entry, 3, 'either'), true);
  assert.equal(m.isFlagged(entry, 3, 'both'), false);
  assert.equal(m.isFlagged({ scored: true, z: 4, mad: 5 }, 3, 'both'), true);
  assert.equal(m.isFlagged({ scored: false, z: 99, mad: 99 }, 3, 'either'), false);
});

test('detectAnomalies reports index, id, score and ordering', () => {
  const m = new Monitor({ capacity: 40, warmup: 8 });
  calmRun(4, 20).forEach((v) => m.pushSample(v));
  m.pushSample(P.stream.base + P.stream.spikeSize);
  calmRun(6, 5).forEach((v) => m.pushSample(v));
  m.pushSample(P.stream.base - P.stream.spikeSize);
  const found = m.detectAnomalies();
  assert.ok(found.length >= 2);
  for (let i = 1; i < found.length; i += 1) assert.ok(found[i].index > found[i - 1].index);
  const first = found[0];
  assert.equal(m.buffer.get(first.index).id, first.id);
  assert.ok(first.score > m.threshold);
});

test('an old anomaly leaves the report once it slides out of the window', () => {
  const m = new Monitor({ capacity: 12, warmup: 6 });
  calmRun(2, 10).forEach((v) => m.pushSample(v));
  m.pushSample(P.stream.base + P.stream.spikeSize);
  assert.ok(m.detectAnomalies().length >= 1);
  calmRun(8, 14).forEach((v) => m.pushSample(v));
  assert.equal(m.detectAnomalies().length, 0);
});

test('MAD scoring still works when most of the window is identical', () => {
  const m = new Monitor({ capacity: 20, warmup: 6 });
  for (let i = 0; i < 12; i += 1) m.pushSample(7);
  const r = m.pushSample(9);
  assert.ok(Number.isFinite(r.mad));
  assert.ok(Number.isFinite(r.z));
  assert.equal(r.anomaly, true);
  assert.equal(m.pushSample(7).anomaly, false);
});

test('flat input never yields NaN scores or geometry', () => {
  const m = new Monitor({ capacity: 10, warmup: 3 });
  for (let i = 0; i < 15; i += 1) {
    const r = m.pushSample(3);
    assert.ok(Number.isFinite(r.z) && Number.isFinite(r.mad));
    assert.equal(r.anomaly, false);
  }
  const geo = m.buildSvgGeometry(300, 100);
  assert.ok(!geo.line.includes('NaN'));
  assert.ok(geo.points.every((p) => p.y === 50));
});

/* ---------- monitor: summary ---------- */

test('getSummaryStats on an empty window is all zeros', () => {
  const s = new Monitor().getSummaryStats();
  assert.deepEqual(s, { count: 0, total: 0, latest: 0, min: 0, max: 0, avg: 0, std: 0, anomalyCount: 0 });
});

test('getSummaryStats reports min, max, mean and std of the window', () => {
  const m = new Monitor({ capacity: 10, warmup: 99 });
  [4, 8, 6, 2, 10].forEach((v) => m.pushSample(v));
  const s = m.getSummaryStats();
  assert.equal(s.count, 5);
  assert.equal(s.latest, 10);
  assert.equal(s.min, 2);
  assert.equal(s.max, 10);
  assert.ok(Math.abs(s.avg - 6) < 1e-12);
  assert.ok(Math.abs(s.std - Math.sqrt(8)) < 1e-12);
});

/* ---------- monitor: svg geometry ---------- */

test('buildSvgPath is empty with no samples', () => {
  const m = new Monitor();
  assert.equal(m.buildSvgPath(200, 80), '');
  const geo = m.buildSvgGeometry(200, 80);
  assert.deepEqual(geo.points, []);
  assert.equal(geo.area, '');
});

test('a single sample gives a one-point path and no area', () => {
  const m = new Monitor({ capacity: 8 });
  m.pushSample(5);
  const geo = m.buildSvgGeometry(200, 80, { padding: 10 });
  assert.equal(geo.points.length, 1);
  assert.match(geo.line, /^M[\d.]+ [\d.]+$/);
  assert.equal(geo.area, '');
  assert.ok(!geo.line.includes('NaN'));
});

test('the newest sample sits on the right edge and the oldest on the left once full', () => {
  const m = new Monitor({ capacity: 6, warmup: 99 });
  for (let i = 0; i < 10; i += 1) m.pushSample(i);
  const geo = m.buildSvgGeometry(200, 100, { padding: 10 });
  assert.equal(geo.points.length, 6);
  assert.equal(geo.points[0].x, 10);
  assert.equal(geo.points[5].x, 190);
});

test('a partly filled window is right-aligned', () => {
  const m = new Monitor({ capacity: 11, warmup: 99 });
  [1, 2, 3].forEach((v) => m.pushSample(v));
  const geo = m.buildSvgGeometry(220, 100, { padding: 10 });
  assert.equal(geo.points[2].x, 210);
  assert.equal(geo.points[0].x, 170);
});

test('y scaling maps max to the top padding and min to the bottom padding', () => {
  const m = new Monitor({ capacity: 5, warmup: 99 });
  [0, 5, 10, 5, 0].forEach((v) => m.pushSample(v));
  const geo = m.buildSvgGeometry(100, 60, { padding: 5 });
  assert.equal(geo.points[2].y, 5);
  assert.equal(geo.points[0].y, 55);
  assert.equal(geo.min, 0);
  assert.equal(geo.max, 10);
  assert.ok(geo.area.endsWith('Z'));
});

test('every point stays inside the viewBox for odd sizes and bad arguments', () => {
  const m = new Monitor({ capacity: 24 });
  calmRun(13, 60).forEach((v) => m.pushSample(v));
  for (const [w, h, opt] of [[640, 180, { padding: 12 }], [90, 40, { padding: 500 }], [-5, 0, {}], ['x', 'y', { padding: 'z' }]]) {
    const geo = m.buildSvgGeometry(w, h, opt);
    assert.ok(!geo.line.includes('NaN'));
    const W = Number(w) > 0 ? Number(w) : 600;
    const H = Number(h) > 0 ? Number(h) : 160;
    for (const p of geo.points) {
      assert.ok(p.x >= -1e-9 && p.x <= W + 1e-9, `x ${p.x}`);
      assert.ok(p.y >= -1e-9 && p.y <= H + 1e-9, `y ${p.y}`);
    }
  }
});

test('geometry marks flagged points and gives them a direction', () => {
  const m = new Monitor({ capacity: 30, warmup: 8 });
  calmRun(3, 16).forEach((v) => m.pushSample(v));
  m.pushSample(P.stream.base + P.stream.spikeSize);
  const geo = m.buildSvgGeometry(400, 120);
  const hits = geo.points.filter((p) => p.anomaly);
  assert.ok(hits.length >= 1);
  assert.equal(hits[hits.length - 1].direction, 'high');
  assert.ok(geo.points.filter((p) => !p.anomaly).every((p) => p.direction === null));
});

/* ---------- seeded stream ---------- */

test('the demo stream is deterministic for a seed and differs between seeds', () => {
  assert.deepEqual(calmRun(P.stream.seed, 120), calmRun(P.stream.seed, 120));
  assert.notDeepEqual(calmRun(P.stream.seed, 60), calmRun(P.stream.seed + 1, 60));
});

test('the demo starts calm: no random spike in the first 40 samples for any seed', () => {
  const s = P.stream;
  const band = s.amplitude + s.amplitude2 + s.noise * 1.8 + 1 / Math.pow(10, P.decimals);
  for (let seed = 1; seed <= 300; seed += 1) {
    const gen = createStreamGenerator({ seed, spikeRate: 1 });
    for (let i = 0; i < s.calmSteps; i += 1) {
      const v = gen.next();
      assert.ok(Math.abs(v - s.base) <= band, 'seed ' + seed + ' sample ' + (i + 1) + ' strayed to ' + v);
    }
  }
  assert.ok(band * 3 < s.spikeSize, 'a spike must dwarf the calm band');
});

test('the shipped seed stays calm for the whole calm stretch in every detector mode', () => {
  for (const mode of MODES) {
    const gen = createStreamGenerator();
    const m = new Monitor({ capacity: P.capacity, warmup: P.warmup, threshold: P.threshold, mode });
    for (let i = 0; i < P.stream.calmSteps; i += 1) m.pushSample(gen.next());
    assert.equal(m.detectAnomalies(P.threshold, mode).length, 0, mode);
  }
});

test('spikes can appear after the calm stretch when the spike rate is high', () => {
  const gen = createStreamGenerator({ spikeRate: 1 });
  const run = Array.from({ length: 80 }, () => gen.next());
  const m = new Monitor({ capacity: P.capacity, warmup: P.warmup, threshold: P.threshold });
  run.forEach((v) => m.pushSample(v));
  assert.ok(m.detectAnomalies().length >= 1);
});

test('stream values respect the floor and ceiling', () => {
  const gen = createStreamGenerator({ spikeRate: 1, calmSteps: 0, spikeSize: 1e6, floor: 1, ceil: 9 });
  for (let i = 0; i < 100; i += 1) {
    const v = gen.next();
    assert.ok(v >= 1 && v <= 9);
  }
});

test('inject() offsets exactly one upcoming sample', () => {
  const plain = createStreamGenerator({ spikeRate: 0 });
  const jolted = createStreamGenerator({ spikeRate: 0 });
  jolted.inject(P.stream.spikeSize);
  const a = [plain.next(), plain.next()];
  const b = [jolted.next(), jolted.next()];
  assert.ok(b[0] - a[0] > P.stream.spikeSize * 0.5 || b[0] === P.stream.ceil);
  assert.equal(b[1], a[1]);
  assert.equal(jolted.step, 2);
});

test('inject() with junk falls back to the profile spike size', () => {
  const plain = createStreamGenerator({ spikeRate: 0, ceil: 1e9 });
  const jolted = createStreamGenerator({ spikeRate: 0, ceil: 1e9 });
  jolted.inject('nope');
  const d = jolted.next() - plain.next();
  assert.ok(Math.abs(d - P.stream.spikeSize) < 1 / Math.pow(10, P.decimals) * 2);
});

test('injecting through the generator is caught by the monitor', () => {
  const gen = createStreamGenerator({ spikeRate: 0 });
  const m = new Monitor({ capacity: P.capacity, warmup: P.warmup, threshold: P.threshold });
  for (let i = 0; i < 40; i += 1) m.pushSample(gen.next());
  gen.inject(P.stream.spikeSize);
  assert.equal(m.pushSample(gen.next()).anomaly, true);
  gen.inject(-P.stream.spikeSize);
  const dip = m.pushSample(gen.next());
  assert.equal(dip.anomaly, true);
  assert.equal(dip.direction, 'low');
});

/* ---------- announcer and wording ---------- */

test('the announcer throttles, dedupes and lets forced text through', () => {
  let t = 0;
  const a = createAnnouncer({ gapMs: 5000, now: () => t });
  assert.equal(a.next('one'), 'one');
  t = 1000;
  assert.equal(a.next('two'), null);
  assert.equal(a.next('two', { force: true }), 'two');
  t = 20000;
  assert.equal(a.next('two'), null);
  assert.equal(a.next('three'), 'three');
  assert.equal(a.next(''), null);
  assert.equal(a.next(null), null);
});

test('buildAriaLabel handles empty, singular and plural counts', () => {
  assert.equal(buildAriaLabel({ count: 0 }), P.phrases.empty);
  const base = { count: 30, latest: 1, min: 0, max: 2, avg: 1, anomalyCount: 0 };
  assert.match(buildAriaLabel(base), new RegExp(`no ${P.anomalyWord}s`));
  assert.match(buildAriaLabel({ ...base, anomalyCount: 1 }), new RegExp(`1 ${P.anomalyWord}(?!s)`));
  assert.match(buildAriaLabel({ ...base, anomalyCount: 3 }), new RegExp(`3 ${P.anomalyWord}s`));
  assert.ok(!buildAriaLabel(base).includes('{'));
});

test('buildSummaryLine and describeAnomaly leave no placeholders behind', () => {
  const s = { count: 12, latest: 3.5, min: 1, max: 5, avg: 3, anomalyCount: 2 };
  assert.ok(!buildSummaryLine(s).includes('{'));
  assert.equal(buildSummaryLine({ count: 0 }), P.phrases.empty);
  const up = describeAnomaly({ value: 9, score: 6.25, direction: 'high' });
  const down = describeAnomaly({ value: 1, score: 4.1, direction: 'low' });
  assert.ok(!up.includes('{') && !down.includes('{'));
  assert.ok(up.includes('above') && up.includes(P.notes.high));
  assert.ok(down.includes('below') && down.includes(P.notes.low));
  assert.ok(up.includes('6.3') || up.includes('6.2'));
});

test('profile is self-consistent', () => {
  assert.ok(P.capacity > P.stream.calmSteps);
  assert.ok(P.warmup >= 2 && P.warmup < P.stream.calmSteps);
  assert.ok(P.stream.floor <= P.stream.base && P.stream.base <= P.stream.ceil);
  assert.ok(P.stream.spikeSize > 4 * P.stream.noise);
  assert.ok(P.intervalMs >= 200);
});
