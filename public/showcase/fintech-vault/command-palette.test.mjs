import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FintechVaultCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new FintechVaultCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('review-recent-transfers', 'Review recent transfers (demo)', 'Money', handler);
  palette.registerAction('freeze-the-card', 'Freeze the card (demo)', 'Security', handler);
  palette.registerAction('start-a-new-transfer', 'Start a new transfer (demo)', 'Money', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['review-recent-transfers', 'start-a-new-transfer', 'freeze-the-card']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('FREEZE'))[0], 'freeze-the-card');
  assert.ok(ids(palette.fuzzySearch('security')).includes('freeze-the-card'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'freeze-the-card');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['freeze-the-card', 'review-recent-transfers']);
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
