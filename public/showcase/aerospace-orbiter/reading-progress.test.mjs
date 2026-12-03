import test from 'node:test';
import assert from 'node:assert/strict';
import { AerospaceOrbiterReadingTracker, DEFAULT_WPM, countWords } from './reading-progress.js';

const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

// Just enough of window for bindScrollListener: listeners, scroll sizes and a manual frame queue.
function fakeWindow({ scrollY = 0, scrollHeight = 3000, innerHeight = 1000 } = {}) {
  const listeners = {};
  const frames = [];
  return {
    listeners,
    frames,
    scrollY,
    innerHeight,
    document: { documentElement: { scrollHeight } },
    addEventListener: (type, fn) => { (listeners[type] ??= new Set()).add(fn); },
    removeEventListener: (type, fn) => listeners[type]?.delete(fn),
    requestAnimationFrame: (fn) => frames.push(fn),
    fire(type) { for (const fn of listeners[type] ?? []) fn(); },
    flush() { frames.splice(0).forEach((fn) => fn()); },
  };
}

test('countWords splits on any whitespace and handles empty input', () => {
  assert.equal(countWords('  AOS at 14:02,\n\tLOS at 14:11  '), 6);
  assert.equal(countWords(''), 0);
  assert.equal(countWords('   \n '), 0);
  assert.equal(countWords(null), 0);
});

test('computeReadTime rounds up to whole minutes', () => {
  const tracker = new AerospaceOrbiterReadingTracker();
  assert.deepEqual(tracker.computeReadTime(words(400), 200), { words: 400, wordsPerMinute: 200, minutes: 2 });
  assert.equal(tracker.computeReadTime(words(401), 200).minutes, 3);
  assert.equal(tracker.computeReadTime(words(1), 200).minutes, 1);
  assert.equal(tracker.computeReadTime(words(450), 150).minutes, 3);
});

test('computeReadTime gives 0 minutes for empty text', () => {
  const tracker = new AerospaceOrbiterReadingTracker();
  assert.deepEqual(tracker.computeReadTime('', 200), { words: 0, wordsPerMinute: 200, minutes: 0 });
  assert.equal(tracker.computeReadTime(undefined).minutes, 0);
});

test('computeReadTime falls back to the default speed for 0, negative or broken values', () => {
  const tracker = new AerospaceOrbiterReadingTracker();
  for (const wpm of [0, -120, Number.NaN, Infinity, 'fast']) {
    const result = tracker.computeReadTime(words(600), wpm);
    assert.equal(result.wordsPerMinute, DEFAULT_WPM);
    assert.equal(result.minutes, 3);
  }
});

test('updateScrollProgress maps scroll position to a 0 to 100 percent', () => {
  const tracker = new AerospaceOrbiterReadingTracker();
  tracker.computeReadTime(words(1000), 200);
  assert.deepEqual(tracker.updateScrollProgress(0, 2000), { ratio: 0, percent: 0, minutesLeft: 5, done: false });
  assert.deepEqual(tracker.updateScrollProgress(500, 2000), { ratio: 0.25, percent: 25, minutesLeft: 4, done: false });
  assert.deepEqual(tracker.updateScrollProgress(1990, 2000), { ratio: 0.995, percent: 99, minutesLeft: 1, done: false });
  assert.deepEqual(tracker.updateScrollProgress(2000, 2000), { ratio: 1, percent: 100, minutesLeft: 0, done: true });
  assert.equal(tracker.updateScrollProgress(1999.5, 2000).done, true);
});

test('updateScrollProgress clamps negative scroll and overscroll past the end', () => {
  const tracker = new AerospaceOrbiterReadingTracker();
  assert.equal(tracker.updateScrollProgress(-80, 2000).percent, 0);
  assert.equal(tracker.updateScrollProgress(2600, 2000).percent, 100);
  assert.equal(tracker.updateScrollProgress(Number.NaN, 2000).percent, 0);
});

test('updateScrollProgress treats a page with nothing to scroll as fully read', () => {
  const tracker = new AerospaceOrbiterReadingTracker();
  tracker.computeReadTime(words(50));
  for (const max of [0, -300, Number.NaN]) {
    const state = tracker.updateScrollProgress(0, max);
    assert.equal(state.percent, 100);
    assert.equal(state.done, true);
    assert.equal(state.minutesLeft, 0);
  }
});

test('bindScrollListener reports at once, then batches scroll events into one frame', () => {
  const seen = [];
  const tracker = new AerospaceOrbiterReadingTracker({ onProgress: (state) => seen.push(state.percent) });
  const view = fakeWindow();
  const unbind = tracker.bindScrollListener(view);
  assert.deepEqual(seen, [0]);
  view.scrollY = 1000;
  view.fire('scroll');
  view.fire('scroll');
  view.fire('resize');
  assert.equal(view.frames.length, 1);
  view.flush();
  assert.deepEqual(seen, [0, 50]);
  unbind();
  assert.equal(view.listeners.scroll.size, 0);
  assert.equal(view.listeners.resize.size, 0);
});

test('bindScrollListener also works on a scrolling element', () => {
  const tracker = new AerospaceOrbiterReadingTracker();
  const listeners = new Set();
  const box = {
    scrollTop: 0,
    scrollHeight: 900,
    clientHeight: 300,
    addEventListener: (type, fn) => listeners.add(fn),
    removeEventListener: (type, fn) => listeners.delete(fn),
  };
  const queued = [];
  tracker.bindScrollListener(box, { raf: (fn) => queued.push(fn) });
  box.scrollTop = 450;
  listeners.forEach((fn) => fn());
  queued.forEach((fn) => fn());
  assert.equal(Math.round(tracker.progress * 100), 75);
  assert.equal(typeof tracker.bindScrollListener(null), 'function');
});
