/**
 * FREIGHT-FLOW - before/after comparator.
 *
 * Pure helpers (clamp, key step maths, pointer maths, snapping, ARIA text) are
 * exported so they run under `node --test` without a browser. SupplyChainLogisticsComparator
 * only touches the DOM when it is constructed with a root element.
 */

export const MIN_PERCENT = 0;
export const MAX_PERCENT = 100;
export const SNAP_POINTS = Object.freeze([25, 50, 75]);
export const SNAP_THRESHOLD = 3;
export const KEY_STEP = 4;
export const KEY_STEP_LARGE = 12;
export const DEFAULT_PERCENT = 40;
export const DEFAULT_ORIENTATION = 'horizontal';
export const LABELS = Object.freeze({"before":"Sheet","after":"Map"});

export const VIEWPORT_PRESETS = Object.freeze({
  desktop: Object.freeze({ label: 'Desktop', width: 1100 }),
  tablet: Object.freeze({ label: 'Tablet', width: 820 }),
  mobile: Object.freeze({ label: 'Phone', width: 400 })
});

export const ORIENTATIONS = Object.freeze(['horizontal', 'vertical']);

/** Clamp to 0-100; anything that is not a finite number returns the fallback. */
export function clampPercent(value, fallback = DEFAULT_PERCENT) {
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, n));
}

/** Closest snap point within the threshold, or null. */
export function nearestSnap(value, points = SNAP_POINTS, threshold = SNAP_THRESHOLD) {
  let best = null;
  let bestDistance = Infinity;
  for (const point of points) {
    const distance = Math.abs(point - value);
    if (distance <= threshold && distance < bestDistance) {
      best = point;
      bestDistance = distance;
    }
  }
  return best;
}

/** Next snap point above (direction 1) or below (-1); the edges when none is left. */
export function stepSnap(value, direction, points = SNAP_POINTS) {
  const sorted = [...points].sort((a, b) => a - b);
  if (direction > 0) {
    const next = sorted.find((p) => p > value + 0.001);
    return next === undefined ? MAX_PERCENT : next;
  }
  const lower = sorted.filter((p) => p < value - 0.001);
  return lower.length ? lower[lower.length - 1] : MIN_PERCENT;
}

export function normalizeOrientation(value) {
  return value === 'vertical' ? 'vertical' : 'horizontal';
}

export function isRtl(root) {
  if (!root || typeof root.closest !== 'function') return false;
  const holder = root.closest('[dir]');
  return Boolean(holder) && holder.getAttribute('dir') === 'rtl';
}

/**
 * Keyboard maths. Returns the new percent, or null for keys the slider ignores.
 * Horizontal: Right/Up add, Left/Down subtract (Left/Right swap in RTL).
 * Vertical: Down/Right add, Up/Left subtract.
 */
export function stepFromKey(key, current, options = {}) {
  const { orientation = DEFAULT_ORIENTATION, rtl = false, shiftKey = false } = options;
  const value = clampPercent(current);
  const step = shiftKey ? KEY_STEP_LARGE : KEY_STEP;
  const vertical = normalizeOrientation(orientation) === 'vertical';
  const forward = rtl && !vertical ? 'ArrowLeft' : 'ArrowRight';
  const backward = rtl && !vertical ? 'ArrowRight' : 'ArrowLeft';
  const grow = vertical ? 'ArrowDown' : 'ArrowUp';
  const shrink = vertical ? 'ArrowUp' : 'ArrowDown';

  if (key === forward || key === grow) return clampPercent(value + step);
  if (key === backward || key === shrink) return clampPercent(value - step);
  if (key === 'PageUp') return clampPercent(value + KEY_STEP_LARGE);
  if (key === 'PageDown') return clampPercent(value - KEY_STEP_LARGE);
  if (key === 'Home') return MIN_PERCENT;
  if (key === 'End') return MAX_PERCENT;
  return null;
}

/** Pointer position to percent along the active axis. Zero-size rects give 50. */
export function percentFromPointer(clientX, clientY, rect, options = {}) {
  const { orientation = DEFAULT_ORIENTATION, rtl = false } = options;
  if (!rect) return 50;
  if (normalizeOrientation(orientation) === 'vertical') {
    if (!rect.height) return 50;
    return clampPercent(((clientY - rect.top) / rect.height) * 100, 50);
  }
  if (!rect.width) return 50;
  const offset = rtl ? rect.right - clientX : clientX - rect.left;
  return clampPercent((offset / rect.width) * 100, 50);
}

