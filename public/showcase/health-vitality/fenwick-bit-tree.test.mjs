import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityFenwickTree } from './fenwick-bit-tree.js';

// Helper: naive prefix sum over 1-based array slice
const naivePrefix = (arr, index) => {
  // arr is 1-based (index 0 unused), compute sum arr[1..index]
  let s = 0;
  for (let i = 1; i <= index && i < arr.length; i++) s += arr[i];
  return s;
};

const naiveRange = (arr, l, r) => {
  let s = 0;
  for (let i = l; i <= r && i < arr.length; i++) s += arr[i];
  return s;
};

test('FenwickTree.build constructs tree correctly from array', () => {
  const arr = [0, 5, 2, 4, 6, 1, 3]; // index 0 unused
  const bit = new HealthVitalityFenwickTree();
  bit.build(arr.slice());
  assert.strictEqual(bit.n, 6);
  // After build with [5,2,4,6,1,3], check some prefix sums
  assert.strictEqual(bit.prefixSum(1), 5);
  assert.strictEqual(bit.prefixSum(3), 5 + 2 + 4); // 11
  assert.strictEqual(bit.prefixSum(6), 5 + 2 + 4 + 6 + 1 + 3); // 21
});

test('FenwickTree.update performs point add correctly', () => {
  const arr = [0, 1, 2, 3, 4, 5]; // indices 1..5
  const bit = new HealthVitalityFenwickTree();
  bit.build(arr);

  // Update index 3 by +10
  bit.update(3, 10);
  assert.strictEqual(bit.prefixSum(3), naivePrefix(arr, 3) + 10); // 1+2+3+10 = 16
  assert.strictEqual(bit.prefixSum(5), naivePrefix(arr, 5) + 10); // 1+2+3+4+5+10 = 25
});

test('FenwickTree.rangeSum computes correct sums', () => {
  const arr = [0, 3, 1, 4, 1, 5]; // indices 1..5
  const bit = new HealthVitalityFenwickTree();
  bit.build(arr);

  // Range [2, 4] should be 1 + 4 + 1 = 6
  assert.strictEqual(bit.rangeSum(2, 4), 6);

  // Range [1, 5] should be 3 + 1 + 4 + 1 + 5 = 14
  assert.strictEqual(bit.rangeSum(1, 5), 14);

  // Range [3, 3] should be just arr[3] = 4
  assert.strictEqual(bit.rangeSum(3, 3), 4);
});

test('FenwickTree.prefixSum matches naive for random indices', () => {
  const raw = [3, 7, 2, 9, 1, 5, 4];
  const arr = [0, ...raw]; // 1-based
  const bit = new HealthVitalityFenwickTree();
  bit.build(arr);

  for (let idx = 1; idx <= raw.length; idx++) {
    const expected = naivePrefix(arr, idx);
    const actual = bit.prefixSum(idx);
    assert.strictEqual(actual, expected, `prefixSum(${idx}) mismatch`);
  }
});

test('FenwickTree.rangeSum matches naive for all subranges', () => {
  const raw = [5, 3, 8, 1, 9, 2, 6];
  const arr = [0, ...raw];
  const bit = new HealthVitalityFenwickTree();
  bit.build(arr);

  for (let l = 1; l <= raw.length; l++) {
    for (let r = l; r <= raw.length; r++) {
      const expected = naiveRange(arr, l, r);
      const actual = bit.rangeSum(l, r);
      assert.strictEqual(actual, expected, `rangeSum([${l}, ${r}]) mismatch`);
    }
  }
});

test('FenwickTree.update then prefixSum matches naive after delta', () => {
  const raw = [1, 2, 3, 4, 5];
  const arr = [0, ...raw]; // 1-based
  const bit = new HealthVitalityFenwickTree();
  bit.build(arr);

  // Apply a series of point updates using naive working copy
  const working = [0, ...raw];
  const updates = [
    { index: 2, delta: 10 },
    { index: 4, delta: -3 },
    { index: 1, delta: 7 },
  ];
  for (const { index, delta } of updates) {
    bit.update(index, delta);
    working[index] += delta;
  }

  // Verify all prefix sums match naive
  for (let idx = 1; idx <= raw.length; idx++) {
    let expected = 0;
    for (let j = 1; j <= idx; j++) expected += working[j];
    const actual = bit.prefixSum(idx);
    assert.strictEqual(actual, expected, `prefixSum(${idx}) after updates mismatch`);
  }
});

test('FenwickTree handles empty array gracefully', () => {
  const bit = new HealthVitalityFenwickTree();
  bit.build([]);
  assert.strictEqual(bit.n, 0);
  assert.strictEqual(bit.prefixSum(1), 0);
  assert.strictEqual(bit.rangeSum(1, 1), 0);
  bit.update(1, 5); // should not crash
});