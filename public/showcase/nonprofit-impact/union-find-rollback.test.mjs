import test from 'node:test';
import assert from 'node:assert/strict';
import { COALITION_SITES, NonprofitImpactRollbackDsu } from './union-find-rollback.js';

/**
 * Deterministic PRNG (Mulberry32) for reproducible randomized differential testing.
 */
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Independent naive graph-component reference oracle used to validate rollback semantics.
 */
function createNaiveOracle(n) {
  let edges = [];
  const checkpoints = [];

  const getComponentMap = () => {
    const adj = Array.from({ length: n }, () => []);
    for (const [u, v] of edges) {
      adj[u].push(v);
      adj[v].push(u);
    }
    const comp = new Array(n).fill(-1);
    let count = 0;
    for (let i = 0; i < n; i++) {
      if (comp[i] !== -1) continue;
      const stack = [i];
      comp[i] = count;
      while (stack.length > 0) {
        const cur = stack.pop();
        for (const nxt of adj[cur]) {
          if (comp[nxt] === -1) {
            comp[nxt] = count;
            stack.push(nxt);
          }
        }
      }
      count += 1;
    }
    return { comp, count };
  };

  return {
    union(a, b) {
      const { comp } = getComponentMap();
      if (comp[a] === comp[b]) return false;
      edges.push([a, b]);
      return true;
    },
    connected(a, b) {
      const { comp } = getComponentMap();
      return comp[a] === comp[b];
    },
    snapshot() {
      const len = edges.length;
      checkpoints.push(len);
      return len;
    },
    rollback(target) {
      const resolved =
        target !== undefined
          ? target
          : checkpoints.length > 0
            ? checkpoints.pop()
            : 0;
      edges = edges.slice(0, resolved);
      while (checkpoints.length > 0 && checkpoints[checkpoints.length - 1] > resolved) {
        checkpoints.pop();
      }
      return getComponentMap().count;
    },
    stepBack() {
      if (edges.length === 0) return null;
      edges.pop();
      while (checkpoints.length > 0 && checkpoints[checkpoints.length - 1] > edges.length) {
        checkpoints.pop();
      }
      return true;
    },
    getComponentCount() {
      return getComponentMap().count;
    },
    getComponentSize(x) {
      const { comp } = getComponentMap();
      const target = comp[x];
      let sz = 0;
      for (const c of comp) {
        if (c === target) sz += 1;
      }
      return sz;
    },
  };
}

test('initializes isolated singleton components and validates constructor options', () => {
  assert.ok(Array.isArray(COALITION_SITES) && COALITION_SITES.length >= 16);

  const dsu = new NonprofitImpactRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.strategy, 'rank');
  assert.deepEqual(dsu.getParentArray(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(dsu.getRankArray(), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(dsu.getSizeArray(), [1, 1, 1, 1, 1, 1]);
  assert.equal(dsu.getMaxDepth(), 0);

  for (let i = 0; i < 6; i++) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getComponentSize(i), 1);
    assert.deepEqual(dsu.getPathToRoot(i), [i]);
  }

  const empty = new NonprofitImpactRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getMaxDepth(), 0);
  assert.deepEqual(empty.getComponents(), []);
  assert.throws(() => empty.find(0), RangeError);

  assert.throws(() => new NonprofitImpactRollbackDsu(-1), RangeError);
  assert.throws(() => new NonprofitImpactRollbackDsu(4.5), RangeError);
  assert.throws(() => new NonprofitImpactRollbackDsu(4, { strategy: 'compress' }), RangeError);
  assert.throws(() => new NonprofitImpactRollbackDsu(4, { labels: ['only-one'] }), RangeError);
});

