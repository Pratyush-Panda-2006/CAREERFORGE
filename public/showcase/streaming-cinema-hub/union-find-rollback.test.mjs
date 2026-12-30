import test from 'node:test';
import assert from 'node:assert/strict';
import { StreamingCinemaHubRollbackDsu } from './union-find-rollback.js';

test('initializes n disjoint singleton components with zero height', () => {
  const dsu = new StreamingCinemaHubRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getMaxHeight(), 0);
  assert.equal(dsu.getHistoryLength(), 0);
  for (let i = 0; i < 6; i += 1) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.parent[i], i);
    assert.equal(dsu.rank[i], 0);
    assert.equal(dsu.size[i], 1);
  }
});

test('supports n=0 and defaults to 12 nodes', () => {
  const empty = new StreamingCinemaHubRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getMaxHeight(), 0);

  const defaultDsu = new StreamingCinemaHubRollbackDsu();
  assert.equal(defaultDsu.n, 12);
  assert.equal(defaultDsu.getComponentCount(), 12);
});

test('validates constructor, node indices, and rollback targets with RangeError', () => {
  assert.throws(() => new StreamingCinemaHubRollbackDsu(-1), RangeError);
  assert.throws(() => new StreamingCinemaHubRollbackDsu(2.5), RangeError);

  const dsu = new StreamingCinemaHubRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.find(1.2), RangeError);
  assert.throws(() => dsu.union(0, 99), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(1), RangeError);
  assert.throws(() => dsu.rollback(0.5), RangeError);
});

test('connected component merging and self-loop/redundant union idempotency', () => {
  const dsu = new StreamingCinemaHubRollbackDsu(6);
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistoryLength(), 1);

  // Redundant unions and self-loops must not mutate history, rank, size, or count
  const parentBefore = [...dsu.parent];
  const rankBefore = [...dsu.rank];
  const sizeBefore = [...dsu.size];

  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.union(0, 0), false);

  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistoryLength(), 1);
  assert.deepEqual(dsu.parent, parentBefore);
  assert.deepEqual(dsu.rank, rankBefore);
  assert.deepEqual(dsu.size, sizeBefore);
});

test('enforces union-by-rank and keeps height within floor(log2(n)) without path compression', () => {
  const dsu = new StreamingCinemaHubRollbackDsu(32);

  // Build 4 rank-2 trees (4 nodes each -> height 2)
  for (let base = 0; base < 16; base += 4) {
    assert.equal(dsu.union(base, base + 1), true); // rank 1
    assert.equal(dsu.union(base + 2, base + 3), true); // rank 1
    assert.equal(dsu.union(base, base + 2), true); // equal rank 1+1 -> rank 2
    assert.equal(dsu.rank[dsu.find(base)], 2);
    assert.equal(dsu.getComponentSize(base), 4);
  }

  // Merge rank-0 node 16 into rank-2 tree at 0: rank must remain 2
  const root0 = dsu.find(0);
  const rankBefore = dsu.rank[root0];
  assert.equal(dsu.union(16, 3), true);
  assert.equal(dsu.find(16), root0);
  assert.equal(dsu.rank[root0], rankBefore);
  assert.equal(dsu.getComponentSize(16), 5);

  // find() must NOT compress path from node 3 (depth 2) directly to root 0
  const parentOf3BeforeFind = dsu.parent[3];
  assert.notEqual(parentOf3BeforeFind, root0);
  assert.equal(dsu.find(3), root0);
  assert.equal(dsu.parent[3], parentOf3BeforeFind);

  // Merge remaining nodes sequentially across roots and verify log2 bound holds
  for (let i = 1; i < 32; i += 1) {
    dsu.union(i - 1, i);
  }
  assert.equal(dsu.getComponentCount(), 1);
  assert.ok(dsu.getMaxHeight() <= Math.floor(Math.log2(32)));
});

