import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeveloperPortfolioClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new DeveloperPortfolioClipboardVault();
  assert.equal(vault.pushItem('git switch -c fix/typo').type, 'command');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const sum = values.reduce(add, 0);').type, 'code');
  assert.equal(vault.pushItem('The latency fix halved slow responses.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new DeveloperPortfolioClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new DeveloperPortfolioClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new DeveloperPortfolioClipboardVault();
  vault.pushItem('The latency fix halved slow responses.');
  vault.pushItem('https://example.com/latency');
  assert.equal(vault.filterItems('LATENCY').length, 2);
  assert.deepEqual(texts(vault.filterItems('latency', 'link')), ['https://example.com/latency']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new DeveloperPortfolioClipboardVault();
  const item = vault.pushItem('git switch -c fix/typo');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['git switch -c fix/typo']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
