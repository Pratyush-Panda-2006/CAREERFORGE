import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VirtualMuseum3dReadingTracker } from './reading-progress.js';

const words = (count) => Array(count).fill('artifact').join(' ');

test('computeReadTime counts words and rounds minutes up', () => {
  const tracker = new VirtualMuseum3dReadingTracker();
  assert.deepEqual(tracker.computeReadTime('  marble\n bronze\t  clay  '), { words: 3, minutes: 1 });
  assert.deepEqual(tracker.computeReadTime(words(440)), { words: 440, minutes: 2 });
  assert.deepEqual(tracker.computeReadTime(words(441)), { words: 441, minutes: 3 });
  assert.deepEqual(tracker.computeReadTime(words(300), 100), { words: 300, minutes: 3 });
});

test('computeReadTime returns 0 for empty or missing text', () => {
  const tracker = new VirtualMuseum3dReadingTracker();
  for (const empty of ['', '   \n  ', null, undefined]) {
    assert.deepEqual(tracker.computeReadTime(empty), { words: 0, minutes: 0 });
  }
});

test('computeReadTime falls back to the default speed for 0, negative or non numeric speeds', () => {
  const tracker = new VirtualMuseum3dReadingTracker();
  for (const bad of [0, -50, Number.NaN, Infinity, '200']) {
    assert.equal(tracker.computeReadTime(words(660), bad).minutes, 3);
  }
  assert.equal(new VirtualMuseum3dReadingTracker({ wordsPerMinute: -1 }).wordsPerMinute, 220);
});

test('updateScrollProgress reports percent and minutes left', () => {
  const tracker = new VirtualMuseum3dReadingTracker();
  tracker.computeReadTime(words(880));
  assert.deepEqual(tracker.updateScrollProgress(0, 2000), { percent: 0, minutesLeft: 4 });
  assert.deepEqual(tracker.updateScrollProgress(500, 2000), { percent: 25, minutesLeft: 3 });
  assert.deepEqual(tracker.updateScrollProgress(2000, 2000), { percent: 100, minutesLeft: 0 });
});

test('updateScrollProgress clamps negative and overscrolled positions', () => {
  const tracker = new VirtualMuseum3dReadingTracker();
  tracker.computeReadTime(words(440));
  assert.deepEqual(tracker.updateScrollProgress(-80, 1000), { percent: 0, minutesLeft: 2 });
  assert.deepEqual(tracker.updateScrollProgress(1300, 1000), { percent: 100, minutesLeft: 0 });
  assert.deepEqual(tracker.updateScrollProgress(Number.NaN, 1000), { percent: 0, minutesLeft: 2 });
});

test('a page that cannot scroll (maxScroll 0 or less) counts as read', () => {
  const tracker = new VirtualMuseum3dReadingTracker();
  tracker.computeReadTime(words(440));
  assert.deepEqual(tracker.updateScrollProgress(0, 0), { percent: 100, minutesLeft: 0 });
  assert.deepEqual(tracker.updateScrollProgress(0, -20), { percent: 100, minutesLeft: 0 });
});

test('a position that rounds to 100% never says there is time left', () => {
  const tracker = new VirtualMuseum3dReadingTracker();
  tracker.computeReadTime(words(2200));
  assert.deepEqual(tracker.updateScrollProgress(999.6, 1000), { percent: 100, minutesLeft: 0 });
});

test('bindScrollListener measures at once, throttles to one frame and unbinds', () => {
  const listeners = {};
  const frames = [];
  const root = { scrollTop: 0, scrollHeight: 1800, clientHeight: 600 };
  const view = {
    document: { documentElement: root },
    requestAnimationFrame: (fn) => frames.push(fn),
    addEventListener: (name, fn) => { listeners[name] = fn; },
    removeEventListener: (name) => { delete listeners[name]; },
  };
  const seen = [];
  const tracker = new VirtualMuseum3dReadingTracker({ onProgress: (state) => seen.push(state.percent) });
  const unbind = tracker.bindScrollListener(view);
  assert.deepEqual(seen, [0]);

  root.scrollTop = 600;
  listeners.scroll();
  listeners.scroll();
  listeners.resize();
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.deepEqual(seen, [0, 50]);

  listeners.scroll();
  assert.equal(frames.length, 1);

  unbind();
  assert.deepEqual(Object.keys(listeners), []);
});
