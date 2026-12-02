import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DefiYieldMatrixClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new DefiYieldMatrixClipboardVault();
  assert.equal(vault.pushItem('ETH/USDC').type, 'pair');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const share = deposit / liquidity;').type, 'code');
  assert.equal(vault.pushItem('The stable pool has the lowest volatility.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new DefiYieldMatrixClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new DefiYieldMatrixClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new DefiYieldMatrixClipboardVault();
  vault.pushItem('The stable pool has the lowest volatility.');
  vault.pushItem('https://example.com/volatility');
  assert.equal(vault.filterItems('VOLATILITY').length, 2);
  assert.deepEqual(texts(vault.filterItems('volatility', 'link')), ['https://example.com/volatility']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new DefiYieldMatrixClipboardVault();
  const item = vault.pushItem('ETH/USDC');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['ETH/USDC']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
