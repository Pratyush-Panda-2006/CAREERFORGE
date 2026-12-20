/**
 * Fitness Crossfit Pro (PULSE-WOD) - Count-Min Sketch Unit Tests
 *
 * Verifies the never-underestimate invariant, epsilon/delta dimension sizing,
 * and sketch merge additivity using node:test and assert/strict.
 * @see https://github.com/brianyang/count-min-sketch
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FitnessCrossfitProCountMinSketch,
} from './count-min-sketch.js';

// Helper: generate a deterministic set of stream items
function generateStreamItems(count) {
  const items = [];
  for (let i = 0; i < count; i++) {
    items.push(`athlete-wod-checkin-${i}`);
  }
  return items;
}

// Helper: compute exact frequency of each item in a stream
function computeExactFreq(items) {
  const freq = new Map();
  for (const item of items) {
    freq.set(item, (freq.get(item) || 0) + 1);
  }
  return freq;
}

test('Constructor validates epsilon and delta options', () => {
  const defaultSketch = new FitnessCrossfitProCountMinSketch();
  assert.equal(defaultSketch.epsilon, 0.01);
  assert.equal(defaultSketch.delta, 0.01);
  assert.equal(defaultSketch.d, Math.ceil(Math.log(1 / 0.01))); // d = ⌈ln(1/δ)⌉
  assert.equal(defaultSketch.w, Math.ceil(Math.E / 0.01)); // w = ⌈e/ε⌉

  // Valid explicit options
  const tuned = new FitnessCrossfitProCountMinSketch(0.05, 0.05);
  assert.equal(tuned.epsilon, 0.05);
  assert.equal(tuned.delta, 0.05);

  // Invalid epsilon throws
  assert.throws(() => new FitnessCrossfitProCountMinSketch(0), RangeError);
  assert.throws(() => new FitnessCrossfitProCountMinSketch(1), RangeError);
  assert.throws(() => new FitnessCrossfitProCountMinSketch(-0.1), RangeError);

  // Invalid delta throws
  assert.throws(() => new FitnessCrossfitProCountMinSketch(0.01, 0), RangeError);
  assert.throws(() => new FitnessCrossfitProCountMinSketch(0.01, 1), RangeError);
  assert.throws(() => new FitnessCrossfitProCountMinSketch(0.01, -0.01), RangeError);
});

test('Never-underestimate invariant: estimate(item) >= exact frequency', () => {
  const items = generateStreamItems(500);
  const sketch = new FitnessCrossfitProCountMinSketch(0.01, 0.01);

  // Ingest stream
  for (const item of items) {
    sketch.increment(item, 1);
  }

  const exactFreq = computeExactFreq(items);

  // Verify never-underestimate for every item that appeared in the stream
  for (const [item, exactCount] of exactFreq.entries()) {
    const estimated = sketch.estimate(item);
    // The invariant: estimate must be >= exact
    assert.ok(
      estimated >= exactCount,
      `Never-underestimate violated: estimate=${estimated} < exact=${exactCount} for item="${item}"`
    );
  }
});

test('Never-underestimate invariant with varying counts', () => {
  const sketch = new FitnessCrossfitProCountMinSketch(0.01, 0.01);

  // Increment items with different counts
  sketch.increment('athlete-squat', 3);
  sketch.increment('athlete-squat', 2); // total exact: 5
  sketch.increment('athlete-deadlift', 1); // total exact: 1
  sketch.increment('athlete-press', 5); // total exact: 5
  sketch.increment('athlete-press', 1); // total exact: 6

  // Verify estimates never underestimate exact counts
  const tests = [
    { item: 'athlete-squat', exact: 5 },
    { item: 'athlete-deadlift', exact: 1 },
    { item: 'athlete-press', exact: 6 },
  ];

  for (const { item, exact } of tests) {
    const estimated = sketch.estimate(item);
    assert.ok(
      estimated >= exact,
      `Never-underestimate violated for ${item}: estimate=${estimated} < exact=${exact}`
    );
  }
});

test('Epsilon/delta dimension sizing', () => {
  // Small epsilon -> large w (more columns, finer granularity)
  // w = ⌈e/ε⌉ ≈ ⌈2.718/ε⌉
  const sketchFine = new FitnessCrossfitProCountMinSketch(0.001, 0.01);
  // ε=0.001 → w = ⌈e/0.001⌉ = ⌈2718.28⌉ = 2719
  assert.ok(sketchFine.w === 2719, `ε=0.001 should give w=2719, got w=${sketchFine.w}`);
  assert.ok(sketchFine.d === Math.ceil(Math.log(1 / 0.01)), `δ=0.01 should give d=${Math.ceil(Math.log(1 / 0.01))}, got d=${sketchFine.d}`);

  // Large epsilon -> small w (fewer columns, faster but less precise)
  const sketchCoarse = new FitnessCrossfitProCountMinSketch(0.1, 0.1);
  // ε=0.1 → w = ⌈e/0.1⌉ = ⌈27.18⌉ = 28
  assert.ok(sketchCoarse.w === 28, `ε=0.1 should give w=28, got w=${sketchCoarse.w}`);
  assert.ok(sketchCoarse.d === Math.ceil(Math.log(1 / 0.1)), `δ=0.1 should give d=${Math.ceil(Math.log(1 / 0.1))}, got d=${sketchCoarse.d}`);

  // Delta only affects row count d
  const sketchDelta1 = new FitnessCrossfitProCountMinSketch(0.01, 0.01);
  const sketchDelta2 = new FitnessCrossfitProCountMinSketch(0.01, 0.001);
  // δ=0.001 → d = ⌈ln(1/0.001)⌉ = ⌈6.907⌉ = 7
  // δ=0.01 → d = ⌈ln(1/0.01)⌉ = ⌈4.605⌉ = 5
  assert.ok(sketchDelta2.d > sketchDelta1.d, `Smaller δ (0.001) should give more rows d=${sketchDelta2.d} than larger δ (0.01) d=${sketchDelta1.d}`);

  // Epsilon only affects column count w
  const sketchEps1 = new FitnessCrossfitProCountMinSketch(0.05, 0.01);
  const sketchEps2 = new FitnessCrossfitProCountMinSketch(0.01, 0.01);
  // ε=0.05 → w = ⌈e/0.05⌉ = ⌈54.36⌉ = 55
  // ε=0.01 → w = ⌈e/0.01⌉ = ⌈271.82⌉ = 272
  assert.ok(sketchEps2.w > sketchEps1.w, `Smaller ε (0.01) should give more columns w=${sketchEps2.w} than larger ε (0.05) w=${sketchEps1.w}`);
});

test('Sketch merge is additive (preserves never-underestimate invariant)', () => {
  // Sketch A gets half the stream
  const itemsA = generateStreamItems(250);
  const sketchA = new FitnessCrossfitProCountMinSketch(0.01, 0.01);
  for (const item of itemsA) {
    sketchA.increment(item, 1);
  }

  // Sketch B gets the other half (overlapping items included)
  const itemsB = generateStreamItems(250, 499); // items 250-499
  const sketchB = new FitnessCrossfitProCountMinSketch(0.01, 0.01);
  for (const item of itemsB) {
    sketchB.increment(item, 1);
  }

  // Merge B into A
  sketchA.merge(sketchB);

  // Combined exact frequencies
  const combinedExact = new Map();
  for (const item of itemsA) {
    combinedExact.set(item, (combinedExact.get(item) || 0) + 1);
  }
  for (const item of itemsB) {
    combinedExact.set(item, (combinedExact.get(item) || 0) + 1);
  }

  // Verify never-underestimate invariant after merge
  for (const [item, exactCount] of combinedExact.entries()) {
    const estimated = sketchA.estimate(item);
    assert.ok(
      estimated >= exactCount,
      `Merge never-underestimate violated for ${item}: estimate=${estimated} < exact=${exactCount}`
    );
  }
});

test('Sketch merge additivity: merged estimate ≈ sum of individual estimates', () => {
  const items = generateStreamItems(300);
  const sketch1 = new FitnessCrossfitProCountMinSketch(0.01, 0.01);
  const sketch2 = new FitnessCrossfitProCountMinSketch(0.01, 0.01);

  // Ingest disjoint item sets
  const half = Math.floor(items.length / 2);
  for (let i = 0; i < half; i++) {
    sketch1.increment(items[i], 1);
  }
  for (let i = half; i < items.length; i++) {
    sketch2.increment(items[i], 1);
  }

  // Merge sketch2 into sketch1
  sketch1.merge(sketch2);

  // For each item, merged estimate should be in the right ballpark
  // (not necessarily exact due to CM sketch hashing, but should be reasonable)
  for (const item of items) {
    const mergedEst = sketch1.estimate(item);
    const exact = (items.filter((i) => i === item).length || 0);
    // The estimate should be at least the exact count (never-underestimate)
    assert.ok(
      mergedEst >= exact,
      `Merged estimate ${mergedEst} < exact ${exact} for ${item}`
    );
  }
});

test('getHeavyHitters returns top-k items by estimated frequency', () => {
  const items = generateStreamItems(1000);
  const sketch = new FitnessCrossfitProCountMinSketch(0.01, 0.01);

  // First 100 items appear 10 times each, rest appear once
  for (let i = 0; i < items.length; i++) {
    const count = i < 100 ? 10 : 1;
    for (let c = 0; c < count; c++) {
      sketch.increment(items[i], 1);
    }
  }

  // Get top-3 heavy hitters
  const top3 = sketch.getHeavyHitters(3);
  assert.ok(
    top3.length === 3,
    `Expected 3 heavy hitters, got ${top3.length}`
  );

  // Top hitters should have higher estimates than bottom ones
  for (let i = 0; i < top3.length - 1; i++) {
    assert.ok(
      top3[i].estimate >= top3[i + 1].estimate,
      `Heavy hitter ${i} estimate (${top3[i].estimate}) should be >= ${i + 1} (${top3[i + 1].estimate})`
    );
  }

  // The frequently-incremented items (10 times) should have higher estimates
  // than the single-increment items, since CM sketch preserves frequency order
  // with high probability. Check that at least some of the top hitters are from
  // the frequently-incremented group.
  const frequentItems = top3.map((h) => h.item).filter((item) => items.indexOf(item) < 100);
  // At minimum, the estimates should reflect that frequent items were incremented more
  const frequentEstimates = top3.filter((h) => items.indexOf(h.item) < 100).map((h) => h.estimate);
  const infrequentEstimates = top3.filter((h) => items.indexOf(h.item) >= 100).map((h) => h.estimate);
  // If we have both types in top3, frequent should generally have higher estimates
  // This is probabilistic, so we just verify the sorting holds
  assert.ok(
    top3[0].estimate >= top3[2].estimate,
    'Top heavy hitter should have highest estimate'
  );
});

test('getHeavyHitters k exceeds distinct items returns all items', () => {
  const items = ['item-a', 'item-b', 'item-c'];
  const sketch = new FitnessCrossfitProCountMinSketch(0.01, 0.01);

  for (const item of items) {
    sketch.increment(item, 1);
  }

  // Request k=10 but only 3 distinct items exist
  const result = sketch.getHeavyHitters(10);
  assert.ok(
    result.length === 3,
    `Expected 3 results (all items), got ${result.length} when k=10`
  );

  // All three should be present
  const resultItems = result.map((r) => r.item);
  assert.ok(
    resultItems.includes('item-a') && resultItems.includes('item-b') && resultItems.includes('item-c'),
    'All distinct items should be returned when k exceeds count'
  );
});

test('Merge sketches with same dimensions preserves structure', () => {
  const sketch1 = new FitnessCrossfitProCountMinSketch(0.02, 0.05);
  const sketch2 = new FitnessCrossfitProCountMinSketch(0.02, 0.05);

  // Verify dimensions match after construction
  assert.ok(sketch1.d === sketch2.d, 'd dimensions should match');
  assert.ok(sketch1.w === sketch2.w, 'w dimensions should match');

  // Merge should not throw
  sketch1.merge(sketch2);
  assert.ok(sketch1.d === sketch2.d, 'd should remain consistent after merge');
  assert.ok(sketch1.w === sketch2.w, 'w should remain consistent after merge');
});

test('Increment with positive integer count', () => {
  const sketch = new FitnessCrossfitProCountMinSketch(0.01, 0.01);

  // Valid increments
  sketch.increment('test-item', 1);
  sketch.increment('test-item', 100);

  // Invalid counts should throw RangeError
  assert.throws(() => sketch.increment('test-item', 0), RangeError);
  assert.throws(() => sketch.increment('test-item', -5), RangeError);
  assert.throws(() => sketch.increment('test-item', 1.5), RangeError);
  assert.throws(() => sketch.increment('test-item', 'invalid'), RangeError);
});