import assert from 'node:assert/strict';
import { test } from 'node:test';
import { labelFor, MAX_COMMENT, RealEstateLuxeFeedbackWidget, summaryText } from './feedback-collector.js';

// Small stand-in for localStorage so the tests can see what gets written.
function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

const make = (options = {}) => new RealEstateLuxeFeedbackWidget({ storage: memoryStorage(), now: () => 1000, ...options });

test('a new visitor has not voted and has no average yet', () => {
  const widget = make();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), null);
  assert.equal(summaryText(widget), '');
});

test('submitRating saves a trimmed entry and marks the user as voted', () => {
  const storage = memoryStorage();
  const widget = make({ storage });
  const result = widget.submitRating(4, '  Lovely terrace  ');
  assert.equal(result.ok, true);
  assert.equal(result.saved, true);
  assert.deepEqual(result.entry, { score: 4, comment: 'Lovely terrace', at: 1000 });
  assert.equal(widget.hasUserVoted(), true);
  assert.deepEqual(JSON.parse(storage.getItem('vanguard-estates-viewing-feedback')), [result.entry]);
});

test('a score outside 1 to 5 or not a whole number is rejected', () => {
  const widget = make();
  for (const bad of [0, 6, 2.5, '3', null, undefined, NaN]) {
    const result = widget.submitRating(bad, '');
    assert.equal(result.ok, false, `score ${String(bad)} should fail`);
    assert.ok(result.errors.score);
  }
  assert.equal(widget.hasUserVoted(), false);
});

test('the comment is optional but has a length limit after trimming', () => {
  const widget = make();
  assert.equal(widget.submitRating(5).ok, true);
  assert.equal(widget.submitRating(5, `${'a'.repeat(MAX_COMMENT)}   `).ok, true);
  const tooLong = widget.submitRating(5, 'a'.repeat(MAX_COMMENT + 1));
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.errors.comment, /301/);
  assert.equal(widget.ratings.length, 2);
});

test('getAverageRating rounds to one decimal over every saved rating', () => {
  const widget = make();
  widget.submitRating(5);
  widget.submitRating(4);
  widget.submitRating(4);
  assert.equal(widget.getAverageRating(), 4.3);
  assert.equal(summaryText(widget), '3 ratings saved in this browser, averaging 4.3 out of 5.');
});

test('ratings survive a reload and broken saved entries are skipped', () => {
  const storage = memoryStorage({
    'vanguard-estates-viewing-feedback': JSON.stringify([{ score: 2, comment: 'ok', at: 5 }, { score: 9 }, null, { score: 4 }]),
  });
  const widget = make({ storage });
  assert.deepEqual(widget.ratings.map((r) => r.score), [2, 4]);
  assert.equal(widget.getAverageRating(), 3);
  assert.equal(make({ storage: memoryStorage({ 'vanguard-estates-viewing-feedback': '{not json' }) }).hasUserVoted(), false);
});

test('only the newest entries are kept', () => {
  const widget = make({ maxEntries: 3 });
  [1, 2, 3, 4, 5].forEach((score) => widget.submitRating(score));
  assert.deepEqual(widget.ratings.map((r) => r.score), [3, 4, 5]);
});

test('blocked storage still accepts the rating for this tab', () => {
  const storage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem() {} };
  const widget = make({ storage });
  const result = widget.submitRating(3);
  assert.equal(result.ok, true);
  assert.equal(result.saved, false);
  assert.equal(widget.hasUserVoted(), true);
  assert.equal(make({ storage: null }).submitRating(3).saved, false);
});

test('clear removes the saved ratings', () => {
  const storage = memoryStorage();
  const widget = make({ storage });
  widget.submitRating(5);
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(storage.getItem('vanguard-estates-viewing-feedback'), null);
  assert.equal(labelFor(5), 'Superb');
});
