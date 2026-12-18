import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadFenwickTree } from './fenwick-bit-tree.js';
test('SaasLaunchpadFenwickTree prefix & range sums', () => {
  const bit = new SaasLaunchpadFenwickTree(); bit.build([3,2,-1,6,5]);
  assert.equal(bit.rangeSum(2,4), 7); bit.update(3, 5); assert.equal(bit.rangeSum(2,4), 12);
});
