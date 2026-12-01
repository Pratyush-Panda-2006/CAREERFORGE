import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_WPM, DocsPortalReadingTracker, countWords, currentSectionIndex } from './reading-progress.js';

const text = (n) => Array(n).fill('token').join(' ');

function fakeTarget() {
  const handlers = { scroll: new Set(), resize: new Set() };
  return {
    handlers,
    addEventListener: (type, fn) => handlers[type].add(fn),
    removeEventListener: (type, fn) => handlers[type].delete(fn),
    emit: (type) => handlers[type].forEach((fn) => fn()),
  };
}

describe('DocsPortalReadingTracker', () => {
  it('countWords splits on any whitespace and handles empty input', () => {
    assert.equal(countWords('GET /v1/agents/tasks/:id/stream\nAccept:  text/event-stream'), 4);
    assert.equal(countWords(' \n\t '), 0);
    assert.equal(countWords(undefined), 0);
  });

  it('computeReadTime rounds up, never returns 0 for real text, and 0 for none', () => {
    const tracker = new DocsPortalReadingTracker();
    assert.equal(tracker.computeReadTime(text(200), 200), 1);
    assert.equal(tracker.computeReadTime(text(201), 200), 2);
    assert.equal(tracker.computeReadTime(text(3), 200), 1);
    assert.equal(tracker.computeReadTime('', 200), 0);
    assert.equal(tracker.computeReadTime(text(900), 300), 3);
  });

  it('computeReadTime ignores zero, negative and non-numeric speeds', () => {
    const tracker = new DocsPortalReadingTracker();
    for (const speed of [0, -200, 'quick', Number.NaN, Infinity, null]) {
      assert.equal(tracker.computeReadTime(text(1000), speed), Math.ceil(1000 / DEFAULT_WPM), `speed ${String(speed)}`);
    }
  });

  it('updateScrollProgress clamps before the start, past the end and with nothing to scroll', () => {
    const tracker = new DocsPortalReadingTracker();
    assert.equal(tracker.updateScrollProgress(-400, 3000), 0, 'article not reached yet');
    assert.equal(tracker.updateScrollProgress(750, 3000), 25);
    assert.equal(tracker.updateScrollProgress(2990, 3000), 100, 'rounds to a whole percent');
    assert.equal(tracker.updateScrollProgress(3600, 3000), 100, 'footer below the article');
    assert.equal(tracker.updateScrollProgress(100, 0), 0);
    assert.equal(tracker.updateScrollProgress(100, -20), 0);
    assert.equal(tracker.updateScrollProgress('x', 3000), 0);
  });

  it('sends progress and minutes left to onUpdate', () => {
    const seen = [];
    const tracker = new DocsPortalReadingTracker({ onUpdate: (state) => seen.push(state) });
    tracker.computeReadTime(text(800), 200);
    [0, 250, 600, 1000].forEach((top) => tracker.updateScrollProgress(top, 1000));
    assert.deepEqual(seen.map((s) => [s.progress, s.remaining]), [[0, 4], [25, 3], [60, 2], [100, 0]]);
    assert.equal(seen[0].total, 4);
  });

  it('bindScrollListener batches scroll and resize events into one measurement per frame', () => {
    const target = fakeTarget();
    const frames = [];
    let measured = 0;
    const tracker = new DocsPortalReadingTracker({
      requestFrame: (fn) => frames.push(fn),
      getMetrics: () => { measured += 1; return { scrollTop: 300, maxScroll: 1200 }; },
    });
    const unbind = tracker.bindScrollListener(target);
    target.emit('scroll');
    target.emit('resize');
    assert.equal(frames.length, 1, 'the initial run is still pending, so nothing new is queued');
    frames.shift()();
    assert.equal(measured, 1);
    assert.equal(tracker.progress, 25);
    target.emit('scroll');
    assert.equal(frames.length, 1);
    unbind();
    assert.equal(target.handlers.scroll.size + target.handlers.resize.size, 0);
    assert.equal(tracker.unbind, null);
  });

  it('currentSectionIndex picks the last heading above the reading line', () => {
    assert.equal(currentSectionIndex([120, 900, 1800], 80), -1, 'still in the intro');
    assert.equal(currentSectionIndex([-300, 60, 700], 80), 1);
    assert.equal(currentSectionIndex([-2000, -1200, -10], 80), 2);
    assert.equal(currentSectionIndex([], 80), -1);
    assert.equal(currentSectionIndex([Number.NaN, 10], 80), 1);
  });
});
