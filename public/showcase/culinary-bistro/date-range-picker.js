// Lumiere Bistro service report date range picker.
// Zero-dependency range selector: a pure date engine (UTC day numbers, so DST never
// shifts a date), a start / end / hover state machine and a small DOM layer on top.

const MS_PER_DAY = 86400000;

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* ---------- Pure date maths: a "day number" is whole UTC days since 1970-01-01 ---------- */

export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

// Month may overflow either way: (2026, 12) is January 2027, (2026, -1) is December 2025.
export function normalizeMonth(year, month) {
  const total = year * 12 + month;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

export function daysInMonth(year, month) {
  const n = normalizeMonth(year, month);
  if (n.month === 1) return isLeapYear(n.year) ? 29 : 28;
  return [3, 5, 8, 10].includes(n.month) ? 30 : 31;
}

export const toDayNumber = (year, month, day) => Math.round(Date.UTC(year, month, day) / MS_PER_DAY);

export function fromDayNumber(dn) {
  const d = new Date(dn * MS_PER_DAY);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() };
}

const pad = (n, width = 2) => String(n).padStart(width, '0');

export function toISO(dn) {
  const { year, month, day } = fromDayNumber(dn);
  return `${pad(year, 4)}-${pad(month + 1)}-${pad(day)}`;
}

// Strict YYYY-MM-DD parser: rejects 2026-02-30, 2026-13-01 and anything not shaped like a date.
export function parseISO(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text).trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (month < 0 || month > 11 || day < 1 || day > daysInMonth(year, month)) return null;
  return toDayNumber(year, month, day);
}

// Accepts a day number, an ISO string or a Date (read in local time) and returns a day number or null.
export function toDay(value) {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value === 'string') return parseISO(value);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return toDayNumber(value.getFullYear(), value.getMonth(), value.getDate());
  }
  return null;
}

