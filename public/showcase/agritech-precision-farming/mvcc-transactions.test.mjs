import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgritechPrecisionFarmingMvccStore } from './mvcc-transactions.js';

test('enforces snapshot isolation and prevents dirty/non-repeatable reads', () => {
  const store = new AgritechPrecisionFarmingMvccStore();
  const t1 = store.begin();
  store.write(t1, 'k', 'v1');
  assert.equal(store.commit(t1).committed, true);

  const reader = store.begin();
  const writer = store.begin();
  store.write(writer, 'k', 'v2');

  // Dirty read prevention before writer commits
  assert.equal(store.read(reader, 'k'), 'v1');
  assert.equal(store.commit(writer).committed, true);
  // Non-repeatable read prevention after concurrent writer commits
  assert.equal(store.read(reader, 'k'), 'v1');
  assert.equal(store.commit(reader).committed, true);
});

test('detects write-write conflicts on commit and supports garbage collection', () => {
  const store = new AgritechPrecisionFarmingMvccStore();
  const t1 = store.begin();
  store.write(t1, 'x', 1);
  store.commit(t1);

  const a = store.begin();
  const b = store.begin();
  store.write(a, 'x', 2);
  store.write(b, 'x', 3);

  assert.equal(store.commit(a).committed, true);
  assert.deepEqual(store.commit(b), { committed: false, conflictKey: 'x' });

  const t3 = store.begin();
  store.write(t3, 'x', 4);
  store.commit(t3);
  const collected = store.garbageCollect();
  assert.ok(collected >= 1);
});
