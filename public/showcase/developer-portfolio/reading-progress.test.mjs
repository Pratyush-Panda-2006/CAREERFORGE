import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_WPM, DeveloperPortfolioReadingTracker, countWords } from './reading-progress.js';

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

// Fake scroll target and frame queue so the rAF throttle can be stepped by hand.
function fakeWindow() {
  const listeners = {};
  return {
    listeners,
    addEventListener: (type, fn) => { (listeners[type] ??= new Set()).add(fn); },
    removeEventListener: (type, fn) => listeners[type]?.delete(fn),
    fire: (type) => listeners[type]?.forEach((fn) => fn()),
  };
}

function fakeFrames() {
  const queue = [];
  return { queue, request: (fn) => queue.push(fn), flush: () => queue.splice(0).forEach((fn) => fn()) };
}

describe('DeveloperPortfolioReadingTracker', () => {
  it('counts words across spaces, tabs and new lines', () => {
    assert.equal(countWords('  eBPF\tverifier\n\nnotes  '), 3);
    assert.equal(countWords(''), 0);
    assert.equal(countWords(null), 0);
  });

  it('computeReadTime rounds up to whole minutes, with 1 minute minimum and 0 for empty text', () => {
    const tracker = new DeveloperPortfolioReadingTracker();
    assert.equal(tracker.computeReadTime(words(400), 200), 2);
    assert.equal(tracker.computeReadTime(words(401), 200), 3);
    assert.equal(tracker.computeReadTime(words(12), 200), 1);
    assert.equal(tracker.computeReadTime('   ', 200), 0);
    assert.equal(tracker.words, 0);
    assert.equal(tracker.computeReadTime(words(520), 260), 2);
  });

  it('computeReadTime falls back to the default speed for 0, negative or junk values', () => {
    const tracker = new DeveloperPortfolioReadingTracker();
    const expected = Math.ceil(1000 / DEFAULT_WPM);
    for (const bad of [0, -150, Number.NaN, Infinity, 'fast', undefined]) {
      assert.equal(tracker.computeReadTime(words(1000), bad), expected, `speed ${String(bad)}`);
    }
    tracker.wordsPerMinute = 100;
    assert.equal(tracker.computeReadTime(words(1000)), 10, 'uses the instance speed when none is passed');
  });

  it('updateScrollProgress clamps to 0-100 and handles a page that cannot scroll', () => {
    const tracker = new DeveloperPortfolioReadingTracker();
    assert.equal(tracker.updateScrollProgress(0, 2000), 0);
    assert.equal(tracker.updateScrollProgress(500, 2000), 25);
    assert.equal(tracker.updateScrollProgress(1999, 2000), 100, 'rounds to a whole percent');
    assert.equal(tracker.updateScrollProgress(2400, 2000), 100);
    assert.equal(tracker.updateScrollProgress(-80, 2000), 0, 'overscroll bounce');
    assert.equal(tracker.updateScrollProgress(300, 0), 0, 'nothing to scroll');
    assert.equal(tracker.updateScrollProgress(300, -50), 0);
    assert.equal(tracker.updateScrollProgress(Number.NaN, 2000), 0);
  });

  it('reports remaining minutes with each update and only hits 0 at the end', () => {
    const updates = [];
    const tracker = new DeveloperPortfolioReadingTracker({ onUpdate: (u) => updates.push(u) });
    tracker.computeReadTime(words(1000), 200);
    tracker.updateScrollProgress(0, 1000);
    tracker.updateScrollProgress(500, 1000);
    tracker.updateScrollProgress(990, 1000);
    tracker.updateScrollProgress(1000, 1000);
    assert.deepEqual(updates.map((u) => u.remaining), [5, 3, 1, 0]);
    assert.deepEqual(updates.at(-1), { progress: 100, remaining: 0, total: 5 });

    const empty = new DeveloperPortfolioReadingTracker();
    empty.computeReadTime('', 200);
    assert.equal(empty.remainingMinutes(40), 0);
  });

  it('bindScrollListener reads the position once per frame, not once per scroll event', () => {
    const win = fakeWindow();
    const frames = fakeFrames();
    let reads = 0;
    let top = 0;
    const tracker = new DeveloperPortfolioReadingTracker({
      requestFrame: frames.request,
      getMetrics: () => { reads += 1; return { scrollTop: top, maxScroll: 800 }; },
    });
    tracker.bindScrollListener(win);
    frames.flush();
    assert.equal(reads, 1, 'runs once on bind');

    top = 400;
    for (let i = 0; i < 6; i++) win.fire('scroll');
    win.fire('resize');
    assert.equal(frames.queue.length, 1, 'events in one frame share one callback');
    frames.flush();
    assert.equal(reads, 2);
    assert.equal(tracker.progress, 50);
  });

  it('bindScrollListener returns an unbind function and does not double bind', () => {
    const win = fakeWindow();
    const frames = fakeFrames();
    const tracker = new DeveloperPortfolioReadingTracker({
      requestFrame: frames.request,
      getMetrics: () => ({ scrollTop: 0, maxScroll: 100 }),
    });
    tracker.bindScrollListener(win);
    tracker.bindScrollListener(win);
    assert.equal(win.listeners.scroll.size, 1);
    const unbind = tracker.unbind;
    unbind();
    assert.equal(win.listeners.scroll.size, 0);
    assert.equal(win.listeners.resize.size, 0);
    assert.equal(typeof tracker.bindScrollListener(null), 'function', 'no target is a no-op');
  });
});
