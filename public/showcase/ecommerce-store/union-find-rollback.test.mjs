import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EcommerceStoreRollbackDsu,
  buildPresetScenario,
} from './union-find-rollback.js';

function captureRawState(dsu) {
  return {
    parent: Array.from(dsu.parent),
    rank: Array.from(dsu.rank),
    size: Array.from(dsu.size),
    components: dsu.getComponentCount(),
    historyDepth: dsu.getHistoryDepth(),
  };
}

/**
 * Simple deterministic PRNG (Mulberry32) for reproducible differential testing.
 */
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('initializes singleton forest and validates constructor and node bounds', () => {
  const dsu = new EcommerceStoreRollbackDsu(6);

  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getHistoryDepth(), 0);
  assert.equal(dsu.getMaxDepth(), 0);
  assert.equal(dsu.getHeightBound(), Math.floor(Math.log2(6)));
  for (let i = 0; i < 6; i += 1) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getComponentSize(i), 1);
  }

  const empty = new EcommerceStoreRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getMaxDepth(), 0);
  assert.equal(empty.getHeightBound(), 0);
  assert.deepEqual(empty.getComponents(), []);

  assert.throws(() => new EcommerceStoreRollbackDsu(-1), RangeError);
  assert.throws(() => new EcommerceStoreRollbackDsu(3.5), RangeError);
  assert.throws(() => new EcommerceStoreRollbackDsu(4, { strategy: 'compress' }), RangeError);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(6), RangeError);
  assert.throws(() => dsu.find(1.2), RangeError);
  assert.throws(() => dsu.union(0, 6), RangeError);
  assert.throws(() => dsu.union('0', 1), RangeError);
});

test('connected component merging tracks roots, sizes, and union-by-rank invariants', () => {
  const dsu = new EcommerceStoreRollbackDsu(8);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(2, 3), true);
  assert.equal(dsu.union(4, 5), true);
  assert.equal(dsu.union(6, 7), true);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getMaxDepth(), 1);
  assert.equal(dsu.rank[0], 1);
  assert.equal(dsu.size[0], 2);

  assert.equal(dsu.union(0, 2), true);
  assert.equal(dsu.union(4, 6), true);
  assert.equal(dsu.getComponentCount(), 2);
  assert.equal(dsu.getMaxDepth(), 2);
  assert.equal(dsu.rank[0], 2);
  assert.equal(dsu.size[0], 4);

  // Equal-rank merge raises root 0 to rank 3 and leaves child 4 attached without flattening.
  assert.equal(dsu.union(0, 4), true);
  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.rank[0], 3);
  assert.equal(dsu.size[0], 8);
  assert.equal(dsu.getMaxDepth(), 3);
  assert.ok(dsu.getMaxDepth() <= dsu.getHeightBound());

  // Path compression must NOT happen during find() or findWithTrace().
  const beforeFind = captureRawState(dsu);
  const trace = dsu.findWithTrace(7);
  assert.equal(trace.root, 0);
  assert.deepEqual(trace.path, [7, 6, 4, 0]);
  assert.equal(trace.steps, 3);
  assert.deepEqual(captureRawState(dsu), beforeFind);
  assert.equal(dsu.connected(3, 7), true);
  assert.deepEqual(dsu.getComponents(), [
    { root: 0, rank: 3, size: 8, members: [0, 1, 2, 3, 4, 5, 6, 7] },
  ]);
});

test('self-loop and redundant unions are idempotent no-ops', () => {
  const dsu = new EcommerceStoreRollbackDsu(6);

  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.getHistoryDepth(), 0);
  assert.equal(dsu.getComponentCount(), 6);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(1, 2), true);
  const snapshotAfterMerges = captureRawState(dsu);

  // Repeated self-loops and intra-component unions must mutate zero state.
  assert.equal(dsu.union(0, 0), false);
  assert.equal(dsu.union(1, 1), false);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(0, 2), false);
  assert.equal(dsu.union(2, 1), false);

  assert.deepEqual(captureRawState(dsu), snapshotAfterMerges);
});

