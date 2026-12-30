import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FESTIVAL_NODES,
  FestivalHubRollbackDsu,
} from './union-find-rollback.js';

/** Deterministic PRNG (mulberry32) for reproducible differential testing. */
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('initializes isolated singleton components for empty, singleton, and standard sizes', () => {
  const empty = new FestivalHubRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getHeightBound(), 0);
  assert.equal(empty.getMaxDepth(), 0);
  assert.deepEqual(empty.getForest(), []);
  assert.throws(() => empty.find(0), RangeError);

  const single = new FestivalHubRollbackDsu(1);
  assert.equal(single.getComponentCount(), 1);
  assert.equal(single.find(0), 0);
  assert.equal(single.getComponentSize(0), 1);
  assert.equal(single.getHeightBound(), 0);
  assert.equal(single.union(0, 0), false);
  assert.equal(single.getComponentCount(), 1);

  const dsu = new FestivalHubRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getHeightBound(), 2);
  assert.deepEqual(dsu.getParentArray(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(dsu.getRankArray(), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(dsu.getSizeArray(), [1, 1, 1, 1, 1, 1]);
  assert.equal(dsu.labels[0], FESTIVAL_NODES[0].code);
});

test('connected component merging obeys union-by-rank and union-by-size rules', () => {
  // Union by rank
  const rankDsu = new FestivalHubRollbackDsu(6, { strategy: 'rank' });
  assert.equal(rankDsu.union(0, 1), true); // tie: 1 under 0, rank[0] = 1
  assert.equal(rankDsu.getParent(1), 0);
  assert.equal(rankDsu.getRank(0), 1);
  assert.equal(rankDsu.getComponentSize(0), 2);
  assert.equal(rankDsu.getComponentCount(), 5);

  assert.equal(rankDsu.union(2, 0), true); // rank[2]=0 < rank[0]=1 -> 2 attaches under 0
  assert.equal(rankDsu.getParent(2), 0);
  assert.equal(rankDsu.getRank(0), 1);
  assert.equal(rankDsu.getComponentSize(2), 3);
  assert.equal(rankDsu.getComponentCount(), 4);
  assert.deepEqual(rankDsu.getComponentMembers(1), [0, 1, 2]);
  assert.equal(rankDsu.connected(1, 2), true);
  assert.equal(rankDsu.connected(1, 3), false);

  assert.equal(rankDsu.union(3, 4), true); // tie: 4 under 3, rank[3] = 1
  assert.equal(rankDsu.union(0, 3), true); // tie: 3 under 0, rank[0] = 2
  assert.equal(rankDsu.getParent(3), 0);
  assert.equal(rankDsu.getRank(0), 2);
  assert.equal(rankDsu.getComponentSize(4), 5);
  assert.equal(rankDsu.getComponentCount(), 2);

  // Union by size
  const sizeDsu = new FestivalHubRollbackDsu(5, { strategy: 'size' });
  assert.equal(sizeDsu.union(0, 1), true); // size 2 under 0
  assert.equal(sizeDsu.union(1, 2), true); // size 3 under 0
  assert.equal(sizeDsu.union(3, 4), true); // size 2 under 3
  assert.equal(sizeDsu.union(3, 0), true); // size[3]=2 < size[0]=3 -> 3 attaches under 0
  assert.equal(sizeDsu.getParent(3), 0);
  assert.equal(sizeDsu.getComponentSize(4), 5);
  assert.equal(sizeDsu.getComponentCount(), 1);
  assert.equal(sizeDsu.getRank(0), 0); // rank heuristic untouched in size mode
});

test('self-loop and redundant unions are idempotent and push no undo frames', () => {
  const dsu = new FestivalHubRollbackDsu(5);
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.history.length, 0);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getStats().redundantUnions, 1);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(1, 2), true);
  const parentSnap = dsu.getParentArray();
  const rankSnap = dsu.getRankArray();
  const sizeSnap = dsu.getSizeArray();
  const historyLen = dsu.history.length;

  assert.equal(dsu.union(0, 2), false);
  assert.equal(dsu.union(2, 0), false);
  assert.equal(dsu.union(1, 1), false);

  assert.deepEqual(dsu.getParentArray(), parentSnap);
  assert.deepEqual(dsu.getRankArray(), rankSnap);
  assert.deepEqual(dsu.getSizeArray(), sizeSnap);
  assert.equal(dsu.history.length, historyLen);
  assert.equal(dsu.getComponentCount(), 3);
  assert.equal(dsu.getStats().redundantUnions, 4);
});

test('find(x) does not perform path compression, preserving exact parent pointers', () => {
  const dsu = new FestivalHubRollbackDsu(4, { strategy: 'rank' });
  dsu.union(0, 1); // 1 -> 0 (rank[0] = 1)
  dsu.union(2, 3); // 3 -> 2 (rank[2] = 1)
  dsu.union(0, 2); // 2 -> 0 (rank[0] = 2); node 3 has depth 2

  assert.equal(dsu.getDepthOf(3), 2);
  assert.equal(dsu.getParent(3), 2);

  const trace = dsu.findWithTrace(3);
  assert.deepEqual(trace, { root: 0, path: [3, 2, 0], depth: 2, steps: 2 });
  assert.equal(dsu.find(3), 0);

  // Path must remain uncompressed after find()
  assert.equal(dsu.getParent(3), 2);
  assert.equal(dsu.getDepthOf(3), 2);
});

