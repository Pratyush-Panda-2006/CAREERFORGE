import test from 'node:test';
import assert from 'node:assert/strict';
import { LuxuryRealmsReadingTracker, DEFAULT_WPM } from './reading-progress.js';

const prose = (count) => Array.from({ length: count }, () => 'lagoon').join(' ');

test('computeReadTime counts words and rounds minutes up', () => {
  const tracker = new LuxuryRealmsReadingTracker();
  assert.deepEqual(tracker.computeReadTime(prose(460)), { words: 460, minutes: 2, wordsPerMinute: 230 });
  assert.deepEqual(tracker.computeReadTime(prose(461)), { words: 461, minutes: 3, wordsPerMinute: 230 });
  assert.equal(tracker.computeReadTime(prose(580), 290).minutes, 2);
  assert.equal(tracker.computeReadTime(' jet\n\nseaplane\t villa  ').words, 3);
});

test('computeReadTime: short text is at least one minute, empty text is zero', () => {
  const tracker = new LuxuryRealmsReadingTracker();
  assert.equal(tracker.computeReadTime('Welcome aboard.').minutes, 1);
  assert.deepEqual(tracker.computeReadTime(''), { words: 0, minutes: 0, wordsPerMinute: DEFAULT_WPM });
  assert.equal(tracker.computeReadTime('   \n ').minutes, 0);
  assert.equal(tracker.computeReadTime(null).words, 0);
  // Lone dashes and bullets are not words; numbers are.
  assert.equal(tracker.computeReadTime('Seychelles - 12 guests • 3 nights').words, 5);
});

test('computeReadTime falls back to the default pace for 0, negative or broken speeds', () => {
  const tracker = new LuxuryRealmsReadingTracker();
  for (const bad of [0, -230, Number.NaN, Infinity, '230', undefined]) {
    assert.equal(tracker.computeReadTime(prose(690), bad).wordsPerMinute, DEFAULT_WPM);
    assert.equal(tracker.minutes, 3);
  }
});

test('updateScrollProgress returns percent and minutes left', () => {
  const tracker = new LuxuryRealmsReadingTracker();
  tracker.computeReadTime(prose(920)); // 4 min at 230 wpm
  assert.deepEqual(tracker.updateScrollProgress(0, 3000), { percent: 0, minutesLeft: 4, done: false });
  assert.deepEqual(tracker.updateScrollProgress(1500, 3000), { percent: 50, minutesLeft: 2, done: false });
  assert.deepEqual(tracker.updateScrollProgress(2250, 3000), { percent: 75, minutesLeft: 1, done: false });
  assert.deepEqual(tracker.updateScrollProgress(3000, 3000), { percent: 100, minutesLeft: 0, done: true });
});

test('updateScrollProgress clamps negative, overscrolled and broken positions', () => {
  const tracker = new LuxuryRealmsReadingTracker();
  tracker.computeReadTime(prose(920));
  assert.equal(tracker.updateScrollProgress(-120, 3000).percent, 0);
  assert.equal(tracker.updateScrollProgress(4200, 3000).percent, 100);
  assert.equal(tracker.updateScrollProgress(Number.NaN, 3000).percent, 0);
  assert.equal(tracker.updateScrollProgress(undefined, 3000).percent, 0);
});

test('updateScrollProgress treats maxScroll of 0 or less as fully read', () => {
  const tracker = new LuxuryRealmsReadingTracker();
  tracker.computeReadTime(prose(40));
  assert.deepEqual(tracker.updateScrollProgress(0, 0), { percent: 100, minutesLeft: 0, done: true });
  assert.equal(tracker.updateScrollProgress(0, -250).done, true);
  assert.equal(tracker.updateScrollProgress(0, Number.NaN).percent, 100);
});

test('updateScrollProgress reports every update to onUpdate', () => {
  const seen = [];
  const tracker = new LuxuryRealmsReadingTracker({ onUpdate: (update) => seen.push(update.percent) });
  tracker.updateScrollProgress(100, 400);
  tracker.updateScrollProgress(400, 400);
  assert.deepEqual(seen, [25, 100]);
});

// Fake window with manual animation frames, to check the scroll handler is throttled.
function fakeView(extra = {}) {
  const listeners = {};
  const frames = new Map();
  let nextId = 1;
  return {
    listeners,
    frames,
    addEventListener: (type, fn, options) => { listeners[type] = { fn, options }; },
    removeEventListener: (type, fn) => { if (listeners[type]?.fn === fn) delete listeners[type]; },
    requestAnimationFrame: (fn) => { frames.set(nextId, fn); return nextId++; },
    cancelAnimationFrame: (id) => { frames.delete(id); },
    ...extra,
  };
}

test('bindScrollListener measures once, then batches scroll and resize into one frame', () => {
  const view = fakeView();
  let scrollTop = 0;
  const seen = [];
  const tracker = new LuxuryRealmsReadingTracker({ onUpdate: (update) => seen.push(update.percent) });
  const stop = tracker.bindScrollListener(view, () => ({ scrollTop, maxScroll: 2000 }));

  assert.deepEqual(seen, [0]);
  assert.deepEqual(view.listeners.scroll.options, { passive: true });

  scrollTop = 500;
  view.listeners.scroll.fn();
  view.listeners.scroll.fn();
  view.listeners.resize.fn();
  assert.equal(view.frames.size, 1, 'three events, one frame');
  const [[id, run]] = view.frames;
  view.frames.delete(id);
  run();
  assert.deepEqual(seen, [0, 25]);

  scrollTop = 1000;
  view.listeners.scroll.fn();
  stop();
  assert.equal(view.frames.size, 0, 'pending frame is cancelled');
  assert.equal(view.listeners.scroll, undefined);
  assert.equal(view.listeners.resize, undefined);
  assert.deepEqual(seen, [0, 25]);
});

test('bindScrollListener reads the window size by default', () => {
  const view = fakeView({ scrollY: 300, innerHeight: 700, document: { documentElement: { scrollHeight: 1900 } } });
  const seen = [];
  const tracker = new LuxuryRealmsReadingTracker({ onUpdate: (update) => seen.push(update.percent) });
  tracker.bindScrollListener(view)();
  assert.deepEqual(seen, [25]);
});