test('connected component merging and self-loop / redundant union idempotency', () => {
  const dsu = new NonprofitImpactRollbackDsu(6);

  // Self-loop must be a strict no-op
  assert.equal(dsu.union(3, 3), false);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getHistory().length, 0);

  // Distinct merge succeeds
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getComponentSize(0), 2);
  assert.equal(dsu.getComponentSize(1), 2);
  assert.equal(dsu.getHistory().length, 1);

  // Direct reverse & duplicate unions are idempotent no-ops
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistory().length, 1);

  // Transitive redundant union is also a no-op
  assert.equal(dsu.union(1, 2), true);
  assert.equal(dsu.connected(0, 2), true);
  assert.equal(dsu.union(0, 2), false);
  assert.equal(dsu.union(2, 0), false);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getHistory().length, 2);
  assert.equal(dsu.getStats().redundantUnions, 5);
});

test('union-by-rank updates rank only on equal ties and omits path compression', () => {
  const dsu = new NonprofitImpactRollbackDsu(8, { strategy: 'rank' });

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(2, 3), true);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getRank(2), 1);

  // Equal rank tie increments winning root rank to 2
  assert.equal(dsu.union(0, 2), true);
  assert.equal(dsu.getRank(0), 2);
  assert.equal(dsu.getParent(3), 2);
  assert.equal(dsu.getParent(2), 0);
  assert.equal(dsu.getDepth(3), 2);

  // find(3) must NOT compress parent[3] to 0
  assert.equal(dsu.find(3), 0);
  assert.equal(dsu.getParent(3), 2);
  assert.deepEqual(dsu.getPathToRoot(3), [3, 2, 0]);

  // Smaller-rank root attaches under larger-rank root without incrementing rank
  assert.equal(dsu.union(4, 3), true);
  assert.equal(dsu.getParent(4), 0);
  assert.equal(dsu.getRank(0), 2);
  assert.equal(dsu.getComponentSize(4), 5);
});

test('union-by-size attaches smaller component under larger and restores cleanly on rollback', () => {
  const dsu = new NonprofitImpactRollbackDsu(7, { strategy: 'size' });

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(0, 2), true);
  const cp = dsu.snapshot('Size-3 Hub');
  const before = dsu.getState();

  // Component {3, 4} has size 2 < 3, so root 3 attaches under root 0
  assert.equal(dsu.union(3, 4), true);
  assert.equal(dsu.union(4, 2), true);
  assert.equal(dsu.getParent(3), 0);
  assert.equal(dsu.getComponentSize(4), 5);
  assert.equal(dsu.getRank(0), 2); // exact height: 4 -> 3 -> 0

  assert.equal(dsu.rollback(cp), before.components);
  assert.deepEqual(dsu.getParentArray(), before.parent);
  assert.deepEqual(dsu.getRankArray(), before.rank);
  assert.deepEqual(dsu.getSizeArray(), before.size);
  assert.equal(dsu.connected(3, 0), false);
});

test('multi-step rollback restores exact state across checkpoints and supports reuse', () => {
  const dsu = new NonprofitImpactRollbackDsu(10, { strategy: 'rank' });

  const cp0 = dsu.snapshot('Initial');
  const s0 = dsu.getState();

  dsu.union(0, 1);
  dsu.union(2, 3);
  const cp1 = dsu.snapshot('Phase 1');
  const s1 = dsu.getState();
  assert.equal(cp1, 2);
  assert.equal(cp1, s1.history.length);

  dsu.union(0, 2);
  dsu.union(4, 5);
  const cp2 = dsu.snapshot('Phase 2');
  const s2 = dsu.getState();

  // Redundant union after cp2 must not shift history length
  assert.equal(dsu.union(1, 3), false);
  dsu.union(6, 7);
  dsu.union(0, 6);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.connected(3, 7), true);

  // Explicit rollback to cp2 keeps cp2 reusable
  assert.equal(dsu.rollback(cp2), s2.components);
  assert.deepEqual(dsu.getParentArray(), s2.parent);
  assert.deepEqual(dsu.getRankArray(), s2.rank);
  assert.deepEqual(dsu.getSizeArray(), s2.size);
  assert.equal(dsu.connected(3, 7), false);
  assert.equal(dsu.getCheckpoints().length, 3);

  // Divergent branch then rollback to cp2 via checkpoint metadata object
  dsu.union(8, 9);
  dsu.union(5, 9);
  assert.equal(dsu.connected(4, 8), true);
  const cp2Meta = dsu.getCheckpoints()[2];
  assert.equal(dsu.rollback(cp2Meta), s2.components);
  assert.equal(dsu.connected(4, 8), false);
  assert.deepEqual(dsu.getParentArray(), s2.parent);

  // Omitted argument pops checkpoints LIFO (cp2, then cp1, then cp0)
  dsu.union(0, 4);
  assert.equal(dsu.rollback(), s2.components); // pops cp2
  assert.equal(dsu.getCheckpoints().length, 2);
  assert.equal(dsu.rollback(), s1.components); // pops cp1
  assert.deepEqual(dsu.getParentArray(), s1.parent);
  assert.deepEqual(dsu.getRankArray(), s1.rank);
  assert.deepEqual(dsu.getSizeArray(), s1.size);
  assert.equal(dsu.connected(0, 3), false);
  assert.equal(dsu.connected(4, 5), false);
  assert.equal(dsu.rollback(cp0), s0.components);
  assert.deepEqual(dsu.getParentArray(), s0.parent);
  assert.deepEqual(dsu.getRankArray(), s0.rank);
  assert.deepEqual(dsu.getSizeArray(), s0.size);
  assert.equal(dsu.getHistory().length, 0);
});

