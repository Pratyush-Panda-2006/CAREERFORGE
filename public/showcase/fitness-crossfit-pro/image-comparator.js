/* PULSE-WOD Fitness Crossfit Pro - back squat form, week 1 versus week 12
 *
 * Clamping, snapping, keyboard stepping, viewport presets and pointer mapping are pure exported
 * functions, so `node --test image-comparator.test.mjs` covers them without a DOM.
 * `FitnessCrossfitProComparator` wires them to the markup in image-comparator.html.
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

/* ---- Squat form model: one lifter, two sessions, joint angles measured in degrees from vertical ---- */
export const SEGMENTS = Object.freeze({ shin: 24, thigh: 26, torso: 30 });
export const CM_PER_UNIT = 1.75;
export const VIEW = Object.freeze({ w: 160, h: 100, floor: 90, ankleX: 80 });

/** Joint positions for a side-on lifter facing right. Angles: 0 = straight up, positive = leaning forward. */
export function poseFromAngles({ shin, thigh, torso }, ankle = [VIEW.ankleX, VIEW.floor - 2]) {
  const rad = (d) => (d * Math.PI) / 180;
  const knee = [ankle[0] + SEGMENTS.shin * Math.sin(rad(shin)), ankle[1] - SEGMENTS.shin * Math.cos(rad(shin))];
  const hip = [knee[0] + SEGMENTS.thigh * Math.sin(rad(thigh)), knee[1] - SEGMENTS.thigh * Math.cos(rad(thigh))];
  const shoulder = [hip[0] + SEGMENTS.torso * Math.sin(rad(torso)), hip[1] - SEGMENTS.torso * Math.cos(rad(torso))];
  return { ankle, knee, hip, shoulder };
}

/** Interior knee angle in degrees (180 = locked out, smaller = deeper). */
export function jointAngle(a, b, c) {
  const v1 = [a[0] - b[0], a[1] - b[1]];
  const v2 = [c[0] - b[0], c[1] - b[1]];
  const len = Math.hypot(...v1) * Math.hypot(...v2);
  if (len === 0) return 0;
  const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / len));
  return (Math.acos(cos) * 180) / Math.PI;
}

const STANDING = { shin: 1, thigh: -1, torso: 1 };

/** Bar path (shoulder point) from lockout to the bottom and back is drawn as one descent; `sway` adds a sideways wobble. */
export function barPath(bottom, sway = 0, samples = 12) {
  const top = poseFromAngles(STANDING).shoulder;
  const low = poseFromAngles(bottom).shoulder;
  const pts = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    pts.push([top[0] + (low[0] - top[0]) * t + Math.sin(t * Math.PI * 3) * sway, top[1] + (low[1] - top[1]) * t]);
  }
  return pts;
}

export const SESSIONS = Object.freeze({
  before: Object.freeze({ id: 'before', label: 'Week 1', angles: Object.freeze({ shin: 16, thigh: -64, torso: 42 }), sway: 4.2 }),
  after: Object.freeze({ id: 'after', label: 'Week 12', angles: Object.freeze({ shin: 24, thigh: -98, torso: 30 }), sway: 0.9 })
});

