import test from 'node:test';
import assert from 'node:assert/strict';
import { LuxuryRealmsRollbackDsu } from './union-find-rollback.js';

test('initializes isolated singleton components accurately', () => {
  const dsu = new LuxuryRealmsRollbackDsu(6);

  assert.equal(dsu.getComponentCount(), 6);
  for (let i = 0; i < 6; i += 1) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getParent(i), i);
    assert.equal(dsu.getRank(i), 0);
    assert.equal(dsu.getComponentSize(i), 1);
    assert.equal(dsu.getDepth(i), 0);
  }
  assert.deepEqual(dsu.getComponents(), [[0], [1], [2], [3], [4], [5]]);
});

test('merges connected components using union-by-rank and tracks sizes', () => {
  const dsu = new LuxuryRealmsRollbackDsu(6);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getParent(1), 0);
  assert.equal(dsu.getComponentSize(1), 2);

  // Merge single node into rank-1 root -> rank-1 root stays leader, rank unchanged
  assert.equal(dsu.union(2, 0), true);
  assert.equal(dsu.getParent(2), 0);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getComponentSize(2), 3);
  assert.equal(dsu.getComponentCount(), 4);

  // Merge another rank-1 tree (3,4) into rank-1 tree (0) -> rank increments to 2
  assert.equal(dsu.union(3, 4), true);
  assert.equal(dsu.union(0, 3), true);
  assert.equal(dsu.getParent(3), 0);
  assert.equal(dsu.getRank(0), 2);
  assert.equal(dsu.getComponentSize(4), 5);
  assert.equal(dsu.getComponentCount(), 2);
  assert.equal(dsu.connected(2, 4), true);
  assert.equal(dsu.connected(4, 5), false);
});

test('handles self-loop and redundant union idempotently without mutating history', () => {
  const dsu = new LuxuryRealmsRollbackDsu(5);

  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getState().historyDepth, 0);
  assert.equal(dsu.getState().redundantUnions, 1);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(1, 2), true);
  const before = dsu.getState();

  assert.equal(dsu.union(0, 2), false);
  assert.equal(dsu.union(2, 0), false);
  assert.equal(dsu.union(1, 1), false);

  const after = dsu.getState();
  assert.deepEqual(after.parent, before.parent);
  assert.deepEqual(after.rank, before.rank);
  assert.deepEqual(after.size, before.size);
  assert.equal(after.componentCount, before.componentCount);
  assert.equal(after.historyDepth, before.historyDepth);
  assert.equal(after.redundantUnions, before.redundantUnions + 3);
});

test('does not apply path compression during find so tree pointers remain reversible', () => {
  const dsu = new LuxuryRealmsRollbackDsu(4);

  dsu.union(0, 1); // 1 -> 0 (rank 1)
  dsu.union(2, 3); // 3 -> 2 (rank 1)
  dsu.union(0, 2); // 2 -> 0 (rank 2), so path 3 -> 2 -> 0 has depth 2

  assert.equal(dsu.getParent(3), 2);
  assert.deepEqual(dsu.findWithPath(3), { root: 0, path: [3, 2, 0], depth: 2 });
  // Calling find(3) must not flatten parent[3]
  assert.equal(dsu.find(3), 0);
  assert.equal(dsu.getParent(3), 2);
});

