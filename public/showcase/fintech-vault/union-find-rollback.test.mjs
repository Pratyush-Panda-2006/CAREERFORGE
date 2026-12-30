import test from 'node:test';
import assert from 'node:assert/strict';
import { FintechVaultRollbackDsu } from './union-find-rollback.js';

test('initialization supports 0, 1, and N nodes with singleton invariants', () => {
  const empty = new FintechVaultRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getMaxHeight(), 0);
  assert.equal(empty.snapshot('empty'), 0);
  assert.equal(empty.rollback(0), 0);
  assert.deepEqual(empty.getComponents(), []);

  const single = new FintechVaultRollbackDsu(1);
  assert.equal(single.getComponentCount(), 1);
  assert.equal(single.find(0), 0);
  assert.equal(single.getSize(0), 1);
  assert.equal(single.getRank(0), 0);
  assert.equal(single.union(0, 0), false);

  const dsu = new FintechVaultRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.deepEqual(dsu.getComponents(), [[0], [1], [2], [3], [4], [5]]);
  assert.throws(() => new FintechVaultRollbackDsu(-1), RangeError);
  assert.throws(() => new FintechVaultRollbackDsu(2.5), RangeError);
  assert.throws(() => new FintechVaultRollbackDsu(4, { strategy: 'invalid' }), RangeError);
});

test('union-by-rank merges connected components and increments rank only on ties', () => {
  const dsu = new FintechVaultRollbackDsu(6, { strategy: 'rank' });

  // Merge two rank-0 roots -> root 0 becomes rank 1, size 2
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.find(0), 0);
  assert.equal(dsu.find(1), 0);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getSize(0), 2);

  // Merge rank-0 node 2 into rank-1 root 0 -> rank stays 1, parent[2] = 0
  assert.equal(dsu.union(2, 0), true);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.find(2), 0);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getSize(0), 3);

  // Build another rank-1 tree (3 <- 4), then merge with rank-1 root 0 -> rank 2
  assert.equal(dsu.union(3, 4), true);
  assert.equal(dsu.getRank(3), 1);
  assert.equal(dsu.union(3, 0), true);
  assert.equal(dsu.getComponentCount(), 2);
  assert.equal(dsu.find(4), 3);
  assert.equal(dsu.getRank(3), 2);
  assert.equal(dsu.getSize(3), 5);
  assert.equal(dsu.connected(1, 4), true);
  assert.equal(dsu.connected(1, 5), false);
});

test('union-by-size attaches smaller component under larger and rolls back cleanly', () => {
  const dsu = new FintechVaultRollbackDsu(5, { strategy: 'size' });
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(0, 2), true); // component {0,1,2} has size 3, root 0
  const cp = dsu.snapshot('before-merge-4');
  assert.equal(dsu.union(3, 4), true); // component {3,4} has size 2, root 3
  assert.equal(dsu.union(4, 1), true); // smaller root 3 attaches under larger root 0

  assert.equal(dsu.find(3), 0);
  assert.equal(dsu.getSize(4), 5);
  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.getMaxHeight(), 2);

  assert.equal(dsu.rollback(cp), 2);
  assert.equal(dsu.getComponentCount(), 3);
  assert.equal(dsu.connected(3, 4), false);
  assert.equal(dsu.connected(0, 4), false);
  assert.equal(dsu.getSize(0), 3);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getMaxHeight(), 1);
});

test('multi-step rollback restores exact state across nested checkpoints and supports branching', () => {
  const dsu = new FintechVaultRollbackDsu(8);
  const cp0 = dsu.snapshot('init');
  const snap0 = dsu.getState();

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(2, 3), true);
  const cp1 = dsu.snapshot('pairs');
  const snap1 = dsu.getState();

  assert.equal(dsu.union(0, 2), true);
  assert.equal(dsu.union(4, 5), true);
  const cp2 = dsu.snapshot('quad-and-pair');
  const snap2 = dsu.getState();

  assert.equal(dsu.union(0, 4), true);
  assert.equal(dsu.union(6, 7), true);
  assert.equal(dsu.union(0, 6), true);
  assert.equal(dsu.getComponentCount(), 1);

  // Roll back to cp2 (3 merges undone)
  assert.equal(dsu.rollback(cp2), 3);
  assert.equal(dsu.getComponentCount(), snap2.components);
  assert.deepEqual(dsu.parent, snap2.parent);
  assert.deepEqual(dsu.rank, snap2.rank);
  assert.deepEqual(dsu.sizes, snap2.sizes);

  // Roll back to cp1 (2 more merges undone, cp2 pruned)
  assert.equal(dsu.rollback(cp1), 2);
  assert.equal(dsu.getComponentCount(), snap1.components);
  assert.deepEqual(dsu.parent, snap1.parent);
  assert.deepEqual(dsu.rank, snap1.rank);
  assert.deepEqual(dsu.sizes, snap1.sizes);
  assert.equal(dsu.getCheckpoints().length, 2);

  // Alternate branch starting from retained cp1
  assert.equal(dsu.union(1, 5), true);
  assert.equal(dsu.connected(0, 5), true);
  assert.equal(dsu.connected(0, 2), false);

  // Default rollback() restores to latest retained checkpoint (cp1)
  assert.equal(dsu.rollback(), 1);
  assert.deepEqual(dsu.parent, snap1.parent);
  assert.equal(dsu.getComponentCount(), snap1.components);

  // Roll back all the way to cp0
  assert.equal(dsu.rollback(cp0), 2);
  assert.deepEqual(dsu.parent, snap0.parent);
  assert.deepEqual(dsu.rank, snap0.rank);
  assert.deepEqual(dsu.sizes, snap0.sizes);
  assert.equal(dsu.getComponentCount(), 8);
  assert.equal(dsu.getHistoryLength(), 0);
});

