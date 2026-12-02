import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCALE, VirtualMuseum3dFeedbackWidget } from './feedback-collector.js';

const KEY = 'louvre-virtual-feedback';
const memory = (initial) => {
  const data = new Map(initial === undefined ? [] : [[KEY, initial]]);
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
};
const fixedClock = () => new Date('2026-12-01T10:00:00Z');

test('the scale has five steps, each with a text label', () => {
  assert.deepEqual(SCALE.map((step) => step.score), [1, 2, 3, 4, 5]);
  assert.ok(SCALE.every((step) => step.label.length > 0));
});

test('starts with no vote and no average', () => {
  const widget = new VirtualMuseum3dFeedbackWidget({ storage: memory() });
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), null);
});

test('rejects a missing or out of range score', () => {
  const widget = new VirtualMuseum3dFeedbackWidget();
  for (const score of [undefined, 0, 6, 2.5, '4', Number.NaN]) {
    const result = widget.submitRating(score);
    assert.equal(result.ok, false);
    assert.equal(result.field, 'score');
  }
  assert.equal(widget.hasUserVoted(), false);
});

test('rejects a comment over the limit and trims the rest', () => {
  const widget = new VirtualMuseum3dFeedbackWidget({ maxComment: 10, now: fixedClock });
  const tooLong = widget.submitRating(4, 'x'.repeat(11));
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.field, 'comment');
  assert.match(tooLong.error, /10 characters/);

  const ok = widget.submitRating(4, '   lovely   ');
  assert.deepEqual(ok, { ok: true, entry: { score: 4, comment: 'lovely', at: '2026-12-01T10:00:00.000Z' } });
});

test('averages ratings to one decimal and keeps them across reloads', () => {
  const storage = memory();
  const widget = new VirtualMuseum3dFeedbackWidget({ storage });
  widget.submitRating(5, 'the papyrus room');
  widget.submitRating(4);
  widget.submitRating(4);
  assert.equal(widget.hasUserVoted(), true);

  const reloaded = new VirtualMuseum3dFeedbackWidget({ storage });
  assert.equal(reloaded.getAverageRating(), 4.3);
  assert.equal(reloaded.entries[0].comment, 'the papyrus room');
});

test('ignores damaged saved data', () => {
  assert.equal(new VirtualMuseum3dFeedbackWidget({ storage: memory('{oops') }).hasUserVoted(), false);
  assert.equal(new VirtualMuseum3dFeedbackWidget({ storage: memory('{"score":5}') }).hasUserVoted(), false);
  const mixed = new VirtualMuseum3dFeedbackWidget({ storage: memory('[null,{"score":9},{"score":2},{"score":3,"comment":7}]') });
  assert.equal(mixed.getAverageRating(), 2.5);
  assert.equal(mixed.entries[1].comment, '7');
});

test('keeps working when storage throws, and caps the history', () => {
  const storage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('quota'); } };
  const widget = new VirtualMuseum3dFeedbackWidget({ storage, limit: 2 });
  for (const score of [1, 3, 5]) assert.equal(widget.submitRating(score).ok, true);
  assert.equal(widget.entries.length, 2);
  assert.equal(widget.getAverageRating(), 4);
});

test('clear removes the saved ratings', () => {
  const storage = memory();
  const widget = new VirtualMuseum3dFeedbackWidget({ storage });
  widget.submitRating(3);
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(storage.data.has(KEY), false);
});
