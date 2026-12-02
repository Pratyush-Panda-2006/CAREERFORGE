import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumForgeCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new QuantumForgeCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('add-a-hadamard-gate', 'Add a Hadamard gate (demo)', 'Circuit', handler);
  palette.registerAction('run-one-thousand-shots', 'Run one thousand shots (demo)', 'Runs', handler);
  palette.registerAction('reset-the-register', 'Reset the register (demo)', 'Circuit', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['add-a-hadamard-gate', 'reset-the-register', 'run-one-thousand-shots']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('THOUSAND'))[0], 'run-one-thousand-shots');
  assert.ok(ids(palette.fuzzySearch('runs')).includes('run-one-thousand-shots'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'run-one-thousand-shots');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['run-one-thousand-shots', 'add-a-hadamard-gate']);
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
