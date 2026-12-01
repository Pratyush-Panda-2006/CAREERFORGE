// ORBITER-X dual-view dock. The split pane class holds the ratio, orientation and collapsed pane and
// only writes to the page when it has a container or handle, so it runs in Node for the tests.

export const STORAGE_KEY = 'orbiter-x-split-layout';
export const SNAP_POINTS = [25, 100 / 3, 50, 200 / 3, 75];

// Earth constants used by the orbit pane (WGS 84 equatorial radius and standard gravitational parameter).
export const EARTH_RADIUS_KM = 6378.137;
export const MU_EARTH = 398600.4418;
export const MIN_PERIGEE_KM = 100;
export const MAX_ALTITUDE_KM = 400000;

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const to2 = (value) => Math.round(value * 100) / 100;

// Percentage of the container in front of the pointer along the split axis.
// "horizontal" means the panes sit side by side, so only x counts there.
export function pointerToRatio(point, rect, orientation = 'horizontal') {
  const sideBySide = orientation === 'horizontal';
  const length = sideBySide ? rect.width : rect.height;
  if (!(length > 0)) return 50;
  const offset = sideBySide ? point.x - rect.left : point.y - rect.top;
  return (offset / length) * 100;
}

// Moves a value onto the nearest snap point if it is within `range` percent of one.
export function snapToPoint(value, points = SNAP_POINTS, range = 3) {
  let nearest = null;
  for (const point of points) {
    const gap = Math.abs(point - value);
    if (gap <= range && (nearest === null || gap < Math.abs(nearest - value))) nearest = point;
  }
  return nearest ?? value;
}

// Two-body Kepler orbit from perigee and apogee altitudes above the equator.
export function computeOrbit(perigeeKm, apogeeKm) {
  const low = Number(perigeeKm);
  const high = Number(apogeeKm);
  const blank = (value) => value === null || value === undefined || String(value).trim() === '';
  if (blank(perigeeKm) || blank(apogeeKm) || !Number.isFinite(low) || !Number.isFinite(high)) {
    return { valid: false, error: 'Enter both altitudes in kilometres.' };
  }
  if (low < MIN_PERIGEE_KM) return { valid: false, error: `Perigee must be at least ${MIN_PERIGEE_KM} km or the orbit decays in the atmosphere.` };
  if (high < low) return { valid: false, error: 'Apogee cannot be lower than perigee.' };
  if (high > MAX_ALTITUDE_KM) return { valid: false, error: `Keep the apogee under ${MAX_ALTITUDE_KM.toLocaleString('en-US')} km.` };

  const rp = EARTH_RADIUS_KM + low;
  const ra = EARTH_RADIUS_KM + high;
  const a = (rp + ra) / 2;
  const speedAt = (r) => Math.sqrt(MU_EARTH * (2 / r - 1 / a));
  return {
    valid: true,
    semiMajorAxisKm: to2(a),
    eccentricity: Math.round(((ra - rp) / (ra + rp)) * 10000) / 10000,
    periodMinutes: to2((2 * Math.PI * Math.sqrt(a ** 3 / MU_EARTH)) / 60),
    perigeeSpeedKms: to2(speedAt(rp)),
    apogeeSpeedKms: to2(speedAt(ra)),
  };
}

