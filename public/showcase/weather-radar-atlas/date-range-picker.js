/**
 * Weather Radar Atlas - radar archive replay window: zero-dependency calendar date range picker (ES module).
 *
 * Isolated module: nothing outside this folder is touched or required.
 *  - Engine (pure, no DOM): UTC-safe day maths, presets from an injectable clock and the
 *    WeatherRadarAtlasDateRangePicker class (renderMonth, selectDate, applyPreset,
 *    getSelectedRange and the keyboard / bounds helpers).
 *  - UI (browser only): mountPicker() draws two months side by side inside
 *    [data-date-range-picker]; it only runs when that element exists, so the file can be
 *    imported by `node --test` without a DOM.
 */

const SCANS_PER_DAY = 288; // one volume scan every five minutes

/** Page settings for the demo. Storm markers are generated from a hash, no data is fetched. */
export const PAGE = {
  months: 2,
  fixedRows: true,
  weekStart: 0,
  viewOffset: -1, // open on the previous and the current month, the future has no scans
  presets: ['last7', 'last30', 'thisMonth', 'lastMonth', 'thisQuarter', 'season'],
  min: (today) => addMonths(today, -18), // the archive keeps 18 months of scans
  max: (today) => today, // no scans exist for the future
  markers(day) {
    const h = hashDay(day, 5610);
    if (h > 0.93) return { kind: 'storm', label: 'severe storm cell' };
    if (h > 0.82) return { kind: 'rain', label: 'rain band' };
    return null;
  },
  summarize(start, end) {
    const days = inclusiveDayCount(start, end);
    const storms = countDays(start, end, (d) => PAGE.markers(d)?.kind === 'storm');
    const rain = countDays(start, end, (d) => PAGE.markers(d)?.kind === 'rain');
    return `About ${(days * SCANS_PER_DAY).toLocaleString('en-US')} radar scans to replay. ${storms} severe storm ${storms === 1 ? 'day' : 'days'}, ${rain} rain-band ${rain === 1 ? 'day' : 'days'}.`;
  },
  text: {
    todayWord: 'today',
    startWord: 'replay starts',
    endWord: 'replay ends',
    inRangeWord: 'inside the replay window',
    unavailableWord: 'no archive scans',
    unavailableSentence: 'has no archived radar scans.',
    cancelled: 'Replay window cancelled.',
    cleared: 'Replay window cleared.',
    weekStartPrefix: 'Weeks now start on',
    emptyIso: 'Pick a start date',
    emptyDays: 'No window yet',
    emptySummary: 'Choose two days, or use a quick window on the left.',
    pickingDays: 'Pick the end date',
    pickingSummary: 'Move over the calendar to preview the window.',
    typedInvalid: 'Use two ISO dates such as 2026-03-01/2026-03-09.'
  }
};

/* ------------------------------------------------------------------ */
/* Date maths: UTC-safe, works on day numbers (days since 1970-01-01)  */
/* ------------------------------------------------------------------ */

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n, width = 2) => String(n).padStart(width, '0');

export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Folds any month index (negative or above 11) into a real { year, month }. */
export function normalizeMonth(year, month) {
  const total = year * 12 + month;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

export function daysInMonth(year, month) {
  const m = normalizeMonth(year, month);
  if (m.month === 1) return isLeapYear(m.year) ? 29 : 28;
  return [3, 5, 8, 10].includes(m.month) ? 30 : 31;
}

/**
 * Civil date to day number (proleptic Gregorian). `month` may overflow either way
 * and `day` may be 0 or negative, so toDayNumber(y, m + 1, 0) is the last day of month m.
 */
export function toDayNumber(year, month, day) {
  const m = normalizeMonth(year, month);
  const y = m.month < 2 ? m.year - 1 : m.year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (m.month + 10) % 12; // March = 0
  const doy = Math.floor((153 * mp + 2) / 5);
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468 + (day - 1);
}

export function fromDayNumber(dayNumber) {
  const z = dayNumber + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 2 : mp - 10;
  return { year: yoe + era * 400 + (month < 2 ? 1 : 0), month, day };
}

/** 0 = Sunday (1970-01-01 was a Thursday). */
export const weekdayOf = (dayNumber) => (((dayNumber + 4) % 7) + 7) % 7;

export function toISO(dayNumber) {
  const d = fromDayNumber(dayNumber);
  return `${pad(d.year, 4)}-${pad(d.month + 1)}-${pad(d.day)}`;
}

/** Accepts an ISO string, a Date (read through its UTC fields), { year, month, day } or a day number. */
export function parseDay(input) {
  if (typeof input === 'number') return Number.isInteger(input) ? input : null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : toDayNumber(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate());
  }
  if (typeof input === 'string') {
    const text = input.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!m) return null;
    const n = toDayNumber(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return toISO(n) === text ? n : null; // rejects 2026-02-30 and friends
  }
  if (input && typeof input === 'object' && 'year' in input) {
    const n = toDayNumber(input.year, input.month, input.day);
    const back = fromDayNumber(n);
    return back.year === input.year && back.month === input.month && back.day === input.day ? n : null;
  }
  return null;
}

