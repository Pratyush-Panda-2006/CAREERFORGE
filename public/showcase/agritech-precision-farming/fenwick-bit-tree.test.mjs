import test from 'node:test';
import assert from 'node:assert/strict';
import { AgritechPrecisionFarmingFenwickTree } from './fenwick-bit-tree.js';

test('AgritechPrecisionFarmingFenwickTree matches naive prefix/range sums across sequential point updates', () => {
  const arr = [4, 7, -2, 10, 5, 1, 8];
  const fw = new AgritechPrecisionFarmingFenwickTree(arr);
  assert.equal(fw.prefixSum(3), 19);
  assert.equal(fw.rangeSum(1, 5), 21);

  fw.update(2, 6);
  arr[2] += 6;
  assert.equal(fw.rangeSum(0, 6), arr.reduce((a, b) => a + b, 0));
  assert.equal(fw.rangeSum(2, 4), arr[2] + arr[3] + arr[4]);
});
