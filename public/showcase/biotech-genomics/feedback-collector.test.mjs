import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BiotechGenomicsFeedbackWidget, MAX_COMMENT, RATINGS } from './feedback-collector.js';

const KEY = 'genome-lab-report-feedback';

function memory(initial) {
  const data = new Map(initial === undefined ? [] : [[KEY, initial]]);
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

const widget = (options = {}) => new BiotechGenomicsFeedbackWidget({ now: () => '2026-12-01T00:00:00.000Z', ...options });

test('a fresh widget has no vote and a 0 average', () => {
  const w = widget({ storage: memory() });
  assert.equal(w.hasUserVoted(), false);
  assert.equal(w.getAverageRating(), 0);
  assert.deepEqual(w.getDistribution(), [0, 0, 0, 0, 0]);
  assert.equal(RATINGS.length, 5);
});

test('submitRating rejects scores outside 1 to 5 and says why', () => {
  const w = widget({ storage: memory() });
  for (const score of [0, 6, 2.5, '4', null, Number.NaN]) {
    const result = w.submitRating(score, 'hi');
    assert.equal(result.ok, false);
    assert.match(result.errors.score, /rating/);
  }
  assert.equal(w.hasUserVoted(), false);
});

test('submitRating rejects a comment over the limit but counts trimmed length', () => {
  const w = widget({ storage: memory() });
  const tooLong = w.submitRating(4, 'x'.repeat(MAX_COMMENT + 1));
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.errors.comment, /280/);
  const padded = w.submitRating(4, `   ${'y'.repeat(MAX_COMMENT)}   `);
  assert.equal(padded.ok, true);
  assert.equal(padded.entry.comment.length, MAX_COMMENT);
});

test('ratings are averaged to one decimal and saved for the next visit', () => {
  const storage = memory();
  const w = widget({ storage });
  assert.equal(w.submitRating(5, '  clear tables  ').ok, true);
  w.submitRating(4);
  w.submitRating(4);
  assert.equal(w.hasUserVoted(), true);

  const reloaded = widget({ storage });
  assert.equal(reloaded.getAverageRating(), 4.3);
  assert.equal(reloaded.entries[0].comment, 'clear tables');
  assert.equal(reloaded.entries[0].at, '2026-12-01T00:00:00.000Z');
  assert.deepEqual(reloaded.getDistribution(), [0, 0, 0, 2, 1]);
});

test('damaged or hand edited storage is ignored entry by entry', () => {
  assert.equal(widget({ storage: memory('{oops') }).hasUserVoted(), false);
  assert.equal(widget({ storage: memory('{"score":5}') }).hasUserVoted(), false);
  const mixed = widget({ storage: memory('[null,{"score":9},{"score":"5"},{"score":2,"comment":7},{"score":3}]') });
  assert.equal(mixed.entries.length, 2);
  assert.equal(mixed.entries[0].comment, '');
  assert.equal(mixed.getAverageRating(), 2.5);
});

test('works without storage and when storage throws', () => {
  const none = widget();
  assert.equal(none.submitRating(3).ok, true);
  assert.equal(none.getAverageRating(), 3);

  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('quota'); },
    removeItem() { throw new Error('blocked'); },
  };
  const w = widget({ storage: blocked });
  const result = w.submitRating(2, 'figures were small');
  assert.equal(result.ok, true);
  assert.equal(result.saved, false);
  assert.equal(w.hasUserVoted(), true);
  w.clear();
  assert.equal(w.hasUserVoted(), false);
});

test('history is capped and clear removes the saved key', () => {
  const storage = memory();
  const w = widget({ storage, limit: 3 });
  [1, 2, 3, 4, 5].forEach((score) => w.submitRating(score));
  assert.deepEqual(w.entries.map((e) => e.score), [3, 4, 5]);
  assert.equal(JSON.parse(storage.data.get(KEY)).length, 3);
  w.clear();
  assert.equal(storage.data.has(KEY), false);
  assert.equal(w.getAverageRating(), 0);
});
