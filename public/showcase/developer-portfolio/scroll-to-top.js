export const DEFAULT_THRESHOLD = 120;
export const RING_RADIUS = 18;

/**
 * Turn a scroll position into a 0..1 ratio.
 * Anything that is not a finite number, or a page that cannot scroll, counts as 0.
 */
export function computeProgress(scrollY, maxScroll) {
  const y = Number(scrollY);
  const max = Number(maxScroll);
  if (!Number.isFinite(y) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(1, Math.max(0, y / max));
}

export class DeveloperPortfolioScrollTop {
  constructor({ viewport = null, button = null, ring = null, threshold = DEFAULT_THRESHOLD, radius = RING_RADIUS } = {}) {
    this.viewport = viewport;
    this.button = button;
    this.ring = ring;
    this.threshold = Number.isFinite(Number(threshold)) ? Number(threshold) : DEFAULT_THRESHOLD;
    this.circumference = 2 * Math.PI * radius;
    this.progress = 0;
    this.visible = false;
    this.unbind = null;
  }

  updateProgress(scrollY, maxScroll) {
    const ratio = computeProgress(scrollY, maxScroll);
    this.progress = ratio;

    if (this.ring) {
      this.ring.style.strokeDasharray = this.circumference.toFixed(2);
      this.ring.style.strokeDashoffset = (this.circumference * (1 - ratio)).toFixed(2);
    }

    const shouldShow = Number(scrollY) >= this.threshold;
    this.visible = shouldShow;
    if (this.button) {
      this.button.classList.toggle('is-visible', shouldShow);
      // A hidden button must leave the tab order and the accessibility tree.
      this.button.setAttribute('aria-hidden', String(!shouldShow));
      this.button.setAttribute('tabindex', shouldShow ? '0' : '-1');
      this.button.setAttribute('data-progress', String(Math.round(ratio * 100)));
    }
    return ratio;
  }

  prefersReducedMotion() {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  scrollToTop() {
    const behavior = this.prefersReducedMotion() ? 'auto' : 'smooth';
    if (this.viewport && typeof this.viewport.scrollTo === 'function') {
      this.viewport.scrollTo({ top: 0, behavior });
      // Keep keyboard users at the top of the content instead of on a button that is about to hide.
      if (typeof this.viewport.focus === 'function') this.viewport.focus({ preventScroll: true });
    } else if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior });
    }
  }

  readPosition() {
    const el = this.viewport;
    if (!el) return { scrollY: 0, maxScroll: 0 };
    return { scrollY: el.scrollTop, maxScroll: el.scrollHeight - el.clientHeight };
  }

  bindEvents() {
    if (this.unbind) this.unbind();

    let frame = null;
    const refresh = () => {
      frame = null;
      const { scrollY, maxScroll } = this.readPosition();
      this.updateProgress(scrollY, maxScroll);
    };
    const onScroll = () => {
      if (typeof requestAnimationFrame !== 'function') return refresh();
      if (frame === null) frame = requestAnimationFrame(refresh);
    };
    const onClick = () => this.scrollToTop();

    if (this.viewport) this.viewport.addEventListener('scroll', onScroll, { passive: true });
    if (this.button) this.button.addEventListener('click', onClick);
    refresh();

    this.unbind = () => {
      if (frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      if (this.viewport) this.viewport.removeEventListener('scroll', onScroll);
      if (this.button) this.button.removeEventListener('click', onClick);
      this.unbind = null;
    };
    return this.unbind;
  }
}

if (typeof document !== 'undefined') {
  const widget = new DeveloperPortfolioScrollTop({
    viewport: document.getElementById('dpst-viewport'),
    button: document.getElementById('dpst-fab'),
    ring: document.getElementById('dpst-ring')
  });
  widget.bindEvents();
}
