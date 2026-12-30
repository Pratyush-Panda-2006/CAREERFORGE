import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PodcastAudioStreamRollbackDsu,
  PODCAST_STREAM_NODES,
  computeForestLayout,
} from './union-find-rollback.js';

/**
 * Deterministic Mulberry32 PRNG so differential tests are reproducible.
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
  const dsu = new PodcastAudioStreamRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.strategy, 'rank');
  assert.deepEqual(dsu.getParentArray(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(dsu.getRankArray(), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(dsu.getSizeArray(), [1, 1, 1, 1, 1, 1]);

  for (let i = 0; i < 6; i += 1) {
    assert.equal(dsu.find(i), i);
    assert.equal(dsu.getComponentSize(i), 1);
    assert.equal(dsu.getDepth(i), 0);
  }

  const empty = new PodcastAudioStreamRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.equal(empty.getMaxDepth(), 0);
  assert.equal(empty.getHeightBound(), 0);
  assert.throws(() => empty.find(0), RangeError);

  assert.throws(() => new PodcastAudioStreamRollbackDsu(-1), RangeError);
  assert.throws(() => new PodcastAudioStreamRollbackDsu(2.5), RangeError);
  assert.throws(() => new PodcastAudioStreamRollbackDsu(4, { strategy: 'path' }), RangeError);
  assert.throws(() => new PodcastAudioStreamRollbackDsu(4, { labels: ['only-one'] }), RangeError);
});

test('connected component merging and self-loop/redundant union idempotency', () => {
  const dsu = new PodcastAudioStreamRollbackDsu(6);

  // Self-loop must be a strict no-op
  assert.equal(dsu.union(3, 3), false);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getHistory().length, 0);

  // Merging distinct components decrements count and records one undo frame
  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getComponentSize(0), 2);
  assert.equal(dsu.getComponentSize(1), 2);
  assert.equal(dsu.getHistory().length, 1);

  // Duplicate and reverse redundant unions are strict no-ops
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistory().length, 1);

  // Transitive redundant union is also a strict no-op
  assert.equal(dsu.union(1, 2), true);
  assert.equal(dsu.union(0, 2), false);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getHistory().length, 2);
  assert.equal(dsu.getStats().redundantUnions, 4);
});

test('union-by-rank updates rank only on equal-rank ties and avoids path compression', () => {
  const dsu = new PodcastAudioStreamRollbackDsu(8, { strategy: 'rank' });

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(2, 3), true);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getRank(2), 1);

  // Equal-rank merge promotes root 0 to rank 2; path 3 -> 2 -> 0 has depth 2
  assert.equal(dsu.union(0, 2), true);
  assert.equal(dsu.getRank(0), 2);
  assert.equal(dsu.getParent(3), 2);
  assert.equal(dsu.getParent(2), 0);
  assert.equal(dsu.getDepth(3), 2);

  // find(3) must NOT compress parent[3] to 0
  assert.equal(dsu.find(3), 0);
  assert.equal(dsu.getParent(3), 2);
  assert.deepEqual(dsu.getPathToRoot(3), [3, 2, 0]);

  // Merging lower-rank singleton (4, rank 0) into rank-2 tree keeps rank unchanged
  assert.equal(dsu.union(4, 3), true);
  assert.equal(dsu.getParent(4), 0);
  assert.equal(dsu.getRank(0), 2);
  assert.equal(dsu.getComponentSize(4), 5);
});

test('union-by-size attaches smaller tree under larger tree and restores on rollback', () => {
  const dsu = new PodcastAudioStreamRollbackDsu(6, { strategy: 'size' });
  const cp0 = dsu.snapshot('baseline');

  dsu.union(0, 1);
  dsu.union(1, 2); // component {0,1,2}, size 3, leader 0
  dsu.union(3, 4); // component {3,4}, size 2, leader 3
  const cp1 = dsu.snapshot('two-clusters');

  assert.equal(dsu.union(4, 2), true); // smaller leader 3 attaches beneath larger leader 0
  assert.equal(dsu.getParent(3), 0);
  assert.equal(dsu.getComponentSize(4), 5);
  assert.equal(dsu.getComponentCount(), 2);

  assert.equal(dsu.rollback(cp1), 3);
  assert.equal(dsu.getParent(3), 3);
  assert.equal(dsu.getComponentSize(3), 2);
  assert.equal(dsu.getComponentSize(0), 3);
  assert.equal(dsu.connected(4, 2), false);

  assert.equal(dsu.rollback(cp0), 6);
  assert.deepEqual(dsu.getParentArray(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(dsu.getSizeArray(), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(dsu.getRankArray(), [0, 0, 0, 0, 0, 0]);
});

test('multi-step rollback restores exact state across nested and reused checkpoints', () => {
  const dsu = new PodcastAudioStreamRollbackDsu(8);
  const cp0 = dsu.snapshot('initial');

  dsu.union(0, 1);
  dsu.union(2, 3);
  const cp1 = dsu.snapshot('pairs');
  const stateAtCp1 = dsu.exportState();

  dsu.union(0, 2);
  dsu.union(4, 5);
  const cp2 = dsu.snapshot('quads');
  const stateAtCp2 = dsu.exportState();

  dsu.union(5, 6);
  dsu.union(0, 6);
  assert.equal(dsu.getComponentCount(), 2);

  // Roll back to cp2
  assert.equal(dsu.rollback(cp2), 4);
  assert.deepEqual(dsu.getParentArray(), stateAtCp2.parent);
  assert.deepEqual(dsu.getRankArray(), stateAtCp2.rank);
  assert.deepEqual(dsu.getSizeArray(), stateAtCp2.size);
  assert.equal(dsu.connected(0, 6), false);

  // Roll back further to cp1
  assert.equal(dsu.rollback(cp1), 6);
  assert.deepEqual(dsu.getParentArray(), stateAtCp1.parent);
  assert.deepEqual(dsu.getRankArray(), stateAtCp1.rank);
  assert.deepEqual(dsu.getSizeArray(), stateAtCp1.size);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getCheckpoints().length, 2); // cp0 and cp1 remain reusable

  // Branch differently from cp1 and roll back to cp1 again
  dsu.union(1, 5);
  dsu.union(6, 7);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.rollback(cp1), 6);
  assert.deepEqual(dsu.getParentArray(), stateAtCp1.parent);
  assert.equal(dsu.connected(1, 5), false);

  // Roll back to baseline cp0
  assert.equal(dsu.rollback(cp0), 8);
  assert.deepEqual(dsu.getParentArray(), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(dsu.getMaxDepth(), 0);
});

test('parameterless rollback pops checkpoints LIFO, object checkpoint works, and stepBack trims stale checkpoints', () => {
  const dsu = new PodcastAudioStreamRollbackDsu(6);

  dsu.union(0, 1);
  dsu.snapshot('cp-a');
  dsu.snapshot('cp-b-same-frame');
  dsu.union(2, 3);
  const cpC = dsu.getCheckpoints().at(-1);
  assert.equal(cpC.label, 'cp-b-same-frame');

  // Parameterless rollback pops cp-b-same-frame and reverts (2,3)
  assert.equal(dsu.rollback(), 5);
  assert.equal(dsu.connected(2, 3), false);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.getCheckpoints().length, 1);

  // Object-form rollback restores to checkpoint object
  dsu.union(3, 4);
  dsu.union(4, 5);
  const [cpA] = dsu.getCheckpoints();
  assert.equal(dsu.rollback(cpA), 5);
  assert.equal(dsu.connected(3, 5), false);

  // stepBack undoes exactly one union and invalidates checkpoints strictly above new frame
  dsu.union(1, 2);
  dsu.snapshot('above-step');
  const frame = dsu.stepBack();
  assert.equal(frame.a, 1);
  assert.equal(frame.b, 2);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getCheckpoints().length, 1);

  // Parameterless rollback with no remaining checkpoints reverts to frame 0
  assert.equal(dsu.rollback(), 5); // pops cp-a (at frame 1)
  assert.equal(dsu.rollback(), 6); // no checkpoints left -> reverts to frame 0
  assert.equal(dsu.stepBack(), null);
});

test('invalid node indices and rollback targets throw RangeError without mutating state', () => {
  const dsu = new PodcastAudioStreamRollbackDsu(5);
  dsu.union(0, 1);
  const before = dsu.exportState();

  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(5), RangeError);
  assert.throws(() => dsu.union(0, 99), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(2), RangeError);
  assert.throws(() => dsu.rollback(0.5), RangeError);
  assert.throws(() => dsu.rollback(Number.NaN), RangeError);
  assert.throws(() => dsu.rollback('0'), RangeError);

  assert.deepEqual(dsu.exportState(), before);
});

test('worst-case height stays bounded by floor(log2(n)) for both rank and size heuristics', () => {
  for (const strategy of ['rank', 'size']) {
    const n = 32;
    const dsu = new PodcastAudioStreamRollbackDsu(n, { strategy });

    for (let step = 1; step < n; step *= 2) {
      for (let i = 0; i + step < n; i += step * 2) {
        dsu.union(i, i + step);
      }
    }

    assert.equal(dsu.getComponentCount(), 1);
    assert.equal(dsu.getMaxDepth(), 5);
    assert.ok(dsu.getMaxDepth() <= dsu.getHeightBound());
  }
});

test('differential test matches brute-force snapshot oracle across randomized operations', () => {
  const rng = createRng(0x20260795);

  for (const strategy of ['rank', 'size']) {
    const n = 20;
    const dsu = new PodcastAudioStreamRollbackDsu(n, { strategy });
    const oracleStates = [dsu.exportState()];
    const savedCheckpoints = [];

    for (let step = 0; step < 300; step += 1) {
      const roll = rng();

      if (roll < 0.56) {
        const a = Math.floor(rng() * n);
        const b = Math.floor(rng() * n);
        const beforeCount = dsu.getComponentCount();
        const merged = dsu.union(a, b);
        if (merged) {
          assert.equal(dsu.getComponentCount(), beforeCount - 1);
          oracleStates.push(dsu.exportState());
        } else {
          assert.equal(dsu.getComponentCount(), beforeCount);
        }
      } else if (roll < 0.72) {
        const cp = dsu.snapshot(`cp-${step}`);
        savedCheckpoints.push(cp);
      } else if (roll < 0.86 && savedCheckpoints.length > 0) {
        const pickIdx = Math.floor(rng() * savedCheckpoints.length);
        const target = savedCheckpoints[pickIdx];
        dsu.rollback(target);
        oracleStates.length = target + 1;
        while (savedCheckpoints.length > 0 && savedCheckpoints[savedCheckpoints.length - 1] > target) {
          savedCheckpoints.pop();
        }
      } else if (roll < 0.94 && oracleStates.length > 1) {
        const undone = dsu.stepBack();
        assert.notEqual(undone, null);
        oracleStates.pop();
        while (
          savedCheckpoints.length > 0 &&
          savedCheckpoints[savedCheckpoints.length - 1] > oracleStates.length - 1
        ) {
          savedCheckpoints.pop();
        }
      } else {
        const x = Math.floor(rng() * n);
        assert.equal(dsu.getParent(x), oracleStates.at(-1).parent[x]);
      }

      const expected = oracleStates.at(-1);
      assert.deepEqual(dsu.getParentArray(), expected.parent);
      assert.deepEqual(dsu.getRankArray(), expected.rank);
      assert.deepEqual(dsu.getSizeArray(), expected.size);
      assert.equal(dsu.getComponentCount(), expected.components);
      assert.ok(dsu.getMaxDepth() <= dsu.getHeightBound());
    }
  }
});

test('defensive copies, reset(), domain catalog, and forest layout geometry', () => {
  assert.ok(PODCAST_STREAM_NODES.length >= 16);
  const codes = new Set(PODCAST_STREAM_NODES.map((node) => node.code));
  assert.equal(codes.size, PODCAST_STREAM_NODES.length);

  const dsu = new PodcastAudioStreamRollbackDsu(6);
  dsu.union(0, 1);
  dsu.union(2, 3);
  dsu.snapshot('keep-me');

  // Mutating returned arrays must not alter internal state
  const parents = dsu.getParentArray();
  parents[1] = 999;
  assert.equal(dsu.getParent(1), 0);

  const layout = computeForestLayout(dsu);
  assert.equal(layout.nodes.length, 6);
  assert.equal(layout.edges.length, 2);
  assert.ok(layout.width >= 760);
  assert.ok(layout.height >= 250);

  const emptyLayout = computeForestLayout(new PodcastAudioStreamRollbackDsu(0));
  assert.equal(emptyLayout.nodes.length, 0);
  assert.equal(emptyLayout.edges.length, 0);

  dsu.reset();
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.getHistory().length, 0);
  assert.equal(dsu.getCheckpoints().length, 0);
  assert.equal(dsu.getStats().redundantUnions, 0);
  assert.equal(dsu.getStats().rollbackCount, 0);
});
