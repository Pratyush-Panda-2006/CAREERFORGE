import test from 'node:test';
import assert from 'node:assert/strict';
import { BiotechGenomicsRollbackDsu } from './union-find-rollback.js';

test('initial state tracks isolated components and handles size 0', () => {
  const empty = new BiotechGenomicsRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getHistoryLength(), 0);
  assert.throws(() => empty.find(0), RangeError);

  const dsu = new BiotechGenomicsRollbackDsu(5);
  assert.equal(dsu.getComponentCount(), 5);
  for (let i = 0; i < 5; i += 1) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getRank(i), 0);
    assert.equal(dsu.getComponentSize(i), 1);
  }
});

test('connected component merging and self-loop/redundant union idempotency', () => {
  const dsu = new BiotechGenomicsRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getComponentSize(0), 2);
  assert.equal(dsu.getHistoryLength(), 1);

  // Redundant union (both directions) and self-loop must be idempotent no-ops
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistoryLength(), 1);

  // Transitive merge
  assert.equal(dsu.union(1, 3), true);
  assert.equal(dsu.union(0, 3), false);
  assert.equal(dsu.find(0), dsu.find(3));
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getComponentSize(3), 3);
});

test('union-by-rank keeps tree depth bounded by floor(log2(n)) without path compression', () => {
  const n = 16;
  const dsu = new BiotechGenomicsRollbackDsu(n, { strategy: 'rank' });

  // Build balanced binary merges: 8 pairs -> 4 quads -> 2 octets -> 1 tree of rank 4
  for (let i = 0; i < n; i += 2) {
    assert.equal(dsu.union(i, i + 1), true);
  }
  for (let i = 0; i < n; i += 4) {
    assert.equal(dsu.union(i, i + 2), true);
  }
  for (let i = 0; i < n; i += 8) {
    assert.equal(dsu.union(i, i + 4), true);
  }
  assert.equal(dsu.union(0, 8), true);

  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.getRank(0), 4);
  const forest = dsu.getForestState();
  assert.ok(forest.maxDepth <= Math.floor(Math.log2(n)));

  // Verify find() does NOT mutate parent pointers (no path compression)
  const deepNode = 15;
  const parentBefore = dsu.getForestState().nodes[deepNode].parent;
  const pathInfo = dsu.findWithPath(deepNode);
  assert.ok(pathInfo.depth >= 2, 'expected a non-flat tree to test non-compressing find');
  const parentAfter = dsu.getForestState().nodes[deepNode].parent;
  assert.equal(parentAfter, parentBefore);
});

test('union-by-size strategy attaches smaller component under larger leader', () => {
  const dsu = new BiotechGenomicsRollbackDsu(6, { strategy: 'size' });
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(1, 2), true);
  const bigLeader = dsu.find(0);
  assert.equal(dsu.getComponentSize(bigLeader), 3);

  assert.equal(dsu.union(3, 4), true);
  const smallLeader = dsu.find(3);
  assert.equal(dsu.getComponentSize(smallLeader), 2);

  // Passing smallLeader first must still attach it under bigLeader
  assert.equal(dsu.union(smallLeader, bigLeader), true);
  assert.equal(dsu.find(smallLeader), bigLeader);
  assert.equal(dsu.getComponentSize(bigLeader), 5);

  const cp = dsu.snapshot('after-merge');
  dsu.union(5, 0);
  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.rollback(cp), 1);
  assert.equal(dsu.getComponentCount(), 2);
  assert.equal(dsu.getComponentSize(5), 1);
});