// Fits the orbit ellipse into a width x height box with Earth on the right hand focus.
export function orbitSketch(orbit, width = 260, height = 170, padding = 14) {
  const a = orbit.semiMajorAxisKm;
  const e = orbit.eccentricity;
  const b = a * Math.sqrt(1 - e * e);
  const scale = Math.min((width - padding * 2) / (2 * a), (height - padding * 2) / (2 * b));
  const cx = width / 2;
  const cy = height / 2;
  return {
    cx,
    cy,
    rx: to2(a * scale),
    ry: to2(b * scale),
    earthX: to2(cx + a * e * scale),
    earthR: to2(Math.max(2.5, EARTH_RADIUS_KM * scale)),
    perigeeX: to2(cx + a * scale),
    apogeeX: to2(cx - a * scale),
  };
}

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class AerospaceOrbiterSplitPane {
  constructor(container = null, options = {}) {
    this.container = container;
    this.handle = null;
    this.min = options.min ?? 20;
    this.max = options.max ?? 80;
    this.step = options.step ?? 2;
    this.bigStep = options.bigStep ?? 10;
    this.snapPoints = options.snapPoints ?? SNAP_POINTS;
    this.snapRange = options.snapRange ?? 3;
    this.names = options.names ?? ['First pane', 'Second pane'];
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.storageKey = options.storageKey ?? STORAGE_KEY;
    this.onChange = options.onChange ?? null;
    this.ratio = to2(clamp(Number(options.ratio ?? 50), this.min, this.max));
    this.orientation = options.orientation === 'vertical' ? 'vertical' : 'horizontal';
    this.collapsed = null;
    // Small screens always stack, whatever orientation was picked.
    this.narrow = false;
    this.dragging = false;
  }

  get layout() {
    return this.narrow ? 'vertical' : this.orientation;
  }

  // Size of the first pane as drawn: 0 or 100 while a pane is collapsed.
  get visibleRatio() {
    if (this.collapsed === 'first') return 0;
    if (this.collapsed === 'second') return 100;
    return this.ratio;
  }

  setRatio(percentage, { snap = false } = {}) {
    const value = Number(percentage);
    if (!Number.isFinite(value)) return this.ratio;
    let next = clamp(value, this.min, this.max);
    if (snap) next = clamp(snapToPoint(next, this.snapPoints, this.snapRange), this.min, this.max);
    this.ratio = to2(next);
    this.collapsed = null;
    this.render();
    return this.ratio;
  }

  // Collapsing the pane that is already collapsed restores the previous split.
  toggleCollapse(which) {
    if (which !== 'first' && which !== 'second') return this.collapsed;
    this.collapsed = this.collapsed === which ? null : which;
    this.render();
    return this.collapsed;
  }

  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this.render();
    return this.orientation;
  }

  setNarrow(narrow) {
    this.narrow = Boolean(narrow);
    this.render();
  }

  reset() {
    this.ratio = 50;
    this.collapsed = null;
    this.render();
  }

  // Window splitter keyboard pattern. Returns true when the key did something.
  handleKey(key, shift = false) {
    const amount = shift ? this.bigStep : this.step;
    if (key === 'ArrowLeft' || key === 'ArrowUp') this.setRatio(this.visibleRatio - amount);
    else if (key === 'ArrowRight' || key === 'ArrowDown') this.setRatio(this.visibleRatio + amount);
    else if (key === 'Home') this.setRatio(this.min);
    else if (key === 'End') this.setRatio(this.max);
    else if (key === 'Enter') this.toggleCollapse(this.collapsed ?? 'first');
    else return false;
    return true;
  }

  // Turns the handle into a focusable separator with pointer drag, keyboard steps and double click reset.
  initDrag(handle) {
    this.handle = handle;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');

    const stop = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.container?.classList.remove('dragging');
      this.saveLayoutState();
    };

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.container) return;
      event.preventDefault();
      handle.setPointerCapture?.(event.pointerId);
      handle.focus?.();
      this.dragging = true;
      this.container.classList.add('dragging');
    });
    handle.addEventListener('pointermove', (event) => {
      if (!this.dragging) return;
      const rect = this.container.getBoundingClientRect();
      // Shift turns snapping off for fine positioning.
      this.setRatio(pointerToRatio({ x: event.clientX, y: event.clientY }, rect, this.layout), { snap: !event.shiftKey });
    });
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
    handle.addEventListener('lostpointercapture', stop);
    handle.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (!this.handleKey(event.key, event.shiftKey)) return;
      event.preventDefault();
      this.saveLayoutState();
    });
    handle.addEventListener('dblclick', () => {
      this.reset();
      this.saveLayoutState();
    });
    this.render();
    return this;
  }

  saveLayoutState() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ ratio: this.ratio, orientation: this.orientation, collapsed: this.collapsed }));
      return true;
    } catch {
      return false;
    }
  }

  // Restores a saved layout. Missing or broken values keep their defaults.
  loadLayoutState() {
    if (!this.storage) return false;
    let saved;
    try {
      saved = JSON.parse(this.storage.getItem(this.storageKey));
    } catch {
      return false;
    }
    if (!saved || typeof saved !== 'object') return false;
    if (Number.isFinite(saved.ratio)) this.ratio = to2(clamp(saved.ratio, this.min, this.max));
    if (saved.orientation === 'horizontal' || saved.orientation === 'vertical') this.orientation = saved.orientation;
    this.collapsed = saved.collapsed === 'first' || saved.collapsed === 'second' ? saved.collapsed : null;
    this.render();
    return true;
  }

  render() {
    const shown = this.visibleRatio;
    if (this.container) {
      this.container.style.setProperty('--split', String(shown));
      this.container.dataset.layout = this.layout;
      this.container.dataset.collapsed = this.collapsed ?? 'none';
      // A collapsed pane must not keep focusable controls in the tab order.
      this.container.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.inert = pane.dataset.pane === this.collapsed;
      });
    }
    if (this.handle) {
      const first = Math.round(shown);
      this.handle.setAttribute('aria-valuenow', String(first));
      this.handle.setAttribute('aria-valuetext', `${this.names[0]} ${first}%, ${this.names[1]} ${100 - first}%`);
      // Side by side panes have an upright divider, so the separator itself is vertical.
      this.handle.setAttribute('aria-orientation', this.layout === 'horizontal' ? 'vertical' : 'horizontal');
    }
    this.onChange?.(this);
  }
}

