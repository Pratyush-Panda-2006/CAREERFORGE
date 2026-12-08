/* SKYWAY-EXPRESS Drone Delivery Skyway - one clinic delivery over the streets versus the air corridor
 *
 * Clamping, snapping, keyboard stepping, viewport presets and pointer mapping are pure exported
 * functions, so `node --test image-comparator.test.mjs` covers them without a DOM.
 * `DroneDeliverySkywayComparator` wires them to the markup in image-comparator.html.
 */

export const SPLIT_MIN = 0;
export const SPLIT_MAX = 100;
export const SNAP_POINTS = Object.freeze([25, 50, 75]);
export const SNAP_RADIUS = 2;
export const KEY_STEP = 2;
export const KEY_STEP_LARGE = 10;

export const VIEWPORT_PRESETS = Object.freeze({
  phone: { label: 'Phone', width: 390 },
  tablet: { label: 'Tablet', width: 768 },
  full: { label: 'Full width', width: null }
});

/** Clamp to 0-100. Blank or non-numeric input returns `fallback`. */
export function clampPercent(value, fallback = 50) {
  const n = typeof value === 'string' && value.trim() === '' ? NaN : Number(value);
  if (value === null || typeof value === 'boolean' || !Number.isFinite(n)) return fallback;
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, n));
}

/** Pull the value onto a snap point only when it is within `radius` of one. */
export function snapToPreset(pct, points = SNAP_POINTS, radius = SNAP_RADIUS) {
  const value = clampPercent(pct);
  let hit = null;
  for (const p of points) {
    if (Math.abs(p - value) <= radius && (hit === null || Math.abs(p - value) < Math.abs(hit - value))) hit = p;
  }
  return hit === null ? value : hit;
}

export function normalizeOrientation(value) {
  return value === 'vertical' ? 'vertical' : 'horizontal';
}

/** Pointer coordinate -> 0-100 inside a stage that starts at `start` and is `size` long. null when unmeasurable. */
export function pointerToPercent(position, start, size) {
  if (![position, start, size].every(Number.isFinite) || size <= 0) return null;
  return clampPercent(((position - start) / size) * 100);
}

/**
 * Key -> next split value (or null when the key is not ours).
 * Horizontal divider: Right/Up add, Left/Down subtract.
 * Vertical divider: Down/Right add, Up/Left subtract, so the arrow matches the way the line moves on screen.
 */
export function nextSplitForKey(key, current, { orientation = 'horizontal', step = KEY_STEP, largeStep = KEY_STEP_LARGE } = {}) {
  const value = clampPercent(current);
  const vertical = normalizeOrientation(orientation) === 'vertical';
  const forward = vertical ? ['ArrowDown', 'ArrowRight'] : ['ArrowRight', 'ArrowUp'];
  const backward = vertical ? ['ArrowUp', 'ArrowLeft'] : ['ArrowLeft', 'ArrowDown'];
  if (forward.includes(key)) return clampPercent(value + step);
  if (backward.includes(key)) return clampPercent(value - step);
  if (key === 'PageUp') return clampPercent(value + largeStep);
  if (key === 'PageDown') return clampPercent(value - largeStep);
  if (key === 'Home') return SPLIT_MIN;
  if (key === 'End') return SPLIT_MAX;
  return null;
}

export function resolveViewport(name) {
  const known = Object.prototype.hasOwnProperty.call(VIEWPORT_PRESETS, name) ? name : 'full';
  return { name: known, ...VIEWPORT_PRESETS[known] };
}

/* ---- Route model: one clinic delivery, planned over the streets and through the air corridor (km on a 12 x 8 map) ---- */
export const MAP = Object.freeze({ kmW: 12, kmH: 8, scale: 10 });
export const DEPOT = Object.freeze([1, 6.5]);
export const CLINIC = Object.freeze([10.5, 1.5]);
export const RIVER_X = 7.2;
export const HELIPAD_ZONE = Object.freeze({ c: [8, 4.8], r: 1 });

