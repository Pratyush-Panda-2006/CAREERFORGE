import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VirtualMuseum3dCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new VirtualMuseum3dCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('visit-the-bronze-room', 'Visit the bronze room (demo)', 'Gallery', handler);
  palette.registerAction('start-the-guided-tour', 'Start the guided tour (demo)', 'Tour', handler);
  palette.registerAction('turn-the-current-artifact', 'Turn the current artifact (demo)', 'Gallery', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['visit-the-bronze-room', 'turn-the-current-artifact', 'start-the-guided-tour']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('GUIDED'))[0], 'start-the-guided-tour');
  assert.ok(ids(palette.fuzzySearch('tour')).includes('start-the-guided-tour'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'start-the-guided-tour');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['start-the-guided-tour', 'visit-the-bronze-room']);
});

test('a new search resets the selection and no match runs nothing', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(2);
  palette.fuzzySearch('qqxz');
  assert.equal(palette.moveSelection(1), 0);
  assert.equal(palette.executeSelected(), null);
  assert.deepEqual(calls, []);
});

test('rejects incomplete actions', () => {
  assert.throws(() => build().registerAction('x', 'No handler', 'Other'), TypeError);
});
