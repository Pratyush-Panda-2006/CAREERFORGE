/**
 * Quantum Forge - calendar date range picker for the QPU job history.
 *
 * All calendar maths works on ISO date strings ("YYYY-MM-DD") and a
 * timezone-free day count, so results never shift with the viewer's time zone
 * or daylight saving. Months are 0-based (0 = January) as in Date.
 *
 * The engine is pure and runs under `node --test`; the DOM view at the bottom
 * only runs in a browser.
 */

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const PRESETS = [
  { key: 'last7', label: 'Last 7 Days' },
  { key: 'last30', label: 'Last 30 Days' },
  { key: 'thisMonth', label: 'This Month' },
  { key: 'lastMonth', label: 'Last Month' },
  { key: 'thisQuarter', label: 'This Quarter' },
  { key: 'lastQuarter', label: 'Last Quarter' },
  { key: 'yearToDate', label: 'Year to Date' }
];

/* ---------- timezone-free calendar maths ---------- */

const pad = (n, w = 2) => String(n).padStart(w, '0');

export function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y, m) {
  return [31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m];
}

const format = (y, m, d) => `${pad(y, 4)}-${pad(m + 1)}-${pad(d)}`;

/** Normalise a Date (read in UTC) or an ISO string. Returns null when invalid. */
export function toIso(input) {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return format(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate());
  }
  if (typeof input !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo - 1)) return null;
  return input.trim();
}

/** Days since 1970-01-01 for a valid ISO string (civil-from-days algorithm). */
export function toDayNumber(iso) {
  const [y0, m, d] = iso.split('-').map(Number);
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function fromDayNumber(n) {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return format(y, m - 1, d);
}

export const addDays = (iso, n) => fromDayNumber(toDayNumber(iso) + n);
export const diffDays = (a, b) => toDayNumber(b) - toDayNumber(a);
export const compareIso = (a, b) => toDayNumber(a) - toDayNumber(b);
/** 0 = Sunday ... 6 = Saturday. */
export const weekdayOf = (iso) => (((toDayNumber(iso) % 7) + 11) % 7);
export const partsOf = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return { year: y, month: m - 1, day: d };
};

/** Move by whole months, clamping the day (Jan 31 + 1 month = Feb 28 or 29). */
export function addMonths(iso, n) {
  const { year, month, day } = partsOf(iso);
  const total = year * 12 + month + n;
  const y = Math.floor(total / 12);
  const m = total - y * 12;
  return format(y, m, Math.min(day, daysInMonth(y, m)));
}

export const startOfMonth = (y, m) => format(y, m, 1);
export const endOfMonth = (y, m) => format(y, m, daysInMonth(y, m));

export function formatLong(iso) {
  const { year, month, day } = partsOf(iso);
  return `${WEEKDAY_NAMES[weekdayOf(iso)]}, ${day} ${MONTH_NAMES[month]} ${year}`;
}

export function formatShort(iso) {
  const { year, month, day } = partsOf(iso);
  return `${MONTH_NAMES[month].slice(0, 3)} ${day}, ${year}`;
}

/** Deterministic circuit-run count for one day (demo data, not random). */
export function runsOn(iso) {
  let h = (toDayNumber(iso) * 2654435761) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  const weekend = [0, 6].includes(weekdayOf(iso));
  return (weekend ? 12 : 40) + (h % 57);
}

/* ---------- engine ---------- */

function resolveClock(today) {
  if (typeof today === 'function') return () => toIso(today()) || toIso(new Date());
  const fixed = toIso(today);
  return fixed ? () => fixed : () => toIso(new Date());
}

