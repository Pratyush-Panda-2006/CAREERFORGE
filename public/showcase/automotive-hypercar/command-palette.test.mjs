import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutomotiveHypercarCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new AutomotiveHypercarCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('select-track-mode', 'Select track mode (demo)', 'Configure', handler);
  palette.registerAction('book-a-test-drive', 'Book a test drive (demo)', 'Drive', handler);
  palette.registerAction('save-this-build', 'Save this build (demo)', 'Configure', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['select-track-mode', 'save-this-build', 'book-a-test-drive']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('DRIVE'))[0], 'book-a-test-drive');
  assert.ok(ids(palette.fuzzySearch('drive')).includes('book-a-test-drive'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'book-a-test-drive');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['book-a-test-drive', 'select-track-mode']);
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
