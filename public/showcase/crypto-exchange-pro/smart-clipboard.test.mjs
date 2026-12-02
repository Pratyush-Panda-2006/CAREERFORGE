import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CryptoExchangeProClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new CryptoExchangeProClipboardVault();
  assert.equal(vault.pushItem('0x52908400098527886E0F7030069857D2E4169EE7').type, 'wallet');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const fee = amount * rate;').type, 'code');
  assert.equal(vault.pushItem('The withdrawal waits in the review queue.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new CryptoExchangeProClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new CryptoExchangeProClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new CryptoExchangeProClipboardVault();
  vault.pushItem('The withdrawal waits in the review queue.');
  vault.pushItem('https://example.com/withdrawal');
  assert.equal(vault.filterItems('WITHDRAWAL').length, 2);
  assert.deepEqual(texts(vault.filterItems('withdrawal', 'link')), ['https://example.com/withdrawal']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new CryptoExchangeProClipboardVault();
  const item = vault.pushItem('0x52908400098527886E0F7030069857D2E4169EE7');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['0x52908400098527886E0F7030069857D2E4169EE7']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
