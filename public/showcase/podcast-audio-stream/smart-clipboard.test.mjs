import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PodcastAudioStreamClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new PodcastAudioStreamClipboardVault();
  assert.equal(vault.pushItem('14:32').type, 'timestamp');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const minutes = seconds / 60;').type, 'code');
  assert.equal(vault.pushItem('The interview chapter covers field recording.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new PodcastAudioStreamClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new PodcastAudioStreamClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new PodcastAudioStreamClipboardVault();
  vault.pushItem('The interview chapter covers field recording.');
  vault.pushItem('https://example.com/interview');
  assert.equal(vault.filterItems('INTERVIEW').length, 2);
  assert.deepEqual(texts(vault.filterItems('interview', 'link')), ['https://example.com/interview']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new PodcastAudioStreamClipboardVault();
  const item = vault.pushItem('14:32');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['14:32']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
