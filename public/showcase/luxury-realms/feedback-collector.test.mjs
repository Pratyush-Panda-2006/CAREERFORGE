import test from 'node:test';
import assert from 'node:assert/strict';
import { LuxuryRealmsFeedbackWidget, SCORE_LABELS } from './feedback-collector.js';

// Small in-memory stand-in for localStorage.
function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}

const KEY = 'aura-realms-concierge-feedback';

test('a new guest has no vote and a zero average', () => {
  const widget = new LuxuryRealmsFeedbackWidget({ storage: memoryStorage() });
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), 0);
  assert.deepEqual(widget.getRecentNotes(), []);
});

test('submitRating stores the score, a trimmed note and the time', () => {
  const storage = memoryStorage();
  const widget = new LuxuryRealmsFeedbackWidget({ storage, now: () => 4200 });
  const result = widget.submitRating(5, '  Seaplane transfer was seamless  ');
  assert.deepEqual(result, { ok: true, entry: { score: 5, comment: 'Seaplane transfer was seamless', at: 4200 } });
  assert.equal(widget.hasUserVoted(), true);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)), [{ score: 5, comment: 'Seaplane transfer was seamless', at: 4200 }]);
});

test('scores outside 1 to 5 and notes over the limit are rejected', () => {
  const widget = new LuxuryRealmsFeedbackWidget({ storage: memoryStorage(), maxComment: 12 });
  for (const score of [0, 6, 3.5, NaN, '4', null, undefined]) {
    const result = widget.submitRating(score);
    assert.equal(result.ok, false);
    assert.ok(result.errors.score);
  }
  const long = widget.submitRating(4, 'y'.repeat(13));
  assert.equal(long.ok, false);
  assert.match(long.errors.comment, /12 characters \(it is 13 now\)/);
  assert.equal(widget.submitRating(4, `   ${'y'.repeat(12)}   `).ok, true, 'surrounding spaces do not count');
  assert.equal(widget.entries.length, 1);
});

test('getAverageRating rounds to one decimal place', () => {
  const widget = new LuxuryRealmsFeedbackWidget({ storage: memoryStorage() });
  [5, 4, 4].forEach((score) => widget.submitRating(score));
  assert.equal(widget.getAverageRating(), 4.3);
  widget.submitRating(1);
  assert.equal(widget.getAverageRating(), 3.5);
});

test('getRecentNotes skips empty notes and lists the newest first', () => {
  const widget = new LuxuryRealmsFeedbackWidget({ storage: memoryStorage() });
  widget.submitRating(5, 'Chef was outstanding');
  widget.submitRating(4, '   ');
  widget.submitRating(3, 'Jet catering was late');
  widget.submitRating(2, 'Villa check-in took an hour');
  widget.submitRating(5, 'Helipad arrival was perfect');
  assert.deepEqual(widget.getRecentNotes().map((note) => note.comment), [
    'Helipad arrival was perfect',
    'Villa check-in took an hour',
    'Jet catering was late',
  ]);
  assert.equal(widget.getRecentNotes(1).length, 1);
});

test('ratings survive a reload and only the newest ones are kept', () => {
  const storage = memoryStorage();
  const first = new LuxuryRealmsFeedbackWidget({ storage, keep: 3 });
  [2, 3, 4, 5].forEach((score) => first.submitRating(score));
  const again = new LuxuryRealmsFeedbackWidget({ storage, keep: 3 });
  assert.deepEqual(again.entries.map((entry) => entry.score), [3, 4, 5]);
  assert.equal(again.hasUserVoted(), true);
  assert.equal(again.getAverageRating(), 4);
});

test('broken or hand-edited storage is ignored instead of crashing', () => {
  assert.deepEqual(new LuxuryRealmsFeedbackWidget({ storage: memoryStorage({ [KEY]: 'not json' }) }).entries, []);
  assert.deepEqual(new LuxuryRealmsFeedbackWidget({ storage: memoryStorage({ [KEY]: '{"score":4}' }) }).entries, []);
  const mixed = JSON.stringify([{ score: 7 }, { score: 4, comment: 99 }, null, { score: 5, comment: ' fine ', at: 'soon' }, { score: 2, at: 10 }]);
  const widget = new LuxuryRealmsFeedbackWidget({ storage: memoryStorage({ [KEY]: mixed }) });
  assert.deepEqual(widget.entries, [
    { score: 4, comment: '', at: 0 },
    { score: 5, comment: 'fine', at: 0 },
    { score: 2, comment: '', at: 10 },
  ]);
});

test('still works when storage is missing or throws', () => {
  const noStorage = new LuxuryRealmsFeedbackWidget();
  assert.equal(noStorage.submitRating(3).ok, true);
  assert.equal(noStorage.hasUserVoted(), true);

  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('blocked'); } };
  const widget = new LuxuryRealmsFeedbackWidget({ storage: blocked });
  assert.equal(widget.submitRating(4).ok, true);
  assert.equal(widget.save(), false);
  assert.equal(widget.getAverageRating(), 4);
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
});

test('clear removes the saved ratings', () => {
  const storage = memoryStorage();
  const widget = new LuxuryRealmsFeedbackWidget({ storage });
  widget.submitRating(5, 'Lovely');
  widget.clear();
  assert.equal(storage.getItem(KEY), null);
  assert.equal(new LuxuryRealmsFeedbackWidget({ storage }).hasUserVoted(), false);
});

test('every score has a guest-facing label', () => {
  assert.deepEqual(Object.keys(SCORE_LABELS), ['1', '2', '3', '4', '5']);
  assert.equal(SCORE_LABELS[3], 'As promised');
  assert.equal(SCORE_LABELS[5], 'Beyond expectations');
});
