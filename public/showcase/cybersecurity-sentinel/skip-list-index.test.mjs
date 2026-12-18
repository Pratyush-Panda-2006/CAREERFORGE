import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelSkipList } from './skip-list-index.js';

test('CybersecuritySentinelSkipList inserts, updates duplicates, deletes, and queries ranges in order', () => {
  const sl = new CybersecuritySentinelSkipList();
  [50, 10, 30, 20, 40].forEach((k) => assert.equal(sl.insert(k, `v-${k}`), true));
  assert.equal(sl.size, 5);
  assert.equal(sl.insert(30, 'v-30-updated'), false);
  assert.equal(sl.size, 5);
  assert.equal(sl.search(30).value, 'v-30-updated');
  assert.equal(sl.search(99).found, false);

  const range = sl.rangeQuery(15, 45);
  assert.deepEqual(
    range.map((x) => x.key),
    [20, 30, 40]
  );

  assert.equal(sl.delete(30), true);
  assert.equal(sl.delete(30), false);
  assert.equal(sl.size, 4);
  assert.deepEqual(
    sl.rangeQuery(0, 100).map((x) => x.key),
    [10, 20, 40, 50]
  );
});
