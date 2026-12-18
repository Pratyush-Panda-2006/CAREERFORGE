import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelFenwickTree } from './fenwick-bit-tree.js';

test('CybersecuritySentinelFenwickTree matches naive prefix and range sums across sequential point updates', () => {
  const arr = [3, 2, -1, 6, 5, 4, -3, 3];
  const naive = [...arr];
  const bit = new CybersecuritySentinelFenwickTree();
  bit.build(arr);

  const checkAll = () => {
    for (let l = 1; l <= naive.length; l++) {
      for (let r = l; r <= naive.length; r++) {
        let expected = 0;
        for (let k = l - 1; k < r; k++) expected += naive[k];
        assert.equal(bit.rangeSum(l, r), expected);
      }
    }
  };

  checkAll();
  bit.update(3, 5);
  naive[2] += 5;
  bit.update(7, -2);
  naive[6] -= 2;
  checkAll();
});

test('CybersecuritySentinelFenwickTree enforces 1-based bounds', () => {
  const bit = new CybersecuritySentinelFenwickTree();
  bit.build([1, 2, 3]);
  assert.equal(bit.prefixSum(0), 0);
  assert.throws(() => bit.update(0, 1), RangeError);
  assert.throws(() => bit.update(4, 1), RangeError);
});