test('stepBack undoes one merge at a time and trims invalidated checkpoints', () => {
  const dsu = new NonprofitImpactRollbackDsu(6);
  assert.equal(dsu.stepBack(), null);

  dsu.union(0, 1);
  dsu.union(2, 3);
  dsu.snapshot('After 2 merges');
  dsu.union(1, 3);
  dsu.snapshot('After 3 merges');

  const op3 = dsu.stepBack();
  assert.equal(op3.a, 1);
  assert.equal(op3.b, 3);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.getCheckpoints().length, 1);

  const op2 = dsu.stepBack();
  assert.equal(op2.a, 2);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getCheckpoints().length, 0);

  // Rolling back with empty checkpoint stack reverts all remaining merges to op #0
  assert.equal(dsu.rollback(), 6);
  assert.deepEqual(dsu.getParentArray(), [0, 1, 2, 3, 4, 5]);
});

test('rejects invalid rollback checkpoints and out-of-bounds nodes without corrupting state', () => {
  const dsu = new NonprofitImpactRollbackDsu(5);
  dsu.union(0, 1);
  dsu.union(2, 3);
  const snapshotBefore = dsu.getState();

  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(3), RangeError);
  assert.throws(() => dsu.rollback(1.5), RangeError);
  assert.throws(() => dsu.rollback(Number.NaN), RangeError);
  assert.throws(() => dsu.rollback(null), RangeError);
  assert.throws(() => dsu.rollback('1'), RangeError);
  assert.throws(() => dsu.rollback({ historyLength: 99 }), RangeError);

  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(5), RangeError);
  assert.throws(() => dsu.union(0, 9), RangeError);
  assert.throws(() => dsu.connected(2, -3), RangeError);
  assert.throws(() => dsu.getRank(5), RangeError);
  assert.throws(() => dsu.getParent(5), RangeError);
  assert.throws(() => dsu.getPathToRoot(5), RangeError);
  assert.throws(() => dsu.getDepth(5), RangeError);
  assert.throws(() => dsu.getComponentSize(5), RangeError);

  // Verify zero mutation after errors
  assert.deepEqual(dsu.getParentArray(), snapshotBefore.parent);
  assert.deepEqual(dsu.getRankArray(), snapshotBefore.rank);
  assert.deepEqual(dsu.getSizeArray(), snapshotBefore.size);
  assert.equal(dsu.getComponentCount(), snapshotBefore.components);
});

