import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FestivalHubReadingTracker } from './reading-progress.js';

const words = (count) => Array.from({ length: count }, (_, i) => `beat${i}`).join(' ');

test('computeReadTime counts words and rounds minutes up', () => {
  const tracker = new FestivalHubReadingTracker();
  assert.deepEqual(tracker.computeReadTime(words(460), 230), { words: 460, minutes: 2 });
  assert.deepEqual(tracker.computeReadTime(words(461), 230), { words: 461, minutes: 3 });
  assert.deepEqual(tracker.computeReadTime('  gates\n\topen   at  noon  ', 230), { words: 4, minutes: 1 });
});

test('computeReadTime handles empty text and bad speeds', () => {
  const tracker = new FestivalHubReadingTracker();
  assert.deepEqual(tracker.computeReadTime(''), { words: 0, minutes: 0 });
  assert.deepEqual(tracker.computeReadTime(null), { words: 0, minutes: 0 });
  assert.deepEqual(tracker.computeReadTime('   \n  '), { words: 0, minutes: 0 });
  // 0, negative, NaN and Infinity fall back to the default 230 words per minute.
  for (const speed of [0, -120, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(tracker.computeReadTime(words(690), speed).minutes, 3);
  }
  assert.equal(new FestivalHubReadingTracker({ wordsPerMinute: -5 }).wordsPerMinute, 230);
});

test('updateScrollProgress clamps to 0..100 and counts down minutes', () => {
  const seen = [];
  const tracker = new FestivalHubReadingTracker({ onProgress: (state) => seen.push(state.percent) });
  tracker.computeReadTime(words(1150), 230); // 5 minutes
  assert.deepEqual(tracker.updateScrollProgress(0, 2000), { percent: 0, done: false, minutesLeft: 5 });
  assert.deepEqual(tracker.updateScrollProgress(1000, 2000), { percent: 50, done: false, minutesLeft: 3 });
  assert.deepEqual(tracker.updateScrollProgress(2000, 2000), { percent: 100, done: true, minutesLeft: 0 });
  assert.equal(tracker.updateScrollProgress(-40, 2000).percent, 0);
  assert.equal(tracker.updateScrollProgress(2600, 2000).percent, 100);
  assert.equal(tracker.updateScrollProgress(Number.NaN, 2000).percent, 0);
  assert.deepEqual(seen, [0, 50, 100, 0, 100, 0]);
});

test('a page that cannot scroll counts as fully read', () => {
  const tracker = new FestivalHubReadingTracker();
  tracker.computeReadTime(words(300));
  for (const max of [0, -250, Number.NaN]) {
    assert.deepEqual(tracker.updateScrollProgress(0, max), { percent: 100, done: true, minutesLeft: 0 });
  }
});

function fakeWindow() {
  const listeners = new Map();
  const frames = [];
  return {
    scrollY: 0,
    innerHeight: 800,
    document: { documentElement: { scrollHeight: 2800 } },
    listeners,
    frames,
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); },
    requestAnimationFrame: (fn) => frames.push(fn),
    flush() { frames.splice(0).forEach((fn) => fn()); },
  };
}

test('bindScrollListener measures once per frame and can be unbound', () => {
  const view = fakeWindow();
  const seen = [];
  const tracker = new FestivalHubReadingTracker({ onProgress: (state) => seen.push(state.percent) });
  const unbind = tracker.bindScrollListener(view);
  assert.deepEqual(seen, [0]);

  view.scrollY = 500;
  view.listeners.get('scroll')();
  view.scrollY = 1000;
  view.listeners.get('scroll')();
  view.listeners.get('scroll')();
  assert.equal(view.frames.length, 1);
  view.flush();
  assert.deepEqual(seen, [0, 50]);

  view.innerHeight = 2800;
  view.listeners.get('resize')();
  view.flush();
  assert.deepEqual(seen, [0, 50, 100]);

  unbind();
  assert.equal(view.listeners.size, 0);
});
