import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelSegmentTree } from './segment-tree-rmq.js';
test('CybersecuritySentinelSegmentTree matches brute-force array across lazy range updates', () => {
  const arr = [5, 2, 6, 1, 8, 3]; const brute = [...arr];
  const st = new CybersecuritySentinelSegmentTree(); st.build(arr);
  st.rangeUpdate(1, 4, 3); for (let i = 1; i <= 4; i++) brute[i] += 3;
  st.rangeUpdate(0, 2, -2); for (let i = 0; i <= 2; i++) brute[i] -= 2;
  for (let l = 0; l < brute.length; l++) {
    for (let r = l; r < brute.length; r++) {
      const slice = brute.slice(l, r + 1);
      assert.equal(st.querySum(l, r), slice.reduce((a, b) => a + b, 0));
      assert.equal(st.queryMin(l, r), Math.min(...slice));
    }
  }
});
