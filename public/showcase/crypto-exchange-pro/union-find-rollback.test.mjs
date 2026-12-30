import test from 'node:test';
import assert from 'node:assert/strict';
import { CryptoExchangeProRollbackDsu } from './union-find-rollback.js';

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('initialization creates singleton components and validates constructor arguments', () => {
  const dsu = new CryptoExchangeProRollbackDsu(6);
  assert.equal(dsu.size, 6);
  assert.equal(dsu.strategy, 'rank');
  assert.equal(dsu.getComponentCount(), 6);
  assert.deepEqual(dsu.getParentArray(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(dsu.getRankArray(), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(dsu.getSizeArray(), [1, 1, 1, 1, 1, 1]);

  for (let i = 0; i < 6; i++) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getComponentSize(i), 1);
    assert.equal(dsu.getDepth(i), 0);
  }

  const empty = new CryptoExchangeProRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getMaxDepth(), 0);
  assert.equal(empty.getHeightBound(), 0);
  assert.throws(() => empty.find(0), RangeError);

  assert.throws(() => new CryptoExchangeProRollbackDsu(-1), RangeError);
  assert.throws(() => new CryptoExchangeProRollbackDsu(2.5), RangeError);
  assert.throws(() => new CryptoExchangeProRollbackDsu(4, { strategy: 'invalid' }), RangeError);
  assert.throws(() => new CryptoExchangeProRollbackDsu(4, { labels: ['only-one'] }), RangeError);
});

test('connected component merging and self-loop / redundant union idempotency', () => {
  const dsu = new CryptoExchangeProRollbackDsu(6);

  // Self-loop must be a strict no-op
  assert.equal(dsu.union(3, 3), false);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getHistory().length, 0);

  // Merge (0, 1)
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getComponentSize(0), 2);
  assert.equal(dsu.getComponentSize(1), 2);
  assert.equal(dsu.getHistory().length, 1);

  // Duplicate and reversed unions must be idempotent no-ops
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistory().length, 1);

  // Transitive redundant union must be a no-op
  assert.equal(dsu.union(1, 2), true);
  assert.equal(dsu.union(0, 2), false);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getHistory().length, 2);
  assert.equal(dsu.getStats().redundantUnions, 4);
  assert.equal(dsu.getStats().merges, 2);
});

test('union-by-rank increments rank only on equal-rank ties and skips path compression', () => {
  const dsu = new CryptoExchangeProRollbackDsu(8, { strategy: 'rank' });

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(2, 3), true);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getRank(2), 1);

  // Equal rank merge -> root 0 promoted to rank 2, node 3 has depth 2 (3 -> 2 -> 0)
  assert.equal(dsu.union(0, 2), true);
  assert.equal(dsu.getRank(0), 2);
  assert.equal(dsu.getParent(2), 0);
  assert.equal(dsu.getParent(3), 2);
  assert.equal(dsu.getDepth(3), 2);

  // find(3) must NOT compress parent[3]
  assert.equal(dsu.find(3), 0);
  assert.equal(dsu.getParent(3), 2);
  assert.deepEqual(dsu.getPathToRoot(3), [3, 2, 0]);

  // Merging lower-rank singleton (4, rank 0) into rank-2 tree does not increase rank
  assert.equal(dsu.union(4, 3), true);
  assert.equal(dsu.getParent(4), 0);
  assert.equal(dsu.getRank(0), 2);
  assert.equal(dsu.getComponentSize(0), 5);
});

test('union-by-size attaches smaller tree under larger tree without path compression', () => {
  const dsu = new CryptoExchangeProRollbackDsu(6, { strategy: 'size' });

  assert.equal(dsu.union(0, 1), true); // size 2 at root 0
  assert.equal(dsu.union(1, 2), true); // size 3 at root 0
  assert.equal(dsu.union(3, 4), true); // size 2 at root 3

  // Attach smaller tree (root 3, size 2) under larger tree (root 0, size 3)
  assert.equal(dsu.union(3, 2), true);
  assert.equal(dsu.find(4), 0);
  assert.equal(dsu.getParent(3), 0);
  assert.equal(dsu.getParent(4), 3);
  assert.equal(dsu.getComponentSize(4), 5);
  assert.deepEqual(dsu.getPathToRoot(4), [4, 3, 0]);
});

