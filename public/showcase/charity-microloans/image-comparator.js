/* MICRO-IMPACT Charity Microloans - a market stall before and after a $180 microloan
 *
 * Clamping, snapping, keyboard stepping, viewport presets and pointer mapping are pure exported
 * functions, so `node --test image-comparator.test.mjs` covers them without a DOM.
 * `CharityMicroloansComparator` wires them to the markup in image-comparator.html.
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

/* ---- Loan model: one produce stall, a flat-rate weekly loan, and what it does to takings ---- */
export const LOAN = Object.freeze({ borrower: 'Amara', market: 'Kumasi Kejetia', principal: 180, weeks: 20, flatRatePct: 8 });
export const WEEKLY_TAKINGS = Object.freeze({ before: 34, after: 71 });
export const STALL = Object.freeze({ before: { crates: 3, cols: 3 }, after: { crates: 9, cols: 3 } });
export const VIEW = Object.freeze({ w: 160, h: 100 });

const cents = (n) => Math.round(n * 100) / 100;

/** Flat-rate plan: interest = principal x rate, repaid in equal weekly parts. Null for unusable input. */
export function flatLoanPlan({ principal, weeks, flatRatePct } = {}) {
  if (![principal, weeks, flatRatePct].every(Number.isFinite)) return null;
  if (principal <= 0 || weeks < 1 || !Number.isInteger(weeks) || flatRatePct < 0) return null;
  const interest = cents((principal * flatRatePct) / 100);
  const total = cents(principal + interest);
  return { principal, weeks, interest, total, weekly: cents(total / weeks) };
}

/** Effect on the borrower: extra takings per week, what is left after the repayment, and weeks to earn the loan back. */
export function incomeImpact({ before, after, plan }) {
  if (!plan || ![before, after].every(Number.isFinite)) return null;
  const uplift = cents(after - before);
  return {
    uplift,
    netGain: cents(uplift - plan.weekly),
    paybackWeeks: uplift > 0 ? Math.ceil(plan.total / uplift) : null
  };
}

export const PLAN = flatLoanPlan(LOAN);
export const IMPACT = incomeImpact({ ...WEEKLY_TAKINGS, plan: PLAN });

/** Grid positions (viewBox units) for `count` produce baskets laid out `cols` per shelf row, row 0 at the bottom. */
export function basketLayout(count, cols, { x = 40, y = 78, dx = 26, dy = 17 } = {}) {
  const out = [];
  for (let i = 0; i < Math.max(0, count); i++) {
    out.push({ x: x + (i % cols) * dx, y: y - Math.floor(i / cols) * dy });
  }
  return out;
}