export class QuantumForgeDateRangePicker {
  /**
   * @param {object} options
   * @param {Function|string|Date} [options.today] injectable clock
   * @param {number} [options.weekStart] 0 = Sunday ... 6 = Saturday
   * @param {string|Date} [options.min] earliest selectable date
   * @param {string|Date} [options.max] latest selectable date
   * @param {Array|Function} [options.disabled] ISO strings or (iso) => boolean
   */
  constructor(options = {}) {
    this.clock = resolveClock(options.today);
    const ws = Math.floor(Number(options.weekStart));
    this.weekStart = Number.isFinite(ws) ? ((ws % 7) + 7) % 7 : 0;
    this.min = toIso(options.min);
    this.max = toIso(options.max);
    if (this.min && this.max && compareIso(this.min, this.max) > 0) [this.min, this.max] = [this.max, this.min];
    this.disabledFn = typeof options.disabled === 'function' ? options.disabled : null;
    this.disabledSet = new Set((Array.isArray(options.disabled) ? options.disabled : []).map(toIso).filter(Boolean));
    this.start = null;
    this.end = null;
    this.hover = null;
    const t = this.clampToBounds(this.today());
    const p = partsOf(t);
    this.viewYear = p.year;
    this.viewMonth = p.month;
  }

  today() {
    return this.clock();
  }

  clampToBounds(iso) {
    if (this.min && compareIso(iso, this.min) < 0) return this.min;
    if (this.max && compareIso(iso, this.max) > 0) return this.max;
    return iso;
  }

  inBounds(iso) {
    return (!this.min || compareIso(iso, this.min) >= 0) && (!this.max || compareIso(iso, this.max) <= 0);
  }

  isDisabled(input) {
    const iso = toIso(input);
    if (!iso) return true;
    if (!this.inBounds(iso)) return true;
    if (this.disabledSet.has(iso)) return true;
    return this.disabledFn ? Boolean(this.disabledFn(iso)) : false;
  }

  get phase() {
    if (this.start && this.end) return 'complete';
    return this.start ? 'picking' : 'idle';
  }

  clearSelection() {
    this.start = null;
    this.end = null;
    this.hover = null;
  }

  /**
   * Click or Enter on a day. The first pick sets the start, the second sets
   * the end (an earlier second pick swaps the two), and a pick after a
   * complete range begins a new one.
   */
  selectDate(input) {
    const iso = toIso(input);
    if (!iso) return { ok: false, reason: 'invalid', phase: this.phase };
    if (this.isDisabled(iso)) return { ok: false, reason: 'disabled', phase: this.phase };

    if (this.phase !== 'picking') {
      this.start = iso;
      this.end = null;
      this.hover = null;
      return { ok: true, phase: 'picking', range: this.getSelectedRange() };
    }
    if (compareIso(iso, this.start) < 0) {
      this.end = this.start;
      this.start = iso;
    } else {
      this.end = iso;
    }
    this.hover = null;
    return { ok: true, phase: 'complete', range: this.getSelectedRange() };
  }

  /** Hover preview while the end date is still open. Returns the preview range. */
  setHover(input) {
    const iso = toIso(input);
    this.hover = this.phase === 'picking' && iso && this.inBounds(iso) ? iso : null;
    return this.previewRange();
  }

  previewRange() {
    if (this.phase !== 'picking' || !this.hover) return null;
    return compareIso(this.hover, this.start) < 0
      ? { start: this.hover, end: this.start }
      : { start: this.start, end: this.hover };
  }

  /** Where a date sits relative to the selection or the hover preview. */
  classify(iso) {
    const final = this.start && this.end ? { start: this.start, end: this.end } : null;
    const range = final || this.previewRange() || (this.start ? { start: this.start, end: this.start } : null);
    const flags = { start: false, end: false, inRange: false, preview: !final && Boolean(this.previewRange()) };
    if (!range) return flags;
    flags.start = iso === range.start;
    flags.end = iso === range.end;
    flags.inRange = compareIso(iso, range.start) > 0 && compareIso(iso, range.end) < 0;
    return flags;
  }

  /** Selected range, inclusive day count and an ISO 8601 interval string. */
  getSelectedRange() {
    if (!this.start) return null;
    const end = this.end;
    return {
      start: this.start,
      end,
      complete: Boolean(end),
      days: end ? diffDays(this.start, end) + 1 : 1,
      iso: end ? `${this.start}/${end}` : `${this.start}/`
    };
  }

  countRuns() {
    const r = this.getSelectedRange();
    if (!r || !r.complete) return 0;
    let total = 0;
    for (let i = 0; i < r.days; i += 1) {
      const d = addDays(r.start, i);
      if (!this.isDisabled(d)) total += runsOn(d);
    }
    return total;
  }

  /* ----- month view ----- */

