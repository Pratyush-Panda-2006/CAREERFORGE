import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AutomotiveHypercarRollbackDsu,
  DEFAULT_HYPERCAR_SUBSYSTEMS
} from './union-find-rollback.js';

test('initial state tracks isolated components and supports empty DSU (size 0)', () => {
  const empty = new AutomotiveHypercarRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getHistoryLength(), 0);
  assert.equal(empty.rollback(), 0);
  assert.throws(() => empty.find(0), RangeError);

  const dsu = new AutomotiveHypercarRollbackDsu(5, {
    labels: DEFAULT_HYPERCAR_SUBSYSTEMS.slice(0, 5)
  });
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistoryLength(), 0);
  for (let i = 0; i < 5; i += 1) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getRank(i), 0);
    assert.equal(dsu.getComponentSize(i), 1);
  }
});

test('connected component merging and self-loop/redundant union idempotency', () => {
  const dsu = new AutomotiveHypercarRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getComponentSize(0), 2);
  assert.equal(dsu.getHistoryLength(), 1);

  // Redundant unions (both orders) and self-loops must be idempotent no-ops
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.union(0, 0), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistoryLength(), 1);

  // Transitive merge
  assert.equal(dsu.union(1, 3), true);
  assert.equal(dsu.union(0, 3), false);
  assert.equal(dsu.find(0), dsu.find(3));
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getComponentSize(3), 3);
});

test('union-by-rank keeps height <= floor(log2(n)) and find() avoids path compression', () => {
  const n = 16;
  const dsu = new AutomotiveHypercarRollbackDsu(n, { strategy: 'rank' });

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

  const deepNode = 15;
  const parentBefore = forest.nodes[deepNode].parent;
  const pathInfo = dsu.findWithPath(deepNode);
  assert.ok(pathInfo.depth >= 2, 'expected non-flat tree to verify non-compressing find');
  assert.equal(pathInfo.root, dsu.find(deepNode));
  assert.equal(dsu.getForestState().nodes[deepNode].parent, parentBefore);
});

test('union-by-size attaches smaller component under larger leader and rolls back cleanly', () => {
  const dsu = new AutomotiveHypercarRollbackDsu(6, { strategy: 'size' });
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(1, 2), true);
  const bigLeader = dsu.find(0);
  assert.equal(dsu.getComponentSize(bigLeader), 3);

  assert.equal(dsu.union(3, 4), true);
  const smallLeader = dsu.find(3);
  assert.equal(dsu.getComponentSize(smallLeader), 2);

  // Passing smallLeader first still attaches it under bigLeader
  assert.equal(dsu.union(smallLeader, bigLeader), true);
  assert.equal(dsu.find(smallLeader), bigLeader);
  assert.equal(dsu.getComponentSize(bigLeader), 5);

  const cp = dsu.snapshot('pre-final-merge');
  assert.equal(dsu.union(5, 0), true);
  assert.equal(dsu.getComponentCount(), 1);

  assert.equal(dsu.rollback(cp), 1);
  assert.equal(dsu.getComponentCount(), 2);
  assert.equal(dsu.getComponentSize(5), 1);
  assert.equal(dsu.getComponentSize(bigLeader), 5);
});

