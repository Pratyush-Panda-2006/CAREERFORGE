import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioRollbackDsu } from './union-find-rollback.js';

test('initializes singleton components and supports zero-node forest', () => {
  const empty = new AgencyStudioRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getMaxHeight(), 0);
  assert.deepEqual(empty.getForest(), []);
  assert.deepEqual(empty.getComponents(), []);

  const dsu = new AgencyStudioRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getHistoryDepth(), 0);
  assert.equal(dsu.getMaxHeight(), 0);
  for (let i = 0; i < 6; i += 1) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getComponentSize(i), 1);
  }
});

test('merges connected components using union-by-rank and tracks sizes accurately', () => {
  const dsu = new AgencyStudioRollbackDsu(6);

  assert.equal(dsu.union(0, 1), true); // tie (0 vs 0): 1 attaches under 0, rank[0] = 1
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.find(1), 0);
  assert.equal(dsu.rank[0], 1);
  assert.equal(dsu.getComponentSize(1), 2);

  assert.equal(dsu.union(2, 3), true); // tie (0 vs 0): 3 attaches under 2, rank[2] = 1
  assert.equal(dsu.union(4, 2), true); // rank[4]=0 < rank[2]=1: 4 attaches under 2, rank[2] stays 1
  assert.equal(dsu.find(4), 2);
  assert.equal(dsu.rank[2], 1);
  assert.equal(dsu.getComponentSize(4), 3);
  assert.equal(dsu.getComponentCount(), 3);

  assert.equal(dsu.union(0, 4), true); // tie of roots (rank[0]=1, rank[2]=1): 2 under 0, rank[0]=2
  assert.equal(dsu.connected(1, 3), true);
  assert.equal(dsu.connected(1, 5), false);
  assert.equal(dsu.find(3), 0);
  assert.equal(dsu.rank[0], 2);
  assert.equal(dsu.getComponentSize(3), 5);
  assert.equal(dsu.getComponentCount(), 2);
  assert.equal(dsu.getMaxHeight(), 2);
});

test('treats self-loops and redundant unions as idempotent no-ops', () => {
  const dsu = new AgencyStudioRollbackDsu(5);

  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.getHistoryDepth(), 0);
  assert.equal(dsu.getComponentCount(), 5);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(1, 2), true);
  assert.equal(dsu.getHistoryDepth(), 2);
  assert.equal(dsu.getComponentCount(), 3);

  // Direct repeat, reversed repeat, transitive repeat, and self-loop
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(0, 2), false);
  assert.equal(dsu.union(2, 2), false);

  assert.equal(dsu.getHistoryDepth(), 2);
  assert.equal(dsu.getComponentCount(), 3);
  assert.equal(dsu.getComponentSize(2), 3);
  assert.equal(dsu.getState().lastMergedEdge, null);
});

