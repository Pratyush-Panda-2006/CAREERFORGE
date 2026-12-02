import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DocsPortalClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new DocsPortalClipboardVault();
  assert.equal(vault.pushItem('GET /v1/users/42').type, 'endpoint');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const headers = new Headers();').type, 'code');
  assert.equal(vault.pushItem('Pagination uses a cursor in each response.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new DocsPortalClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new DocsPortalClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new DocsPortalClipboardVault();
  vault.pushItem('Pagination uses a cursor in each response.');
  vault.pushItem('https://example.com/pagination');
  assert.equal(vault.filterItems('PAGINATION').length, 2);
  assert.deepEqual(texts(vault.filterItems('pagination', 'link')), ['https://example.com/pagination']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new DocsPortalClipboardVault();
  const item = vault.pushItem('GET /v1/users/42');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['GET /v1/users/42']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