/** Text for aria-valuetext, built from the project's two view names. */
export function describeSplit(percent, labels = LABELS) {
  const p = Math.round(clampPercent(percent));
  return `${labels.before} view ${p} percent, ${labels.after} view ${100 - p} percent`;
}

export function readoutText(percent, labels = LABELS) {
  const p = Math.round(clampPercent(percent));
  return `${labels.before} ${p}% | ${labels.after} ${100 - p}%`;
}

export function frameWidthFor(preset) {
  const entry = VIEWPORT_PRESETS[preset];
  return entry ? entry.width : VIEWPORT_PRESETS.desktop.width;
}

export class SupplyChainLogisticsComparator {
  /**
   * @param {HTMLElement} root element holding [data-cmp-frame] and [data-cmp-handle]
   * @param {object} [options] { initial, orientation, viewport, rtl, prefersReducedMotion, labels }
   */
  constructor(root, options = {}) {
    this.root = root;
    this.frame = root.querySelector('[data-cmp-frame]');
    this.handle = root.querySelector('[data-cmp-handle]');
    this.readout = root.querySelector('[data-cmp-readout]');
    this.labels = options.labels || LABELS;
    this.initial = clampPercent(options.initial, DEFAULT_PERCENT);
    this.percent = this.initial;
    this.orientation = normalizeOrientation(options.orientation || DEFAULT_ORIENTATION);
    this.viewport = VIEWPORT_PRESETS[options.viewport] ? options.viewport : 'desktop';
    this.rtl = options.rtl !== undefined ? Boolean(options.rtl) : isRtl(root);
    this.reducedMotion = Boolean(options.prefersReducedMotion);
    this.dragging = false;
    this.pointerId = null;
    this.listeners = [];
    this.render();
  }

