import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EcommerceStoreSegmentTree,
  SAMPLE_PRESETS,
  formatTreeMetric,
  parseArrayInput,
} from './segment-tree-rmq.js';

function bruteForceSlice(arr, l, r) {
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let i = l; i <= r; i += 1) {
    const val = arr[i];
    sum += val;
    if (val < min) min = val;
    if (val > max) max = val;
  }
  return { sum, min, max };
}

function assertFullParity(st, brute) {
  assert.deepEqual(st.getEffectiveArray(), brute);
  for (let l = 0; l < brute.length; l += 1) {
    for (let r = l; r < brute.length; r += 1) {
      const expected = bruteForceSlice(brute, l, r);
      assert.equal(st.querySum(l, r), expected.sum, `querySum(${l}, ${r}) mismatch`);
      assert.equal(st.queryMin(l, r), expected.min, `queryMin(${l}, ${r}) mismatch`);
      assert.equal(st.queryMax(l, r), expected.max, `queryMax(${l}, ${r}) mismatch`);
      const combined = st.queryRange(l, r);
      assert.equal(combined.valid, true);
      assert.equal(combined.sum, expected.sum);
      assert.equal(combined.min, expected.min);
      assert.equal(combined.max, expected.max);
      assert.equal(combined.count, r - l + 1);
    }
  }
}

function createMulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('build, querySum, queryMin, and queryMax handle initial arrays and rebuilds cleanly', () => {
  const arr = [5, 2, 6, 1, 8, 3];
  const st = new EcommerceStoreSegmentTree(arr);

  assert.equal(st.n, 6);
  assertFullParity(st, arr);

  // Rebuild with negative and floating-point values
  const next = [-10, 4, -3, 12, -1];
  st.build(next);
  assert.equal(st.n, 5);
  assertFullParity(st, next);
});

test('point updates and boundary indices [0,0], [n-1,n-1], [0,n-1] match brute-force oracle', () => {
  const arr = [10, 20, 30, 40, 50, 60, 70];
  const brute = [...arr];
  const st = new EcommerceStoreSegmentTree(arr);

  assert.equal(st.pointUpdate(0, -15), true);
  brute[0] -= 15;

  assert.equal(st.rangeUpdate(6, 6, 25), true);
  brute[6] += 25;

  assert.equal(st.pointUpdate(3, -40), true);
  brute[3] -= 40;

  assert.equal(st.querySum(0, 0), brute[0]);
  assert.equal(st.queryMin(0, 0), brute[0]);
  assert.equal(st.queryMax(0, 0), brute[0]);

  assert.equal(st.querySum(6, 6), brute[6]);
  assert.equal(st.queryMin(6, 6), brute[6]);
  assert.equal(st.queryMax(6, 6), brute[6]);

  assertFullParity(st, brute);
});

test('lazy propagation defers child updates until overlapping pushdown and preserves invariants', () => {
  const arr = [5, 2, 6, 1, 8, 3];
  const brute = [...arr];
  const st = new EcommerceStoreSegmentTree(arr, { traceEnabled: true });

  // For n=6 ([0..5]), root splits into #2 [0..2] and #3 [3..5], where #6 is internal [3..4].
  // Apply range update [1, 4] +3: defers lazy=+3 on #6 [3..4] while updating leaves #9 [1] and #5 [2] directly.
  assert.equal(st.rangeUpdate(1, 4, 3), true);
  for (let i = 1; i <= 4; i += 1) brute[i] += 3;

  // Non-mutating inspection should report pending lazy tag on #6 without flushing it
  const levelsBefore = st.getTreeLevels();
  const node6Before = levelsBefore.flatMap((l) => l.nodes).find((x) => x.node === 6);
  const node12Before = levelsBefore.flatMap((l) => l.nodes).find((x) => x.node === 12);
  assert.equal(node6Before.start, 3);
  assert.equal(node6Before.end, 4);
  assert.equal(node6Before.lazy, 3);
  assert.equal(node12Before.sum, 1); // child [3] still holds pre-push value until #6 pushes
  assert.equal(st.getStats().pendingLazyNodes, 1);

  // Non-mutating effective array still equals updated brute array while lazy tags remain intact
  assert.deepEqual(st.getEffectiveArray(), brute);
  assert.equal(st.getStats().pendingLazyNodes, 1);

  // Stack another lazy update [0, 2] -5 -> marks internal node #2 [0..2] lazy=-5
  assert.equal(st.rangeUpdate(0, 2, -5), true);
  for (let i = 0; i <= 2; i += 1) brute[i] -= 5;
  assert.equal(st.getStats().pendingLazyNodes, 2);

  // Query partial interval [1, 3] -> must push pending lazy tags from both #2 [0..2] and #6 [3..4]
  assert.equal(st.queryMin(1, 3), Math.min(brute[1], brute[2], brute[3]));
  assert.ok(st.lastTrace.pushNodes.includes(2), 'Expected query [1,3] to push #2 [0..2]');
  assert.ok(st.lastTrace.pushNodes.includes(6), 'Expected query [1,3] to push #6 [3..4]');

  // Cancelling/mixed update on [1, 4] +5 followed by full parity check
  assert.equal(st.rangeUpdate(1, 4, 5), true);
  for (let i = 1; i <= 4; i += 1) brute[i] += 5;

  assertFullParity(st, brute);

  // Flush remaining lazy tags and verify zero pending tags remain while values stay exact
  st.flushLazy();
  assert.equal(st.getStats().pendingLazyNodes, 0);
  assertFullParity(st, brute);
});

