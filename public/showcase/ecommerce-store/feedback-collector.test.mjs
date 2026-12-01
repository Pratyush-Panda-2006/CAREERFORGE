import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EcommerceStoreFeedbackWidget, FACES, MAX_COMMENT } from './feedback-collector.js';

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}

const make = (storage = fakeStorage()) => new EcommerceStoreFeedbackWidget({ storage, now: () => 1700000000000 });

test('a fresh widget has no votes and no average', () => {
  const widget = make();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), null);
  assert.deepEqual(widget.getBreakdown(), { counts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, total: 0, average: null });
  assert.equal(FACES.length, 5);
});

test('submitRating saves the score and trimmed comment and marks the shopper as voted', () => {
  const storage = fakeStorage();
  const widget = make(storage);
  const entry = widget.submitRating(4, '  Fast checkout  ');
  assert.deepEqual(entry, { voter: 'shopper-1', score: 4, comment: 'Fast checkout', at: 1700000000000 });
  assert.equal(widget.hasUserVoted(), true);
  assert.equal(widget.getAverageRating(), 4);
  const saved = JSON.parse(storage.getItem('nexus-store-checkout-feedback'));
  assert.equal(saved.entries.length, 1);
  assert.equal(saved.voter, 'shopper-1');
});

test('submitRating rejects scores outside 1 to 5 and comments over the limit', () => {
  const widget = make();
  for (const bad of [0, 6, 2.5, '', null, undefined, 'abc']) {
    assert.throws(() => widget.submitRating(bad), RangeError, `score ${bad}`);
  }
  assert.throws(() => widget.submitRating(3, 'x'.repeat(MAX_COMMENT + 1)), RangeError);
  assert.doesNotThrow(() => widget.submitRating('3', 'x'.repeat(MAX_COMMENT)));
  assert.equal(widget.entries.length, 1);
});

test('validate returns field messages without throwing', () => {
  const widget = make();
  assert.deepEqual(widget.validate(5, 'ok'), {});
  assert.ok(widget.validate(undefined).score);
  const errors = widget.validate(2, 'y'.repeat(MAX_COMMENT + 5));
  assert.equal(errors.score, undefined);
  assert.match(errors.comment, /5 characters over/);
});

test('a second vote from the same shopper replaces the first', () => {
  const widget = make();
  widget.submitRating(1);
  widget.submitRating(5, 'Changed my mind');
  assert.equal(widget.entries.length, 1);
  assert.equal(widget.getUserRating().score, 5);
  assert.equal(widget.getAverageRating(), 5);
});

test('getAverageRating averages all shoppers to one decimal', () => {
  const widget = make();
  widget.submitRating(5);
  widget.nextShopper();
  assert.equal(widget.hasUserVoted(), false, 'the new shopper has not voted yet');
  widget.submitRating(4);
  widget.nextShopper();
  widget.submitRating(4);
  assert.equal(widget.voter, 'shopper-3');
  assert.equal(widget.getAverageRating(), 4.3);
  assert.deepEqual(widget.getBreakdown().counts, { 1: 0, 2: 0, 3: 0, 4: 2, 5: 1 });
  assert.equal(widget.hasUserVoted('shopper-1'), true);
});

test('ratings and the current shopper survive a reload from storage', () => {
  const storage = fakeStorage();
  const first = make(storage);
  first.submitRating(2, 'Slow page');
  first.nextShopper();
  const again = make(storage);
  assert.equal(again.voter, 'shopper-2');
  assert.equal(again.getAverageRating(), 2);
  assert.equal(again.hasUserVoted('shopper-1'), true);
});

test('broken or tampered storage is ignored instead of trusted', () => {
  const garbage = make(fakeStorage({ 'nexus-store-checkout-feedback': '{not json' }));
  assert.equal(garbage.getAverageRating(), null);
  const tampered = make(fakeStorage({
    'nexus-store-checkout-feedback': JSON.stringify({ entries: [{ voter: 'a', score: 9 }, { voter: 'b', score: 3, comment: 42 }, 'x'] }),
  }));
  assert.equal(tampered.entries.length, 1);
  assert.equal(tampered.entries[0].comment, '');
  assert.equal(tampered.getAverageRating(), 3);
});

test('a storage that throws on save keeps the vote for this visit', () => {
  const storage = fakeStorage();
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  const widget = make(storage);
  widget.submitRating(4);
  assert.equal(widget.saved, false);
  assert.equal(widget.hasUserVoted(), true);
});

test('clearAll wipes ratings and starts over with shopper 1', () => {
  const storage = fakeStorage();
  const widget = make(storage);
  widget.submitRating(3);
  widget.nextShopper();
  widget.clearAll();
  assert.equal(widget.getAverageRating(), null);
  assert.equal(widget.voter, 'shopper-1');
  assert.equal(storage.getItem('nexus-store-checkout-feedback'), null);
});
