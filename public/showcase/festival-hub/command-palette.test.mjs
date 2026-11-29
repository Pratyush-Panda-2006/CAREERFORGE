import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FestivalHubCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new FestivalHubCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('show-next-set', 'Show next set (demo)', 'Line-up', handler);
  palette.registerAction('find-water-point', 'Find water point (demo)', 'On site', handler);
  palette.registerAction('save-headliner', 'Save headliner (demo)', 'Line-up', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['show-next-set', 'save-headliner', 'find-water-point']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('WATER'))[0], 'find-water-point');
  assert.ok(ids(palette.fuzzySearch('on site')).includes('find-water-point'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'find-water-point');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['find-water-point', 'show-next-set']);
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