test('handles empty arrays, single-element arrays, and invalid/out-of-bounds guards safely', () => {
  const empty = new EcommerceStoreSegmentTree();
  assert.equal(empty.n, 0);
  assert.equal(empty.querySum(0, 0), 0);
  assert.equal(empty.queryMin(0, 0), Infinity);
  assert.equal(empty.queryMax(0, 0), -Infinity);
  assert.equal(empty.queryRange(0, 0).valid, false);
  assert.equal(empty.rangeUpdate(0, 0, 10), false);
  assert.deepEqual(empty.getEffectiveArray(), []);
  assert.deepEqual(empty.getTreeLevels(), []);
  assert.equal(empty.flushLazy(), 0);

  const single = new EcommerceStoreSegmentTree([42]);
  assert.equal(single.n, 1);
  assert.equal(single.querySum(0, 0), 42);
  assert.equal(single.queryMin(0, 0), 42);
  assert.equal(single.queryMax(0, 0), 42);
  assert.equal(single.rangeUpdate(0, 0, -12), true);
  assert.equal(single.querySum(0, 0), 30);
  assert.equal(single.getStats().pendingLazyNodes, 0); // leaf does not hold unpushable lazy tag

  // Out-of-bounds, inverted, non-integer, and NaN guards
  assert.equal(single.rangeUpdate(-1, 0, 5), false);
  assert.equal(single.rangeUpdate(0, 1, 5), false);
  assert.equal(single.rangeUpdate(1, 0, 5), false);
  assert.equal(single.rangeUpdate(0, 0, Number.NaN), false);
  assert.equal(single.rangeUpdate(0, 0, Infinity), false);
  assert.equal(single.rangeUpdate(0.5, 0, 5), false);
  assert.equal(single.querySum(-1, 0), 0);
  assert.equal(single.queryMin(0, 5), Infinity);
  assert.equal(single.queryMax(1, 0), -Infinity);
  assert.equal(single.querySum(0, 0), 30);

  // Zero-delta update is a valid no-op
  assert.equal(single.rangeUpdate(0, 0, 0), true);
  assert.equal(single.querySum(0, 0), 30);

  // Rebuild empty resets cleanly
  single.build([]);
  assert.equal(single.n, 0);
  assert.equal(single.querySum(0, 0), 0);

  // Reject non-finite array elements during build
  assert.throws(() => new EcommerceStoreSegmentTree([1, Number.NaN, 3]), TypeError);
});

test('randomized brute-force parity fuzzing across odd, prime, and large array sizes', () => {
  const rng = createMulberry32(20260417);
  const sizes = [1, 2, 3, 5, 7, 13, 37, 100];

  for (const size of sizes) {
    const initial = Array.from({ length: size }, () => Math.floor(rng() * 201) - 100);
    const brute = [...initial];
    const st = new EcommerceStoreSegmentTree(initial);

    for (let step = 0; step < 120; step += 1) {
      const a = Math.floor(rng() * size);
      const b = Math.floor(rng() * size);
      const l = Math.min(a, b);
      const r = Math.max(a, b);

      const roll = rng();
      if (roll < 0.45) {
        const delta = Math.floor(rng() * 41) - 20;
        st.rangeUpdate(l, r, delta);
        for (let i = l; i <= r; i += 1) brute[i] += delta;
      } else if (roll < 0.58) {
        const delta = Math.floor(rng() * 31) - 15;
        st.pointUpdate(l, delta);
        brute[l] += delta;
      } else if (roll < 0.72) {
        const expected = bruteForceSlice(brute, l, r);
        assert.equal(st.querySum(l, r), expected.sum);
      } else if (roll < 0.86) {
        const expected = bruteForceSlice(brute, l, r);
        assert.equal(st.queryMin(l, r), expected.min);
      } else {
        const expected = bruteForceSlice(brute, l, r);
        assert.equal(st.queryMax(l, r), expected.max);
      }
    }

    assert.deepEqual(st.getEffectiveArray(), brute);
    const fullExpected = bruteForceSlice(brute, 0, size - 1);
    assert.deepEqual(st.queryRange(0, size - 1), {
      ...fullExpected,
      count: size,
      valid: true,
    });
  }
});

test('helpers parseArrayInput, formatTreeMetric, and SAMPLE_PRESETS work accurately', () => {
  const parsed = parseArrayInput('5, 2; 6\n1  8\t-3');
  assert.deepEqual(parsed.values, [5, 2, 6, 1, 8, -3]);
  assert.deepEqual(parsed.invalidTokens, []);

  const withInvalid = parseArrayInput('10, foo, 20, NaN');
  assert.deepEqual(withInvalid.values, [10, 20]);
  assert.deepEqual(withInvalid.invalidTokens, ['foo', 'NaN']);

  assert.equal(formatTreeMetric(Infinity), '∞');
  assert.equal(formatTreeMetric(-Infinity), '-∞');
  assert.equal(formatTreeMetric(42), '42');
  assert.equal(formatTreeMetric(3.125), '3.125');

  assert.ok(Array.isArray(SAMPLE_PRESETS.classic.values));
  assert.ok(SAMPLE_PRESETS.classic.values.length > 0);
});
