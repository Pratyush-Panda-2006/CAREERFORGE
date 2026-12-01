import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DroneDeliverySkywayFeedbackWidget, FACES, MAX_COMMENT, STORAGE_KEY, memoryStorage } from './feedback-collector.js';

const AT = '2026-12-01T09:30:00.000Z';
const widgetFor = (deliveryId, storage) => new DroneDeliverySkywayFeedbackWidget({ deliveryId, storage, clock: () => AT });

describe('DroneDeliverySkywayFeedbackWidget', () => {
  it('uses a five face scale, each with an emoji and a text label', () => {
    assert.deepEqual(FACES.map((face) => face.score), [1, 2, 3, 4, 5]);
    assert.ok(FACES.every((face) => face.emoji && face.label));
  });

  it('submitRating stores the score and the trimmed note, and hasUserVoted flips to true', () => {
    const storage = memoryStorage();
    const widget = widgetFor('SKY-7731', storage);
    assert.equal(widget.hasUserVoted(), false);
    const result = widget.submitRating('5', '  Landed right on the balcony pad.  ');
    assert.deepEqual(result, {
      ok: true,
      saved: true,
      rating: { score: 5, comment: 'Landed right on the balcony pad.', at: AT },
    });
    assert.equal(widget.hasUserVoted(), true);
    assert.equal(JSON.parse(storage.getItem(STORAGE_KEY))['SKY-7731'].score, 5);
  });

  it('refuses missing, out of range or non whole scores', () => {
    const widget = widgetFor('SKY-7731', memoryStorage());
    for (const bad of [null, undefined, '', '  ', 0, 6, 3.5, -2, 'great', true, [4], {}]) {
      const result = widget.submitRating(bad);
      assert.equal(result.ok, false, `refuses ${JSON.stringify(bad)}`);
      assert.match(result.errors.score, /Pick a face/);
    }
    assert.equal(widget.hasUserVoted(), false);
  });

  it('checks the note length after trimming', () => {
    const widget = widgetFor('SKY-7746', memoryStorage());
    const tooLong = widget.submitRating(2, 'w'.repeat(MAX_COMMENT + 1));
    assert.equal(tooLong.ok, false);
    assert.match(tooLong.errors.comment, /280 characters \(it has 281\)/);
    assert.equal(widget.submitRating(2, `   ${'w'.repeat(MAX_COMMENT)}   `).ok, true);
    assert.equal(widget.getRating().comment.length, MAX_COMMENT);
  });

  it('takes one vote per delivery until clearRating', () => {
    const widget = widgetFor('SKY-7790', memoryStorage());
    assert.equal(widget.submitRating(2, 'Six minutes late.').ok, true);
    const again = widget.submitRating(4);
    assert.equal(again.ok, false);
    assert.match(again.errors.vote, /already rated/);
    assert.equal(widget.getRating().score, 2);
    assert.equal(widget.clearRating(), true);
    assert.equal(widget.clearRating(), false, 'nothing left to clear');
    assert.equal(widget.submitRating(4).ok, true);
    assert.equal(widget.getRating().score, 4);
  });

  it('getAverageRating covers every delivery in the same storage, rounded to one decimal', () => {
    const storage = memoryStorage();
    const first = widgetFor('SKY-7731', storage);
    assert.equal(first.getAverageRating(), null, 'null before any rating');
    first.submitRating(5);
    widgetFor('SKY-7746', storage).submitRating(4);
    widgetFor('SKY-7790', storage).submitRating(2);
    assert.equal(first.getAverageRating(), 3.7);
    assert.equal(first.getAllRatings().length, 3);
    assert.equal(widgetFor('other', memoryStorage()).getAverageRating(), null, 'separate storage, separate average');
  });

  it('treats broken or foreign data as empty and keeps working when storage throws', () => {
    const storage = memoryStorage();
    storage.setItem(STORAGE_KEY, '{oops');
    const widget = widgetFor('SKY-7731', storage);
    assert.equal(widget.hasUserVoted(), false);
    assert.equal(widget.getAverageRating(), null);
    storage.setItem(STORAGE_KEY, JSON.stringify(['not', 'a', 'map']));
    assert.equal(widget.getAverageRating(), null);
    storage.setItem(STORAGE_KEY, JSON.stringify({ 'SKY-7731': { score: 11 }, 'SKY-7746': 'x', 'SKY-7790': { score: 3 } }));
    assert.equal(widget.hasUserVoted(), false, 'a score of 11 is not a vote');
    assert.equal(widget.getAverageRating(), 3);

    const blocked = widgetFor('SKY-7731', {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
    });
    const result = blocked.submitRating(4);
    assert.equal(result.ok, true);
    assert.equal(result.saved, false);
  });
});
