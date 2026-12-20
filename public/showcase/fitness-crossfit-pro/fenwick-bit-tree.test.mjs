import test from 'node:test';
import assert from 'node:assert/strict';
import { FitnessCrossfitProFenwickTree } from './fenwick-bit-tree.js';

// Helper: naive prefix sum from a 0-based array, converting to 1-based index
function naivePrefixSum(arr, index) {
  // arr is 0-based; compute sum arr[0..index-1] (i.e., first `index` elements)
  let s = 0;
  for (let i = 0; i < index; i++) s += arr[i];
  return s;
}

function naiveRangeSum(arr, l, r) {
  // l and r are 1-based inclusive; convert to 0-based
  let s = 0;
  for (let i = l - 1; i <= r - 1; i++) s += arr[i];
  return s;
}

test('FitnessCrossfitProFenwickTree builds correctly from array', () => {
  const arr = [1, 2, 3, 4, 5];
  const bit = new FitnessCrossfitProFenwickTree();
  bit.build(arr);
  assert.strictEqual(bit.n, 5);
  // After build with O(n) construction
  assert.strictEqual(bit.bit[1], 1);
  assert.strictEqual(bit.bit[2], 3);
  assert.strictEqual(bit.bit[3], 3);
  assert.strictEqual(bit.bit[4], 10);
  assert.strictEqual(bit.bit[5], 5);
});

test('FitnessCrossfitProFenwickTree prefixSum matches naive', () => {
  const arr = [3, 1, 4, 1, 5, 9];
  const bit = new FitnessCrossfitProFenwickTree();
  bit.build(arr);
  // 1-based indexing: verify prefix sums
  for (let i = 1; i <= bit.n; i++) {
    const expected = naivePrefixSum(arr, i); // sum of first i elements (0-based)
    const actual = bit.prefixSum(i);
    assert.strictEqual(actual, expected, `prefixSum(${i}) mismatch`);
  }
});

test('FitnessCrossfitProFenwickTree point update preserves prefix sums', () => {
  const arr = [2, 7, 1, 8, 2];
  const bit = new FitnessCrossfitProFenwickTree();
  bit.build(arr);
  const brute = [...arr]; // 0-based brute force

  // Apply a point update: add 5 to index 3 (1-based)
  bit.update(3, 5);
  brute[2] += 5; // 0-based shift

  // Verify all prefix sums
  for (let i = 1; i <= bit.n; i++) {
    const expected = naivePrefixSum(brute, i);
    const actual = bit.prefixSum(i);
    assert.strictEqual(actual, expected, `prefixSum after update(${i}) mismatch`);
  }
});

test('FitnessCrossfitProFenwickTree rangeSum matches naive', () => {
  const arr = [5, 3, 8, 1, 9, 2, 6];
  const bit = new FitnessCrossfitProFenwickTree();
  bit.build(arr);

  // Test various ranges
  for (let l = 1; l <= bit.n; l++) {
    for (let r = l; r <= bit.n; r++) {
      const expected = naiveRangeSum(arr, l, r);
      const actual = bit.rangeSum(l, r);
      assert.strictEqual(actual, expected, `rangeSum([${l}, ${r}]) mismatch`);
    }
  }
});

test('FitnessCrossfitProFenwickTree multiple sequential updates', () => {
  const arr = [1, 1, 1, 1, 1];
  const bit = new FitnessCrossfitProFenwickTree();
  bit.build(arr);

  // Apply several point updates
  bit.update(1, 3);
  bit.update(3, -2);
  bit.update(5, 7);
  bit.update(2, 1);

  // Brute-force verification
  const brute = [...arr];
  brute[0] += 3;
  brute[2] -= 2;
  brute[4] += 7;
  brute[1] += 1;

  for (let i = 1; i <= bit.n; i++) {
    const expected = naivePrefixSum(brute, i);
    const actual = bit.prefixSum(i);
    assert.strictEqual(actual, expected, `prefixSum after multiple updates(${i}) mismatch`);
  }

  // Range sums should also match
  assert.strictEqual(bit.rangeSum(1, 5), brute.slice(0, 5).reduce((a, b) => a + b, 0));
  assert.strictEqual(bit.rangeSum(2, 4), brute.slice(1, 4).reduce((a, b) => a + b, 0));
  assert.strictEqual(bit.rangeSum(3, 5), brute.slice(2, 5).reduce((a, b) => a + b, 0));
});

test('FitnessCrossfitProFenwickTree update with out-of-bounds index is handled', () => {
  const arr = [1, 2, 3];
  const bit = new FitnessCrossfitProFenwickTree();
  bit.build(arr);

  // Should not throw, should silently ignore or handle gracefully
  bit.update(0, 5);  // index < 1
  bit.update(100, 5); // index > n

  // Prefix sums should remain unchanged
  assert.strictEqual(bit.prefixSum(1), 1);
  assert.strictEqual(bit.prefixSum(3), 6);
});

test('FitnessCrossfitProFenwickTree empty array handling', () => {
  const bit = new FitnessCrossfitProFenwickTree();
  bit.build([]);
  assert.strictEqual(bit.n, 0);
  assert.strictEqual(bit.bit.length, 1); // [0] only, since we allocate bit = new Array(n+1)

  assert.strictEqual(bit.prefixSum(1), 0);
  assert.strictEqual(bit.prefixSum(0), 0);
  assert.strictEqual(bit.rangeSum(1, 1), 0);
});