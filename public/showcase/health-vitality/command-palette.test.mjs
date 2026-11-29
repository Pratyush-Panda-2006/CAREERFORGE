import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HealthVitalityCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new HealthVitalityCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('log-a-workout', 'Log a workout (demo)', 'Tracking', handler);
  palette.registerAction('review-sleep-trend', 'Review sleep trend (demo)', 'Insights', handler);
  palette.registerAction('add-a-glass-of-water', 'Add a glass of water (demo)', 'Tracking', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['log-a-workout', 'add-a-glass-of-water', 'review-sleep-trend']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('REVIEW'))[0], 'review-sleep-trend');
  assert.ok(ids(palette.fuzzySearch('insights')).includes('review-sleep-trend'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'review-sleep-trend');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['review-sleep-trend', 'log-a-workout']);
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
