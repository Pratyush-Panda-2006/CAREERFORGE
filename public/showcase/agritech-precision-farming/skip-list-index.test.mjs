import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgritechPrecisionFarmingSkipList } from './skip-list-index.js';

test('maintains sorted order and updates duplicate keys in place', () => {
  const sl = new AgritechPrecisionFarmingSkipList();
  [50, 10, 30, 20, 40].forEach((k) => sl.insert(k, `v-${k}`));
  assert.equal(sl.size, 5);
  sl.insert(30, 'v-30-updated');
  assert.equal(sl.size, 5);
  assert.equal(sl.search(30).value, 'v-30-updated');
  assert.deepEqual(
    sl.rangeQuery(0, 100).map((e) => e.key),
    [10, 20, 30, 40, 50]
  );
});

test('supports inclusive range queries and deletion integrity', () => {
  const sl = new AgritechPrecisionFarmingSkipList();
  for (let i = 1; i <= 20; i += 1) sl.insert(i * 5, `item-${i}`);
  assert.deepEqual(
    sl.rangeQuery(15, 30).map((e) => e.key),
    [15, 20, 25, 30]
  );
  assert.equal(sl.delete(20), true);
  assert.equal(sl.delete(999), false);
  assert.equal(sl.search(20).found, false);
  assert.deepEqual(
    sl.rangeQuery(15, 30).map((e) => e.key),
    [15, 25, 30]
  );
});