test('multi-step checkpoint rollback restores parent, rank, size, and components bit-for-bit', () => {
  const dsu = new FestivalHubRollbackDsu(8, { strategy: 'rank' });
  const cp0 = dsu.snapshot('baseline');
  const s0 = {
    parent: dsu.getParentArray(),
    rank: dsu.getRankArray(),
    size: dsu.getSizeArray(),
    count: dsu.getComponentCount(),
  };

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(2, 3), true);
  const cp1 = dsu.snapshot('pairs');
  const s1 = {
    parent: dsu.getParentArray(),
    rank: dsu.getRankArray(),
    size: dsu.getSizeArray(),
    count: dsu.getComponentCount(),
  };

  assert.equal(dsu.union(0, 2), true);
  assert.equal(dsu.union(4, 5), true);
  const cp2 = dsu.snapshot('stage-merge');
  const s2 = {
    parent: dsu.getParentArray(),
    rank: dsu.getRankArray(),
    size: dsu.getSizeArray(),
    count: dsu.getComponentCount(),
  };

  assert.equal(dsu.union(0, 4), true);
  assert.equal(dsu.union(6, 7), true);
  assert.equal(dsu.union(0, 6), true);
  assert.equal(dsu.getComponentCount(), 1);

  // Roll back to cp2 via integer token
  assert.equal(dsu.rollback(cp2), 3);
  assert.deepEqual(dsu.getParentArray(), s2.parent);
  assert.deepEqual(dsu.getRankArray(), s2.rank);
  assert.deepEqual(dsu.getSizeArray(), s2.size);
  assert.equal(dsu.getComponentCount(), s2.count);

  // Branch differently after rollback, then restore cp2 again (reusable checkpoint)
  assert.equal(dsu.union(6, 7), true);
  assert.equal(dsu.rollback({ historyLength: cp2 }), 1);
  assert.deepEqual(dsu.getParentArray(), s2.parent);
  assert.equal(dsu.getComponentCount(), s2.count);

  // Roll back to cp1: discards cp2
  assert.equal(dsu.rollback(cp1), 2);
  assert.deepEqual(dsu.getParentArray(), s1.parent);
  assert.deepEqual(dsu.getRankArray(), s1.rank);
  assert.deepEqual(dsu.getSizeArray(), s1.size);
  assert.equal(dsu.getComponentCount(), s1.count);
  assert.equal(dsu.getCheckpoints().length, 2);

  // Roll back to cp0: full initial restoration
  assert.equal(dsu.rollback(cp0), 2);
  assert.deepEqual(dsu.getParentArray(), s0.parent);
  assert.deepEqual(dsu.getRankArray(), s0.rank);
  assert.deepEqual(dsu.getSizeArray(), s0.size);
  assert.equal(dsu.getComponentCount(), s0.count);
  assert.equal(dsu.history.length, 0);
});

test('no-argument rollback steps backward across checkpoints and undoLast reverts one union', () => {
  const dsu = new FestivalHubRollbackDsu(6);
  dsu.snapshot('cp-0');
  dsu.union(0, 1);
  dsu.snapshot('cp-1');
  dsu.union(2, 3);
  dsu.union(4, 5);

  const undone = dsu.undoLast();
  assert.equal(undone.a, 4);
  assert.equal(undone.b, 5);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.undoLast().a, 2);
  assert.equal(dsu.getComponentCount(), 5);

  // Re-apply and step back using rollback() with no arguments
  dsu.union(2, 3);
  assert.equal(dsu.rollback(), 1); // back to cp-1 (history length 1)
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.rollback(), 1); // already at cp-1 -> pops cp-1, restores cp-0 (length 0)
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.rollback(), 0); // pops cp-0
  assert.equal(dsu.rollback(), 0); // empty stack
  assert.equal(dsu.undoLast(), null);
});

test('enforces O(log n) height bound <= floor(log2(n)) for both rank and size strategies', () => {
  const n = 512;
  const bound = Math.floor(Math.log2(n));

  for (const strategy of ['rank', 'size']) {
    const dsu = new FestivalHubRollbackDsu(n, { strategy });
    const cp0 = dsu.snapshot('empty');

    for (let step = 1; step < n; step *= 2) {
      for (let i = 0; i + step < n; i += step * 2) {
        assert.equal(dsu.union(i, i + step), true);
      }
      assert.ok(
        dsu.getMaxDepth() <= bound,
        `${strategy}: depth ${dsu.getMaxDepth()} exceeded floor(log2(${n}))=${bound}`
      );
    }

    assert.equal(dsu.getComponentCount(), 1);
    assert.equal(dsu.getComponentSize(0), n);
    assert.equal(dsu.getMaxDepth(), bound);

    assert.equal(dsu.rollback(cp0), n - 1);
    assert.equal(dsu.getComponentCount(), n);
    assert.equal(dsu.getMaxDepth(), 0);
  }
});

