import test from 'node:test';
import assert from 'node:assert/strict';
import { RenewableMicrogridRollbackDsu } from './union-find-rollback.js';

/**
 * Simple deterministic PRNG (Mulberry32) so randomized differential tests
 * remain 100% reproducible across CI and local runs.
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

test('initialization creates isolated singleton components and validates constructor args', () => {
  const dsu = new RenewableMicrogridRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.strategy, 'rank');
  assert.deepEqual(dsu.getParentArray(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(dsu.getRankArray(), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(dsu.getSizeArray(), [1, 1, 1, 1, 1, 1]);
  for (let i = 0; i < 6; i++) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getComponentSize(i), 1);
  }

  const empty = new RenewableMicrogridRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getMaxDepth(), 0);
  assert.throws(() => empty.find(0), RangeError);

  assert.throws(() => new RenewableMicrogridRollbackDsu(-1), RangeError);
  assert.throws(() => new RenewableMicrogridRollbackDsu(3.5), RangeError);
  assert.throws(() => new RenewableMicrogridRollbackDsu(4, { strategy: 'invalid' }), RangeError);
  assert.throws(() => new RenewableMicrogridRollbackDsu(4, { labels: ['a', 'b'] }), RangeError);
});

test('connected component merging and self-loop/redundant union idempotency', () => {
  const dsu = new RenewableMicrogridRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);

  // Self-loop must be a strict no-op
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getHistory().length, 0);

  // First merge succeeds
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getComponentSize(0), 2);
  assert.equal(dsu.getComponentSize(1), 2);
  assert.equal(dsu.getHistory().length, 1);

  // Reverse and duplicate unions are idempotent no-ops
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistory().length, 1);

  // Transitive redundant union is also a no-op
  assert.equal(dsu.union(1, 2), true);
  assert.equal(dsu.union(0, 2), false);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getHistory().length, 2);
  assert.equal(dsu.getStats().redundantUnions, 4);
});

test('union-by-rank updates rank only on equal-rank ties and skips path compression', () => {
  const dsu = new RenewableMicrogridRollbackDsu(8, { strategy: 'rank' });

  // Merge (0,1) -> root 0 (rank 1), and (2,3) -> root 2 (rank 1)
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(2, 3), true);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getRank(2), 1);

  // Merge two rank-1 trees -> root 0 becomes rank 2; node 3 has depth 2 (3 -> 2 -> 0)
  assert.equal(dsu.union(0, 2), true);
  assert.equal(dsu.getRank(0), 2);
  assert.equal(dsu.getParent(3), 2);
  assert.equal(dsu.getParent(2), 0);
  assert.equal(dsu.getDepth(3), 2);

  // Calling find(3) must NOT compress parent[3] to 0
  assert.equal(dsu.find(3), 0);
  assert.equal(dsu.getParent(3), 2);
  assert.deepEqual(dsu.getPathToRoot(3), [3, 2, 0]);

  // Merging a strictly lower-rank tree (4, rank 0) into root 0 (rank 2) must not raise rank
  assert.equal(dsu.union(4, 3), true);
  assert.equal(dsu.getParent(4), 0);
  assert.equal(dsu.getRank(0), 2);
  assert.equal(dsu.getComponentSize(4), 5);
});

test('union-by-size attaches smaller tree under larger tree and rolls back cleanly', () => {
  const dsu = new RenewableMicrogridRollbackDsu(6, { strategy: 'size' });
  const cp0 = dsu.snapshot('initial');

  dsu.union(0, 1);
  dsu.union(1, 2); // component {0,1,2} size 3, root 0
  dsu.union(3, 4); // component {3,4} size 2, root 3
  const cp1 = dsu.snapshot('before-merge');

  assert.equal(dsu.union(4, 2), true); // smaller root 3 attaches under larger root 0
  assert.equal(dsu.getParent(3), 0);
  assert.equal(dsu.getComponentSize(4), 5);
  assert.equal(dsu.getComponentCount(), 2);

  dsu.rollback(cp1);
  assert.equal(dsu.getParent(3), 3);
  assert.equal(dsu.getComponentSize(3), 2);
  assert.equal(dsu.getComponentSize(0), 3);
  assert.equal(dsu.connected(4, 2), false);
  assert.equal(dsu.getComponentCount(), 3);

  dsu.rollback(cp0);
  assert.equal(dsu.getComponentCount(), 6);
  assert.deepEqual(dsu.getParentArray(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(dsu.getSizeArray(), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(dsu.getRankArray(), [0, 0, 0, 0, 0, 0]);
});

test('multi-step rollback restores exact parent, rank, size, and component state across nested checkpoints', () => {
  const dsu = new RenewableMicrogridRollbackDsu(8);
  const cp0 = dsu.snapshot('baseline');

  dsu.union(0, 1);
  dsu.union(2, 3);
  const cp1 = dsu.snapshot('pairs');
  const snap1State = dsu.exportState();

  dsu.union(0, 2);
  dsu.union(4, 5);
  const cp2 = dsu.snapshot('clusters');
  const snap2State = dsu.exportState();

  dsu.union(5, 6);
  dsu.union(0, 6);
  assert.equal(dsu.getComponentCount(), 2);

  // Roll back to cp2
  assert.equal(dsu.rollback(cp2), 4);
  assert.deepEqual(dsu.getParentArray(), snap2State.parent);
  assert.deepEqual(dsu.getRankArray(), snap2State.rank);
  assert.deepEqual(dsu.getSizeArray(), snap2State.size);
  assert.equal(dsu.connected(0, 6), false);

  // Roll back to cp1
  assert.equal(dsu.rollback(cp1), 6);
  assert.deepEqual(dsu.getParentArray(), snap1State.parent);
  assert.deepEqual(dsu.getRankArray(), snap1State.rank);
  assert.deepEqual(dsu.getSizeArray(), snap1State.size);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.connected(0, 1), true);

  // Explicit rollback to cp1 keeps cp1 reusable for branching timelines
  dsu.union(1, 7);
  assert.equal(dsu.connected(0, 7), true);
  assert.equal(dsu.rollback(cp1), 6);
  assert.equal(dsu.connected(0, 7), false);

  // Roll back all the way to cp0
  assert.equal(dsu.rollback(cp0), 8);
  assert.deepEqual(dsu.getParentArray(), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(dsu.getRankArray(), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(dsu.getSizeArray(), [1, 1, 1, 1, 1, 1, 1, 1]);
  assert.equal(dsu.getHistory().length, 0);
});

test('no-arg rollback() pops checkpoints LIFO and discards checkpoints above explicit target', () => {
  const dsu = new RenewableMicrogridRollbackDsu(6);
  dsu.snapshot('cp-a'); // history 0
  dsu.union(0, 1);
  dsu.snapshot('cp-b'); // history 1
  dsu.union(2, 3);
  dsu.snapshot('cp-c'); // history 2
  dsu.union(4, 5);      // history 3

  assert.equal(dsu.rollback(), 4); // pops cp-c -> history 2
  assert.equal(dsu.connected(4, 5), false);
  assert.equal(dsu.connected(2, 3), true);

  // Redo a union and save cp-d; rolling back explicitly to 0 discards cp-b and cp-d
  dsu.union(1, 2);
  const cpD = dsu.snapshot('cp-d');
  assert.equal(dsu.rollback(0), 6);
  assert.equal(dsu.getCheckpoints().length, 1); // cp-a at 0 remains
  assert.throws(() => dsu.rollback(cpD), RangeError);

  // Rolling back when stack is empty cleanly reverts to 0
  assert.equal(dsu.rollback(), 6);
  dsu.union(0, 5);
  assert.equal(dsu.getCheckpoints().length, 0);
  assert.equal(dsu.rollback(), 6);
  assert.equal(dsu.connected(0, 5), false);
});

test('stepBack undoes one merge at a time and keeps checkpoint stack coherent', () => {
  const dsu = new RenewableMicrogridRollbackDsu(5);
  assert.equal(dsu.stepBack(), null);

  dsu.union(0, 1);
  dsu.snapshot('after-first');
  dsu.union(1, 2);
  dsu.snapshot('after-second');
  dsu.union(3, 4);

  const undone1 = dsu.stepBack();
  assert.equal(undone1.a, 3);
  assert.equal(undone1.b, 4);
  assert.equal(dsu.getComponentCount(), 3);
  assert.equal(dsu.getCheckpoints().length, 2);

  const undone2 = dsu.stepBack();
  assert.equal(undone2.a, 1);
  assert.equal(undone2.b, 2);
  assert.equal(dsu.getComponentCount(), 4);
  // after-second (historyLength=2) must be pruned since historyLength is now 1
  assert.equal(dsu.getCheckpoints().length, 1);
  assert.equal(dsu.getCheckpoints()[0].label, 'after-first');
});

test('enforces O(log n) worst-case tree height bound across 512 nodes and restores cleanly', () => {
  const n = 512;
  const bound = Math.floor(Math.log2(n));
  for (const strategy of ['rank', 'size']) {
    const dsu = new RenewableMicrogridRollbackDsu(n, { strategy });
    const cp0 = dsu.snapshot('empty');

    for (let step = 1; step < n; step *= 2) {
      for (let i = 0; i + step < n; i += step * 2) {
        assert.equal(dsu.union(i, i + step), true);
      }
      assert.ok(
        dsu.getMaxDepth() <= bound,
        `strategy=${strategy} exceeded log2 bound: ${dsu.getMaxDepth()} > ${bound}`
      );
    }

    assert.equal(dsu.getComponentCount(), 1);
    assert.equal(dsu.getComponentSize(0), n);
    assert.equal(dsu.getMaxDepth(), bound);

    dsu.rollback(cp0);
    assert.equal(dsu.getComponentCount(), n);
    assert.equal(dsu.getMaxDepth(), 0);
    assert.equal(dsu.getHistory().length, 0);
  }
});

test('randomized differential test matches naive full-state snapshot oracle', () => {
  for (const strategy of ['rank', 'size']) {
    const rng = createRng(strategy === 'rank' ? 20260801 : 20260802);
    const n = 24;
    const dsu = new RenewableMicrogridRollbackDsu(n, { strategy });

    // Naive reference model storing complete clones at each checkpoint
    const oracleSnapshots = [];
    let oracleAdj = Array.from({ length: n }, () => new Set());
    const dsuSnapshots = [];

    const cloneAdj = (adj) => adj.map((s) => new Set(s));
    const oracleComponents = () => {
      const seen = new Array(n).fill(false);
      const groups = new Array(n).fill(-1);
      let count = 0;
      for (let i = 0; i < n; i++) {
        if (seen[i]) continue;
        const queue = [i];
        seen[i] = true;
        groups[i] = count;
        while (queue.length > 0) {
          const cur = queue.pop();
          for (const next of oracleAdj[cur]) {
            if (!seen[next]) {
              seen[next] = true;
              groups[next] = count;
              queue.push(next);
            }
          }
        }
        count += 1;
      }
      return { count, groups };
    };

    for (let step = 0; step < 300; step++) {
      const op = rng();
      if (op < 0.55) {
        const a = Math.floor(rng() * n);
        const b = Math.floor(rng() * n);
        const before = oracleComponents();
        const expectedMerge = before.groups[a] !== before.groups[b];
        const actualMerge = dsu.union(a, b);
        assert.equal(actualMerge, expectedMerge);
        if (expectedMerge) {
          oracleAdj[a].add(b);
          oracleAdj[b].add(a);
        }
      } else if (op < 0.78) {
        const cp = dsu.snapshot(`snap-${step}`);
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
        const expected = oracleSnapshots[pick];
        dsu.rollback(cp);
        dsuSnapshots.length = pick + 1;
        oracleSnapshots.length = pick + 1;
        oracleAdj = cloneAdj(expected.adj);

        assert.deepEqual(dsu.getParentArray(), expected.parent);
        assert.deepEqual(dsu.getRankArray(), expected.rank);
        assert.deepEqual(dsu.getSizeArray(), expected.size);
      }

      const oracle = oracleComponents();
      assert.equal(dsu.getComponentCount(), oracle.count);
      assert.ok(dsu.getMaxDepth() <= dsu.getHeightBound());

      for (let i = 0; i < 6; i++) {
        const u = Math.floor(rng() * n);
        const v = Math.floor(rng() * n);
        assert.equal(dsu.connected(u, v), oracle.groups[u] === oracle.groups[v]);
      }
    }
  }
});

test('bounds validation and getter immutability protect internal invariants', () => {
  const dsu = new RenewableMicrogridRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.find(1.2), RangeError);
  assert.throws(() => dsu.union(0, 99), RangeError);
  assert.throws(() => dsu.union(NaN, 0), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(5), RangeError);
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
});
