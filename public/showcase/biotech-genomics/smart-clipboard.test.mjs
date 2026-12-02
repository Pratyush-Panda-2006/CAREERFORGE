import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BiotechGenomicsClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new BiotechGenomicsClipboardVault();
  assert.equal(vault.pushItem('ATGCCGTAAGCTTGACCA').type, 'sequence');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const ratio = matches / length;').type, 'code');
  assert.equal(vault.pushItem('The alignment run finished before lunch.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new BiotechGenomicsClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new BiotechGenomicsClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new BiotechGenomicsClipboardVault();
  vault.pushItem('The alignment run finished before lunch.');
  vault.pushItem('https://example.com/alignment');
  assert.equal(vault.filterItems('ALIGNMENT').length, 2);
  assert.deepEqual(texts(vault.filterItems('alignment', 'link')), ['https://example.com/alignment']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new BiotechGenomicsClipboardVault();
  const item = vault.pushItem('ATGCCGTAAGCTTGACCA');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['ATGCCGTAAGCTTGACCA']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
