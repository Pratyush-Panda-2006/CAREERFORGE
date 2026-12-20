import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalitySortableList } from './drag-list-sorter.js';

test('HealthVitalitySortableList moves items and preserves order', () => {
  const list = new HealthVitalitySortableList(['Airway', 'ECG', 'ABG', 'IV']);
  assert.equal(list.moveItem(0, 2), true);
  assert.deepEqual(list.getOrder().map((i) => i.label), ['ECG', 'ABG', 'Airway', 'IV']);
});

test('HealthVitalitySortableList rejects out-of-bounds indices', () => {
  const list = new HealthVitalitySortableList(['A', 'B']);
  assert.equal(list.moveItem(-1, 1), false);
  assert.equal(list.moveItem(0, 4), false);
});
