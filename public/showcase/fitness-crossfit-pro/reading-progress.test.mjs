import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_WPM, FitnessCrossfitProReadingTracker } from './reading-progress.js';

const text = (n) => Array.from({ length: n }, (_, i) => (i % 2 ? 'burpee' : 'row')).join(' ');

test('computeReadTime counts words and rounds the minutes up', () => {
  const tracker = new FitnessCrossfitProReadingTracker();
  assert.deepEqual(tracker.computeReadTime(text(600)), { words: 600, minutes: 3, wordsPerMinute: 200 });
  assert.equal(tracker.computeReadTime(text(601)).minutes, 4);
  assert.equal(tracker.computeReadTime(text(300), 150).minutes, 2);
  assert.equal(tracker.computeReadTime('  20s\non \t 10s   off ').words, 4);
});

test('computeReadTime: any text is at least 1 minute, empty text is 0', () => {
  const tracker = new FitnessCrossfitProReadingTracker();
  assert.equal(tracker.computeReadTime('Scale early.').minutes, 1);
  assert.deepEqual(tracker.computeReadTime(''), { words: 0, minutes: 0, wordsPerMinute: DEFAULT_WPM });
  assert.equal(tracker.computeReadTime('   ').words, 0);
  assert.equal(tracker.computeReadTime(null).minutes, 0);
  // Symbols on their own (x, /, =) do not count, numbers do.
  assert.equal(tracker.computeReadTime('8 × 3.5 × 75 / 200 = 10.5').words, 5);
});

test('computeReadTime falls back to 200 wpm for 0, negative or broken speeds', () => {
  const tracker = new FitnessCrossfitProReadingTracker();
  for (const bad of [0, -200, Number.NaN, Infinity, '260', undefined]) {
    assert.equal(tracker.computeReadTime(text(400), bad).wordsPerMinute, DEFAULT_WPM, `speed ${String(bad)}`);
  }
  assert.equal(tracker.computeReadTime(text(400), 260).wordsPerMinute, 260);
});

test('updateScrollProgress reports percent and minutes left', () => {
  const tracker = new FitnessCrossfitProReadingTracker();
  tracker.computeReadTime(text(1200)); // 6 min
  assert.deepEqual(tracker.updateScrollProgress(0, 3000), { percent: 0, minutesLeft: 6, done: false });
  assert.deepEqual(tracker.updateScrollProgress(1500, 3000), { percent: 50, minutesLeft: 3, done: false });
  assert.deepEqual(tracker.updateScrollProgress(2400, 3000), { percent: 80, minutesLeft: 2, done: false });
  assert.deepEqual(tracker.updateScrollProgress(3000, 3000), { percent: 100, minutesLeft: 0, done: true });
});

test('updateScrollProgress clamps negative, overscrolled and broken scroll values', () => {
  const tracker = new FitnessCrossfitProReadingTracker();
  tracker.computeReadTime(text(1200));
  assert.equal(tracker.updateScrollProgress(-120, 3000).percent, 0);
  assert.deepEqual(tracker.updateScrollProgress(3600, 3000), { percent: 100, minutesLeft: 0, done: true });
  assert.equal(tracker.updateScrollProgress(Number.NaN, 3000).percent, 0);
  assert.equal(tracker.updateScrollProgress(undefined, 3000).percent, 0);
});

test('updateScrollProgress counts maxScroll 0 or less as fully read', () => {
  const tracker = new FitnessCrossfitProReadingTracker();
  tracker.computeReadTime(text(80));
  assert.deepEqual(tracker.updateScrollProgress(0, 0), { percent: 100, minutesLeft: 0, done: true });
  assert.equal(tracker.updateScrollProgress(0, -450).done, true);
  assert.equal(tracker.updateScrollProgress(0, Number.NaN).percent, 100);
});

test('bindScrollListener measures straight away, then once per frame, and unbinds', () => {
  const listeners = {};
  const frames = new Map();
  let nextId = 1;
  const view = {
    addEventListener: (type, fn, options) => { listeners[type] = { fn, options }; },
    removeEventListener: (type, fn) => { if (listeners[type]?.fn === fn) delete listeners[type]; },
    requestAnimationFrame: (fn) => { frames.set(nextId, fn); return nextId++; },
    cancelAnimationFrame: (id) => frames.delete(id),
  };
  let scrollTop = 0;
  const seen = [];
  const tracker = new FitnessCrossfitProReadingTracker({ onProgress: ({ percent }) => seen.push(percent) });
  const unbind = tracker.bindScrollListener(view, () => ({ scrollTop, maxScroll: 2000 }));
  assert.deepEqual(seen, [0]);
  assert.deepEqual(listeners.scroll.options, { passive: true });

  scrollTop = 500;
  listeners.scroll.fn();
  listeners.scroll.fn();
  listeners.resize.fn();
  assert.equal(frames.size, 1, 'three events, one frame');
  const [[id, run]] = frames;
  frames.delete(id);
  run();
  assert.deepEqual(seen, [0, 25]);

  listeners.scroll.fn();
  assert.equal(frames.size, 1);
  unbind();
  assert.equal(frames.size, 0, 'pending frame is cancelled');
  assert.equal(listeners.scroll, undefined);
  assert.equal(listeners.resize, undefined);
});

test('bindScrollListener uses the window size and scroll position by default', () => {
  const view = {
    scrollY: 300,
    innerHeight: 800,
    document: { documentElement: { scrollHeight: 2000 } },
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: () => 1,
  };
  const seen = [];
  const unbind = new FitnessCrossfitProReadingTracker({ onProgress: ({ percent }) => seen.push(percent) }).bindScrollListener(view);
  unbind();
  assert.deepEqual(seen, [25]);
});

test('currentSection picks the last heading at or above the reading line', () => {
  const pick = FitnessCrossfitProReadingTracker.currentSection;
  assert.equal(pick([400, 900, 1500], 80), -1);
  assert.equal(pick([80, 900, 1500], 80), 0);
  assert.equal(pick([-600, -20, 300], 80), 1);
  assert.equal(pick([-1800, -900, -100], 80), 2);
  assert.equal(pick([], 80), -1);
});