test('multi-step checkpoint rollback restores exact parent, rank, size, and component count', () => {
  const dsu = new CryptoExchangeProRollbackDsu(8);
  const cp0 = dsu.snapshot('init');

  const state0 = {
    parent: dsu.getParentArray(),
    rank: dsu.getRankArray(),
    size: dsu.getSizeArray(),
    count: dsu.getComponentCount(),
  };

  dsu.union(0, 1);
  dsu.union(2, 3);
  const cp1 = dsu.snapshot('pairs');
  const state1 = {
    parent: dsu.getParentArray(),
    rank: dsu.getRankArray(),
    size: dsu.getSizeArray(),
    count: dsu.getComponentCount(),
  };

  dsu.union(0, 2);
  dsu.union(4, 5);
  const cp2 = dsu.snapshot('quads');
  const state2 = {
    parent: dsu.getParentArray(),
    rank: dsu.getRankArray(),
    size: dsu.getSizeArray(),
    count: dsu.getComponentCount(),
  };

  dsu.union(0, 4);
  dsu.union(6, 7);
  dsu.union(0, 6);
  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.connected(3, 7), true);

  // Roll back to cp2 (undo 3 merges)
  assert.equal(dsu.rollback(cp2), 3);
  assert.deepEqual(dsu.getParentArray(), state2.parent);
  assert.deepEqual(dsu.getRankArray(), state2.rank);
  assert.deepEqual(dsu.getSizeArray(), state2.size);
  assert.equal(dsu.getComponentCount(), state2.count);
  assert.equal(dsu.connected(3, 7), false);

  // Branch from cp2 with a different merge, then roll back to cp2 again
  dsu.union(5, 7);
  assert.equal(dsu.connected(4, 7), true);
  assert.equal(dsu.rollback(cp2), 1);
  assert.equal(dsu.connected(4, 7), false);
  assert.deepEqual(dsu.getParentArray(), state2.parent);

  // Multi-step rollback to cp1 and cp0
  assert.equal(dsu.rollback(cp1), 2);
  assert.deepEqual(dsu.getParentArray(), state1.parent);
  assert.deepEqual(dsu.getRankArray(), state1.rank);
  assert.deepEqual(dsu.getSizeArray(), state1.size);
  assert.equal(dsu.getComponentCount(), state1.count);

  assert.equal(dsu.rollback(cp0), 2);
  assert.deepEqual(dsu.getParentArray(), state0.parent);
  assert.deepEqual(dsu.getRankArray(), state0.rank);
  assert.deepEqual(dsu.getSizeArray(), state0.size);
  assert.equal(dsu.getComponentCount(), state0.count);
  assert.equal(dsu.getHistory().length, 0);
});

test('rollback without explicit argument restores latest checkpoint and undoLast pops one merge', () => {
  const dsu = new CryptoExchangeProRollbackDsu(5);
  assert.equal(dsu.rollback(), 0);
  assert.equal(dsu.undoLast(), null);

  dsu.union(0, 1);
  dsu.snapshot('after-0-1');
  dsu.union(1, 2);
  dsu.union(3, 4);
  assert.equal(dsu.getComponentCount(), 2);

  const undone = dsu.undoLast();
  assert.equal(undone.child, 4);
  assert.equal(undone.parent, 3);
  assert.equal(dsu.getComponentCount(), 3);

  assert.equal(dsu.rollback(), 1);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(0, 2), false);
});

test('balanced power-of-two unions obey exact O(log n) height bound and roll back cleanly', () => {
  for (const strategy of ['rank', 'size']) {
    const n = 16;
    const dsu = new CryptoExchangeProRollbackDsu(n, { strategy });
    const cp0 = dsu.snapshot('empty');
    const bound = dsu.getHeightBound();
    assert.equal(bound, 4);

    for (let step = 1; step < n; step *= 2) {
      for (let i = 0; i < n; i += step * 2) {
        assert.equal(dsu.union(i, i + step), true);
      }
      assert.ok(dsu.getMaxDepth() <= bound);
    }

    assert.equal(dsu.getComponentCount(), 1);
    assert.equal(dsu.getMaxDepth(), bound);

    dsu.rollback(cp0);
    assert.equal(dsu.getComponentCount(), n);
    assert.equal(dsu.getMaxDepth(), 0);
    assert.equal(dsu.getHistory().length, 0);
  }
});

