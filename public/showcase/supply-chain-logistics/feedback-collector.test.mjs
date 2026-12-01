import test from 'node:test';
import assert from 'node:assert/strict';
import { SupplyChainLogisticsFeedbackWidget, SCORE_LABELS } from './feedback-collector.js';

// In-memory stand-in for localStorage.
function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}

const KEY = 'freight-flow-eta-feedback';

test('starts empty with no vote and a zero average', () => {
  const widget = new SupplyChainLogisticsFeedbackWidget({ storage: memoryStorage() });
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), 0);
  assert.deepEqual(widget.getDistribution(), { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
});

test('submitRating saves a trimmed comment and the time', () => {
  const storage = memoryStorage();
  const widget = new SupplyChainLogisticsFeedbackWidget({ storage, now: () => 1700 });
  const result = widget.submitRating(4, '  ETA moved twice at transshipment  ');
  assert.deepEqual(result, { ok: true, entry: { score: 4, comment: 'ETA moved twice at transshipment', at: 1700 } });
  assert.equal(widget.hasUserVoted(), true);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)), [{ score: 4, comment: 'ETA moved twice at transshipment', at: 1700 }]);
});

test('rejects scores outside 1 to 5 and comments over the limit', () => {
  const widget = new SupplyChainLogisticsFeedbackWidget({ storage: memoryStorage(), maxComment: 10 });
  for (const score of [0, 6, 2.5, NaN, '4', null]) {
    const result = widget.submitRating(score);
    assert.equal(result.ok, false);
    assert.ok(result.errors.score);
  }
  const long = widget.submitRating(5, 'x'.repeat(11));
  assert.equal(long.ok, false);
  assert.match(long.errors.comment, /10 characters \(now 11\)/);
  assert.equal(widget.submitRating(5, `  ${'x'.repeat(10)}  `).ok, true, 'spaces around the text do not count');
  assert.equal(widget.entries.length, 1);
});

test('getAverageRating rounds to one decimal', () => {
  const widget = new SupplyChainLogisticsFeedbackWidget({ storage: memoryStorage() });
  widget.submitRating(5);
  widget.submitRating(4);
  widget.submitRating(4);
  assert.equal(widget.getAverageRating(), 4.3);
  assert.deepEqual(widget.getDistribution(), { 1: 0, 2: 0, 3: 0, 4: 2, 5: 1 });
});

test('ratings survive a reload and only the newest ones are kept', () => {
  const storage = memoryStorage();
  const first = new SupplyChainLogisticsFeedbackWidget({ storage, keep: 3 });
  [1, 2, 3, 4].forEach((score) => first.submitRating(score));
  const again = new SupplyChainLogisticsFeedbackWidget({ storage, keep: 3 });
  assert.deepEqual(again.entries.map((entry) => entry.score), [2, 3, 4]);
  assert.equal(again.hasUserVoted(), true);
  assert.equal(again.getAverageRating(), 3);
});

test('broken or hand-edited storage is ignored instead of crashing', () => {
  assert.deepEqual(new SupplyChainLogisticsFeedbackWidget({ storage: memoryStorage({ [KEY]: '{not json' }) }).entries, []);
  assert.deepEqual(new SupplyChainLogisticsFeedbackWidget({ storage: memoryStorage({ [KEY]: '{"score":5}' }) }).entries, []);
  const mixed = JSON.stringify([{ score: 9 }, { score: 3, comment: 42 }, null, { score: 5, comment: 'ok', at: 'x' }]);
  const widget = new SupplyChainLogisticsFeedbackWidget({ storage: memoryStorage({ [KEY]: mixed }) });
  assert.deepEqual(widget.entries, [{ score: 3, comment: '', at: 0 }, { score: 5, comment: 'ok', at: 0 }]);
});

test('still works when storage is missing or throws', () => {
  const noStorage = new SupplyChainLogisticsFeedbackWidget();
  assert.equal(noStorage.submitRating(3).ok, true);
  assert.equal(noStorage.hasUserVoted(), true);

  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); }, removeItem() { throw new Error('blocked'); } };
  const widget = new SupplyChainLogisticsFeedbackWidget({ storage: throwing });
  assert.equal(widget.submitRating(2).ok, true);
  assert.equal(widget.save(), false);
  assert.equal(widget.getAverageRating(), 2);
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
});

test('clear wipes saved ratings from storage', () => {
  const storage = memoryStorage();
  const widget = new SupplyChainLogisticsFeedbackWidget({ storage });
  widget.submitRating(5);
  widget.clear();
  assert.equal(storage.getItem(KEY), null);
  assert.equal(new SupplyChainLogisticsFeedbackWidget({ storage }).hasUserVoted(), false);
});

test('every score has an ETA accuracy label', () => {
  assert.deepEqual(Object.keys(SCORE_LABELS), ['1', '2', '3', '4', '5']);
  assert.equal(SCORE_LABELS[1], 'Way off');
  assert.equal(SCORE_LABELS[5], 'Spot on');
});
