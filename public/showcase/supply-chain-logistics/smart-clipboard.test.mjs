import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SupplyChainLogisticsClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new SupplyChainLogisticsClipboardVault();
  assert.equal(vault.pushItem('MSCU 123456 7').type, 'container');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const delay = arrived - planned;').type, 'code');
  assert.equal(vault.pushItem('The manifest was checked at the second handover.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new SupplyChainLogisticsClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new SupplyChainLogisticsClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new SupplyChainLogisticsClipboardVault();
  vault.pushItem('The manifest was checked at the second handover.');
  vault.pushItem('https://example.com/manifest');
  assert.equal(vault.filterItems('MANIFEST').length, 2);
  assert.deepEqual(texts(vault.filterItems('manifest', 'link')), ['https://example.com/manifest']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new SupplyChainLogisticsClipboardVault();
  const item = vault.pushItem('MSCU 123456 7');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['MSCU 123456 7']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
