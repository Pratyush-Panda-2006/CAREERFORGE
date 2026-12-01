import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_WPM, EcommerceStoreReadingTracker, countWords, measureArticle } from './reading-progress.js';

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

// Frame scheduler that only runs when told to, so throttling can be counted.
function manualFrames() {
  const queue = new Map();
  let id = 0;
  return {
    queue,
    requestFrame: (fn) => { id += 1; queue.set(id, fn); return id; },
    cancelFrame: (frame) => queue.delete(frame),
    flush() {
      const pending = [...queue.values()];
      queue.clear();
      pending.forEach((fn) => fn());
    },
  };
}

test('countWords ignores extra spaces and lone punctuation', () => {
  assert.equal(countWords('  Pick   a keyboard \n for coding - today. '), 6);
  assert.equal(countWords('65% layout, 2.4 GHz'), 4);
  assert.equal(countWords(''), 0);
  assert.equal(countWords(null), 0);
});

test('computeReadTime rounds up and gives short texts one minute', () => {
  const tracker = new EcommerceStoreReadingTracker();
  assert.deepEqual(tracker.computeReadTime(words(450)), { words: 450, minutes: 2, wordsPerMinute: DEFAULT_WPM });
  assert.equal(tracker.computeReadTime(words(451)).minutes, 3);
  assert.equal(tracker.computeReadTime('Just a few words').minutes, 1);
  assert.equal(tracker.computeReadTime(words(600), 300).minutes, 2);
  assert.equal(tracker.totalMinutes, 2);
});

test('computeReadTime returns zero for empty text and ignores bad speeds', () => {
  const tracker = new EcommerceStoreReadingTracker();
  assert.equal(tracker.computeReadTime('   ').minutes, 0);
  assert.equal(tracker.computeReadTime('', 200).words, 0);
  for (const bad of [0, -50, NaN, 'fast']) {
    assert.equal(tracker.computeReadTime(words(450), bad).wordsPerMinute, DEFAULT_WPM, `speed ${bad}`);
  }
  assert.equal(new EcommerceStoreReadingTracker({ wordsPerMinute: -1 }).wordsPerMinute, DEFAULT_WPM);
});

test('updateScrollProgress turns a position into a percentage and minutes left', () => {
  const seen = [];
  const tracker = new EcommerceStoreReadingTracker({ onProgress: (state) => seen.push(state) });
  tracker.computeReadTime(words(225 * 5));
  assert.deepEqual(tracker.updateScrollProgress(0, 2000), { percent: 0, remainingMinutes: 5, totalMinutes: 5 });
  assert.deepEqual(tracker.updateScrollProgress(500, 2000), { percent: 25, remainingMinutes: 4, totalMinutes: 5 });
  assert.deepEqual(tracker.updateScrollProgress(1999, 2000), { percent: 99.9, remainingMinutes: 1, totalMinutes: 5 });
  assert.equal(tracker.updateScrollProgress(1000, 3000).percent, 33.3);
  assert.equal(seen.length, 4);
});

test('updateScrollProgress clamps overscroll at both ends', () => {
  const tracker = new EcommerceStoreReadingTracker();
  tracker.computeReadTime(words(900));
  assert.equal(tracker.updateScrollProgress(-80, 1000).percent, 0);
  assert.deepEqual(tracker.updateScrollProgress(1400, 1000), { percent: 100, remainingMinutes: 0, totalMinutes: 4 });
  assert.equal(tracker.updateScrollProgress(NaN, 1000).percent, 0);
});

test('updateScrollProgress treats nothing to scroll as fully read', () => {
  const tracker = new EcommerceStoreReadingTracker();
  tracker.computeReadTime(words(100));
  assert.equal(tracker.updateScrollProgress(0, 0).percent, 100);
  assert.equal(tracker.updateScrollProgress(0, -250).percent, 100);
  assert.equal(tracker.updateScrollProgress(10, undefined).remainingMinutes, 0);
});

test('bindScrollListener measures at most once per frame and can be unbound', () => {
  const target = new EventTarget();
  const frames = manualFrames();
  let measured = 0;
  let position = 0;
  const tracker = new EcommerceStoreReadingTracker({
    target,
    requestFrame: frames.requestFrame,
    cancelFrame: frames.cancelFrame,
    measure: () => { measured += 1; return { scrollTop: position, maxScroll: 1000 }; },
  });
  tracker.computeReadTime(words(450));

  const unbind = tracker.bindScrollListener();
  assert.equal(tracker.bindScrollListener(), unbind, 'binding twice reuses the first listener');
  frames.flush();
  assert.equal(measured, 1, 'measures once right away');

  position = 400;
  for (let i = 0; i < 10; i += 1) target.dispatchEvent(new Event('scroll'));
  target.dispatchEvent(new Event('resize'));
  assert.equal(frames.queue.size, 1, 'eleven events, one frame');
  frames.flush();
  assert.equal(measured, 2);
  assert.equal(tracker.percent, 40);

  target.dispatchEvent(new Event('scroll'));
  unbind();
  assert.equal(frames.queue.size, 0, 'a pending frame is cancelled');
  target.dispatchEvent(new Event('scroll'));
  frames.flush();
  assert.equal(measured, 2, 'no updates after unbinding');
});

test('measureArticle counts from the header edge to the article end', () => {
  const win = { innerHeight: 800 };
  const header = { getBoundingClientRect: () => ({ height: 60 }) };
  const article = (top, height) => ({ getBoundingClientRect: () => ({ top, height }) });
  assert.deepEqual(measureArticle(win, article(300, 3000), header), { scrollTop: -240, maxScroll: 2260 });
  assert.deepEqual(measureArticle(win, article(-1070, 3000), header), { scrollTop: 1130, maxScroll: 2260 });
  assert.equal(measureArticle(win, article(100, 500), null).maxScroll, -300);
});
