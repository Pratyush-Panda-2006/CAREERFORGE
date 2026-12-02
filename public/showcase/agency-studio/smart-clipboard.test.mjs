import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgencyStudioClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new AgencyStudioClipboardVault();
  assert.equal(vault.pushItem('#A855F7').type, 'colour');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const radius = grid * 2;').type, 'code');
  assert.equal(vault.pushItem('The identity review moved to Thursday.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new AgencyStudioClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new AgencyStudioClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new AgencyStudioClipboardVault();
  vault.pushItem('The identity review moved to Thursday.');
  vault.pushItem('https://example.com/identity');
  assert.equal(vault.filterItems('IDENTITY').length, 2);
  assert.deepEqual(texts(vault.filterItems('identity', 'link')), ['https://example.com/identity']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new AgencyStudioClipboardVault();
  const item = vault.pushItem('#A855F7');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['#A855F7']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
