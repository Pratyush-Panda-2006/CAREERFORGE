import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CybersecuritySentinelClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new CybersecuritySentinelClipboardVault();
  assert.equal(vault.pushItem('203.0.113.42').type, 'ip');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const failures = attempts.length;').type, 'code');
  assert.equal(vault.pushItem('The affected host was isolated from the network.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new CybersecuritySentinelClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new CybersecuritySentinelClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new CybersecuritySentinelClipboardVault();
  vault.pushItem('The affected host was isolated from the network.');
  vault.pushItem('https://example.com/isolated');
  assert.equal(vault.filterItems('ISOLATED').length, 2);
  assert.deepEqual(texts(vault.filterItems('isolated', 'link')), ['https://example.com/isolated']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new CybersecuritySentinelClipboardVault();
  const item = vault.pushItem('203.0.113.42');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['203.0.113.42']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
