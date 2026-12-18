/* Legal Smart Contracts - before/after split comparator (original clause draft vs redlined amendment)
 *
 * The maths (clamp, snapping, keyboard stepping, viewport presets, pointer
 * mapping) lives in pure exported functions so it can be tested with
 * `node --test` without a DOM. `LegalSmartContractsComparator` wires those
 * functions to the markup in image-comparator.html.
 */

export const SPLIT_MIN = 0;
export const SPLIT_MAX = 100;
export const SNAP_POINTS = Object.freeze([0, 25, 50, 75, 100]);
export const SNAP_THRESHOLD = 2;
export const KEY_STEP = 1;
export const KEY_STEP_LARGE = 10;

export const VIEWPORT_PRESETS = Object.freeze({
  mobile: { label: 'Mobile', width: 390 },
  tablet: { label: 'Tablet', width: 768 },
  desktop: { label: 'Desktop', width: null }
});

export const ORIENTATIONS = Object.freeze(['horizontal', 'vertical']);

/** Clamp to 0-100. Non-numeric input falls back to `fallback`. */
export function clampPercent(value, fallback = 50) {
  const n = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, n));
}

/** Snap to the nearest point when within `threshold` percent, otherwise return the value unchanged. */
export function snapToNearest(pct, points = SNAP_POINTS, threshold = SNAP_THRESHOLD) {
  const value = clampPercent(pct);
  let best = null;
  let bestDist = Infinity;
  for (const p of points) {
    const d = Math.abs(p - value);
    if (d < bestDist) {
      best = p;
      bestDist = d;
    }
  }
  return best !== null && bestDist <= threshold ? best : value;
}

export function normalizeOrientation(value) {
  return value === 'vertical' ? 'vertical' : 'horizontal';
}

/** Map a pointer coordinate to a percentage of the stage. Returns null when the stage has no size. */
export function pointerToPercent(position, start, size) {
  if (!Number.isFinite(position) || !Number.isFinite(start) || !Number.isFinite(size) || size <= 0) {
    return null;
  }
  return clampPercent(((position - start) / size) * 100);
}

/**
 * Resolve a keyboard event key to the next split value, or null if the key is not handled.
 * Horizontal: Right/Up increase, Left/Down decrease.
 * Vertical (divider is a horizontal line): Down/Right increase, Up/Left decrease, so the arrow
 * always matches the direction the divider visibly moves.
 */
export function keyboardTarget(key, current, { orientation = 'horizontal', step = KEY_STEP, largeStep = KEY_STEP_LARGE } = {}) {
  const value = clampPercent(current);
  const vertical = normalizeOrientation(orientation) === 'vertical';
  const inc = vertical ? ['ArrowDown', 'ArrowRight'] : ['ArrowRight', 'ArrowUp'];
  const dec = vertical ? ['ArrowUp', 'ArrowLeft'] : ['ArrowLeft', 'ArrowDown'];
  if (inc.includes(key)) return clampPercent(value + step);
  if (dec.includes(key)) return clampPercent(value - step);
  if (key === 'PageUp') return clampPercent(value + largeStep);
  if (key === 'PageDown') return clampPercent(value - largeStep);
  if (key === 'Home') return SPLIT_MIN;
  if (key === 'End') return SPLIT_MAX;
  return null;
}

/** Count how many amendment markers (positions in percent of the stage) sit on the redline side of the divider. */
export function countRevealed(positions, split) {
  if (!Array.isArray(positions)) return 0;
  const s = clampPercent(split);
  return positions.filter((p) => Number.isFinite(p) && p > s).length;
}

export function resolveViewport(name) {
  return Object.prototype.hasOwnProperty.call(VIEWPORT_PRESETS, name)
    ? { name, ...VIEWPORT_PRESETS[name] }
    : { name: 'desktop', ...VIEWPORT_PRESETS.desktop };
}

/** Human-readable aria-valuetext, e.g. "Original draft 62%, redlined amendment 38%". */
export function describeSplit(pct, orientation = 'horizontal') {
  const v = Math.round(clampPercent(pct));
  const before = orientation === 'vertical' ? 'above the divider' : 'left of the divider';
  return `Original draft ${v}% (${before}), redlined amendment ${100 - v}%`;
}

