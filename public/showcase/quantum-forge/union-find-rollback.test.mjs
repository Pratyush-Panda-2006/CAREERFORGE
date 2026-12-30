import test from 'node:test';
import assert from 'node:assert/strict';
import { QuantumForgeRollbackDsu } from './union-find-rollback.js';

const cloneState = (dsu) => ({
  parent: [...dsu.parent],
  rank: [...dsu.rank],
  size: [...dsu.size],
  components: dsu.getComponentCount(),
  historyLength: dsu.history.length,
});

test('initializes isolated singleton components with zero rank and unit size', () => {
  const dsu = new QuantumForgeRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getMaxDepth(), 0);
  for (let i = 0; i < 6; i++) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.parent[i], i);
    assert.equal(dsu.rank[i], 0);
    assert.equal(dsu.size[i], 1);
    assert.deepEqual(dsu.getParentChain(i), [i]);
  }
});

test('connected component merging and self-loop / redundant union idempotency', () => {
  const dsu = new QuantumForgeRollbackDsu(6);
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.find(0), dsu.find(1));

  // Self-loop and redundant unions must not mutate state or push undo history
  const before = cloneState(dsu);
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.union(0, 0), false);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.union(1, 0), false);
  assert.deepEqual(cloneState(dsu), before);

  // Transitive merge & redundant transitive union
  assert.equal(dsu.union(1, 2), true);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.find(0), dsu.find(2));
  const afterTransitive = cloneState(dsu);
  assert.equal(dsu.union(0, 2), false);
  assert.deepEqual(cloneState(dsu), afterTransitive);
});

test('union-by-rank keeps height logarithmic without path compression', () => {
  const dsu = new QuantumForgeRollbackDsu(16);

  // Pairwise merges create 8 trees of rank 1
  for (let i = 0; i < 16; i += 2) {
    assert.equal(dsu.union(i, i + 1), true);
  }
  assert.equal(dsu.rank[0], 1);
  assert.equal(dsu.size[0], 2);

  // Merge equal-rank trees: rank increments by 1 at each doubling level
  assert.equal(dsu.union(0, 2), true);
  assert.equal(dsu.find(0), 0);
  assert.equal(dsu.rank[0], 2);
  assert.equal(dsu.size[0], 4);

  // Merging lower-rank singleton into higher-rank root keeps root and rank unchanged
  assert.equal(dsu.union(4, 6), true);
  assert.equal(dsu.union(0, 4), true);
  assert.equal(dsu.rank[0], 3);
  assert.equal(dsu.size[0], 8);

  const rankBeforeLowerMerge = dsu.rank[0];
  assert.equal(dsu.union(8, 0), true);
  assert.equal(dsu.find(8), 0);
  assert.equal(dsu.rank[0], rankBeforeLowerMerge);

  // Continue merging remaining nodes and verify depth <= floor(log2(16)) = 4
  for (let i = 10; i < 16; i++) {
    dsu.union(i - 1, i);
  }
  assert.equal(dsu.getComponentCount(), 1);
  assert.ok(dsu.getMaxDepth() <= Math.floor(Math.log2(16)));

  // Verify find() does NOT perform path compression
  const deepNode = dsu.parent.findIndex((p, i) => p !== i && dsu.parent[p] !== p);
  assert.notEqual(deepNode, -1);
  const directParent = dsu.parent[deepNode];
  const root = dsu.find(deepNode);
  assert.notEqual(directParent, root);
  assert.equal(dsu.parent[deepNode], directParent);
});

test('multi-step rollback restores exact parent, rank, size, and component state', () => {
  const dsu = new QuantumForgeRollbackDsu(8);
  const state0 = cloneState(dsu);
  const cp0 = dsu.snapshot('initial');

  dsu.union(0, 1);
  dsu.union(2, 3);
  const state1 = cloneState(dsu);
  const cp1 = dsu.snapshot('pairs');

  dsu.union(0, 2); // merges two rank-1 trees into rank-2
  dsu.union(4, 5);
  dsu.union(6, 7);
  const state2 = cloneState(dsu);
  const cp2 = dsu.snapshot('clusters');

  dsu.union(4, 6);
  dsu.union(0, 4);
  assert.equal(dsu.getComponentCount(), 1);

  // Roll back to cp2
  assert.equal(dsu.rollback(cp2), state2.components);
  assert.deepEqual(cloneState(dsu), state2);

  // Branch differently from cp2, then roll back to cp1 skipping cp2
  dsu.union(0, 6);
  assert.equal(dsu.rollback(cp1), state1.components);
  assert.deepEqual(cloneState(dsu), state1);
  assert.notEqual(dsu.find(0), dsu.find(2));
  assert.equal(dsu.find(0), dsu.find(1));

  // Verify cp2 was pruned after rolling back past it
  assert.deepEqual(
    dsu.getCheckpoints().map((cp) => cp.historyLength),
    [cp0, cp1]
  );

  // Re-branch from cp1 and roll back to cp1 again
  dsu.union(1, 5);
  dsu.union(5, 7);
  assert.equal(dsu.rollback(cp1), state1.components);
  assert.deepEqual(cloneState(dsu), state1);

  // Roll back to cp0 (history length 0)
  assert.equal(dsu.rollback(cp0), state0.components);
  assert.deepEqual(cloneState(dsu), state0);
});

