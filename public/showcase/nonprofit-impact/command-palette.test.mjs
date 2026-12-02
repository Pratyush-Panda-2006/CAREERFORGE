import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NonprofitImpactCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new NonprofitImpactCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('pledge-a-sapling', 'Pledge a sapling (demo)', 'Giving', handler);
  palette.registerAction('read-survival-counts', 'Read survival counts (demo)', 'Reports', handler);
  palette.registerAction('share-the-campaign', 'Share the campaign (demo)', 'Giving', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['pledge-a-sapling', 'share-the-campaign', 'read-survival-counts']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('SURVIVAL'))[0], 'read-survival-counts');
  assert.ok(ids(palette.fuzzySearch('reports')).includes('read-survival-counts'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'read-survival-counts');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['read-survival-counts', 'pledge-a-sapling']);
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
