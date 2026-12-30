import test from 'node:test';
import assert from 'node:assert/strict';
import { FitnessCrossfitProRollbackDsu } from './union-find-rollback.js';

test('connected component merging and redundant union idempotency', () => {
  const dsu = new FitnessCrossfitProRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.getComponentCount(), 5);
});

test('multi-step rollback restoration', () => {
  const dsu = new FitnessCrossfitProRollbackDsu(5);
  dsu.union(0, 1);
  const cp1 = dsu.snapshot();
  dsu.union(1, 2);
  dsu.union(3, 4);
  assert.equal(dsu.getComponentCount(), 2);
  dsu.rollback(cp1);
  assert.equal(dsu.getComponentCount(), 4);
  assert.notEqual(dsu.find(0), dsu.find(2));
  assert.equal(dsu.find(0), dsu.find(1));
});