  /** Always six week rows so the grid height never jumps between months. */
  renderMonth(year = this.viewYear, month = this.viewMonth) {
    const total = Number(year) * 12 + Number(month);
    const y = Math.floor(total / 12);
    const m = total - y * 12;
    const first = startOfMonth(y, m);
    const offset = (weekdayOf(first) - this.weekStart + 7) % 7;
    const gridStart = toDayNumber(first) - offset;
    const today = this.today();
    const weeks = [];
    for (let w = 0; w < 6; w += 1) {
      const row = [];
      for (let c = 0; c < 7; c += 1) {
        const iso = fromDayNumber(gridStart + w * 7 + c);
        const p = partsOf(iso);
        const inMonth = p.year === y && p.month === m;
        row.push({
          iso,
          day: p.day,
          inMonth,
          today: iso === today,
          disabled: this.isDisabled(iso),
          weekday: weekdayOf(iso),
          ...this.classify(iso)
        });
      }
      weeks.push(row);
    }
    const weekdays = Array.from({ length: 7 }, (_, i) => {
      const idx = (this.weekStart + i) % 7;
      return { index: idx, name: WEEKDAY_NAMES[idx], short: WEEKDAY_NAMES[idx].slice(0, 2) };
    });
    return { year: y, month: m, label: `${MONTH_NAMES[m]} ${y}`, weekdays, weeks };
  }

  setView(year, month) {
    const total = Number(year) * 12 + Number(month);
    if (!Number.isFinite(total)) return false;
    this.viewYear = Math.floor(total / 12);
    this.viewMonth = total - this.viewYear * 12;
    return true;
  }

  canNavigate(delta) {
    const total = this.viewYear * 12 + this.viewMonth + delta;
    const y = Math.floor(total / 12);
    const m = total - y * 12;
    if (delta < 0 && this.min && compareIso(endOfMonth(y, m), this.min) < 0) return false;
    if (delta > 0 && this.max && compareIso(startOfMonth(y, m), this.max) > 0) return false;
    return true;
  }

  navigate(delta) {
    if (!this.canNavigate(delta)) return false;
    return this.setView(this.viewYear, this.viewMonth + delta);
  }

  /* ----- presets ----- */

  presetRange(key) {
    const t = this.today();
    const { year, month } = partsOf(t);
    const quarterStartMonth = Math.floor(month / 3) * 3;
    switch (key) {
      case 'last7': return [addDays(t, -6), t];
      case 'last30': return [addDays(t, -29), t];
      case 'thisMonth': return [startOfMonth(year, month), endOfMonth(year, month)];
      case 'lastMonth': {
        const prev = addMonths(startOfMonth(year, month), -1);
        const p = partsOf(prev);
        return [startOfMonth(p.year, p.month), endOfMonth(p.year, p.month)];
      }
      case 'thisQuarter': return [startOfMonth(year, quarterStartMonth), endOfMonth(year, quarterStartMonth + 2)];
      case 'lastQuarter': {
        const prev = addMonths(startOfMonth(year, quarterStartMonth), -3);
        const p = partsOf(prev);
        return [startOfMonth(p.year, p.month), endOfMonth(p.year, p.month + 2)];
      }
      case 'yearToDate': return [startOfMonth(year, 0), t];
      default: return null;
    }
  }

  /**
   * Apply a quick range. Ends are clamped to min/max and moved inward past
   * disabled days. Returns the selected range, or null when nothing fits.
   */
  applyPreset(key) {
    const raw = this.presetRange(key);
    if (!raw) return null;
    if ((this.min && compareIso(raw[1], this.min) < 0) || (this.max && compareIso(raw[0], this.max) > 0)) return null;
    let [a, b] = raw.map((d) => this.clampToBounds(d));
    while (compareIso(a, b) <= 0 && this.isDisabled(a)) a = addDays(a, 1);
    while (compareIso(a, b) <= 0 && this.isDisabled(b)) b = addDays(b, -1);
    if (compareIso(a, b) > 0) return null;
    this.start = a;
    this.end = b;
    this.hover = null;
    const p = partsOf(b);
    this.setView(p.year, p.month);
    return this.getSelectedRange();
  }

  /* ----- keyboard ----- */

