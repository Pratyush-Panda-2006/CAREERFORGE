import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RoboticsAutomataReadingTracker, DEFAULT_WPM } from './reading-progress.js';

const words = (n) => Array.from({ length: n }, () => 'joint').join(' ');

test('computeReadTime counts words and rounds minutes up', () => {
  const tracker = new RoboticsAutomataReadingTracker();
  assert.deepEqual(tracker.computeReadTime(words(400)), { words: 400, minutes: 2, wordsPerMinute: 200 });
  assert.deepEqual(tracker.computeReadTime(words(401)), { words: 401, minutes: 3, wordsPerMinute: 200 });
  assert.equal(tracker.computeReadTime(words(520), 260).minutes, 2);
  assert.equal(tracker.computeReadTime('  q1\n\tq2   q3 ').words, 3);
});

test('computeReadTime: short text is at least a minute, empty text is zero', () => {
  const tracker = new RoboticsAutomataReadingTracker();
  assert.equal(tracker.computeReadTime('Elbow up.').minutes, 1);
  assert.deepEqual(tracker.computeReadTime(''), { words: 0, minutes: 0, wordsPerMinute: 200 });
  assert.equal(tracker.computeReadTime(undefined).words, 0);
  // Lone symbols such as "-" or "=" between spaces are not words.
  assert.equal(tracker.computeReadTime('x = l1 cos q1 - l2').words, 5);
});

test('computeReadTime falls back to the default speed for 0, negative or broken values', () => {
  const tracker = new RoboticsAutomataReadingTracker();
  for (const bad of [0, -150, Number.NaN, Infinity, '200']) {
    assert.equal(tracker.computeReadTime(words(600), bad).wordsPerMinute, DEFAULT_WPM);
  }
});

test('updateScrollProgress gives percent and minutes left', () => {
  const tracker = new RoboticsAutomataReadingTracker();
  tracker.computeReadTime(words(1000)); // 5 min
  assert.deepEqual(tracker.updateScrollProgress(0, 2000), { percent: 0, minutesLeft: 5, done: false });
  assert.deepEqual(tracker.updateScrollProgress(500, 2000), { percent: 25, minutesLeft: 4, done: false });
  assert.deepEqual(tracker.updateScrollProgress(1999, 2000), { percent: 100, minutesLeft: 0, done: true });
});

test('updateScrollProgress clamps negative, overscrolled and broken input', () => {
  const tracker = new RoboticsAutomataReadingTracker();
  tracker.computeReadTime(words(1000));
  assert.equal(tracker.updateScrollProgress(-80, 2000).percent, 0);
  assert.equal(tracker.updateScrollProgress(2600, 2000).percent, 100);
  assert.equal(tracker.updateScrollProgress(Number.NaN, 2000).percent, 0);
});

test('updateScrollProgress treats maxScroll 0 or less as fully read', () => {
  const tracker = new RoboticsAutomataReadingTracker();
  tracker.computeReadTime(words(50));
  assert.deepEqual(tracker.updateScrollProgress(0, 0), { percent: 100, minutesLeft: 0, done: true });
  assert.equal(tracker.updateScrollProgress(0, -300).percent, 100);
  assert.equal(tracker.updateScrollProgress(0, undefined).percent, 100);
});

test('bindScrollListener measures once, batches events per frame and unbinds', () => {
  const listeners = {};
  const frames = new Map();
  let nextFrame = 1;
  const view = {
    addEventListener: (type, fn, opts) => { listeners[type] = { fn, opts }; },
    removeEventListener: (type, fn) => { if (listeners[type]?.fn === fn) delete listeners[type]; },
    requestAnimationFrame: (fn) => { frames.set(nextFrame, fn); return nextFrame++; },
    cancelAnimationFrame: (id) => frames.delete(id),
  };
  let scrollTop = 0;
  const seen = [];
  const tracker = new RoboticsAutomataReadingTracker({ onProgress: (s) => seen.push(s.percent) });
  const unbind = tracker.bindScrollListener(view, () => ({ scrollTop, maxScroll: 1000 }));

  assert.deepEqual(seen, [0]);
  assert.deepEqual(listeners.scroll.opts, { passive: true });
  scrollTop = 300;
  listeners.scroll.fn();
  listeners.scroll.fn();
  listeners.resize.fn();
  assert.equal(frames.size, 1);
  const [[id, run]] = frames;
  frames.delete(id);
  run();
  assert.deepEqual(seen, [0, 30]);

  scrollTop = 600;
  listeners.scroll.fn();
  unbind();
  assert.equal(frames.size, 0);
  assert.equal(listeners.scroll, undefined);
  assert.equal(listeners.resize, undefined);
});

test('bindScrollListener reads window metrics by default', () => {
  const view = {
    scrollY: 450,
    innerHeight: 600,
    document: { documentElement: { scrollHeight: 1500 } },
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: () => 1,
  };
  const seen = [];
  new RoboticsAutomataReadingTracker({ onProgress: (s) => seen.push(s.percent) }).bindScrollListener(view)();
  assert.deepEqual(seen, [50]);
});
