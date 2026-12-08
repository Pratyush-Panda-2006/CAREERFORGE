/* ORBITER-X before/after comparator: one satellite pass seen in visible light and in thermal infrared.
 *
 * The maths and the AerospaceOrbiterComparator class work without a DOM (every element is optional),
 * so they can be unit tested in Node. The page wiring at the bottom only runs in a browser.
 */

export const MIN_PERCENT = 0;
export const MAX_PERCENT = 100;
export const SNAP_POINTS = Object.freeze([25, 50, 75]);
export const MAGNET_RADIUS = 2;
export const FINE_STEP = 1;
export const COARSE_STEP = 10;

export const VIEWPORTS = Object.freeze({
  wide: { id: 'wide', label: 'Wide 16:9', ratio: 16 / 9 },
  standard: { id: 'standard', label: 'Standard 4:3', ratio: 4 / 3 },
  square: { id: 'square', label: 'Square 1:1', ratio: 1 },
  tall: { id: 'tall', label: 'Tall 3:4', ratio: 3 / 4 }
});

/** A finite number clamped to 0..100 and rounded to two decimals, or null when it is not a number. */
export function normalisePercent(value) {
  if (value === null || value === '' || typeof value === 'boolean') return null;
  const n = typeof value === 'string' ? Number(value.trim()) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.round(Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, n)) * 100) / 100;
}

/** Percentage of the stage covered by a pointer position, or null for a zero sized stage. */
export function percentFromPosition(position, start, size) {
  if (!Number.isFinite(position) || !Number.isFinite(start) || !Number.isFinite(size) || size <= 0) return null;
  return normalisePercent(((position - start) / size) * 100);
}

/** Pulls a value onto the nearest snap point when it is within the magnet radius. */
export function magnetise(percent, points = SNAP_POINTS, radius = MAGNET_RADIUS) {
  let best = percent;
  let bestGap = radius + 1;
  for (const point of points) {
    const gap = Math.abs(percent - point);
    if (gap <= radius && gap < bestGap) { best = point; bestGap = gap; }
  }
  return best;
}

/** The new percentage for a keyboard key, or null when the key is not a slider key. */
export function keyToPercent(current, key, { shift = false } = {}) {
  const step = shift ? COARSE_STEP : FINE_STEP;
  switch (key) {
    case 'ArrowRight': case 'ArrowUp': return normalisePercent(current + step);
    case 'ArrowLeft': case 'ArrowDown': return normalisePercent(current - step);
    case 'PageUp': return normalisePercent(current + COARSE_STEP);
    case 'PageDown': return normalisePercent(current - COARSE_STEP);
    case 'Home': return MIN_PERCENT;
    case 'End': return MAX_PERCENT;
    default: return null;
  }
}

/** Spoken value for aria-valuetext. */
export function describeSplit(percent, beforeLabel = 'Visible light', afterLabel = 'Thermal infrared') {
  const p = normalisePercent(percent) ?? 0;
  if (p <= 0) return `Showing only ${afterLabel}`;
  if (p >= 100) return `Showing only ${beforeLabel}`;
  return `${beforeLabel} ${trim(p)} percent, ${afterLabel} ${trim(100 - p)} percent`;
}

const trim = (n) => String(Math.round(n * 10) / 10);

/** The inset() that reveals the before layer up to the divider. */
export function clipFor(percent, orientation = 'horizontal') {
  const rest = trim(100 - percent);
  return orientation === 'vertical' ? `inset(0 0 ${rest}% 0)` : `inset(0 ${rest}% 0 0)`;
}

export class AerospaceOrbiterComparator {
  constructor({
    stage = null, handle = null, readout = null, snapButtons = [], onChange = null,
    initial = 50, orientation = 'horizontal', viewport = 'wide',
    beforeLabel = 'Visible light', afterLabel = 'Thermal infrared', magnet = true
  } = {}) {
    this.stage = stage;
    this.handle = handle;
    this.readout = readout;
    this.snapButtons = snapButtons;
    this.onChange = onChange;
    this.beforeLabel = beforeLabel;
    this.afterLabel = afterLabel;
    this.magnet = magnet;
    this.orientation = orientation === 'vertical' ? 'vertical' : 'horizontal';
    this.viewport = VIEWPORTS[viewport] ? viewport : 'wide';
    this.percent = normalisePercent(initial) ?? 50;
    this.dragging = false;
    this.cleanups = [];
    this.render();
  }

  /** Sets the divider position (0 to 100). Invalid input is ignored and reported with ok:false. */
  setSplitPercent(pct) {
    const next = normalisePercent(pct);
    if (next === null) return { ok: false, percent: this.percent };
    const changed = next !== this.percent;
    this.percent = next;
    this.render();
    if (changed && typeof this.onChange === 'function') this.onChange(this.percent);
    return { ok: true, percent: this.percent, changed };
  }

  /** Moves the divider to a pointer position inside the stage and returns the resulting percentage. */
  handlePointerMove(clientX, clientY = clientX) {
    if (!this.stage || typeof this.stage.getBoundingClientRect !== 'function') return this.percent;
    const rect = this.stage.getBoundingClientRect();
    const raw = this.orientation === 'vertical'
      ? percentFromPosition(clientY, rect.top, rect.height)
      : percentFromPosition(clientX, rect.left, rect.width);
    if (raw === null) return this.percent;
    this.setSplitPercent(this.magnet ? magnetise(raw) : raw);
    return this.percent;
  }