  on(target, type, handler, opts) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler, opts);
    this.listeners.push([target, type, handler, opts]);
  }

  setSplitPercent(pct, { snap = false } = {}) {
    let next = clampPercent(pct, this.percent);
    if (snap) {
      const hit = nearestSnap(next);
      if (hit !== null) next = hit;
    }
    this.percent = next;
    this.render();
    return this.percent;
  }

  /** Move the divider to the pointer; vertical orientation reads clientY. */
  handlePointerMove(clientX, clientY = 0, { snap = true } = {}) {
    if (!this.frame) return this.percent;
    const rect = this.frame.getBoundingClientRect();
    const raw = percentFromPointer(clientX, clientY, rect, { orientation: this.orientation, rtl: this.rtl });
    return this.setSplitPercent(raw, { snap });
  }

  setOrientation(value) {
    this.orientation = normalizeOrientation(value);
    this.render();
    return this.orientation;
  }

  toggleOrientation() {
    return this.setOrientation(this.orientation === 'horizontal' ? 'vertical' : 'horizontal');
  }

  setViewport(name) {
    if (!VIEWPORT_PRESETS[name]) return this.viewport;
    this.viewport = name;
    this.render();
    return this.viewport;
  }

  snapTo(point) {
    return this.setSplitPercent(point);
  }

  reset() {
    this.percent = this.initial;
    this.render();
    return this.percent;
  }

  bindKeyboardControls() {
    if (!this.handle) return;
    this.on(this.handle, 'keydown', (event) => {
      const next = stepFromKey(event.key, this.percent, {
        orientation: this.orientation, rtl: this.rtl, shiftKey: event.shiftKey
      });
      if (next === null) return;
      event.preventDefault();
      this.setSplitPercent(next);
    });
  }

  bindPointerControls() {
    if (!this.frame) return;
    const start = (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      this.dragging = true;
      this.pointerId = event.pointerId;
      if (typeof this.frame.setPointerCapture === 'function' && event.pointerId !== undefined) {
        try { this.frame.setPointerCapture(event.pointerId); } catch (error) { /* ignored */ }
      }
      if (this.handle && typeof this.handle.focus === 'function') this.handle.focus({ preventScroll: true });
      this.handlePointerMove(event.clientX, event.clientY, { snap: !event.shiftKey });
      if (typeof event.preventDefault === 'function') event.preventDefault();
    };
    const move = (event) => {
      if (!this.dragging) return;
      this.handlePointerMove(event.clientX, event.clientY, { snap: !event.shiftKey });
    };
    const end = () => {
      if (!this.dragging) return;
      this.dragging = false;
      if (typeof this.frame.releasePointerCapture === 'function' && this.pointerId !== null) {
        try { this.frame.releasePointerCapture(this.pointerId); } catch (error) { /* ignored */ }
      }
      this.pointerId = null;
      this.render();
    };
    this.on(this.frame, 'pointerdown', start);
    this.on(this.frame, 'pointermove', move);
    this.on(this.frame, 'pointerup', end);
    this.on(this.frame, 'pointercancel', end);
    this.on(this.frame, 'lostpointercapture', end);
  }

  bindControls() {
    this.bindKeyboardControls();
    this.bindPointerControls();
    const find = (selector) => (typeof this.root.querySelectorAll === 'function'
      ? Array.from(this.root.querySelectorAll(selector)) : []);
    find('[data-cmp-snap]').forEach((button) => {
      this.on(button, 'click', () => this.snapTo(Number(button.getAttribute('data-cmp-snap'))));
    });
    find('[data-cmp-viewport]').forEach((button) => {
      this.on(button, 'click', () => this.setViewport(button.getAttribute('data-cmp-viewport')));
    });
    find('[data-cmp-orientation]').forEach((button) => {
      this.on(button, 'click', () => this.toggleOrientation());
    });
    find('[data-cmp-reset]').forEach((button) => {
      this.on(button, 'click', () => this.reset());
    });
  }

  destroy() {
    this.listeners.forEach(([target, type, handler, opts]) => target.removeEventListener(type, handler, opts));
    this.listeners = [];
  }

  render() {
    const p = Math.round(this.percent * 10) / 10;
    const whole = Math.round(this.percent);
    if (this.root && this.root.style && typeof this.root.style.setProperty === 'function') {
      this.root.style.setProperty('--split', `${p}%`);
      this.root.style.setProperty('--frame-width', `${frameWidthFor(this.viewport)}px`);
    }
    if (this.root && typeof this.root.setAttribute === 'function') {
      this.root.setAttribute('data-orientation', this.orientation);
      this.root.setAttribute('data-viewport', this.viewport);
      this.root.setAttribute('data-dir', this.rtl ? 'rtl' : 'ltr');
      this.root.setAttribute('data-dragging', this.dragging ? 'true' : 'false');
      this.root.setAttribute('data-reduced-motion', this.reducedMotion ? 'true' : 'false');
    }
    if (this.handle && typeof this.handle.setAttribute === 'function') {
      this.handle.setAttribute('role', 'slider');
      this.handle.setAttribute('aria-valuemin', String(MIN_PERCENT));
      this.handle.setAttribute('aria-valuemax', String(MAX_PERCENT));
      this.handle.setAttribute('aria-valuenow', String(whole));
      this.handle.setAttribute('aria-valuetext', describeSplit(this.percent, this.labels));
      this.handle.setAttribute('aria-orientation', this.orientation);
    }
    if (this.readout) this.readout.textContent = readoutText(this.percent, this.labels);
    if (this.root && typeof this.root.querySelectorAll === 'function') {
      this.root.querySelectorAll('[data-cmp-viewport]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-cmp-viewport') === this.viewport));
      });
      this.root.querySelectorAll('[data-cmp-snap]').forEach((button) => {
        button.setAttribute('aria-pressed', String(Number(button.getAttribute('data-cmp-snap')) === whole));
      });
      this.root.querySelectorAll('[data-cmp-orientation]').forEach((button) => {
        button.setAttribute('aria-pressed', String(this.orientation === 'vertical'));
      });
    }
  }
}

export function initComparators(doc = typeof document === 'undefined' ? null : document) {
  if (!doc) return [];
  const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return Array.from(doc.querySelectorAll('[data-comparator]')).map((root) => {
    const instance = new SupplyChainLogisticsComparator(root, {
      initial: root.getAttribute('data-initial') ?? undefined,
      orientation: root.getAttribute('data-start-orientation') || undefined,
      prefersReducedMotion: reduced
    });
    instance.bindControls();
    return instance;
  });
}

if (typeof document !== 'undefined') {
  const boot = () => { window.__SCL_COMPARATORS__ = initComparators(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
