import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COMMENT_LIMIT,
  PodcastAudioStreamFeedbackWidget,
  SENTIMENTS,
  chooseStorage,
  sentimentFor,
} from './feedback-collector.js';

// Plain object storage with the localStorage methods the widget uses.
function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
    removeItem: (key) => { delete data[key]; },
  };
}

function makeWidget(options = {}) {
  let clock = 1000;
  return new PodcastAudioStreamFeedbackWidget({
    storage: fakeStorage(),
    now: () => (clock += 1000),
    ...options,
  });
}

test('the scale has five faces, scored 1 to 5, each with a text label', () => {
  assert.deepEqual(SENTIMENTS.map((s) => s.score), [1, 2, 3, 4, 5]);
  assert.ok(SENTIMENTS.every((s) => s.label && s.emoji));
  assert.equal(sentimentFor(5).label, 'Loved it');
  assert.equal(sentimentFor(9), null);
});

test('a new listener has not voted and has no average', () => {
  const widget = makeWidget();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.hasUserVoted('ep-141'), false);
  assert.equal(widget.getAverageRating(), null);
  assert.equal(widget.getRating(), null);
});

test('submitRating stores a trimmed comment for the selected episode', () => {
  const storage = fakeStorage();
  const widget = makeWidget({ storage });
  const saved = widget.submitRating(5, '  Loved the spatial compute part  ');
  assert.deepEqual(saved, { episodeId: 'ep-142', score: 5, comment: 'Loved the spatial compute part', at: 2000 });
  assert.equal(widget.hasUserVoted(), true);
  assert.equal(widget.hasUserVoted('ep-141'), false);
  assert.equal(JSON.parse(storage.data['waveform-episode-ratings']).ratings['ep-142'].score, 5);
  assert.equal(widget.submitRating(3).comment, '');
});

test('submitRating rejects missing or out of range scores and long notes', () => {
  const widget = makeWidget();
  for (const bad of [undefined, null, 0, 6, 2.5, '4', Number.NaN]) {
    assert.throws(() => widget.submitRating(bad), RangeError, `score ${String(bad)}`);
  }
  assert.throws(() => widget.submitRating(4, 'x'.repeat(COMMENT_LIMIT + 1)), /1 character too long/);
  // Exactly at the limit is fine, and outer spaces don't count.
  assert.equal(widget.submitRating(4, ` ${'x'.repeat(COMMENT_LIMIT)} `).comment.length, COMMENT_LIMIT);
});

test('validate returns field messages instead of throwing', () => {
  const widget = makeWidget({ commentLimit: 10 });
  assert.deepEqual(widget.validate(4, 'short'), {});
  const errors = widget.validate(null, 'this is far too long');
  assert.match(errors.score, /five faces/);
  assert.match(errors.comment, /10 characters too long \(limit 10\)/);
});

test('rating an episode again replaces the old rating instead of counting twice', () => {
  const widget = makeWidget();
  widget.submitRating(2, 'Audio was quiet');
  widget.submitRating(4, 'Better on the second listen');
  assert.equal(widget.listRatings().length, 1);
  assert.equal(widget.getRating().score, 4);
  assert.equal(widget.getAverageRating(), 4);
});

test('getAverageRating averages every rated episode to one decimal', () => {
  const widget = makeWidget();
  widget.submitRating(5);
  widget.selectEpisode('ep-141');
  widget.submitRating(4);
  widget.selectEpisode('ep-140');
  widget.submitRating(4);
  assert.equal(widget.getAverageRating(), 4.3);
  assert.deepEqual(widget.listRatings().map((r) => r.episodeId), ['ep-140', 'ep-141', 'ep-142']);
  assert.throws(() => widget.selectEpisode('../etc'), RangeError);
});

test('ratings survive a reload, and broken or tampered data is dropped', () => {
  const storage = fakeStorage();
  makeWidget({ storage }).submitRating(5, 'Great guest');
  const reloaded = makeWidget({ storage });
  assert.equal(reloaded.hasUserVoted('ep-142'), true);
  assert.equal(reloaded.getRating('ep-142').comment, 'Great guest');

  storage.data['waveform-episode-ratings'] = JSON.stringify({
    ratings: {
      'ep-141': { score: 9 },
      'ep-140': { score: 3, comment: 42, at: 'soon' },
      '__proto__x': { score: 5 },
      'ep-139': null,
    },
  });
  const cleaned = makeWidget({ storage });
  assert.deepEqual(cleaned.listRatings(), [{ episodeId: 'ep-140', score: 3, comment: '', at: 0 }]);

  storage.data['waveform-episode-ratings'] = '{not json';
  assert.equal(makeWidget({ storage }).getAverageRating(), null);
});

test('a storage that throws keeps the rating for this visit and reports it', () => {
  const storage = fakeStorage();
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  const widget = makeWidget({ storage });
  widget.submitRating(4);
  assert.equal(widget.lastSaveOk, false);
  assert.equal(widget.hasUserVoted(), true);
});

test('chooseStorage falls back to memory when localStorage is blocked', () => {
  const blocked = { setItem() { throw new Error('SecurityError'); }, removeItem() {} };
  const picked = chooseStorage(blocked);
  assert.equal(picked.persistent, false);
  picked.storage.setItem('k', 'v');
  assert.equal(picked.storage.getItem('k'), 'v');
  assert.equal(chooseStorage(null).persistent, false);
  // Reading localStorage itself can throw in a locked-down browser.
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  try {
    assert.equal(chooseStorage().persistent, false);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
  const real = fakeStorage();
  assert.deepEqual(chooseStorage(real), { storage: real, persistent: true });
});

test('clearAll removes every rating from the widget and storage', () => {
  const storage = fakeStorage();
  const widget = makeWidget({ storage });
  widget.submitRating(3);
  widget.clearAll();
  assert.equal(widget.hasUserVoted(), false);
  assert.equal(widget.getAverageRating(), null);
  assert.equal(storage.getItem('waveform-episode-ratings'), null);
});