export class LegalSmartContractsComparator {
  /**
   * @param {object} elements { stage, before, handle, readout?, frame?, snapToggle?, root? } (DOM nodes or compatible stubs)
   * @param {object} options  { initial, snap, orientation, viewport, step, largeStep, points }
   */
  constructor(elements = {}, options = {}) {
    this.el = elements;
    this.points = options.points || SNAP_POINTS;
    this.step = options.step ?? KEY_STEP;
    this.largeStep = options.largeStep ?? KEY_STEP_LARGE;
    this.snapEnabled = options.snap !== false;
    this.orientation = normalizeOrientation(options.orientation);
    this.viewport = resolveViewport(options.viewport || 'desktop');
    this.percent = clampPercent(options.initial, 50);
    this.dragging = false;
    this.markers = { horizontal: [], vertical: [] };
    this.listeners = [];
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.render();
  }

  setSplitPercent(pct, { snap = false } = {}) {
    let next = clampPercent(pct, this.percent);
    if (snap && this.snapEnabled) next = snapToNearest(next, this.points);
    this.percent = next;
    this.render();
    if (this.onChange) this.onChange(next);
    return next;
  }

  /** Provide marker centres as percentages of the stage: { horizontal: [x...], vertical: [y...] }. */
  setMarkers(markers) {
    this.markers = {
      horizontal: Array.isArray(markers && markers.horizontal) ? markers.horizontal : [],
      vertical: Array.isArray(markers && markers.vertical) ? markers.vertical : []
    };
    this.render();
  }

  revealedCount() {
    return countRevealed(this.markers[this.orientation], this.percent);
  }

  setOrientation(value) {
    this.orientation = normalizeOrientation(value);
    this.render();
    return this.orientation;
  }

  setViewport(name) {
    this.viewport = resolveViewport(name);
    this.render();
    return this.viewport;
  }

  /** Pointer position -> split. Uses clientX (horizontal) or clientY (vertical). */
  handlePointerMove(clientX, clientY) {
    const stage = this.el.stage;
    if (!stage || typeof stage.getBoundingClientRect !== 'function') return null;
    const rect = stage.getBoundingClientRect();
    const vertical = this.orientation === 'vertical';
    const pct = vertical
      ? pointerToPercent(clientY, rect.top, rect.height)
      : pointerToPercent(clientX, rect.left, rect.width);
    if (pct === null) return null;
    return this.setSplitPercent(pct);
  }

  handleKey(event) {
    const next = keyboardTarget(event.key, this.percent, {
      orientation: this.orientation,
      step: this.step,
      largeStep: this.largeStep
    });
    if (next === null) return false;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    this.setSplitPercent(next);
    return true;
  }

  bindKeyboardControls() {
    const handle = this.el.handle;
    if (!handle) return;
    this.listen(handle, 'keydown', (event) => this.handleKey(event));
  }

  bindPointerControls() {
    const stage = this.el.stage;
    if (!stage) return;
    const move = (event) => {
      if (this.dragging) this.handlePointerMove(event.clientX, event.clientY);
    };
    this.listen(stage, 'pointerdown', (event) => {
      if (event.button !== undefined && event.button > 0) return;
      this.dragging = true;
      if (typeof stage.setPointerCapture === 'function' && event.pointerId !== undefined) {
        try { stage.setPointerCapture(event.pointerId); } catch (err) { /* synthetic pointer */ }
      }
      this.setDragging(true);
      this.handlePointerMove(event.clientX, event.clientY);
      if (this.el.handle && typeof this.el.handle.focus === 'function') this.el.handle.focus({ preventScroll: true });
    });
    this.listen(stage, 'pointermove', move);
    const end = (event) => {
      if (!this.dragging) return;
      this.dragging = false;
      if (typeof stage.releasePointerCapture === 'function' && event && event.pointerId !== undefined) {
        try { stage.releasePointerCapture(event.pointerId); } catch (err) { /* already released */ }
      }
      this.setDragging(false);
      if (this.snapEnabled) this.setSplitPercent(this.percent, { snap: true });
    };
    this.listen(stage, 'pointerup', end);
    this.listen(stage, 'pointercancel', end);
    this.listen(stage, 'lostpointercapture', end);
  }

