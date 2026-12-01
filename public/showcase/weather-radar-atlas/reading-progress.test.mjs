import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_WPM, WeatherRadarAtlasReadingTracker, countWords, sectionIndexAt } from './reading-progress.js';

// Stand-in window: keeps listeners by type and holds animation frames until flush() runs them.
function stubWindow({ scrollY = 0, scrollHeight = 2600, clientHeight = 600 } = {}) {
  const listeners = new Map();
  const frames = [];
  return {
    scrollY,
    frames,
    listeners,
    document: { scrollingElement: { scrollHeight, clientHeight } },
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); },
    requestAnimationFrame: (fn) => frames.push(fn),
    emit(type) { listeners.get(type)?.(); },
    flush() { frames.splice(0).forEach((fn) => fn()); },
  };
}

const text = (n) => Array.from({ length: n }, (_, i) => `echo${i}`).join(' ');

test('countWords keeps numbers and units together and skips stray symbols', () => {
  assert.equal(countWords('0.5 degree tilt | 1.5 km up -> 25 m/s inbound'), 9);
  assert.equal(countWords("hook-echo isn't   a\n\ttornado"), 4);
  assert.equal(countWords('  - | -> '), 0);
  assert.equal(countWords(undefined), 0);
});

test('computeReadTime rounds up to whole minutes at the chosen pace', () => {
  const tracker = new WeatherRadarAtlasReadingTracker({ win: null });
  assert.deepEqual(tracker.computeReadTime(text(450), 225), { words: 450, minutes: 2, wordsPerMinute: 225 });
  assert.equal(tracker.computeReadTime(text(451), 225).minutes, 3);
  assert.equal(tracker.computeReadTime(text(12), 300).minutes, 1, 'a short note still reads as 1 min');
  assert.equal(tracker.computeReadTime(text(480), '160').minutes, 3, 'a numeric string from a <select> works');
});

test('computeReadTime: empty text is 0 min and a bad pace falls back to the default', () => {
  const tracker = new WeatherRadarAtlasReadingTracker({ win: null });
  assert.deepEqual(tracker.computeReadTime('', 225), { words: 0, minutes: 0, wordsPerMinute: 225 });
  assert.equal(tracker.computeReadTime(null).minutes, 0);
  for (const pace of [0, -120, Number.NaN, Infinity, 'fast', undefined]) {
    assert.equal(tracker.computeReadTime(text(5), pace).wordsPerMinute, DEFAULT_WPM, `pace ${String(pace)}`);
  }
});

test('updateScrollProgress reports percent and counts minutes down', () => {
  const tracker = new WeatherRadarAtlasReadingTracker({ win: null });
  tracker.computeReadTime(text(900), 225);
  assert.deepEqual(tracker.updateScrollProgress(0, 2000), { ratio: 0, percent: 0, minutesLeft: 4, finished: false });
  assert.deepEqual(tracker.updateScrollProgress(500, 2000), { ratio: 0.25, percent: 25, minutesLeft: 3, finished: false });
  assert.deepEqual(tracker.updateScrollProgress(2000, 2000), { ratio: 1, percent: 100, minutesLeft: 0, finished: true });
});

test('updateScrollProgress edge cases: maxScroll 0, negative and junk input', () => {
  const tracker = new WeatherRadarAtlasReadingTracker({ win: null });
  tracker.computeReadTime(text(300), 225);
  assert.equal(tracker.updateScrollProgress(0, 0).percent, 100, 'a guide that fits on screen counts as read');
  assert.equal(tracker.updateScrollProgress(0, -30).finished, true, 'negative maxScroll is treated like 0');
  assert.equal(tracker.updateScrollProgress(-60, 1200).percent, 0, 'overscroll above the top clamps to 0');
  assert.equal(tracker.updateScrollProgress(1500, 1200).percent, 100, 'past the end clamps to 100');
  assert.equal(tracker.updateScrollProgress(Number.NaN, 1200).percent, 0);
  assert.equal(tracker.updateScrollProgress(300, undefined).percent, 0);
  assert.equal(tracker.updateScrollProgress('600', '1200').percent, 50, 'numeric strings are read as numbers');
});

test('updateScrollProgress only shows 100% at the very end', () => {
  const tracker = new WeatherRadarAtlasReadingTracker({ win: null });
  tracker.computeReadTime(text(300), 225);
  const nearly = tracker.updateScrollProgress(1196, 1200);
  assert.equal(nearly.percent, 99);
  assert.equal(nearly.finished, false);
  assert.equal(nearly.minutesLeft, 1, 'a few words left still shows 1 min, not 0');
  assert.equal(tracker.updateScrollProgress(1199.4, 1200).finished, true, 'the last fraction of a pixel counts as the end');
});

test('updateScrollProgress with no words reports 0 min left instead of NaN', () => {
  const tracker = new WeatherRadarAtlasReadingTracker({ win: null });
  assert.equal(tracker.updateScrollProgress(100, 1000).minutesLeft, 0);
});

test('bindScrollListener measures once, then at most once per animation frame', () => {
  const win = stubWindow({ scrollY: 0, scrollHeight: 2600, clientHeight: 600 });
  const seen = [];
  const tracker = new WeatherRadarAtlasReadingTracker({ win, onUpdate: ({ percent }) => seen.push(percent) });
  tracker.bindScrollListener();
  assert.deepEqual(seen, [0], 'measures on bind');

  win.scrollY = 1000;
  win.emit('scroll');
  win.emit('scroll');
  win.emit('resize');
  assert.equal(win.frames.length, 1, 'three events queue one frame');
  win.flush();
  assert.deepEqual(seen, [0, 50]);

  win.scrollY = 2000;
  win.emit('scroll');
  win.flush();
  assert.deepEqual(seen, [0, 50, 100]);
});

test('bindScrollListener can be undone, and binding twice does not double the listeners', () => {
  const win = stubWindow();
  const tracker = new WeatherRadarAtlasReadingTracker({ win });
  tracker.bindScrollListener();
  const unbind = tracker.bindScrollListener();
  assert.equal(win.listeners.size, 2, 'one scroll and one resize listener');
  unbind();
  assert.equal(win.listeners.size, 0);
  assert.equal(tracker.refresh, null);
});

test('bindScrollListener without a window or rAF still works', () => {
  assert.equal(typeof new WeatherRadarAtlasReadingTracker({ win: null }).bindScrollListener(), 'function');
  const win = stubWindow({ scrollHeight: 1600, clientHeight: 600 });
  delete win.requestAnimationFrame;
  const seen = [];
  new WeatherRadarAtlasReadingTracker({ win, onUpdate: ({ percent }) => seen.push(percent) }).bindScrollListener();
  win.scrollY = 250;
  win.emit('scroll');
  assert.deepEqual(seen, [0, 25], 'measures right away when rAF is missing');
});

test('sectionIndexAt picks the last heading above the reading line', () => {
  const tops = [400, 1100, 1900];
  assert.equal(sectionIndexAt(tops, 120), -1, 'still in the intro');
  assert.equal(sectionIndexAt(tops, 400), 0);
  assert.equal(sectionIndexAt(tops, 1500), 1);
  assert.equal(sectionIndexAt(tops, 5000), 2);
  assert.equal(sectionIndexAt([], 300), -1);
});
