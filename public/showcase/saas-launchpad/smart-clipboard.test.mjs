import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SaasLaunchpadClipboardVault } from './smart-clipboard.js';

const texts = (items) => items.map((item) => item.text);

test('detects the format of a snippet', () => {
  const vault = new SaasLaunchpadClipboardVault();
  assert.equal(vault.pushItem('REGION=eu-west-1').type, 'setting');
  assert.equal(vault.pushItem('https://example.com/a?b=1').type, 'link');
  assert.equal(vault.pushItem('const replicas = zones * 2;').type, 'code');
  assert.equal(vault.pushItem('The canary rollout finished without errors.').type, 'text');
  assert.equal(vault.pushItem('forced', 'code').type, 'code');
});

test('ignores blank copies', () => {
  const vault = new SaasLaunchpadClipboardVault();
  assert.equal(vault.pushItem('   \n'), null);
  assert.equal(vault.items.length, 0);
});

test('moves repeats to the top and keeps only the newest items', () => {
  const vault = new SaasLaunchpadClipboardVault(3);
  for (const text of ['a', 'b', 'c', 'a', 'd']) vault.pushItem(text);
  assert.deepEqual(texts(vault.items), ['d', 'a', 'c']);
});

test('filters by text and format', () => {
  const vault = new SaasLaunchpadClipboardVault();
  vault.pushItem('The canary rollout finished without errors.');
  vault.pushItem('https://example.com/rollout');
  assert.equal(vault.filterItems('ROLLOUT').length, 2);
  assert.deepEqual(texts(vault.filterItems('rollout', 'link')), ['https://example.com/rollout']);
  assert.deepEqual(vault.filterItems('nothing'), []);
});

test('copies the chosen item and reports failures', async () => {
  const vault = new SaasLaunchpadClipboardVault();
  const item = vault.pushItem('REGION=eu-west-1');
  const written = [];
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async (t) => written.push(t) }), true);
  assert.deepEqual(written, ['REGION=eu-west-1']);
  assert.equal(await vault.copyToClipboard(999, { writeText: async () => {} }), false);
  assert.equal(await vault.copyToClipboard(item.id, { writeText: async () => { throw new Error('denied'); } }), false);
});