export function money(n) {
  return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

export function dominantStall(pct) {
  return clampPercent(pct) >= 50 ? 'before' : 'after';
}

export function describeSplit(pct, orientation = 'horizontal') {
  const v = Math.round(clampPercent(pct));
  const side = normalizeOrientation(orientation) === 'vertical' ? 'at the top' : 'at the left';
  return `Stall before the loan ${v}% ${side}, stall after the loan ${100 - v}%`;
}

export function readoutLabel(pct) {
  const v = Math.round(clampPercent(pct));
  return `Before loan ${v}% / Funded stall ${100 - v}%`;
}

export function summarizeSplit(pct) {
  if (dominantStall(pct) === 'before') {
    return `Before the loan: ${money(WEEKLY_TAKINGS.before)} a week from ${STALL.before.crates} baskets on a bare table`;
  }
  return `After the ${money(LOAN.principal)} loan: ${money(WEEKLY_TAKINGS.after)} a week, ${money(PLAN.weekly)} repaid weekly, ${money(IMPACT.netGain)} kept`;
}

function crate(p, fill) {
  return `<g transform="translate(${p.x} ${p.y})"><rect x="-10" y="-8" width="20" height="9" rx="1.5" fill="#7c4a1d"/><ellipse cx="-4" cy="-9" rx="4" ry="3" fill="${fill}"/><ellipse cx="3" cy="-9.5" rx="4" ry="3.2" fill="${fill}"/><ellipse cx="9" cy="-8.5" rx="3" ry="2.6" fill="${fill}"/></g>`;
}

/** Inline SVG for the stall before or after the loan. */
export function renderStall(which) {
  const funded = which === 'after';
  const spec = STALL[funded ? 'after' : 'before'];
  const fills = ['#dc2626', '#f59e0b', '#16a34a'];
  const baskets = basketLayout(spec.crates, spec.cols).map((p, i) => crate(p, fills[i % fills.length])).join('');
  const stripes = funded
    ? Array.from({ length: 8 }, (_, i) => `<path d="M${22 + i * 14.5} 14h14.5l-3 14h-14.5z" fill="${i % 2 ? '#fef3c7' : '#059669'}"/>`).join('')
    : '<path d="M22 20h116l-6 10h-104z" fill="#6b7280" opacity="0.55"/><path d="M60 20l4 9M96 20l-3 8" stroke="#10131b" stroke-width="1.2"/>';
  const shelves = funded
    ? '<rect x="26" y="62" width="108" height="2.4" fill="#92400e"/><rect x="26" y="45" width="108" height="2.4" fill="#92400e"/>'
    : '';
  const scale = funded ? '<path d="M128 30v8" stroke="#e5e7eb" stroke-width="1"/><circle cx="128" cy="43" r="5.5" fill="#fff" stroke="#059669" stroke-width="1.6"/>' : '';
  const sign = funded ? '<rect x="62" y="3" width="36" height="9" rx="2" fill="#064e3b" stroke="#34d399" stroke-width="0.8"/><text x="80" y="9.6" text-anchor="middle" font-size="5" font-weight="700" fill="#a7f3d0">AMARA FRESH</text>' : '';
  const label = funded ? 'Produce stall after the loan: awning, shelves and nine baskets' : 'Produce stall before the loan: bare table and three baskets';
  return `<svg viewBox="0 0 ${VIEW.w} ${VIEW.h}" preserveAspectRatio="xMidYMax meet" role="img" aria-label="${label}">`
    + `<rect x="-400" y="-400" width="${VIEW.w + 800}" height="${VIEW.h + 400}" fill="${funded ? '#06231b' : '#111418'}"/>`
    + `<rect x="-400" y="82" width="${VIEW.w + 800}" height="18" fill="${funded ? '#0b3b2e' : '#1a1d23'}"/>`
    + `${stripes}${sign}${shelves}`
    + `<rect x="22" y="78" width="116" height="5" rx="1.5" fill="#92400e"/><path d="M28 83v14M132 83v14" stroke="#78350f" stroke-width="3"/>`
    + `${baskets}${scale}</svg>`;
}

export function renderCards() {
  const card = (title, value, note) => `<article class="card"><h3>${title}</h3><p class="card-value">${value}</p><p class="card-note">${note}</p></article>`;
  return [
    card('Loan terms', money(PLAN.weekly) + ' / week', `${money(LOAN.principal)} over ${LOAN.weeks} weeks at ${LOAN.flatRatePct}% flat, ${money(PLAN.total)} repaid in all`),
    card('Weekly takings', `${money(WEEKLY_TAKINGS.before)} to ${money(WEEKLY_TAKINGS.after)}`, `${money(IMPACT.uplift)} more each week from ${STALL.after.crates} baskets instead of ${STALL.before.crates}`),
    card('Kept after repaying', money(IMPACT.netGain) + ' / week', `The extra takings cover the full repayment in ${IMPACT.paybackWeeks} weeks`)
  ].join('');
}

export function mountScenes(doc) {
  const before = doc.getElementById('scene-before');
  const after = doc.getElementById('scene-after');
  const cards = doc.getElementById('cmp-cards');
  if (before) before.innerHTML = renderStall('before');
  if (after) after.innerHTML = renderStall('after');
  if (cards) cards.innerHTML = renderCards();
}

export class CharityMicroloansComparator {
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

export function initCharityMicroloansComparator(doc = globalThis.document) {
  if (!doc) return null;
  const root = doc.getElementById('cmp-root');
  if (!root) return null;
  mountScenes(doc);
  const comparator = new CharityMicroloansComparator(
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
  const boot = () => { globalThis.charityMicroloansComparator = initCharityMicroloansComparator(document); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