/** Adds months and clamps to the end of the target month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(dayNumber, amount) {
  const d = fromDayNumber(dayNumber);
  const t = normalizeMonth(d.year, d.month + amount);
  return toDayNumber(t.year, t.month, Math.min(d.day, daysInMonth(t.year, t.month)));
}

export const inclusiveDayCount = (a, b) => Math.abs(b - a) + 1;

/** Puts two day numbers in order and reports whether they had to be swapped. */
export function orderRange(a, b) {
  return a <= b ? { start: a, end: b, swapped: false } : { start: b, end: a, swapped: true };
}

export function formatShort(dayNumber) {
  const d = fromDayNumber(dayNumber);
  return `${d.day} ${MONTH_NAMES[d.month].slice(0, 3)} ${d.year}`;
}

export function formatLong(dayNumber) {
  const d = fromDayNumber(dayNumber);
  return `${WEEKDAY_NAMES[weekdayOf(dayNumber)]}, ${d.day} ${MONTH_NAMES[d.month]} ${d.year}`;
}

export function weekdayLabels(weekStart = 0) {
  return Array.from({ length: 7 }, (_, i) => {
    const index = (weekStart + i) % 7;
    return { index, name: WEEKDAY_NAMES[index], short: WEEKDAY_NAMES[index].slice(0, 2) };
  });
}

/** Parses "2026-03-01/2026-03-09" or "2026-03-01 to 2026-03-09" (either order) into ordered day numbers. */
export function parseIntervalText(text) {
  if (typeof text !== 'string') return null;
  const parts = text.trim().split(/\s*(?:\/|\bto\b|–|—|,)\s*/);
  if (parts.length !== 2) return null;
  const a = parseDay(parts[0]);
  const b = parseDay(parts[1]);
  if (a === null || b === null) return null;
  return orderRange(a, b);
}

