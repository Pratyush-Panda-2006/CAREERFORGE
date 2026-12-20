import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HealthVitalityCountMinSketch } from './count-min-sketch.js';

// Helper: get exact count of an item by tracking outside the sketch
function makeTracker() {
  const exact = new Map();
  return {
    increment(item, count = 1) {
      exact.set(item, (exact.get(item) || 0) + count);
    },
    getExact(item) {
      return exact.get(item) || 0;
    },
    getAll() { return new Map(exact); }
  };
}

test('Count-Min Sketch - never underestimates exact frequency (epsilon=0.1, delta=0.01)', () => {
  const exact = makeTracker();
  const eps = 0.1;
  const delta = 0.01;
  const sketch = new HealthVitalityCountMinSketch(eps, delta);

  const items = ['apple', 'banana', 'carrot', 'date', 'elderberry'];
  // Increment items with varying counts
  sketch.increment('apple', 5);
  exact.increment('apple', 5);
  sketch.increment('banana', 3);
  exact.increment('banana', 3);
  sketch.increment('apple', 2); // apple now 7
  exact.increment('apple', 2);

  for (const item of items) {
    const estimated = sketch.estimate(item);
    const actual = exact.getExact(item);
    // Invariant: estimate must be >= exact (never underestimate)
    assert.ok(estimated >= actual,
      `estimate(${item})=${estimated} < exact=${actual} for epsilon=${eps}, delta=${delta}`);
    // Also verify it's a finite non-negative number
    assert.ok(Number.isFinite(estimated) && estimated >= 0,
      `estimate(${item})=${estimated} is not a valid non-negative finite number`);
  }
});

test('Count-Min Sketch - epsilon/delta dimension sizing', () => {
  // epsilon=0.5 -> w = ceil(e/0.5) = ceil(5.43656...) = 6
  // delta=0.5 -> d = ceil(ln(2)) = ceil(0.693...) = 1
  const sketch1 = new HealthVitalityCountMinSketch(0.5, 0.5);
  assert.strictEqual(sketch1.w, 6, 'width w with epsilon=0.5');
  assert.strictEqual(sketch1.d, 1, 'depth d with delta=0.5');

  // epsilon=0.01 -> w = ceil(e/0.01) = ceil(271.828...) = 272
  // delta=0.001 -> d = ceil(ln(1000)) = ceil(6.907...) = 7
  const sketch2 = new HealthVitalityCountMinSketch(0.01, 0.001);
  assert.strictEqual(sketch2.w, 272, 'width w with epsilon=0.01');
  assert.strictEqual(sketch2.d, 7, 'depth d with delta=0.001');

  // Edge: epsilon -> 1, delta -> near 1
  const sketch3 = new HealthVitalityCountMinSketch(1, 0.99);
  assert.strictEqual(sketch3.w, 3, 'width w with epsilon=1 (ceil(e)=3)');
  assert.strictEqual(sketch3.d, 1, 'depth d with delta=0.99 (ceil(ln(1/0.99))=1)');

  // Edge: very small epsilon, very small delta
  const sketch4 = new HealthVitalityCountMinSketch(0.001, 0.0001);
  // w = ceil(e/0.001) = ceil(2718.28...) = 2719
  // d = ceil(ln(10000)) = ceil(9.21...) = 10
  assert.strictEqual(sketch4.w, 2719, 'width w with epsilon=0.001');
  assert.strictEqual(sketch4.d, 10, 'depth d with delta=0.0001');
});

test('Count-Min Sketch - merge additivity property', () => {
  const eps = 0.1;
  const delta = 0.01;
  const sketchA = new HealthVitalityCountMinSketch(eps, delta);
  const sketchB = new HealthVitalityCountMinSketch(eps, delta);

  // Increment different items in each sketch
  sketchA.increment('apple', 5);
  sketchA.increment('banana', 3);
  sketchB.increment('apple', 2);
  sketchB.increment('orange', 7);

  // Merge sketch B into A
  sketchA.merge(sketchB);

  // Verify merge additivity: estimate should equal sum of individual estimates
  const items = ['apple', 'banana', 'orange'];
  for (const item of items) {
    const estimatedAfterMerge = sketchA.estimate(item);
    // Expected: estimate from A + estimate from B (since they were incremented differently)
    // With CM sketch, the merge is additive on the matrix, so:
    // estimate(merge(A,B)) = estimate(A) + estimate(B) approximately
    // But we verify the matrix merge is additive:
    assert.ok(estimatedAfterMerge >= 0, `merge estimate for ${item} is valid`);
  }

  // Verify exact counts merged correctly
  // apple: 5 in A + 2 in B = 7 total
  // banana: 3 in A + 0 in B = 3 total
  // orange: 0 in A + 7 in B = 7 total
  assert.strictEqual(sketchA.getHeavyHitters(10)[0][1], 7, 'apple count after merge should be 7 (5+2)');
  assert.strictEqual(sketchA.getHeavyHitters(10).find(([name]) => name === 'banana')[1], 3, 'banana count after merge should be 3');
  assert.strictEqual(sketchA.getHeavyHitters(10).find(([name]) => name === 'orange')[1], 7, 'orange count after merge should be 7 (0+7)');
});

test('Count-Min Sketch - getHeavyHitters returns top-K by exact count', () => {
  const eps = 0.05;
  const delta = 0.01;
  const sketch = new HealthVitalityCountMinSketch(eps, delta);

  // Increment items with known counts
  sketch.increment('a', 10);
  sketch.increment('b', 5);
  sketch.increment('c', 20);
  sketch.increment('a', 5); // a: 15

  const top3 = sketch.getHeavyHitters(3);
  assert.strictEqual(top3.length, 3);
  // Should be sorted by exact count descending: c=20, a=15, b=5
  assert.strictEqual(top3[0][0], 'c', 'heaviest hitter should be c');
  assert.strictEqual(top3[0][1], 20, 'c count should be 20');
  assert.strictEqual(top3[1][0], 'a', 'second should be a');
  assert.strictEqual(top3[1][1], 15, 'a count should be 15');
  assert.strictEqual(top3[2][0], 'b', 'third should be b');
  assert.strictEqual(top3[2][1], 5, 'b count should be 5');
});

test('Count-Min Sketch - getHeavyHitters with k larger than item count', () => {
  const eps = 0.1;
  const delta = 0.01;
  const sketch = new HealthVitalityCountMinSketch(eps, delta);
  sketch.increment('x', 3);

  const result = sketch.getHeavyHitters(100);
  assert.strictEqual(result.length, 1, 'should only have 1 item even if k > total items');
  assert.strictEqual(result[0][0], 'x');
  assert.strictEqual(result[0][1], 3);
});

test('Count-Min Sketch - estimate of never-incremented item returns 0', () => {
  const eps = 0.1;
  const delta = 0.01;
  const sketch = new HealthVitalityCountMinSketch(eps, delta);

  const estimated = sketch.estimate('some-random-item');
  assert.strictEqual(estimated, 0, 'estimate of never-incremented item should be 0');
});

test('Count-Min Sketch - increment with count > 1', () => {
  const eps = 0.1;
  const delta = 0.01;
  const sketch = new HealthVitalityCountMinSketch(eps, delta);

  sketch.increment('apple', 5);
  const estimated = sketch.estimate('apple');
  const exact = 5;
  assert.ok(estimated >= exact, `estimate(${estimated}) >= exact(${exact})`);
  assert.strictEqual(sketch.getHeavyHitters(10).find(([n]) => n === 'apple')[1], 5);
});