test('preserves O(log n) worst-case tree height under adversarial binomial merges', () => {
  const n = 64;
  const bound = Math.floor(Math.log2(n));

  for (const strategy of ['rank', 'size']) {
    const dsu = new NonprofitImpactRollbackDsu(n, { strategy });
    for (let step = 1; step < n; step *= 2) {
      for (let i = 0; i < n; i += step * 2) {
        dsu.union(i, i + step);
      }
      assert.ok(
        dsu.getMaxDepth() <= bound,
        `strategy=${strategy} exceeded log2 height bound at step=${step}: ${dsu.getMaxDepth()} > ${bound}`
      );
    }
    assert.equal(dsu.getComponentCount(), 1);
    assert.equal(dsu.getMaxDepth(), bound);
  }
});

test('getters return defensive copies and reset clears all history and checkpoints', () => {
  const dsu = new NonprofitImpactRollbackDsu(5, {
    labels: ['A', 'B', 'C', 'D', 'E'],
  });
  dsu.union(0, 1);
  dsu.snapshot('First');

  const parents = dsu.getParentArray();
  const ranks = dsu.getRankArray();
  const sizes = dsu.getSizeArray();
  const hist = dsu.getHistory();
  const cps = dsu.getCheckpoints();
  const state = dsu.getState();

  parents[0] = 999;
  ranks[0] = 999;
  sizes[0] = 999;
  hist.push({ fake: true });
  cps[0].label = 'MUTATED';
  state.labels[0] = 'X';

  assert.equal(dsu.getParent(0), 0);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getComponentSize(0), 2);
  assert.equal(dsu.getHistory().length, 1);
  assert.equal(dsu.getCheckpoints()[0].label, 'First');
  assert.equal(dsu.getState().labels[0], 'A');

  assert.equal(dsu.reset(), 5);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistory().length, 0);
  assert.equal(dsu.getCheckpoints().length, 0);
  assert.equal(dsu.getStats().redundantUnions, 0);
  assert.equal(dsu.getStats().rollbackCount, 0);
});

test('randomized differential test matches naive oracle for rank and size strategies', () => {
  for (const [strategy, seed] of [
    ['rank', 0x7958cafe],
    ['size', 0x7958beef],
  ]) {
    const n = 24;
    const dsu = new NonprofitImpactRollbackDsu(n, { strategy });
    const oracle = createNaiveOracle(n);
    const rng = createRng(seed);
    const saved = [];

    for (let step = 0; step < 350; step++) {
      const roll = rng();
      if (roll < 0.58) {
        const a = Math.floor(rng() * n);
        const b = Math.floor(rng() * n);
        assert.equal(dsu.union(a, b), oracle.union(a, b), `union(${a},${b}) mismatch at step ${step}`);
      } else if (roll < 0.72) {
        const cp = dsu.snapshot(`cp-${step}`);
        assert.equal(cp, oracle.snapshot());
        saved.push(cp);
      } else if (roll < 0.86) {
        if (saved.length > 0 && rng() < 0.5) {
          const idx = Math.floor(rng() * saved.length);
          const target = saved[idx];
          if (target <= dsu.history.length) {
            assert.equal(dsu.rollback(target), oracle.rollback(target));
            for (let i = saved.length - 1; i >= 0; i--) {
              if (saved[i] > target) saved.splice(i, 1);
            }
          }
        } else {
          assert.equal(dsu.rollback(), oracle.rollback());
          while (saved.length > 0 && saved[saved.length - 1] > dsu.history.length) {
            saved.pop();
          }
        }
      } else {
        assert.equal(Boolean(dsu.stepBack()), Boolean(oracle.stepBack()));
        while (saved.length > 0 && saved[saved.length - 1] > dsu.history.length) {
          saved.pop();
        }
      }

      assert.equal(dsu.getComponentCount(), oracle.getComponentCount());
      assert.ok(dsu.getMaxDepth() <= Math.floor(Math.log2(n)));

      for (let i = 0; i < n; i++) {
        assert.equal(dsu.getComponentSize(i), oracle.getComponentSize(i));
      }
      for (let q = 0; q < 6; q++) {
        const u = Math.floor(rng() * n);
        const v = Math.floor(rng() * n);
        assert.equal(dsu.connected(u, v), oracle.connected(u, v));
      }
    }
  }
});
