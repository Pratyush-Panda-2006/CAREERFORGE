import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeveloperPortfolioCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new DeveloperPortfolioCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('show-featured-projects', 'Show featured projects (demo)', 'Work', handler);
  palette.registerAction('prepare-an-email-draft', 'Prepare an email draft (demo)', 'Contact', handler);
  palette.registerAction('read-latest-note', 'Read latest note (demo)', 'Work', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['show-featured-projects', 'read-latest-note', 'prepare-an-email-draft']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('PREPARE'))[0], 'prepare-an-email-draft');
  assert.ok(ids(palette.fuzzySearch('contact')).includes('prepare-an-email-draft'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'prepare-an-email-draft');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['prepare-an-email-draft', 'show-featured-projects']);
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
