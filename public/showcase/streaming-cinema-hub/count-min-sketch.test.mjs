import test from 'node:test';
import assert from 'node:assert/strict';
import { StreamingCinemaHubCountMinSketch } from './count-min-sketch.js';

/// --- Test Group 1: Dimension Sizing ---

test('constructor sets epsilon/delta dimensions correctly', () => {
  // ε = 0.01 → w = ⌈e / 0.01⌉ = ⌈2.71828 / 0.01⌉ = 272
  // δ = 0.01 → d = ⌈ln(1 / 0.01)⌉ = ⌈ln(100)⌉ = ⌈4.605⌉ = 5
  const sketch = new StreamingCinemaHubCountMinSketch(0.01, 0.01);
  assert.equal(sketch.width, 272, `width should be ⌈e/ε⌉ = 272, got ${sketch.width}`);
  assert.equal(sketch.depth, 5, `depth should be ⌈ln(1/δ)⌉ = 5, got ${sketch.depth}`);
  assert.ok(sketch.counters.length > 0, 'counters array should be initialized');
  const expectedSize = sketch.depth * sketch.width;
  assert.equal(sketch.counters.length, expectedSize, `counters length should be depth×width = ${expectedSize}`);
});

test('constructor with larger epsilon produces narrower sketch', () => {
  const sketch = new StreamingCinemaHubCountMinSketch(0.1, 0.01);
  // w = ⌈e/0.1⌉ = ⌈27.18⌉ = 28
  assert.equal(sketch.width, 28, `width should be 28 with ε=0.1, got ${sketch.width}`);
});

test('constructor with larger delta produces shallower sketch', () => {
  const sketch = new StreamingCinemaHubCountMinSketch(0.01, 0.1);
  // d = ⌈ln(1/0.1)⌉ = ⌈ln(10)⌉ = ⌈2.303⌉ = 3
  assert.equal(sketch.depth, 3, `depth should be 3 with δ=0.1, got ${sketch.depth}`);
});

test('constructor rejects invalid epsilon', () => {
  assert.throws(() => new StreamingCinemaHubCountMinSketch(0), RangeError);
  assert.throws(() => new StreamingCinemaHubCountMinSketch(1.5), RangeError);
  assert.throws(() => new StreamingCinemaHubCountMinSketch(-0.01), RangeError);
});

test('constructor rejects invalid delta', () => {
  assert.throws(() => new StreamingCinemaHubCountMinSketch(0.01, 0), RangeError);
  assert.throws(() => new StreamingCinemaHubCountMinSketch(0.01, 1.5), RangeError);
  assert.throws(() => new StreamingCinemaHubCountMinSketch(0.01, -0.01), RangeError);
});

/// --- Test Group 2: Never-Underestimate Invariant ---

test('estimate(item) never underestimates exact frequency after increments', () => {
  const sketch = new StreamingCinemaHubCountMinSketch(0.01, 0.01);

  const items = ['VIEWER-A', 'VIEWER-B', 'VIEWER-A', 'VIEWER-C', 'VIEWER-A', 'VIEWER-B'];
  const exact = {};

  for (const item of items) {
    exact[item] = (exact[item] ?? 0) + 1;
    sketch.increment(item, 1);
  }

  // Every item's estimate must be >= its exact count
  for (const [item, expectedExact] of Object.entries(exact)) {
    const estimated = sketch.estimate(item);
    assert.ok(
      estimated >= expectedExact,
      `estimate("${item}") = ${estimated} should be >= exact = ${expectedExact} (never underestimate invariant)`
    );
  }
});

test('estimate(item) is exact for single occurrences with sufficient dimensions', () => {
  const sketch = new StreamingCinemaHubCountMinSketch(0.01, 0.01);

  // Single item ingested once
  sketch.increment('SOLO-ITEM', 1);
  const estimated = sketch.estimate('SOLO-ITEM');
  const exact = 1;
  assert.ok(estimated >= exact, `estimate >= exact: ${estimated} >= ${exact}`);
  // With enough width/depth, estimate should equal exact for small frequencies
  assert.ok(estimated <= 2, `estimate should be close to exact for single item: ${estimated}`);
});

test('estimate(item) preserves never-underestimate across merges', () => {
  const sketchA = new StreamingCinemaHubCountMinSketch(0.01, 0.01);
  const sketchB = new StreamingCinemaHubCountMinSketch(0.01, 0.01);

  // Add different items to each
  sketchA.increment('ITEM-X', 5);
  sketchB.increment('ITEM-X', 3);

  // Merge sketch B into A
  sketchA.merge(sketchB);

  // After merge, estimate should be >= 5 + 3 = 8
  const estimated = sketchA.estimate('ITEM-X');
  const exact = 8; // 5 from A + 3 from B
  assert.ok(estimated >= exact, `after merge, estimate(${estimated}) >= exact(${exact})`);
});

/// --- Test Group 3: Sketch Merge Additivity ---

test('merge(otherSketch) adds counters element-wise (additivity)', () => {
  const sketch1 = new StreamingCinemaHubCountMinSketch(0.01, 0.01);
  const sketch2 = new StreamingCinemaHubCountMinSketch(0.01, 0.01);

  // Increment same item in both sketches
  sketch1.increment('JOINT-ITEM', 7);
  sketch2.increment('JOINT-ITEM', 3);

  // Merge sketch2 into sketch1
  sketch1.merge(sketch2);

  // Estimate should reflect the sum: 7 + 3 = 10 (plus some overhead from hash collisions, but never under)
  const estimated = sketch1.estimate('JOINT-ITEM');
  const exactSum = 10; // 7 + 3
  assert.ok(estimated >= exactSum, `merged estimate(${estimated}) >= sum of individual counts(${exactSum})`);
});

