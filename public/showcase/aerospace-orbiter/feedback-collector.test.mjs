import test from 'node:test';
import assert from 'node:assert/strict';
import { AerospaceOrbiterFeedbackWidget, SENTIMENTS, cleanComment } from './feedback-collector.js';

const KEY = 'orbiter-x-feedback';

function memory(initial) {
  const data = new Map(initial === undefined ? [] : [[KEY, initial]]);
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}

test('starts with no vote and a zero average', () => {
  const widget = new AerospaceOrbiterFeedbackWidget({ storage: memory() });
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), 0);
  assert.deepEqual(widget.getSummary(), { count: 0, average: 0, latest: null });
});

test('the scale has five sentiments from 1 to 5, each with a text label', () => {
  assert.deepEqual(SENTIMENTS.map((item) => item.score), [1, 2, 3, 4, 5]);
  assert.ok(SENTIMENTS.every((item) => item.label && item.emoji));
});

test('submitRating rejects scores outside 1 to 5 and saves nothing', () => {
  const storage = memory();
  const widget = new AerospaceOrbiterFeedbackWidget({ storage });
  for (const score of [0, 6, 2.5, '4', null, Number.NaN]) {
    const result = widget.submitRating(score, 'hi');
    assert.equal(result.ok, false);
    assert.match(result.errors.score, /rating/);
  }
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(storage.data.has(KEY), false);
});

test('the comment is optional, trimmed and limited to maxLength', () => {
  const widget = new AerospaceOrbiterFeedbackWidget({ maxLength: 10 });
  assert.equal(widget.submitRating(4).entry.comment, '');
  assert.equal(widget.submitRating(4, '   \n  ').entry.comment, '');
  assert.equal(widget.submitRating(5, '  0123456789  ').entry.comment, '0123456789');
  const tooLong = widget.submitRating(5, '01234567890ab');
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.errors.comment, /3 over/);
  assert.equal(widget.entries.length, 3);
});

test('cleanComment drops control characters but keeps line breaks', () => {
  assert.equal(cleanComment('go\u0000 for\u0007 launch\nT-10'), 'go for launch\nT-10');
  assert.equal(cleanComment(undefined), '');
});

test('getAverageRating rounds to one decimal and ratings survive a reload', () => {
  const storage = memory();
  const widget = new AerospaceOrbiterFeedbackWidget({ storage, now: () => 1000 });
  widget.submitRating(5, 'clear pass timeline');
  widget.submitRating(4);
  widget.submitRating(4);
  assert.equal(widget.getAverageRating(), 4.3);

  const reloaded = new AerospaceOrbiterFeedbackWidget({ storage });
  assert.equal(reloaded.hasUserVoted(), true);
  assert.equal(reloaded.getAverageRating(), 4.3);
  assert.deepEqual(reloaded.entries[0], { score: 5, comment: 'clear pass timeline', at: 1000 });
  assert.equal(reloaded.getSummary().latest.score, 4);
});

test('damaged or hand edited storage is ignored', () => {
  assert.equal(new AerospaceOrbiterFeedbackWidget({ storage: memory('{oops') }).hasUserVoted(), false);
  assert.equal(new AerospaceOrbiterFeedbackWidget({ storage: memory('{"score":5}') }).hasUserVoted(), false);
  const mixed = new AerospaceOrbiterFeedbackWidget({ storage: memory('[null,{"score":9},{"score":"5"},{"score":3,"comment":42}]') });
  assert.equal(mixed.entries.length, 1);
  assert.equal(mixed.getAverageRating(), 3);
  assert.equal(mixed.entries[0].comment, '42');
});

test('keeps working when storage throws, and caps the history', () => {
  const storage = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('quota'); },
    removeItem: () => { throw new Error('blocked'); },
  };
  const widget = new AerospaceOrbiterFeedbackWidget({ storage, maxEntries: 2 });
  for (const score of [1, 3, 5]) assert.equal(widget.submitRating(score).ok, true);
  assert.deepEqual(widget.entries.map((entry) => entry.score), [3, 5]);
  assert.equal(widget.getAverageRating(), 4);
  widget.clearRatings();
  assert.equal(widget.hasUserVoted(), false);
});

test('clearRatings removes the saved key', () => {
  const storage = memory();
  const widget = new AerospaceOrbiterFeedbackWidget({ storage });
  widget.submitRating(2, 'telemetry lagged');
  assert.equal(storage.data.has(KEY), true);
  widget.clearRatings();
  assert.equal(storage.data.has(KEY), false);
  assert.equal(new AerospaceOrbiterFeedbackWidget({ storage }).hasUserVoted(), false);
});

test('getSentimentBreakdown tallies ratings across 1 to 5', () => {
  const widget = new AerospaceOrbiterFeedbackWidget();
  widget.clearRatings();
  widget.submitRating(5, 'Great');
  widget.submitRating(3, 'Okay');
  widget.submitRating(5, 'Solid');
  assert.deepEqual(widget.getSentimentBreakdown(), { 1: 0, 2: 0, 3: 1, 4: 0, 5: 2 });
});
