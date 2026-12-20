import test from 'node:test';
import assert from 'node:assert/strict';
import { StreamingCinemaHubFenwickTree } from './fenwick-bit-tree.js';

// ---- Helper: naive prefix sum for parity check ----
function naivePrefixSum(arr, index) {
  // 1-based index, naive O(n) sum
  let s = 0;
  for (let i = 1; i <= index; i++) s += arr[i - 1];
  return s;
}

function naiveRangeSum(arr, l, r) {
  let s = 0;
  for (let i = l - 1; i < r; i++) s += arr[i];
  return s;
}

test('FenwickTree: build preserves array length and 1-based invariants', () => {
  const arr = [3, 1, 4, 1, 5, 9, 2, 6];
  const bit = new StreamingCinemaHubFenwickTree();
  bit.build(arr);
  assert.strictEqual(bit.n, arr.length);
  // prefix sums must match naive
  for (let i = 1; i <= arr.length; i++) {
    assert.strictEqual(bit.prefixSum(i), naivePrefixSum(arr, i));
  }
});

test('FenwickTree: point update then prefix sum parity', () => {
  const arr = [2, 4, 6, 8, 10];
  const bit = new StreamingCinemaHubFenwickTree();
  bit.build(arr);

  // Apply several point updates
  bit.update(1, 3); // add 3 to index 1
  bit.update(3, 5); // add 5 to index 3
  bit.update(5, -2); // add -2 to index 5

  // Verify prefix sums match naive
  for (let i = 1; i <= arr.length; i++) {
    const expected = naivePrefixSum(arr, i) + // original prefix
      (i >= 1 ? 3 : 0) + // update at idx 1
      (i >= 3 ? 5 : 0) + // update at idx 3
      (i >= 5 ? -2 : 0); // update at idx 5
    assert.strictEqual(bit.prefixSum(i), expected);
  }
});

test('FenwickTree: range sum matches naive across many intervals', () => {
  const arr = [5, 3, 7, 1, 9, 2, 6, 8];
  const bit = new StreamingCinemaHubFenwickTree();
  bit.build(arr);

  for (let l = 1; l <= arr.length; l++) {
    for (let r = l; r <= arr.length; r++) {
      const expected = naiveRangeSum(arr, l, r);
      const actual = bit.rangeSum(l, r);
      assert.strictEqual(actual, expected, `rangeSum(${l}, ${r}) mismatch`);
    }
  }
});

test('FenwickTree: update at boundary indices', () => {
  const arr = [10, 20, 30];
  const bit = new StreamingCinemaHubFenwickTree();
  bit.build(arr);

  // Update first element
  bit.update(1, 100);
  assert.strictEqual(bit.prefixSum(1), 110);
  assert.strictEqual(bit.prefixSum(3), 160);

  // Update last element
  bit.update(3, 50);
  assert.strictEqual(bit.prefixSum(3), 210);

  // Update middle element
  bit.update(2, -30);
  // underlying array becomes [110, -10, 80]; prefixSum(2) = 110 + (-10) = 100
  assert.strictEqual(bit.prefixSum(2), 100);
  assert.strictEqual(bit.prefixSum(3), 180);
});

test('FenwickTree: range sum with l > r returns 0 and boundary handling', () => {
  const arr = [1, 2, 3];
  const bit = new StreamingCinemaHubFenwickTree();
  bit.build(arr);

  // l > r should return 0
  assert.strictEqual(bit.rangeSum(5, 3), 0);
  assert.strictEqual(bit.rangeSum(1, 0), 0);

  // l < 1 clamped to 1
  assert.strictEqual(bit.rangeSum(0, 3), bit.rangeSum(1, 3));

  // r > n clamped to n
  assert.strictEqual(bit.rangeSum(1, 10), bit.rangeSum(1, 3));
});