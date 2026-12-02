import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EdtechAcademyCommandPalette } from './command-palette.js';

function build(calls = []) {
  const palette = new EdtechAcademyCommandPalette();
  const handler = (action) => calls.push(action.id);
  palette.registerAction('resume-last-lesson', 'Resume last lesson (demo)', 'Lessons', handler);
  palette.registerAction('ask-a-mentor', 'Ask a mentor (demo)', 'Support', handler);
  palette.registerAction('take-the-module-quiz', 'Take the module quiz (demo)', 'Lessons', handler);
  return palette;
}
const ids = (results) => results.map((action) => action.id);

test('an empty query lists everything grouped by category', () => {
  assert.deepEqual(ids(build().fuzzySearch('')), ['resume-last-lesson', 'take-the-module-quiz', 'ask-a-mentor']);
});

test('matches whole words, letter sequences and category names', () => {
  const palette = build();
  assert.equal(ids(palette.fuzzySearch('MENTOR'))[0], 'ask-a-mentor');
  assert.ok(ids(palette.fuzzySearch('support')).includes('ask-a-mentor'));
  assert.deepEqual(palette.fuzzySearch('qqxz'), []);
});

test('selection wraps and executes the highlighted action', () => {
  const calls = [];
  const palette = build(calls);
  palette.fuzzySearch('');
  palette.moveSelection(-1);
  assert.equal(palette.executeSelected(), 'ask-a-mentor');
  palette.moveSelection(1);
  palette.executeSelected();
  assert.deepEqual(calls, ['ask-a-mentor', 'resume-last-lesson']);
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
