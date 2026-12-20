import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseySortableList } from './drag-list-sorter.js';

test('TravelOdysseySortableList moves items and preserves order', () => {
  const list = new TravelOdysseySortableList(['Tokyo', 'Kyoto', 'Osaka', 'Nara']);
  assert.equal(list.moveItem(0, 2), true);
  assert.deepEqual(list.getOrder().map((i) => i.label), ['Kyoto', 'Osaka', 'Tokyo', 'Nara']);
});

test('TravelOdysseySortableList rejects out-of-bounds indices', () => {
  const list = new TravelOdysseySortableList(['A', 'B']);
  assert.equal(list.moveItem(-1, 1), false);
  assert.equal(list.moveItem(0, 3), false);
});
