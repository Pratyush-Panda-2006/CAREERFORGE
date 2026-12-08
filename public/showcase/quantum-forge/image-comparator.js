/**
 * Quantum Forge - before/after split comparator.
 *
 * Compares a raw (noisy) Bell-state readout histogram with the same run after
 * error mitigation. The engine (`QuantumForgeComparator` and its helpers) is
 * pure and runs under `node --test`; the DOM view at the bottom only runs in a
 * browser.
 */

export const SNAP_POINTS = [25, 50, 75];
export const VIEWPORTS = {
  desktop: { label: 'Desktop', width: 960 },
  tablet: { label: 'Tablet', width: 640 },
  phone: { label: 'Phone', width: 360 }
};
export const ORIENTATIONS = ['horizontal', 'vertical'];

/* Bell-state (|00> + |11>) outcome counts out of 1,000 shots. */
export const BASIS_STATES = ['00', '01', '10', '11'];
export const IDEAL_BELL = [500, 0, 0, 500];
export const RAW_COUNTS = [412, 94, 108, 386];
export const MITIGATED_COUNTS = [489, 12, 9, 490];

/* ---------- pure helpers ---------- */

/** Clamp to 0..100 with one decimal. Non-numbers fall back (default 50). */
export function clampPercent(value, fallback = 50) {
  if (value === null || value === '' || typeof value === 'boolean') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, Math.round(n * 10) / 10));
}

/** Percent along an axis for a pointer coordinate, or null for an empty box. */
export function percentFromPosition(position, start, size) {
  const p = Number(position);
  const s = Number(start);
  const len = Number(size);
  if (!Number.isFinite(p) || !Number.isFinite(s) || !(len > 0)) return null;
  return clampPercent(((p - s) / len) * 100);
}

/**
 * Change in percent for a navigation key, or null when the key is not ours.
 * Horizontal: Left/Down go back, Right/Up go forward. Vertical: Up/Left go
 * towards the top, Down/Right towards the bottom.
 */
export function keyDelta(key, { orientation = 'horizontal', step = 2, bigStep = 10, shift = false } = {}) {
  const small = shift ? bigStep : step;
  const vertical = orientation === 'vertical';
  switch (key) {
    case 'ArrowRight': return small;
    case 'ArrowLeft': return -small;
    case 'ArrowUp': return vertical ? -small : small;
    case 'ArrowDown': return vertical ? small : -small;
    case 'PageUp': return -bigStep * (vertical ? 1 : -1);
    case 'PageDown': return bigStep * (vertical ? 1 : -1);
    default: return null;
  }
}

/** Squared Bhattacharyya overlap between measured counts and an ideal distribution. */
export function classicalFidelity(counts, ideal = IDEAL_BELL) {
  if (!Array.isArray(counts) || counts.length !== ideal.length) return 0;
  const clean = counts.map((c) => (Number.isFinite(Number(c)) && Number(c) > 0 ? Number(c) : 0));
  const total = clean.reduce((a, b) => a + b, 0);
  const idealTotal = ideal.reduce((a, b) => a + b, 0);
  if (!total || !idealTotal) return 0;
  let sum = 0;
  for (let i = 0; i < clean.length; i += 1) sum += Math.sqrt((clean[i] / total) * (ideal[i] / idealTotal));
  return Math.min(1, sum * sum);
}

/* ---------- engine ---------- */

export class QuantumForgeComparator {
  /**
   * @param {object} [options]
   * @param {number} [options.percent] initial split, 0..100 (default 50)
   * @param {'horizontal'|'vertical'} [options.orientation]
   * @param {string} [options.viewport] key of VIEWPORTS
   * @param {number} [options.step] arrow key step in percent
   * @param {number} [options.bigStep] Shift+arrow and Page key step
   * @param {Function} [options.onChange] called with (percent) after every change
   */
  constructor(options = {}) {
    this.step = Number(options.step) > 0 ? Number(options.step) : 2;
    this.bigStep = Number(options.bigStep) > 0 ? Number(options.bigStep) : 10;
    this.orientation = ORIENTATIONS.includes(options.orientation) ? options.orientation : 'horizontal';
    this.viewport = VIEWPORTS[options.viewport] ? options.viewport : 'desktop';
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.percent = clampPercent(options.percent, 50);
    this.bounds = { left: 0, top: 0, width: 0, height: 0 };
    this.dragging = false;
  }

  /** Set the divider position. Invalid input is ignored. Returns the current percent. */
  setSplitPercent(pct) {
    const next = clampPercent(pct, NaN);
    if (Number.isNaN(next)) return this.percent;
    if (next !== this.percent) {
      this.percent = next;
      if (this.onChange) this.onChange(this.percent);
    }
    return this.percent;
  }