export const weekdayOf = (dn) => (((dn + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday; 0 = Sunday
export const dayCount = (a, b) => Math.abs(b - a) + 1; // inclusive
export const longDate = (dn) => {
  const d = fromDayNumber(dn);
  return `${WEEKDAY_NAMES[weekdayOf(dn)]} ${d.day} ${MONTH_NAMES[d.month]} ${d.year}`;
};
export const shortDate = (dn) => {
  const d = fromDayNumber(dn);
  return `${d.day} ${MONTH_NAMES[d.month].slice(0, 3)} ${d.year}`;
};

// Small deterministic hash so demo figures never change between renders or runs.
export function seeded(dn, salt = 0) {
  let h = (Math.imul(dn | 0, 2654435761) + Math.imul(salt | 0, 40503)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489917) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

// Whole weeks covering the month. Cells outside the month are null.
export function buildMonthGrid(year, month, weekStart = 0) {
  const n = normalizeMonth(year, month);
  const first = toDayNumber(n.year, n.month, 1);
  const total = daysInMonth(n.year, n.month);
  const offset = (weekdayOf(first) - weekStart + 7) % 7;
  const cells = [];
  for (let i = 0; i < offset; i += 1) cells.push(null);
  for (let d = 0; d < total; d += 1) cells.push(first + d);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const headers = [];
  for (let i = 0; i < 7; i += 1) headers.push((weekStart + i) % 7);
  return { year: n.year, month: n.month, first, last: first + total - 1, weeks, headers };
}

const quarterStart = (dn) => {
  const d = fromDayNumber(dn);
  return toDayNumber(d.year, Math.floor(d.month / 3) * 3, 1);
};

export const PRESET_LABELS = {
  last7: 'Last 7 Days',
  last30: 'Last 30 Days',
  thisWeek: 'This Week',
  thisMonth: 'This Month',
  lastMonth: 'Last Month',
  thisQuarter: 'This Quarter',
  lastQuarter: 'Last Quarter',
  yearToDate: 'Year to Date',
  next7: 'Next 7 Days',
  next14: 'Next 14 Days',
  next28: 'Next 28 Days'
};

// Raw (unclamped) preset ranges from a clock value. Returns [startDay, endDay] or null for an unknown key.
export function presetRange(key, today, weekStart = 1) {
  const d = fromDayNumber(today);
  switch (key) {
    case 'last7': return [today - 6, today];
    case 'last30': return [today - 29, today];
    case 'thisWeek': {
      const start = today - ((weekdayOf(today) - weekStart + 7) % 7);
      return [start, start + 6];
    }
    case 'thisMonth': return [toDayNumber(d.year, d.month, 1), toDayNumber(d.year, d.month + 1, 0)];
    case 'lastMonth': return [toDayNumber(d.year, d.month - 1, 1), toDayNumber(d.year, d.month, 0)];
    case 'thisQuarter': {
      const start = quarterStart(today);
      const s = fromDayNumber(start);
      return [start, toDayNumber(s.year, s.month + 3, 0)];
    }
    case 'lastQuarter': {
      const s = fromDayNumber(quarterStart(today));
      return [toDayNumber(s.year, s.month - 3, 1), toDayNumber(s.year, s.month, 0)];
    }
    case 'yearToDate': return [toDayNumber(d.year, 0, 1), today];
    case 'next7': return [today, today + 6];
    case 'next14': return [today, today + 13];
    case 'next28': return [today, today + 27];
    default: return null;
  }
}

const localToday = () => toDay(new Date());

/* ---------- Range engine: bounds, disabled days, start / end / hover state machine ---------- */

export class DateRangeEngine {
  constructor(options = {}) {
    const clock = options.today === undefined ? localToday : options.today;
    this.clock = typeof clock === 'function' ? clock : () => toDay(clock);
    const today = this.today;
    this.min = options.min === undefined || options.min === null ? null : toDay(options.min);
    this.max = options.max === undefined || options.max === null ? null : toDay(options.max);
    if (options.minOffset !== undefined) this.min = today + options.minOffset;
    if (options.maxOffset !== undefined) this.max = today + options.maxOffset;
    this.weekStart = options.weekStart === 0 ? 0 : 1;
    this.maxDays = options.maxDays > 0 ? Math.floor(options.maxDays) : null;
    this.disabledSet = new Set((options.disabled || []).map(toDay).filter((n) => n !== null));
    this.disabledWeekdays = new Set(options.disabledWeekdays || []);
    this.disabledRule = typeof options.isDisabled === 'function' ? options.isDisabled : null;
    this.presetKeys = options.presets ? options.presets.slice() : ['last7', 'last30', 'thisQuarter'];
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.start = null;
    this.end = null;
    this.hoverDay = null;
  }

  get today() { return this.clock(); }

  isDisabled(dn) {
    return this.disabledSet.has(dn) || this.disabledWeekdays.has(weekdayOf(dn)) ||
      (this.disabledRule ? Boolean(this.disabledRule(dn, this)) : false);
  }

  // Why a day cannot be picked, or null when it can.
  blockReason(dn) {
    if (!Number.isInteger(dn)) return 'invalid';
    if (this.min !== null && dn < this.min) return 'before-min';
    if (this.max !== null && dn > this.max) return 'after-max';
    if (this.isDisabled(dn)) return 'disabled';
    return null;
  }

  get pending() { return this.start !== null && this.end === null; }
  get complete() { return this.start !== null && this.end !== null; }

  clear() {
    const had = this.start !== null || this.end !== null;
    this.start = null;
    this.end = null;
    this.hoverDay = null;
    if (had) this.emit('clear');
    return had;
  }

  emit(type) { if (this.onChange) this.onChange(type, this.getRange()); }

  // State machine: first pick = start, second = end (swapped when earlier), third pick starts over.
  pick(value) {
    const dn = toDay(value);
    const reason = this.blockReason(dn);
    if (reason) return { ok: false, reason };
    if (!this.pending) {
      this.start = dn;
      this.end = null;
      this.hoverDay = null;
      this.emit('start');
      return { ok: true, stage: 'start' };
    }
    if (this.maxDays && dayCount(this.start, dn) > this.maxDays) return { ok: false, reason: 'too-long' };
    const swapped = dn < this.start;
    if (swapped) { this.end = this.start; this.start = dn; } else { this.end = dn; }
    this.hoverDay = null;
    this.emit('end');
    return { ok: true, stage: 'end', swapped };
  }

  hover(value) {
    const dn = value === null || value === undefined ? null : toDay(value);
    const next = this.pending && dn !== null && !this.blockReason(dn) &&
      !(this.maxDays && dayCount(this.start, dn) > this.maxDays) ? dn : null;
    const changed = next !== this.hoverDay;
    this.hoverDay = next;
    return changed;
  }

  // Range shown on screen: the real one, or start..hover while the end is still being chosen.
  visibleRange() {
    if (this.complete) return [this.start, this.end];
    if (this.pending) {
      const other = this.hoverDay === null ? this.start : this.hoverDay;
      return [Math.min(this.start, other), Math.max(this.start, other)];
    }
    return null;
  }

  describe(dn) {
    const vis = this.visibleRange();
    const lo = vis ? vis[0] : null;
    const hi = vis ? vis[1] : null;
    return {
      isStart: vis !== null && dn === lo,
      isEnd: vis !== null && dn === hi,
      inRange: vis !== null && dn > lo && dn < hi,
      isPreview: this.pending && vis !== null && vis[0] !== vis[1] && dn >= lo && dn <= hi,
      isToday: dn === this.today,
      reason: this.blockReason(dn)
    };
  }

  countDisabledIn(a, b) {
    let n = 0;
    for (let dn = Math.min(a, b); dn <= Math.max(a, b); dn += 1) if (this.isDisabled(dn)) n += 1;
    return n;
  }

  // Preset range clamped to the bounds and the maximum length; null when nothing is left.
  presetRange(key) {
    if (!this.presetKeys.includes(key)) return null;
    const raw = presetRange(key, this.today, this.weekStart);
    if (!raw) return null;
    let [a, b] = raw;
    const future = a >= this.today && key.startsWith('next');
    if (this.min !== null) a = Math.max(a, this.min);
    if (this.max !== null) b = Math.min(b, this.max);
    if (a > b) return null;
    if (this.maxDays && b - a + 1 > this.maxDays) {
      if (future) b = a + this.maxDays - 1; else a = b - this.maxDays + 1;
    }
    return [a, b];
  }

  applyPreset(key) {
    if (!this.presetKeys.includes(key)) return { ok: false, reason: 'unknown-preset' };
    const range = this.presetRange(key);
    if (!range) return { ok: false, reason: 'empty-preset' };
    this.start = range[0];
    this.end = range[1];
    this.hoverDay = null;
    this.emit('preset');
    return { ok: true, key, start: range[0], end: range[1] };
  }

  getRange() {
    const complete = this.complete;
    return {
      start: this.start === null ? null : toISO(this.start),
      end: this.end === null ? null : toISO(this.end),
      days: complete ? dayCount(this.start, this.end) : 0,
      iso: complete ? `${toISO(this.start)}/${toISO(this.end)}` : null,
      complete
    };
  }

  setWeekStart(day) { this.weekStart = day === 0 ? 0 : 1; }
}

/* ---------- Lumiere service report: the demo that sits on the engine ---------- */

const md = (dn) => { const d = fromDayNumber(dn); return (d.month + 1) * 100 + d.day; };

// Covers served on a service day: a quiet base, busier Thursday to Saturday, deterministic per date.
export function coversFor(dn) {
  const wd = weekdayOf(dn);
  const rush = wd === 4 ? 25 : wd === 5 ? 55 : wd === 6 ? 70 : wd === 0 ? 30 : 0;
  return 38 + (seeded(dn, 7) % 41) + rush;
}
export const AVERAGE_CHECK = 64;

export const PROJECT = {
  options: {
    min: '2025-01-01',
    maxOffset: 0,
    weekStart: 1,
    maxDays: 92,
    disabledWeekdays: [1],
    isDisabled: (dn) => [1224, 1225, 1226, 101].includes(md(dn)),
    presets: ['last7', 'last30', 'thisMonth', 'lastMonth', 'thisQuarter']
  },
  labels: {},
  copy: {
    pickStart: 'Choose the first service day of the report.',
    pickEnd: 'Now choose the last service day. Hover or arrow to preview.',
    done: 'Report range set. Pick another day to start over.',
    emptySummary: 'Choose a start and end date to total the covers served.'
  },
  reasons: { 'after-max': 'Service reports only cover days up to today.', 'before-min': 'The bistro opened on 1 January 2025.' },
  disabledNote: (dn) => (weekdayOf(dn) === 1 && ![1224, 1225, 1226, 101].includes(md(dn)) ? 'closed on Mondays' : 'closed for the holidays'),
  summarize(picker) {
    let service = 0;
    let covers = 0;
    for (let dn = picker.start; dn <= picker.end; dn += 1) {
      if (!picker.isDisabled(dn)) { service += 1; covers += coversFor(dn); }
    }
    const closed = dayCount(picker.start, picker.end) - service;
    return [
      ['Service days', String(service)],
      ['Closed days skipped', String(closed)],
      ['Covers served', covers.toLocaleString('en-US')],
      ['Average per service', service ? String(Math.round(covers / service)) : '0'],
      ['Estimated revenue', `$${(covers * AVERAGE_CHECK).toLocaleString('en-US')}`]
    ];
  }
};

/* ---------- DOM layer. Works headless too: pass no root and it only keeps state. ---------- */

const REASON_TEXT = {
  invalid: 'That is not a valid date.',
  'before-min': 'That date is before the first available day.',
  'after-max': 'That date is after the last available day.',
  disabled: 'That date is not available.'
};

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export class CulinaryBistroDateRangePicker extends DateRangeEngine {
  constructor(root = null, options = {}) {
    super({ ...PROJECT.options, ...options });
    this.root = root;
    this.focusDay = null;
    this.view = null;
    this.cells = new Map();
    const t = this.clampToBounds(this.today);
    const d = fromDayNumber(t);
    this.focusDay = t;
    this.view = buildMonthGrid(d.year, d.month, this.weekStart);
    if (root) this.mount(root);
    else this.renderMonth(d.year, d.month);
  }

  clampToBounds(dn) {
    let out = dn;
    if (this.min !== null && out < this.min) out = this.min;
    if (this.max !== null && out > this.max) out = this.max;
    return out;
  }

  reasonText(reason) {
    if (reason === 'too-long') return `A range can span at most ${this.maxDays} days.`;
    return PROJECT.reasons && PROJECT.reasons[reason] ? PROJECT.reasons[reason] : REASON_TEXT[reason];
  }

  /* ----- public API required by the issue ----- */

  // Builds the month model (and paints it when a root exists). Months may overflow.
  renderMonth(year, month) {
    this.view = buildMonthGrid(year, month, this.weekStart);
    if (this.focusDay === null || this.focusDay < this.view.first || this.focusDay > this.view.last) {
      this.focusDay = this.defaultFocus();
    }
    if (this.root) this.buildGrid();
    return this.view;
  }

  // Picks a day (ISO string, Date or day number). Returns the engine result plus the new range.
  selectDate(date) {
    const result = this.pick(date);
    const dn = toDay(date);
    if (result.ok) {
      if (dn < this.view.first || dn > this.view.last) {
        const d = fromDayNumber(dn);
        this.focusDay = dn;
        this.renderMonth(d.year, d.month);
      }
      this.focusDay = dn;
      this.announce(result.stage === 'start'
        ? `Start date ${longDate(dn)}. Now choose an end date.`
        : `Range selected, ${longDate(this.start)} to ${longDate(this.end)}, ${dayCount(this.start, this.end)} days.${result.swapped ? ' Dates were put in order.' : ''}`);
    } else {
      this.announce(this.reasonText(result.reason));
    }
    this.paint();
    return { ...result, range: this.getRange() };
  }

  applyPreset(presetKey) {
    const result = super.applyPreset(presetKey);
    if (result.ok) {
      const d = fromDayNumber(result.start);
      this.focusDay = result.start;
      this.renderMonth(d.year, d.month);
      this.announce(`${PROJECT.labels[presetKey] || PRESET_LABELS[presetKey]}: ${shortDate(result.start)} to ${shortDate(result.end)}, ${dayCount(result.start, result.end)} days.`);
    } else {
      this.announce(result.reason === 'empty-preset'
        ? 'That preset has no available dates right now.' : 'Unknown preset.');
    }
    this.paint();
    return { ...result, range: this.getRange() };
  }

  getSelectedRange() { return this.getRange(); }

  clearSelection(silent = false) {
    this.clear();
    if (!silent) this.announce('Selection cleared.');
    this.paint();
  }

  /* ----- internals ----- */

  defaultFocus() {
    const v = this.view;
    const inView = (dn) => dn !== null && dn >= v.first && dn <= v.last;
    if (inView(this.start)) return this.start;
    const t = this.clampToBounds(this.today);
    if (inView(t)) return t;
    for (let dn = v.first; dn <= v.last; dn += 1) if (!this.blockReason(dn)) return dn;
    return v.first;
  }

  announce(text) {
    this.message = text;
    if (this.ui && this.ui.live) this.ui.live.textContent = text;
  }

  mount(root) {
    const q = (sel) => root.querySelector(sel);
    this.ui = {
      grid: q('[data-grid]'),
      label: q('[data-month-label]'),
      prev: q('[data-prev]'),
      next: q('[data-next]'),
      presets: q('[data-presets]'),
      live: q('[data-live]'),
      hint: q('[data-hint]'),
      summary: q('[data-summary]'),
      clear: q('[data-clear]'),
      today: q('[data-today]'),
      weekStart: q('[data-week-start]'),
      out: {
        start: q('[data-out="start"]'),
        end: q('[data-out="end"]'),
        days: q('[data-out="days"]'),
        iso: q('[data-out="iso"]')
      }
    };
    const ui = this.ui;
    if (ui.weekStart) ui.weekStart.value = String(this.weekStart);
    this.buildPresets();
    this.renderMonth(this.view.year, this.view.month);

    ui.grid.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-dn]');
      if (btn && ui.grid.contains(btn)) this.selectDate(Number(btn.dataset.dn));
    });
    ui.grid.addEventListener('pointerover', (e) => {
      const btn = e.target.closest('button[data-dn]');
      if (btn && this.hover(Number(btn.dataset.dn))) this.paint();
    });
    ui.grid.addEventListener('pointerleave', () => {
      const active = document.activeElement;
      const target = ui.grid.contains(active) && active.dataset.dn ? Number(active.dataset.dn) : null;
      this.hover(target);
      this.paint();
    });
    ui.grid.addEventListener('focusin', (e) => {
      const btn = e.target.closest('button[data-dn]');
      if (!btn) return;
      this.focusDay = Number(btn.dataset.dn);
      this.hover(this.focusDay);
      this.paint();
    });
    ui.grid.addEventListener('keydown', (e) => this.onKey(e));
    ui.grid.addEventListener('keyup', (e) => { if (e.key === ' ' && e.target.dataset.dn) e.preventDefault(); });

    ui.prev.addEventListener('click', () => this.step(-1));
    ui.next.addEventListener('click', () => this.step(1));
    if (ui.clear) ui.clear.addEventListener('click', () => this.clearSelection());
    if (ui.today) ui.today.addEventListener('click', () => this.goToday());
    if (ui.weekStart) {
      ui.weekStart.addEventListener('change', () => {
        this.setWeekStart(Number(ui.weekStart.value));
        this.renderMonth(this.view.year, this.view.month);
        this.paint();
      });
    }
    this.paint();
  }

  buildPresets() {
    const box = this.ui.presets;
    if (!box) return;
    box.textContent = '';
    this.presetButtons = new Map();
    this.presetKeys.forEach((key) => {
      const li = el('li');
      const btn = el('button', 'preset');
      btn.type = 'button';
      btn.dataset.preset = key;
      btn.appendChild(el('span', 'preset-name', PROJECT.labels[key] || PRESET_LABELS[key]));
      const sub = el('span', 'preset-range');
      btn.appendChild(sub);
      btn.addEventListener('click', () => this.applyPreset(key));
      li.appendChild(btn);
      box.appendChild(li);
      this.presetButtons.set(key, { btn, sub });
    });
  }

  step(delta) {
    const n = normalizeMonth(this.view.year, this.view.month + delta);
    const day = Math.min(fromDayNumber(this.focusDay).day, daysInMonth(n.year, n.month));
    this.focusDay = toDayNumber(n.year, n.month, day);
    this.renderMonth(n.year, n.month);
    this.paint();
    this.announce(`${MONTH_NAMES[n.month]} ${n.year}`);
  }

  goToday() {
    const t = this.clampToBounds(this.today);
    const d = fromDayNumber(t);
    this.focusDay = t;
    this.renderMonth(d.year, d.month);
    this.paint();
    this.focusButton(t);
  }

  focusButton(dn) {
    const cell = this.cells.get(dn);
    if (cell) cell.btn.focus();
  }

  moveFocus(target) {
    let dn = this.clampToBounds(target);
    if (dn === this.focusDay && this.cells.has(dn)) { this.focusButton(dn); return; }
    if (dn < this.view.first || dn > this.view.last) {
      const d = fromDayNumber(dn);
      this.focusDay = dn;
      this.renderMonth(d.year, d.month);
    }
    this.focusDay = dn;
    this.hover(dn);
    this.paint();
    this.focusButton(dn);
  }

  onKey(e) {
    if (e.target.dataset.dn === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    const dn = this.focusDay;
    const rowStart = dn - ((weekdayOf(dn) - this.weekStart + 7) % 7);
    const jump = (months) => {
      const d = fromDayNumber(dn);
      const n = normalizeMonth(d.year, d.month + months);
      return toDayNumber(n.year, n.month, Math.min(d.day, daysInMonth(n.year, n.month)));
    };
    let handled = true;
    switch (e.key) {
      case 'ArrowLeft': this.moveFocus(dn - 1); break;
      case 'ArrowRight': this.moveFocus(dn + 1); break;
      case 'ArrowUp': this.moveFocus(dn - 7); break;
      case 'ArrowDown': this.moveFocus(dn + 7); break;
      case 'Home': this.moveFocus(rowStart); break;
      case 'End': this.moveFocus(rowStart + 6); break;
      case 'PageUp': this.moveFocus(jump(e.shiftKey ? -12 : -1)); break;
      case 'PageDown': this.moveFocus(jump(e.shiftKey ? 12 : 1)); break;
      case 'Enter':
      case ' ': this.selectDate(dn); break;
      case 'Escape': this.clearSelection(); this.focusButton(this.focusDay); break;
      default: handled = false;
    }
    if (handled) e.preventDefault();
  }

  buildGrid() {
    const ui = this.ui;
    const v = this.view;
    ui.label.textContent = `${MONTH_NAMES[v.month]} ${v.year}`;
    ui.grid.setAttribute('aria-label', `${MONTH_NAMES[v.month]} ${v.year}, date range calendar`);
    ui.grid.textContent = '';
    this.cells = new Map();
    const thead = el('thead');
    const hr = el('tr');
    v.headers.forEach((wd) => {
      const th = el('th', undefined, WEEKDAY_NAMES[wd].slice(0, 3));
      th.scope = 'col';
      th.abbr = WEEKDAY_NAMES[wd];
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    const tbody = el('tbody');
    v.weeks.forEach((week) => {
      const tr = el('tr');
      week.forEach((dn) => {
        const td = el('td');
        td.setAttribute('role', 'gridcell');
        if (dn === null) {
          td.className = 'blank';
        } else {
          const btn = el('button', 'day', String(fromDayNumber(dn).day));
          btn.type = 'button';
          btn.dataset.dn = String(dn);
          td.appendChild(btn);
          this.cells.set(dn, { td, btn });
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    ui.grid.appendChild(thead);
    ui.grid.appendChild(tbody);
    ui.prev.disabled = this.min !== null && v.first <= this.min;
    ui.next.disabled = this.max !== null && v.last >= this.max;
    this.paint();
  }

  // Updates classes and labels in place, so hover re-painting never replaces a node mid-click.
  paint() {
    if (!this.root || !this.ui) return;
    this.cells.forEach(({ td, btn }, dn) => {
      const s = this.describe(dn);
      const single = s.isStart && s.isEnd;
      td.className = [
        s.isStart && !single ? 'is-start' : '', s.isEnd && !single ? 'is-end' : '',
        single ? 'is-single' : '', s.inRange ? 'is-in' : '', s.isPreview ? 'is-preview' : ''
      ].filter(Boolean).join(' ');
      btn.className = ['day', s.isToday ? 'is-today' : '', s.reason ? 'is-off' : '',
        s.reason === 'disabled' ? 'is-closed' : ''].filter(Boolean).join(' ');
      btn.tabIndex = dn === this.focusDay ? 0 : -1;
      btn.setAttribute('aria-disabled', s.reason ? 'true' : 'false');
      if (s.isStart || s.isEnd || s.inRange) td.setAttribute('aria-selected', 'true');
      else td.removeAttribute('aria-selected');
      const notes = [];
      if (s.isStart) notes.push(single ? 'range start and end' : 'range start');
      else if (s.isEnd) notes.push('range end');
      else if (s.inRange) notes.push('in range');
      if (s.isToday) notes.push('today');
      if (s.reason === 'disabled') notes.push((PROJECT.disabledNote && PROJECT.disabledNote(dn, this)) || 'unavailable');
      else if (s.reason) notes.push('outside the available dates');
      btn.setAttribute('aria-label', [longDate(dn), ...notes].join(', '));
      const tip = s.reason === 'disabled' && PROJECT.disabledNote ? PROJECT.disabledNote(dn, this) : '';
      if (tip) btn.title = tip; else btn.removeAttribute('title');
    });

    const range = this.getRange();
    const out = this.ui.out;
    const dash = '—';
    if (out.start) out.start.textContent = range.start || dash;
    if (out.end) out.end.textContent = range.end || dash;
    if (out.days) out.days.textContent = range.complete ? String(range.days) : dash;
    if (out.iso) out.iso.textContent = range.iso || dash;
    if (this.ui.hint) {
      this.ui.hint.textContent = range.complete
        ? PROJECT.copy.done
        : this.pending ? PROJECT.copy.pickEnd : PROJECT.copy.pickStart;
    }
    if (this.ui.clear) this.ui.clear.disabled = this.start === null;
    this.paintSummary(range);
    this.paintPresets(range);
  }

  paintSummary(range) {
    const box = this.ui.summary;
    if (!box) return;
    const sig = range.iso || 'none';
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    box.textContent = '';
    if (!range.complete) {
      box.appendChild(el('p', 'summary-empty', PROJECT.copy.emptySummary));
      return;
    }
    const list = el('dl', 'summary');
    PROJECT.summarize(this).forEach(([label, value]) => {
      const row = el('div', 'summary-row');
      row.appendChild(el('dt', undefined, label));
      row.appendChild(el('dd', undefined, value));
      list.appendChild(row);
    });
    box.appendChild(list);
  }

  paintPresets(range) {
    if (!this.presetButtons) return;
    this.presetButtons.forEach(({ btn, sub }, key) => {
      const r = this.presetRange(key);
      sub.textContent = r ? (r[0] === r[1] ? shortDate(r[0]) : `${shortDate(r[0]).slice(0, -5)} to ${shortDate(r[1]).slice(0, -5)}`) : 'No dates left';
      btn.disabled = !r;
      const active = Boolean(r) && range.complete && toISO(r[0]) === range.start && toISO(r[1]) === range.end;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }
}

export function boot(doc = typeof document === 'undefined' ? null : document) {
  if (!doc) return null;
  const root = doc.querySelector('[data-drp]');
  return root ? new CulinaryBistroDateRangePicker(root) : null;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => boot());
  else boot();
}