/** Numbers coaches look at: depth against the knee, knee angle, torso lean and sideways bar drift. */
export function measureSession(session) {
  const pose = poseFromAngles(session.angles);
  const path = barPath(session.angles, session.sway);
  const xs = path.map((p) => p[0]);
  return {
    depthCm: round1((pose.hip[1] - pose.knee[1]) * CM_PER_UNIT),
    kneeAngle: Math.round(jointAngle(pose.ankle, pose.knee, pose.hip)),
    torsoLean: Math.round(Math.abs(session.angles.torso)),
    barDriftCm: round1((Math.max(...xs) - Math.min(...xs)) * CM_PER_UNIT)
  };
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

export const METRICS = Object.freeze({ before: measureSession(SESSIONS.before), after: measureSession(SESSIONS.after) });

/** The session that fills most of the frame: the left (before) layer wins ties. */
export function dominantSession(pct) {
  return clampPercent(pct) >= 50 ? 'before' : 'after';
}

export function depthPhrase(depthCm) {
  if (depthCm > 0.05) return `${depthCm.toFixed(1)} cm below parallel`;
  if (depthCm < -0.05) return `${Math.abs(depthCm).toFixed(1)} cm above parallel`;
  return 'right at parallel';
}

export function describeSplit(pct, orientation = 'horizontal') {
  const v = Math.round(clampPercent(pct));
  const side = normalizeOrientation(orientation) === 'vertical' ? 'in the upper half' : 'on the left';
  return `Week 1 squat ${v}% ${side}, week 12 squat ${100 - v}%`;
}

export function readoutLabel(pct) {
  const v = Math.round(clampPercent(pct));
  return `Week 1 ${v}% | Week 12 ${100 - v}%`;
}

export function summarizeSplit(pct) {
  const id = dominantSession(pct);
  const m = METRICS[id];
  return `${SESSIONS[id].label} in view: ${depthPhrase(m.depthCm)}, knee angle ${m.kneeAngle}°, torso lean ${m.torsoLean}°`;
}

function pts(list) {
  return list.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
}

/** Inline SVG for one session: rack, lifter, bar, parallel guide and the bar path. */
export function renderSession(id) {
  const s = SESSIONS[id];
  const pose = poseFromAngles(s.angles);
  const path = barPath(s.angles, s.sway);
  const tone = id === 'after' ? '#f97316' : '#94a3b8';
  const guide = id === 'after' ? '#fdba74' : '#64748b';
  const head = [pose.shoulder[0] + 5 * Math.sin((s.angles.torso * Math.PI) / 180), pose.shoulder[1] - 8];
  const bar = pose.shoulder;
  const label = id === 'after' ? 'Week 12 squat, hip below the knee' : 'Week 1 squat, hip above the knee';
  return `<svg viewBox="0 0 ${VIEW.w} ${VIEW.h}" preserveAspectRatio="xMidYMax meet" role="img" aria-label="${label}">`
    + `<rect x="-400" y="-400" width="${VIEW.w + 800}" height="${VIEW.h + 400}" fill="${id === 'after' ? '#1a1108' : '#10131b'}"/>`
    + `<rect x="-400" y="${VIEW.floor}" width="${VIEW.w + 800}" height="${VIEW.h - VIEW.floor}" fill="${id === 'after' ? '#2a1a0a' : '#1b2030'}"/>`
    + `<g stroke="#334155" stroke-width="2.4" stroke-linecap="round"><path d="M22 ${VIEW.floor}V18M138 ${VIEW.floor}V18"/></g>`
    + `<line x1="-400" x2="${VIEW.w + 400}" y1="${pose.knee[1].toFixed(1)}" y2="${pose.knee[1].toFixed(1)}" stroke="${guide}" stroke-width="0.6" stroke-dasharray="3 2.5"/>`
    + `<text x="6" y="${(pose.knee[1] - 2).toFixed(1)}" font-size="4.2" fill="${guide}">parallel line</text>`
    + `<polyline points="${pts(path)}" fill="none" stroke="${tone}" stroke-width="0.9" stroke-dasharray="1.6 1.6" opacity="0.9"/>`
    + `<g fill="none" stroke="${tone}" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="${pts([[pose.ankle[0] + 9, pose.ankle[1] + 1], pose.ankle, pose.knee, pose.hip, pose.shoulder])}"/></g>`
    + `<g fill="#0b0d12" stroke="${tone}" stroke-width="1.4"><circle cx="${pose.knee[0].toFixed(1)}" cy="${pose.knee[1].toFixed(1)}" r="2.6"/><circle cx="${pose.hip[0].toFixed(1)}" cy="${pose.hip[1].toFixed(1)}" r="2.6"/><circle cx="${head[0].toFixed(1)}" cy="${head[1].toFixed(1)}" r="4.6"/></g>`
    + `<g fill="${tone}"><rect x="${(bar[0] - 17).toFixed(1)}" y="${(bar[1] - 4.6).toFixed(1)}" width="34" height="1.8" rx="0.9"/><rect x="${(bar[0] - 19).toFixed(1)}" y="${(bar[1] - 9).toFixed(1)}" width="3.2" height="11" rx="1"/><rect x="${(bar[0] + 15.8).toFixed(1)}" y="${(bar[1] - 9).toFixed(1)}" width="3.2" height="11" rx="1"/></g>`
    + `</svg>`;
}

export function renderMetricRows() {
  const rows = [
    ['Hip vs knee', (m) => depthPhrase(m.depthCm)],
    ['Knee angle', (m) => `${m.kneeAngle}°`],
    ['Torso lean', (m) => `${m.torsoLean}°`],
    ['Bar drift', (m) => `${m.barDriftCm.toFixed(1)} cm`]
  ];
  return rows.map(([name, fmt]) => `<tr><th scope="row">${name}</th><td>${fmt(METRICS.before)}</td><td>${fmt(METRICS.after)}</td></tr>`).join('');
}

export function mountScenes(doc) {
  const before = doc.getElementById('scene-before');
  const after = doc.getElementById('scene-after');
  const rows = doc.getElementById('metric-rows');
  if (before) before.innerHTML = renderSession('before');
  if (after) after.innerHTML = renderSession('after');
  if (rows) rows.innerHTML = renderMetricRows();
}

export class FitnessCrossfitProComparator {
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

export function initFitnessCrossfitProComparator(doc = globalThis.document) {
  if (!doc) return null;
  const root = doc.getElementById('cmp-root');
  if (!root) return null;
  mountScenes(doc);
  const comparator = new FitnessCrossfitProComparator(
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
  const boot = () => { globalThis.fitnessCrossfitProComparator = initFitnessCrossfitProComparator(document); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
