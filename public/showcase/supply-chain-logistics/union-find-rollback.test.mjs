import test from 'node:test';
import assert from 'node:assert/strict';
import { SupplyChainLogisticsRollbackDsu } from './union-find-rollback.js';

test('initializes disjoint singleton components with rank 0 and size 1', () => {
  const dsu = new SupplyChainLogisticsRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getMaxHeight(), 0);
  for (let i = 0; i < 6; i += 1) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getRank(i), 0);
    assert.equal(dsu.getComponentSize(i), 1);
  }
  assert.deepEqual(dsu.getHistory(), []);
  assert.deepEqual(dsu.getCheckpoints(), []);

  const empty = new SupplyChainLogisticsRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.deepEqual(empty.getComponents(), []);
});

test('validates constructor, node indices, and rollback checkpoint bounds', () => {
  assert.throws(() => new SupplyChainLogisticsRollbackDsu(-1), RangeError);
  assert.throws(() => new SupplyChainLogisticsRollbackDsu(3.5), RangeError);

  const dsu = new SupplyChainLogisticsRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.find(1.2), RangeError);
  assert.throws(() => dsu.union(0, 4), RangeError);
  assert.throws(() => dsu.union(-1, 2), RangeError);

  dsu.union(0, 1);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(2), RangeError);
  assert.throws(() => dsu.rollback(0.5), RangeError);
});

test('connected component merging and self-loop/redundant union idempotency', () => {
  const dsu = new SupplyChainLogisticsRollbackDsu(6);
  assert.equal(dsu.union(0, 0), false);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getHistory().length, 0);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getComponentSize(0), 2);
  assert.equal(dsu.getComponentSize(1), 2);

  // Reverse and duplicate unions are idempotent no-ops
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistory().length, 1);

  // Transitive redundancy
  assert.equal(dsu.union(1, 2), true);
  assert.equal(dsu.union(0, 2), false);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getComponentSize(2), 3);
  assert.equal(dsu.getHistory().length, 2);
});

test('union-by-rank keeps height O(log n) and avoids path compression for rollback', () => {
  const dsu = new SupplyChainLogisticsRollbackDsu(8);
  assert.equal(dsu.union(0, 1), true); // r[0]=1
  assert.equal(dsu.union(2, 3), true); // r[2]=1
  assert.equal(dsu.union(0, 2), true); // equal rank -> r[0]=2, parent[2]=0, parent[3]=2
  assert.equal(dsu.getRank(0), 2);
  assert.equal(dsu.getMaxHeight(), 2);

  // Attaching rank-0 singleton 4 under rank-2 root 0 must NOT increment rank[0]
  assert.equal(dsu.union(4, 0), true);
  assert.equal(dsu.find(4), 0);
  assert.equal(dsu.parent[4], 0);
  assert.equal(dsu.getRank(0), 2);

  // find(3) must traverse 3 -> 2 -> 0 without compressing parent[3] to 0
  const trace = dsu.traceFind(3);
  assert.equal(trace.root, 0);
  assert.deepEqual(trace.path, [3, 2, 0]);
  assert.equal(dsu.parent[3], 2);
});

