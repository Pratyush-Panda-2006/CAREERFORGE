import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VrMetaverseHubCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new VrMetaverseHubCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('join-the-lounge', 'Join the lounge (demo)', 'Rooms', handler);
  palette.registerAction('mute-my-voice', 'Mute my voice (demo)', 'Comfort', handler);
  palette.registerAction('invite-a-friend', 'Invite a friend (demo)', 'Rooms', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['join-the-lounge', 'invite-a-friend', 'mute-my-voice']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('VOICE'))[0], 'mute-my-voice');
  assert.ok(ids(palette.fuzzySearch('comfort')).includes('mute-my-voice'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'mute-my-voice');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['mute-my-voice', 'join-the-lounge']);
});

test('a new search resets the selection and no match runs nothing', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(2);
  palette.fuzzySearch('qqxz');
  assert.equal(palette.moveSelection(1), 0);
  assert.equal(palette.executeSelected(), null);
  assert.deepEqual(calls, []);
});

test('rejects incomplete actions', () => {
  assert.throws(() => build().registerAction('x', 'No handler', 'Other'), TypeError);
});
