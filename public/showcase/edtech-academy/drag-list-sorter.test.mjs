import test from 'node:test';
import assert from 'node:assert/strict';
import { EdtechAcademySortableList } from './drag-list-sorter.js';

test('EdtechAcademySortableList reorders items safely with moveItem and getOrder', () => {
  const list = new EdtechAcademySortableList(['A', 'B', 'C', 'D']);
  list.moveItem(0, 2);
  assert.deepEqual(list.getOrder().map((i) => i.label), ['B', 'C', 'A', 'D']);

  list.moveItem(3, 0);
  assert.deepEqual(list.getOrder().map((i) => i.label), ['D', 'B', 'C', 'A']);

  // Out-of-bounds is a no-op
  list.moveItem(-1, 2);
  list.moveItem(0, 99);
  assert.deepEqual(list.getOrder().map((i) => i.label), ['D', 'B', 'C', 'A']);
});
