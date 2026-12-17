import test from 'node:test';
import assert from 'node:assert/strict';
import { DeveloperPortfolioScrollTop, computeProgress, DEFAULT_THRESHOLD, RING_RADIUS } from './scroll-to-top.js';

function fakeButton() {
  const attrs = {};
  const classes = new Set();
  const listeners = {};
  return {
    attrs,
    classes,
    listeners,
    classList: {
      toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); },
      contains: (name) => classes.has(name)
    },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    removeEventListener: (type, fn) => { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); }
  };
}

function fakeViewport({ scrollTop = 0, scrollHeight = 1000, clientHeight = 400 } = {}) {
  const listeners = {};
  return {
    scrollTop, scrollHeight, clientHeight,
    listeners,
    scrolledTo: null,
    focused: false,
    scrollTo(opts) { this.scrolledTo = opts; },
    focus() { this.focused = true; },
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    removeEventListener: (type, fn) => { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); }
  };
}

function fakeRing() {
  return { style: {} };
}

// Run a callback with a stand-in `window`, then put things back the way they were.
function withWindow(win, fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const previous = globalThis.window;
  globalThis.window = win;
  try {
    return fn();
  } finally {
    if (had) globalThis.window = previous;
    else delete globalThis.window;
  }
}

test('computeProgress clamps to the 0..1 range', () => {
  assert.equal(computeProgress(0, 600), 0);
  assert.equal(computeProgress(300, 600), 0.5);
  assert.equal(computeProgress(600, 600), 1);
  assert.equal(computeProgress(900, 600), 1);
  assert.equal(computeProgress(-50, 600), 0);
});

test('computeProgress treats pages that cannot scroll and bad input as zero', () => {
  assert.equal(computeProgress(100, 0), 0);
  assert.equal(computeProgress(100, -20), 0);
  assert.equal(computeProgress(NaN, 600), 0);
  assert.equal(computeProgress(100, Infinity), 0);
  assert.equal(computeProgress('abc', 600), 0);
});

test('updateProgress returns the ratio and fills the ring', () => {
  const ring = fakeRing();
  const widget = new DeveloperPortfolioScrollTop({ ring });
  const ratio = widget.updateProgress(300, 600);
  assert.equal(ratio, 0.5);
  assert.equal(widget.progress, 0.5);
  const circumference = 2 * Math.PI * RING_RADIUS;
  assert.equal(ring.style.strokeDasharray, circumference.toFixed(2));
  assert.equal(ring.style.strokeDashoffset, (circumference / 2).toFixed(2));
});

test('the ring is empty at the top and full at the bottom', () => {
  const ring = fakeRing();
  const widget = new DeveloperPortfolioScrollTop({ ring });
  const circumference = (2 * Math.PI * RING_RADIUS).toFixed(2);
  widget.updateProgress(0, 600);
  assert.equal(ring.style.strokeDashoffset, circumference);
  widget.updateProgress(600, 600);
  assert.equal(ring.style.strokeDashoffset, '0.00');
});

test('the button only shows once the threshold is reached', () => {
  const button = fakeButton();
  const widget = new DeveloperPortfolioScrollTop({ button });
  assert.equal(widget.threshold, DEFAULT_THRESHOLD);

  widget.updateProgress(DEFAULT_THRESHOLD - 1, 1000);
  assert.equal(button.classList.contains('is-visible'), false);
  assert.equal(widget.visible, false);

  widget.updateProgress(DEFAULT_THRESHOLD, 1000);
  assert.equal(button.classList.contains('is-visible'), true);
  assert.equal(widget.visible, true);
});

test('the button hides again when the reader scrolls back up', () => {
  const button = fakeButton();
  const widget = new DeveloperPortfolioScrollTop({ button, threshold: 100 });
  widget.updateProgress(500, 1000);
  assert.equal(button.classList.contains('is-visible'), true);
  widget.updateProgress(20, 1000);
  assert.equal(button.classList.contains('is-visible'), false);
  assert.equal(button.attrs['aria-hidden'], 'true');
});