test('restores exact parent, rank, size, and component count across multi-step rollback snapshots', () => {
  const dsu = new AgencyStudioRollbackDsu(8);
  const cp0 = dsu.snapshot('Initial');
  const snap0 = dsu.getState();

  dsu.union(0, 1);
  dsu.union(2, 3);
  const cp1 = dsu.snapshot('Two pairs');
  const snap1 = dsu.getState();

  dsu.union(0, 2); // height becomes 2, rank[0] becomes 2
  dsu.union(4, 5);
  const cp2 = dsu.snapshot('Quad + pair');
  const snap2 = dsu.getState();

  dsu.union(0, 4);
  dsu.union(6, 7);
  dsu.union(0, 6);
  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.getHistoryDepth(), 7);

  // Roll back to checkpoint 2
  assert.equal(dsu.rollback(cp2), 3);
  assert.deepEqual(dsu.getState().parent, snap2.parent);
  assert.deepEqual(dsu.getState().rank, snap2.rank);
  assert.deepEqual(dsu.getState().size, snap2.size);
  assert.equal(dsu.getComponentCount(), snap2.components);
  assert.equal(dsu.connected(0, 5), false);
  assert.equal(dsu.connected(1, 3), true);

  // Idempotent repeat rollback to same checkpoint
  assert.equal(dsu.rollback(cp2), 0);

  // Branch from cp2 with a different merge, then roll back to cp1 and cp0
  assert.equal(dsu.union(5, 6), true);
  assert.equal(dsu.connected(4, 6), true);
  assert.equal(dsu.rollback(cp1), 3);
  assert.deepEqual(dsu.getState().parent, snap1.parent);
  assert.deepEqual(dsu.getState().rank, snap1.rank);
  assert.deepEqual(dsu.getState().size, snap1.size);
  assert.equal(dsu.getComponentCount(), snap1.components);
  assert.equal(dsu.getCheckpoints().length, 2);

  assert.equal(dsu.rollback(cp0), 2);
  assert.deepEqual(dsu.getState().parent, snap0.parent);
  assert.deepEqual(dsu.getState().rank, snap0.rank);
  assert.deepEqual(dsu.getState().size, snap0.size);
  assert.equal(dsu.getComponentCount(), 8);
  assert.equal(dsu.getHistoryDepth(), 0);
});

test('supports default rollback(), checkpoint object token, and single-step undo()', () => {
  const dsu = new AgencyStudioRollbackDsu(5);
  assert.equal(dsu.rollback(), 0);
  assert.equal(dsu.undo(), null);

  dsu.union(0, 1);
  dsu.snapshot('After (0,1)');
  const cpObj = dsu.getCheckpoints()[0];

  dsu.union(1, 2);
  dsu.union(3, 4);
  assert.equal(dsu.getComponentCount(), 2);

  const undone = dsu.undo();
  assert.equal(undone.a, 3);
  assert.equal(undone.b, 4);
  assert.equal(dsu.getComponentCount(), 3);

  assert.equal(dsu.rollback(), 1);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.connected(0, 2), false);

  dsu.union(2, 3);
  assert.equal(dsu.rollback(cpObj), 1);
  assert.equal(dsu.getComponentCount(), 4);
});

test('preserves tree pointers without path compression and keeps height O(log n)', () => {
  const n = 128;
  const dsu = new AgencyStudioRollbackDsu(n);

  // Pairwise merge tournament creates a balanced binomial-style tree of height 7
  for (let stride = 1; stride < n; stride *= 2) {
    for (let i = 0; i < n; i += stride * 2) {
      dsu.union(i, i + stride);
    }
  }

  assert.equal(dsu.getComponentCount(), 1);
  assert.ok(dsu.getMaxHeight() <= Math.floor(Math.log2(n)));

  const beforeParents = dsu.getState().parent;
  const deepNode = n - 1;
  const trace = dsu.findWithTrace(deepNode);
  assert.equal(trace.root, 0);
  assert.ok(trace.steps > 1);
  assert.equal(trace.path[0], deepNode);
  assert.equal(trace.path.at(-1), 0);

  // Confirm zero path compression mutation
  assert.deepEqual(dsu.getState().parent, beforeParents);
});

test('validates bounds, rejects invalid checkpoints, and resets cleanly', () => {
  assert.throws(() => new AgencyStudioRollbackDsu(-1), RangeError);
  assert.throws(() => new AgencyStudioRollbackDsu(3.5), RangeError);

  const dsu = new AgencyStudioRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.union(0, 99), RangeError);

  dsu.union(0, 1);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(2), RangeError);
  assert.throws(() => dsu.rollback('invalid'), RangeError);
  assert.throws(() => dsu.rollback(1.5), RangeError);

  dsu.snapshot('Before reset');
  dsu.reset(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getHistoryDepth(), 0);
  assert.equal(dsu.getCheckpoints().length, 0);
  assert.equal(dsu.getComponents().length, 6);
  assert.equal(dsu.getForest().length, 6);
});
