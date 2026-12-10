/**
 * TERRA-AGRI - floating scroll-to-top button with a circular progress ring.
 *
 * The maths is pure and exported for `node --test`. AgritechPrecisionFarmingScrollTop works with
 * any scroll container (the demo uses a scrollable article viewport) and only
 * touches the DOM when it is given a root element.
 */

export const RING_RADIUS = 22;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
export const DEFAULT_THRESHOLD = 240;

/** Fraction of the content scrolled, 0..1. Nothing to scroll counts as 0. */
export function progressRatio(scrollY, maxScroll) {
  const y = Number(scrollY);
  const max = Number(maxScroll);
  if (!Number.isFinite(y) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(1, Math.max(0, y / max));
}

/** stroke-dashoffset for a ring that is `ratio` full. */
export function dashOffset(ratio, circumference = RING_CIRCUMFERENCE) {
  const r = Math.min(1, Math.max(0, Number(ratio) || 0));
  return Number((circumference * (1 - r)).toFixed(2));
}

export function shouldReveal(scrollY, threshold = DEFAULT_THRESHOLD) {
  return Number(scrollY) > threshold;
}

export class AgritechPrecisionFarmingScrollTop {
  constructor(root = null, options = {}) {
    this.root = root;
    this.threshold = options.threshold ?? DEFAULT_THRESHOLD;
    this.prefersReducedMotion = Boolean(options.prefersReducedMotion);
    this.requestFrame = options.requestFrame
      ?? (typeof requestAnimationFrame === 'function'
        ? (fn) => requestAnimationFrame(fn)
        : (fn) => { fn(); return 0; });
    this.state = { ratio: 0, percent: 0, visible: false, offset: RING_CIRCUMFERENCE };
    this.handlers = [];
    this.framePending = false;
    if (root) {
      this.scroller = options.scroller ?? root.querySelector('[data-stt-scroller]');
      this.button = root.querySelector('[data-stt-button]');
      this.ring = root.querySelector('[data-stt-ring]');
      this.label = root.querySelector('[data-stt-label]');
      this.focusTarget = root.querySelector('[data-stt-top]');
    } else {
      this.scroller = options.scroller ?? null;
    }
  }

  /** Updates the ring and the button's visibility. Returns the new state. */
  updateProgress(scrollY, maxScroll) {
    const ratio = progressRatio(scrollY, maxScroll);
    const percent = Math.round(ratio * 100);
    const visible = shouldReveal(scrollY, this.threshold);
    const offset = dashOffset(ratio);
    this.state = { ratio, percent, visible, offset };
    if (this.ring) this.ring.style.setProperty('stroke-dashoffset', String(offset));
    if (this.label) this.label.textContent = `${percent}%`;
    if (this.button) {
      this.button.setAttribute('data-visible', String(visible));
      this.button.setAttribute('aria-label', `Back to top, ${percent}% read`);
      // A hidden button must not take keyboard focus.
      this.button.setAttribute('tabindex', visible ? '0' : '-1');
      this.button.setAttribute('aria-hidden', String(!visible));
    }
    return { ...this.state };
  }

  /** Scrolls the container back to the top and moves focus to the article start. */
  scrollToTop() {
    if (!this.scroller) return false;
    const behavior = this.prefersReducedMotion ? 'auto' : 'smooth';
    if (typeof this.scroller.scrollTo === 'function') this.scroller.scrollTo({ top: 0, behavior });
    else this.scroller.scrollTop = 0;
    this.focusTarget?.focus?.({ preventScroll: true });
    return true;
  }

  measure() {
    const s = this.scroller;
    if (!s) return this.updateProgress(0, 0);
    return this.updateProgress(s.scrollTop, s.scrollHeight - s.clientHeight);
  }

  on(el, type, handler, opts) {
    if (!el) return;
    el.addEventListener(type, handler, opts);
    this.handlers.push(() => el.removeEventListener(type, handler, opts));
  }

  /** Listens to scroll (one update per animation frame), resize and the button click. */
  bindEvents() {
    const onScroll = () => {
      if (this.framePending) return;
      this.framePending = true;
      this.requestFrame(() => {
        this.framePending = false;
        this.measure();
      });
    };
    this.on(this.scroller, 'scroll', onScroll, { passive: true });
    if (typeof window !== 'undefined') this.on(window, 'resize', onScroll, { passive: true });
    this.on(this.button, 'click', () => this.scrollToTop());
    this.measure();
    return () => this.destroy();
  }

  destroy() {
    this.handlers.splice(0).forEach((off) => off());
  }
}

export function initScrollTop(doc = typeof document === 'undefined' ? null : document) {
  if (!doc) return [];
  const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return Array.from(doc.querySelectorAll('[data-scroll-top]')).map((root) => {
    const widget = new AgritechPrecisionFarmingScrollTop(root, { prefersReducedMotion: reduced });
    widget.bindEvents();
    return widget;
  });
}

if (typeof document !== 'undefined') {
  const boot = () => { window.__STT_INSTANCES__ = initScrollTop(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
