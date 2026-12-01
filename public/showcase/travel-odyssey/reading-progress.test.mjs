import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TravelOdysseyReadingTracker, DEFAULT_WPM, badgeText } from './reading-progress.js';

const words = (n) => Array.from({ length: n }, () => 'glacier').join(' ');

// A pretend window: records listeners and lets the test run animation frames by hand.
function fakeView() {
  const listeners = {};
  const frames = new Map();
  let nextId = 1;
  return {
    listeners,
    frames,
    scrollY: 0,
    addEventListener(type, fn) { (listeners[type] ||= new Set()).add(fn); },
    removeEventListener(type, fn) { listeners[type]?.delete(fn); },
    requestAnimationFrame(fn) { const id = nextId++; frames.set(id, fn); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    fire(type) { for (const fn of listeners[type] || []) fn(); },
    flush() { const due = [...frames.values()]; frames.clear(); due.forEach((fn) => fn()); },
  };
}

test('computeReadTime counts words and rounds minutes up', () => {
  const tracker = new TravelOdysseyReadingTracker();
  assert.deepEqual(tracker.computeReadTime(words(440)), { words: 440, minutes: 2, wordsPerMinute: 220 });
  assert.deepEqual(tracker.computeReadTime(words(441)), { words: 441, minutes: 3, wordsPerMinute: 220 });
  assert.equal(tracker.computeReadTime(words(560), 280).minutes, 2);
  assert.equal(tracker.computeReadTime(words(560), 180).minutes, 4);
});

test('computeReadTime only counts real words', () => {
  const tracker = new TravelOdysseyReadingTracker();
  assert.equal(tracker.computeReadTime('  Lago\n\tGrey   ice ').words, 3);
  assert.equal(tracker.computeReadTime("Grey's W-shaped route - 70 to 80 km").words, 7, 'apostrophes and hyphens join, a lone dash is not a word');
  assert.equal(tracker.computeReadTime('Torres del Paine, Pehoé y Natales.').words, 6, 'accented letters count');
});

test('computeReadTime: any text is at least a minute, empty text is zero', () => {
  const tracker = new TravelOdysseyReadingTracker();
  assert.equal(tracker.computeReadTime('Pack layers.').minutes, 1);
  assert.deepEqual(tracker.computeReadTime(''), { words: 0, minutes: 0, wordsPerMinute: 220 });
  assert.equal(tracker.computeReadTime(null).words, 0);
  assert.equal(tracker.computeReadTime('  -- ... ').words, 0);
});

test('computeReadTime falls back to the default pace for 0, negative or broken speeds', () => {
  const tracker = new TravelOdysseyReadingTracker();
  for (const bad of [0, -180, Number.NaN, Infinity, '220', null]) {
    assert.equal(tracker.computeReadTime(words(660), bad).wordsPerMinute, DEFAULT_WPM, `speed ${String(bad)}`);
  }
  assert.equal(new TravelOdysseyReadingTracker({ wordsPerMinute: -5 }).wordsPerMinute, DEFAULT_WPM);
  assert.equal(new TravelOdysseyReadingTracker({ wordsPerMinute: 300 }).computeReadTime(words(600)).minutes, 2, 'constructor pace is the default');
});

test('updateScrollProgress gives the percent read and minutes left', () => {
  const seen = [];
  const tracker = new TravelOdysseyReadingTracker({ onUpdate: (state) => seen.push(state.percent) });
  tracker.computeReadTime(words(1100)); // 5 min
  assert.deepEqual(tracker.updateScrollProgress(0, 3000), { percent: 0, minutesLeft: 5, finished: false });
  assert.deepEqual(tracker.updateScrollProgress(750, 3000), { percent: 25, minutesLeft: 4, finished: false });
  assert.deepEqual(tracker.updateScrollProgress(2400, 3000), { percent: 80, minutesLeft: 1, finished: false });
  assert.deepEqual(tracker.updateScrollProgress(3000, 3000), { percent: 100, minutesLeft: 0, finished: true });
  assert.deepEqual(seen, [0, 25, 80, 100]);
});

test('updateScrollProgress clamps negative, overscrolled and broken scroll values', () => {
  const tracker = new TravelOdysseyReadingTracker();
  tracker.computeReadTime(words(1100));
  assert.equal(tracker.updateScrollProgress(-120, 3000).percent, 0, 'rubber-band overscroll at the top');
  assert.equal(tracker.updateScrollProgress(3600, 3000).percent, 100);
  assert.equal(tracker.updateScrollProgress(Number.NaN, 3000).percent, 0);
  assert.equal(tracker.updateScrollProgress(undefined, 3000).percent, 0);
});

test('updateScrollProgress treats a maxScroll of 0, negative or missing as fully on screen', () => {
  const tracker = new TravelOdysseyReadingTracker();
  tracker.computeReadTime(words(80));
  for (const max of [0, -400, Number.NaN, undefined]) {
    assert.deepEqual(tracker.updateScrollProgress(0, max), { percent: 100, minutesLeft: 0, finished: true }, `maxScroll ${String(max)}`);
  }
});

test('bindScrollListener measures once at once, then at most once per frame', () => {
  const view = fakeView();
  let measured = 0;
  const tracker = new TravelOdysseyReadingTracker({
    view,
    measure: () => { measured += 1; return { scrollTop: view.scrollY, maxScroll: 1000 }; },
  });
  const unbind = tracker.bindScrollListener();
  assert.equal(measured, 1, 'runs straight away');
  view.scrollY = 400;
  view.fire('scroll');
  view.fire('scroll');
  view.fire('resize');
  assert.equal(view.frames.size, 1, 'three events share one frame');
  view.flush();
  assert.equal(measured, 2);
  assert.equal(tracker.progress.percent, 40);
  view.fire('scroll');
  unbind();
  assert.equal(view.frames.size, 0, 'unbind cancels the waiting frame');
  assert.equal(view.listeners.scroll.size + view.listeners.resize.size, 0);
  view.fire('scroll');
  view.flush();
  assert.equal(measured, 2, 'no more measuring after unbind');
});

test('bindScrollListener uses the window scroll height by default and is safe without a window', () => {
  const view = fakeView();
  view.innerHeight = 800;
  view.document = { documentElement: { scrollHeight: 2800 } };
  view.scrollY = 1000;
  const tracker = new TravelOdysseyReadingTracker({ view });
  tracker.bindScrollListener()();
  assert.equal(tracker.progress.percent, 50);
  const noop = new TravelOdysseyReadingTracker({ view: undefined }).bindScrollListener();
  assert.equal(typeof noop, 'function');
});

test('badgeText reads naturally at the start, along the way and at the end', () => {
  assert.equal(badgeText({ percent: 0, minutesLeft: 5, finished: false }, 5), '5 min read');
  assert.equal(badgeText({ percent: 40, minutesLeft: 3, finished: false }, 5), '3 min left');
  assert.equal(badgeText({ percent: 99, minutesLeft: 0, finished: false }, 5), '1 min left');
  assert.equal(badgeText({ percent: 100, minutesLeft: 0, finished: true }, 5), 'Finished | 5 min read');
  assert.equal(badgeText({ percent: 100, minutesLeft: 0, finished: true }, 0), 'Nothing to read');
});
