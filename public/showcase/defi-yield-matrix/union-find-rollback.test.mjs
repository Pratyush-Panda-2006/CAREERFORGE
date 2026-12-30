import test from 'node:test';
import assert from 'node:assert/strict';
import { DefiYieldMatrixRollbackDsu } from './union-find-rollback.js';

test('initializes isolated singleton components with rank 0 and size 1', () => {
  const dsu = new DefiYieldMatrixRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  for (let i = 0; i < 6; i++) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getRank(i), 0);
    assert.equal(dsu.getSize(i), 1);
    assert.deepEqual(dsu.getPathToRoot(i), [i]);
  }
  assert.equal(dsu.connected(0, 1), false);
  assert.equal(dsu.getComponents().length, 6);
});

test('connected component merging and self-loop/redundant union idempotency', () => {
  const dsu = new DefiYieldMatrixRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getSize(0), 2);
  assert.equal(dsu.getSize(1), 2);

  // Redundant union in reverse order and self-loop must be idempotent no-ops
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.union(0, 0), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.history.length, 1);

  assert.equal(dsu.union(1, 2), true);
  assert.equal(dsu.union(2, 0), false);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getSize(2), 3);
  assert.equal(dsu.history.length, 2);
});

test('union-by-rank attaches lower-rank root under higher-rank root and bounds height', () => {
  const n = 16;
  const dsu = new DefiYieldMatrixRollbackDsu(n);

  // Build rank-1 root at 0 (0<-1) and rank-0 singleton at 2
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.rank[0], 1);
  assert.equal(dsu.rank[2], 0);

  // Merging lower-rank tree into higher-rank tree must attach 2 under 0 without raising rank
  assert.equal(dsu.union(2, 0), true);
  assert.equal(dsu.parent[2], 0);
  assert.equal(dsu.find(2), 0);
  assert.equal(dsu.rank[0], 1);
  assert.equal(dsu.size[0], 3);

  // Build a balanced binomial tree of size 16 on a fresh instance (max rank = log2(16) = 4)
  const tree = new DefiYieldMatrixRollbackDsu(n);
  for (let step = 1; step < n; step *= 2) {
    for (let i = 0; i < n; i += step * 2) {
      assert.equal(tree.union(i, i + step), true);
    }
  }
  assert.equal(tree.getComponentCount(), 1);
  assert.equal(tree.getRank(0), 4);
  for (let i = 0; i < n; i++) {
    const depth = tree.getPathToRoot(i).length - 1;
    assert.ok(depth <= Math.floor(Math.log2(n)), `Depth ${depth} exceeded log2(${n})`);
  }
});

test('multi-step rollback restoration preserves parent, rank, size, and components exactly', () => {
  const dsu = new DefiYieldMatrixRollbackDsu(6);
  dsu.union(0, 1);
  const cp1 = dsu.snapshot('cp1');
  const snap1State = {
    parent: [...dsu.parent],
    rank: [...dsu.rank],
    size: [...dsu.size],
    components: dsu.getComponentCount(),
  };

  dsu.union(1, 2);
  dsu.union(3, 4);
  const cp2 = dsu.snapshot('cp2');
  const snap2State = {
    parent: [...dsu.parent],
    rank: [...dsu.rank],
    size: [...dsu.size],
    components: dsu.getComponentCount(),
  };
  assert.equal(dsu.getComponentCount(), 3);

  dsu.union(2, 4);
  dsu.union(4, 5);
  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.rank[dsu.find(0)], 2);

  // Roll back to cp2
  assert.equal(dsu.rollback(cp2), snap2State.components);
  assert.deepEqual(dsu.parent, snap2State.parent);
  assert.deepEqual(dsu.rank, snap2State.rank);
  assert.deepEqual(dsu.size, snap2State.size);
  assert.notEqual(dsu.find(0), dsu.find(3));

  // Roll back to cp1 (must also prune cp2 from checkpoint stack)
  assert.equal(dsu.rollback(cp1), snap1State.components);
  assert.deepEqual(dsu.parent, snap1State.parent);
  assert.deepEqual(dsu.rank, snap1State.rank);
  assert.deepEqual(dsu.size, snap1State.size);
  assert.equal(dsu.checkpoints.length, 1);
  assert.equal(dsu.checkpointMeta.length, 1);
  assert.notEqual(dsu.find(0), dsu.find(2));
  assert.equal(dsu.find(0), dsu.find(1));

  // Re-branch after rollback and roll back repeatedly to cp1
  assert.equal(dsu.union(2, 5), true);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.rollback(cp1), snap1State.components);
  assert.equal(dsu.connected(2, 5), false);
  assert.equal(dsu.connected(0, 1), true);
});

