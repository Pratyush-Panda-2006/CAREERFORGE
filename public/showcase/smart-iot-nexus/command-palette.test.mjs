import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SmartIotNexusCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new SmartIotNexusCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('register-a-sensor', 'Register a sensor (demo)', 'Devices', handler);
  palette.registerAction('acknowledge-open-alerts', 'Acknowledge open alerts (demo)', 'Alerts', handler);
  palette.registerAction('restart-gateway-node', 'Restart gateway node (demo)', 'Devices', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['register-a-sensor', 'restart-gateway-node', 'acknowledge-open-alerts']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('ACKNOWLEDGE'))[0], 'acknowledge-open-alerts');
  assert.ok(ids(palette.fuzzySearch('alerts')).includes('acknowledge-open-alerts'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'acknowledge-open-alerts');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['acknowledge-open-alerts', 'register-a-sensor']);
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
