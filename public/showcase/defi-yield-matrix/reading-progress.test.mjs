import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DefiYieldMatrixReadingTracker, DEFAULT_WPM, countWords, findCurrentSection } from './reading-progress.js';

const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

function fakeWindow() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => {
      if (listeners.get(type) === fn) listeners.delete(type);
    },
    fire: (type) => listeners.get(type)?.(),
  };
}

test('countWords ignores extra whitespace and empty input', () => {
  assert.equal(countWords('  pool   share\n\tAPY '), 3);
  assert.equal(countWords(''), 0);
  assert.equal(countWords('   '), 0);
  assert.equal(countWords(null), 0);
});

test('computeReadTime rounds up to whole minutes', () => {
  const tracker = new DefiYieldMatrixReadingTracker({ requestFrame: (fn) => fn() });
  assert.equal(tracker.computeReadTime('', 200), 0);
  assert.equal(tracker.computeReadTime('one', 200), 1);
  assert.equal(tracker.computeReadTime(words(200), 200), 1);
  assert.equal(tracker.computeReadTime(words(201), 200), 2);
  assert.equal(tracker.computeReadTime(words(600), 150), 4);
});

test('computeReadTime falls back to the default speed for 0, negative or broken values', () => {
  const tracker = new DefiYieldMatrixReadingTracker();
  const text = words(DEFAULT_WPM * 3);
  for (const speed of [0, -120, Number.NaN, 'fast', undefined]) {
    assert.equal(tracker.computeReadTime(text, speed), 3, `speed ${speed}`);
  }
});

test('updateScrollProgress maps scroll to a clamped percentage and minutes left', () => {
  const tracker = new DefiYieldMatrixReadingTracker({ text: words(800) });
  assert.equal(tracker.state.totalMinutes, 4);
  assert.deepEqual(
    [0, 250, 500, 1000].map((top) => {
      const { percent, remainingMinutes } = tracker.updateScrollProgress(top, 1000);
      return [percent, remainingMinutes];
    }),
    [[0, 4], [25, 3], [50, 2], [100, 0]],
  );
  assert.equal(tracker.updateScrollProgress(-40, 1000).percent, 0);
  assert.equal(tracker.updateScrollProgress(1300, 1000).percent, 100);
  assert.equal(tracker.updateScrollProgress(333, 1000).percent, 33.3);
});

test('a page that cannot scroll counts as fully read', () => {
  const tracker = new DefiYieldMatrixReadingTracker({ text: words(300) });
  for (const max of [0, -50, Number.NaN]) {
    const state = tracker.updateScrollProgress(0, max);
    assert.equal(state.percent, 100, `maxScroll ${max}`);
    assert.equal(state.remainingMinutes, 0);
  }
  assert.equal(tracker.updateScrollProgress('oops', 500).percent, 0);
});

test('setSpeed recomputes the total and keeps the scroll position', () => {
  const seen = [];
  const tracker = new DefiYieldMatrixReadingTracker({ text: words(600), onUpdate: (s) => seen.push(s) });
  tracker.updateScrollProgress(500, 1000);
  const state = tracker.setSpeed(150);
  assert.equal(state.totalMinutes, 4);
  assert.equal(state.percent, 50);
  assert.equal(state.remainingMinutes, 2);
  assert.equal(tracker.setSpeed(-1).totalMinutes, 3);
  assert.equal(seen.length, 3);
});

test('bindScrollListener measures once per frame and can be removed', () => {
  const target = fakeWindow();
  const scroller = { scrollTop: 0, scrollHeight: 2000, clientHeight: 1000 };
  const frames = [];
  const updates = [];
  const tracker = new DefiYieldMatrixReadingTracker({
    target,
    scroller,
    text: words(400),
    requestFrame: (fn) => frames.push(fn),
    onUpdate: (state) => updates.push(state.percent),
  });

  const unbind = tracker.bindScrollListener();
  assert.deepEqual(updates, [0]);
  scroller.scrollTop = 400;
  target.fire('scroll');
  target.fire('scroll');
  target.fire('resize');
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.deepEqual(updates, [0, 40]);

  scroller.scrollTop = 1000;
  target.fire('scroll');
  frames.shift()();
  assert.deepEqual(updates, [0, 40, 100]);

  unbind();
  assert.equal(target.listeners.size, 0);
  target.fire('scroll');
  assert.equal(frames.length, 0);
});

test('findCurrentSection picks the last heading above the reading line', () => {
  const tops = [400, 900, 1500];
  assert.equal(findCurrentSection(tops, 0, 80), -1);
  assert.equal(findCurrentSection(tops, 320, 80), 0);
  assert.equal(findCurrentSection(tops, 1000, 80), 1);
  assert.equal(findCurrentSection(tops, 5000, 80), 2);
  assert.equal(findCurrentSection([], 300), -1);
  assert.equal(findCurrentSection([Number.NaN, 200], 300), 1);
});
