import test from 'node:test';
import assert from 'node:assert/strict';
import { RoboticsAutomataRollbackDsu } from './union-find-rollback.js';

test('connected component merging and self-loop / redundant union idempotency', () => {
  const dsu = new RoboticsAutomataRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.union(0, 0), false);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.history.length, 1);
});

test('union-by-rank updates rank only on equal-rank ties and preserves O(log n) height without path compression', () => {
  const dsu = new RoboticsAutomataRollbackDsu(8, { strategy: 'rank' });
  assert.equal(dsu.union(0, 1), true); // rank[0] becomes 1
  assert.equal(dsu.rank[0], 1);
  assert.equal(dsu.union(2, 3), true); // rank[2] becomes 1
  assert.equal(dsu.union(0, 2), true); // tie: rank[0] becomes 2
  assert.equal(dsu.find(3), 0);
  assert.equal(dsu.rank[0], 2);
  assert.equal(dsu.getComponentSize(3), 4);

  // Merging a singleton into a rank-2 tree must NOT increase rank
  assert.equal(dsu.union(4, 0), true);
  assert.equal(dsu.parent[4], 0);
  assert.equal(dsu.rank[0], 2);
  assert.equal(dsu.getComponentSize(4), 5);

  // Path compression must NOT happen during find()
  assert.equal(dsu.parent[3], 2);
  assert.equal(dsu.find(3), 0);
  assert.equal(dsu.parent[3], 2);
  assert.deepEqual(dsu.getPath(3), [3, 2, 0]);
  assert.ok(dsu.getMaxDepth() <= Math.floor(Math.log2(8)));
});

test('multi-step rollback restoration restores parent, rank, size, and component count exactly', () => {
  const dsu = new RoboticsAutomataRollbackDsu(6);
  const cp0 = dsu.snapshot('origin');
  assert.equal(cp0, 0);

  dsu.union(0, 1);
  const cp1 = dsu.snapshot('after-first-pair');
  dsu.union(2, 3);
  const cp2 = dsu.snapshot('after-second-pair');
  dsu.union(1, 3);
  dsu.union(4, 5);
  dsu.union(0, 4);

  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.rank[0], 2);
  assert.equal(dsu.size[0], 6);

  // Roll back to intermediate checkpoint cp2 (prunes no earlier checkpoints)
  assert.equal(dsu.rollback(cp2), 4);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(2, 3), true);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.connected(4, 5), false);
  assert.equal(dsu.rank[0], 1);
  assert.equal(dsu.size[0], 2);
  assert.equal(dsu.parent[2], 2);
  assert.equal(dsu.parent[4], 4);

  // Roll back to cp1
  assert.equal(dsu.rollback(cp1), 5);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(2, 3), false);
  assert.equal(dsu.rank[2], 0);
  assert.equal(dsu.size[2], 1);

  // Roll back to cp0 (origin, testing falsy checkpoint 0)
  assert.equal(dsu.rollback(cp0), 6);
  assert.deepEqual(dsu.parent, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(dsu.rank, [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(dsu.size, [1, 1, 1, 1, 1, 1]);
  assert.equal(dsu.history.length, 0);
});

test('LIFO rollback() without arguments pops checkpoints in reverse order and prunes future checkpoints on jump', () => {
  const dsu = new RoboticsAutomataRollbackDsu(6);
  dsu.union(0, 1);
  const cp1 = dsu.snapshot('cp1');
  dsu.union(2, 3);
  dsu.snapshot('cp2');
  dsu.union(0, 2);

  assert.equal(dsu.getComponentCount(), 3);
  // Jump directly back to cp1; cp2 must be pruned
  dsu.rollback(cp1);
  assert.equal(dsu.getComponentCount(), 5);
  assert.deepEqual(dsu.checkpoints, [cp1]);

  // Additional branch after rollback works cleanly with LIFO rollback()
  dsu.union(4, 5);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.rollback(), 5);
  assert.equal(dsu.connected(4, 5), false);
  assert.equal(dsu.connected(0, 1), true);
  // Rolling back with empty checkpoint stack restores to 0
  assert.equal(dsu.rollback(), 6);
  assert.equal(dsu.getComponentCount(), 6);
});

test('union-by-size strategy attaches smaller component under larger component and rolls back cleanly', () => {
  const dsu = new RoboticsAutomataRollbackDsu(7, { strategy: 'size' });
  dsu.union(0, 1);
  dsu.union(1, 2);
  const cp = dsu.snapshot();
  assert.equal(dsu.getComponentSize(0), 3);

  dsu.union(3, 4);
  assert.equal(dsu.getComponentSize(3), 2);
  // Larger tree (size 3, root 0) must stay leader over smaller tree (size 2, root 3)
  assert.equal(dsu.union(3, 0), true);
  assert.equal(dsu.parent[3], 0);
  assert.equal(dsu.getComponentSize(0), 5);
  assert.equal(dsu.getComponentCount(), 3);

  assert.equal(dsu.rollback(cp), 5);
  assert.equal(dsu.parent[3], 3);
  assert.equal(dsu.getComponentSize(0), 3);
  assert.equal(dsu.getComponentSize(3), 1);
});

test('handles rollbackOne, reset, component grouping, and input validation errors', () => {
  const dsu = new RoboticsAutomataRollbackDsu(4);
  dsu.union(0, 1);
  dsu.union(2, 3);
  assert.deepEqual(dsu.getComponents(), [
    { root: 0, rank: 1, size: 2, members: [0, 1] },
    { root: 2, rank: 1, size: 2, members: [2, 3] },
  ]);

  assert.equal(dsu.rollbackOne(), 3);
  assert.equal(dsu.connected(2, 3), false);
  assert.equal(dsu.connected(0, 1), true);

  dsu.reset();
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.history.length, 0);
  assert.equal(dsu.checkpoints.length, 0);

  assert.throws(() => new RoboticsAutomataRollbackDsu(-1), RangeError);
  assert.throws(() => new RoboticsAutomataRollbackDsu(4, { strategy: 'invalid' }), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.union(0, -2), RangeError);
  assert.throws(() => dsu.rollback(1), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
});

test('maintains exact logarithmic depth bound across 64-node balanced merges and full rollback', () => {
  const n = 64;
  const dsu = new RoboticsAutomataRollbackDsu(n, { strategy: 'rank' });
  const origin = dsu.snapshot();

  for (let step = 1; step < n; step *= 2) {
    for (let i = 0; i < n; i += step * 2) {
      assert.equal(dsu.union(i, i + step), true);
    }
  }

  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.getComponentSize(0), n);
  assert.equal(dsu.getMaxDepth(), Math.floor(Math.log2(n)));

  dsu.rollback(origin);
  assert.equal(dsu.getComponentCount(), n);
  assert.equal(dsu.getMaxDepth(), 0);
});