export const ROUTES = Object.freeze({
  road: Object.freeze({
    id: 'road',
    label: 'Road van',
    speedKmh: 24,
    turnPenaltyMin: 0.5,
    fixedMin: 0,
    points: Object.freeze([[1, 6.5], [3, 6.5], [3, 4.5], [5, 4.5], [5, 5.8], [8.4, 5.8], [8.4, 3.4], [10.5, 3.4], [10.5, 1.5]])
  }),
  air: Object.freeze({
    id: 'air',
    label: 'Air corridor',
    speedKmh: 58,
    turnPenaltyMin: 0,
    fixedMin: 2,
    points: Object.freeze([[1, 6.5], [5.5, 4.9], [8.4, 2.4], [10.5, 1.5]])
  })
});

export function polylineLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return total;
}

/** Number of interior vertices where the heading changes by more than `minDeg`. */
export function countTurns(points, minDeg = 20) {
  let turns = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const a = Math.atan2(points[i][1] - points[i - 1][1], points[i][0] - points[i - 1][0]);
    const b = Math.atan2(points[i + 1][1] - points[i][1], points[i + 1][0] - points[i][0]);
    let d = Math.abs(((b - a) * 180) / Math.PI) % 360;
    if (d > 180) d = 360 - d;
    if (d > minDeg) turns++;
  }
  return turns;
}

/** True when the segment a-b passes within `r` of the circle centre c. */
export function segmentHitsCircle(a, b, c, r) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / len2));
  return Math.hypot(a[0] + t * dx - c[0], a[1] + t * dy - c[1]) < r;
}

export function routeHitsZone(points, zone = HELIPAD_ZONE) {
  for (let i = 1; i < points.length; i++) if (segmentHitsCircle(points[i - 1], points[i], zone.c, zone.r)) return true;
  return false;
}

export function routeStats(route) {
  const km = polylineLength(route.points);
  const turns = countTurns(route.points);
  const minutes = (km / route.speedKmh) * 60 + turns * route.turnPenaltyMin + route.fixedMin;
  return { km: Math.round(km * 10) / 10, turns, minutes: Math.round(minutes) };
}

export const STATS = Object.freeze({ road: routeStats(ROUTES.road), air: routeStats(ROUTES.air) });

/** Percentage saved by `faster` against `slower` (0 when there is nothing to compare). */
export function savingsPercent(slower, faster) {
  if (!(slower > 0)) return 0;
  return Math.round(((slower - faster) / slower) * 100);
}

export function dominantRoute(pct) {
  return clampPercent(pct) >= 50 ? 'road' : 'air';
}

export function describeSplit(pct, orientation = 'horizontal') {
  const v = Math.round(clampPercent(pct));
  const side = normalizeOrientation(orientation) === 'vertical' ? 'in the top part' : 'in the left part';
  return `Road van map ${v}% ${side} of the frame, drone air corridor map ${100 - v}%`;
}

export function readoutLabel(pct) {
  const v = Math.round(clampPercent(pct));
  return `Road ${v}% | Air ${100 - v}%`;
}

export function summarizeSplit(pct) {
  if (dominantRoute(pct) === 'road') {
    return `Road van: ${STATS.road.km} km, about ${STATS.road.minutes} min, ${STATS.road.turns} turns`;
  }
  return `Air corridor: ${STATS.air.km} km, about ${STATS.air.minutes} min, ${savingsPercent(STATS.road.minutes, STATS.air.minutes)}% faster`;
}

const px = (p) => `${(p[0] * MAP.scale).toFixed(1)},${(p[1] * MAP.scale).toFixed(1)}`;
const line = (points) => points.map(px).join(' ');

function pins() {
  const d = DEPOT.map((n) => n * MAP.scale);
  const c = CLINIC.map((n) => n * MAP.scale);
  return `<g font-size="3.6" font-weight="700"><circle cx="${d[0]}" cy="${d[1]}" r="2.6" fill="#f8fafc"/><text x="${d[0] + 4}" y="${d[1] + 6}" fill="#e2e8f0">Depot</text>`
    + `<circle cx="${c[0]}" cy="${c[1]}" r="2.6" fill="#f43f5e"/><text x="${c[0] - 22}" y="${c[1] - 4}" fill="#fecdd3">Clinic</text></g>`;
}

