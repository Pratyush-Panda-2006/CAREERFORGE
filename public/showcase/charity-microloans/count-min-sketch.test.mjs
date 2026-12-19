import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CharityMicroloansCountMinSketch,
  IndexedMinHeap,
  computeOptimalDimensions,
} from './count-min-sketch.js';

test('epsilon/delta dimension sizing matches ceil(e / epsilon) and ceil(ln(1 / delta))', () => {
  const cases = [
    [0.05, 0.01, Math.ceil(Math.E / 0.05), Math.ceil(Math.log(1 / 0.01))],
    [0.1, 0.05, Math.ceil(Math.E / 0.1), Math.ceil(Math.log(1 / 0.05))],
    [0.01, 0.001, Math.ceil(Math.E / 0.01), Math.ceil(Math.log(1 / 0.001))],
    [0.25, 0.1, Math.ceil(Math.E / 0.25), Math.ceil(Math.log(1 / 0.1))],
  ];

  for (const [epsilon, delta, expectedW, expectedD] of cases) {
    const dims = computeOptimalDimensions(epsilon, delta);
    assert.equal(dims.width, expectedW);
    assert.equal(dims.depth, expectedD);

    const cms = new CharityMicroloansCountMinSketch(epsilon, delta);
    assert.equal(cms.width, expectedW);
    assert.equal(cms.depth, expectedD);
    assert.equal(cms.table.length, expectedD);
    for (const row of cms.table) {
      assert.equal(row.length, expectedW);
    }
  }

  assert.throws(() => new CharityMicroloansCountMinSketch(0, 0.01), RangeError);
  assert.throws(() => new CharityMicroloansCountMinSketch(1, 0.01), RangeError);
  assert.throws(() => new CharityMicroloansCountMinSketch(0.05, 0), RangeError);
  assert.throws(() => new CharityMicroloansCountMinSketch(0.05, 1), RangeError);
});

test('pairwise-independent hash rows stay deterministic per seed and valid within width', () => {
  const s1 = new CharityMicroloansCountMinSketch(0.1, 0.02, { seed: 424242 });
  const s2 = new CharityMicroloansCountMinSketch(0.1, 0.02, { seed: 424242 });
  const s3 = new CharityMicroloansCountMinSketch(0.1, 0.02, { seed: 999999 });

  const p1 = s1.getRowHashParams();
  const p2 = s2.getRowHashParams();
  const p3 = s3.getRowHashParams();

  assert.deepEqual(p1, p2);
  assert.notDeepEqual(p1, p3);

  const uniquePairs = new Set();
  for (const row of p1) {
    assert.ok(row.a >= 1 && row.a < row.prime);
    assert.ok(row.b >= 0 && row.b < row.prime);
    uniquePairs.add(`${row.a}:${row.b}`);
  }
  assert.equal(uniquePairs.size, s1.depth);

  const idxA = s1.getHashIndices('sector:clean-water');
  const idxB = s2.getHashIndices('sector:clean-water');
  assert.deepEqual(idxA, idxB);
  assert.equal(idxA.length, s1.depth);
  for (const col of idxA) {
    assert.ok(Number.isInteger(col) && col >= 0 && col < s1.width);
  }
});

test('never-underestimate invariant holds in both standard and conservative modes', () => {
  for (const conservative of [false, true]) {
    const cms = new CharityMicroloansCountMinSketch(0.05, 0.01, {
      conservative,
      seed: 1337,
    });

    const groundTruth = new Map();
    for (let i = 0; i < 450; i += 1) {
      // Zipfian-like heavy head + broad tail
      const key = i % 5 === 0 ? `head:${i % 4}` : `tail:${i % 120}`;
      const count = 1 + (i % 7);
      cms.increment(key, count);
      groundTruth.set(key, (groundTruth.get(key) ?? 0) + count);
    }

    for (const [key, exact] of groundTruth.entries()) {
      const est = cms.estimate(key);
      assert.ok(
        est >= exact,
        `Invariant violated (conservative=${conservative}) for ${key}: estimate=${est} < exact=${exact}`
      );
    }

    // Unseen keys never return negative estimates
    assert.ok(cms.estimate('borrower:never-seen') >= 0);
  }
});