test('randomized differential test matches naive adjacency-clone oracle across 300 ops', () => {
  for (const strategy of ['rank', 'size']) {
    const rng = createRng(strategy === 'rank' ? 789801 : 789802);
    const n = 24;
    const dsu = new FestivalHubRollbackDsu(n, { strategy });

    let adj = Array.from({ length: n }, () => new Set());
    const oracleSnaps = [];
    const dsuSnaps = [];

    const cloneAdj = (graph) => graph.map((set) => new Set(set));
    const computeComponents = (graph) => {
      const group = new Array(n).fill(-1);
      let count = 0;
      for (let i = 0; i < n; i += 1) {
        if (group[i] !== -1) continue;
        const stack = [i];
        group[i] = count;
        while (stack.length > 0) {
          const cur = stack.pop();
          for (const next of graph[cur]) {
            if (group[next] === -1) {
              group[next] = count;
              stack.push(next);
            }
          }
        }
        count += 1;
      }
      return { count, group };
    };

    for (let step = 0; step < 300; step += 1) {
      const roll = rng();
      if (roll < 0.55) {
        const a = Math.floor(rng() * n);
        const b = Math.floor(rng() * n);
        const before = computeComponents(adj);
        const expected = before.group[a] !== before.group[b];
        assert.equal(dsu.union(a, b), expected);
        if (expected) {
          adj[a].add(b);
          adj[b].add(a);
        }
      } else if (roll < 0.78) {
        const cp = dsu.snapshot(`snap-${step}`);
        dsuSnaps.push(cp);
        oracleSnaps.push({
          adj: cloneAdj(adj),
          parent: dsu.getParentArray(),
          rank: dsu.getRankArray(),
          size: dsu.getSizeArray(),
        });
      } else if (dsuSnaps.length > 0) {
        const pick = Math.floor(rng() * dsuSnaps.length);
        const cp = dsuSnaps[pick];
        const expected = oracleSnaps[pick];
        dsu.rollback(cp);
        dsuSnaps.length = pick + 1;
        oracleSnaps.length = pick + 1;
        adj = cloneAdj(expected.adj);

        assert.deepEqual(dsu.getParentArray(), expected.parent);
        assert.deepEqual(dsu.getRankArray(), expected.rank);
        assert.deepEqual(dsu.getSizeArray(), expected.size);
      }

      const oracle = computeComponents(adj);
      assert.equal(dsu.getComponentCount(), oracle.count);
      assert.ok(dsu.getMaxDepth() <= dsu.getHeightBound());

      for (let i = 0; i < 6; i += 1) {
        const u = Math.floor(rng() * n);
        const v = Math.floor(rng() * n);
        assert.equal(dsu.connected(u, v), oracle.group[u] === oracle.group[v]);
      }
    }
  }
});

test('validates arguments, protects internal arrays from mutation, and reports forest structure', () => {
  assert.throws(() => new FestivalHubRollbackDsu(-1), RangeError);
  assert.throws(() => new FestivalHubRollbackDsu(3.5), RangeError);
  assert.throws(() => new FestivalHubRollbackDsu(3, { strategy: 'invalid' }), RangeError);
  assert.throws(() => new FestivalHubRollbackDsu(3, { labels: ['A', 'B'] }), RangeError);

  const dsu = new FestivalHubRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.find(1.2), RangeError);
  assert.throws(() => dsu.union(0, 99), RangeError);
  assert.throws(() => dsu.union(Number.NaN, 0), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(5), RangeError);
  assert.throws(() => dsu.rollback(0.5), RangeError);
  assert.throws(() => dsu.rollback(null), RangeError);
  assert.throws(() => dsu.setStrategy('path-compress'), RangeError);

  const p = dsu.getParentArray();
  const r = dsu.getRankArray();
  const s = dsu.getSizeArray();
  p[0] = 999;
  r[0] = 999;
  s[0] = 999;
  assert.equal(dsu.getParent(0), 0);
  assert.equal(dsu.getRank(0), 0);
  assert.equal(dsu.getSize(0), 1);

  dsu.union(0, 1);
  dsu.snapshot('after-merge');
  const hist = dsu.getHistory();
  const cps = dsu.getCheckpoints();
  hist[0].parent = 999;
  cps[0].label = 'mutated';
  assert.equal(dsu.getHistory()[0].parent, 0);
  assert.equal(dsu.getCheckpoints()[0].label, 'after-merge');

  const forest = dsu.getForest();
  assert.equal(forest.length, 3);
  assert.equal(forest[0].id, 0);
  assert.equal(forest[0].size, 2);
  assert.equal(forest[0].children.length, 1);
  assert.equal(forest[0].children[0].id, 1);

  assert.equal(dsu.setStrategy('size'), 4);
  assert.equal(dsu.strategy, 'size');
  assert.equal(dsu.getHistory().length, 0);
  assert.equal(dsu.getCheckpoints().length, 0);
});
