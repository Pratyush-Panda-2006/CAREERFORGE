/* BEAT-FORGE Music DAW Studio - raw bounce versus mastered waveform
 *
 * Clamping, snapping, keyboard stepping, viewport presets and pointer mapping are pure exported
 * functions, so `node --test image-comparator.test.mjs` covers them without a DOM.
 * `MusicDawStudioComparator` wires them to the markup in image-comparator.html.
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

/* ---- Mix model: a seeded 96-bar loudness profile, as bounced and after mastering ---- */
export const BARS = 96;
export const SEED = 4242;
export const RAW_PEAK_DB = -3.5;
export const MASTER_CEILING_DB = -0.3;
export const COMPRESSOR = Object.freeze({ threshold: 0.2, ratio: 4 });
export const VIEW = Object.freeze({ w: BARS * 2, h: 84, mid: 42 });

/** Small deterministic PRNG so the demo (and the tests) always see the same waveform. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const toDb = (amp) => (amp > 0 ? 20 * Math.log10(amp) : -Infinity);
export const fromDb = (db) => Math.pow(10, db / 20);

export function peakOf(samples) {
  let peak = 0;
  for (const s of samples) if (Math.abs(s) > peak) peak = Math.abs(s);
  return peak;
}

export function rmsOf(samples) {
  if (!samples.length) return 0;
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / samples.length);
}

/** Scale so the loudest sample sits at `targetDb` dBFS. Silence is returned unchanged. */
export function normalizePeak(samples, targetDb) {
  const peak = peakOf(samples);
  if (peak === 0) return samples.slice();
  const gain = fromDb(targetDb) / peak;
  return samples.map((s) => s * gain);
}

/** Downward compression above the threshold (linear amplitude). Ratio below 1 is treated as 1. */
export function compress(samples, { threshold, ratio }) {
  const r = Math.max(1, ratio);
  return samples.map((s) => {
    const a = Math.abs(s);
    return a <= threshold ? s : Math.sign(s) * (threshold + (a - threshold) / r);
  });
}

/** Loudness-per-bar demo track: quiet intro, build, a driving section with a kick transient every fourth bar, outro. */
export function generateRawMix(seed = SEED, bars = BARS) {
  const rnd = mulberry32(seed);
  const out = [];
  for (let i = 0; i < bars; i++) {
    const t = i / bars;
    let env;
    if (t < 0.15) env = 0.07;
    else if (t < 0.4) env = 0.07 + ((t - 0.15) / 0.25) * 0.12;
    else if (t < 0.85) env = 0.2;
    else env = 0.1;
    let amp = env * (0.7 + 0.5 * rnd());
    if (t >= 0.4 && t < 0.85 && i % 4 === 0) amp += 0.28 + 0.3 * rnd();
    out.push(Math.min(1, amp));
  }
  return normalizePeak(out, RAW_PEAK_DB);
}

export function masterMix(raw, comp = COMPRESSOR, ceilingDb = MASTER_CEILING_DB) {
  return normalizePeak(compress(raw, comp), ceilingDb);
}

export function measureMix(samples) {
  const peak = toDb(peakOf(samples));
  const rms = toDb(rmsOf(samples));
  return { peakDb: peak, rmsDb: rms, crestDb: Number.isFinite(peak) && Number.isFinite(rms) ? peak - rms : 0 };
}

export const RAW = Object.freeze(generateRawMix());
export const MASTERED = Object.freeze(masterMix(RAW));
export const MEASURES = Object.freeze({ before: measureMix(RAW), after: measureMix(MASTERED) });

export function formatDb(db, digits = 1) {
  return Number.isFinite(db) ? `${db.toFixed(digits)} dB` : '-inf dB';
}

export function dominantMix(pct) {
  return clampPercent(pct) >= 50 ? 'before' : 'after';
}

export function describeSplit(pct, orientation = 'horizontal') {
  const v = Math.round(clampPercent(pct));
  const side = normalizeOrientation(orientation) === 'vertical' ? 'in the upper part' : 'in the left part';
  return `Raw bounce waveform ${v}% ${side}, mastered waveform ${100 - v}%`;
}