test('parameterless rollback pops LIFO snapshots including duplicate offsets and empty stack', () => {
  const dsu = new QuantumForgeRollbackDsu(5);
  assert.equal(dsu.rollback(), 5); // empty checkpoint stack is a safe no-op

  dsu.union(0, 1);
  dsu.snapshot('cpA');
  dsu.snapshot('cpB'); // same historyLength as cpA
  dsu.union(2, 3);
  dsu.union(1, 2);
  assert.equal(dsu.getComponentCount(), 2);

  assert.equal(dsu.rollback(), 4);
  assert.equal(dsu.getCheckpoints().length, 1);
  assert.equal(dsu.getCheckpoints()[0].label, 'cpA');
  assert.equal(dsu.find(0), dsu.find(1));
  assert.notEqual(dsu.find(0), dsu.find(2));

  assert.equal(dsu.rollback(), 4);
  assert.equal(dsu.getCheckpoints().length, 0);
});

test('validates constructor, node indices, rollback targets, and reset', () => {
  assert.throws(() => new QuantumForgeRollbackDsu(0), RangeError);
  assert.throws(() => new QuantumForgeRollbackDsu(-3), RangeError);
  assert.throws(() => new QuantumForgeRollbackDsu(2.5), RangeError);

  const dsu = new QuantumForgeRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.find(1.2), RangeError);
  assert.throws(() => dsu.union(0, 4), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(1), RangeError);
  assert.throws(() => dsu.rollback(0.5), RangeError);
  assert.throws(() => dsu.rollback('0'), TypeError);

  dsu.union(0, 1);
  dsu.snapshot();
  assert.equal(dsu.reset(6), 6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.history.length, 0);
  assert.equal(dsu.getCheckpoints().length, 0);
  assert.throws(() => dsu.reset(0), RangeError);
});

test('randomized differential check against connectivity oracle across snapshots and rollbacks', () => {
  const n = 12;
  const dsu = new QuantumForgeRollbackDsu(n);

  // Simple deterministic PRNG (LCG)
  let seed = 0x5f3759df;
  const nextInt = (max) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  };

  let oracle = Array.from({ length: n }, (_, i) => i);
  const oracleSnapshots = [];
  const dsuCheckpoints = [];

  const checkMatchesOracle = () => {
    const groups = new Set(oracle);
    assert.equal(dsu.getComponentCount(), groups.size);
    for (let i = 0; i < n; i++) {
      assert.ok(dsu.getTreeDepth(i) <= Math.floor(Math.log2(n)));
      for (let j = i + 1; j < n; j++) {
        assert.equal(dsu.find(i) === dsu.find(j), oracle[i] === oracle[j]);
      }
    }
  };

  for (let step = 0; step < 250; step++) {
    const action = nextInt(10);
    if (action < 6) {
      const a = nextInt(n);
      const b = nextInt(n);
      const mergedOracle = oracle[a] !== oracle[b];
      if (mergedOracle) {
        const from = oracle[b];
        const to = oracle[a];
        oracle = oracle.map((label) => (label === from ? to : label));
      }
      assert.equal(dsu.union(a, b), mergedOracle);
    } else if (action < 8) {
      oracleSnapshots.push([...oracle]);
      dsuCheckpoints.push(dsu.snapshot());
    } else if (dsuCheckpoints.length > 0) {
      const idx = nextInt(dsuCheckpoints.length);
      const cp = dsuCheckpoints[idx];
      oracle = [...oracleSnapshots[idx]];
      // Mirror pruning of checkpoints created strictly after cp
      while (dsuCheckpoints.length > 0 && dsuCheckpoints[dsuCheckpoints.length - 1] > cp) {
        dsuCheckpoints.pop();
        oracleSnapshots.pop();
      }
      dsu.rollback(cp);
    }
    checkMatchesOracle();
  }
});
