import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiVoiceStudioClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new AiVoiceStudioClipboardVault();
  assert.equal(vault.pushItem('<break time="500ms"/>').type, 'ssml');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const gain = level * 0.8;').type, 'code');
  assert.equal(vault.pushItem('The narrator take sounds warmer at this speed.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new AiVoiceStudioClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new AiVoiceStudioClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new AiVoiceStudioClipboardVault();
  vault.pushItem('The narrator take sounds warmer at this speed.');
  vault.pushItem('https://example.com/narrator');
  assert.equal(vault.filterItems('NARRATOR').length, 2);
  assert.deepEqual(texts(vault.filterItems('narrator', 'link')), ['https://example.com/narrator']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new AiVoiceStudioClipboardVault();
  const item = vault.pushItem('<break time="500ms"/>');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['<break time="500ms"/>']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