  /** Remember the on-screen box of the comparison frame (from getBoundingClientRect). */
  setBounds(rect) {
    this.bounds = {
      left: Number(rect && rect.left) || 0,
      top: Number(rect && rect.top) || 0,
      width: Number(rect && rect.width) || 0,
      height: Number(rect && rect.height) || 0
    };
    return this.bounds;
  }

  /**
   * Move the divider to a pointer position. Horizontal frames use clientX,
   * vertical frames use clientY. Does nothing while the frame has no size.
   */
  handlePointerMove(clientX, clientY) {
    const horizontal = this.orientation === 'horizontal';
    const pct = horizontal
      ? percentFromPosition(clientX, this.bounds.left, this.bounds.width)
      : percentFromPosition(clientY, this.bounds.top, this.bounds.height);
    return pct === null ? this.percent : this.setSplitPercent(pct);
  }

  beginDrag(clientX, clientY) {
    this.dragging = true;
    return this.handlePointerMove(clientX, clientY);
  }

  endDrag() {
    this.dragging = false;
  }

  /** Apply one key press. Returns true when the key was handled. */
  handleKey(key, { shift = false } = {}) {
    if (key === 'Home') {
      this.setSplitPercent(0);
      return true;
    }
    if (key === 'End') {
      this.setSplitPercent(100);
      return true;
    }
    const delta = keyDelta(key, { orientation: this.orientation, step: this.step, bigStep: this.bigStep, shift });
    if (delta === null) return false;
    this.setSplitPercent(this.percent + delta);
    return true;
  }

  /**
   * Listen for keyboard control on any object with addEventListener (a DOM
   * element in the browser, a stub in tests). Returns a function that removes the listener.
   */
  bindKeyboardControls(target) {
    if (!target || typeof target.addEventListener !== 'function') return () => {};
    const listener = (ev) => {
      if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
      if (this.handleKey(ev.key, { shift: ev.shiftKey })) {
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
      }
    };
    target.addEventListener('keydown', listener);
    return () => target.removeEventListener('keydown', listener);
  }

  snapTo(point) {
    const target = SNAP_POINTS.includes(Number(point)) ? Number(point) : null;
    return target === null ? this.percent : this.setSplitPercent(target);
  }

  /** Closest snap point to the current split. */
  nearestSnap() {
    return SNAP_POINTS.reduce((best, p) => (Math.abs(p - this.percent) < Math.abs(best - this.percent) ? p : best), SNAP_POINTS[0]);
  }

  setOrientation(value) {
    if (!ORIENTATIONS.includes(value)) return this.orientation;
    this.orientation = value;
    return this.orientation;
  }

  toggleOrientation() {
    return this.setOrientation(this.orientation === 'horizontal' ? 'vertical' : 'horizontal');
  }

  setViewport(name) {
    if (!VIEWPORTS[name]) return this.viewport;
    this.viewport = name;
    return this.viewport;
  }

  get viewportWidth() {
    return VIEWPORTS[this.viewport].width;
  }

  /** clip-path that keeps only the "before" part of the top layer. */
  get clipPath() {
    const rest = Math.round((100 - this.percent) * 10) / 10;
    return this.orientation === 'horizontal' ? `inset(0 ${rest}% 0 0)` : `inset(0 0 ${rest}% 0)`;
  }

  get ariaValueText() {
    const before = this.percent;
    const after = Math.round((100 - before) * 10) / 10;
    return `Before ${before} percent, after ${after} percent`;
  }

  get aria() {
    return {
      role: 'slider',
      'aria-valuemin': 0,
      'aria-valuemax': 100,
      'aria-valuenow': this.percent,
      'aria-valuetext': this.ariaValueText,
      'aria-orientation': this.orientation
    };
  }
}