test('multi-step rollback restores exact component structure, ranks, and sizes', () => {
  const dsu = new BiotechGenomicsRollbackDsu(8);
  const cp0 = dsu.snapshot('initial');

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(2, 3), true);
  const cp1 = dsu.snapshot('two-pairs');
  const stateAtCp1 = dsu.getForestState();

  assert.equal(dsu.union(0, 2), true); // rank tie -> rank increases
  assert.equal(dsu.union(1, 3), false); // redundant union does not advance history
  const cp2 = dsu.snapshot('quad-merged');
  const stateAtCp2 = dsu.getForestState();

  assert.equal(dsu.union(4, 5), true);
  assert.equal(dsu.union(6, 7), true);
  assert.equal(dsu.union(4, 6), true);
  assert.equal(dsu.union(0, 4), true);
  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.getHistoryLength(), 7);

  // Roll back to cp2 (4 merges undone)
  assert.equal(dsu.rollback(cp2), 4);
  assert.deepEqual(dsu.getForestState(), stateAtCp2);
  assert.equal(dsu.getComponentCount(), 5);
  assert.notEqual(dsu.find(0), dsu.find(4));

  // Roll back to cp1 (1 merge undone; rank must drop back)
  assert.equal(dsu.rollback(cp1), 1);
  assert.deepEqual(dsu.getForestState(), stateAtCp1);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getComponentSize(0), 2);
  assert.notEqual(dsu.find(0), dsu.find(2));

  // Re-branching after rollback works cleanly
  assert.equal(dsu.union(1, 4), true);
  assert.equal(dsu.connected(0, 4), true);
  assert.equal(dsu.getComponentCount(), 5);

  // Roll back to cp0 restores all isolated nodes
  assert.equal(dsu.rollback(cp0), 3);
  assert.equal(dsu.getComponentCount(), 8);
  assert.equal(dsu.getHistoryLength(), 0);
  for (let i = 0; i < 8; i += 1) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getRank(i), 0);
    assert.equal(dsu.getComponentSize(i), 1);
  }
});

test('rollback() with no argument pops checkpoints in LIFO order', () => {
  const dsu = new BiotechGenomicsRollbackDsu(5);
  dsu.snapshot('cp-a');
  dsu.union(0, 1);
  dsu.snapshot('cp-b');
  dsu.union(1, 2);
  dsu.union(3, 4);
  assert.equal(dsu.getComponentCount(), 2);

  assert.equal(dsu.rollback(), 2); // pops cp-b
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(0, 2), false);

  assert.equal(dsu.rollback(), 1); // pops cp-a
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(0, 1), false);

  // Empty checkpoint stack returns 0 cleanly
  assert.equal(dsu.rollback(), 0);
  assert.equal(dsu.getComponentCount(), 5);
});

test('validates constructor arguments, indices, and rollback checkpoints', () => {
  assert.throws(() => new BiotechGenomicsRollbackDsu(-1), RangeError);
  assert.throws(() => new BiotechGenomicsRollbackDsu(2.5), RangeError);
  assert.throws(() => new BiotechGenomicsRollbackDsu(4, { strategy: 'invalid' }), RangeError);

  const dsu = new BiotechGenomicsRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.find(1.2), RangeError);
  assert.throws(() => dsu.union(0, 99), RangeError);

  const cp1 = dsu.snapshot();
  dsu.union(0, 1);
  const cpFuture = dsu.snapshot();
  dsu.rollback(cp1);

  assert.throws(() => dsu.rollback(cpFuture), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(0.5), RangeError);
  assert.throws(() => dsu.rollback('0'), TypeError);
});

test('randomized differential fuzz check matches naive equivalence snapshots', () => {
  const n = 12;
  const dsu = new BiotechGenomicsRollbackDsu(n, { strategy: 'rank' });
  let seed = 42;
  const nextInt = (max) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % max;
  };

  // Naive reference model: groupId[i] stores component ID
  let ref = Array.from({ length: n }, (_, i) => i);
  const snapshots = [];

  for (let step = 0; step < 250; step += 1) {
    const action = nextInt(10);
    if (action < 6) {
      const a = nextInt(n);
      const b = nextInt(n);
      const merged = dsu.union(a, b);
      const ra = ref[a];
      const rb = ref[b];
      if (ra === rb) {
        assert.equal(merged, false);
      } else {
        assert.equal(merged, true);
        ref = ref.map((g) => (g === rb ? ra : g));
      }
    } else if (action < 8) {
      const token = dsu.snapshot(`s-${step}`);
      snapshots.push({ token, ref: [...ref] });
    } else if (snapshots.length > 0) {
      const pick = nextInt(snapshots.length);
      const target = snapshots[pick];
      snapshots.length = pick;
      dsu.rollback(target.token);
      ref = [...target.ref];
    }

    // Verify component count, connectivity, and height invariant on every step
    const uniqueGroups = new Set(ref);
    assert.equal(dsu.getComponentCount(), uniqueGroups.size);
    const forest = dsu.getForestState();
    assert.ok(forest.maxDepth <= Math.floor(Math.log2(n)));

    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        assert.equal(dsu.connected(i, j), ref[i] === ref[j]);
      }
    }
  }
});
