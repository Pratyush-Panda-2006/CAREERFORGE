import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DocsPortalFeedbackWidget, MAX_COMMENT, SCALE, STORAGE_KEY, memoryStorage } from './feedback-collector.js';

const widgetFor = (sectionId, storage) => new DocsPortalFeedbackWidget({ sectionId, storage, now: () => '2026-12-01T10:00:00.000Z' });

describe('DocsPortalFeedbackWidget', () => {
  it('has a five step scale, each with an emoji and a text label', () => {
    assert.deepEqual(SCALE.map((s) => s.score), [1, 2, 3, 4, 5]);
    assert.ok(SCALE.every((s) => s.emoji && s.label));
  });

  it('submitRating saves a score and a trimmed comment, and hasUserVoted turns true', () => {
    const storage = memoryStorage();
    const widget = widgetFor('auth', storage);
    assert.equal(widget.hasUserVoted(), false);
    const result = widget.submitRating('4', '  The 401 note saved me.  ');
    assert.deepEqual(result, {
      ok: true,
      saved: true,
      entry: { score: 4, comment: 'The 401 note saved me.', at: '2026-12-01T10:00:00.000Z' },
    });
    assert.equal(widget.hasUserVoted(), true);
    assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).auth.score, 4);
  });

  it('rejects missing or out of range scores', () => {
    const widget = widgetFor('auth', memoryStorage());
    for (const bad of [null, undefined, '', ' ', 0, 6, 2.5, -1, 'great', true, [3]]) {
      const result = widget.submitRating(bad);
      assert.equal(result.ok, false, `rejects ${JSON.stringify(bad)}`);
      assert.match(result.errors.score, /Pick how helpful/);
    }
    assert.equal(widget.hasUserVoted(), false);
  });

  it('enforces the comment limit on the trimmed text', () => {
    const widget = widgetFor('auth', memoryStorage());
    const tooLong = widget.submitRating(3, 'x'.repeat(MAX_COMMENT + 1));
    assert.equal(tooLong.ok, false);
    assert.match(tooLong.errors.comment, /500 characters or fewer \(it has 501\)/);
    assert.equal(widget.submitRating(3, `  ${'y'.repeat(MAX_COMMENT)}  `).ok, true, 'surrounding spaces do not count');
  });

  it('allows one vote per section until it is withdrawn', () => {
    const widget = widgetFor('dispatch', memoryStorage());
    assert.equal(widget.submitRating(2).ok, true);
    const again = widget.submitRating(5);
    assert.equal(again.ok, false);
    assert.match(again.errors.vote, /already rated/);
    assert.equal(widget.getRating().score, 2);
    assert.equal(widget.withdrawVote(), true);
    assert.equal(widget.withdrawVote(), false, 'nothing left to withdraw');
    assert.equal(widget.submitRating(5).ok, true);
    assert.equal(widget.getRating().score, 5);
  });

  it('getAverageRating averages every section in the same storage, to one decimal', () => {
    const storage = memoryStorage();
    const auth = widgetFor('auth', storage);
    assert.equal(auth.getAverageRating(), null, 'null before any rating');
    auth.submitRating(5);
    widgetFor('dispatch', storage).submitRating(4);
    widgetFor('limits', storage).submitRating(4);
    assert.equal(auth.getAverageRating(), 4.3);
    assert.equal(auth.getRatings().length, 3);
  });

  it('reads broken or foreign storage as empty and survives storage that throws', () => {
    const storage = memoryStorage();
    storage.setItem(STORAGE_KEY, '{not json');
    const widget = widgetFor('auth', storage);
    assert.equal(widget.hasUserVoted(), false);
    assert.equal(widget.getAverageRating(), null);
    storage.setItem(STORAGE_KEY, JSON.stringify({ auth: { score: 9 }, limits: 'nope', dispatch: { score: 3 } }));
    assert.equal(widget.hasUserVoted(), false, 'score 9 is not a valid vote');
    assert.equal(widget.getAverageRating(), 3);

    const blocked = widgetFor('auth', {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
    });
    const result = blocked.submitRating(4);
    assert.equal(result.ok, true);
    assert.equal(result.saved, false);
  });
});
