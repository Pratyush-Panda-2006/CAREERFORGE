import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LuxuryRealmsCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new LuxuryRealmsCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('hold-a-villa', 'Hold a villa (demo)', 'Stays', handler);
  palette.registerAction('request-a-jet-charter', 'Request a jet charter (demo)', 'Travel', handler);
  palette.registerAction('plan-private-dining', 'Plan private dining (demo)', 'Stays', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['hold-a-villa', 'plan-private-dining', 'request-a-jet-charter']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('REQUEST'))[0], 'request-a-jet-charter');
  assert.ok(ids(palette.fuzzySearch('travel')).includes('request-a-jet-charter'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'request-a-jet-charter');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['request-a-jet-charter', 'hold-a-villa']);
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