test('restores exact multi-step state across nested rollback checkpoints', () => {
  const dsu = new LuxuryRealmsRollbackDsu(8);
  const cp0 = dsu.snapshot('initial');
  const snap0 = dsu.getState();

  dsu.union(0, 1);
  dsu.union(2, 3);
  const cp1 = dsu.snapshot('two-pairs');
  const snap1 = dsu.getState();

  dsu.union(0, 2);
  dsu.union(4, 5);
  const cp2 = dsu.snapshot('mid-merges');
  const snap2 = dsu.getState();

  dsu.union(6, 7);
  dsu.union(0, 4);
  dsu.union(0, 6);
  assert.equal(dsu.getComponentCount(), 1);

  // Roll back to cp2
  assert.equal(dsu.rollback(cp2), 3);
  assert.deepEqual(dsu.parent, snap2.parent);
  assert.deepEqual(dsu.rank, snap2.rank);
  assert.deepEqual(dsu.size, snap2.size);
  assert.equal(dsu.getComponentCount(), snap2.componentCount);
  assert.equal(dsu.connected(0, 6), false);
  assert.equal(dsu.connected(0, 2), true);

  // Roll back to cp1
  assert.equal(dsu.rollback(cp1), 2);
  assert.deepEqual(dsu.parent, snap1.parent);
  assert.deepEqual(dsu.rank, snap1.rank);
  assert.deepEqual(dsu.size, snap1.size);
  assert.equal(dsu.getComponentCount(), snap1.componentCount);
  assert.equal(dsu.connected(0, 2), false);

  // Branch differently after rollback, then roll back to cp1 again
  assert.equal(dsu.union(1, 5), true);
  assert.equal(dsu.connected(0, 5), true);
  assert.equal(dsu.rollback(cp1), 1);
  assert.equal(dsu.connected(0, 5), false);
  assert.deepEqual(dsu.parent, snap1.parent);

  // Roll back all the way to initial checkpoint
  assert.equal(dsu.rollback(cp0), 2);
  assert.deepEqual(dsu.parent, snap0.parent);
  assert.deepEqual(dsu.rank, snap0.rank);
  assert.deepEqual(dsu.size, snap0.size);
  assert.equal(dsu.getComponentCount(), 8);
});

test('supports single-step undo and default rollback to latest checkpoint', () => {
  const dsu = new LuxuryRealmsRollbackDsu(5);
  assert.equal(dsu.undo(), null);

  dsu.union(0, 1);
  dsu.snapshot('after-first');
  dsu.union(1, 2);
  dsu.union(3, 4);

  const undone = dsu.undo();
  assert.equal(undone.follower, 4);
  assert.equal(dsu.getComponentCount(), 3);
  assert.equal(dsu.connected(3, 4), false);

  // Default rollback() restores to latest saved checkpoint ('after-first')
  assert.equal(dsu.rollback(), 1);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(1, 2), false);
});

test('maintains O(log n) worst-case tree height under union-by-rank', () => {
  const n = 64;
  const dsu = new LuxuryRealmsRollbackDsu(n);

  // Sequential unions would produce height 63 without union-by-rank
  for (let i = 0; i < n - 1; i += 1) {
    dsu.union(i, i + 1);
  }
  assert.equal(dsu.getComponentCount(), 1);
  assert.ok(dsu.getMaxHeight() <= Math.floor(Math.log2(n)));

  // Balanced pairwise merges hit exact log2(n) bound without exceeding it
  const balanced = new LuxuryRealmsRollbackDsu(n);
  for (let step = 1; step < n; step *= 2) {
    for (let i = 0; i < n; i += step * 2) {
      balanced.union(i, i + step);
    }
  }
  assert.equal(balanced.getComponentCount(), 1);
  assert.equal(balanced.getMaxHeight(), Math.floor(Math.log2(n)));
});

test('supports union-by-size strategy with rollback restoration', () => {
  const dsu = new LuxuryRealmsRollbackDsu(5, { strategy: 'size' });
  dsu.union(0, 1);
  dsu.union(0, 2); // component {0,1,2} size 3
  const cp = dsu.snapshot('size-3');

  dsu.union(3, 4); // component {3,4} size 2
  dsu.union(3, 0); // smaller component (root 3, size 2) must attach under root 0 (size 3)
  assert.equal(dsu.getParent(3), 0);
  assert.equal(dsu.getComponentSize(3), 5);

  assert.equal(dsu.rollback(cp), 2);
  assert.equal(dsu.getParent(3), 3);
  assert.equal(dsu.getComponentSize(0), 3);
  assert.equal(dsu.getComponentSize(3), 1);
  assert.equal(dsu.getComponentCount(), 3);
});

test('validates constructor arguments, node indices, and checkpoint bounds', () => {
  assert.throws(() => new LuxuryRealmsRollbackDsu(-1), RangeError);
  assert.throws(() => new LuxuryRealmsRollbackDsu(2.5), RangeError);
  assert.throws(() => new LuxuryRealmsRollbackDsu(4, { strategy: 'invalid' }), TypeError);

  const dsu = new LuxuryRealmsRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.union(0, 9), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(1), RangeError);
  assert.throws(() => dsu.rollback(0.5), RangeError);

  // Empty DSU edge case
  const empty = new LuxuryRealmsRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getMaxHeight(), 0);
  assert.deepEqual(empty.getComponents(), []);
});
