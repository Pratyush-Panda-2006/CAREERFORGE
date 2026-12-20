import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubSortableList } from './drag-list-sorter.js';

test('GamingEsportsHubSortableList moves items and preserves order', () => {
  const list = new GamingEsportsHubSortableList(['Alpha', 'Beta', 'Gamma', 'Delta']);
  assert.equal(list.moveItem(0, 2), true);
  assert.deepEqual(list.getOrder().map((i) => i.label), ['Beta', 'Gamma', 'Alpha', 'Delta']);

  assert.equal(list.moveItem(3, 1), true);
  assert.deepEqual(list.getOrder().map((i) => i.label), ['Beta', 'Delta', 'Gamma', 'Alpha']);
});

test('GamingEsportsHubSortableList rejects out-of-bounds indices', () => {
  const list = new GamingEsportsHubSortableList(['One', 'Two']);
  assert.equal(list.moveItem(-1, 1), false);
  assert.equal(list.moveItem(0, 5), false);
  assert.deepEqual(list.getOrder().map((i) => i.label), ['One', 'Two']);
});
