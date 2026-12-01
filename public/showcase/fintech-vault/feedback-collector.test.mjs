import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FintechVaultFeedbackWidget } from './feedback-collector.js';

const KEY = 'apexvault-tool-feedback';
const memory = (initial) => {
  const data = new Map(initial === undefined ? [] : [[KEY, initial]]);
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
};

test('starts with no votes', () => {
  const widget = new FintechVaultFeedbackWidget({ storage: memory() });
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.hasUserVoted('debt-planner'), false);
  assert.equal(widget.getAverageRating(), 0);
  assert.equal(widget.getAverageRating('debt-planner'), 0);
});

test('validates the score, the tool and the comment length', () => {
  const widget = new FintechVaultFeedbackWidget({ maxComment: 10 });
  for (const score of [null, 0, 6, 4.5, '5']) assert.equal(widget.submitRating(score, '', 'dca').field, 'score');
  assert.equal(widget.submitRating(4, '', '  ').field, 'tool');
  const long = widget.submitRating(4, 'x'.repeat(12), 'dca');
  assert.deepEqual([long.ok, long.field], [false, 'comment']);
  assert.match(long.error, /limit by 2\./);
  assert.equal(widget.hasUserVoted(), false);
});

test('blocks comments that contain a card or account number', () => {
  const widget = new FintechVaultFeedbackWidget();
  for (const text of ['my card 4111 1111 1111 1111 failed', 'acct 123456789012', 'IBAN digits 1234-5678-9012-3456']) {
    const result = widget.submitRating(2, text, 'fraud-inspection');
    assert.deepEqual([result.ok, result.field], [false, 'comment'], text);
  }
  // Ordinary numbers in feedback are fine.
  assert.equal(widget.submitRating(4, 'Rates like 7.5% over 30 years work, but 2026 dates look odd', 'growth').ok, true);
});

test('one rating per tool: a second vote replaces the first', () => {
  const widget = new FintechVaultFeedbackWidget({ now: () => 42 });
  assert.equal(widget.submitRating(2, 'slow', 'debt-planner').updated, false);
  const again = widget.submitRating(5, '  much better now ', 'debt-planner');
  assert.equal(again.updated, true);
  assert.deepEqual(widget.getRating('debt-planner'), { score: 5, comment: 'much better now', at: 42 });
  assert.equal(Object.keys(widget.ratings).length, 1);
});

test('averages across tools and keeps ratings after a reload', () => {
  const storage = memory();
  const widget = new FintechVaultFeedbackWidget({ storage });
  widget.submitRating(5, '', 'growth-simulator');
  widget.submitRating(4, '', 'currency-converter');
  widget.submitRating(4, '', 'transaction-ledger');
  const reloaded = new FintechVaultFeedbackWidget({ storage });
  assert.equal(reloaded.getAverageRating(), 4.3);
  assert.equal(reloaded.getAverageRating('growth-simulator'), 5);
  assert.equal(reloaded.hasUserVoted('currency-converter'), true);
  assert.equal(reloaded.hasUserVoted('dca-simulator'), false);
});

test('ignores damaged saved data and survives a storage that throws', () => {
  assert.equal(new FintechVaultFeedbackWidget({ storage: memory('not json') }).hasUserVoted(), false);
  assert.equal(new FintechVaultFeedbackWidget({ storage: memory('[{"score":4}]') }).hasUserVoted(), false);
  const mixed = new FintechVaultFeedbackWidget({ storage: memory('{"a":{"score":9},"b":null,"c":{"score":3,"comment":5}}') });
  assert.deepEqual(Object.keys(mixed.ratings), ['c']);
  assert.equal(mixed.getRating('c').comment, '');

  const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => {} };
  const widget = new FintechVaultFeedbackWidget({ storage: broken });
  assert.equal(widget.submitRating(3, '', 'dca-simulator').ok, true);
  assert.equal(widget.getAverageRating(), 3);
});

test('clear removes every rating from storage', () => {
  const storage = memory();
  const widget = new FintechVaultFeedbackWidget({ storage });
  widget.submitRating(1, '', 'fraud-inspection');
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(storage.data.has(KEY), false);
});
