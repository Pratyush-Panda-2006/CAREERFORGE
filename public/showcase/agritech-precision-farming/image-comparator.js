/* Agritech Precision Farming - before/after split comparator (true-colour satellite view vs NDVI crop-health view)
 *
 * The maths (clamp, snapping, keyboard stepping, viewport presets, pointer
 * mapping) lives in pure exported functions so it can be tested with
 * `node --test` without a DOM. `AgritechPrecisionFarmingComparator` wires those
 * functions to the markup in image-comparator.html.
 */

export const SPLIT_MIN = 0;
export const SPLIT_MAX = 100;
export const SNAP_POINTS = Object.freeze([0, 25, 50, 75, 100]);
export const SNAP_THRESHOLD = 3;
export const KEY_STEP = 5;
export const KEY_STEP_LARGE = 25;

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

/* ---- Field model: parcels on a 100 x 60 viewBox, each with an NDVI reading (-1..1) ---- */
const COL_EDGES = [0, 22, 47, 70, 100];
const ROW_EDGES = [0, 20, 42, 60];
const NDVI_GRID = [
  [0.78, 0.82, 0.71, 0.84],
  [0.69, 0.31, 0.22, 0.76],
  [0.12, 0.45, 0.63, 0.81]
];
const NAMES = ['North', 'Middle', 'South'];

export const PARCELS = Object.freeze(
  NDVI_GRID.flatMap((row, r) =>
    row.map((ndvi, c) => Object.freeze({
      id: `${NAMES[r][0]}${c + 1}`,
      x: COL_EDGES[c],
      y: ROW_EDGES[r],
      w: COL_EDGES[c + 1] - COL_EDGES[c],
      h: ROW_EDGES[r + 1] - ROW_EDGES[r],
      ndvi
    }))
  )
);

export const VIEWBOX = Object.freeze({ w: 100, h: 60 });
export const STRESS_THRESHOLD = 0.4;

/** NDVI colour ramp (red = stressed or bare, green = dense healthy canopy). */
export const NDVI_STOPS = Object.freeze([
  [-0.1, '#7f1d1d'], [0.1, '#b91c1c'], [0.3, '#f97316'], [0.45, '#facc15'], [0.6, '#a3e635'], [0.8, '#16a34a'], [0.9, '#14532d']
]);
/** True-colour look of the same parcel: bare soil, olive stress, deep green. */
export const RGB_STOPS = Object.freeze([
  [-0.1, '#5b4636'], [0.1, '#8a6a46'], [0.3, '#8c8a3b'], [0.45, '#6f8a3a'], [0.6, '#4b7d34'], [0.8, '#2f6b2f'], [0.9, '#24572a']
]);

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Linear interpolation along colour stops; value is clamped to the first/last stop. Returns #rrggbb. */
export function colorAt(stops, value) {
  const v = Number.isFinite(value) ? value : stops[0][0];
  if (v <= stops[0][0]) return stops[0][1];
  const last = stops[stops.length - 1];
  if (v >= last[0]) return last[1];
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [v0, c0] = stops[i - 1];
      const [v1, c1] = stops[i];
      const t = (v - v0) / (v1 - v0);
      const a = hexToRgb(c0);
      const b = hexToRgb(c1);
      return '#' + a.map((x, k) => Math.round(x + (b[k] - x) * t).toString(16).padStart(2, '0')).join('');
    }
  }
  return last[1];
}

export const ndviColor = (v) => colorAt(NDVI_STOPS, v);
export const rgbColor = (v) => colorAt(RGB_STOPS, v);

/**
 * Area-weighted NDVI statistics for the part of the field on the NDVI side of the divider
 * (right of it when horizontal, below it when vertical).
 */
export function ndviStats(parcels, split, orientation = 'horizontal') {
  const s = clampPercent(split) / 100;
  const vertical = normalizeOrientation(orientation) === 'vertical';
  const total = VIEWBOX.w * VIEWBOX.h;
  let area = 0;
  let weighted = 0;
  let stressed = 0;
  for (const p of parcels) {
    const start = vertical ? p.y / VIEWBOX.h : p.x / VIEWBOX.w;
    const end = vertical ? (p.y + p.h) / VIEWBOX.h : (p.x + p.w) / VIEWBOX.w;
    const visible = Math.max(0, end - Math.max(start, s)) / Math.max(end - start, 1e-9);
    const a = p.w * p.h * Math.min(1, visible);
    area += a;
    weighted += a * p.ndvi;
    if (p.ndvi < STRESS_THRESHOLD) stressed += a;
  }
  return {
    coverage: (area / total) * 100,
    mean: area > 0 ? weighted / area : null,
    stressedShare: area > 0 ? (stressed / area) * 100 : 0
  };
}