test('conservative update reduces or matches overestimation compared to standard mode', () => {
  const standard = new CharityMicroloansCountMinSketch(0.35, 0.15, {
    conservative: false,
    seed: 777,
  });
  const conservative = new CharityMicroloansCountMinSketch(0.35, 0.15, {
    conservative: true,
    seed: 777,
  });

  const stream = [];
  for (let i = 0; i < 200; i += 1) {
    stream.push([i % 4 === 0 ? `top:${i % 3}` : `item:${i % 35}`, (i % 5) + 1]);
  }

  for (const [key, count] of stream) {
    standard.increment(key, count);
    conservative.increment(key, count);
  }

  const stdStats = standard.getStats();
  const consStats = conservative.getStats();

  assert.ok(
    consStats.avgOverestimation <= stdStats.avgOverestimation,
    `Expected conservative avg error (${consStats.avgOverestimation}) <= standard (${stdStats.avgOverestimation})`
  );
  assert.ok(
    consStats.maxOverestimation <= stdStats.maxOverestimation,
    `Expected conservative max error (${consStats.maxOverestimation}) <= standard (${stdStats.maxOverestimation})`
  );

  const stdMass = standard.table.reduce(
    (sum, row) => sum + row.reduce((a, b) => a + b, 0),
    0
  );
  const consMass = conservative.table.reduce(
    (sum, row) => sum + row.reduce((a, b) => a + b, 0),
    0
  );
  assert.ok(consMass <= stdMass);
});

test('merge satisfies exact linear additivity in standard mode and keeps otherSketch immutable', () => {
  const a = new CharityMicroloansCountMinSketch(0.1, 0.02, { conservative: false, seed: 2026 });
  const b = new CharityMicroloansCountMinSketch(0.1, 0.02, { conservative: false, seed: 2026 });
  const combined = new CharityMicroloansCountMinSketch(0.1, 0.02, {
    conservative: false,
    seed: 2026,
  });

  const streamA = [
    ['sector:clean-water', 25],
    ['borrower:kenya-solar', 7],
    ['repay:auto-mpesa', 13],
  ];
  const streamB = [
    ['sector:clean-water', 15],
    ['borrower:peru-textiles', 30],
    ['repay:auto-mpesa', 5],
  ];

  for (const [k, c] of streamA) {
    a.increment(k, c);
    combined.increment(k, c);
  }
  for (const [k, c] of streamB) {
    b.increment(k, c);
    combined.increment(k, c);
  }

  const bBefore = b.table.map((row) => Array.from(row));
  const merged = a.merge(b);

  assert.equal(merged, a);
  assert.equal(a.totalCount, combined.totalCount);

  // Every single cell must match the combined single-stream sketch identically
  for (let r = 0; r < a.depth; r += 1) {
    assert.deepEqual(Array.from(a.table[r]), Array.from(combined.table[r]));
  }

  // Exact additivity on queries
  assert.ok(a.estimate('sector:clean-water') >= 40);
  assert.equal(a.estimate('sector:clean-water'), combined.estimate('sector:clean-water'));
  assert.ok(a.estimate('borrower:peru-textiles') >= 30);
  assert.equal(a.estimate('repay:auto-mpesa'), combined.estimate('repay:auto-mpesa'));

  // Source shard B must remain completely unmodified
  assert.deepEqual(
    b.table.map((row) => Array.from(row)),
    bBefore
  );
  assert.equal(b.totalCount, 50);
});

test('merge preserves never-underestimate invariant in conservative mode and rejects mismatches', () => {
  const c1 = new CharityMicroloansCountMinSketch(0.15, 0.05, { conservative: true, seed: 55 });
  const c2 = new CharityMicroloansCountMinSketch(0.15, 0.05, { conservative: true, seed: 55 });

  for (let i = 0; i < 60; i += 1) {
    c1.increment(`k:${i % 15}`, (i % 4) + 1);
    c2.increment(`k:${(i + 3) % 18}`, (i % 3) + 2);
  }

  c1.merge(c2);
  for (const [key, exact] of c1.exact.entries()) {
    assert.ok(c1.estimate(key) >= exact);
  }

  const wrongDims = new CharityMicroloansCountMinSketch(0.05, 0.05, { seed: 55 });
  const wrongSeed = new CharityMicroloansCountMinSketch(0.15, 0.05, { seed: 99 });

  assert.throws(() => c1.merge(wrongDims), /mismatched dimensions/);
  assert.throws(() => c1.merge(wrongSeed), /incompatible hash row parameters/);
  assert.throws(() => c1.merge({}), TypeError);
});

