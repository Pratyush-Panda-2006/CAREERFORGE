import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MOODS, VrMetaverseHubFeedbackWidget } from './feedback-collector.js';

const KEY = 'metaspace-session-feedback';
function fakeStorage(saved) {
  const map = new Map();
  if (saved !== undefined) map.set(KEY, saved);
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test('five moods, lowest to highest', () => {
  assert.deepEqual(MOODS.map((mood) => mood.score), [1, 2, 3, 4, 5]);
  assert.equal(MOODS[0].label, 'Rough');
  assert.equal(MOODS[4].label, 'Amazing');
});

test('a fresh widget has no vote and a null average', () => {
  const widget = new VrMetaverseHubFeedbackWidget({ storage: fakeStorage() });
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), null);
});

test('submitRating refuses anything but a whole score from 1 to 5', () => {
  const widget = new VrMetaverseHubFeedbackWidget();
  for (const score of [null, undefined, 0, -1, 6, 3.5, '5', Number.NaN]) {
    assert.deepEqual(widget.submitRating(score), { ok: false, field: 'score', message: 'Choose how the session felt first.' });
  }
  assert.equal(widget.hasUserVoted(), false);
});

test('submitRating checks the note length after trimming', () => {
  const widget = new VrMetaverseHubFeedbackWidget({ maxComment: 12, clock: () => 1700 });
  const over = widget.submitRating(2, 'a'.repeat(15));
  assert.equal(over.ok, false);
  assert.equal(over.field, 'comment');
  assert.match(over.message, /3 characters over the 12 limit/);

  assert.deepEqual(widget.submitRating(2, `  ${'a'.repeat(12)}  `), { ok: true, rating: { score: 2, comment: 'a'.repeat(12), time: 1700 } });
  assert.equal(widget.submitRating(5, 42).rating.comment, '');
});

test('saves to storage and a new widget reads the same average back', () => {
  const storage = fakeStorage();
  const widget = new VrMetaverseHubFeedbackWidget({ storage });
  widget.submitRating(5, 'portal transitions felt great');
  widget.submitRating(3);
  widget.submitRating(3);
  assert.equal(widget.getAverageRating(), 3.7);

  const again = new VrMetaverseHubFeedbackWidget({ storage });
  assert.equal(again.hasUserVoted(), true);
  assert.equal(again.getAverageRating(), 3.7);
  assert.equal(again.ratings[0].comment, 'portal transitions felt great');
});

test('broken or tampered storage is ignored', () => {
  for (const bad of ['not json', '{"score":4}', '42', 'null']) {
    assert.equal(new VrMetaverseHubFeedbackWidget({ storage: fakeStorage(bad) }).hasUserVoted(), false);
  }
  const mixed = new VrMetaverseHubFeedbackWidget({ storage: fakeStorage('[{"score":0},{"score":"5"},{"score":4,"comment":["x"]},{"score":2}]') });
  assert.deepEqual(mixed.ratings.map((rating) => rating.score), [4, 2]);
  assert.equal(mixed.ratings[0].comment, '');
  assert.equal(mixed.getAverageRating(), 3);
});

test('storage that throws does not break voting, and only the newest ratings are kept', () => {
  const storage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('denied'); } };
  const widget = new VrMetaverseHubFeedbackWidget({ storage, keep: 3 });
  for (const score of [1, 2, 4, 4, 5]) assert.equal(widget.submitRating(score).ok, true);
  assert.deepEqual(widget.ratings.map((rating) => rating.score), [4, 4, 5]);
  assert.equal(widget.getAverageRating(), 4.3);
  widget.forget();
  assert.equal(widget.hasUserVoted(), false);
});

test('forget clears memory and storage', () => {
  const storage = fakeStorage();
  const widget = new VrMetaverseHubFeedbackWidget({ storage });
  widget.submitRating(4);
  widget.forget();
  assert.equal(widget.getAverageRating(), null);
  assert.equal(storage.map.has(KEY), false);
});