  /** Next focus date for a navigation key, kept inside min/max. */
  moveFocus(input, key, { shift = false } = {}) {
    const iso = toIso(input);
    if (!iso) return null;
    const dow = (weekdayOf(iso) - this.weekStart + 7) % 7;
    let next;
    switch (key) {
      case 'ArrowLeft': next = addDays(iso, -1); break;
      case 'ArrowRight': next = addDays(iso, 1); break;
      case 'ArrowUp': next = addDays(iso, -7); break;
      case 'ArrowDown': next = addDays(iso, 7); break;
      case 'Home': next = addDays(iso, -dow); break;
      case 'End': next = addDays(iso, 6 - dow); break;
      case 'PageUp': next = addMonths(iso, shift ? -12 : -1); break;
      case 'PageDown': next = addMonths(iso, shift ? 12 : 1); break;
      default: return iso;
    }
    return this.clampToBounds(next);
  }
}

export function describeRange(range, runs = 0) {
  if (!range) return 'No range selected.';
  if (!range.complete) return `Start date ${formatLong(range.start)}. Choose an end date.`;
  const days = range.days === 1 ? '1 day' : `${range.days} days`;
  return `Range ${formatLong(range.start)} to ${formatLong(range.end)}, ${days}, ${runs.toLocaleString('en-US')} circuit runs.`;
}

/* ---------- browser view ---------- */

