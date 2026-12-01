import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_WORDS_PER_MINUTE,
  PodcastAudioStreamReadingTracker,
  articleScrollRange,
  countWords,
} from './reading-progress.js';

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

// Minimal event target plus a frame queue that only runs when the test says so.
function fakeWindow() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener: (type, fn, options) => listeners.set(type, { fn, options }),
    removeEventListener: (type, fn) => {
      if (listeners.get(type)?.fn === fn) listeners.delete(type);
    },
    fire: (type) => listeners.get(type)?.fn(),
  };
}

function fakeFrames() {
  const queued = new Map();
  let id = 0;
  return {
    queued,
    cancelled: [],
    request(fn) { queued.set(++id, fn); return id; },
    cancel(frameId) { this.cancelled.push(frameId); queued.delete(frameId); },
    runAll() { for (const [key, fn] of [...queued]) { queued.delete(key); fn(); } },
  };
}

test('countWords ignores extra spaces and lone punctuation', () => {
  assert.equal(countWords('  Agents   that\nsee the room  '), 5);
  assert.equal(countWords('EP 142 - show notes / 48 min'), 6);
  assert.equal(countWords(''), 0);
  assert.equal(countWords(null), 0);
  assert.equal(countWords('· - / &'), 0);
});

test('computeReadTime rounds up to whole minutes', () => {
  const tracker = new PodcastAudioStreamReadingTracker();
  assert.deepEqual(tracker.computeReadTime(words(230), 230), { words: 230, minutes: 1, wordsPerMinute: 230 });
  assert.equal(tracker.computeReadTime(words(231), 230).minutes, 2);
  assert.equal(tracker.computeReadTime(words(10), 230).minutes, 1);
  assert.equal(tracker.computeReadTime(words(900), 300).minutes, 3);
  assert.equal(tracker.totalMinutes, 3);
});

test('computeReadTime: empty text is 0 minutes and bad speeds use the default', () => {
  const tracker = new PodcastAudioStreamReadingTracker();
  assert.deepEqual(tracker.computeReadTime('   ', 230), { words: 0, minutes: 0, wordsPerMinute: 230 });
  for (const bad of [0, -120, Number.NaN, 'fast', Infinity]) {
    assert.equal(tracker.computeReadTime(words(460), bad).wordsPerMinute, DEFAULT_WORDS_PER_MINUTE, String(bad));
  }
  assert.equal(tracker.computeReadTime(words(460)).minutes, 2);
});

test('updateScrollProgress maps the scroll offset to a percent and minutes left', () => {
  const updates = [];
  const tracker = new PodcastAudioStreamReadingTracker({ onUpdate: (s) => updates.push(s) });
  tracker.computeReadTime(words(230 * 6), 230);
  assert.deepEqual(tracker.updateScrollProgress(0, 2000), { percent: 0, remainingMinutes: 6, totalMinutes: 6, finished: false });
  assert.deepEqual(tracker.updateScrollProgress(1000, 2000), { percent: 50, remainingMinutes: 3, totalMinutes: 6, finished: false });
  assert.equal(tracker.updateScrollProgress(1999, 2000).remainingMinutes, 1);
  assert.deepEqual(tracker.updateScrollProgress(2000, 2000), { percent: 100, remainingMinutes: 0, totalMinutes: 6, finished: true });
  assert.equal(updates.length, 4);
});

test('updateScrollProgress edge cases: negative, past the end, maxScroll 0 and junk', () => {
  const tracker = new PodcastAudioStreamReadingTracker();
  tracker.computeReadTime(words(460), 230);
  assert.equal(tracker.updateScrollProgress(-80, 1500).percent, 0);
  assert.equal(tracker.updateScrollProgress(5000, 1500).percent, 100);
  // Nothing to scroll: the whole article is already on screen.
  assert.equal(tracker.updateScrollProgress(0, 0).finished, true);
  assert.equal(tracker.updateScrollProgress(30, -200).percent, 100);
  assert.equal(tracker.updateScrollProgress(Number.NaN, 1500).percent, 0);
  assert.equal(tracker.updateScrollProgress(100, undefined).percent, 100);
});

test('updateScrollProgress never shows 100% before the real end', () => {
  const tracker = new PodcastAudioStreamReadingTracker();
  const almost = tracker.updateScrollProgress(9999, 10000);
  assert.equal(almost.percent, 99.9);
  assert.equal(almost.finished, false);
  assert.equal(tracker.updateScrollProgress(1, 3).percent, 33.3);
});

test('bindScrollListener measures once per frame however many events fire', () => {
  const win = fakeWindow();
  const frames = fakeFrames();
  let measured = 0;
  const seen = [];
  const tracker = new PodcastAudioStreamReadingTracker({
    eventTarget: win,
    requestFrame: (fn) => frames.request(fn),
    cancelFrame: (id) => frames.cancel(id),
    measure: () => { measured += 1; return { scrollTop: 300, maxScroll: 600 }; },
    onUpdate: (s) => seen.push(s.percent),
  });
  tracker.bindScrollListener();
  assert.equal(win.listeners.get('scroll').options.passive, true);
  assert.ok(win.listeners.has('resize'));
  win.fire('scroll');
  win.fire('scroll');
  win.fire('resize');
  assert.equal(frames.queued.size, 1);
  frames.runAll();
  assert.equal(measured, 1);
  assert.deepEqual(seen, [50]);
  win.fire('scroll');
  frames.runAll();
  assert.equal(measured, 2);
});

test('bindScrollListener is idempotent and its cleanup removes listeners and the pending frame', () => {
  const win = fakeWindow();
  const frames = fakeFrames();
  const tracker = new PodcastAudioStreamReadingTracker({
    eventTarget: win,
    requestFrame: (fn) => frames.request(fn),
    cancelFrame: (id) => frames.cancel(id),
  });
  const stop = tracker.bindScrollListener();
  assert.equal(tracker.bindScrollListener(), stop);
  stop();
  assert.equal(win.listeners.size, 0);
  assert.deepEqual(frames.cancelled, [1]);
  assert.equal(tracker.pendingFrame, null);
  assert.notEqual(tracker.bindScrollListener(), stop);
});

test('articleScrollRange starts under the sticky bar and ends at the window bottom', () => {
  const win = { innerHeight: 800 };
  const article = { getBoundingClientRect: () => ({ top: 260, height: 3000 }) };
  assert.deepEqual(articleScrollRange(win, article, 60), { scrollTop: -200, maxScroll: 2260 });
  const scrolled = { getBoundingClientRect: () => ({ top: -1070, height: 3000 }) };
  assert.equal(articleScrollRange(win, scrolled, 60).scrollTop, 1130);
});