export function readoutLabel(pct) {
  const v = Math.round(clampPercent(pct));
  return `Raw bounce ${v}% - Mastered ${100 - v}%`;
}

export function summarizeSplit(pct) {
  if (dominantMix(pct) === 'before') {
    const m = MEASURES.before;
    return `Raw bounce: peak ${formatDb(m.peakDb)}, RMS ${formatDb(m.rmsDb)}, crest ${formatDb(m.crestDb)}`;
  }
  const m = MEASURES.after;
  return `Mastered: peak ${formatDb(m.peakDb)}, RMS ${formatDb(m.rmsDb)}, ${formatDb(m.rmsDb - MEASURES.before.rmsDb)} louder on average`;
}

/** Mirrored-bar waveform as inline SVG with beat guides and a peak line. */
export function renderWave(which) {
  const mastered = which === 'after';
  const data = mastered ? MASTERED : RAW;
  const colour = mastered ? '#e879f9' : '#94a3b8';
  const bars = data.map((a, i) => {
    const half = Math.max(0.6, a * (VIEW.mid - 3));
    return `<rect x="${(i * 2 + 0.3).toFixed(1)}" y="${(VIEW.mid - half).toFixed(2)}" width="1.4" height="${(half * 2).toFixed(2)}" rx="0.5"/>`;
  }).join('');
  const guides = Array.from({ length: BARS / 16 + 1 }, (_, i) => `<path d="M${i * 32} 0V${VIEW.h}"/>`).join('');
  const peakDb = mastered ? MEASURES.after.peakDb : MEASURES.before.peakDb;
  const peakY = VIEW.mid - fromDb(peakDb) * (VIEW.mid - 3);
  const label = mastered ? 'Mastered waveform, loud and even' : 'Raw bounce waveform with sharp kick peaks';
  return `<svg viewBox="0 0 ${VIEW.w} ${VIEW.h}" preserveAspectRatio="none" role="img" aria-label="${label}">`
    + `<rect width="${VIEW.w}" height="${VIEW.h}" fill="${mastered ? '#1b0a21' : '#0e1118'}"/>`
    + `<g stroke="${mastered ? '#4a1d5a' : '#1f2937'}" stroke-width="0.4">${guides}<path d="M0 ${VIEW.mid}H${VIEW.w}"/></g>`
    + `<path d="M0 ${peakY.toFixed(1)}H${VIEW.w}" stroke="${colour}" stroke-width="0.5" stroke-dasharray="3 2" opacity="0.7"/>`
    + `<g fill="${colour}">${bars}</g></svg>`;
}

/** Meter fill 0-100 for an RMS level between -30 dB and 0 dB. */
export function meterFill(db, floor = -30) {
  if (!Number.isFinite(db)) return 0;
  return Math.max(0, Math.min(100, Math.round(((db - floor) / -floor) * 100)));
}

export function renderMeters() {
  const row = (name, m, cls) => `<div class="meter-row"><span class="meter-name">${name}</span><span class="meter-track" aria-hidden="true"><span class="meter-fill ${cls}" style="width:${meterFill(m.rmsDb)}%"></span></span><span class="meter-num">RMS ${formatDb(m.rmsDb)}</span><span class="meter-num">Crest ${formatDb(m.crestDb)}</span></div>`;
  return row('Raw bounce', MEASURES.before, 'fill-raw') + row('Mastered', MEASURES.after, 'fill-master');
}

export function mountScenes(doc) {
  const before = doc.getElementById('scene-before');
  const after = doc.getElementById('scene-after');
  const meters = doc.getElementById('cmp-meters');
  if (before) before.innerHTML = renderWave('before');
  if (after) after.innerHTML = renderWave('after');
  if (meters) meters.innerHTML = renderMeters();
}

export class MusicDawStudioComparator {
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

export function initMusicDawStudioComparator(doc = globalThis.document) {
  if (!doc) return null;
  const root = doc.getElementById('cmp-root');
  if (!root) return null;
  mountScenes(doc);
  const comparator = new MusicDawStudioComparator(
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
  const boot = () => { globalThis.musicDawStudioComparator = initMusicDawStudioComparator(document); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