// Approximate textbook altitudes, good enough for a sketch.
export const PRESETS = {
  leo: { name: 'Low Earth orbit, ISS-like', perigee: 415, apogee: 422 },
  sso: { name: 'Sun-synchronous imaging orbit', perigee: 700, apogee: 705 },
  meo: { name: 'GPS medium orbit', perigee: 20180, apogee: 20200 },
  gto: { name: 'Geostationary transfer orbit', perigee: 250, apogee: 35786 },
  geo: { name: 'Geostationary orbit', perigee: 35786, apogee: 35786 },
  molniya: { name: 'Molniya orbit', perigee: 600, apogee: 39700 },
};

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const smallScreen = globalThis.matchMedia('(max-width: 640px)');
  const say = (text) => {
    $('status').textContent = text;
  };

  const syncControls = (split) => {
    const first = Math.round(split.visibleRatio);
    $('readout').textContent = `${first} / ${100 - first}`;
    $('orientation').setAttribute('aria-checked', String(split.layout === 'vertical'));
    $('orientation').disabled = split.narrow;
    $('narrow-note').hidden = !split.narrow;
    $('toggle-first').setAttribute('aria-pressed', String(split.collapsed === 'first'));
    $('toggle-second').setAttribute('aria-pressed', String(split.collapsed === 'second'));
  };

  const split = new AerospaceOrbiterSplitPane($('dock'), { names: ['Mission inputs', 'Orbit readout'], onChange: syncControls });
  split.loadLayoutState();
  split.setNarrow(smallScreen.matches);
  split.initDrag($('divider'));
  smallScreen.addEventListener('change', () => split.setNarrow(smallScreen.matches));

  $('orientation').addEventListener('click', () => {
    split.toggleOrientation();
    split.saveLayoutState();
    say(split.orientation === 'vertical' ? 'Panes stacked.' : 'Panes side by side.');
  });
  $('reset').addEventListener('click', () => {
    split.reset();
    split.saveLayoutState();
    say('Split reset to 50 / 50.');
  });
  for (const [id, which, name] of [['toggle-first', 'first', 'Mission inputs'], ['toggle-second', 'second', 'Orbit readout']]) {
    $(id).addEventListener('click', () => {
      const collapsed = split.toggleCollapse(which);
      split.saveLayoutState();
      say(collapsed === which ? `${name} pane hidden.` : `${name} pane shown.`);
    });
  }

  const format = (value, digits = 0) => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

  const renderOrbit = () => {
    const orbit = computeOrbit($('perigee').value, $('apogee').value);
    $('orbit-error').hidden = orbit.valid;
    $('orbit-error').textContent = orbit.valid ? '' : orbit.error;
    $('apogee').setAttribute('aria-invalid', String(!orbit.valid));
    $('perigee').setAttribute('aria-invalid', String(!orbit.valid));
    $('orbit-results').hidden = !orbit.valid;
    $('orbit-empty').hidden = orbit.valid;
    if (!orbit.valid) return;
    const hours = Math.floor(orbit.periodMinutes / 60);
    const minutes = orbit.periodMinutes - hours * 60;
    $('out-period').textContent = hours ? `${hours} h ${format(minutes, 1)} min` : `${format(minutes, 1)} min`;
    $('out-axis').textContent = `${format(orbit.semiMajorAxisKm)} km`;
    $('out-ecc').textContent = orbit.eccentricity.toFixed(4);
    $('out-vp').textContent = `${format(orbit.perigeeSpeedKms, 2)} km/s`;
    $('out-va').textContent = `${format(orbit.apogeeSpeedKms, 2)} km/s`;
    $('out-revs').textContent = format(1440 / orbit.periodMinutes, 2);
    const s = orbitSketch(orbit);
    const path = $('sketch-orbit');
    path.setAttribute('cx', s.cx);
    path.setAttribute('cy', s.cy);
    path.setAttribute('rx', s.rx);
    path.setAttribute('ry', s.ry);
    $('sketch-earth').setAttribute('cx', s.earthX);
    $('sketch-earth').setAttribute('r', s.earthR);
    $('sketch-perigee').setAttribute('cx', s.perigeeX);
    $('sketch-apogee').setAttribute('cx', s.apogeeX);
  };

  $('preset').addEventListener('change', () => {
    const preset = PRESETS[$('preset').value];
    if (!preset) return;
    $('perigee').value = preset.perigee;
    $('apogee').value = preset.apogee;
    renderOrbit();
    say(`Loaded ${preset.name}.`);
  });
  for (const id of ['perigee', 'apogee']) {
    $(id).addEventListener('input', () => {
      $('preset').value = 'custom';
      renderOrbit();
    });
  }
  renderOrbit();
}
