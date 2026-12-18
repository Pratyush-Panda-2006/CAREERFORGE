import test from 'node:test';
import assert from 'node:assert/strict';
import { FintechVaultFenwickTree } from './fenwick-bit-tree.js';

test('1-based indexing invariants and prefix sums', () => {
  const arr = [3, 2, -1, 6, 5, 4, -3, 3];
  const bit = new FintechVaultFenwickTree(arr);
  assert.equal(bit.tree.length, arr.length + 1);
  assert.equal(bit.prefixSum(0), 3);
  assert.equal(bit.prefixSum(3), 10);
  assert.equal(bit.prefixSum(7), 19);
});

test('sequential point updates and parity against naive prefix sums', () => {
  const arr = [1, 4, 2, 8, 5, 7];
  const bit = new FintechVaultFenwickTree(arr);
  bit.update(2, 3);
  arr[2] += 3;
  bit.update(5, -2);
  arr[5] -= 2;

  for (let l = 0; l < arr.length; l++) {
    for (let r = l; r < arr.length; r++) {
      const expected = arr.slice(l, r + 1).reduce((a, b) => a + b, 0);
      assert.equal(bit.rangeSum(l, r), expected);
    }
  }
});
