import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartIotNexusRollbackDsu } from './union-find-rollback.js';

test('connected component merging tracks leaders, sizes, and groups', () => {
  const dsu = new SmartIotNexusRollbackDsu(6);
  assert.equal(dsu.getComponentCount(), 6);
  assert.equal(dsu.connected(0, 1), false);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.union(2, 3), true);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.connected(0, 1), true);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.getSize(0), 2);

  assert.equal(dsu.union(1, 2), true);
  assert.equal(dsu.getComponentCount(), 3);
  assert.equal(dsu.connected(0, 3), true);
  assert.equal(dsu.getSize(3), 4);
  assert.deepEqual(dsu.getComponents(), [[0, 1, 2, 3], [4], [5]]);
});

test('self-loop and redundant unions are idempotent and do not pollute history', () => {
  const dsu = new SmartIotNexusRollbackDsu(5);
  assert.equal(dsu.union(2, 2), false);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.getHistory().length, 0);

  assert.equal(dsu.union(0, 1), true);
  assert.equal(dsu.getHistory().length, 1);
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(0, 0), false);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getHistory().length, 1);

  dsu.union(1, 2);
  assert.equal(dsu.union(0, 2), false);
  assert.equal(dsu.getComponentCount(), 3);
  assert.equal(dsu.getHistory().length, 2);
});

test('union-by-rank keeps tree height strictly O(log n) without path compression', () => {
  const n = 64;
  const dsu = new SmartIotNexusRollbackDsu(n, { strategy: 'rank' });
  for (let i = 1; i < n; i++) {
    dsu.union(i - 1, i);
  }
  assert.equal(dsu.getComponentCount(), 1);
  assert.ok(dsu.getMaxDepth() <= Math.floor(Math.log2(n)));

  // Verify rank behavior: merging a rank-0 node into a rank-1 tree leaves rank unchanged.
  const small = new SmartIotNexusRollbackDsu(4);
  small.union(0, 1);
  const rankBefore = small.getRank(0);
  assert.equal(rankBefore, 1);
  small.union(2, 0);
  assert.equal(small.find(2), small.find(0));
  assert.equal(small.getRank(0), rankBefore);

  // Confirm find() does not perform path compression.
  const chain = new SmartIotNexusRollbackDsu(5);
  chain.union(0, 1); // root 0, rank 1
  chain.union(2, 3); // root 2, rank 1
  chain.union(0, 2); // root 0, rank 2; 3 -> 2 -> 0
  assert.equal(chain.parent[3], 2);
  assert.equal(chain.parent[2], 0);
  assert.equal(chain.find(3), 0);
  assert.equal(chain.parent[3], 2);
});

