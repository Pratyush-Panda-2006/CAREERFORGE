import test from 'node:test';
import assert from 'node:assert/strict';
import { NeurotechInterfaceFeedbackWidget, SCORE_LABELS, SCORES } from './feedback-collector.js';

// Minimal localStorage stand-in.
function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}

const KEY = 'synapse-eeg-session-feedback';

test('nothing rated yet: no vote, zero average, empty distribution', () => {
  const widget = new NeurotechInterfaceFeedbackWidget({ storage: memoryStorage() });
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), 0);
  assert.equal(widget.getLatest(), null);
  assert.deepEqual(widget.getDistribution(), { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
});

test('submitRating saves score, trimmed comment and time to storage', () => {
  const storage = memoryStorage();
  const widget = new NeurotechInterfaceFeedbackWidget({ storage, now: () => 9000 });
  const result = widget.submitRating(4, '  Alpha tone helped me settle  ');
  assert.deepEqual(result, { ok: true, entry: { score: 4, comment: 'Alpha tone helped me settle', at: 9000 } });
  assert.equal(widget.hasUserVoted(), true);
  assert.deepEqual(widget.getLatest(), result.entry);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)), [result.entry]);
});

test('invalid scores and long comments come back as field errors', () => {
  const widget = new NeurotechInterfaceFeedbackWidget({ storage: memoryStorage(), maxComment: 8 });
  for (const score of [0, 6, -1, 4.2, NaN, '5', null, undefined]) {
    const result = widget.submitRating(score, 'ok');
    assert.equal(result.ok, false);
    assert.match(result.errors.score, /from 1 \(Frustrated\) to 5 \(In the zone\)/);
    assert.equal(result.errors.comment, undefined);
  }
  const both = widget.submitRating(9, 'z'.repeat(9));
  assert.deepEqual(Object.keys(both.errors).sort(), ['comment', 'score']);
  assert.equal(both.errors.comment, 'Comment is 9 characters. The limit is 8.');
  assert.equal(widget.submitRating(3, `  ${'z'.repeat(8)}\n`).ok, true, 'whitespace around the text is not counted');
  assert.equal(widget.entries.length, 1);
});

test('getAverageRating rounds to one decimal place', () => {
  const widget = new NeurotechInterfaceFeedbackWidget({ storage: memoryStorage() });
  [5, 5, 4].forEach((score) => widget.submitRating(score));
  assert.equal(widget.getAverageRating(), 4.7);
  widget.submitRating(1);
  assert.equal(widget.getAverageRating(), 3.8);
});

test('getDistribution counts each score', () => {
  const widget = new NeurotechInterfaceFeedbackWidget({ storage: memoryStorage() });
  [3, 4, 4, 5, 2, 4].forEach((score) => widget.submitRating(score));
  assert.deepEqual(widget.getDistribution(), { 1: 0, 2: 1, 3: 1, 4: 3, 5: 1 });
  assert.equal(widget.getLatest().score, 4);
});

test('ratings survive a reload and the oldest drop off past the keep limit', () => {
  const storage = memoryStorage();
  const first = new NeurotechInterfaceFeedbackWidget({ storage, keep: 2 });
  [1, 3, 5].forEach((score) => first.submitRating(score));
  const reloaded = new NeurotechInterfaceFeedbackWidget({ storage, keep: 2 });
  assert.deepEqual(reloaded.entries.map((entry) => entry.score), [3, 5]);
  assert.equal(reloaded.getAverageRating(), 4);
});

test('broken or hand-edited storage is ignored instead of crashing', () => {
  assert.deepEqual(new NeurotechInterfaceFeedbackWidget({ storage: memoryStorage({ [KEY]: '[oops' }) }).entries, []);
  assert.deepEqual(new NeurotechInterfaceFeedbackWidget({ storage: memoryStorage({ [KEY]: '"5"' }) }).entries, []);
  const messy = JSON.stringify([{ score: 0 }, { score: '4' }, { score: 2, comment: ['x'] }, 7, { score: 5, comment: ' deep focus ', at: 12 }]);
  const widget = new NeurotechInterfaceFeedbackWidget({ storage: memoryStorage({ [KEY]: messy }) });
  assert.deepEqual(widget.entries, [
    { score: 2, comment: '', at: 0 },
    { score: 5, comment: 'deep focus', at: 12 },
  ]);
});

test('works without storage and when storage throws', () => {
  const inMemory = new NeurotechInterfaceFeedbackWidget();
  assert.equal(inMemory.submitRating(5).ok, true);
  assert.equal(inMemory.hasUserVoted(), true);

  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('denied'); } };
  const widget = new NeurotechInterfaceFeedbackWidget({ storage: throwing });
  assert.deepEqual(widget.entries, []);
  assert.equal(widget.submitRating(2).ok, true);
  assert.equal(widget.save(), false);
  assert.equal(widget.getAverageRating(), 2);
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
});

test('clear removes everything from storage', () => {
  const storage = memoryStorage();
  const widget = new NeurotechInterfaceFeedbackWidget({ storage });
  widget.submitRating(3);
  widget.clear();
  assert.equal(storage.getItem(KEY), null);
  assert.equal(new NeurotechInterfaceFeedbackWidget({ storage }).hasUserVoted(), false);
});

test('labels cover every score from 1 to 5', () => {
  assert.deepEqual(SCORES, [1, 2, 3, 4, 5]);
  assert.deepEqual(SCORES.map((score) => SCORE_LABELS[score]), ['Frustrated', 'Distracted', 'Neutral', 'Calm', 'In the zone']);
});