test('IndexedMinHeap maintains bounded capacity and accurate ordering on upsert/refresh', () => {
  const heap = new IndexedMinHeap(3);
  heap.upsert('a', 10);
  heap.upsert('b', 30);
  heap.upsert('c', 20);
  assert.equal(heap.size, 3);
  assert.equal(heap.peek().key, 'a');

  // Smaller candidate is rejected when heap is full
  assert.equal(heap.upsert('tiny', 5), false);
  assert.equal(heap.has('tiny'), false);

  // Larger candidate evicts min root 'a'
  assert.equal(heap.upsert('d', 25), true);
  assert.equal(heap.has('a'), false);
  assert.equal(heap.peek().key, 'c');

  // In-place update adjusts priority correctly
  heap.upsert('c', 50);
  assert.equal(heap.peek().key, 'd');
  assert.deepEqual(
    heap.toSortedDescending().map((x) => x.key),
    ['c', 'b', 'd']
  );
});

test('getHeavyHitters tracks Top-K ranking accurately across updates, merges, and larger k', () => {
  const cms = new CharityMicroloansCountMinSketch(0.02, 0.01, {
    heavyHitterCapacity: 8,
    seed: 31415,
  });

  for (let i = 1; i <= 15; i += 1) {
    cms.increment(`loan:${String(i).padStart(2, '0')}`, i * 10);
  }

  const top3 = cms.getHeavyHitters(3);
  assert.equal(top3.length, 3);
  assert.deepEqual(
    top3.map((x) => x.key),
    ['loan:15', 'loan:14', 'loan:13']
  );
  assert.deepEqual(
    top3.map((x) => x.rank),
    [1, 2, 3]
  );
  for (const entry of top3) {
    assert.ok(entry.estimate >= entry.exact);
    assert.equal(entry.delta, entry.estimate - entry.exact);
  }

  // Requesting more than heap capacity still returns accurate ranked results
  const top10 = cms.getHeavyHitters(10);
  assert.equal(top10.length, 10);
  assert.equal(top10[0].key, 'loan:15');
  assert.equal(top10[9].key, 'loan:06');

  assert.deepEqual(cms.getHeavyHitters(0), []);
  assert.ok(cms.getHeapThreshold() !== null);
});

test('inspect, clone, reset, fromDimensions, and validation errors behave cleanly', () => {
  const cms = CharityMicroloansCountMinSketch.fromDimensions(24, 4, { seed: 101 });
  assert.equal(cms.width, 24);
  assert.equal(cms.depth, 4);

  cms.increment('sector:agri-seeds', 12);
  cms.increment('sector:agri-seeds', 0); // zero increment is a safe no-op

  const info = cms.inspect('sector:agri-seeds');
  assert.equal(info.key, 'sector:agri-seeds');
  assert.equal(info.exact, 12);
  assert.ok(info.estimate >= 12);
  assert.equal(info.rows.length, 4);
  assert.ok(info.rows.some((r) => r.isMin));

  const cloned = cms.clone();
  cloned.increment('sector:agri-seeds', 50);
  assert.equal(cms.exact.get('sector:agri-seeds'), 12);
  assert.equal(cloned.exact.get('sector:agri-seeds'), 62);

  cms.reset();
  assert.equal(cms.totalCount, 0);
  assert.equal(cms.estimate('sector:agri-seeds'), 0);
  assert.equal(cms.getHeavyHitters(5).length, 0);
  assert.equal(cms.getHeapThreshold(), null);

  assert.throws(() => cms.increment('bad', -1), RangeError);
  assert.throws(() => cms.increment('bad', Number.NaN), RangeError);
  assert.throws(() => cms.increment('bad', Number.POSITIVE_INFINITY), RangeError);
  assert.throws(() => cms.increment(null, 1), TypeError);
  assert.throws(() => cms.increment(undefined, 1), TypeError);
});
