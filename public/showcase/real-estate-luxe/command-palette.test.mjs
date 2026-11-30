import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RealEstateLuxeCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new RealEstateLuxeCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('show-new-listings', 'Show new listings (demo)', 'Listings', handler);
  palette.registerAction('book-a-viewing', 'Book a viewing (demo)', 'Viewings', handler);
  palette.registerAction('save-current-home', 'Save current home (demo)', 'Listings', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['show-new-listings', 'save-current-home', 'book-a-viewing']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('VIEWING'))[0], 'book-a-viewing');
  assert.ok(ids(palette.fuzzySearch('viewings')).includes('book-a-viewing'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'book-a-viewing');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['book-a-viewing', 'show-new-listings']);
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