/** Deterministic 0..1 hash of a day number, used by the demo to scatter event markers. */
export function hashDay(dayNumber, salt = 0) {
  let h = Math.imul((dayNumber | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((salt | 0) + 0x27d4eb2f, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Counts the days in [start, end] for which predicate(dayNumber) is truthy. */
export function countDays(start, end, predicate) {
  let count = 0;
  for (let d = Math.min(start, end); d <= Math.max(start, end); d += 1) if (predicate(d)) count += 1;
  return count;
}

export const PRESET_LABELS = {
  last7: 'Last 7 Days',
  last30: 'Last 30 Days',
  last90: 'Last 90 Days',
  thisMonth: 'This Month',
  lastMonth: 'Last Month',
  thisQuarter: 'This Quarter',
  lastQuarter: 'Last Quarter',
  yearToDate: 'Year to Date',
  next7: 'Next 7 Days',
  next30: 'Next 30 Days',
  season: 'Storm Season to Date'
};

/** Preset ranges as day numbers, derived from the given "today" (never from the real clock). */
export function presetRange(key, today) {
  const t = fromDayNumber(today);
  const q = Math.floor(t.month / 3) * 3;
  switch (key) {
    case 'last7': return { start: today - 6, end: today };
    case 'last30': return { start: today - 29, end: today };
    case 'last90': return { start: today - 89, end: today };
    case 'next7': return { start: today, end: today + 6 };
    case 'next30': return { start: today, end: today + 29 };
    case 'thisMonth': return { start: toDayNumber(t.year, t.month, 1), end: toDayNumber(t.year, t.month + 1, 0) };
    case 'lastMonth': return { start: toDayNumber(t.year, t.month - 1, 1), end: toDayNumber(t.year, t.month, 0) };
    case 'thisQuarter': return { start: toDayNumber(t.year, q, 1), end: toDayNumber(t.year, q + 3, 0) };
    case 'lastQuarter': return { start: toDayNumber(t.year, q - 3, 1), end: toDayNumber(t.year, q, 0) };
    case 'yearToDate': return { start: toDayNumber(t.year, 0, 1), end: today };
    case 'season': {
      // 1 June to today, or to the previous season when today is before June.
      const year = t.month >= 5 ? t.year : t.year - 1;
      return { start: toDayNumber(year, 5, 1), end: today };
    }
    default: return null;
  }
}

function defaultClock() {
  const n = new Date();
  return `${pad(n.getFullYear(), 4)}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}

/* ------------------------------------------------------------------ */
/* Picker engine                                                       */
/* ------------------------------------------------------------------ */

export class WeatherRadarAtlasDateRangePicker {
  /**
   * options.clock          () => ISO string | Date. Defaults to the local calendar day.
   * options.weekStart      0 = Sunday ... 6 = Saturday
   * options.min / max      inclusive bounds (anything parseDay accepts)
   * options.disabledDates  extra dates that cannot be chosen
   * options.presets        preset keys the UI offers
   */
  constructor(options = {}) {
    this.clock = options.clock || defaultClock;
    this.weekStart = ((Number(options.weekStart) || 0) % 7 + 7) % 7;
    this.min = options.min == null ? null : parseDay(options.min);
    this.max = options.max == null ? null : parseDay(options.max);
    this.disabledDates = new Set((options.disabledDates || []).map(parseDay).filter((n) => n !== null));
    this.presets = options.presets || ['last7', 'last30', 'thisMonth', 'lastMonth', 'thisQuarter'];
    this.start = null;
    this.end = null;
    this.phase = 'idle'; // idle -> picking (start chosen) -> done
    this.hover = null;
    const t = fromDayNumber(this.today());
    this.viewYear = t.year;
    this.viewMonth = t.month;
  }

  today() {
    const parsed = parseDay(this.clock());
    if (parsed === null) throw new TypeError('clock() must return an ISO date string or a Date');
    return parsed;
  }

  isDisabled(day) {
    return (this.min !== null && day < this.min) || (this.max !== null && day > this.max) || this.disabledDates.has(day);
  }

  _outOfBounds(day) {
    return (this.min !== null && day < this.min) || (this.max !== null && day > this.max);
  }

  /** The range the grid paints: committed range, or the live preview while picking. */
  _shown() {
    if (this.phase === 'done') return { start: this.start, end: this.end };
    if (this.phase === 'picking') {
      if (this.hover !== null && !this._outOfBounds(this.hover)) {
        const o = orderRange(this.start, this.hover);
        return { start: o.start, end: o.end };
      }
      return { start: this.start, end: this.start };
    }
    return null;
  }

  /** Describes one calendar cell for the current state. */
  cellInfo(n, monthRef = null) {
    const d = fromDayNumber(n);
    const shown = this._shown();
    let edge = null;
    if (shown) {
      if (shown.start === shown.end && n === shown.start) edge = 'single';
      else if (n === shown.start) edge = 'start';
      else if (n === shown.end) edge = 'end';
    }
    return {
      iso: toISO(n),
      dayNumber: n,
      day: d.day,
      month: d.month,
      inMonth: monthRef ? d.month === monthRef.month && d.year === monthRef.year : true,
      weekday: weekdayOf(n),
      today: n === this.today(),
      disabled: this.isDisabled(n),
      edge,
      selected: edge !== null,
      inRange: shown ? n >= shown.start && n <= shown.end : false,
      preview: this.phase === 'picking' && this.hover !== null && shown !== null && n >= shown.start && n <= shown.end
    };
  }

  /** Builds the grid for a month and makes it the visible month (unless keepView). fixedRows pads to six weeks. */
  renderMonth(year, month, options = {}) {
    const m = normalizeMonth(year, month);
    if (!options.keepView) {
      this.viewYear = m.year;
      this.viewMonth = m.month;
    }
    const first = toDayNumber(m.year, m.month, 1);
    const offset = (weekdayOf(first) - this.weekStart + 7) % 7;
    const length = daysInMonth(m.year, m.month);
    const rows = options.fixedRows ? 6 : Math.ceil((offset + length) / 7);
    const weeks = [];
    for (let r = 0; r < rows; r += 1) {
      const row = [];
      for (let c = 0; c < 7; c += 1) row.push(this.cellInfo(first - offset + r * 7 + c, m));
      weeks.push(row);
    }
    return { year: m.year, month: m.month, label: `${MONTH_NAMES[m.month]} ${m.year}`, weekdays: weekdayLabels(this.weekStart), weeks };
  }

  _reject(message) {
    return { ok: false, status: 'rejected', message, range: this.getSelectedRange() };
  }

  /** First pick = start, second = end (swapped when earlier), third pick starts over. */
  selectDate(date) {
    const day = parseDay(date);
    if (day === null) return this._reject('That is not a valid date.');
    if (this.isDisabled(day)) return this._reject(`${formatShort(day)} is outside the allowed dates.`);
    this.hover = null;
    if (this.phase === 'picking') {
      const o = orderRange(this.start, day);
      this.start = o.start;
      this.end = o.end;
      this.phase = 'done';
      return { ok: true, status: 'complete', swapped: o.swapped, message: this.describe(), range: this.getSelectedRange() };
    }
    this.start = day;
    this.end = null;
    this.phase = 'picking';
    return { ok: true, status: 'start', swapped: false, message: this.describe(), range: this.getSelectedRange() };
  }

  /** Sets the hover preview. Only has an effect while picking. */
  hoverDate(date) {
    const day = date === null ? null : parseDay(date);
    this.hover = this.phase === 'picking' ? day : null;
    return this.hover;
  }

  /** Commits a whole range at once (typed input). Both ends must be selectable. */
  setRange(a, b) {
    const x = parseDay(a);
    const y = parseDay(b);
    if (x === null || y === null) return this._reject('Enter two valid dates.');
    const o = orderRange(x, y);
    if (this.isDisabled(o.start) || this.isDisabled(o.end)) return this._reject('Both dates must be inside the allowed window.');
    this.start = o.start;
    this.end = o.end;
    this.phase = 'done';
    this.hover = null;
    const v = fromDayNumber(o.start);
    this.viewYear = v.year;
    this.viewMonth = v.month;
    return { ok: true, status: 'range', swapped: o.swapped, message: this.describe(), range: this.getSelectedRange() };
  }

  /** Clips a preset to [min, max] and walks the ends inwards until both are selectable. */
  _fit(range) {
    let { start, end } = range;
    if (this.min !== null && start < this.min) start = this.min;
    if (this.max !== null && end > this.max) end = this.max;
    while (start <= end && this.isDisabled(start)) start += 1;
    while (end >= start && this.isDisabled(end)) end -= 1;
    return start <= end ? { start, end } : null;
  }

  applyPreset(presetKey) {
    const raw = presetRange(presetKey, this.today());
    if (!raw) return this._reject(`Unknown preset "${presetKey}".`);
    const range = this._fit(raw);
    if (!range) return this._reject(`${PRESET_LABELS[presetKey] || presetKey} has no selectable days.`);
    this.start = range.start;
    this.end = range.end;
    this.phase = 'done';
    this.hover = null;
    const v = fromDayNumber(range.start);
    this.viewYear = v.year;
    this.viewMonth = v.month;
    return { ok: true, status: 'preset', preset: presetKey, message: this.describe(), range: this.getSelectedRange() };
  }

  /** Key of the preset that matches the committed range exactly, or null. */
  activePreset() {
    if (this.phase !== 'done') return null;
    for (const key of this.presets) {
      const raw = presetRange(key, this.today());
      const fit = raw && this._fit(raw);
      if (fit && fit.start === this.start && fit.end === this.end) return key;
    }
    return null;
  }

  getSelectedRange() {
    const done = this.phase === 'done';
    return {
      start: this.start === null ? null : toISO(this.start),
      end: done ? toISO(this.end) : null,
      days: done ? inclusiveDayCount(this.start, this.end) : 0,
      interval: done ? `${toISO(this.start)}/${toISO(this.end)}` : null,
      complete: done,
      phase: this.phase
    };
  }

  /** Sentence for the live region. */
  describe() {
    if (this.phase === 'idle') return 'No dates chosen yet.';
    if (this.phase === 'picking') return `Start date ${formatLong(this.start)}. Now choose an end date.`;
    const n = inclusiveDayCount(this.start, this.end);
    return `Range ${formatLong(this.start)} to ${formatLong(this.end)}, ${n} ${n === 1 ? 'day' : 'days'}.`;
  }

  clear() {
    this.start = null;
    this.end = null;
    this.phase = 'idle';
    this.hover = null;
  }

  /** Escape while picking: drops the half-finished pick. Returns true when something was cancelled. */
  cancelPick() {
    if (this.phase !== 'picking') return false;
    this.clear();
    return true;
  }

  setWeekStart(weekStart) {
    this.weekStart = ((Number(weekStart) || 0) % 7 + 7) % 7;
  }

  shiftMonth(amount) {
    const m = normalizeMonth(this.viewYear, this.viewMonth + amount);
    this.viewYear = m.year;
    this.viewMonth = m.month;
    return m;
  }

  /** True when the visible month may move by `amount` and still touch [min, max]. */
  canShift(amount) {
    const m = normalizeMonth(this.viewYear, this.viewMonth + amount);
    const first = toDayNumber(m.year, m.month, 1);
    const last = toDayNumber(m.year, m.month + 1, 0);
    return !((this.min !== null && last < this.min) || (this.max !== null && first > this.max));
  }

  /** Pure keyboard map: the day number focus moves to for `key`, clamped to [min, max]. */
  nextFocus(from, key, shift = false) {
    const day = parseDay(from);
    if (day === null) return null;
    const col = (weekdayOf(day) - this.weekStart + 7) % 7;
    let n;
    switch (key) {
      case 'ArrowLeft': n = day - 1; break;
      case 'ArrowRight': n = day + 1; break;
      case 'ArrowUp': n = day - 7; break;
      case 'ArrowDown': n = day + 7; break;
      case 'Home': n = day - col; break;
      case 'End': n = day + (6 - col); break;
      case 'PageUp': n = addMonths(day, shift ? -12 : -1); break;
      case 'PageDown': n = addMonths(day, shift ? 12 : 1); break;
      default: return null;
    }
    if (this.min !== null && n < this.min) n = this.min;
    if (this.max !== null && n > this.max) n = this.max;
    return n;
  }
}

/* ------------------------------------------------------------------ */
/* Browser UI (only runs when [data-date-range-picker] exists)         */
/* ------------------------------------------------------------------ */

function node(doc, tag, className, text) {
  const n = doc.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

/**
 * Wires a picker engine to the markup. Everything is found through data-role.
 * The month grids are built once per visible month; hovering, clicking and range
 * changes only patch classes on the existing buttons. Nothing is re-created while the
 * pointer moves, so a click that starts on a day always lands on that same day.
 */
export function mountPicker(doc, picker, config) {
  const root = doc.querySelector('[data-date-range-picker]');
  if (!root) return null;
  const q = (role) => root.querySelector(`[data-role="${role}"]`);
  const monthsHost = q('months');
  const presetsHost = q('presets');
  const isoEl = q('iso');
  const daysEl = q('days');
  const summaryEl = q('summary');
  const liveEl = q('live');
  const prevBtn = q('prev');
  const nextBtn = q('next');
  const clearBtn = q('clear');
  const typedForm = q('typed-form');
  const typedInput = q('typed-input');
  const typedError = q('typed-error');
  const weekButtons = [...root.querySelectorAll('[data-weekstart]')];
  const T = config.text;
  const monthCount = config.months || 1;

  let focusDay = picker.today();
  if (picker.isDisabled(focusDay)) focusDay = picker.max !== null && focusDay > picker.max ? picker.max : picker.min !== null && focusDay < picker.min ? picker.min : focusDay;
  let cells = new Map(); // dayNumber -> { td, btn }
  let panels = [];
  let lastLabelKey = '';

  const visibleBounds = () => {
    const first = toDayNumber(picker.viewYear, picker.viewMonth, 1);
    return { first, last: toDayNumber(picker.viewYear, picker.viewMonth + monthCount, 0) };
  };

  function announce(message) {
    if (!liveEl || !message) return;
    liveEl.textContent = message;
  }

  function build() {
    monthsHost.replaceChildren();
    cells = new Map();
    panels = [];
    for (let i = 0; i < monthCount; i += 1) {
      const model = picker.renderMonth(picker.viewYear, picker.viewMonth + i, { fixedRows: config.fixedRows, keepView: true });
      const panel = node(doc, 'div', 'month');
      const id = `month-title-${i}`;
      panel.appendChild(node(doc, 'h3', 'month__title', model.label)).id = id;
      const table = node(doc, 'table', 'month__grid');
      table.setAttribute('role', 'grid');
      table.setAttribute('aria-labelledby', id);
      const head = node(doc, 'tr');
      for (const w of model.weekdays) {
        const th = node(doc, 'th', 'month__weekday', w.short);
        th.setAttribute('scope', 'col');
        th.setAttribute('abbr', w.name);
        head.appendChild(th);
      }
      const thead = node(doc, 'thead');
      thead.appendChild(head);
      const body = node(doc, 'tbody');
      for (const week of model.weeks) {
        const tr = node(doc, 'tr');
        for (const info of week) {
          const td = node(doc, 'td', 'month__cell');
          td.setAttribute('role', 'gridcell');
          if (info.inMonth) {
            const btn = node(doc, 'button', 'day', String(info.day));
            btn.type = 'button';
            btn.dataset.day = String(info.dayNumber);
            btn.tabIndex = -1;
            td.appendChild(btn);
            cells.set(info.dayNumber, { td, btn });
          } else {
            td.classList.add('is-outside');
            td.setAttribute('aria-hidden', 'true');
          }
          tr.appendChild(td);
        }
        body.appendChild(tr);
      }
      table.append(thead, body);
      panel.appendChild(table);
      monthsHost.appendChild(panel);
      panels.push({ model, table });
    }
  }

  function describeCell(info, day) {
    const parts = [formatLong(day)];
    if (info.today) parts.push(T.todayWord);
    if (info.edge === 'start') parts.push(T.startWord);
    else if (info.edge === 'end') parts.push(T.endWord);
    else if (info.edge === 'single') parts.push(T.startWord);
    else if (info.inRange) parts.push(T.inRangeWord);
    const mark = config.markers ? config.markers(day) : null;
    if (mark) parts.push(mark.label);
    if (info.disabled) parts.push(T.unavailableWord);
    return parts.join(', ');
  }

  /** Patches classes and labels in place. Safe to call on every pointer move. */
  function paint() {
    const today = picker.today();
    for (const [day, { td, btn }] of cells) {
      const info = picker.cellInfo(day);
      td.classList.toggle('is-in-range', info.inRange);
      td.classList.toggle('is-preview', info.preview);
      td.classList.toggle('is-start', info.edge === 'start');
      td.classList.toggle('is-end', info.edge === 'end');
      td.classList.toggle('is-single', info.edge === 'single');
      td.classList.toggle('is-weekend', info.weekday === 0 || info.weekday === 6);
      td.setAttribute('aria-selected', String(info.selected || info.inRange));
      btn.classList.toggle('is-today', day === today);
      btn.classList.toggle('is-disabled', info.disabled);
      btn.setAttribute('aria-disabled', String(info.disabled));
      btn.tabIndex = day === focusDay ? 0 : -1;
      const mark = config.markers ? config.markers(day) : null;
      if (mark) btn.dataset.mark = mark.kind;
      else delete btn.dataset.mark;
      btn.setAttribute('aria-label', describeCell(info, day));
    }
    paintReadout();
    paintPresets();
    paintNav();
  }

  function paintReadout() {
    const r = picker.getSelectedRange();
    if (r.complete) {
      isoEl.textContent = r.interval;
      daysEl.textContent = `${r.days} ${r.days === 1 ? 'day' : 'days'}`;
      summaryEl.textContent = config.summarize(picker.start, picker.end);
    } else if (r.phase === 'picking') {
      isoEl.textContent = `${r.start}/...`;
      daysEl.textContent = T.pickingDays;
      summaryEl.textContent = T.pickingSummary;
    } else {
      isoEl.textContent = T.emptyIso;
      daysEl.textContent = T.emptyDays;
      summaryEl.textContent = T.emptySummary;
    }
    if (clearBtn) clearBtn.disabled = r.phase === 'idle';
  }

  function paintPresets() {
    if (!presetsHost) return;
    const active = picker.activePreset();
    for (const btn of presetsHost.querySelectorAll('button')) btn.setAttribute('aria-pressed', String(btn.dataset.preset === active));
  }

  function paintNav() {
    prevBtn.disabled = !picker.canShift(-1);
    nextBtn.disabled = !picker.canShift(monthCount);
    const key = panels.map((p) => p.model.label).join(' / ');
    if (key !== lastLabelKey) {
      lastLabelKey = key;
      root.querySelector('[data-role="range-title"]')?.replaceChildren(doc.createTextNode(key));
    }
  }

  function render({ keepFocus = false } = {}) {
    const hadFocus = keepFocus && monthsHost.contains(doc.activeElement);
    build();
    paint();
    if (hadFocus) focusCell(focusDay);
  }

  function focusCell(day) {
    const hit = cells.get(day);
    if (hit) hit.btn.focus();
  }

  /** Makes sure `day` is on screen, then rebuilds if the visible months had to change. */
  function showDay(day) {
    const { first, last } = visibleBounds();
    if (day >= first && day <= last) return false;
    const d = fromDayNumber(day);
    if (day < first) {
      picker.viewYear = d.year;
      picker.viewMonth = d.month;
    } else {
      const m = normalizeMonth(d.year, d.month - (monthCount - 1));
      picker.viewYear = m.year;
      picker.viewMonth = m.month;
    }
    return true;
  }

  function setFocus(day, { move = true } = {}) {
    focusDay = day;
    const rebuilt = showDay(day);
    if (rebuilt) {
      render();
    } else {
      for (const [d, { btn }] of cells) btn.tabIndex = d === focusDay ? 0 : -1;
    }
    if (move) focusCell(day);
  }

  function choose(day) {
    focusDay = day;
    const result = picker.selectDate(day);
    paint();
    announce(result.message);
    if (result.ok && result.status === 'complete' && config.onChange) config.onChange(result.range);
    return result;
  }

  /* ---------------- events ---------------- */

  monthsHost.addEventListener('click', (event) => {
    const btn = event.target.closest('button.day');
    if (!btn || !monthsHost.contains(btn)) return;
    const day = Number(btn.dataset.day);
    if (btn.getAttribute('aria-disabled') === 'true') {
      announce(`${formatShort(day)} ${T.unavailableSentence}`);
      return;
    }
    choose(day);
  });

  monthsHost.addEventListener('pointerover', (event) => {
    const btn = event.target.closest('button.day');
    if (!btn) return;
    if (picker.phase !== 'picking') return;
    const day = Number(btn.dataset.day);
    if (picker.hover === day) return;
    picker.hoverDate(day);
    paint();
  });

  monthsHost.addEventListener('pointerleave', () => {
    if (picker.hover === null) return;
    picker.hoverDate(null);
    paint();
  });

  monthsHost.addEventListener('focusin', (event) => {
    const btn = event.target.closest('button.day');
    if (!btn) return;
    focusDay = Number(btn.dataset.day);
    for (const [d, c] of cells) c.btn.tabIndex = d === focusDay ? 0 : -1;
    // keyboard users get the same live preview as the mouse
    if (picker.phase === 'picking' && picker.hover !== focusDay) {
      picker.hoverDate(focusDay);
      paint();
    }
  });

  monthsHost.addEventListener('keydown', (event) => {
    const btn = event.target.closest('button.day');
    if (!btn) return;
    if (event.key === 'Escape') {
      if (picker.cancelPick()) {
        paint();
        announce(T.cancelled);
        event.preventDefault();
      }
      return;
    }
    const next = picker.nextFocus(Number(btn.dataset.day), event.key, event.shiftKey);
    if (next === null) return;
    event.preventDefault();
    setFocus(next);
    if (picker.phase === 'picking') {
      picker.hoverDate(next);
      paint();
    }
  });

  function navigate(amount) {
    picker.shiftMonth(amount);
    const { first, last } = visibleBounds();
    // keep the roving tab stop on a day that is still on screen
    if (focusDay < first || focusDay > last) focusDay = Math.min(last, Math.max(first, addMonths(focusDay, amount)));
    render();
    announce(panels.map((p) => p.model.label).join(' and '));
  }
  prevBtn.addEventListener('click', () => navigate(-1));
  nextBtn.addEventListener('click', () => navigate(1));

  if (presetsHost) {
    for (const key of picker.presets) {
      const btn = node(doc, 'button', 'preset', PRESET_LABELS[key] || key);
      btn.type = 'button';
      btn.dataset.preset = key;
      btn.setAttribute('aria-pressed', 'false');
      presetsHost.appendChild(btn);
    }
    presetsHost.addEventListener('click', (event) => {
      const btn = event.target.closest('button.preset');
      if (!btn) return;
      const result = picker.applyPreset(btn.dataset.preset);
      if (result.ok) {
        focusDay = picker.start;
        render();
        if (config.onChange) config.onChange(result.range);
      }
      announce(result.message);
    });
  }

  clearBtn?.addEventListener('click', () => {
    picker.clear();
    paint();
    announce(T.cleared);
  });

  for (const btn of weekButtons) {
    btn.addEventListener('click', () => {
      picker.setWeekStart(Number(btn.dataset.weekstart));
      for (const b of weekButtons) b.setAttribute('aria-pressed', String(b === btn));
      render();
      announce(`${T.weekStartPrefix} ${WEEKDAY_NAMES[picker.weekStart]}.`);
    });
  }

  typedForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const parsed = parseIntervalText(typedInput.value);
    if (!parsed) {
      typedInput.setAttribute('aria-invalid', 'true');
      typedError.textContent = T.typedInvalid;
      return;
    }
    const result = picker.setRange(parsed.start, parsed.end);
    if (!result.ok) {
      typedInput.setAttribute('aria-invalid', 'true');
      typedError.textContent = result.message;
      return;
    }
    typedInput.removeAttribute('aria-invalid');
    typedError.textContent = '';
    focusDay = picker.start;
    render();
    announce(result.message);
    if (config.onChange) config.onChange(result.range);
  });

  render();
  return { picker, render, paint, announce, cells: () => cells };
}

/* ------------------------------------------------------------------ */
/* Page boot                                                           */
/* ------------------------------------------------------------------ */

function boot() {
  const today = parseDay(defaultClock());
  const picker = new WeatherRadarAtlasDateRangePicker({
    clock: () => toISO(today),
    weekStart: PAGE.weekStart,
    min: PAGE.min(today),
    max: PAGE.max(today),
    presets: PAGE.presets
  });
  if (PAGE.viewOffset) picker.shiftMonth(PAGE.viewOffset);
  const ui = mountPicker(document, picker, PAGE);
  window.dateRangePicker = { picker, ui };
  return ui;
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && document.querySelector('[data-date-range-picker]')) {
  boot();
}
