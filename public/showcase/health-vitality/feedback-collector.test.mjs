import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HealthVitalityFeedbackWidget, labelFor, MAX_COMMENT, summaryText } from './feedback-collector.js';

const KEY = 'vitalityai-report-feedback';

// In-memory stand-in for localStorage.
function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

const make = (options = {}) => new HealthVitalityFeedbackWidget({ storage: memoryStorage(), now: () => 1700, ...options });

test('starts with no votes, no average and an empty distribution', () => {
  const widget = make();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), null);
  assert.equal(summaryText(widget), '');
  assert.deepEqual(widget.getDistribution().map((row) => [row.score, row.count, row.percent]), [
    [5, 0, 0], [4, 0, 0], [3, 0, 0], [2, 0, 0], [1, 0, 0],
  ]);
});

test('submitRating stores a trimmed note, the picked tags and marks the user as voted', () => {
  const storage = memoryStorage();
  const widget = make({ storage });
  const result = widget.submitRating(4, '  Loved the sleep chart  ', ['labs', 'charts']);
  assert.equal(result.ok, true);
  assert.equal(result.saved, true);
  assert.deepEqual(result.entry, { score: 4, comment: 'Loved the sleep chart', tags: ['charts', 'labs'], at: 1700 });
  assert.equal(widget.hasUserVoted(), true);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)), [result.entry]);
});

test('unknown or repeated tags are dropped and tags are optional', () => {
  const widget = make();
  assert.deepEqual(widget.submitRating(3, '', ['sleep', 'sleep', 'spam', 7]).entry.tags, ['sleep']);
  assert.deepEqual(widget.submitRating(3, '', 'sleep').entry.tags, []);
  assert.deepEqual(widget.submitRating(3).entry.tags, []);
});

test('rejects a score that is not a whole number from 1 to 5', () => {
  const widget = make();
  for (const bad of [0, 6, 4.5, '5', null, undefined, NaN, -1]) {
    const result = widget.submitRating(bad);
    assert.equal(result.ok, false, `score ${String(bad)} should fail`);
    assert.match(result.errors.score, /Not helpful to Very helpful/);
  }
  assert.equal(widget.hasUserVoted(), false);
});

test('the note is optional but capped after trimming', () => {
  const widget = make();
  assert.equal(widget.submitRating(5, `  ${'b'.repeat(MAX_COMMENT)}  `).ok, true);
  const tooLong = widget.submitRating(5, 'b'.repeat(MAX_COMMENT + 5));
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.errors.comment, /245/);
  assert.equal(tooLong.errors.score, undefined);
  const both = widget.submitRating(0, 'b'.repeat(MAX_COMMENT + 1));
  assert.deepEqual(Object.keys(both.errors).sort(), ['comment', 'score']);
  assert.equal(widget.ratings.length, 1);
});

test('average and distribution cover every saved rating', () => {
  const widget = make();
  [5, 4, 4, 2].forEach((score) => widget.submitRating(score));
  assert.equal(widget.getAverageRating(), 3.8);
  const rows = Object.fromEntries(widget.getDistribution().map((row) => [row.label, [row.count, row.percent]]));
  assert.deepEqual(rows, { 'Very helpful': [1, 25], Helpful: [2, 50], Okay: [0, 0], 'A little': [1, 25], 'Not helpful': [0, 0] });
  assert.equal(summaryText(widget), '4 ratings saved on this device, average 3.8 out of 5.');
  widget.clear();
  widget.submitRating(1);
  assert.equal(summaryText(widget), '1 rating saved on this device, average 1.0 out of 5.');
});

test('saved ratings come back after a reload and broken entries are skipped', () => {
  const storage = memoryStorage({
    [KEY]: JSON.stringify([
      { score: 5, comment: 'great', tags: ['sleep', 'nope'], at: 10 },
      { score: '4' },
      null,
      { score: 2, comment: { text: 'x' }, tags: 'labs' },
      { score: 11 },
    ]),
  });
  const widget = make({ storage });
  assert.deepEqual(widget.ratings, [
    { score: 5, comment: 'great', tags: ['sleep'], at: 10 },
    { score: 2, comment: '', tags: [], at: 0 },
  ]);
  assert.equal(widget.getAverageRating(), 3.5);
  assert.equal(make({ storage: memoryStorage({ [KEY]: 'not json' }) }).hasUserVoted(), false);
  assert.equal(make({ storage: memoryStorage({ [KEY]: '{"score":5}' }) }).hasUserVoted(), false);
});

test('only the newest ratings are kept', () => {
  const widget = make({ maxEntries: 2 });
  [1, 2, 3].forEach((score) => widget.submitRating(score));
  assert.deepEqual(widget.ratings.map((entry) => entry.score), [2, 3]);
});

test('blocked storage still counts the rating for this tab', () => {
  const blocked = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('quota'); },
    removeItem() { throw new Error('denied'); },
  };
  const widget = make({ storage: blocked });
  const result = widget.submitRating(4);
  assert.equal(result.ok, true);
  assert.equal(result.saved, false);
  assert.equal(widget.hasUserVoted(), true);
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(make({ storage: null }).submitRating(2).saved, false);
});

test('clear wipes saved feedback and labels match the scale', () => {
  const storage = memoryStorage();
  const widget = make({ storage });
  widget.submitRating(5, 'ok', ['charts']);
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(storage.getItem(KEY), null);
  assert.equal(labelFor(1), 'Not helpful');
  assert.equal(labelFor(5), 'Very helpful');
  assert.equal(labelFor(9), '');
});
