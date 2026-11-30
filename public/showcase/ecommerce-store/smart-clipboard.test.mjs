import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EcommerceStoreClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new EcommerceStoreClipboardVault();
  assert.equal(vault.pushItem('SPRING20').type, 'coupon');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const total = price * quantity;').type, 'code');
  assert.equal(vault.pushItem('Gift wrapping is available at checkout.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new EcommerceStoreClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new EcommerceStoreClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new EcommerceStoreClipboardVault();
  vault.pushItem('Gift wrapping is available at checkout.');
  vault.pushItem('https://example.com/wrapping');
  assert.equal(vault.filterItems('WRAPPING').length, 2);
  assert.deepEqual(texts(vault.filterItems('wrapping', 'link')), ['https://example.com/wrapping']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new EcommerceStoreClipboardVault();
  const item = vault.pushItem('SPRING20');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['SPRING20']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