test('multi-step rollback restores exact parent, rank, size, and component state', () => {
  const dsu = new SmartIotNexusRollbackDsu(8);
  dsu.union(0, 1);
  const cp1 = dsu.snapshot('after-0-1');
  const snap1 = dsu.getForestSnapshot();

  dsu.union(2, 3);
  dsu.union(0, 2);
  const cp2 = dsu.snapshot('after-quad');
  const snap2 = dsu.getForestSnapshot();

  dsu.union(4, 5);
  dsu.union(6, 7);
  dsu.union(4, 6);
  dsu.union(0, 4);
  assert.equal(dsu.getComponentCount(), 1);

  // Explicit rollback to cp2
  assert.equal(dsu.rollback(cp2), snap2.components);
  assert.deepEqual(dsu.parent, snap2.parent);
  assert.deepEqual(dsu.rank, snap2.rank);
  assert.deepEqual(dsu.size, snap2.size);
  assert.equal(dsu.connected(0, 4), false);

  // Redundant unions after cp2 must not shift rollback target
  assert.equal(dsu.union(0, 3), false);
  assert.equal(dsu.union(4, 4), false);

  // Stack-pop rollback pops cp2 then cp1
  assert.equal(dsu.rollback(), snap2.components);
  assert.equal(dsu.rollback(), snap1.components);
  assert.deepEqual(dsu.parent, snap1.parent);
  assert.deepEqual(dsu.rank, snap1.rank);
  assert.deepEqual(dsu.size, snap1.size);
  assert.equal(dsu.connected(0, 2), false);

  // Popping when checkpoint stack is empty restores initial state (v0)
  assert.equal(dsu.rollback(), 8);
  assert.equal(dsu.getHistory().length, 0);
  assert.deepEqual(dsu.parent, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.ok(cp1 < cp2);
});

test('repeated rollback to an earlier checkpoint supports branching scenarios', () => {
  const dsu = new SmartIotNexusRollbackDsu(6);
  dsu.union(0, 1);
  const cp1 = dsu.snapshot('base');

  // Branch A
  dsu.union(1, 2);
  dsu.union(3, 4);
  assert.equal(dsu.connected(0, 2), true);
  assert.equal(dsu.getComponentCount(), 3);

  dsu.rollback(cp1);
  assert.equal(dsu.connected(0, 2), false);
  assert.equal(dsu.getComponentCount(), 5);

  // Branch B from same checkpoint
  dsu.union(1, 5);
  assert.equal(dsu.connected(0, 5), true);
  assert.equal(dsu.connected(0, 2), false);

  dsu.rollback(cp1);
  assert.equal(dsu.connected(0, 5), false);
  assert.equal(dsu.getComponentCount(), 5);
});

test('rollback prunes invalidated future checkpoints', () => {
  const dsu = new SmartIotNexusRollbackDsu(5);
  dsu.union(0, 1);
  const cp1 = dsu.snapshot('cp1');
  dsu.union(1, 2);
  const cp2 = dsu.snapshot('cp2');
  dsu.union(3, 4);
  assert.equal(dsu.getCheckpoints().length, 2);

  dsu.rollback(cp1);
  assert.deepEqual(
    dsu.getCheckpoints().map((cp) => cp.version),
    [cp1]
  );
  assert.throws(() => dsu.rollback(cp2), RangeError);
});

test('union-by-size strategy attaches smaller tree under larger tree and rolls back cleanly', () => {
  const dsu = new SmartIotNexusRollbackDsu(6, { strategy: 'size' });
  dsu.union(0, 1);
  dsu.union(0, 2);
  const bigRoot = dsu.find(0);
  const cp = dsu.snapshot('big-3');
  const prevSnapshot = dsu.getForestSnapshot();

  dsu.union(3, 4);
  const smallRoot = dsu.find(3);
  dsu.union(smallRoot, bigRoot);
  assert.equal(dsu.find(smallRoot), bigRoot);
  assert.equal(dsu.getSize(bigRoot), 5);
  assert.ok(dsu.getMaxDepth() <= Math.floor(Math.log2(6)));

  dsu.rollback(cp);
  assert.deepEqual(dsu.parent, prevSnapshot.parent);
  assert.deepEqual(dsu.size, prevSnapshot.size);
  assert.deepEqual(dsu.rank, prevSnapshot.rank);
  assert.equal(dsu.getComponentCount(), prevSnapshot.components);
});

test('validates boundary sizes, indices, strategies, rollback targets, and reset', () => {
  const empty = new SmartIotNexusRollbackDsu(0);
  assert.equal(empty.getComponentCount(), 0);
  assert.deepEqual(empty.getComponents(), []);

  const singleton = new SmartIotNexusRollbackDsu(1);
  assert.equal(singleton.getComponentCount(), 1);
  assert.equal(singleton.union(0, 0), false);
  assert.equal(singleton.getMaxDepth(), 0);

  assert.throws(() => new SmartIotNexusRollbackDsu(-1), RangeError);
  assert.throws(() => new SmartIotNexusRollbackDsu(3.5), RangeError);
  assert.throws(() => new SmartIotNexusRollbackDsu(4, { strategy: 'invalid' }), RangeError);

  const dsu = new SmartIotNexusRollbackDsu(4);
  assert.throws(() => dsu.find(-1), RangeError);
  assert.throws(() => dsu.find(4), RangeError);
  assert.throws(() => dsu.union(0, 4), RangeError);
  assert.throws(() => dsu.connected(0, 1.2), RangeError);
  assert.throws(() => dsu.rollback(-1), RangeError);
  assert.throws(() => dsu.rollback(1), RangeError);

  dsu.union(0, 1);
  dsu.snapshot('saved');
  dsu.reset();
  assert.equal(dsu.getComponentCount(), 4);
  assert.equal(dsu.getHistory().length, 0);
  assert.equal(dsu.getCheckpoints().length, 0);
});
