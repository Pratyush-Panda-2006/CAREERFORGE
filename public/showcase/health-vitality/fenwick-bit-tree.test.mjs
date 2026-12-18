import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityFenwickTree } from './fenwick-bit-tree.js';

test('HealthVitalityFenwickTree 1-based indexing invariants & parity with naive prefix sums', () => {
  const arr = [5, 2, 7, 1, 9, 3, 6, 4];
  const bit = new HealthVitalityFenwickTree();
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

test('HealthVitalityFenwickTree sequential point updates and rangeSum accuracy', () => {
  const arr = [10, 20, 30, 40, 50];
  const bit = new HealthVitalityFenwickTree();
  bit.build(arr);

  bit.update(2, 5);   // [10, 25, 30, 40, 50]
  bit.update(4, -10); // [10, 25, 30, 30, 50]

  assert.equal(bit.rangeSum(1, 5).sum, 145);
  assert.equal(bit.rangeSum(2, 4).sum, 85);
  assert.equal(bit.rangeSum(3, 3).sum, 30);
});
