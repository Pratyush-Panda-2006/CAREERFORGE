import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  AerospaceOrbiterRollbackDsu,
  ORBITER_NODES,
} from './union-find-rollback.js';

describe('AerospaceOrbiterRollbackDsu', () => {
  it('initializes isolated singleton components and validates constructor options', () => {
    const dsu = new AerospaceOrbiterRollbackDsu(6);
    assert.equal(dsu.getComponentCount(), 6);
    assert.equal(dsu.strategy, 'rank');
    for (let i = 0; i < 6; i += 1) {
      assert.equal(dsu.find(i), i);
      assert.equal(dsu.getComponentSize(i), 1);
      assert.equal(dsu.rank[i], 0);
    }

    const empty = new AerospaceOrbiterRollbackDsu(0);
    assert.equal(empty.getComponentCount(), 0);
    assert.equal(empty.getMaxHeight(), 0);
    assert.deepEqual(empty.getForest(), []);
    assert.throws(() => empty.find(0), RangeError);

    assert.throws(() => new AerospaceOrbiterRollbackDsu(-1), RangeError);
    assert.throws(() => new AerospaceOrbiterRollbackDsu(3.5), RangeError);
    assert.throws(() => new AerospaceOrbiterRollbackDsu(4, { strategy: 'invalid' }), RangeError);
    assert.throws(() => new AerospaceOrbiterRollbackDsu(4, { labels: ['a', 'b'] }), RangeError);
    assert.ok(ORBITER_NODES.length >= 16);
  });

  it('merges connected components accurately with union-by-rank', () => {
    const dsu = new AerospaceOrbiterRollbackDsu(8, { strategy: 'rank' });

    const r1 = dsu.union(0, 1);
    assert.equal(r1.merged, true);
    assert.equal(r1.leader, 0);
    assert.equal(r1.child, 1);
    assert.equal(r1.rankUpdated, true);
    assert.equal(dsu.rank[0], 1);
    assert.equal(dsu.getComponentCount(), 7);

    const r2 = dsu.union(2, 3);
    assert.equal(r2.merged, true);
    assert.equal(dsu.rank[2], 1);
    assert.equal(dsu.getComponentCount(), 6);

    // Equal rank merge increments rank of root 0 to 2
    const r3 = dsu.union(0, 2);
    assert.equal(r3.leader, 0);
    assert.equal(dsu.rank[0], 2);
    assert.equal(dsu.getComponentSize(3), 4);
    assert.equal(dsu.getComponentCount(), 5);

    // Smaller rank (0) attaches under larger rank (2)
    const r4 = dsu.union(4, 3);
    assert.equal(r4.leader, 0);
    assert.equal(r4.child, 4);
    assert.equal(r4.rankUpdated, false);
    assert.equal(dsu.rank[0], 2);
    assert.equal(dsu.connected(4, 1), true);
    assert.equal(dsu.connected(4, 5), false);
    assert.equal(dsu.getComponentCount(), 4);
  });

  it('merges connected components accurately with union-by-size', () => {
    const dsu = new AerospaceOrbiterRollbackDsu(6, { strategy: 'size' });
    dsu.union(0, 1);
    dsu.union(1, 2); // component {0,1,2}, size 3, root 0
    dsu.union(3, 4); // component {3,4}, size 2, root 3

    // Smaller component (root 3, size 2) must attach under larger (root 0, size 3)
    const merge = dsu.union(4, 1);
    assert.equal(merge.merged, true);
    assert.equal(merge.leader, 0);
    assert.equal(merge.child, 3);
    assert.equal(dsu.getComponentSize(3), 5);
    assert.equal(dsu.getComponentCount(), 2);

    // Confirm root 5 remains isolated
    assert.equal(dsu.connected(5, 0), false);
  });

  it('preserves parent pointers without path compression during find(x)', () => {
    const dsu = new AerospaceOrbiterRollbackDsu(4, { strategy: 'rank' });
    dsu.union(0, 1); // 1 -> 0 (rank 1)
    dsu.union(2, 3); // 3 -> 2 (rank 1)
    dsu.union(0, 2); // 2 -> 0 (rank 2), so 3 -> 2 -> 0

    const before = dsu.parent[3];
    assert.equal(before, 2);
    const trace = dsu.findWithPath(3);
    assert.equal(trace.root, 0);
    assert.deepEqual(trace.path, [3, 2, 0]);
    assert.equal(trace.steps, 2);
    assert.equal(dsu.find(3), 0);
    // Path compression must NOT flatten parent[3]
    assert.equal(dsu.parent[3], 2);
  });

  it('treats self-loops and redundant unions as idempotent no-ops', () => {
    const dsu = new AerospaceOrbiterRollbackDsu(5);
    dsu.union(0, 1);
    dsu.union(1, 2);

    const snapshotBefore = dsu.getState();
    const historyBefore = dsu.history.length;

    const selfLoop = dsu.union(1, 1);
    assert.equal(selfLoop.merged, false);
    assert.equal(selfLoop.reason, 'self-loop');

    const redundant = dsu.union(0, 2);
    assert.equal(redundant.merged, false);
    assert.equal(redundant.reason, 'already-connected');

    assert.equal(dsu.history.length, historyBefore);
    assert.deepEqual(dsu.getState(), snapshotBefore);
    assert.equal(dsu.getStats().redundantUnions, 2);
  });

  it('restores exact parent, rank, size, and components across multi-step rollbacks', () => {
    const dsu = new AerospaceOrbiterRollbackDsu(8, { strategy: 'rank' });
    const cp0 = dsu.snapshot('Initial');
    const state0 = dsu.getState();

    dsu.union(0, 1);
    dsu.union(2, 3);
    const cp1 = dsu.snapshot('Pairs Ready');
    const state1 = dsu.getState();

    dsu.union(0, 2);
    dsu.union(4, 5);
    // Redundant union should not disturb rollback target accuracy
    dsu.union(1, 3);
    const cp2 = dsu.snapshot('Clustered');
    const state2 = dsu.getState();

    dsu.union(6, 7);
    dsu.union(0, 4);
    dsu.union(0, 6);
    assert.equal(dsu.getComponentCount(), 1);

    // Step 1: Roll back to cp2
    const rb2 = dsu.rollback(cp2);
    assert.equal(rb2.rolledBack, true);
    assert.equal(rb2.undoneCount, 3);
    assert.deepEqual(dsu.getState(), state2);
    assert.equal(dsu.connected(0, 4), false);
    assert.equal(dsu.connected(6, 7), false);

    // Step 2: Roll back to cp1
    const rb1 = dsu.rollback(cp1);
    assert.equal(rb1.rolledBack, true);
    assert.equal(rb1.undoneCount, 2);
    assert.deepEqual(dsu.getState(), state1);
    assert.equal(dsu.connected(0, 2), false);
    assert.equal(dsu.connected(4, 5), false);
    assert.equal(dsu.connected(0, 1), true);

    // Step 3: Roll back to cp0
    const rb0 = dsu.rollback(cp0);
    assert.equal(rb0.rolledBack, true);
    assert.equal(rb0.undoneCount, 2);
    assert.deepEqual(dsu.getState(), state0);
    assert.equal(dsu.getComponentCount(), 8);
  });

  it('supports jumping past intermediate checkpoints and branching cleanly after rollback', () => {
    const dsu = new AerospaceOrbiterRollbackDsu(6);
    const cpBase = dsu.snapshot('Base');
    dsu.union(0, 1);
    const cpMid = dsu.snapshot('Mid');
    dsu.union(2, 3);
    dsu.union(0, 2);

    // Jump straight over cpMid back to cpBase
    dsu.rollback(cpBase);
    assert.equal(dsu.getComponentCount(), 6);
    assert.equal(dsu.getCheckpoints().length, 0);

    // Discarded future checkpoint must reject rollback
    assert.throws(() => dsu.rollback(cpMid), RangeError);

    // Alternate timeline branch
    dsu.union(1, 5);
    assert.equal(dsu.connected(1, 5), true);
    assert.equal(dsu.connected(0, 1), false);
    assert.equal(dsu.getComponentCount(), 5);

    // Rolling back to cpBase snapshot object still works via historyIndex = 0
    dsu.rollback(cpBase);
    assert.equal(dsu.getComponentCount(), 6);
  });

  it('supports implicit LIFO rollback, checkpoint ID rollback, integer index, and rollbackSteps', () => {
    const dsu = new AerospaceOrbiterRollbackDsu(6);
    assert.equal(dsu.rollback().rolledBack, false);

    const cp1 = dsu.snapshot('First');
    dsu.union(0, 1);
    dsu.union(1, 2);
    dsu.snapshot('Second');
    dsu.union(3, 4);

    // Implicit rollback pops latest checkpoint ("Second")
    const latest = dsu.rollback();
    assert.equal(latest.undoneCount, 1);
    assert.equal(dsu.connected(3, 4), false);
    assert.equal(dsu.connected(0, 2), true);

    // Roll back single step without checkpoint
    const oneStep = dsu.rollbackSteps(1);
    assert.equal(oneStep.undoneCount, 1);
    assert.equal(dsu.connected(0, 2), false);
    assert.equal(dsu.connected(0, 1), true);

    // Roll back by string checkpoint ID
    const byId = dsu.rollback(cp1.id);
    assert.equal(byId.undoneCount, 1);
    assert.equal(dsu.getComponentCount(), 6);

    // Roll back by explicit numeric index
    dsu.union(0, 1);
    dsu.union(2, 3);
    const byIndex = dsu.rollback(1);
    assert.equal(byIndex.undoneCount, 1);
    assert.equal(dsu.connected(0, 1), true);
    assert.equal(dsu.connected(2, 3), false);
  });

  it('restores exact tree heights on rollback under union-by-size mode', () => {
    const dsu = new AerospaceOrbiterRollbackDsu(6, { strategy: 'size' });
    const cp = dsu.snapshot('Before deep merge');
    const before = dsu.getState();

    dsu.union(0, 1);
    dsu.union(2, 3);
    dsu.union(0, 2);
    dsu.union(4, 5);
    dsu.union(0, 4);
    assert.ok(dsu.getMaxHeight() <= Math.floor(Math.log2(6)));

    dsu.rollback(cp);
    assert.deepEqual(dsu.getState(), before);
  });

  it('throws on out-of-bounds indices and invalid rollback inputs', () => {
    const dsu = new AerospaceOrbiterRollbackDsu(4);
    assert.throws(() => dsu.find(-1), RangeError);
    assert.throws(() => dsu.find(4), RangeError);
    assert.throws(() => dsu.union(0, 99), RangeError);
    assert.throws(() => dsu.connected(1.5, 2), RangeError);
    assert.throws(() => dsu.getComponentSize(4), RangeError);
    assert.throws(() => dsu.rollback(-1), RangeError);
    assert.throws(() => dsu.rollback(1), RangeError);
    assert.throws(() => dsu.rollback('CP-999'), RangeError);
    assert.throws(() => dsu.rollback({}), TypeError);
    assert.throws(() => dsu.rollbackSteps(-2), RangeError);
  });

  it('maintains O(log n) worst-case height bound for both rank and size strategies', () => {
    const n = 512;
    const bound = Math.floor(Math.log2(n));

    for (const strategy of ['rank', 'size']) {
      const dsu = new AerospaceOrbiterRollbackDsu(n, { strategy });
      const cp = dsu.snapshot('Empty');

      // Sequential chain merge (worst case for naive union-find)
      for (let i = 0; i < n - 1; i += 1) {
        dsu.union(i, i + 1);
      }

      assert.equal(dsu.getComponentCount(), 1);
      assert.equal(dsu.getComponentSize(n - 1), n);
      assert.ok(
        dsu.getMaxHeight() <= bound,
        `Expected ${strategy} max height <= ${bound}, got ${dsu.getMaxHeight()}`
      );

      // Full rollback restores all n singleton components
      const rb = dsu.rollback(cp);
      assert.equal(rb.undoneCount, n - 1);
      assert.equal(dsu.getComponentCount(), n);
      assert.equal(dsu.getMaxHeight(), 0);
    }
  });
});
