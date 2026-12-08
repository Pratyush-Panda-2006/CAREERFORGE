/**
 * TerraInitia - before/after split comparator (cleared vs restored).
 *
 * The maths (clamping, keyboard steps, pointer position, snapping, viewport
 * presets) lives in exported pure functions so it can be tested with
 * `node --test` without a browser. NonprofitImpactComparator only touches the
 * DOM through the root element it is given.
 */

export const MIN_PERCENT = 0;
export const MAX_PERCENT = 100;
export const DEFAULT_PERCENT = 60;
export const SNAP_POINTS = Object.freeze([25, 50, 75]);
export const SNAP_THRESHOLD = 2;
export const KEY_STEP = 5;
export const KEY_STEP_LARGE = 10;
export const LABELS = Object.freeze({ before: 'cleared', after: 'restored' });

export const VIEWPORT_PRESETS = Object.freeze({
  desktop: Object.freeze({ label: 'Desktop', width: 1100 }),
  tablet: Object.freeze({ label: 'Tablet', width: 760 }),
  mobile: Object.freeze({ label: 'Mobile', width: 390 })
});

export const ORIENTATIONS = Object.freeze(['horizontal', 'vertical']);

/** Clamp to 0-100. Anything that is not a finite number returns the fallback. */
export function clampPercent(value, fallback = DEFAULT_PERCENT) {
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, n));
}

/** Closest snap point within the threshold, or null when none is near. */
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

/** Next snap point above (direction > 0) or below the value; 0 / 100 at the ends. */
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
 * Horizontal: Right / Up add, Left / Down subtract (Left and Right swap in RTL).
 * Vertical: Down / Right add, Up / Left subtract.
 */
export function stepFromKey(key, current, options = {}) {
  const { orientation = 'horizontal', rtl = false, shiftKey = false } = options;
  const value = clampPercent(current);
  const step = shiftKey ? KEY_STEP_LARGE : KEY_STEP;
  const vertical = normalizeOrientation(orientation) === 'vertical';
  const forward = rtl && !vertical ? 'ArrowLeft' : 'ArrowRight';
  const backward = rtl && !vertical ? 'ArrowRight' : 'ArrowLeft';
  const up = vertical ? 'ArrowDown' : 'ArrowUp';
  const down = vertical ? 'ArrowUp' : 'ArrowDown';

  if (key === forward || key === up) return clampPercent(value + step);
  if (key === backward || key === down) return clampPercent(value - step);
  if (key === 'PageUp') return clampPercent(value + KEY_STEP_LARGE);
  if (key === 'PageDown') return clampPercent(value - KEY_STEP_LARGE);
  if (key === 'Home') return MIN_PERCENT;
  if (key === 'End') return MAX_PERCENT;
  return null;
}

/** Pointer position to percent along the active axis (RTL aware, 50 for an empty rect). */
export function percentFromPointer(clientX, clientY, rect, options = {}) {
  const { orientation = 'horizontal', rtl = false } = options;
  if (!rect) return 50;
  if (normalizeOrientation(orientation) === 'vertical') {
    if (!rect.height) return 50;
    return clampPercent(((clientY - rect.top) / rect.height) * 100);
  }
  if (!rect.width) return 50;
  const offset = rtl ? rect.right - clientX : clientX - rect.left;
  return clampPercent((offset / rect.width) * 100);
}

/** Spoken value for aria-valuetext, e.g. "Cleared 40 percent, restored 60 percent". */
export function describeSplit(percent) {
  const p = Math.round(clampPercent(percent));
  const first = LABELS.before.charAt(0).toUpperCase() + LABELS.before.slice(1);
  return `${first} ${p} percent, ${LABELS.after} ${100 - p} percent`;
}

export function readoutText(percent) {
  const p = Math.round(clampPercent(percent));
  return `${p}% ${LABELS.before} / ${100 - p}% ${LABELS.after}`;
}

export function frameWidthFor(preset) {
  const entry = VIEWPORT_PRESETS[preset];
  return entry ? entry.width : VIEWPORT_PRESETS.desktop.width;
}

export class NonprofitImpactComparator {
  /**
   * @param {HTMLElement} root element holding [data-cmp-frame] and [data-cmp-handle]
   * @param {object} [options] { initial, orientation, viewport, rtl, prefersReducedMotion }
   */
  constructor(root, options = {}) {
    this.root = root;
    this.frame = root.querySelector('[data-cmp-frame]');
    this.handle = root.querySelector('[data-cmp-handle]');
    this.readout = root.querySelector('[data-cmp-readout]');
    this.percent = clampPercent(options.initial, DEFAULT_PERCENT);
    this.orientation = normalizeOrientation(options.orientation);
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

  /** Move the divider to the pointer. A vertical split reads clientY instead. */
  handlePointerMove(clientX, clientY = 0, { snap = true } = {}) {
    if (!this.frame) return this.percent;
    const rect = this.frame.getBoundingClientRect();
    const raw = percentFromPointer(clientX, clientY, rect, {
      orientation: this.orientation,
      rtl: this.rtl
    });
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

  bindKeyboardControls() {
    if (!this.handle) return;
    this.on(this.handle, 'keydown', (event) => {
      const next = stepFromKey(event.key, this.percent, {
        orientation: this.orientation,
        rtl: this.rtl,
        shiftKey: event.shiftKey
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
        try { this.frame.setPointerCapture(event.pointerId); } catch (error) { /* pointer already gone */ }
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
        try { this.frame.releasePointerCapture(this.pointerId); } catch (error) { /* already released */ }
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
  }

  destroy() {
    this.listeners.forEach(([target, type, handler, opts]) => target.removeEventListener(type, handler, opts));
    this.listeners = [];
  }

  render() {
    const p = Math.round(this.percent * 10) / 10;
    if (this.root.style && typeof this.root.style.setProperty === 'function') {
      this.root.style.setProperty('--split', `${p}%`);
      this.root.style.setProperty('--frame-width', `${frameWidthFor(this.viewport)}px`);
    }
    if (typeof this.root.setAttribute === 'function') {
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
      this.handle.setAttribute('aria-valuenow', String(Math.round(this.percent)));
      this.handle.setAttribute('aria-valuetext', describeSplit(this.percent));
      this.handle.setAttribute('aria-orientation', this.orientation);
    }
    if (this.readout) this.readout.textContent = readoutText(this.percent);
    if (typeof this.root.querySelectorAll === 'function') {
      this.root.querySelectorAll('[data-cmp-viewport]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-cmp-viewport') === this.viewport));
      });
      this.root.querySelectorAll('[data-cmp-snap]').forEach((button) => {
        button.setAttribute('aria-pressed', String(Number(button.getAttribute('data-cmp-snap')) === Math.round(this.percent)));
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
    const instance = new NonprofitImpactComparator(root, { prefersReducedMotion: reduced });
    instance.bindControls();
    return instance;
  });
}

if (typeof document !== 'undefined') {
  const boot = () => { window.__CMP_INSTANCES__ = initComparators(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