/** Inline SVG map: 'road' draws streets and the bridge route, 'air' draws the corridor and exclusion zone. */
export function renderMap(which) {
  const air = which === 'air';
  const w = MAP.kmW * MAP.scale;
  const h = MAP.kmH * MAP.scale;
  const river = `<path d="M${RIVER_X * MAP.scale} 0C${RIVER_X * MAP.scale + 5} 25 ${RIVER_X * MAP.scale - 5} 50 ${RIVER_X * MAP.scale} ${h}" stroke="${air ? '#075985' : '#1e40af'}" stroke-width="5" fill="none" opacity="0.7"/>`;
  let body;
  if (air) {
    const grid = Array.from({ length: 11 }, (_, i) => `<path d="M${(i + 1) * 10} 0V${h}" />`).join('') + Array.from({ length: 7 }, (_, i) => `<path d="M0 ${(i + 1) * 10}H${w}" />`).join('');
    const z = HELIPAD_ZONE;
    body = `<rect width="${w}" height="${h}" fill="#04131f"/><g stroke="#0c4a6e" stroke-width="0.3">${grid}</g>${river}`
      + `<circle cx="${z.c[0] * MAP.scale}" cy="${z.c[1] * MAP.scale}" r="${z.r * MAP.scale}" fill="rgba(244,63,94,0.16)" stroke="#fb7185" stroke-width="0.7" stroke-dasharray="2 1.6"/>`
      + `<text x="${z.c[0] * MAP.scale}" y="${z.c[1] * MAP.scale + 1.2}" text-anchor="middle" font-size="3" fill="#fecdd3">No-fly</text>`
      + `<polyline points="${line(ROUTES.air.points)}" fill="none" stroke="#38bdf8" stroke-width="1.6" stroke-linejoin="round" stroke-dasharray="4 2"/>`
      + ROUTES.air.points.slice(1, -1).map((p) => `<circle cx="${p[0] * MAP.scale}" cy="${p[1] * MAP.scale}" r="1.5" fill="#0284c7" stroke="#e0f2fe" stroke-width="0.7"/>`).join('');
  } else {
    const blocks = [];
    for (let gx = 0; gx < 11; gx++) for (let gy = 0; gy < 7; gy++) blocks.push(`<rect x="${gx * 10 + 2.5}" y="${gy * 10 + 2.5}" width="9" height="9" rx="1" />`);
    body = `<rect width="${w}" height="${h}" fill="#10151d"/><g fill="#1b2430">${blocks.join('')}</g>${river}`
      + `<rect x="${RIVER_X * MAP.scale - 4}" y="${5.8 * MAP.scale - 1.6}" width="8" height="3.2" fill="#64748b"/>`
      + `<polyline points="${line(ROUTES.road.points)}" fill="none" stroke="#f59e0b" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`;
  }
  const label = air ? 'Air corridor map with a no-fly zone' : 'Road map showing the van route over the bridge';
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${body}${pins()}</svg>`;
}

export function renderTickets() {
  const ticket = (id, extra) => {
    const r = ROUTES[id];
    const s = STATS[id];
    return `<article class="ticket ticket-${id}"><h3>${r.label}</h3><dl><div><dt>Distance</dt><dd>${s.km} km</dd></div><div><dt>Door to door</dt><dd>${s.minutes} min</dd></div><div><dt>${extra[0]}</dt><dd>${extra[1]}</dd></div></dl></article>`;
  };
  return ticket('road', ['Turns', String(STATS.road.turns)]) + ticket('air', ['Faster by', `${savingsPercent(STATS.road.minutes, STATS.air.minutes)}%`]);
}

export function mountScenes(doc) {
  const before = doc.getElementById('scene-before');
  const after = doc.getElementById('scene-after');
  const tickets = doc.getElementById('cmp-tickets');
  if (before) before.innerHTML = renderMap('road');
  if (after) after.innerHTML = renderMap('air');
  if (tickets) tickets.innerHTML = renderTickets();
}

export class DroneDeliverySkywayComparator {
  /**
   * @param {object} elements { stage, handle, readout?, stats?, frame?, root?, snapToggle? } (DOM nodes or stubs)
   * @param {object} options  { initial, snap, orientation, viewport, step, largeStep, points, onChange }
   */
  constructor(elements = {}, options = {}) {
    this.el = elements;
    this.points = options.points || SNAP_POINTS;
    this.step = options.step ?? KEY_STEP;
    this.largeStep = options.largeStep ?? KEY_STEP_LARGE;
    this.snapEnabled = options.snap !== false;
    this.orientation = normalizeOrientation(options.orientation);
    this.viewport = resolveViewport(options.viewport);
    this.percent = clampPercent(options.initial, 50);
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.dragging = false;
    this.cleanups = [];
    this.render();
  }

  /** Move the divider. With { snap: true } a value near 25/50/75 lands exactly on it. Returns the stored value. */
  setSplitPercent(pct, { snap = false } = {}) {
    let next = clampPercent(pct, this.percent);
    if (snap && this.snapEnabled) next = snapToPreset(next, this.points);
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

  /** Pointer position -> divider. X drives a side-by-side split, Y drives a stacked split. */
  handlePointerMove(clientX, clientY) {
    const stage = this.el.stage;
    if (!stage || typeof stage.getBoundingClientRect !== 'function') return null;
    const box = stage.getBoundingClientRect();
    const stacked = this.orientation === 'vertical';
    const pct = stacked
      ? pointerToPercent(clientY, box.top, box.height)
      : pointerToPercent(clientX, box.left, box.width);
    return pct === null ? null : this.setSplitPercent(pct);
  }

  handleKey(event) {
    const next = nextSplitForKey(event.key, this.percent, {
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
    this.listen(stage, 'pointerdown', (event) => {
      if (event.button !== undefined && event.button > 0) return;
      this.dragging = true;
      if (typeof stage.setPointerCapture === 'function' && event.pointerId !== undefined) {
        try { stage.setPointerCapture(event.pointerId); } catch (err) { /* synthetic pointer */ }
      }
      this.markDragging(true);
      this.handlePointerMove(event.clientX, event.clientY);
      if (this.el.handle && typeof this.el.handle.focus === 'function') this.el.handle.focus({ preventScroll: true });
    });
    this.listen(stage, 'pointermove', (event) => {
      if (this.dragging) this.handlePointerMove(event.clientX, event.clientY);
    });
    const finish = (event) => {
      if (!this.dragging) return;
      this.dragging = false;
      if (typeof stage.releasePointerCapture === 'function' && event && event.pointerId !== undefined) {
        try { stage.releasePointerCapture(event.pointerId); } catch (err) { /* already released */ }
      }
      this.markDragging(false);
      if (this.snapEnabled) this.setSplitPercent(this.percent, { snap: true });
    };
    this.listen(stage, 'pointerup', finish);
    this.listen(stage, 'pointercancel', finish);
    this.listen(stage, 'lostpointercapture', finish);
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
    const toggle = this.el.snapToggle;
    if (toggle) this.listen(toggle, 'change', () => { this.snapEnabled = Boolean(toggle.checked); });
  }

  listen(target, type, fn) {
    target.addEventListener(type, fn);
    this.cleanups.push(() => target.removeEventListener(type, fn));
  }

  destroy() {
    this.cleanups.forEach((undo) => undo());
    this.cleanups = [];
  }

  markDragging(on) {
    const stage = this.el.stage;
    if (stage && stage.classList) stage.classList.toggle('is-dragging', on);
  }

  render() {
    const { stage, handle, readout, stats, frame, root } = this.el;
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
    if (readout) readout.textContent = readoutLabel(pct);
    if (stats) stats.textContent = summarizeSplit(pct, this.orientation);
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

export function initDroneDeliverySkywayComparator(doc = globalThis.document) {
  if (!doc) return null;
  const root = doc.getElementById('cmp-root');
  if (!root) return null;
  mountScenes(doc);
  const comparator = new DroneDeliverySkywayComparator(
    {
      root,
      stage: doc.getElementById('cmp-stage'),
      handle: doc.getElementById('cmp-handle'),
      readout: doc.getElementById('cmp-readout'),
      stats: doc.getElementById('cmp-stats'),
      frame: doc.getElementById('cmp-frame'),
      snapToggle: doc.getElementById('cmp-snap')
    },
    { initial: 50 }
  );
  comparator.bindKeyboardControls();
  comparator.bindPointerControls();
  comparator.bindPresetControls(root);
  return comparator;
}

if (typeof document !== 'undefined') {
  const boot = () => { globalThis.droneDeliverySkywayComparator = initDroneDeliverySkywayComparator(document); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
