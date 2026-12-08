import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QuantumForgeSparklineMonitor,
  RingBuffer,
  createRng,
  createStream,
  createAnnouncer,
  describeSummary,
  safeRatio,
  welford
} from './sparkline-monitor.js';

const calm = (m, n = 20, v = 10) => {
  for (let i = 0; i < n; i += 1) m.pushSample(v + (i % 2 ? 0.2 : -0.2));
};

test('importing the module in node does not touch the DOM', () => {
  assert.equal(typeof document, 'undefined');
});

test('RingBuffer overwrites the oldest item and keeps order', () => {
  const rb = new RingBuffer(3);
  assert.equal(rb.push(1), undefined);
  rb.push(2);
  rb.push(3);
  assert.equal(rb.push(4), 1);
  assert.deepEqual(rb.toArray(), [2, 3, 4]);
  assert.equal(rb.at(0), 2);
  assert.equal(rb.at(3), undefined);
  assert.equal(rb.at(-1), undefined);
  rb.clear();
  assert.equal(rb.length, 0);
  assert.deepEqual(rb.toArray(), []);
});

test('welford matches a direct calculation and handles empty input', () => {
  const r = welford([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(r.mean, 5);
  assert.ok(Math.abs(r.std - 2) < 1e-12);
  assert.deepEqual(welford([]), { count: 0, mean: 0, variance: 0, std: 0 });
});

test('safeRatio never returns NaN or Infinity', () => {
  assert.equal(safeRatio(0, 0), 0);
  assert.equal(safeRatio(5, 0), 99);
  assert.equal(safeRatio(-5, 0), -99);
  assert.equal(safeRatio(1, 1e-300), 99);
  assert.equal(safeRatio(4, 2), 2);
});

test('pushSample rejects non-numeric input', () => {
  const m = new QuantumForgeSparklineMonitor();
  for (const bad of [NaN, Infinity, -Infinity, 'abc', '', null, undefined, true, {}]) {
    assert.equal(m.pushSample(bad), null);
  }
  assert.equal(m.size, 0);
  assert.equal(m.pushSample('4.5').value, 4.5);
  assert.equal(m.size, 1);
});

test('sliding window keeps only the newest samples', () => {
  const m = new QuantumForgeSparklineMonitor({ capacity: 5, warmup: 2 });
  for (let i = 1; i <= 8; i += 1) m.pushSample(i);
  assert.deepEqual(m.samples().map((s) => s.value), [4, 5, 6, 7, 8]);
  assert.equal(m.getSummaryStats().total, 8);
});

test('warm-up samples are never flagged', () => {
  const m = new QuantumForgeSparklineMonitor({ warmup: 10 });
  for (let i = 0; i < 9; i += 1) m.pushSample(10 + (i % 2));
  const early = m.pushSample(500);
  assert.equal(early.scored, false);
  assert.equal(early.anomaly, false);
  assert.equal(m.detectAnomalies().length, 0);
});

test('a spike after calm samples is flagged, calm samples are not', () => {
  const m = new QuantumForgeSparklineMonitor({ warmup: 10, threshold: 3.5 });
  calm(m);
  const ok = m.pushSample(10.1);
  assert.equal(ok.anomaly, false);
  const spike = m.pushSample(40);
  assert.equal(spike.anomaly, true);
  assert.ok(spike.z > 3.5);
  assert.ok(spike.mz > 3.5);
  const found = m.detectAnomalies();
  assert.equal(found.length, 1);
  assert.equal(found[0].value, 40);
  assert.equal(found[0].index, m.size - 1);
});

test('downward outliers are flagged too', () => {
  const m = new QuantumForgeSparklineMonitor({ warmup: 10 });
  calm(m);
  assert.equal(m.pushSample(-30).anomaly, true);
  assert.ok(m.detectAnomalies()[0].z < 0);
});

test('detectAnomalies honours the threshold argument', () => {
  const m = new QuantumForgeSparklineMonitor({ warmup: 10 });
  calm(m);
  m.pushSample(11.2);
  assert.equal(m.detectAnomalies(100).length, 0);
  assert.ok(m.detectAnomalies(1).length >= 1);
  // invalid thresholds fall back to the configured one
  assert.deepEqual(m.detectAnomalies(-2), m.detectAnomalies(m.threshold));
  assert.deepEqual(m.detectAnomalies(NaN), m.detectAnomalies(m.threshold));
});

test('a constant window followed by a change is flagged without NaN', () => {
  const m = new QuantumForgeSparklineMonitor({ warmup: 5 });
  for (let i = 0; i < 12; i += 1) m.pushSample(7);
  const same = m.pushSample(7);
  assert.equal(same.z, 0);
  assert.equal(same.mz, 0);
  assert.equal(same.anomaly, false);
  const jump = m.pushSample(9);
  assert.equal(jump.anomaly, true);
  assert.ok(Number.isFinite(jump.z) && Number.isFinite(jump.mz));
});

test('MAD catches an outlier even when many earlier values are identical', () => {
  const m = new QuantumForgeSparklineMonitor({ warmup: 5 });
  for (let i = 0; i < 20; i += 1) m.pushSample(5);
  assert.equal(m.pushSample(5.5).anomaly, true);
});

test('buildSvgPath returns an empty result for no samples', () => {
  const m = new QuantumForgeSparklineMonitor();
  const p = m.buildSvgPath(600, 160);
  assert.equal(p.line, '');
  assert.equal(p.area, '');
  assert.deepEqual(p.points, []);
});

test('buildSvgPath for a single sample is centred and finite', () => {
  const m = new QuantumForgeSparklineMonitor();
  m.pushSample(3);
  const p = m.buildSvgPath(200, 100);
  assert.equal(p.points.length, 1);
  assert.equal(p.points[0].x, 100);
  assert.equal(p.points[0].y, 50);
  assert.ok(!/NaN|Infinity/.test(p.line + p.area));
});

test('buildSvgPath for a flat line is horizontal with no NaN', () => {
  const m = new QuantumForgeSparklineMonitor();
  for (let i = 0; i < 6; i += 1) m.pushSample(12);
  const p = m.buildSvgPath(300, 80);
  assert.ok(p.points.every((pt) => pt.y === 40));
  assert.ok(!/NaN|Infinity/.test(p.line + p.area));
});

test('buildSvgPath scales min to the bottom and max to the top inside the padding', () => {
  const m = new QuantumForgeSparklineMonitor({ warmup: 50 });
  [0, 10, 5].forEach((v) => m.pushSample(v));
  const p = m.buildSvgPath(200, 100, { padding: 10 });
  assert.equal(p.points[0].y, 90);
  assert.equal(p.points[1].y, 10);
  assert.equal(p.points[2].y, 50);
  assert.equal(p.points[0].x, 10);
  assert.equal(p.points[2].x, 190);
  assert.match(p.line, /^M10 90 L100 10 L190 50$/);
  assert.match(p.area, /Z$/);
  assert.ok(p.area.startsWith(p.line));
});

test('buildSvgPath marks anomaly points and survives invalid sizes', () => {
  const m = new QuantumForgeSparklineMonitor({ warmup: 10 });
  calm(m);
  m.pushSample(60);
  const p = m.buildSvgPath(0, -5, { padding: 9999 });
  assert.equal(p.points.filter((x) => x.anomaly).length, 1);
  assert.ok(p.points.every((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y)));
});

test('getSummaryStats on an empty monitor is all zero', () => {
  const s = new QuantumForgeSparklineMonitor().getSummaryStats();
  assert.deepEqual(s, { count: 0, min: 0, max: 0, avg: 0, std: 0, latest: 0, anomalyCount: 0, total: 0 });
});

test('getSummaryStats reports min, max, average and anomalies', () => {
  const m = new QuantumForgeSparklineMonitor({ warmup: 50 });
  [2, 4, 6].forEach((v) => m.pushSample(v));
  const s = m.getSummaryStats();
  assert.equal(s.count, 3);
  assert.equal(s.min, 2);
  assert.equal(s.max, 6);
  assert.equal(s.latest, 6);
  assert.equal(s.avg, 4);
  assert.equal(s.anomalyCount, 0);
});

test('reset clears the window and the counter', () => {
  const m = new QuantumForgeSparklineMonitor();
  calm(m);
  m.reset();
  assert.equal(m.size, 0);
  assert.equal(m.getSummaryStats().total, 0);
});

test('constructor clamps bad options', () => {
  const m = new QuantumForgeSparklineMonitor({ capacity: -4, warmup: 'x', threshold: 0 });
  assert.ok(m.capacity >= 2);
  assert.ok(m.warmup >= 2 && m.warmup <= m.capacity);
  assert.equal(m.threshold, 3.5);
});

test('seeded stream is deterministic and differs between seeds', () => {
  const take = (opts) => {
    const s = createStream(opts);
    return Array.from({ length: 80 }, () => s.next());
  };
  assert.deepEqual(take({ seed: 7 }), take({ seed: 7 }));
  assert.notDeepEqual(take({ seed: 7 }), take({ seed: 8 }));
  const r1 = createRng(3);
  const r2 = createRng(3);
  assert.equal(r1(), r2());
});

test('demo stream is calm for the first 40 samples with no flags', () => {
  const s = createStream({ driftRate: 1 });
  const m = new QuantumForgeSparklineMonitor({ warmup: 10 });
  for (let i = 0; i < 40; i += 1) m.pushSample(s.next());
  assert.equal(m.detectAnomalies().length, 0);
});

test('injected drift is flagged on the next sample', () => {
  const s = createStream({ driftRate: 0 });
  const m = new QuantumForgeSparklineMonitor({ warmup: 10 });
  for (let i = 0; i < 30; i += 1) m.pushSample(s.next());
  s.inject();
  const rec = m.pushSample(s.next());
  assert.equal(rec.anomaly, true);
  const after = m.pushSample(s.next());
  assert.equal(after.anomaly, false);
});

test('stream values never go below the floor', () => {
  const s = createStream({ base: 0, amplitude: 5, floor: 0 });
  for (let i = 0; i < 200; i += 1) assert.ok(s.next() >= 0);
});

test('announcer throttles repeated and rapid messages', () => {
  let t = 0;
  const a = createAnnouncer({ gapMs: 1000, now: () => t });
  assert.equal(a.next('one'), 'one');
  t = 500;
  assert.equal(a.next('two'), null);
  assert.equal(a.next('two', { force: true }), 'two');
  t = 5000;
  assert.equal(a.next('two'), null);
  assert.equal(a.next(''), null);
  assert.equal(a.next('three'), 'three');
});

test('describeSummary handles empty and populated windows', () => {
  assert.match(describeSummary({ count: 0 }), /no samples yet/);
  const text = describeSummary({ count: 12, latest: 25.04, min: 20, max: 30, anomalyCount: 1 });
  assert.match(text, /latest 25\.0/);
  assert.match(text, /1 anomaly /);
  assert.match(describeSummary({ count: 3, latest: 1, min: 1, max: 1, anomalyCount: 0 }), /no anomalies/);
  assert.match(describeSummary({ count: 3, latest: 1, min: 1, max: 1, anomalyCount: 4 }), /4 anomalies/);
});