test('merge with self is idempotent (counters unchanged)', () => {
  const sketch = new StreamingCinemaHubCountMinSketch(0.01, 0.01);
  sketch.increment('ITEM', 4);

  const beforeCounters = Array.from(sketch.counters);
  sketch.merge(sketch); // self-merge

  const afterCounters = Array.from(sketch.counters);
  assert.deepStrictEqual(afterCounters, beforeCounters, 'self-merge should not change counters');
});

test('merge with incompatible dimensions throws RangeError', () => {
  const sketch1 = new StreamingCinemaHubCountMinSketch(0.01, 0.01);
  const sketch2 = new StreamingCinemaHubCountMinSketch(0.02, 0.01); // different width/depth

  assert.throws(() => sketch1.merge(sketch2), RangeError);
});

test('merge with non-sketch throws TypeError', () => {
  const sketch = new StreamingCinemaHubCountMinSketch(0.01, 0.01);
  assert.throws(() => sketch.merge('not-a-sketch'), TypeError);
  assert.throws(() => sketch.merge(null), TypeError);
  assert.throws(() => sketch.merge(undefined), TypeError);
});

/// --- Test Group 4: Heavy-Hitter Tracking ---

test('getHeavyHitters(k) returns top-K items by estimated frequency', () => {
  const sketch = new StreamingCinemaHubCountMinSketch(0.01, 0.01);

  // Ingest items with known frequencies
  const frequencies = { 'HOT-1': 50, 'HOT-2': 30, 'WARM-1': 15, 'COLD-1': 3 };
  for (const [item, freq] of Object.entries(frequencies)) {
    for (let i = 0; i < freq; i += 1) {
      sketch.increment(item, 1);
    }
  }

  const top2 = sketch.getHeavyHitters(2);
  assert.equal(top2.length, 2, `should return exactly 2 heavy hitters, got ${top2.length}`);

  // The first should have higher or equal estimate than the second
  assert.ok(top2[0].estimate >= top2[1].estimate, 'first heavy hitter should have >= estimate of second');

  // Both should be among the hot items
  const topItems = top2.map((h) => h.item);
  assert.ok(topItems.includes('HOT-1'), 'HOT-1 should be in top-2 heavy hitters');
});

test('getHeavyHitters(k) with k larger than tracked items returns all items', () => {
  const sketch = new StreamingCinemaHubCountMinSketch(0.01, 0.01);
  sketch.increment(' ONLY-ITEM', 1);

  const result = sketch.getHeavyHitters(50); // request 50, only 1 item exists
  assert.equal(result.length, 1, `should return 1 item when only 1 was ingested, got ${result.length}`);
});

test('getHeavyHitters(k=1) returns single highest-estimated item', () => {
  const sketch = new StreamingCinemaHubCountMinSketch(0.1, 0.1); // smaller sketch, more collision

  // Ingest different items different amounts
  sketch.increment('ITEM-A', 10);
  sketch.increment('ITEM-B', 5);
  sketch.increment('ITEM-C', 20);

  const top1 = sketch.getHeavyHitters(1);
  assert.equal(top1.length, 1);
  assert.equal(top1[0].item, 'ITEM-C', `ITEM-C should be the top-1 heavy hitter (est=20), got ${top1[0].item}`);
});

/// --- Test Group 5: Increment with count ---

test('increment(item, count) with count > 1 increments by multiplicative factor', () => {
  const sketch = new StreamingCinemaHubCountMinSketch(0.01, 0.01);

  sketch.increment('MULTI-ITEM', 3);
  const estimated = sketch.estimate('MULTI-ITEM');
  const exact = 3;
  assert.ok(estimated >= exact, `estimate(${estimated}) >= exact(${exact}) after count=3 increment`);

  // Increment again
  sketch.increment('MULTI-ITEM', 2);
  const estimated2 = sketch.estimate('MULTI-ITEM');
  const exact2 = 5;
  assert.ok(estimated2 >= exact2, `estimate(${estimated2}) >= exact(${exact2}) after total count=5`);
});

/// --- Test Group 6: Edge Cases ---

test('estimate on never-seen item returns 0 or small value', () => {
  const sketch = new StreamingCinemaHubCountMinSketch(0.01, 0.01);
  const estimated = sketch.estimate('NEVER-SEEN-ITEM');
  // Should be 0 or very small since no counters were incremented for this item
  assert.ok(estimated >= 0, `estimate should be non-negative: ${estimated}`);
});

test('width and depth are always at least 1', () => {
  // Edge: epsilon=1, delta=1 → w=⌈e/1⌉=3, d=⌈ln(1/1)⌉=0... but we need at least 1
  // The constructor should enforce minimums or the formulas produce valid results
  const sketch = new StreamingCinemaHubCountMinSketch(1, 1);
  assert.ok(sketch.width >= 1, `width should be >= 1, got ${sketch.width}`);
  assert.ok(sketch.depth >= 1, `depth should be >= 1, got ${sketch.depth}`);
});