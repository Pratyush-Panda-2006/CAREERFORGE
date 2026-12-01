import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_WPM, GamingEsportsHubReadingTracker } from './reading-progress.js';

// A window stand-in: records listeners and queues animation frames until flush() runs them.
function fakeView({ scrollY = 0, scrollHeight = 3000, clientHeight = 1000 } = {}) {
  const listeners = new Map();
  const frames = [];
  return {
    scrollY,
    frames,
    listeners,
    document: { documentElement: { scrollHeight, clientHeight } },
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); },
    requestAnimationFrame: (fn) => frames.push(fn),
    fire(type) { listeners.get(type)?.(); },
    flush() { frames.splice(0).forEach((fn) => fn()); },
  };
}

const words = (count) => Array.from({ length: count }, (_, i) => `word${i}`).join(' ');

test('computeReadTime rounds up to whole minutes at the given speed', () => {
  const tracker = new GamingEsportsHubReadingTracker({ view: null });
  assert.deepEqual(tracker.computeReadTime(words(460), 230), { words: 460, minutes: 2, wordsPerMinute: 230 });
  assert.equal(tracker.computeReadTime(words(461), 230).minutes, 3);
  assert.equal(tracker.computeReadTime(words(10), 230).minutes, 1, 'short text still reads as 1 min');
});

test('computeReadTime skips lone symbols and handles empty text and bad speeds', () => {
  const tracker = new GamingEsportsHubReadingTracker({ view: null });
  assert.equal(tracker.computeReadTime('Aurora  -  Umbra · 13-11\n final').words, 4);
  assert.deepEqual(tracker.computeReadTime('', 230), { words: 0, minutes: 0, wordsPerMinute: 230 });
  assert.equal(tracker.computeReadTime(null).words, 0);
  for (const speed of [0, -50, Number.NaN, 'fast']) {
    assert.equal(tracker.computeReadTime(words(10), speed).wordsPerMinute, DEFAULT_WPM);
  }
});

test('updateScrollProgress reports percent and minutes left', () => {
  const tracker = new GamingEsportsHubReadingTracker({ view: null });
  tracker.computeReadTime(words(920), 230);
  assert.deepEqual(tracker.updateScrollProgress(0, 2000), { ratio: 0, percent: 0, minutesLeft: 4, done: false });
  assert.deepEqual(tracker.updateScrollProgress(1000, 2000), { ratio: 0.5, percent: 50, minutesLeft: 2, done: false });
  assert.deepEqual(tracker.updateScrollProgress(2000, 2000), { ratio: 1, percent: 100, minutesLeft: 0, done: true });
});

test('updateScrollProgress edge cases: no scroll room, overscroll and junk input', () => {
  const tracker = new GamingEsportsHubReadingTracker({ view: null });
  tracker.computeReadTime(words(300), 230);
  assert.equal(tracker.updateScrollProgress(0, 0).percent, 100, 'a page that fits counts as read');
  assert.equal(tracker.updateScrollProgress(0, -40).done, true);
  assert.equal(tracker.updateScrollProgress(-80, 1000).percent, 0, 'negative scrollTop clamps to 0');
  assert.equal(tracker.updateScrollProgress(1400, 1000).percent, 100, 'past the end clamps to 100');
  assert.equal(tracker.updateScrollProgress(Number.NaN, 1000).percent, 0);
  assert.equal(tracker.updateScrollProgress(200, undefined).percent, 0);
  assert.deepEqual([tracker.updateScrollProgress(996, 1000).percent, tracker.updateScrollProgress(996, 1000).done], [99, false], 'shows 100% only at the end');
  assert.equal(tracker.updateScrollProgress(999.5, 1000).done, true, 'half a pixel short still counts as the end');
});

test('updateScrollProgress calls onProgress with the same state it returns', () => {
  const seen = [];
  const tracker = new GamingEsportsHubReadingTracker({ view: null, onProgress: (state) => seen.push(state) });
  const state = tracker.updateScrollProgress(250, 1000);
  assert.deepEqual(seen, [state]);
});

test('bindScrollListener measures once, then at most once per frame', () => {
  const view = fakeView({ scrollY: 0, scrollHeight: 3000, clientHeight: 1000 });
  const seen = [];
  const tracker = new GamingEsportsHubReadingTracker({ view, onProgress: (state) => seen.push(state.percent) });
  tracker.bindScrollListener();
  assert.deepEqual(seen, [0], 'measures straight away');

  view.scrollY = 500;
  view.fire('scroll');
  view.fire('scroll');
  view.fire('resize');
  assert.equal(view.frames.length, 1, 'three events, one queued frame');
  view.flush();
  assert.deepEqual(seen, [0, 25]);

  view.scrollY = 2000;
  view.fire('scroll');
  view.flush();
  assert.deepEqual(seen, [0, 25, 100]);
});

test('bindScrollListener returns an unbind function and rebinding does not double up', () => {
  const view = fakeView();
  const tracker = new GamingEsportsHubReadingTracker({ view });
  tracker.bindScrollListener();
  const unbind = tracker.bindScrollListener();
  assert.equal(view.listeners.size, 2, 'scroll and resize, once each');
  unbind();
  assert.equal(view.listeners.size, 0);
  assert.equal(tracker.measure, null);
});

test('bindScrollListener is a no-op without a window', () => {
  const tracker = new GamingEsportsHubReadingTracker({ view: null });
  assert.equal(typeof tracker.bindScrollListener(), 'function');
});
