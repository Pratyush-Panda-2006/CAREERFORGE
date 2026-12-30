import test from 'node:test';
import assert from 'node:assert/strict';
import { DocsPortalTimeTravelStore } from './snapshot-time-travel.js';

test('commitSnapshot stores an isolated deeply immutable JSON snapshot', () => {
  const source = { page: { title: 'First' }, tags: ['guide'] };
  const store = new DocsPortalTimeTravelStore();
  const saved = store.commitSnapshot(source, 'Draft');

  source.page.title = 'Mutated later';
  source.tags.push('changed');
  assert.equal(saved.page.title, 'First');
  assert.deepEqual(saved.tags, ['guide']);
  assert.equal(Object.isFrozen(saved), true);
  assert.equal(Object.isFrozen(saved.page), true);
  assert.equal(Object.isFrozen(saved.tags), true);
  assert.throws(() => { saved.page.title = 'no'; }, TypeError);
});

test('stepTo jumps to a valid frame and undo/redo move in both directions', () => {
  const store = new DocsPortalTimeTravelStore();
  [1, 2, 3].forEach((number) => store.commitSnapshot({ number }, `Frame ${number}`));

  assert.deepEqual(store.stepTo(0), { number: 1 });
  assert.deepEqual(store.redo(), { number: 2 });
  assert.deepEqual(store.stepTo(2), { number: 3 });
  assert.deepEqual(store.undo(), { number: 2 });
  assert.equal(store.cursor, 1);
  assert.throws(() => store.stepTo(-1), RangeError);
  assert.throws(() => store.stepTo(3), RangeError);
});

test('committing after a rewind replaces the abandoned future', () => {
  const store = new DocsPortalTimeTravelStore();
  ['a', 'b', 'c'].forEach((value) => store.commitSnapshot({ value }, value));
  store.stepTo(0);
  store.commitSnapshot({ value: 'branch' }, 'Branch');
  assert.deepEqual(store.frames.map((frame) => frame.label), ['a', 'Branch']);
  assert.deepEqual(store.redo(), { value: 'branch' });
});

test('export and import preserve snapshot data, cursor, labels, and breakpoints', () => {
  const store = new DocsPortalTimeTravelStore();
  store.commitSnapshot({ count: 1 }, 'Start');
  store.commitSnapshot({ count: 2 }, 'Update');
  store.commitSnapshot({ count: 3 }, 'Finish');
  store.toggleBreakpoint(1);
  store.stepTo(1);

  const restored = DocsPortalTimeTravelStore.importHistory(store.exportHistory());
  assert.equal(restored.cursor, 1);
  assert.equal(restored.length, 3);
  assert.deepEqual(restored.currentState, { count: 2 });
  assert.equal(restored.isBreakpoint(1), true);
  assert.equal(restored.exportHistory(), store.exportHistory());
});

test('snapshot commit rejects values that cannot be represented as JSON', () => {
  const store = new DocsPortalTimeTravelStore();
  const circular = {};
  circular.self = circular;
  assert.throws(() => store.commitSnapshot(circular), TypeError);
  assert.throws(() => store.commitSnapshot(undefined), TypeError);
});

test('import rejects malformed history', () => {
  assert.throws(() => DocsPortalTimeTravelStore.importHistory('{bad json'), TypeError);
  assert.throws(() => DocsPortalTimeTravelStore.importHistory({ version: 9, frames: [], cursor: -1 }), TypeError);
});
