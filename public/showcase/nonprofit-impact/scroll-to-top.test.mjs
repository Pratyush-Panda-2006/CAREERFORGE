import test from 'node:test';
import assert from 'node:assert/strict';
import { NonprofitImpactScrollTop, computeProgress, DEFAULT_THRESHOLD } from './scroll-to-top.js';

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
  const widget = new NonprofitImpactScrollTop({ ring });
  const ratio = widget.updateProgress(300, 600);
  assert.equal(ratio, 0.5);
  assert.equal(widget.progress, 0.5);
  const circumference = 2 * Math.PI * 18;
  assert.equal(ring.style.strokeDasharray, circumference.toFixed(2));
  assert.equal(ring.style.strokeDashoffset, (circumference / 2).toFixed(2));
});

test('the ring is empty at the top and full at the bottom', () => {
  const ring = fakeRing();
  const widget = new NonprofitImpactScrollTop({ ring });
  const circumference = (2 * Math.PI * 18).toFixed(2);
  widget.updateProgress(0, 600);
  assert.equal(ring.style.strokeDashoffset, circumference);
  widget.updateProgress(600, 600);
  assert.equal(ring.style.strokeDashoffset, '0.00');
});

test('the button only shows once the threshold is reached', () => {
  const button = fakeButton();
  const widget = new NonprofitImpactScrollTop({ button });
  assert.equal(widget.threshold, DEFAULT_THRESHOLD);

  widget.updateProgress(DEFAULT_THRESHOLD - 1, 1000);
  assert.equal(button.classList.contains('is-visible'), false);
  assert.equal(widget.visible, false);

  widget.updateProgress(DEFAULT_THRESHOLD, 1000);
  assert.equal(button.classList.contains('is-visible'), true);
  assert.equal(widget.visible, true);
});

test('a hidden button leaves the tab order and the accessibility tree', () => {
  const button = fakeButton();
  const widget = new NonprofitImpactScrollTop({ button, threshold: 50 });

  widget.updateProgress(10, 1000);
  assert.equal(button.attrs['aria-hidden'], 'true');
  assert.equal(button.attrs.tabindex, '-1');

  widget.updateProgress(200, 1000);
  assert.equal(button.attrs['aria-hidden'], 'false');
  assert.equal(button.attrs.tabindex, '0');
  assert.equal(button.attrs['data-progress'], '20');
});

test('a custom threshold is respected and a bad one falls back to the default', () => {
  assert.equal(new NonprofitImpactScrollTop({ threshold: 300 }).threshold, 300);
  assert.equal(new NonprofitImpactScrollTop({ threshold: 'soon' }).threshold, DEFAULT_THRESHOLD);
});

test('scrollToTop scrolls the viewport to 0 and returns focus to it', () => {
  const viewport = fakeViewport({ scrollTop: 700 });
  const widget = new NonprofitImpactScrollTop({ viewport });
  widget.scrollToTop();
  assert.equal(widget.viewport.scrolledTo.top, 0);
  assert.equal(widget.viewport.scrolledTo.behavior, 'smooth');
  assert.equal(viewport.focused, true);
});

test('updateProgress and scrollToTop work with no elements attached', () => {
  const widget = new NonprofitImpactScrollTop();
  assert.equal(widget.updateProgress(100, 400), 0.25);
  assert.doesNotThrow(() => widget.scrollToTop());
});

test('bindEvents syncs once, reacts to scroll and click, and can be undone', () => {
  const viewport = fakeViewport({ scrollTop: 0, scrollHeight: 1000, clientHeight: 400 });
  const button = fakeButton();
  const ring = fakeRing();
  const widget = new NonprofitImpactScrollTop({ viewport, button, ring, threshold: 100 });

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
  const widget = new NonprofitImpactScrollTop({ viewport, button });
  widget.bindEvents();
  widget.bindEvents();
  assert.equal(viewport.listeners.scroll.length, 1);
  assert.equal(button.listeners.click.length, 1);
});