test('multi-step rollback restores exact forest structure, ranks, sizes, and supports re-branching', () => {
  const dsu = new AutomotiveHypercarRollbackDsu(8);
  const cp0 = dsu.snapshot('initial');

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(2, 3), true);
  const cp1 = dsu.snapshot('two-pairs');
  const stateAtCp1 = dsu.getForestState();

  assert.equal(dsu.union(0, 2), true); // rank tie increments root rank
  assert.equal(dsu.union(1, 3), false); // redundant union does not advance history
  const cp2 = dsu.snapshot('quad');
  const stateAtCp2 = dsu.getForestState();

  assert.equal(dsu.union(4, 5), true);
  assert.equal(dsu.union(6, 7), true);
  assert.equal(dsu.union(4, 6), true);
  assert.equal(dsu.union(0, 4), true);
  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.getHistoryLength(), 7);

  // Roll back to cp2 (4 merges reverted)
  assert.equal(dsu.rollback(cp2), 4);
  assert.deepEqual(dsu.getForestState(), stateAtCp2);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(0, 4), false);

  // Roll back to cp1 (1 merge reverted; root rank decreases back to 1)
  assert.equal(dsu.rollback(cp1), 1);
  assert.deepEqual(dsu.getForestState(), stateAtCp1);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getComponentSize(0), 2);
  assert.equal(dsu.connected(0, 2), false);

  // Re-branch after rollback
  assert.equal(dsu.union(1, 4), true);
  assert.equal(dsu.connected(0, 4), true);
  assert.equal(dsu.getComponentCount(), 5);

  // Roll back to cp0 restores all singletons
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
  const dsu = new AutomotiveHypercarRollbackDsu(5);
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

  // Calling rollback to the same depth is an idempotent 0-op revert
  assert.equal(dsu.rollback(1), 0);
  assert.equal(dsu.getComponentCount(), 4);

  assert.equal(dsu.rollback(), 1); // pops cp-a
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(0, 1), false);

  // Empty stack returns 0 cleanly
  assert.equal(dsu.rollback(), 0);
  assert.equal(dsu.getComponentCount(), 5);
});

test('getCheckpoints and getHistory return defensive copies', () => {
  const dsu = new AutomotiveHypercarRollbackDsu(4);
  dsu.snapshot('baseline');
  dsu.union(0, 1);

  const cps = dsu.getCheckpoints();
  cps[0].label = 'mutated';
  cps.push({ id: 99, label: 'fake', token: 0, historyLength: 0, components: 4 });
  assert.equal(dsu.getCheckpoints().length, 1);
  assert.equal(dsu.getCheckpoints()[0].label, 'baseline');

  const hist = dsu.getHistory();
  hist[0].prevComponents = 999;
  hist.pop();
  assert.equal(dsu.getHistory().length, 1);
  assert.equal(dsu.getHistory()[0].prevComponents, 4);
});

test('validates constructor options, node bounds, and rollback tokens', () => {
  assert.throws(() => new AutomotiveHypercarRollbackDsu(-1), RangeError);
  assert.throws(() => new AutomotiveHypercarRollbackDsu(3.5), RangeError);
  assert.throws(() => new AutomotiveHypercarRollbackDsu(4, { strategy: 'bogus' }), RangeError);

  const dsu = new AutomotiveHypercarRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.find(1.5), RangeError);
  assert.throws(() => dsu.union(0, 12), RangeError);

  const cp0 = dsu.snapshot('start');
  dsu.union(0, 1);
  const cpFuture = dsu.snapshot('after-merge');
  dsu.rollback(cp0);

  // Future checkpoint was pruned and is now out of range
  assert.equal(dsu.getCheckpoints().length, 1);
  assert.throws(() => dsu.rollback(cpFuture), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(0.5), RangeError);
  assert.throws(() => dsu.rollback('0'), TypeError);
});

for (const strategy of ['rank', 'size']) {
  test(`differential fuzz test (${strategy}) matches naive equivalence snapshots`, () => {
    const n = 12;
    const dsu = new AutomotiveHypercarRollbackDsu(n, { strategy });
    let seed = strategy === 'rank' ? 1337 : 7331;
    const nextInt = (max) => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed % max;
    };

    let ref = Array.from({ length: n }, (_, i) => i);
    const snapshots = [];

    for (let step = 0; step < 300; step += 1) {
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

      assert.equal(dsu.getComponentCount(), new Set(ref).size);
      const forest = dsu.getForestState();
      assert.ok(forest.maxDepth <= Math.floor(Math.log2(n)));

      for (let i = 0; i < n; i += 1) {
        for (let j = i + 1; j < n; j += 1) {
          assert.equal(dsu.connected(i, j), ref[i] === ref[j]);
        }
      }
    }
  });
}
