import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiVoiceStudioCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new AiVoiceStudioCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('start-a-new-take', 'Start a new take (demo)', 'Recording', handler);
  palette.registerAction('render-current-script', 'Render current script (demo)', 'Output', handler);
  palette.registerAction('switch-narrator-voice', 'Switch narrator voice (demo)', 'Recording', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['start-a-new-take', 'switch-narrator-voice', 'render-current-script']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('CURRENT'))[0], 'render-current-script');
  assert.ok(ids(palette.fuzzySearch('output')).includes('render-current-script'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'render-current-script');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['render-current-script', 'start-a-new-take']);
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
