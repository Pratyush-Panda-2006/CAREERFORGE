import test from 'node:test';
import assert from 'node:assert/strict';
import { AutomotiveHypercarRollbackDsu } from './union-find-rollback.js';

test('AutomotiveHypercarRollbackDsu merges components, handles redundant unions, and rolls back snapshots', () => {
  const dsu = new AutomotiveHypercarRollbackDsu(5);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.getComponentCount(), 4);
  const snap = dsu.snapshot();
  dsu.union(1, 2);
  dsu.union(3, 4);
  assert.equal(dsu.getComponentCount(), 2);
  dsu.rollback(snap);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.find(0), dsu.find(1));
  assert.notEqual(dsu.find(1), dsu.find(2));
});