test('multi-step rollback restoration restores parent, rank, size, and connectivity', () => {
  const dsu = new StreamingCinemaHubRollbackDsu(8);
  dsu.union(0, 1); // root 0: rank 1, size 2
  const cp1 = dsu.snapshot('after-pair-1');
  const snap1Parent = [...dsu.parent];
  const snap1Rank = [...dsu.rank];
  const snap1Size = [...dsu.size];

  dsu.union(2, 3); // root 2: rank 1, size 2
  dsu.union(0, 2); // equal rank -> root 0: rank 2, size 4
  const cp2 = dsu.snapshot('after-quad');
  const snap2Parent = [...dsu.parent];
  const snap2Rank = [...dsu.rank];
  const snap2Size = [...dsu.size];

  dsu.union(4, 5);
  dsu.union(6, 7);
  dsu.union(4, 6);
  dsu.union(0, 4); // equal rank -> root 0: rank 3, size 8
  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.rank[0], 3);

  // Roll back to cp2
  assert.equal(dsu.rollback(cp2), 5);
  assert.deepEqual(dsu.parent, snap2Parent);
  assert.deepEqual(dsu.rank, snap2Rank);
  assert.deepEqual(dsu.size, snap2Size);
  assert.equal(dsu.connected(0, 3), true);
  assert.equal(dsu.connected(0, 4), false);

  // Roll back to cp1
  assert.equal(dsu.rollback(cp1), 7);
  assert.deepEqual(dsu.parent, snap1Parent);
  assert.deepEqual(dsu.rank, snap1Rank);
  assert.deepEqual(dsu.size, snap1Size);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.connected(2, 3), false);
});

test('implicit LIFO rollback() pops checkpoints sequentially and falls back to 0', () => {
  const dsu = new StreamingCinemaHubRollbackDsu(6);
  dsu.union(0, 1);
  dsu.snapshot('cp1');
  dsu.union(1, 2);
  dsu.snapshot('cp2');
  dsu.union(3, 4);
  dsu.union(4, 5);
  assert.equal(dsu.getComponentCount(), 2);

  assert.equal(dsu.rollback(), 4); // restores cp2
  assert.equal(dsu.connected(0, 2), true);
  assert.equal(dsu.connected(3, 4), false);

  assert.equal(dsu.rollback(), 5); // restores cp1
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(0, 2), false);

  assert.equal(dsu.rollback(), 6); // no checkpoints left -> depth 0
  assert.equal(dsu.connected(0, 1), false);
  assert.equal(dsu.getHistoryLength(), 0);
});

test('supports branching after rollback and reusing an earlier explicit checkpoint', () => {
  const dsu = new StreamingCinemaHubRollbackDsu(5);
  dsu.union(0, 1);
  const cp1 = dsu.snapshot();

  // Branch A
  dsu.union(1, 2);
  dsu.union(2, 3);
  assert.equal(dsu.connected(0, 3), true);

  dsu.rollback(cp1);
  assert.equal(dsu.connected(0, 2), false);

  // Branch B
  dsu.union(3, 4);
  assert.equal(dsu.getComponentCount(), 3);
  assert.equal(dsu.connected(3, 4), true);
  assert.equal(dsu.connected(0, 3), false);

  // Explicitly rolling back to cp1 again remains valid
  dsu.rollback(cp1);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.connected(3, 4), false);
  assert.equal(dsu.connected(0, 1), true);
});

test('handles consecutive duplicate checkpoints and undoStep cleanly', () => {
  const dsu = new StreamingCinemaHubRollbackDsu(4);
  dsu.union(0, 1);
  const cpA = dsu.snapshot('A');
  const cpB = dsu.snapshot('B');
  assert.equal(cpA, cpB);

  dsu.union(2, 3);
  assert.equal(dsu.rollback(), 3); // pops B
  assert.equal(dsu.getCheckpointStack().length, 1);
  assert.equal(dsu.getCheckpointStack()[0].label, 'A');

  dsu.union(2, 3);
  const undone = dsu.undoStep();
  assert.ok(undone);
  assert.equal(undone.nodeA, 2);
  assert.equal(undone.nodeB, 3);
  assert.equal(dsu.getComponentCount(), 3);

  dsu.reset();
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getHistoryLength(), 0);
  assert.equal(dsu.getCheckpointStack().length, 0);
});
