import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiVoiceStudioReadingTracker, PACES, describeRemaining } from './reading-progress.js';

// Stands in for window: keeps the listeners and holds animation frames until flush().
function stubWindow({ scrollY = 0, scrollHeight = 4000, clientHeight = 1000 } = {}) {
  const listeners = new Map();
  const frames = [];
  return {
    scrollY,
    frames,
    listeners,
    document: { documentElement: { scrollHeight, clientHeight, scrollTop: 0 } },
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); },
    requestAnimationFrame(fn) { frames.push(fn); },
    emit(type) { listeners.get(type)?.(); },
    flush() { frames.splice(0).forEach((fn) => fn()); },
  };
}

const script = (count) => Array.from({ length: count }, (_, i) => `take${i}`).join(' ');

test('computeReadTime rounds up to whole minutes and keeps the exact seconds', () => {
  const tracker = new AiVoiceStudioReadingTracker({ win: null });
  assert.deepEqual(tracker.computeReadTime(script(476), 238), { words: 476, wordsPerMinute: 238, seconds: 120, minutes: 2 });
  assert.equal(tracker.computeReadTime(script(477), 238).minutes, 3);
  assert.equal(tracker.computeReadTime(script(5), 238).minutes, 1, 'any text is at least a 1 minute read');
  assert.equal(tracker.computeReadTime(script(300), PACES.narrate).seconds, 120, '300 words narrated at 150 wpm');
});

test('computeReadTime counts words the way a script reads', () => {
  const tracker = new AiVoiceStudioReadingTracker({ win: null });
  assert.equal(tracker.countWords("Aria's en-US take | pitch 0.90 -> 1.25"), 6);
  assert.equal(tracker.countWords('  line one\n\nline   two  '), 4);
  assert.equal(tracker.countWords('- | -> ... ·'), 0, 'lone symbols are not words');
  assert.equal(tracker.countWords('naïve café 録音'), 3);
});

test('computeReadTime handles empty text and falls back on bad speeds', () => {
  const tracker = new AiVoiceStudioReadingTracker({ win: null });
  assert.deepEqual(tracker.computeReadTime('', 238), { words: 0, wordsPerMinute: 238, seconds: 0, minutes: 0 });
  assert.equal(tracker.computeReadTime(undefined).words, 0);
  for (const speed of [0, -120, Number.NaN, Infinity, 'fast']) {
    assert.equal(tracker.computeReadTime(script(10), speed).wordsPerMinute, PACES.read, `speed ${speed}`);
  }
});

test('updateScrollProgress reports percent and time left', () => {
  const tracker = new AiVoiceStudioReadingTracker({ win: null });
  tracker.computeReadTime(script(952), 238); // 240 seconds
  assert.deepEqual(tracker.updateScrollProgress(0, 3000), { fraction: 0, percent: 0, secondsLeft: 240, minutesLeft: 4, finished: false });
  assert.deepEqual(tracker.updateScrollProgress(1500, 3000), { fraction: 0.5, percent: 50, secondsLeft: 120, minutesLeft: 2, finished: false });
  assert.deepEqual(tracker.updateScrollProgress(3000, 3000), { fraction: 1, percent: 100, secondsLeft: 0, minutesLeft: 0, finished: true });
});

test('updateScrollProgress: maxScroll 0 or negative means the guide fits, so it is read', () => {
  const tracker = new AiVoiceStudioReadingTracker({ win: null });
  tracker.computeReadTime(script(400));
  assert.equal(tracker.updateScrollProgress(0, 0).percent, 100);
  assert.equal(tracker.updateScrollProgress(0, 0).finished, true);
  assert.equal(tracker.updateScrollProgress(0, -25).secondsLeft, 0);
});

test('updateScrollProgress clamps overscroll and ignores junk input', () => {
  const tracker = new AiVoiceStudioReadingTracker({ win: null });
  tracker.computeReadTime(script(400));
  assert.equal(tracker.updateScrollProgress(-60, 2000).percent, 0, 'negative scrollTop clamps to 0');
  assert.equal(tracker.updateScrollProgress(2600, 2000).percent, 100, 'past the end clamps to 100');
  assert.equal(tracker.updateScrollProgress(Number.NaN, 2000).percent, 0);
  assert.equal(tracker.updateScrollProgress(500, undefined).percent, 0);
  assert.equal(tracker.updateScrollProgress('abc', 'def').finished, false);
});

test('updateScrollProgress only shows 100% at the very end', () => {
  const tracker = new AiVoiceStudioReadingTracker({ win: null });
  tracker.computeReadTime(script(400));
  const nearly = tracker.updateScrollProgress(1990, 2000);
  assert.deepEqual([nearly.percent, nearly.finished], [99, false]);
  assert.equal(tracker.updateScrollProgress(1998.5, 2000).finished, true, 'within 2px of the end counts as done');
});

test('updateScrollProgress hands the same state to onUpdate', () => {
  const seen = [];
  const tracker = new AiVoiceStudioReadingTracker({ win: null, onUpdate: (state) => seen.push(state) });
  const state = tracker.updateScrollProgress(100, 1000);
  assert.deepEqual(seen, [state]);
  assert.equal(tracker.last, state);
});

test('bindScrollListener measures at once, then once per animation frame', () => {
  const win = stubWindow({ scrollHeight: 4000, clientHeight: 1000 });
  const seen = [];
  const tracker = new AiVoiceStudioReadingTracker({ win, onUpdate: (state) => seen.push(state.percent) });
  tracker.bindScrollListener();
  assert.deepEqual(seen, [0]);

  win.scrollY = 750;
  win.emit('scroll');
  win.emit('scroll');
  win.emit('resize');
  assert.equal(win.frames.length, 1, 'three events queue a single frame');
  win.flush();
  assert.deepEqual(seen, [0, 25]);

  win.scrollY = 3000;
  win.emit('scroll');
  win.flush();
  assert.deepEqual(seen, [0, 25, 100]);
});

test('bindScrollListener returns an unbind function and does not stack listeners', () => {
  const win = stubWindow();
  const tracker = new AiVoiceStudioReadingTracker({ win });
  tracker.bindScrollListener();
  const unbind = tracker.bindScrollListener();
  assert.equal(win.listeners.size, 2, 'one scroll and one resize listener');
  unbind();
  assert.equal(win.listeners.size, 0);
  assert.equal(tracker.remeasure, null);
});

test('bindScrollListener without a window is a harmless no-op', () => {
  const tracker = new AiVoiceStudioReadingTracker({ win: null });
  const unbind = tracker.bindScrollListener();
  assert.equal(typeof unbind, 'function');
  assert.doesNotThrow(unbind);
});

test('describeRemaining gives short badge text', () => {
  assert.equal(describeRemaining({ secondsLeft: 0, finished: true }), 'Finished');
  assert.equal(describeRemaining({ secondsLeft: 42, finished: false }), 'Under a minute left');
  assert.equal(describeRemaining({ secondsLeft: 61, finished: false }), '2 min left');
});
