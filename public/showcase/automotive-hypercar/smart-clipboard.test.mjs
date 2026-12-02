import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutomotiveHypercarClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new AutomotiveHypercarClipboardVault();
  assert.equal(vault.pushItem('WVWZZZ1JZXW000001').type, 'vin');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const range = battery * efficiency;').type, 'code');
  assert.equal(vault.pushItem('Track mode stiffens the rear dampers.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new AutomotiveHypercarClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new AutomotiveHypercarClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new AutomotiveHypercarClipboardVault();
  vault.pushItem('Track mode stiffens the rear dampers.');
  vault.pushItem('https://example.com/dampers');
  assert.equal(vault.filterItems('DAMPERS').length, 2);
  assert.deepEqual(texts(vault.filterItems('dampers', 'link')), ['https://example.com/dampers']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new AutomotiveHypercarClipboardVault();
  const item = vault.pushItem('WVWZZZ1JZXW000001');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['WVWZZZ1JZXW000001']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