/* ---------- browser view ---------- */

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(name, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

/** One histogram scene: bars for |00>..|11>, ideal markers and a caption chip. */
function buildScene(counts, { title, tone, chipX = 20 }) {
  const svg = svgEl('svg', { viewBox: '0 0 640 360', preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true', focusable: 'false', class: `scene scene-${tone}` });
  svg.appendChild(svgEl('rect', { width: 640, height: 360, class: 'scene-bg' }));
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const baseY = 300;
  const maxH = 200;
  [0, 25, 50].forEach((pct) => {
    const y = baseY - (pct / 55) * maxH;
    svg.appendChild(svgEl('line', { x1: 60, x2: 600, y1: y, y2: y, class: 'scene-grid' }));
    svg.appendChild(svgEl('text', { x: 52, y: y + 4, class: 'scene-axis', 'text-anchor': 'end' }, `${pct}%`));
  });
  counts.forEach((c, i) => {
    const pct = (c / total) * 100;
    const h = (pct / 55) * maxH;
    const x = 100 + i * 128;
    svg.appendChild(svgEl('rect', { x, y: baseY - h, width: 88, height: h, rx: 6, class: 'scene-bar' }));
    svg.appendChild(svgEl('text', { x: x + 44, y: baseY - h - 8, class: 'scene-value', 'text-anchor': 'middle' }, `${pct.toFixed(1)}%`));
    svg.appendChild(svgEl('text', { x: x + 44, y: baseY + 24, class: 'scene-label', 'text-anchor': 'middle' }, `|${BASIS_STATES[i]}⟩`));
    const ideal = (IDEAL_BELL[i] / 1000) * 100;
    const iy = baseY - (ideal / 55) * maxH;
    svg.appendChild(svgEl('line', { x1: x - 6, x2: x + 94, y1: iy, y2: iy, class: 'scene-ideal' }));
  });
  svg.appendChild(svgEl('rect', { x: chipX, y: 18, width: 214, height: 32, rx: 16, class: 'scene-chip' }));
  svg.appendChild(svgEl('text', { x: chipX + 16, y: 39, class: 'scene-chip-text' }, title));
  return svg;
}

function mountView(root) {
  const $ = (name) => root.querySelector(`[data-ref="${name}"]`);
  const el = {
    stage: $('stage'), frame: $('frame'), before: $('before'), after: $('after'), divider: $('divider'),
    handle: $('handle'), readout: $('readout'), orient: $('orient'), snaps: $('snaps'), viewports: $('viewports'),
    fidBefore: $('fid-before'), fidAfter: $('fid-after')
  };
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  el.before.appendChild(buildScene(RAW_COUNTS, { title: 'BEFORE: raw readout', tone: 'before' }));
  el.after.appendChild(buildScene(MITIGATED_COUNTS, { title: 'AFTER: mitigated', tone: 'after', chipX: 406 }));
  el.fidBefore.textContent = classicalFidelity(RAW_COUNTS).toFixed(3);
  el.fidAfter.textContent = classicalFidelity(MITIGATED_COUNTS).toFixed(3);

  const cmp = new QuantumForgeComparator({ percent: 50, onChange: () => paint() });

  function measure() {
    cmp.setBounds(el.frame.getBoundingClientRect());
  }

  function paint() {
    root.style.setProperty('--split', String(cmp.percent));
    el.before.style.clipPath = cmp.clipPath;
    for (const [k, v] of Object.entries(cmp.aria)) el.handle.setAttribute(k, String(v));
    el.readout.textContent = `Before ${cmp.percent}% / After ${Math.round((100 - cmp.percent) * 10) / 10}%`;
    for (const b of el.snaps.querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.snap) === cmp.percent));
  }

  function animateOnce() {
    if (reduce.matches) return;
    el.frame.classList.add('is-snapping');
    window.setTimeout(() => el.frame.classList.remove('is-snapping'), 320);
  }

  el.frame.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    measure();
    cmp.beginDrag(e.clientX, e.clientY);
    el.frame.setPointerCapture(e.pointerId);
    el.frame.classList.add('is-dragging');
    el.handle.focus({ preventScroll: true });
    e.preventDefault();
  });
  el.frame.addEventListener('pointermove', (e) => {
    if (cmp.dragging) cmp.handlePointerMove(e.clientX, e.clientY);
  });
  const stop = (e) => {
    if (!cmp.dragging) return;
    cmp.endDrag();
    el.frame.classList.remove('is-dragging');
    if (el.frame.hasPointerCapture && el.frame.hasPointerCapture(e.pointerId)) el.frame.releasePointerCapture(e.pointerId);
  };
  el.frame.addEventListener('pointerup', stop);
  el.frame.addEventListener('pointercancel', stop);
  el.frame.addEventListener('lostpointercapture', stop);

  cmp.bindKeyboardControls(el.handle);

  el.snaps.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-snap]');
    if (!b) return;
    animateOnce();
    cmp.snapTo(Number(b.dataset.snap));
  });

  function applyViewport(name) {
    cmp.setViewport(name);
    el.stage.style.setProperty('--frame-max', `${cmp.viewportWidth}px`);
    root.dataset.viewport = name;
    for (const b of el.viewports.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.viewport === name));
    window.requestAnimationFrame(measure);
  }
  el.viewports.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-viewport]');
    if (b) applyViewport(b.dataset.viewport);
  });

  el.orient.addEventListener('click', () => {
    const o = cmp.toggleOrientation();
    root.dataset.orientation = o;
    el.orient.setAttribute('aria-pressed', String(o === 'vertical'));
    el.orient.textContent = o === 'vertical' ? 'Split: top / bottom' : 'Split: left / right';
    animateOnce();
    paint();
    window.requestAnimationFrame(measure);
  });

  window.addEventListener('resize', measure);
  root.dataset.orientation = cmp.orientation;
  applyViewport('desktop');
  paint();
  measure();
  return { cmp };
}

if (typeof document !== 'undefined') {
  const start = () => {
    const root = document.querySelector('[data-cmp-root]');
    if (root) window.__comparator = mountView(root);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}
