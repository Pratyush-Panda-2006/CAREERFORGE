import assert from 'node:assert/strict';
import { WeatherRadarAtlasFenwickTree } from './fenwick-bit-tree.js';
import { test } from 'node:test';

function naivePrefixSum(arr, k) {
  let s = 0;
  for (let i = 0; i < k; i += 1) {
    s += arr[i];
  }
  return s;
}

function naiveRangeSum(arr, l, r) {
  let s = 0;
  for (let i = l - 1; i < r; i += 1) {
    s += arr[i];
  }
  return s;
}

// Test 1: 1-based indexing invariants - build and prefixSum
test('1-based indexing invariants - build and prefixSum', () => {
  const arr = [1, 2, 3, 4, 5];
  const bit = new WeatherRadarAtlasFenwickTree();
  bit.build(arr);

  // prefixSum(1) should equal arr[0]
  assert.equal(bit.prefixSum(1), 1);
  // prefixSum(2) should equal arr[0] + arr[1]
  assert.equal(bit.prefixSum(2), 3);
  // prefixSum(5) should equal sum of all
  assert.equal(bit.prefixSum(5), 15);
  // prefixSum(0) should be 0 (empty prefix)
  assert.equal(bit.prefixSum(0), 0);
});

// Test 2: sequential point updates
test('sequential point updates', () => {
  const arr = [1, 2, 3, 4, 5];
  const bit = new WeatherRadarAtlasFenwickTree();
  bit.build(arr);

  // Update index 3 (1-based) by delta 10 → arr[2] becomes 13
  bit.update(3, 10);
  // prefixSum(3) = arr[0] + arr[1] + arr[2] = 1 + 2 + 13 = 16
  assert.equal(bit.prefixSum(3), 16);
  // prefixSum(5) = 1 + 2 + 13 + 4 + 5 = 25
  assert.equal(bit.prefixSum(5), 25);

  // Update index 1 by delta -5 → arr[0] becomes -4
  bit.update(1, -5);
  // prefixSum(1) = -4
  assert.equal(bit.prefixSum(1), -4);
  // prefixSum(5) = -4 + 2 + 13 + 4 + 5 = 20
  assert.equal(bit.prefixSum(5), 20);
});

// Test 3: rangeSum queries
test('rangeSum queries', () => {
  const arr = [3, 1, 4, 1, 5, 9, 2, 6];
  const bit = new WeatherRadarAtlasFenwickTree();
  bit.build(arr);

  // rangeSum(1, 1) = arr[0] = 3
  assert.equal(bit.rangeSum(1, 1), 3);
  // rangeSum(2, 4) = arr[1] + arr[2] + arr[3] = 1 + 4 + 1 = 6
  assert.equal(bit.rangeSum(2, 4), 6);
  // rangeSum(4, 7) = arr[3] + arr[4] + arr[5] + arr[6] = 1 + 5 + 9 + 2 = 17
  assert.equal(bit.rangeSum(4, 7), 17);
  // rangeSum(1, 8) = total sum = 3+1+4+1+5+9+2+6 = 31
  assert.equal(bit.rangeSum(1, 8), 31);
  // rangeSum(5, 5) = arr[4] = 5
  assert.equal(bit.rangeSum(5, 5), 5);
});

// Test 4: parity against naive prefix sums
test('parity against naive prefix sums', () => {
  for (let trial = 0; trial < 20; trial += 1) {
    const n = 1 + Math.floor(Math.random() * 50); // 1..50
    const arr = Array.from({ length: n }, () => Math.floor(Math.random() * 20) - 5); // -5..14
    const bit = new WeatherRadarAtlasFenwickTree();
    bit.build(arr);

    // Test all prefix sums
    for (let k = 1; k <= n; k += 1) {
      const fs = bit.prefixSum(k);
      const ns = naivePrefixSum(arr, k);
      assert.strictEqual(fs, ns, `Trial ${trial}: prefixSum(${k}) mismatch`);
    }

    // Test all range sums
    for (let l = 1; l <= n; l += 1) {
      for (let r = l; r <= n; r += 1) {
        const fs = bit.rangeSum(l, r);
        const ns = naiveRangeSum(arr, l, r);
        assert.strictEqual(fs, ns, `Trial ${trial}: rangeSum([${l},${r}]) mismatch`);
      }
    }
  }
});

// Test 5: update preserves parity
test('update preserves parity', () => {
  const arr = [2, 7, 1, 3, 9];
  const bit = new WeatherRadarAtlasFenwickTree();
  bit.build(arr);

  // Apply update: add 5 to position 3 (1-based)
  bit.update(3, 5);
  // rangeSum(2, 4) should be naiveRangeSum(arr, 2, 4) + 5 = (7+1+3) + 5 = 16
  assert.equal(bit.rangeSum(2, 4), 16);
});