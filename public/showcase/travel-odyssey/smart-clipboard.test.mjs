import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TravelOdysseyClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new TravelOdysseyClipboardVault();
  assert.equal(vault.pushItem('AF 1380').type, 'flight');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const nights = checkout - checkin;').type, 'code');
  assert.equal(vault.pushItem('The ferry leaves from the north pier.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new TravelOdysseyClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new TravelOdysseyClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new TravelOdysseyClipboardVault();
  vault.pushItem('The ferry leaves from the north pier.');
  vault.pushItem('https://example.com/ferry');
  assert.equal(vault.filterItems('FERRY').length, 2);
  assert.deepEqual(texts(vault.filterItems('ferry', 'link')), ['https://example.com/ferry']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new TravelOdysseyClipboardVault();
  const item = vault.pushItem('AF 1380');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['AF 1380']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
