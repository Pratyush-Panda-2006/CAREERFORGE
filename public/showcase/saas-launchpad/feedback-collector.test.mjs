import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_COMMENT, SaasLaunchpadFeedbackWidget, SCALE } from './feedback-collector.js';

const KEY = 'cloudpulse-dashboard-feedback';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

const make = (options = {}) => new SaasLaunchpadFeedbackWidget({ storage: memoryStorage(), now: () => 42, ...options });

test('nothing is saved before the first rating', () => {
  const widget = make();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), null);
  assert.deepEqual(widget.getDistribution(), [0, 0, 0, 0, 0]);
  assert.equal(SCALE.length, 5);
});

test('submitRating stores the score and the trimmed comment', () => {
  const storage = memoryStorage();
  const widget = make({ storage });
  const result = widget.submitRating(4, '  Add a p99 line  ');
  assert.deepEqual(result, { ok: true, entry: { score: 4, comment: 'Add a p99 line', at: 42 }, saved: true });
  assert.equal(widget.hasUserVoted(), true);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)), [result.entry]);
});

test('invalid scores are refused with a message', () => {
  const widget = make();
  for (const score of [0, 6, -1, 3.5, '4', null, undefined, NaN]) {
    const result = widget.submitRating(score);
    assert.equal(result.ok, false, `score ${String(score)}`);
    assert.equal(result.errors.score, 'Pick one of the five faces first.');
  }
  assert.equal(widget.hasUserVoted(), false);
});

test('the comment limit counts trimmed characters', () => {
  const widget = make();
  assert.equal(widget.submitRating(3, ` ${'x'.repeat(MAX_COMMENT)} `).ok, true);
  const result = widget.submitRating(3, 'x'.repeat(MAX_COMMENT + 5));
  assert.equal(result.ok, false);
  assert.equal(result.errors.comment, `That is ${MAX_COMMENT + 5} characters. The limit is ${MAX_COMMENT}.`);
  const both = widget.submitRating(9, 'x'.repeat(MAX_COMMENT + 1));
  assert.deepEqual(Object.keys(both.errors).sort(), ['comment', 'score']);
});

test('average and distribution follow the saved ratings', () => {
  const widget = make();
  [5, 5, 4, 2].forEach((score) => widget.submitRating(score));
  assert.equal(widget.getAverageRating(), 4);
  assert.deepEqual(widget.getDistribution(), [0, 1, 0, 1, 2]);
  widget.submitRating(1);
  assert.equal(widget.getAverageRating(), 3.4);
});

test('a new widget picks up saved ratings and skips broken ones', () => {
  const storage = memoryStorage({ [KEY]: JSON.stringify([{ score: 5, comment: 7 }, { score: 0 }, 'x', { score: 2, comment: 'slow', at: 9 }]) });
  const widget = make({ storage });
  assert.deepEqual(widget.entries, [{ score: 5, comment: '', at: 0 }, { score: 2, comment: 'slow', at: 9 }]);
  assert.equal(make({ storage: memoryStorage({ [KEY]: '{"score":5}' }) }).hasUserVoted(), false);
  assert.equal(make({ storage: memoryStorage({ [KEY]: 'nope' }) }).hasUserVoted(), false);
});

test('the oldest ratings drop off past the limit', () => {
  const widget = make({ maxEntries: 2 });
  [1, 2, 3].forEach((score) => widget.submitRating(score));
  assert.deepEqual(widget.entries.map((e) => e.score), [2, 3]);
});

test('blocked or missing storage still counts the rating for this tab', () => {
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('denied'); } };
  const widget = make({ storage: throwing });
  assert.equal(widget.submitRating(5).saved, false);
  assert.equal(widget.hasUserVoted(), true);
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(make({ storage: null }).submitRating(4).saved, false);
});

test('clear wipes the saved ratings', () => {
  const storage = memoryStorage();
  const widget = make({ storage });
  widget.submitRating(5);
  widget.clear();
  assert.equal(storage.getItem(KEY), null);
  assert.equal(make({ storage }).hasUserVoted(), false);
});
