import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FestivalHubFeedbackWidget, commentLength } from './feedback-collector.js';

const KEY = 'pulse-wave-feedback';
const memory = (initial) => {
  const data = new Map(initial === undefined ? [] : [[KEY, initial]]);
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
};

test('starts with no vote and a zero average', () => {
  const widget = new FestivalHubFeedbackWidget({ storage: memory() });
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), 0);
});

test('rejects a missing or out of range score and says which field is wrong', () => {
  const widget = new FestivalHubFeedbackWidget();
  for (const score of [null, 0, 6, 3.5, '4', Number.NaN]) {
    const result = widget.submitRating(score, 'loud');
    assert.equal(result.ok, false);
    assert.equal(result.field, 'score');
  }
  assert.equal(widget.hasUserVoted(), false);
});

test('rejects a note over the limit, counting an emoji as one character', () => {
  const widget = new FestivalHubFeedbackWidget({ maxComment: 5 });
  assert.equal(commentLength('  \u{1F929}\u{1F929}\u{1F929}  '), 3);
  assert.equal(widget.submitRating(4, '\u{1F929}'.repeat(5)).ok, true);
  const result = widget.submitRating(4, 'abcdef');
  assert.deepEqual([result.ok, result.field], [false, 'comment']);
  assert.match(result.error, /limit by 1\./);
});

test('averages ratings to one decimal and keeps them across reloads', () => {
  const storage = memory();
  const widget = new FestivalHubFeedbackWidget({ storage, now: () => 1700 });
  widget.submitRating(5, '  bass vault was unreal  ');
  widget.submitRating(4);
  widget.submitRating(4);
  assert.equal(widget.hasUserVoted(), true);

  const reloaded = new FestivalHubFeedbackWidget({ storage });
  assert.equal(reloaded.getAverageRating(), 4.3);
  assert.deepEqual(reloaded.entries[0], { score: 5, comment: 'bass vault was unreal', at: 1700 });
});

test('drops damaged saved data instead of crashing', () => {
  assert.equal(new FestivalHubFeedbackWidget({ storage: memory('{broken') }).hasUserVoted(), false);
  assert.equal(new FestivalHubFeedbackWidget({ storage: memory('{"score":5}') }).hasUserVoted(), false);
  const mixed = new FestivalHubFeedbackWidget({ storage: memory('[null,{"score":9},{"score":2,"comment":7},{"score":4}]') });
  assert.equal(mixed.entries.length, 2);
  assert.equal(mixed.entries[0].comment, '');
  assert.equal(mixed.getAverageRating(), 3);
});

test('keeps only the newest entries and survives a storage that refuses writes', () => {
  const storage = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
  const widget = new FestivalHubFeedbackWidget({ storage, maxEntries: 2 });
  for (const score of [1, 3, 5]) assert.equal(widget.submitRating(score).ok, true);
  assert.deepEqual(widget.entries.map((entry) => entry.score), [3, 5]);
  assert.equal(widget.getAverageRating(), 4);
});

test('clear removes the saved ratings', () => {
  const storage = memory();
  const widget = new FestivalHubFeedbackWidget({ storage });
  widget.submitRating(2);
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(storage.data.has(KEY), false);
  assert.equal(new FestivalHubFeedbackWidget({ storage }).hasUserVoted(), false);
});
