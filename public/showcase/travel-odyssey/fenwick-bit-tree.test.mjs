import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyFenwickTree } from './fenwick-bit-tree.js';

// ---- Test 1: 1-based indexing invariants ----
test('TravelOdysseyFenwickTree uses 1-based indexing internally', () => {
  const arr = [1, 2, 3, 4, 5];
  const bit = new TravelOdysseyFenwickTree(); bit.build(arr);

  // After build, prefixSum(i) should match sum of arr[0..i-1] (0-based) for 1-based i
  // i.e. prefixSum(1) = arr[0], prefixSum(2) = arr[0]+arr[1], etc.
  for (let i = 1; i <= arr.length; i++) {
    const ps = bit.prefixSum(i);
    const expected = arr.slice(0, i).reduce((a, b) => a + b, 0);
    assert.equal(ps, expected, `prefixSum(${i}) should be ${expected}, got ${ps}`);
  }
});

// ---- Test 2: Point update preserves invariants ----
test('TravelOdysseyFenwickTree point update updates prefix sums correctly', () => {
  const arr = [1, 2, 3, 4, 5];
  const bit = new TravelOdysseyFenwickTree(); bit.build(arr);

  // Update index 3 (1-based) by delta +10 -> arr[2] becomes 13
  bit.update(3, 10);

  // Verify all prefix sums
  assert.equal(bit.prefixSum(1), 1, 'prefixSum(1) should be 1');
  assert.equal(bit.prefixSum(2), 3, 'prefixSum(2) should be 1+2=3');
  assert.equal(bit.prefixSum(3), 16, 'prefixSum(3) should be 1+2+13=16');
  assert.equal(bit.prefixSum(4), 20, 'prefixSum(4) should be 1+2+13+4=20');
  assert.equal(bit.prefixSum(5), 25, 'prefixSum(5) should be 1+2+13+4+5=25');
});

// ---- Test 3: Range sum queries ----
test('TravelOdysseyFenwickTree rangeSum matches naive computation', () => {
  const arr = [5, 2, 6, 1, 8, 3];
  const bit = new TravelOdysseyFenwickTree(); bit.build(arr);

  // Test various ranges
  for (let l = 1; l <= arr.length; l++) {
    for (let r = l; r <= arr.length; r++) {
      const naiveSum = arr.slice(l - 1, r).reduce((a, b) => a + b, 0);
      const bitSum = bit.rangeSum(l, r);
      assert.equal(bitSum, naiveSum, `rangeSum([${l}, ${r}]) should be ${naiveSum}, got ${bitSum}`);
    }
  }
});

// ---- Test 4: Multiple sequential point updates ----
test('TravelOdysseyFenwickTree sequential point updates parity against naive array', () => {
  const original = [3, 1, 4, 1, 5, 9, 2, 6];
  const bit = new TravelOdysseyFenwickTree(); bit.build(original);
  const brute = [...original]; // copy for naive tracking

  // Apply a sequence of point updates
  const updates = [
    [1, 10],   // add 10 to index 1
    [3, -5],   // add -5 to index 3
    [5, 7],    // add 7 to index 5
    [2, 3],    // add 3 to index 2
    [8, -2]    // add -2 to index 8
  ];

  for (const [idx, delta] of updates) {
    bit.update(idx, delta);
    // Update naive brute array
    brute[idx - 1] += delta;
  }

  // Verify all prefix sums match naive
  for (let i = 1; i <= brute.length; i++) {
    const psBit = bit.prefixSum(i);
    const bruteSum = brute.slice(0, i).reduce((a, b) => a + b, 0);
    assert.equal(psBit, bruteSum, `prefixSum(${i}) bit=${psBit} brute=${bruteSum} should match after sequential updates`);
  }
});

// ---- Test 5: Range sum after sequential updates ----
test('TravelOdysseyFenwickTree rangeSum after sequential updates matches naive', () => {
  const original = [5, 2, 6, 1, 8, 3];
  const bit = new TravelOdysseyFenwickTree(); bit.build(original);
  const brute = [...original];

  const updates = [
    [1, -2], // add -2 to index 1
    [4, 5],  // add 5 to index 4
    [6, 1]   // add 1 to index 6
  ];

  for (const [idx, delta] of updates) {
    bit.update(idx, delta);
    brute[idx - 1] += delta;
  }

  // Test all ranges after updates
  for (let l = 1; l <= brute.length; l++) {
    for (let r = l; r <= brute.length; r++) {
      const naiveSum = brute.slice(l - 1, r).reduce((a, b) => a + b, 0);
      const bitSum = bit.rangeSum(l, r);
      assert.equal(bitSum, naiveSum, `rangeSum([${l}, ${r}]) after updates should be ${naiveSum}, got ${bitSum}`);
    }
  }
});

// ---- Test 6: Edge cases - single element, empty array ----
test('TravelOdysseyFenwickTree handles edge cases', () => {
  // Single element
  const bit1 = new TravelOdysseyFenwickTree(); bit1.build([42]);
  assert.equal(bit1.prefixSum(1), 42, 'single element prefixSum(1) should be 42');
  assert.equal(bit1.rangeSum(1, 1), 42, 'single element rangeSum(1,1) should be 42');
  bit1.update(1, 5);
  assert.equal(bit1.prefixSum(1), 47, 'after update, prefixSum(1) should be 47');

  // Empty array
  const bit2 = new TravelOdysseyFenwickTree(); bit2.build([]);
  assert.equal(bit2.size(), 0, 'empty BIT size should be 0');
  assert.equal(bit2.prefixSum(1), 0, 'empty BIT prefixSum(1) should return 0');
  assert.equal(bit2.rangeSum(1, 0), 0, 'empty BIT rangeSum with l>r should return 0');
});