function mountView(root) {
  const $ = (name) => root.querySelector(`[data-ref="${name}"]`);
  const el = {
    grid: $('grid'), body: $('body'), title: $('title'), prev: $('prev'), next: $('next'), presets: $('presets'),
    readout: $('readout'), days: $('days'), runs: $('runs'), live: $('live'), clear: $('clear'), head: $('head')
  };

  const today = new Date();
  const todayIso = toIso(new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())));
  // Maintenance days are not selectable as a start or end date.
  const maintenance = [addDays(todayIso, -12), addDays(todayIso, -11)];
  const picker = new QuantumForgeDateRangePicker({
    today: todayIso,
    weekStart: 0,
    min: addDays(todayIso, -400),
    max: todayIso,
    disabled: maintenance
  });

  let focusIso = todayIso;
  const cells = new Map();

  function announce(text) {
    el.live.textContent = text;
  }

  function buildGrid() {
    const model = picker.renderMonth();
    el.title.textContent = model.label;
    el.head.textContent = '';
    for (const w of model.weekdays) {
      const h = document.createElement('div');
      h.setAttribute('role', 'columnheader');
      h.setAttribute('aria-label', w.name);
      h.textContent = w.short;
      el.head.appendChild(h);
    }
    el.body.textContent = '';
    cells.clear();
    if (!model.weeks.some((r) => r.some((c) => c.inMonth && c.iso === focusIso))) {
      const inMonthCells = model.weeks.flat().filter((c) => c.inMonth && !c.disabled);
      focusIso = (inMonthCells.find((c) => c.today) || inMonthCells[0] || model.weeks[0][0]).iso;
    }
    for (const week of model.weeks) {
      const row = document.createElement('div');
      row.setAttribute('role', 'row');
      row.className = 'dr-row';
      for (const c of week) {
        if (!c.inMonth) {
          const gap = document.createElement('span');
          gap.className = 'dr-gap';
          gap.setAttribute('role', 'gridcell');
          gap.setAttribute('aria-hidden', 'true');
          row.appendChild(gap);
          continue;
        }
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'dr-day';
        b.dataset.iso = c.iso;
        b.setAttribute('role', 'gridcell');
        b.textContent = String(c.day);
        b.setAttribute('aria-label', formatLong(c.iso) + (c.today ? ', today' : '') + (c.disabled ? ', unavailable' : ''));
        if (c.disabled) b.setAttribute('aria-disabled', 'true');
        row.appendChild(b);
        cells.set(c.iso, b);
      }
      el.body.appendChild(row);
    }
    paint();
  }

  // Updates classes in place so nodes (and clicks in progress) survive hover.
  function paint() {
    const model = picker.renderMonth();
    for (const c of model.weeks.flat()) {
      const b = cells.get(c.iso);
      if (!b || !c.inMonth) continue;
      b.classList.toggle('is-start', c.start);
      b.classList.toggle('is-end', c.end);
      b.classList.toggle('is-in-range', c.inRange);
      b.classList.toggle('is-preview', c.preview && (c.inRange || c.end || c.start));
      b.classList.toggle('is-today', c.today);
      b.classList.toggle('is-disabled', c.disabled);
      b.setAttribute('aria-selected', String(c.start || c.end || c.inRange));
      b.tabIndex = c.iso === focusIso ? 0 : -1;
    }
    el.prev.disabled = !picker.canNavigate(-1);
    el.next.disabled = !picker.canNavigate(1);
    const range = picker.getSelectedRange();
    root.dataset.phase = picker.phase;
    if (range && range.complete) {
      el.readout.textContent = range.iso;
      el.days.textContent = `${range.days} ${range.days === 1 ? 'day' : 'days'}`;
      el.runs.textContent = picker.countRuns().toLocaleString('en-US');
    } else {
      el.readout.textContent = range ? `${range.start} / ...` : 'Not selected';
      el.days.textContent = range ? '1 day so far' : '0 days';
      el.runs.textContent = '0';
    }
    for (const btn of el.presets.querySelectorAll('button')) {
      const active = Boolean(range && range.complete) && matchesPreset(btn.dataset.key);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function matchesPreset(key) {
    const probe = new QuantumForgeDateRangePicker({ today: todayIso, min: picker.min, max: picker.max, disabled: maintenance });
    const r = probe.applyPreset(key);
    return Boolean(r) && r.start === picker.start && r.end === picker.end;
  }

  function focusCell(iso) {
    focusIso = iso;
    const p = partsOf(iso);
    if (p.year !== picker.viewYear || p.month !== picker.viewMonth) {
      picker.setView(p.year, p.month);
      buildGrid();
    } else {
      paint();
    }
    const b = cells.get(iso);
    if (b) b.focus();
  }

  function pick(iso) {
    const res = picker.selectDate(iso);
    if (!res.ok) {
      announce(`${formatLong(iso)} is unavailable. Pick another date.`);
      return;
    }
    focusIso = iso;
    paint();
    announce(describeRange(res.range, picker.countRuns()));
  }

  el.grid.addEventListener('click', (e) => {
    const b = e.target.closest('.dr-day');
    if (b) pick(b.dataset.iso);
  });
  el.grid.addEventListener('pointerover', (e) => {
    const b = e.target.closest('.dr-day');
    if (!b || picker.phase !== 'picking') return;
    picker.setHover(b.dataset.iso);
    paint();
  });
  el.grid.addEventListener('pointerleave', () => {
    if (picker.phase === 'picking') {
      picker.setHover(null);
      paint();
    }
  });
  el.grid.addEventListener('focusin', (e) => {
    const b = e.target.closest('.dr-day');
    if (b) {
      focusIso = b.dataset.iso;
      if (picker.phase === 'picking') {
        picker.setHover(focusIso);
        paint();
      }
    }
  });
  el.grid.addEventListener('keydown', (e) => {
    const b = e.target.closest('.dr-day');
    if (!b) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(b.dataset.iso);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      picker.clearSelection();
      paint();
      announce('Selection cleared.');
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
      e.preventDefault();
      focusCell(picker.moveFocus(b.dataset.iso, e.key, { shift: e.shiftKey }));
    }
  });

  el.prev.addEventListener('click', () => { if (picker.navigate(-1)) buildGrid(); });
  el.next.addEventListener('click', () => { if (picker.navigate(1)) buildGrid(); });
  el.clear.addEventListener('click', () => {
    picker.clearSelection();
    paint();
    announce('Selection cleared.');
  });

  for (const p of PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dr-preset';
    btn.dataset.key = p.key;
    btn.textContent = p.label;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      const r = picker.applyPreset(p.key);
      if (!r) {
        announce(`${p.label} has no selectable days.`);
        return;
      }
      focusIso = r.end;
      buildGrid();
      announce(`${p.label}. ${describeRange(r, picker.countRuns())}`);
    });
    el.presets.appendChild(btn);
  }

  buildGrid();
  return { picker };
}

if (typeof document !== 'undefined') {
  const start = () => {
    const root = document.querySelector('[data-range-root]');
    if (root) window.__rangePicker = mountView(root);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}
