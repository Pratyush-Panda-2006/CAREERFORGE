import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dayKey, FitnessCrossfitProFeedbackWidget, formatDay, MAX_COMMENT, scaleStep, summaryText,
} from './feedback-collector.js';

const KEY = 'pulse-wod-checkins';

// Small stand-in for localStorage so the tests can see what gets written.
function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

// A clock that can be moved forward a day at a time (local time, like the widget).
function clock(year = 2026, month = 12, day = 1) {
  let date = new Date(year, month - 1, day, 18, 30);
  return {
    now: () => date.getTime(),
    nextDay() { date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 7, 15); },
  };
}

const make = (options = {}) => new FitnessCrossfitProFeedbackWidget({ storage: memoryStorage(), now: clock().now, ...options });

test('a new athlete has not checked in and has no average yet', () => {
  const widget = make();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), null);
  assert.equal(widget.entryFor(), null);
  assert.equal(summaryText(widget), '');
});

test('submitRating saves a trimmed check-in for today and writes it to storage', () => {
  const storage = memoryStorage();
  const widget = make({ storage });
  const result = widget.submitRating(4, '  Scaled the pull-ups  ');
  assert.equal(result.ok, true);
  assert.equal(result.saved, true);
  assert.equal(result.replaced, false);
  assert.deepEqual(result.entry, { day: '2026-12-01', score: 4, comment: 'Scaled the pull-ups' });
  assert.equal(widget.hasUserVoted(), true);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)), [result.entry]);
});

test('a second check-in on the same day replaces the first one', () => {
  const widget = make();
  widget.submitRating(2, 'legs were dead');
  const again = widget.submitRating(5, 'second wind');
  assert.equal(again.replaced, true);
  assert.equal(widget.ratings.length, 1);
  assert.deepEqual(widget.entryFor(), { day: '2026-12-01', score: 5, comment: 'second wind' });
});

test('hasUserVoted is per day, and the average covers every saved day', () => {
  const time = clock();
  const widget = make({ now: time.now });
  widget.submitRating(5);
  time.nextDay();
  assert.equal(widget.hasUserVoted(), false, 'a new day needs a new check-in');
  assert.equal(widget.hasUserVoted('2026-12-01'), true);
  widget.submitRating(4);
  time.nextDay();
  widget.submitRating(4);
  assert.equal(widget.getAverageRating(), 4.3);
  assert.deepEqual(widget.recent(2).map((entry) => entry.day), ['2026-12-03', '2026-12-02']);
  assert.equal(summaryText(widget), '3 check-ins saved in this browser, averaging 4.3 out of 5.');
});

test('a score outside 1 to 5 or not a whole number is rejected', () => {
  const widget = make();
  for (const bad of [0, 6, 3.5, '4', null, undefined, NaN]) {
    const result = widget.submitRating(bad);
    assert.equal(result.ok, false, `score ${String(bad)} should fail`);
    assert.ok(result.errors.score);
  }
  assert.equal(widget.hasUserVoted(), false);
});

test('the note is optional but limited after trimming', () => {
  const widget = make();
  assert.equal(widget.submitRating(3).ok, true);
  assert.equal(widget.submitRating(3, `${'a'.repeat(MAX_COMMENT)}  `).ok, true);
  const tooLong = widget.submitRating(3, 'a'.repeat(MAX_COMMENT + 1));
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.errors.comment, /281/);
  assert.equal(widget.entryFor().comment.length, MAX_COMMENT);
});

test('saved check-ins survive a reload, and broken or duplicate entries are cleaned up', () => {
  const storage = memoryStorage({
    [KEY]: JSON.stringify([
      { day: '2026-11-29', score: 3, comment: 'ok' },
      { day: '2026-11-28', score: 2 },
      { day: 'yesterday', score: 4 },
      { day: '2026-11-30', score: 9 },
      null,
      { day: '2026-11-29', score: 5, comment: 42 },
    ]),
  });
  const widget = make({ storage });
  assert.deepEqual(widget.ratings, [
    { day: '2026-11-28', score: 2, comment: '' },
    { day: '2026-11-29', score: 5, comment: '' },
  ]);
  assert.equal(widget.getAverageRating(), 3.5);
  assert.equal(make({ storage: memoryStorage({ [KEY]: '{not json' }) }).ratings.length, 0);
  assert.equal(make({ storage: memoryStorage({ [KEY]: '{"day":1}' }) }).ratings.length, 0);
});

test('only the newest days are kept', () => {
  const time = clock();
  const widget = make({ now: time.now, maxEntries: 3 });
  [1, 2, 3, 4, 5].forEach((score) => { widget.submitRating(score); time.nextDay(); });
  assert.deepEqual(widget.ratings.map((entry) => entry.score), [3, 4, 5]);
});

test('blocked storage still accepts the check-in for this tab', () => {
  const storage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem() { throw new Error('blocked'); } };
  const widget = make({ storage });
  const result = widget.submitRating(4);
  assert.equal(result.ok, true);
  assert.equal(result.saved, false);
  assert.equal(widget.hasUserVoted(), true);
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(make({ storage: null }).submitRating(4).saved, false);
});

test('clear removes saved check-ins, and the day helpers format local dates', () => {
  const storage = memoryStorage();
  const widget = make({ storage });
  widget.submitRating(5);
  widget.clear();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(storage.getItem(KEY), null);
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59).getTime()), '2026-01-05');
  assert.equal(formatDay('2026-12-01'), 'Tue 1 Dec');
  assert.equal(scaleStep(5).label, 'On fire');
  assert.equal(scaleStep(7), null);
});
