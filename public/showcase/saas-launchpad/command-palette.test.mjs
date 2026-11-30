import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SaasLaunchpadCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new SaasLaunchpadCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('start-canary-release', 'Start canary release (demo)', 'Deployments', handler);
  palette.registerAction('invite-a-teammate', 'Invite a teammate (demo)', 'Workspace', handler);
  palette.registerAction('roll-back-last-release', 'Roll back last release (demo)', 'Deployments', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['start-canary-release', 'roll-back-last-release', 'invite-a-teammate']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('TEAMMATE'))[0], 'invite-a-teammate');
  assert.ok(ids(palette.fuzzySearch('workspace')).includes('invite-a-teammate'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'invite-a-teammate');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['invite-a-teammate', 'start-canary-release']);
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