  /** Applies a keyboard key to the divider. Returns true when the key was a slider key. */
  handleKey(key, { shift = false } = {}) {
    const next = keyToPercent(this.percent, key, { shift });
    if (next === null) return false;
    this.setSplitPercent(next);
    return true;
  }

  setOrientation(orientation) {
    this.orientation = orientation === 'vertical' ? 'vertical' : 'horizontal';
    this.render();
    return this.orientation;
  }

  toggleOrientation() {
    return this.setOrientation(this.orientation === 'vertical' ? 'horizontal' : 'vertical');
  }

  setViewport(id) {
    if (!VIEWPORTS[id]) return false;
    this.viewport = id;
    this.render();
    return true;
  }

  get ratio() { return VIEWPORTS[this.viewport].ratio; }

  get valueText() { return describeSplit(this.percent, this.beforeLabel, this.afterLabel); }

  /** Attaches keydown handling to the handle. Returns a function that removes it. */
  bindKeyboardControls() {
    if (!this.handle || typeof this.handle.addEventListener !== 'function') return () => {};
    const onKey = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (this.handleKey(event.key, { shift: event.shiftKey })) event.preventDefault();
    };
    this.handle.addEventListener('keydown', onKey);
    const off = () => this.handle.removeEventListener('keydown', onKey);
    this.cleanups.push(off);
    return off;
  }

  /** Attaches pointer dragging (with pointer capture) to the stage. Returns a function that removes it. */
  bindPointerControls() {
    const stage = this.stage;
    if (!stage || typeof stage.addEventListener !== 'function') return () => {};
    const down = (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      this.dragging = true;
      try { stage.setPointerCapture?.(event.pointerId); } catch { /* pointer already gone */ }
      this.handlePointerMove(event.clientX, event.clientY);
      this.handle?.focus?.({ preventScroll: true });
      this.render();
      event.preventDefault();
    };
    const move = (event) => { if (this.dragging) this.handlePointerMove(event.clientX, event.clientY); };
    const up = (event) => {
      if (!this.dragging) return;
      this.dragging = false;
      try { stage.releasePointerCapture?.(event.pointerId); } catch { /* already released */ }
      this.render();
    };
    stage.addEventListener('pointerdown', down);
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('lostpointercapture', up);
    const off = () => {
      stage.removeEventListener('pointerdown', down);
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', up);
      stage.removeEventListener('pointercancel', up);
      stage.removeEventListener('lostpointercapture', up);
    };
    this.cleanups.push(off);
    return off;
  }

  destroy() {
    for (const off of this.cleanups.splice(0)) off();
  }

  render() {
    const { stage, handle, readout } = this;
    if (stage?.style?.setProperty) {
      stage.style.setProperty('--split', `${this.percent}%`);
      stage.style.setProperty('--ratio', String(this.ratio));
      stage.dataset.orientation = this.orientation;
      stage.dataset.dragging = this.dragging ? 'true' : 'false';
    }
    if (handle?.setAttribute) {
      handle.setAttribute('aria-valuenow', String(this.percent));
      handle.setAttribute('aria-valuetext', this.valueText);
      handle.setAttribute('aria-orientation', this.orientation);
    }
    if (readout) readout.textContent = `${this.beforeLabel} ${trim(this.percent)}% / ${this.afterLabel} ${trim(100 - this.percent)}%`;
    for (const button of this.snapButtons) {
      if (button?.setAttribute) button.setAttribute('aria-pressed', String(Number(button.dataset?.snap) === this.percent));
    }
  }
}

/* ---------- page wiring (browser only) ---------- */

function startPage() {
  const $ = (id) => document.getElementById(id);
  const stage = $('cmpStage');
  const handle = $('cmpHandle');
  const snapButtons = [...document.querySelectorAll('[data-snap]')];
  const viewportButtons = [...document.querySelectorAll('[data-viewport]')];
  const live = $('cmpLive');
  let liveTimer = 0;
  const announce = () => {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => { live.textContent = comparator.valueText; }, 350);
  };
  const comparator = new AerospaceOrbiterComparator({ stage, handle, readout: $('cmpReadout'), snapButtons, onChange: announce });
  comparator.bindKeyboardControls();
  comparator.bindPointerControls();

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let snapTimer = 0;
  const animateSnap = () => {
    if (reduced.matches) return;
    stage.classList.add('is-snapping');
    clearTimeout(snapTimer);
    snapTimer = setTimeout(() => stage.classList.remove('is-snapping'), 380);
  };

  for (const button of snapButtons) {
    button.addEventListener('click', () => { animateSnap(); comparator.setSplitPercent(Number(button.dataset.snap)); });
  }
  const paintViewports = () => {
    for (const button of viewportButtons) button.setAttribute('aria-pressed', String(button.dataset.viewport === comparator.viewport));
  };
  for (const button of viewportButtons) {
    button.addEventListener('click', () => { comparator.setViewport(button.dataset.viewport); paintViewports(); });
  }
  const orient = $('cmpOrient');
  orient.addEventListener('click', () => {
    const next = comparator.toggleOrientation();
    orient.setAttribute('aria-pressed', String(next === 'vertical'));
    orient.textContent = next === 'vertical' ? 'Split: top / bottom' : 'Split: left / right';
    announce();
  });
  window.addEventListener('pagehide', () => { clearTimeout(liveTimer); clearTimeout(snapTimer); comparator.destroy(); });
  paintViewports();
  comparator.render();
}

if (typeof document !== 'undefined' && document.getElementById('cmpStage')) startPage();