test('multi-step rollback restoration restores exact state across savepoints and branches', () => {
  const dsu = new EcommerceStoreRollbackDsu(8);
  const cp0 = dsu.snapshot('initial');
  const state0 = captureRawState(dsu);

  dsu.union(0, 1);
  dsu.union(2, 3);
  const cp1 = dsu.snapshot('two-pairs');
  const state1 = captureRawState(dsu);

  dsu.union(0, 2); // equal-rank merge: rank[0] becomes 2
  const cp2 = dsu.snapshot('quad');
  const state2 = captureRawState(dsu);

  dsu.union(4, 5);
  dsu.union(0, 4);
  dsu.union(6, 7);
  assert.equal(dsu.getComponentCount(), 2);
  assert.equal(dsu.getHistoryDepth(), 6);

  // Roll back to cp2 (keeps cp2 reusable as savepoint).
  assert.equal(dsu.rollback(cp2), 3);
  assert.deepEqual(captureRawState(dsu), state2);
  assert.equal(dsu.connected(0, 4), false);
  assert.equal(dsu.connected(6, 7), false);

  // Re-applying rollback(cp2) is idempotent.
  assert.equal(dsu.rollback(cp2), 0);
  assert.deepEqual(captureRawState(dsu), state2);

  // Roll back across cp2 to cp1; cp2 becomes stale and throws if reused.
  assert.equal(dsu.rollback(cp1), 1);
  assert.deepEqual(captureRawState(dsu), state1);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.rank[0], 1);
  assert.throws(() => dsu.rollback(cp2), RangeError);

  // Branch differently from cp1 and roll back to cp1 again.
  dsu.union(1, 5);
  dsu.union(3, 6);
  assert.equal(dsu.connected(0, 5), true);
  assert.equal(dsu.rollback(cp1), 2);
  assert.deepEqual(captureRawState(dsu), state1);

  // Jump all the way back to cp0.
  assert.equal(dsu.rollback(cp0), 2);
  assert.deepEqual(captureRawState(dsu), state0);

  // No-arg rollback() pops the top checkpoint and reverts pending merges.
  dsu.union(4, 7);
  assert.equal(dsu.rollback(), 1);
  assert.deepEqual(captureRawState(dsu), state0);
  assert.equal(dsu.getCheckpoints().length, 0);
  assert.equal(dsu.rollback(), 0);
});

test('rollback rejects foreign, invalid, and out-of-range checkpoint inputs without mutating state', () => {
  const dsuA = new EcommerceStoreRollbackDsu(5);
  const dsuB = new EcommerceStoreRollbackDsu(5);
  const foreignCp = dsuB.snapshot('other');

  dsuA.union(0, 1);
  dsuA.union(2, 3);
  const before = captureRawState(dsuA);

  assert.throws(() => dsuA.rollback(foreignCp), RangeError);
  assert.throws(() => dsuA.rollback({ id: 1, historyIndex: 0 }), RangeError);
  assert.throws(() => dsuA.rollback(-1), RangeError);
  assert.throws(() => dsuA.rollback(3), RangeError);
  assert.throws(() => dsuA.rollback(0.5), RangeError);
  assert.throws(() => dsuA.rollback(null), RangeError);
  assert.throws(() => dsuA.rollback('cp1'), RangeError);

  assert.deepEqual(captureRawState(dsuA), before);

  // Numeric depth rollback is supported cleanly.
  assert.equal(dsuA.rollback(1), 1);
  assert.equal(dsuA.connected(0, 1), true);
  assert.equal(dsuA.connected(2, 3), false);
});

test('union-by-size strategy merges smaller root into larger root and rolls back cleanly', () => {
  const dsu = new EcommerceStoreRollbackDsu(6, { strategy: 'size' });
  dsu.union(0, 1);
  dsu.union(1, 2); // component {0,1,2} has size 3, root 0
  const cp = dsu.snapshot('size-3');
  const saved = captureRawState(dsu);

  dsu.union(3, 4); // size 2, root 3
  assert.equal(dsu.union(4, 0), true); // smaller tree 3 attaches under larger tree 0
  assert.equal(dsu.find(3), 0);
  assert.equal(dsu.parent[3], 0);
  assert.equal(dsu.getComponentSize(3), 5);
  assert.equal(dsu.getComponentCount(), 2);

  assert.equal(dsu.rollback(cp), 2);
  assert.deepEqual(captureRawState(dsu), saved);
});