export function formatStats(stats) {
  if (!stats || stats.mean === null) return 'NDVI hidden';
  return `Mean NDVI ${stats.mean.toFixed(2)} \u00b7 ${Math.round(stats.stressedShare)}% of visible area stressed`;
}

/** SVG markup for the field in 'rgb' or 'ndvi' mode (inline, no external assets). */
export function renderField(parcels = PARCELS, mode = 'ndvi') {
  const ndvi = mode === 'ndvi';
  const paint = ndvi ? ndviColor : rgbColor;
  const rects = parcels.map((p) => {
    const rows = ndvi ? '' : `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="url(#rows-${mode})" opacity="${(0.15 + p.ndvi * 0.35).toFixed(2)}"/>`;
    return `<rect x="${p.x + 0.4}" y="${p.y + 0.4}" width="${p.w - 0.8}" height="${p.h - 0.8}" rx="0.8" fill="${paint(p.ndvi)}"/>` + rows;
  }).join('');
  const labels = ndvi
    ? parcels.map((p) => `<text x="${p.x + p.w / 2}" y="${p.y + p.h / 2 + 1}" text-anchor="middle" font-size="3" fill="#0b1220" opacity="0.8">${p.ndvi.toFixed(2)}</text>`).join('')
    : '';
  const bg = ndvi ? '#07110a' : '#4a3a2c';
  return `<svg viewBox="0 0 ${VIEWBOX.w} ${VIEWBOX.h}" preserveAspectRatio="none" role="img" aria-label="${ndvi ? 'NDVI crop health map' : 'True colour satellite view'}">`
    + `<defs><pattern id="rows-${mode}" width="1.6" height="1.6" patternUnits="userSpaceOnUse"><rect width="0.5" height="1.6" fill="#10260f"/></pattern></defs>`
    + `<rect width="${VIEWBOX.w}" height="${VIEWBOX.h}" fill="${bg}"/>${rects}${labels}</svg>`;
}

export function resolveViewport(name) {
  return Object.prototype.hasOwnProperty.call(VIEWPORT_PRESETS, name)
    ? { name, ...VIEWPORT_PRESETS[name] }
    : { name: 'desktop', ...VIEWPORT_PRESETS.desktop };
}

/** Human-readable aria-valuetext, e.g. "Satellite RGB 62%, NDVI 38%". */
export function describeSplit(pct, orientation = 'horizontal') {
  const v = Math.round(clampPercent(pct));
  const before = orientation === 'vertical' ? 'above the divider' : 'left of the divider';
  return `Satellite RGB ${v}% (${before}), NDVI crop health ${100 - v}%`;
}

export class AgritechPrecisionFarmingComparator {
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
    this.parcels = options.parcels || PARCELS;
    this.dragging = false;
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
    const { stage, handle, readout, frame, root, stats } = this.el;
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
    if (readout) readout.textContent = `${Math.round(pct)}% satellite / ${100 - Math.round(pct)}% NDVI`;
    if (stats) stats.textContent = formatStats(ndviStats(this.parcels, pct, this.orientation));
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

export function initAgritechPrecisionFarmingComparator(doc = globalThis.document) {
  if (!doc) return null;
  const root = doc.getElementById('comparator-root');
  if (!root) return null;
  const rgbHost = doc.getElementById('field-rgb');
  const ndviHost = doc.getElementById('field-ndvi');
  if (rgbHost) rgbHost.innerHTML = renderField(PARCELS, 'rgb');
  if (ndviHost) ndviHost.innerHTML = renderField(PARCELS, 'ndvi');
  const comparator = new AgritechPrecisionFarmingComparator(
    {
      root,
      stage: doc.getElementById('cmp-stage'),
      handle: doc.getElementById('cmp-handle'),
      readout: doc.getElementById('cmp-readout'),
      frame: doc.getElementById('cmp-frame'),
      snapToggle: doc.getElementById('cmp-snap'),
      stats: doc.getElementById('cmp-stats')
    },
    { initial: 50 }
  );
  comparator.bindKeyboardControls();
  comparator.bindPointerControls();
  comparator.bindPresetControls(root);
  return comparator;
}

if (typeof document !== 'undefined') {
  const boot = () => { globalThis.agritechPrecisionFarmingComparator = initAgritechPrecisionFarmingComparator(document); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
