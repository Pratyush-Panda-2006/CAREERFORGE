import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VrMetaverseHubReadingTracker, activeSectionIndex } from './reading-progress.js';

const text = (count) => Array.from({ length: count }, () => 'portal').join(' ');

test('computeReadTime rounds up and never says 0 min for real text', () => {
  const tracker = new VrMetaverseHubReadingTracker();
  assert.deepEqual(tracker.computeReadTime('avatar'), { words: 1, minutes: 1 });
  assert.deepEqual(tracker.computeReadTime(text(400)), { words: 400, minutes: 2 });
  assert.deepEqual(tracker.computeReadTime(text(401)), { words: 401, minutes: 3 });
  assert.deepEqual(tracker.computeReadTime(text(401), 401), { words: 401, minutes: 1 });
});

test('computeReadTime handles empty text and odd whitespace', () => {
  const tracker = new VrMetaverseHubReadingTracker();
  assert.deepEqual(tracker.computeReadTime(''), { words: 0, minutes: 0 });
  assert.deepEqual(tracker.computeReadTime(' \n\t '), { words: 0, minutes: 0 });
  assert.deepEqual(tracker.computeReadTime(undefined), { words: 0, minutes: 0 });
  assert.deepEqual(tracker.computeReadTime('snap\tturn\n\nvignette'), { words: 3, minutes: 1 });
});

test('computeReadTime ignores a zero, negative or broken speed', () => {
  const tracker = new VrMetaverseHubReadingTracker();
  for (const wpm of [0, -120, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(tracker.computeReadTime(text(600), wpm).minutes, 3);
  }
  assert.equal(new VrMetaverseHubReadingTracker({ wordsPerMinute: 0 }).wordsPerMinute, 200);
});

test('updateScrollProgress maps the position to percent and minutes to go', () => {
  const tracker = new VrMetaverseHubReadingTracker();
  tracker.computeReadTime(text(1000));
  assert.deepEqual(tracker.updateScrollProgress(0, 3000), { percent: 0, remainingMinutes: 5 });
  assert.deepEqual(tracker.updateScrollProgress(1500, 3000), { percent: 50, remainingMinutes: 3 });
  assert.deepEqual(tracker.updateScrollProgress(3000, 3000), { percent: 100, remainingMinutes: 0 });
});

test('updateScrollProgress clamps negative, past the end and missing values', () => {
  const tracker = new VrMetaverseHubReadingTracker();
  tracker.computeReadTime(text(400));
  assert.deepEqual(tracker.updateScrollProgress(-200, 1000), { percent: 0, remainingMinutes: 2 });
  assert.deepEqual(tracker.updateScrollProgress(5000, 1000), { percent: 100, remainingMinutes: 0 });
  assert.deepEqual(tracker.updateScrollProgress(undefined, 1000), { percent: 0, remainingMinutes: 2 });
});

test('updateScrollProgress says 100% when the page cannot scroll', () => {
  const tracker = new VrMetaverseHubReadingTracker();
  tracker.computeReadTime(text(400));
  for (const max of [0, -1, Number.NaN]) {
    assert.deepEqual(tracker.updateScrollProgress(0, max), { percent: 100, remainingMinutes: 0 });
  }
});

test('activeSectionIndex picks the last heading above the header line', () => {
  assert.equal(activeSectionIndex([], 60), -1);
  assert.equal(activeSectionIndex([120, 600, 1200], 60), -1);
  assert.equal(activeSectionIndex([40, 600, 1200], 60), 0);
  assert.equal(activeSectionIndex([-900, -300, 60], 60), 2);
});

test('bindScrollListener throttles to one frame, measures on bind and cleans up', () => {
  const handlers = new Map();
  const queued = [];
  const cancelled = [];
  const win = {
    scrollY: 0,
    innerHeight: 800,
    document: { documentElement: { scrollHeight: 2800 } },
    requestAnimationFrame: (fn) => queued.push(fn),
    cancelAnimationFrame: (id) => cancelled.push(id),
    addEventListener: (type, fn) => handlers.set(type, fn),
    removeEventListener: (type) => handlers.delete(type),
  };
  const percents = [];
  const tracker = new VrMetaverseHubReadingTracker({ onProgress: ({ percent }) => percents.push(percent) });
  const unbind = tracker.bindScrollListener(win);
  assert.deepEqual(percents, [0]);

  win.scrollY = 500;
  handlers.get('scroll')();
  handlers.get('scroll')();
  handlers.get('resize')();
  assert.equal(queued.length, 1);
  queued[0]();
  assert.deepEqual(percents, [0, 25]);

  handlers.get('scroll')();
  unbind();
  assert.deepEqual(cancelled, [2]);
  assert.equal(handlers.size, 0);
});
