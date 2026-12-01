import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AutomotiveHypercarFeedbackWidget, SENTIMENTS, TOPICS, charCount, cleanComment, sentimentFor } from './feedback-collector.js';

const KEY = 'apex-zero-drive-report';

// A Map-backed stand-in for localStorage.
function memoryStorage(initial) {
  const data = new Map(initial === undefined ? [] : [[KEY, initial]]);
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}
const brokenStorage = {
  getItem() { throw new Error('blocked'); },
  setItem() { throw new Error('quota'); },
  removeItem() { throw new Error('blocked'); },
};

const make = (options = {}) => new AutomotiveHypercarFeedbackWidget({ storage: memoryStorage(), now: () => 1_750_000_000_000, ...options });

test('starts with no votes and no average', () => {
  const widget = make();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), null);
  assert.equal(widget.topic, 'launch');
  assert.ok(widget.getScorecard().every((row) => row.entry === null));
});

test('the scale runs 1 to 5 with an emoji and a text label for each step', () => {
  assert.deepEqual(SENTIMENTS.map((s) => s.score), [1, 2, 3, 4, 5]);
  assert.ok(SENTIMENTS.every((s) => s.emoji && s.label));
  assert.equal(sentimentFor(5).label, 'Full throttle');
  assert.equal(sentimentFor(9), null);
});

test('submitRating saves a valid rating for the current part', () => {
  const storage = memoryStorage();
  const widget = make({ storage });
  const result = widget.submitRating(4, '  Launch felt brutal, in a good way. ');
  assert.equal(result.ok, true);
  assert.equal(result.replaced, false);
  assert.deepEqual(result.entry, { score: 4, comment: 'Launch felt brutal, in a good way.', at: 1_750_000_000_000 });
  assert.equal(widget.hasUserVoted(), true);
  assert.equal(widget.hasUserVoted('lap'), false);
  assert.deepEqual(JSON.parse(storage.data.get(KEY)).launch.score, 4);
});

test('submitRating rejects scores outside 1 to 5 and saves nothing', () => {
  const storage = memoryStorage();
  const widget = make({ storage });
  for (const score of [0, 6, 3.5, '4', null, undefined, Number.NaN]) {
    const result = widget.submitRating(score, 'ok');
    assert.equal(result.ok, false, `score ${String(score)}`);
    assert.match(result.errors.score, /Pick a rating/);
  }
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(storage.data.has(KEY), false);
});

test('the comment is optional but has a 280 character limit counted in characters', () => {
  const widget = make();
  assert.equal(widget.submitRating(3).ok, true);
  assert.equal(widget.submitRating(3, '🏁'.repeat(280)).ok, true, '280 emoji are 280 characters');
  const result = widget.submitRating(3, 'x'.repeat(285));
  assert.equal(result.ok, false);
  assert.match(result.errors.comment, /280 characters \(5 over\)/);
  assert.equal(widget.getRating().comment, '🏁'.repeat(280), 'the invalid submit did not overwrite anything');
});

test('rating the same part again replaces it, other parts add to the report', () => {
  const widget = make();
  widget.submitRating(2);
  const again = widget.submitRating(5, 'Second run was better');
  assert.equal(again.replaced, true);
  assert.equal(widget.getRating().score, 5);
  widget.topic = 'wind-tunnel';
  widget.submitRating(4);
  widget.topic = 'lap';
  widget.submitRating(3);
  assert.equal(Object.keys(widget.ratings).length, 3);
  assert.equal(widget.getAverageRating(), 4);
});

test('getAverageRating rounds to one decimal', () => {
  const widget = make();
  [['launch', 5], ['configurator', 4], ['lap', 4]].forEach(([topic, score]) => {
    widget.topic = topic;
    widget.submitRating(score);
  });
  assert.equal(widget.getAverageRating(), 4.3);
});

test('unknown topics are ignored', () => {
  const widget = make();
  widget.topic = 'paint-shop';
  assert.equal(widget.topic, 'launch');
  widget.topic = 'toString';
  assert.equal(widget.topic, 'launch', 'inherited object keys are not topics');
  assert.equal(new AutomotiveHypercarFeedbackWidget({ topic: 'nope' }).topic, 'launch');
});

test('ratings survive a reload from storage', () => {
  const storage = memoryStorage();
  const first = make({ storage });
  first.topic = 'configurator';
  first.submitRating(5, 'Stealth Black on Aero-Turbine wheels');
  const second = make({ storage });
  assert.equal(second.hasUserVoted('configurator'), true);
  assert.equal(second.getRating('configurator').comment, 'Stealth Black on Aero-Turbine wheels');
  assert.equal(second.getAverageRating(), 5);
});

test('bad saved data is ignored entry by entry', () => {
  const saved = JSON.stringify({
    launch: { score: 4, comment: 'fine', at: 10 },
    lap: { score: 9, comment: 'not a real score' },
    configurator: { score: 2, comment: `ok\u0007${'y'.repeat(400)}`, at: 'later' },
    'paint-shop': { score: 5 },
  });
  const widget = make({ storage: memoryStorage(saved) });
  assert.deepEqual(Object.keys(widget.ratings).sort(), ['configurator', 'launch']);
  assert.equal(charCount(widget.getRating('configurator').comment), 280);
  assert.equal(widget.getRating('configurator').at, 0);
  for (const junk of ['{not json', '[1,2]', 'null', '42']) {
    assert.deepEqual(make({ storage: memoryStorage(junk) }).ratings, {}, junk);
  }
});

test('blocked storage does not break rating', () => {
  const widget = make({ storage: brokenStorage });
  assert.equal(widget.submitRating(5).ok, true);
  assert.equal(widget.hasUserVoted(), true);
  assert.doesNotThrow(() => widget.clearRatings());
  assert.equal(widget.hasUserVoted(), false);
});

test('clearRatings empties the report and storage', () => {
  const storage = memoryStorage();
  const widget = make({ storage });
  widget.submitRating(3);
  widget.clearRatings();
  assert.equal(widget.getAverageRating(), null);
  assert.equal(storage.data.has(KEY), false);
});

test('cleanComment trims and strips control characters but keeps line breaks', () => {
  assert.equal(cleanComment('  a\u0000b\nc\td\u007F  '), 'ab\nc\td');
  assert.equal(cleanComment(null), '');
  assert.equal(Object.keys(TOPICS).length, 4);
});
