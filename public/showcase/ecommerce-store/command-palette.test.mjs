import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EcommerceStoreCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new EcommerceStoreCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('track-latest-parcel', 'Track latest parcel (demo)', 'Orders', handler);
  palette.registerAction('apply-welcome-coupon', 'Apply welcome coupon (demo)', 'Basket', handler);
  palette.registerAction('start-a-return', 'Start a return (demo)', 'Orders', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['track-latest-parcel', 'start-a-return', 'apply-welcome-coupon']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('WELCOME'))[0], 'apply-welcome-coupon');
  assert.ok(ids(palette.fuzzySearch('basket')).includes('apply-welcome-coupon'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'apply-welcome-coupon');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['apply-welcome-coupon', 'track-latest-parcel']);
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
