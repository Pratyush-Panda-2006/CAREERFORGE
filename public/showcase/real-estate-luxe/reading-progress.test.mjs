import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_WPM, describeProgress, RealEstateLuxeReadingTracker } from './reading-progress.js';

const words = (count) => Array.from({ length: count }, () => 'villa').join(' ');

// A window stand-in with a manual animation frame queue.
function fakeView({ scrollY = 0, innerHeight = 800, scrollHeight = 3000 } = {}) {
  const listeners = new Map();
  const frames = new Map();
  let nextFrame = 1;
  return {
    scrollY,
    innerHeight,
    document: { documentElement: { scrollHeight } },
    listeners,
    frames,
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); },
    requestAnimationFrame: (fn) => { frames.set(nextFrame, fn); return nextFrame++; },
    cancelAnimationFrame: (id) => frames.delete(id),
    flush() { const queued = [...frames.values()]; frames.clear(); queued.forEach((fn) => fn()); },
  };
}

test('computeReadTime rounds up and gives any real text at least a minute', () => {
  const tracker = new RealEstateLuxeReadingTracker();
  assert.deepEqual(tracker.computeReadTime(words(460), 230), { words: 460, minutes: 2 });
  assert.deepEqual(tracker.computeReadTime(words(461), 230), { words: 461, minutes: 3 });
  assert.deepEqual(tracker.computeReadTime('Pool house', 230), { words: 2, minutes: 1 });
  assert.deepEqual(tracker.computeReadTime('  lots\n\tof   space  ', 230).words, 3);
});

test('computeReadTime handles empty text and a bad reading speed', () => {
  const tracker = new RealEstateLuxeReadingTracker();
  assert.deepEqual(tracker.computeReadTime('', 230), { words: 0, minutes: 0 });
  assert.deepEqual(tracker.computeReadTime('   \n ', 230), { words: 0, minutes: 0 });
  assert.deepEqual(tracker.computeReadTime(null), { words: 0, minutes: 0 });
  const expected = Math.ceil(1000 / DEFAULT_WPM);
  for (const speed of [0, -50, NaN, Infinity, undefined]) {
    assert.equal(tracker.computeReadTime(words(1000), speed).minutes, expected, `speed ${speed}`);
  }
});

test('updateScrollProgress gives the percent read and the minutes left', () => {
  const tracker = new RealEstateLuxeReadingTracker();
  tracker.computeReadTime(words(2300), 230);
  assert.deepEqual(tracker.updateScrollProgress(0, 2000), { percent: 0, minutesLeft: 10 });
  assert.deepEqual(tracker.updateScrollProgress(500, 2000), { percent: 25, minutesLeft: 8 });
  assert.deepEqual(tracker.updateScrollProgress(1999, 2000), { percent: 100, minutesLeft: 0 });
});

test('updateScrollProgress clamps negative and overshooting scroll positions', () => {
  const tracker = new RealEstateLuxeReadingTracker();
  tracker.computeReadTime(words(460), 230);
  assert.equal(tracker.updateScrollProgress(-120, 1000).percent, 0);
  assert.equal(tracker.updateScrollProgress(4000, 1000).percent, 100);
  assert.equal(tracker.updateScrollProgress(NaN, 1000).percent, 0);
});

test('nothing to scroll (maxScroll 0 or negative) counts as fully read', () => {
  const tracker = new RealEstateLuxeReadingTracker();
  tracker.computeReadTime(words(100), 230);
  assert.deepEqual(tracker.updateScrollProgress(0, 0), { percent: 100, minutesLeft: 0 });
  assert.deepEqual(tracker.updateScrollProgress(0, -300), { percent: 100, minutesLeft: 0 });
  assert.equal(tracker.updateScrollProgress(10, NaN).percent, 100);
});

test('every update is passed to onProgress', () => {
  const seen = [];
  const tracker = new RealEstateLuxeReadingTracker({ onProgress: (state) => seen.push(state.percent) });
  tracker.updateScrollProgress(10, 100);
  tracker.updateScrollProgress(50, 100);
  assert.deepEqual(seen, [10, 50]);
});

test('bindScrollListener measures at once and then at most once per frame', () => {
  const seen = [];
  const tracker = new RealEstateLuxeReadingTracker({ onProgress: (state) => seen.push(state.percent) });
  const view = fakeView({ scrollY: 0, innerHeight: 800, scrollHeight: 2800 });
  const unbind = tracker.bindScrollListener({ view });
  assert.deepEqual(seen, [0]);

  view.scrollY = 1000;
  view.listeners.get('scroll')();
  view.listeners.get('scroll')();
  view.listeners.get('resize')();
  assert.equal(view.frames.size, 1);
  view.flush();
  assert.deepEqual(seen, [0, 50]);

  unbind();
  assert.equal(view.listeners.size, 0);
});

test('with a target the bar follows the article, not the whole page', () => {
  const tracker = new RealEstateLuxeReadingTracker();
  const view = fakeView({ scrollY: 0, innerHeight: 800, scrollHeight: 4000 });
  // Article from 600px to 2800px on the page, header 60px tall.
  const target = { getBoundingClientRect: () => ({ top: 600 - view.scrollY, bottom: 2800 - view.scrollY }) };
  tracker.bindScrollListener({ view, target, offset: () => 60 });
  assert.equal(tracker.percent, 0);

  const states = [];
  tracker.onProgress = (state) => states.push(state.percent);
  for (const y of [540, 1270, 2000, 3000]) {
    view.scrollY = y;
    view.listeners.get('scroll')();
    view.flush();
  }
  assert.deepEqual(states, [0, 50, 100, 100]);
});

test('unbinding cancels a frame that is still waiting', () => {
  const seen = [];
  const tracker = new RealEstateLuxeReadingTracker({ onProgress: (state) => seen.push(state.percent) });
  const view = fakeView();
  const unbind = tracker.bindScrollListener({ view });
  view.listeners.get('scroll')();
  unbind();
  view.flush();
  assert.equal(seen.length, 1);
});

test('describeProgress wording', () => {
  assert.equal(describeProgress(0, 0, 0), 'Nothing to read yet');
  assert.equal(describeProgress(0, 6, 6), '6 min read');
  assert.equal(describeProgress(40, 6, 4), '6 min read, about 4 min left');
  assert.equal(describeProgress(100, 6, 0), '6 min read, finished');
});