test('implicit LIFO rollback pops latest checkpoint and handles empty stack', () => {
  const dsu = new DefiYieldMatrixRollbackDsu(5);
  dsu.union(0, 1);
  dsu.snapshot('after-0-1');
  dsu.union(2, 3);
  dsu.snapshot('after-2-3');
  dsu.union(0, 2);
  dsu.union(3, 4);
  assert.equal(dsu.getComponentCount(), 1);

  assert.equal(dsu.rollback(), 3);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(2, 3), true);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.connected(3, 4), false);

  assert.equal(dsu.rollback(), 4);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(2, 3), false);

  // Rolling back with empty checkpoint stack reverts remaining merges to initial state
  assert.equal(dsu.rollback(), 5);
  assert.equal(dsu.connected(0, 1), false);
});

test('no path compression occurs during find so undo stays exact', () => {
  const dsu = new DefiYieldMatrixRollbackDsu(4);
  dsu.union(0, 1); // root 0, child 1 (rank 1)
  dsu.union(2, 3); // root 2, child 3 (rank 1)
  dsu.union(0, 2); // root 0, child 2 (rank 2), 3 -> 2 -> 0
  assert.deepEqual(dsu.getPathToRoot(3), [3, 2, 0]);
  assert.equal(dsu.find(3), 0);
  // Path must remain uncompressed: parent[3] is still 2
  assert.equal(dsu.parent[3], 2);
  assert.equal(dsu.parent[2], 0);
});

test('reset clears forest, undo history, and checkpoints', () => {
  const dsu = new DefiYieldMatrixRollbackDsu(5);
  dsu.union(0, 1);
  dsu.snapshot('cp1');
  dsu.union(1, 2);
  assert.equal(dsu.reset(), 5);
  assert.equal(dsu.history.length, 0);
  assert.equal(dsu.checkpoints.length, 0);
  assert.equal(dsu.checkpointMeta.length, 0);
  assert.deepEqual(dsu.parent, [0, 1, 2, 3, 4]);
  assert.deepEqual(dsu.rank, [0, 0, 0, 0, 0]);
  assert.deepEqual(dsu.size, [1, 1, 1, 1, 1]);
});

test('validates bounds and handles n=0 edge case', () => {
  assert.throws(() => new DefiYieldMatrixRollbackDsu(-1), RangeError);
  assert.throws(() => new DefiYieldMatrixRollbackDsu(2.5), RangeError);

  const empty = new DefiYieldMatrixRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.deepEqual(empty.getComponents(), []);
  assert.throws(() => empty.find(0), RangeError);

  const dsu = new DefiYieldMatrixRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.find(1.2), RangeError);
  assert.throws(() => dsu.union(0, 99), RangeError);
  assert.throws(() => dsu.rollback('bad'), TypeError);
  assert.throws(() => dsu.rollback(1.5), TypeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(10), RangeError);
});

test('deterministic randomized stress test matches saved state snapshots across rollbacks', () => {
  let seed = 0x5f3759df;
  const nextRand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed;
  };

  const n = 24;
  const dsu = new DefiYieldMatrixRollbackDsu(n);
  const saved = [];

  for (let step = 0; step < 250; step++) {
    const roll = nextRand() % 10;
    if (roll < 6) {
      const a = nextRand() % n;
      const b = nextRand() % n;
      const beforeComp = dsu.getComponentCount();
      const merged = dsu.union(a, b);
      assert.equal(dsu.getComponentCount(), merged ? beforeComp - 1 : beforeComp);
    } else if (roll < 8) {
      const cp = dsu.snapshot(`step-${step}`);
      saved.push({
        cp,
        parent: [...dsu.parent],
        rank: [...dsu.rank],
        size: [...dsu.size],
        components: dsu.getComponentCount(),
      });
    } else if (saved.length > 0) {
      const pick = nextRand() % saved.length;
      const target = saved[pick];
      assert.equal(dsu.rollback(target.cp), target.components);
      assert.deepEqual(dsu.parent, target.parent);
      assert.deepEqual(dsu.rank, target.rank);
      assert.deepEqual(dsu.size, target.size);
      saved.length = pick + 1;
    }

    // Invariant: total size across roots equals n and root count equals getComponentCount()
    let roots = 0;
    let totalSize = 0;
    for (let i = 0; i < n; i++) {
      if (dsu.parent[i] === i) {
        roots += 1;
        totalSize += dsu.size[i];
      }
      const depth = dsu.getPathToRoot(i).length - 1;
      assert.ok(depth <= Math.floor(Math.log2(n)));
    }
    assert.equal(roots, dsu.getComponentCount());
    assert.equal(totalSize, n);
  }
});
