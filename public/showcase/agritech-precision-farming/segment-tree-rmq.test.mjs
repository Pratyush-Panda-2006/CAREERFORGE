import test from 'node:test';
import assert from 'node:assert/strict';
import { AgritechPrecisionFarmingSegmentTree } from './segment-tree-rmq.js';

test('AgritechPrecisionFarmingSegmentTree matches brute-force array across lazy range updates, sum, and min queries', () => {
  const arr = [5, 2, 8, 1, 9, 4];
  const st = new AgritechPrecisionFarmingSegmentTree(arr);
  assert.equal(st.querySum(0, 5), 29);
  assert.equal(st.queryMin(1, 4), 1);

  st.rangeUpdate(1, 4, 3);
  for (let i = 1; i <= 4; i += 1) arr[i] += 3;
  assert.equal(st.querySum(0, 5), arr.reduce((a, b) => a + b, 0));
  assert.equal(st.queryMin(1, 4), Math.min(...arr.slice(1, 5)));
});
