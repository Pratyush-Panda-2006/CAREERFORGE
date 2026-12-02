import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CryptoExchangeProCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new CryptoExchangeProCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('prepare-limit-order', 'Prepare limit order (demo)', 'Trading', handler);
  palette.registerAction('review-open-withdrawals', 'Review open withdrawals (demo)', 'Account', handler);
  palette.registerAction('set-a-price-alert', 'Set a price alert (demo)', 'Trading', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['prepare-limit-order', 'set-a-price-alert', 'review-open-withdrawals']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('WITHDRAWALS'))[0], 'review-open-withdrawals');
  assert.ok(ids(palette.fuzzySearch('account')).includes('review-open-withdrawals'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'review-open-withdrawals');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['review-open-withdrawals', 'prepare-limit-order']);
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
