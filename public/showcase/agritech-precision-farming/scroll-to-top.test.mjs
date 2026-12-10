import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgritechPrecisionFarmingScrollTop, progressRatio, dashOffset, shouldReveal, RING_CIRCUMFERENCE, DEFAULT_THRESHOLD
} from './scroll-to-top.js';

function fakeEl(extra = {}) {
  const attrs = {};
  const listeners = {};
  const styles = {};
  return {
    attrs, listeners, styles, textContent: '', focused: null,
    style: { setProperty: (k, v) => { styles[k] = v; } },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => attrs[k] ?? null,
    addEventListener: (t, h) => { (listeners[t] ||= []).push(h); },
    removeEventListener: (t, h) => { listeners[t] = (listeners[t] || []).filter((x) => x !== h); },
    focus(opts) { this.focused = opts ?? {}; },
    fire(type) { (listeners[type] || []).forEach((h) => h({})); },
    ...extra
  };
}

function build(options = {}) {
  const scroller = fakeEl({
    scrollTop: 0, scrollHeight: 2000, clientHeight: 500, scrolledTo: null,
    scrollTo(opts) { this.scrolledTo = opts; this.scrollTop = opts.top; }
  });
  const els = {
    '[data-stt-scroller]': scroller,
    '[data-stt-button]': fakeEl(),
    '[data-stt-ring]': fakeEl(),
    '[data-stt-label]': fakeEl(),
    '[data-stt-top]': fakeEl()
  };
  const root = fakeEl({ querySelector: (sel) => els[sel] || null });
  const frames = [];
  const widget = new AgritechPrecisionFarmingScrollTop(root, { requestFrame: (fn) => frames.push(fn), ...options });
  return { root, els, scroller, frames, widget };
}

test('progressRatio clamps to 0..1 and treats no scroll room as 0', () => {
  assert.equal(progressRatio(0, 1000), 0);
  assert.equal(progressRatio(250, 1000), 0.25);
  assert.equal(progressRatio(5000, 1000), 1);
  assert.equal(progressRatio(-20, 1000), 0);
  assert.equal(progressRatio(100, 0), 0);
  assert.equal(progressRatio('x', 100), 0);
});

test('dashOffset empties and fills the ring', () => {
  assert.equal(dashOffset(0), Number(RING_CIRCUMFERENCE.toFixed(2)));
  assert.equal(dashOffset(1), 0);
  assert.equal(dashOffset(0.5), Number((RING_CIRCUMFERENCE / 2).toFixed(2)));
  assert.equal(dashOffset(7), 0);
  assert.equal(dashOffset(NaN), Number(RING_CIRCUMFERENCE.toFixed(2)));
});

test('shouldReveal uses a strict threshold', () => {
  assert.equal(shouldReveal(DEFAULT_THRESHOLD), false);
  assert.equal(shouldReveal(DEFAULT_THRESHOLD + 1), true);
  assert.equal(shouldReveal(50, 40), true);
});

test('updateProgress returns state without a DOM', () => {
  const widget = new AgritechPrecisionFarmingScrollTop(null, { threshold: 100 });
  assert.deepEqual(widget.updateProgress(50, 200), {
    ratio: 0.25, percent: 25, visible: false, offset: dashOffset(0.25)
  });
  assert.equal(widget.updateProgress(150, 200).visible, true);
  assert.equal(widget.scrollToTop(), false, 'nothing to scroll without a scroller');
});

test('updateProgress drives the ring, label and button state', () => {
  const { els, widget } = build();
  widget.updateProgress(750, 1500);
  assert.equal(els['[data-stt-ring]'].styles['stroke-dashoffset'], String(dashOffset(0.5)));
  assert.equal(els['[data-stt-label]'].textContent, '50%');
  const button = els['[data-stt-button]'];
  assert.equal(button.attrs['data-visible'], 'true');
  assert.equal(button.attrs.tabindex, '0');
  assert.equal(button.attrs['aria-hidden'], 'false');
  assert.equal(button.attrs['aria-label'], 'Back to top, 50% read');
  widget.updateProgress(10, 1500);
  assert.equal(button.attrs['data-visible'], 'false');
  assert.equal(button.attrs.tabindex, '-1', 'hidden button leaves the tab order');
});

test('scrollToTop scrolls smoothly and moves focus to the article start', () => {
  const { els, scroller, widget } = build();
  scroller.scrollTop = 900;
  assert.equal(widget.scrollToTop(), true);
  assert.deepEqual(scroller.scrolledTo, { top: 0, behavior: 'smooth' });
  assert.deepEqual(els['[data-stt-top]'].focused, { preventScroll: true });
});

test('reduced motion jumps instead of animating', () => {
  const { scroller, widget } = build({ prefersReducedMotion: true });
  widget.scrollToTop();
  assert.equal(scroller.scrolledTo.behavior, 'auto');
});

test('bindEvents measures once per frame and wires the button', () => {
  const { els, scroller, frames, widget } = build();
  widget.bindEvents();
  assert.equal(els['[data-stt-label]'].textContent, '0%', 'measured on bind');
  scroller.scrollTop = 1500;
  scroller.fire('scroll');
  scroller.fire('scroll');
  assert.equal(frames.length, 1, 'scroll events are batched into one frame');
  frames.shift()();
  assert.equal(els['[data-stt-label]'].textContent, '100%');
  els['[data-stt-button]'].fire('click');
  assert.equal(scroller.scrollTop, 0);
  widget.destroy();
  assert.equal(scroller.listeners.scroll.length, 0);
  assert.equal(els['[data-stt-button]'].listeners.click.length, 0);
});