test('a hidden button leaves the tab order and the accessibility tree', () => {
  const button = fakeButton();
  const widget = new DeveloperPortfolioScrollTop({ button, threshold: 50 });

  widget.updateProgress(10, 1000);
  assert.equal(button.attrs['aria-hidden'], 'true');
  assert.equal(button.attrs.tabindex, '-1');

  widget.updateProgress(200, 1000);
  assert.equal(button.attrs['aria-hidden'], 'false');
  assert.equal(button.attrs.tabindex, '0');
  assert.equal(button.attrs['data-progress'], '20');
});

test('a custom threshold is respected and a bad one falls back to the default', () => {
  assert.equal(new DeveloperPortfolioScrollTop({ threshold: 300 }).threshold, 300);
  assert.equal(new DeveloperPortfolioScrollTop({ threshold: 'soon' }).threshold, DEFAULT_THRESHOLD);
});

test('scrollToTop scrolls the viewport to 0 smoothly and returns focus to it', () => {
  const viewport = fakeViewport({ scrollTop: 700 });
  const widget = new DeveloperPortfolioScrollTop({ viewport });
  widget.scrollToTop();
  assert.equal(widget.viewport.scrolledTo.top, 0);
  assert.equal(widget.viewport.scrolledTo.behavior, 'smooth');
  assert.equal(viewport.focused, true);
});

test('scrollToTop jumps instantly when the reader prefers reduced motion', () => {
  const viewport = fakeViewport({ scrollTop: 700 });
  const widget = new DeveloperPortfolioScrollTop({ viewport });
  withWindow({ matchMedia: () => ({ matches: true }) }, () => widget.scrollToTop());
  assert.equal(viewport.scrolledTo.top, 0);
  assert.equal(viewport.scrolledTo.behavior, 'auto');
});

test('without a viewport, scrollToTop scrolls the window instead', () => {
  const calls = [];
  const widget = new DeveloperPortfolioScrollTop();
  withWindow({ scrollTo: (opts) => calls.push(opts) }, () => widget.scrollToTop());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].top, 0);
  assert.equal(calls[0].behavior, 'smooth');
});

test('updateProgress and scrollToTop work with no elements attached', () => {
  const widget = new DeveloperPortfolioScrollTop();
  assert.equal(widget.updateProgress(100, 400), 0.25);
  assert.doesNotThrow(() => widget.scrollToTop());
});

test('bindEvents syncs once, reacts to scroll and click, and can be undone', () => {
  const viewport = fakeViewport({ scrollTop: 0, scrollHeight: 1000, clientHeight: 400 });
  const button = fakeButton();
  const ring = fakeRing();
  const widget = new DeveloperPortfolioScrollTop({ viewport, button, ring, threshold: 100 });

  const unbind = widget.bindEvents();
  assert.equal(widget.progress, 0);
  assert.equal(button.classList.contains('is-visible'), false);
  assert.equal(viewport.listeners.scroll.length, 1);
  assert.equal(button.listeners.click.length, 1);

  viewport.scrollTop = 300;
  viewport.listeners.scroll[0]();
  assert.equal(widget.progress, 0.5);
  assert.equal(button.classList.contains('is-visible'), true);

  button.listeners.click[0]();
  assert.equal(viewport.scrolledTo.top, 0);

  unbind();
  assert.equal(viewport.listeners.scroll.length, 0);
  assert.equal(button.listeners.click.length, 0);
});

test('calling bindEvents twice does not stack listeners', () => {
  const viewport = fakeViewport();
  const button = fakeButton();
  const widget = new DeveloperPortfolioScrollTop({ viewport, button });
  widget.bindEvents();
  widget.bindEvents();
  assert.equal(viewport.listeners.scroll.length, 1);
  assert.equal(button.listeners.click.length, 1);
});
