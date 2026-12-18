import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyFenwickTree } from './fenwick-bit-tree.js';

test('TravelOdysseyFenwickTree 1-based indexing invariants & parity with naive prefix sums', () => {
  const arr = [12, 8, 24, 6, 19, 11, 30, 7];
  const bit = new TravelOdysseyFenwickTree();
  bit.build(arr);

  assert.equal(bit.prefixSum(0).sum, 0);
  let running = 0;
  for (let i = 1; i <= arr.length; i++) {
    running += arr[i - 1];
    assert.equal(bit.prefixSum(i).sum, running);
  }
  assert.throws(() => bit.update(0, 5), /1-based bounds/);
  assert.throws(() => bit.update(9, 5), /1-based bounds/);
});

test('TravelOdysseyFenwickTree sequential point updates and rangeSum accuracy', () => {
  const arr = [100, 200, 300, 400, 500];
  const bit = new TravelOdysseyFenwickTree();
  bit.build(arr);

  bit.update(2, 50);   // [100, 250, 300, 400, 500]
  bit.update(5, -100); // [100, 250, 300, 400, 400]

  assert.equal(bit.rangeSum(1, 5).sum, 1450);
  assert.equal(bit.rangeSum(2, 4).sum, 950);
  assert.equal(bit.rangeSum(4, 4).sum, 400);
});