test('randomized differential test matches brute-force component snapshot oracle', () => {
  const n = 24;
  const rng = createRng(0x7888c0de);
  const dsu = new EcommerceStoreRollbackDsu(n);

  // Naive oracle stores each element's component label array for every snapshot.
  let oracleLabels = Array.from({ length: n }, (_, i) => i);
  const oracleCheckpoints = [];
  const dsuCheckpoints = [];

  for (let step = 0; step < 300; step += 1) {
    const roll = rng();

    if (roll < 0.6) {
      const a = Math.floor(rng() * n);
      const b = Math.floor(rng() * n);
      const expectedMerge = oracleLabels[a] !== oracleLabels[b];
      const actualMerge = dsu.union(a, b);
      assert.equal(actualMerge, expectedMerge);

      if (expectedMerge) {
        const keep = oracleLabels[a];
        const drop = oracleLabels[b];
        oracleLabels = oracleLabels.map((label) => (label === drop ? keep : label));
      }
    } else if (roll < 0.78) {
      dsuCheckpoints.push(dsu.snapshot(`s-${step}`));
      oracleCheckpoints.push(oracleLabels.slice());
    } else if (roll < 0.94 && dsuCheckpoints.length > 0) {
      const idx = Math.floor(rng() * dsuCheckpoints.length);
      const cp = dsuCheckpoints[idx];
      dsu.rollback(cp);
      oracleLabels = oracleCheckpoints[idx].slice();
      dsuCheckpoints.length = idx + 1;
      oracleCheckpoints.length = idx + 1;
    } else {
      const a = Math.floor(rng() * n);
      const b = Math.floor(rng() * n);
      assert.equal(dsu.connected(a, b), oracleLabels[a] === oracleLabels[b]);
    }

    const distinct = new Set(oracleLabels).size;
    assert.equal(dsu.getComponentCount(), distinct);
    assert.ok(dsu.getMaxDepth() <= dsu.getHeightBound());
  }
});

test('large forest (n = 1024) maintains O(log n) height bound and exact full rollback', () => {
  const n = 1024;
  const dsu = new EcommerceStoreRollbackDsu(n);
  const cpBase = dsu.snapshot('base');

  // Bottom-up balanced merges produce maximum possible tree height log2(1024) = 10.
  for (let stride = 1; stride < n; stride *= 2) {
    for (let i = 0; i < n; i += stride * 2) {
      assert.equal(dsu.union(i, i + stride), true);
    }
  }

  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.getHeightBound(), 10);
  assert.equal(dsu.getMaxDepth(), 10);
  assert.equal(dsu.getHistoryDepth(), n - 1);
  assert.equal(dsu.findWithTrace(n - 1).steps, 10);

  assert.equal(dsu.rollback(cpBase), n - 1);
  assert.equal(dsu.getComponentCount(), n);
  assert.equal(dsu.getMaxDepth(), 0);
  assert.equal(dsu.getHistoryDepth(), 0);
});

test('preset scenarios execute cleanly with valid checkpoints', () => {
  for (const name of ['fraud', 'balanced', 'warehouses']) {
    const scenario = buildPresetScenario(name);
    const dsu = new EcommerceStoreRollbackDsu(scenario.nodeCount, {
      strategy: scenario.strategy,
    });
    for (const step of scenario.steps) {
      if (step.type === 'union') {
        assert.equal(dsu.union(step.a, step.b), true);
      } else {
        dsu.snapshot(step.label);
      }
    }
    assert.ok(dsu.getMaxDepth() <= dsu.getHeightBound());
    assert.ok(dsu.getCheckpoints().length > 0);
  }
});
