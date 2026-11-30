import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GamingEsportsHubClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new GamingEsportsHubClipboardVault();
  assert.equal(vault.pushItem('NovaStrike#4821').type, 'tag');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const score = kills * 100;').type, 'code');
  assert.equal(vault.pushItem('The semifinal starts after the break.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new GamingEsportsHubClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new GamingEsportsHubClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new GamingEsportsHubClipboardVault();
  vault.pushItem('The semifinal starts after the break.');
  vault.pushItem('https://example.com/semifinal');
  assert.equal(vault.filterItems('SEMIFINAL').length, 2);
  assert.deepEqual(texts(vault.filterItems('semifinal', 'link')), ['https://example.com/semifinal']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new GamingEsportsHubClipboardVault();
  const item = vault.pushItem('NovaStrike#4821');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['NovaStrike#4821']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