test('self-loops and redundant unions are idempotent and leave history untouched', () => {
  const dsu = new FintechVaultRollbackDsu(5);
  assert.equal(dsu.union(0, 0), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistoryLength(), 0);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(1, 2), true);
  const before = dsu.getState();

  // Redundant merges in both directions and self-loops
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.union(0, 2), false);
  assert.equal(dsu.union(2, 1), false);
  assert.equal(dsu.union(1, 0), false);

  const after = dsu.getState();
  assert.equal(after.components, before.components);
  assert.equal(after.historyLength, before.historyLength);
  assert.deepEqual(after.parent, before.parent);
  assert.deepEqual(after.rank, before.rank);
  assert.deepEqual(after.sizes, before.sizes);

  // Undoing one step reverts (1, 2), proving redundant calls pushed zero undo frames
  assert.equal(dsu.rollbackSteps(1), 1);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.getComponentCount(), 4);
});

test('find performs no path compression so rollback pointers stay intact', () => {
  const dsu = new FintechVaultRollbackDsu(4);
  dsu.union(0, 1); // 1 -> 0 (rank[0] = 1)
  dsu.union(2, 3); // 3 -> 2 (rank[2] = 1)
  dsu.union(0, 2); // 2 -> 0 (rank[0] = 2), so 3 -> 2 -> 0 has depth 2

  const parentBeforeFind = dsu.parent.slice();
  const lookup = dsu.findWithPath(3);
  assert.equal(lookup.root, 0);
  assert.deepEqual(lookup.path, [3, 2, 0]);
  assert.equal(dsu.find(3), 0);
  assert.deepEqual(dsu.parent, parentBeforeFind);
  assert.equal(dsu.getMaxHeight(), 2);
});

test('validates bounds and invalid rollback checkpoints strictly', () => {
  const dsu = new FintechVaultRollbackDsu(4);
  dsu.union(0, 1);

  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.find(1.2), RangeError);
  assert.throws(() => dsu.union(0, 99), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(2), RangeError);
  assert.throws(() => dsu.rollback(0.5), RangeError);
  assert.throws(() => dsu.rollbackSteps(-1), RangeError);
});

test('height stays within O(log n) bound and randomized rollbacks match clone oracle', () => {
  const n = 32;
  const dsu = new FintechVaultRollbackDsu(n, { strategy: 'rank' });
  const oracleStack = [];
  const cpStack = [];

  let seed = 42;
  const rand = (limit) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % limit;
  };

  const maxAllowedHeight = Math.floor(Math.log2(n));

  for (let step = 0; step < 250; step += 1) {
    const op = rand(10);
    if (op < 6) {
      dsu.union(rand(n), rand(n));
    } else if (op < 8) {
      cpStack.push(dsu.snapshot(`cp-${step}`));
      oracleStack.push(dsu.getState());
    } else if (cpStack.length > 0) {
      const idx = rand(cpStack.length);
      const targetCp = cpStack[idx];
      const expected = oracleStack[idx];
      dsu.rollback(targetCp);
      cpStack.length = idx + 1;
      oracleStack.length = idx + 1;

      assert.equal(dsu.getComponentCount(), expected.components);
      assert.deepEqual(dsu.parent, expected.parent);
      assert.deepEqual(dsu.rank, expected.rank);
      assert.deepEqual(dsu.sizes, expected.sizes);
    }

    assert.ok(
      dsu.getMaxHeight() <= maxAllowedHeight,
      `Expected height <= ${maxAllowedHeight}, got ${dsu.getMaxHeight()}`,
    );
  }

  dsu.reset(6, { strategy: 'rank' });
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getHistoryLength(), 0);
  assert.equal(dsu.getCheckpoints().length, 0);
});