test('randomized differential test matches naive full-state oracle across rank and size modes', () => {
  for (const strategy of ['rank', 'size']) {
    const rng = createRng(strategy === 'rank' ? 7983001 : 7983002);
    const n = 20;
    const dsu = new CryptoExchangeProRollbackDsu(n, { strategy });

    const oracleSnapshots = [];
    const dsuSnapshots = [];
    let oracleAdj = Array.from({ length: n }, () => new Set());

    const cloneAdj = (adj) => adj.map((s) => new Set(s));
    const computeComponents = () => {
      const seen = new Array(n).fill(false);
      const group = new Array(n).fill(-1);
      let count = 0;
      for (let i = 0; i < n; i++) {
        if (seen[i]) continue;
        const stack = [i];
        seen[i] = true;
        group[i] = count;
        while (stack.length > 0) {
          const cur = stack.pop();
          for (const next of oracleAdj[cur]) {
            if (!seen[next]) {
              seen[next] = true;
              group[next] = count;
              stack.push(next);
            }
          }
        }
        count += 1;
      }
      return { count, group };
    };

    for (let step = 0; step < 260; step++) {
      const roll = rng();
      if (roll < 0.55) {
        const a = Math.floor(rng() * n);
        const b = Math.floor(rng() * n);
        const before = computeComponents();
        const expected = before.group[a] !== before.group[b];
        const actual = dsu.union(a, b);
        assert.equal(actual, expected);
        if (expected) {
          oracleAdj[a].add(b);
          oracleAdj[b].add(a);
        }
      } else if (roll < 0.78) {
        const cp = dsu.snapshot(`cp-${step}`);
        dsuSnapshots.push(cp);
        oracleSnapshots.push({
          adj: cloneAdj(oracleAdj),
          parent: dsu.getParentArray(),
          rank: dsu.getRankArray(),
          size: dsu.getSizeArray(),
        });
      } else if (dsuSnapshots.length > 0) {
        const pick = Math.floor(rng() * dsuSnapshots.length);
        const cp = dsuSnapshots[pick];
        const snap = oracleSnapshots[pick];
        dsu.rollback(cp);
        // Truncate only snapshots strictly ahead of cp's history depth
        while (dsuSnapshots.length > 0 && dsuSnapshots[dsuSnapshots.length - 1] > cp) {
          dsuSnapshots.pop();
          oracleSnapshots.pop();
        }
        oracleAdj = cloneAdj(snap.adj);

        assert.deepEqual(dsu.getParentArray(), snap.parent);
        assert.deepEqual(dsu.getRankArray(), snap.rank);
        assert.deepEqual(dsu.getSizeArray(), snap.size);
      }

      const oracle = computeComponents();
      assert.equal(dsu.getComponentCount(), oracle.count);
      assert.ok(dsu.getMaxDepth() <= dsu.getHeightBound());

      for (let q = 0; q < 5; q++) {
        const u = Math.floor(rng() * n);
        const v = Math.floor(rng() * n);
        assert.equal(dsu.connected(u, v), oracle.group[u] === oracle.group[v]);
      }
    }
  }
});

test('bounds validation and defensive getter copies preserve internal invariants', () => {
  const dsu = new CryptoExchangeProRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.find(1.5), RangeError);
  assert.throws(() => dsu.union(0, 9), RangeError);
  assert.throws(() => dsu.union(NaN, 0), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(2), RangeError);
  assert.throws(() => dsu.rollback(0.5), RangeError);

  const p = dsu.getParentArray();
  const r = dsu.getRankArray();
  const s = dsu.getSizeArray();
  p[0] = 999;
  r[0] = 999;
  s[0] = 999;

  assert.equal(dsu.getParent(0), 0);
  assert.equal(dsu.getRank(0), 0);
  assert.equal(dsu.getComponentSize(0), 1);

  dsu.union(0, 1);
  const hist = dsu.getHistory();
  hist[0].parent = 999;
  assert.equal(dsu.getHistory()[0].parent, 0);

  dsu.snapshot('guard');
  const cps = dsu.getCheckpoints();
  cps[0].label = 'mutated';
  assert.equal(dsu.getCheckpoints()[0].label, 'guard');
});
