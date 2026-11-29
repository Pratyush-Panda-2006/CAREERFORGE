import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RenewableMicrogridClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new RenewableMicrogridClipboardVault();
  assert.equal(vault.pushItem('42.5 kWh').type, 'reading');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const surplus = supply - demand;').type, 'code');
  assert.equal(vault.pushItem('Storage charges first when the sun is strong.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new RenewableMicrogridClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new RenewableMicrogridClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new RenewableMicrogridClipboardVault();
  vault.pushItem('Storage charges first when the sun is strong.');
  vault.pushItem('https://example.com/storage');
  assert.equal(vault.filterItems('STORAGE').length, 2);
  assert.deepEqual(texts(vault.filterItems('storage', 'link')), ['https://example.com/storage']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new RenewableMicrogridClipboardVault();
  const item = vault.pushItem('42.5 kWh');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['42.5 kWh']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
