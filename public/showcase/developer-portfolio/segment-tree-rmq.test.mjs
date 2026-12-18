import test from 'node:test';
import assert from 'node:assert/strict';
import { DeveloperPortfolioSegmentTree } from './segment-tree-rmq.js';
test('DeveloperPortfolioSegmentTree lazy updates', () => {
  const st = new DeveloperPortfolioSegmentTree([5,2,6,1,8,3]); st.rangeUpdate(1,4,3);
  assert.equal(st.querySum(1,4), 29); assert.equal(st.queryMin(1,4), 4);
});