test('multi-step rollback restores exact parents, ranks, sizes, and component counts', () => {
  const dsu = new SupplyChainLogisticsRollbackDsu(6);
  const cp0 = dsu.snapshot('initial');
  assert.equal(cp0, 0);

  dsu.union(0, 1);
  const cp1 = dsu.snapshot('pair-0-1');
  const snap1 = {
    parent: [...dsu.parent],
    rank: [...dsu.rank],
    size: [...dsu.size],
    components: dsu.getComponentCount(),
  };

  dsu.union(2, 3);
  dsu.union(0, 2); // equal rank merge: rank[0] becomes 2
  dsu.union(1, 3); // redundant union after cp1 should not disturb history index
  const cp2 = dsu.snapshot('merged-quad');
  assert.equal(cp2, 3);
  const snap2 = {
    parent: [...dsu.parent],
    rank: [...dsu.rank],
    size: [...dsu.size],
    components: dsu.getComponentCount(),
  };

  dsu.union(4, 5);
  dsu.union(0, 4);
  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.getComponentSize(5), 6);

  // Pop latest checkpoint (cp2)
  assert.equal(dsu.rollback(), snap2.components);
  assert.deepEqual(dsu.parent, snap2.parent);
  assert.deepEqual(dsu.rank, snap2.rank);
  assert.deepEqual(dsu.size, snap2.size);
  assert.equal(dsu.connected(0, 4), false);

  // Explicit rollback to cp1 restores exact rank and size arrays
  assert.equal(dsu.rollback(cp1), snap1.components);
  assert.deepEqual(dsu.parent, snap1.parent);
  assert.deepEqual(dsu.rank, snap1.rank);
  assert.deepEqual(dsu.size, snap1.size);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.connected(2, 3), false);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getRank(0), 1);

  // Rollback all the way to initial checkpoint cp0
  assert.equal(dsu.rollback(cp0), 6);
  assert.deepEqual(dsu.parent, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(dsu.rank, [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(dsu.size, [1, 1, 1, 1, 1, 1]);
});

test('explicit rollback discards stale future checkpoints and allows branching timelines', () => {
  const dsu = new SupplyChainLogisticsRollbackDsu(6);
  dsu.union(0, 1);
  const cp1 = dsu.snapshot('branch-point');
  dsu.union(1, 2);
  const cp2 = dsu.snapshot('timeline-a');
  assert.ok(cp2 > cp1);
  dsu.union(2, 3);

  // Jump back to cp1: timeline-a checkpoint should be pruned
  dsu.rollback(cp1);
  assert.equal(dsu.getCheckpoints().length, 1);
  assert.equal(dsu.getCheckpoints()[0].label, 'branch-point');

  // Branch into timeline B
  dsu.union(3, 4);
  dsu.union(4, 5);
  assert.equal(dsu.connected(1, 2), false);
  assert.equal(dsu.connected(3, 5), true);
  assert.equal(dsu.getComponentCount(), 3);

  // Roll back to cp1 again — reusable handle
  dsu.rollback(cp1);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(3, 5), false);
  assert.equal(dsu.connected(0, 1), true);

  // Popping with empty stack unwinds to 0
  dsu.rollback(); // pops cp1 (1)
  assert.equal(dsu.getComponentCount(), 5);
  dsu.rollback(); // stack empty -> unwinds to 0
  assert.equal(dsu.getComponentCount(), 6);
});

test('reset clears graph state, history, and checkpoint metadata', () => {
  const dsu = new SupplyChainLogisticsRollbackDsu(5);
  dsu.union(0, 1);
  dsu.snapshot('saved');
  dsu.union(2, 3);
  dsu.reset();

  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getMaxHeight(), 0);
  assert.deepEqual(dsu.parent, [0, 1, 2, 3, 4]);
  assert.deepEqual(dsu.rank, [0, 0, 0, 0, 0]);
  assert.deepEqual(dsu.size, [1, 1, 1, 1, 1]);
  assert.deepEqual(dsu.getHistory(), []);
  assert.deepEqual(dsu.getCheckpoints(), []);
});

test('deterministic randomized stress test preserves union-by-rank height bound and exact snapshots', () => {
  const n = 64;
  const maxAllowedHeight = Math.floor(Math.log2(n));
  const dsu = new SupplyChainLogisticsRollbackDsu(n);
  const referenceStack = [];

  let seed = 0x5f3759df;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed;
  };

  for (let step = 0; step < 300; step += 1) {
    const roll = nextRand() % 10;
    if (roll < 6) {
      const a = nextRand() % n;
      const b = nextRand() % n;
      const prevComp = dsu.getComponentCount();
      const alreadyConnected = dsu.connected(a, b);
      const merged = dsu.union(a, b);
      assert.equal(merged, !alreadyConnected);
      assert.equal(dsu.getComponentCount(), alreadyConnected ? prevComp : prevComp - 1);
      assert.ok(dsu.getMaxHeight() <= maxAllowedHeight);
    } else if (roll < 8) {
      const cp = dsu.snapshot(`snap-${step}`);
      referenceStack.push({
        cp,
        parent: [...dsu.parent],
        rank: [...dsu.rank],
        size: [...dsu.size],
        components: dsu.getComponentCount(),
      });
    } else if (referenceStack.length > 0) {
      const expected = referenceStack.pop();
      dsu.rollback();
      assert.equal(dsu.getComponentCount(), expected.components);
      assert.deepEqual(dsu.parent, expected.parent);
      assert.deepEqual(dsu.rank, expected.rank);
      assert.deepEqual(dsu.size, expected.size);
      assert.ok(dsu.getMaxHeight() <= maxAllowedHeight);
    }
  }
});