  bindPresetControls(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    root.querySelectorAll('[data-split]').forEach((btn) => {
      this.listen(btn, 'click', () => this.setSplitPercent(Number(btn.getAttribute('data-split'))));
    });
    root.querySelectorAll('[data-viewport]').forEach((btn) => {
      this.listen(btn, 'click', () => this.setViewport(btn.getAttribute('data-viewport')));
    });
    root.querySelectorAll('[data-orientation]').forEach((btn) => {
      this.listen(btn, 'click', () => this.setOrientation(btn.getAttribute('data-orientation')));
    });
    const snap = this.el.snapToggle;
    if (snap) {
      this.listen(snap, 'change', () => {
        this.snapEnabled = Boolean(snap.checked);
      });
    }
  }

  listen(target, type, fn) {
    target.addEventListener(type, fn);
    this.listeners.push([target, type, fn]);
  }

  destroy() {
    for (const [target, type, fn] of this.listeners) target.removeEventListener(type, fn);
    this.listeners = [];
  }

  setDragging(on) {
    const stage = this.el.stage;
    if (stage && stage.classList) stage.classList.toggle('is-dragging', on);
  }

  render() {
    const { stage, handle, readout, frame, root, changes } = this.el;
    const pct = Math.round(this.percent * 10) / 10;
    if (stage) {
      if (stage.style && stage.style.setProperty) stage.style.setProperty('--split', `${pct}%`);
      if (stage.setAttribute) stage.setAttribute('data-orientation', this.orientation);
    }
    if (handle && handle.setAttribute) {
      handle.setAttribute('role', 'slider');
      handle.setAttribute('aria-orientation', this.orientation);
      handle.setAttribute('aria-valuemin', String(SPLIT_MIN));
      handle.setAttribute('aria-valuemax', String(SPLIT_MAX));
      handle.setAttribute('aria-valuenow', String(Math.round(pct)));
      handle.setAttribute('aria-valuetext', describeSplit(pct, this.orientation));
    }
    if (readout) readout.textContent = `${Math.round(pct)}% original / ${100 - Math.round(pct)}% redline`;
    if (changes) {
      const total = this.markers[this.orientation].length;
      changes.textContent = `${this.revealedCount()} of ${total} amendments visible`;
    }
    if (frame && frame.style && frame.style.setProperty) {
      frame.style.setProperty('--frame-width', this.viewport.width ? `${this.viewport.width}px` : '100%');
    }
    if (root && typeof root.querySelectorAll === 'function') {
      root.querySelectorAll('[data-viewport]').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-viewport') === this.viewport.name)));
      root.querySelectorAll('[data-orientation]').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-orientation') === this.orientation)));
      root.querySelectorAll('[data-split]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.getAttribute('data-split')) === Math.round(pct))));
    }
  }
}

/** Read marker centres from `[data-change]` nodes inside the redline layer. */
export function measureMarkers(doc, stage) {
  const out = { horizontal: [], vertical: [] };
  if (!doc || !stage) return out;
  const box = stage.getBoundingClientRect();
  if (!box.width || !box.height) return out;
  doc.querySelectorAll('[data-change]').forEach((node) => {
    const r = node.getBoundingClientRect();
    out.horizontal.push(((r.left + r.width / 2 - box.left) / box.width) * 100);
    out.vertical.push(((r.top + r.height / 2 - box.top) / box.height) * 100);
  });
  return out;
}

export function initLegalSmartContractsComparator(doc = globalThis.document) {
  if (!doc) return null;
  const root = doc.getElementById('comparator-root');
  if (!root) return null;
  const comparator = new LegalSmartContractsComparator(
    {
      root,
      stage: doc.getElementById('cmp-stage'),
      handle: doc.getElementById('cmp-handle'),
      readout: doc.getElementById('cmp-readout'),
      frame: doc.getElementById('cmp-frame'),
      snapToggle: doc.getElementById('cmp-snap'),
      changes: doc.getElementById('cmp-changes')
    },
    { initial: 50 }
  );
  comparator.bindKeyboardControls();
  comparator.bindPointerControls();
  comparator.bindPresetControls(root);
  const measure = () => comparator.setMarkers(measureMarkers(doc, comparator.el.stage));
  measure();
  if (typeof globalThis.ResizeObserver === 'function') new globalThis.ResizeObserver(measure).observe(comparator.el.stage);
  return comparator;
}

if (typeof document !== 'undefined') {
  const boot = () => { globalThis.legalSmartContractsComparator = initLegalSmartContractsComparator(document); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
