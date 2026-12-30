import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadRollbackDsu as Dsu } from './union-find-rollback.js';

test('union by rank preserves the taller leader even as the second argument', () => {
  const dsu = new Dsu(5);
  assert.equal(dsu.getComponentCount(), 5);
  assert.equal(dsu.union(2, 3), true);
  dsu.union(0, 3);
  assert.equal(dsu.find(0), 2);
  assert.equal(dsu.find(3), 2);
  assert.equal(dsu.find(4), 4);
  assert.equal(dsu.getComponentCount(), 3);
});

test('self-loops and redundant unions are idempotent', () => {
  const dsu = new Dsu(3);
  assert.equal(dsu.union(1, 1), false);
  dsu.union(0, 1);
  assert.equal(dsu.union(1, 0), false);
  assert.equal(dsu.union(0, 1), false);
  assert.equal(dsu.getComponentCount(), 2);
});

test('nested rollback restores exact parent links and counts across merges', () => {
  const dsu = new Dsu(6);
  const parents = () => Array.from({ length: 6 }, (_, i) => dsu.getParent(i));
  const initial = dsu.snapshot();
  dsu.union(0, 1);
  dsu.union(2, 3);
  const pairs = dsu.snapshot();
  dsu.union(0, 2);
  dsu.union(4, 5);
  dsu.union(5, 3);
  assert.equal(dsu.find(3), 0);
  assert.equal(dsu.getComponentCount(), 1);
  assert.deepEqual(parents(), [0, 0, 0, 2, 0, 4]);
  dsu.rollback(pairs);
  assert.deepEqual(parents(), [0, 0, 2, 2, 4, 5]);
  assert.equal(dsu.getComponentCount(), 4);
  dsu.rollback(initial);
  assert.deepEqual(parents(), [0, 1, 2, 3, 4, 5]);
  assert.equal(dsu.getComponentCount(), 6);
});

test('rank changes are undone and saved versions survive branching', () => {
  const dsu = new Dsu(4);
  const start = dsu.snapshot();
  dsu.union(0, 1);
  const pair = dsu.snapshot();
  dsu.rollback(start);
  dsu.union(2, 0);
  assert.equal(dsu.find(0), 2);
  dsu.rollback(pair);
  dsu.rollback(pair);
  assert.equal(dsu.find(1), 0);
  assert.equal(dsu.find(2), 2);
  assert.equal(dsu.getComponentCount(), 3);
});

test('invalid nodes and foreign checkpoints cannot mutate state', () => {
  const dsu = new Dsu(3);
  for (const index of [-1, 3, 0.5, NaN]) {
    assert.throws(() => dsu.union(0, index), RangeError);
  }
  assert.throws(() => dsu.rollback(new Dsu(3).snapshot()), RangeError);
  assert.equal(dsu.getComponentCount(), 3);
  assert.equal(new Dsu(0).getComponentCount(), 0);
});

test('a single checkpoint restores thousands of unions', () => {
  const dsu = new Dsu(4096);
  const start = dsu.snapshot();
  for (let width = 1; width < 4096; width *= 2) {
    for (let i = 0; i < 4096; i += width * 2) dsu.union(i, i + width);
  }
  assert.equal(dsu.getComponentCount(), 1);
  assert.equal(dsu.find(4095), 0);
  dsu.rollback(start);
  assert.equal(dsu.getComponentCount(), 4096);
  for (let i = 0; i < 4096; i++) assert.equal(dsu.find(i), i);
});

test('only equal-rank merges promote leaders and rollback restores both ranks', () => {
  const dsu = new Dsu(5);
  dsu.union(0, 1);
  dsu.union(2, 3);
  const pairs = dsu.snapshot();
  dsu.union(4, 0);
  assert.equal(dsu.getRank(0), 1);
  dsu.union(0, 2);
  assert.equal(dsu.getRank(0), 2);
  dsu.rollback(pairs);
  assert.equal(dsu.getRank(0), 1);
  assert.equal(dsu.getRank(2), 1);
  assert.equal(dsu.find(4), 4);
});

test('independent service teams with identical counts restore different connections', () => {
  const dsu = new Dsu(4);
  const initial = dsu.snapshot();
  dsu.union(0, 1);
  dsu.union(2, 3);
  const first = dsu.snapshot();
  dsu.rollback(initial);
  dsu.union(0, 2);
  dsu.union(1, 3);
  const second = dsu.snapshot();
  for (const [checkpoint, leaders] of [[first, [0, 0, 2, 2]], [second, [0, 1, 0, 1]]]) {
    dsu.rollback(checkpoint);
    assert.equal(dsu.getComponentCount(), 2);
    assert.deepEqual([0, 1, 2, 3].map(i => dsu.find(i)), leaders);
  }
});

test('checking indirect connections leaves the forest and saved checkpoint intact', () => {
  const dsu = new Dsu(5);
  dsu.union(0, 1);
  dsu.union(2, 3);
  const separate = dsu.snapshot();
  dsu.union(1, 3);
  assert.equal(dsu.find(1), dsu.find(3));
  assert.equal(dsu.getParent(3), 2);
  assert.equal(dsu.getComponentCount(), 2);
  dsu.rollback(separate);
  assert.notEqual(dsu.find(1), dsu.find(3));
  assert.equal(dsu.getComponentCount(), 3);
});

test('redundant joins across nested checkpoints preserve all service group leaders and ranks', () => {
  const dsu = new Dsu(12);
  const state = () => Array.from({ length: 12 }, (_, i) =>
    [dsu.getParent(i), dsu.find(i), dsu.getRank(i)]);
  const checkpoints = [];
  for (let i = 0; i < 12; i += 2) {
    dsu.union(i, i + 1);
    checkpoints.push({ token: dsu.snapshot(), forest: state(), count: dsu.getComponentCount() });
    assert.equal(dsu.union(i + 1, i), false);
    assert.equal(dsu.union(i, i), false);
  }
  for (let i = 2; i < 12; i += 2) dsu.union(0, i);
  assert.equal(dsu.getComponentCount(), 1);
  for (const saved of checkpoints.reverse()) {
    dsu.rollback(saved.token);
    assert.deepEqual(state(), saved.forest);
    assert.equal(dsu.getComponentCount(), saved.count);
  }
});

test('dependency groups can be branched and each checkpoint restores its own forest', () => {
  const dsu = new Dsu(8);
  const original = dsu.snapshot();
  dsu.union(0, 1);
  dsu.union(2, 3);
  const frontendBackend = dsu.snapshot();
  dsu.rollback(original);
  dsu.union(0, 2);
  dsu.union(1, 3);
  const sharedRuntime = dsu.snapshot();
  dsu.union(4, 0);
  dsu.union(5, 2);
  assert.equal(dsu.getComponentCount(), 4);
  dsu.rollback(sharedRuntime);
  assert.deepEqual([0, 1, 2, 3].map(i => dsu.find(i)), [0, 1, 0, 1]);
  assert.equal(dsu.getComponentCount(), 6);
  dsu.rollback(frontendBackend);
  assert.deepEqual([0, 1, 2, 3].map(i => dsu.find(i)), [0, 0, 2, 2]);
  assert.equal(dsu.getComponentCount(), 6);
});
