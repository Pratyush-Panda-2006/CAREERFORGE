/* DeveloperPortfolioDateRangePicker: zero-dependency calendar date range picker (ES module). */
/* Date range engine: pure functions on UTC day numbers (days since 1970-01-01).
   No local-time Date maths anywhere, so DST shifts can never move a day. */

const MS_PER_DAY = 86400000;

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const PRESET_LABELS = {
  last7: 'Last 7 Days',
  last30: 'Last 30 Days',
  thisMonth: 'This Month',
  lastMonth: 'Last Month',
  thisQuarter: 'This Quarter',
  lastQuarter: 'Last Quarter',
  yearToDate: 'Year to Date',
  next7: 'Next 7 Days',
  next30: 'Next 30 Days',
  next90: 'Next 90 Days',
  term1y: '12-Month Term'
};

const pad = (n, width = 2) => String(n).padStart(width, '0');

export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Fold any month index (negative or above 11) into a real { year, month }. */
export function normalizeMonth(year, month) {
  const total = year * 12 + month;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

export function daysInMonth(year, month) {
  const m = normalizeMonth(year, month);
  if (m.month === 1) return isLeapYear(m.year) ? 29 : 28;
  return [4, 6, 9, 11].includes(m.month + 1) ? 30 : 31;
}

export function toDayNumber(year, month, day) {
  const t = new Date(0);
  t.setUTCFullYear(year, month, day);
  return Math.floor(t.getTime() / MS_PER_DAY);
}

export function fromDayNumber(dayNumber) {
  const t = new Date(dayNumber * MS_PER_DAY);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth(), day: t.getUTCDate() };
}

/** 0 = Sunday. 1970-01-01 (day 0) was a Thursday. */
export const weekdayOf = (dayNumber) => (((dayNumber + 4) % 7) + 7) % 7;

export function toISO(dayNumber) {
  const d = fromDayNumber(dayNumber);
  return `${pad(d.year, 4)}-${pad(d.month + 1)}-${pad(d.day)}`;
}

/** Accepts an ISO string, a Date (read through its UTC fields), { year, month, day } or a day number. */
export function parseDay(input) {
  if (typeof input === 'number') return Number.isInteger(input) ? input : null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime())
      ? null
      : toDayNumber(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate());
  }
  if (typeof input === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
    if (!m) return null;
    const n = toDayNumber(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return toISO(n) === input.trim() ? n : null;
  }
  if (input && typeof input === 'object' && 'year' in input) {
    const n = toDayNumber(input.year, input.month, input.day);
    const back = fromDayNumber(n);
    return back.year === input.year && back.month === input.month && back.day === input.day ? n : null;
  }
  return null;
}

/** Month arithmetic that clamps to the end of the target month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(dayNumber, amount) {
  const d = fromDayNumber(dayNumber);
  const target = normalizeMonth(d.year, d.month + amount);
  return toDayNumber(target.year, target.month, Math.min(d.day, daysInMonth(target.year, target.month)));
}

export const inclusiveDayCount = (a, b) => Math.abs(b - a) + 1;

/** Put two day numbers in order; reports whether they were swapped. */
export function orderRange(a, b) {
  return a <= b ? { start: a, end: b, swapped: false } : { start: b, end: a, swapped: true };
}

export function formatShort(dayNumber) {
  const d = fromDayNumber(dayNumber);
  return `${d.day} ${MONTH_NAMES[d.month].slice(0, 3)} ${d.year}`;
}

export function formatLong(dayNumber) {
  const d = fromDayNumber(dayNumber);
  return `${WEEKDAY_NAMES[weekdayOf(dayNumber)]} ${d.day} ${MONTH_NAMES[d.month]} ${d.year}`;
}

export function weekdayLabels(weekStart = 0) {
  return Array.from({ length: 7 }, (_, i) => {
    const index = (weekStart + i) % 7;
    return { index, name: WEEKDAY_NAMES[index], short: WEEKDAY_NAMES[index].slice(0, 2) };
  });
}

/** Whole calendar months plus leftover days between two dates, end inclusive. */
export function describeSpan(start, end) {
  const days = inclusiveDayCount(start, end);
  let months = 0;
  while (addMonths(start, months + 1) <= end + 1) months += 1;
  const rest = end + 1 - addMonths(start, months);
  return { days, weeks: Math.floor(days / 7), months, extraDays: rest };
}

/** Count Monday to Friday days in [start, end], skipping any day numbers in `skip`. */
export function countBusinessDays(start, end, skip = []) {
  const skipSet = new Set(skip);
  let count = 0;
  for (let d = start; d <= end; d += 1) {
    const w = weekdayOf(d);
    if (w !== 0 && w !== 6 && !skipSet.has(d)) count += 1;
  }
  return count;
}

/** Presets are computed from a day number for "today", never from the real clock. */
export function presetRange(key, today) {
  const t = fromDayNumber(today);
  const quarterStart = Math.floor(t.month / 3) * 3;
  switch (key) {
    case 'last7': return { start: today - 6, end: today };
    case 'last30': return { start: today - 29, end: today };
    case 'next7': return { start: today, end: today + 6 };
    case 'next30': return { start: today, end: today + 29 };
    case 'next90': return { start: today, end: today + 89 };
    case 'thisMonth':
      return { start: toDayNumber(t.year, t.month, 1), end: toDayNumber(t.year, t.month + 1, 0) };
    case 'lastMonth':
      return { start: toDayNumber(t.year, t.month - 1, 1), end: toDayNumber(t.year, t.month, 0) };
    case 'thisQuarter':
      return { start: toDayNumber(t.year, quarterStart, 1), end: toDayNumber(t.year, quarterStart + 3, 0) };
    case 'lastQuarter':
      return { start: toDayNumber(t.year, quarterStart - 3, 1), end: toDayNumber(t.year, quarterStart, 0) };
    case 'yearToDate': return { start: toDayNumber(t.year, 0, 1), end: today };
    case 'term1y': return { start: today, end: addMonths(today, 12) - 1 };
    default: return null;
  }
}

function defaultClock() {
  const n = new Date();
  return `${pad(n.getFullYear(), 4)}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}

export class DeveloperPortfolioDateRangePicker {
  /**
   * options.clock      () => ISO string | Date (UTC fields). Defaults to the local calendar day.
   * options.weekStart  0 = Sunday, 1 = Monday ...
   * options.min / max  inclusive bounds (anything parseDay accepts)
   * options.disabledDates    list of dates that cannot be chosen as an end of the range
   * options.disabledWeekdays list of weekday numbers that cannot be chosen as an end of the range
   * options.presets    preset keys offered in the UI
   */
  constructor(options = {}) {
    this.clock = options.clock || defaultClock;
    this.weekStart = ((options.weekStart || 0) % 7 + 7) % 7;
    this.min = options.min == null ? null : parseDay(options.min);
    this.max = options.max == null ? null : parseDay(options.max);
    this.disabledDates = new Set((options.disabledDates || []).map(parseDay).filter((n) => n !== null));
    this.disabledWeekdays = new Set(options.disabledWeekdays || []);
    this.presets = options.presets || ['last7', 'last30', 'thisMonth', 'lastMonth', 'thisQuarter'];
    this.snapPresets = options.snapPresets !== false;
    this.start = null;
    this.end = null;
    this.phase = 'idle'; // idle -> picking (start chosen) -> done
    this.hover = null;
    const t = fromDayNumber(this.today());
    this.viewYear = t.year;
    this.viewMonth = t.month;
    this.message = '';
  }

  today() {
    const parsed = parseDay(this.clock());
    if (parsed === null) throw new TypeError('clock() must return an ISO date string or a Date');
    return parsed;
  }

  isDisabled(day) {
    if (this.min !== null && day < this.min) return true;
    if (this.max !== null && day > this.max) return true;
    return this.disabledDates.has(day) || this.disabledWeekdays.has(weekdayOf(day));
  }

  _outOfBounds(day) {
    return (this.min !== null && day < this.min) || (this.max !== null && day > this.max);
  }

  /** Build the grid for a month and make it the visible month. Six rows when fixedRows is true. */
  renderMonth(year, month, options = {}) {
    const m = normalizeMonth(year, month);
    this.viewYear = m.year;
    this.viewMonth = m.month;
    const first = toDayNumber(m.year, m.month, 1);
    const offset = (weekdayOf(first) - this.weekStart + 7) % 7;
    const length = daysInMonth(m.year, m.month);
    const rows = options.fixedRows ? 6 : Math.ceil((offset + length) / 7);
    const today = this.today();
    const shown = this._shownRange();
    const weeks = [];
    for (let r = 0; r < rows; r += 1) {
      const row = [];
      for (let c = 0; c < 7; c += 1) {
        const n = first - offset + r * 7 + c;
        const d = fromDayNumber(n);
        const inRange = shown ? n >= shown.start && n <= shown.end : false;
        let edge = null;
        if (shown) {
          if (shown.start === shown.end && n === shown.start) edge = 'single';
          else if (n === shown.start) edge = 'start';
          else if (n === shown.end) edge = 'end';
        }
        row.push({
          iso: toISO(n),
          dayNumber: n,
          day: d.day,
          month: d.month,
          inMonth: d.month === m.month && d.year === m.year,
          weekday: weekdayOf(n),
          today: n === today,
          disabled: this.isDisabled(n),
          selected: edge !== null,
          edge,
          inRange,
          preview: this.phase === 'picking' && this.hover !== null && inRange
        });
      }
      weeks.push(row);
    }
    return {
      year: m.year,
      month: m.month,
      label: `${MONTH_NAMES[m.month]} ${m.year}`,
      weekdays: weekdayLabels(this.weekStart),
      weeks
    };
  }

  /** What the grid paints: the committed range, or the live preview while picking. */
  _shownRange() {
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

  _reject(message) {
    this.message = message;
    return { ok: false, status: 'rejected', message, range: this.getSelectedRange() };
  }

  /** First click sets the start, second sets the end (swapped when earlier), third starts over. */
  selectDate(date) {
    const day = parseDay(date);
    if (day === null) return this._reject('That is not a valid date.');
    if (this.isDisabled(day)) return this._reject(`${formatShort(day)} cannot be selected.`);
    this.hover = null;
    if (this.phase === 'picking') {
      const o = orderRange(this.start, day);
      this.start = o.start;
      this.end = o.end;
      this.phase = 'done';
      this.message = this.describe();
      return { ok: true, status: 'complete', swapped: o.swapped, message: this.message, range: this.getSelectedRange() };
    }
    this.start = day;
    this.end = null;
    this.phase = 'picking';
    this.message = this.describe();
    return { ok: true, status: 'start', swapped: false, message: this.message, range: this.getSelectedRange() };
  }

  hoverDate(date) {
    const day = date === null ? null : parseDay(date);
    this.hover = this.phase === 'picking' ? day : null;
    return this.hover;
  }

  /** Move an end of a preset inwards until it lands on a selectable day. */
  _snap(range) {
    let { start, end } = range;
    if (this.min !== null && start < this.min) start = this.min;
    if (this.max !== null && end > this.max) end = this.max;
    if (this.snapPresets) {
      while (start <= end && this.isDisabled(start)) start += 1;
      while (end >= start && this.isDisabled(end)) end -= 1;
    }
    return start <= end && !this.isDisabled(start) && !this.isDisabled(end) ? { start, end } : null;
  }

  applyPreset(presetKey) {
    const raw = presetRange(presetKey, this.today());
    if (!raw) return this._reject(`Unknown preset "${presetKey}".`);
    const range = this._snap(raw);
    if (!range) return this._reject(`${PRESET_LABELS[presetKey] || presetKey} has no selectable days.`);
    this.start = range.start;
    this.end = range.end;
    this.phase = 'done';
    this.hover = null;
    const v = fromDayNumber(range.start);
    this.viewYear = v.year;
    this.viewMonth = v.month;
    this.message = this.describe();
    return { ok: true, status: 'preset', preset: presetKey, message: this.message, range: this.getSelectedRange() };
  }

  /** Which preset (if any) matches the committed range exactly. */
  activePreset() {
    if (this.phase !== 'done') return null;
    for (const key of this.presets) {
      const raw = presetRange(key, this.today());
      const range = raw && this._snap(raw);
      if (range && range.start === this.start && range.end === this.end) return key;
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

  /** Sentence for the aria-live region. */
  describe() {
    if (this.phase === 'idle') return 'No dates selected.';
    if (this.phase === 'picking') return `Start ${formatLong(this.start)} chosen. Pick an end date.`;
    const n = inclusiveDayCount(this.start, this.end);
    return `Selected ${formatLong(this.start)} to ${formatLong(this.end)}, ${n} ${n === 1 ? 'day' : 'days'}.`;
  }

  clear() {
    this.start = null;
    this.end = null;
    this.phase = 'idle';
    this.hover = null;
    this.message = this.describe();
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

  /** Can the visible month move by `amount` without leaving [min, max]? */
  canShift(amount) {
    const m = normalizeMonth(this.viewYear, this.viewMonth + amount);
    const first = toDayNumber(m.year, m.month, 1);
    const last = toDayNumber(m.year, m.month + 1, 0);
    return !((this.min !== null && last < this.min) || (this.max !== null && first > this.max));
  }

  /** Pure keyboard map: where does focus go from `from` for this key? Clamped to [min, max]. */
  nextFocus(from, key, shift = false) {
    const day = parseDay(from);
    if (day === null) return null;
    let n = day;
    const col = (weekdayOf(day) - this.weekStart + 7) % 7;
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

/* ---------------------------------------------------------------- DOM layer */

const ABBR_WEEKDAY = (name) => name.slice(0, 3);

function el(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Wires a picker to the markup in the page. Everything is looked up through
 * data-role attributes. config.onChange(info) lets each page react to a range,
 * config.markers(dayNumber) returns CSS classes for small dots on a day.
 */
export function mountPicker(doc, picker, config = {}) {
  const root = doc.querySelector('[data-date-range-picker]');
  if (!root) return null;
  const q = (role) => root.querySelector(`[data-role="${role}"]`);
  const grid = q('grid');
  const title = q('month-title');
  const live = q('live');
  let focusDay = picker.today();
  let builtKey = '';
  let lastState = '';
  let cellMap = new Map();

  const clampFocus = (n) => {
    if (picker.min !== null && n < picker.min) return picker.min;
    if (picker.max !== null && n > picker.max) return picker.max;
    return n;
  };
  focusDay = clampFocus(focusDay);

  function build(model) {
    grid.textContent = '';
    cellMap = new Map();
    const head = el(doc, 'thead');
    const headRow = el(doc, 'tr');
    headRow.setAttribute('role', 'row');
    model.weekdays.forEach((w) => {
      const th = el(doc, 'th', 'drp-wd', ABBR_WEEKDAY(w.name));
      th.setAttribute('role', 'columnheader');
      th.setAttribute('abbr', w.name);
      th.scope = 'col';
      headRow.appendChild(th);
    });
    head.appendChild(headRow);
    grid.appendChild(head);
    const body = el(doc, 'tbody');
    model.weeks.forEach((week) => {
      const tr = el(doc, 'tr');
      tr.setAttribute('role', 'row');
      week.forEach((cell) => {
        const td = el(doc, 'td', 'drp-cell');
        td.setAttribute('role', 'gridcell');
        const btn = el(doc, 'button', 'drp-day');
        btn.type = 'button';
        btn.tabIndex = -1;
        btn.dataset.iso = cell.iso;
        td.appendChild(btn);
        tr.appendChild(td);
        cellMap.set(cell.iso, { td, btn });
      });
      body.appendChild(tr);
    });
    grid.appendChild(body);
  }

  function paint(model) {
    model.weeks.flat().forEach((cell) => {
      const { td, btn } = cellMap.get(cell.iso);
      const markers = config.markers ? config.markers(cell.dayNumber) : [];
      let numNode = btn.firstChild;
      if (!numNode) {
        numNode = el(doc, 'span', 'drp-num');
        btn.append(numNode, el(doc, 'span', 'drp-dots'));
      }
      if (numNode.textContent !== String(cell.day)) numNode.textContent = String(cell.day);
      // Nodes inside the button are only touched when their content changes, otherwise a re-render
      // between mousedown and mouseup would detach the click target and swallow the click.
      const dotsNode = btn.lastChild;
      const markerKey = markers.join(' ');
      if (dotsNode.dataset.m !== markerKey) {
        dotsNode.dataset.m = markerKey;
        dotsNode.textContent = '';
        markers.slice(0, 3).forEach((m) => dotsNode.appendChild(el(doc, 'i', `drp-dot ${m}`)));
      }
      const classes = ['drp-day'];
      if (!cell.inMonth) classes.push('is-outside');
      if (cell.today) classes.push('is-today');
      if (cell.disabled) classes.push('is-disabled');
      if (cell.inRange) classes.push('is-in-range');
      if (cell.preview) classes.push('is-preview');
      if (cell.edge) classes.push(`is-${cell.edge}`);
      btn.className = classes.join(' ');
      td.className = `drp-cell${cell.inRange ? ' band' : ''}${cell.edge === 'start' || cell.edge === 'single' ? ' band-start' : ''}${cell.edge === 'end' || cell.edge === 'single' ? ' band-end' : ''}`;
      if (cell.disabled) btn.setAttribute('aria-disabled', 'true');
      else btn.removeAttribute('aria-disabled');
      btn.tabIndex = cell.iso === toISO(focusDay) ? 0 : -1;
      td.setAttribute('aria-selected', cell.selected ? 'true' : 'false');
      let label = formatLong(cell.dayNumber);
      if (cell.today) label += ', today';
      if (cell.edge === 'start') label += ', range start';
      if (cell.edge === 'end') label += ', range end';
      if (cell.edge === 'single') label += ', range start and end';
      if (cell.disabled) label += ', unavailable';
      if (config.describeDay) label += config.describeDay(cell.dayNumber);
      btn.setAttribute('aria-label', label);
      if (cell.today) btn.setAttribute('aria-current', 'date');
      else btn.removeAttribute('aria-current');
    });
  }

  function writeReadout() {
    const range = picker.getSelectedRange();
    const set = (role, text) => {
      const node = q(role);
      if (node) node.textContent = text;
    };
    set('start', picker.start === null ? 'Not set' : formatShort(picker.start));
    set('end', picker.phase === 'done' ? formatShort(picker.end) : 'Not set');
    set('days', picker.phase === 'done' ? `${range.days} ${range.days === 1 ? 'day' : 'days'}` : '0 days');
    set('iso', range.interval || 'No range selected');
    const active = picker.activePreset();
    root.querySelectorAll('[data-preset]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.preset === active ? 'true' : 'false');
    });
    const prev = q('prev');
    const next = q('next');
    if (prev) prev.disabled = !picker.canShift(-1);
    if (next) next.disabled = !picker.canShift(1);
    if (live) live.textContent = picker.message || picker.describe();
    const stateKey = [picker.phase, picker.start, picker.end].join('|');
    if (config.onChange && stateKey !== lastState) {
      lastState = stateKey;
      config.onChange({ range, picker, startDay: picker.start, endDay: picker.end, phase: picker.phase });
    }
  }

  function render(options = {}) {
    const model = picker.renderMonth(picker.viewYear, picker.viewMonth, { fixedRows: true });
    const key = `${model.year}-${model.month}-${picker.weekStart}`;
    if (key !== builtKey) {
      build(model);
      builtKey = key;
    }
    title.textContent = model.label;
    paint(model);
    writeReadout();
    if (options.focus) {
      const target = cellMap.get(toISO(focusDay));
      if (target) target.btn.focus();
    }
  }

  function moveFocusTo(day, focus = true) {
    focusDay = clampFocus(day);
    const f = fromDayNumber(focusDay);
    picker.viewYear = f.year;
    picker.viewMonth = f.month;
    render({ focus });
  }

  function pick(iso) {
    const result = picker.selectDate(iso);
    if (result.ok) focusDay = parseDay(iso);
    render({ focus: true });
    return result;
  }

  grid.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-iso]');
    if (!btn) return;
    const iso = btn.dataset.iso;
    const day = parseDay(iso);
    const f = fromDayNumber(day);
    if (f.month !== picker.viewMonth || f.year !== picker.viewYear) {
      pick(iso);
      moveFocusTo(day);
    } else {
      pick(iso);
    }
  });

  grid.addEventListener('mouseover', (event) => {
    const btn = event.target.closest('button[data-iso]');
    if (!btn || picker.phase !== 'picking' || btn.getAttribute('aria-disabled') === 'true') return;
    picker.hoverDate(btn.dataset.iso);
    render();
  });
  grid.addEventListener('mouseleave', () => {
    if (picker.phase !== 'picking') return;
    picker.hoverDate(null);
    render();
  });
  grid.addEventListener('focusin', (event) => {
    const btn = event.target.closest('button[data-iso]');
    if (!btn) return;
    focusDay = parseDay(btn.dataset.iso);
    if (picker.phase === 'picking') {
      picker.hoverDate(btn.dataset.iso);
      paint(picker.renderMonth(picker.viewYear, picker.viewMonth, { fixedRows: true }));
    }
  });

  grid.addEventListener('keydown', (event) => {
    const btn = event.target.closest('button[data-iso]');
    if (!btn) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      picker.clear();
      render({ focus: true });
      return;
    }
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      pick(btn.dataset.iso);
      return;
    }
    const target = picker.nextFocus(btn.dataset.iso, event.key, event.shiftKey);
    if (target === null) return;
    event.preventDefault();
    if (picker.phase === 'picking') picker.hoverDate(target);
    moveFocusTo(target);
  });

  const prev = q('prev');
  const next = q('next');
  if (prev) prev.addEventListener('click', () => {
    if (!picker.canShift(-1)) return;
    picker.shiftMonth(-1);
    focusDay = clampFocus(addMonths(focusDay, -1));
    render();
  });
  if (next) next.addEventListener('click', () => {
    if (!picker.canShift(1)) return;
    picker.shiftMonth(1);
    focusDay = clampFocus(addMonths(focusDay, 1));
    render();
  });
  const todayBtn = q('today');
  if (todayBtn) todayBtn.addEventListener('click', () => moveFocusTo(picker.today(), false));
  const clearBtn = q('clear');
  if (clearBtn) clearBtn.addEventListener('click', () => {
    picker.clear();
    render();
  });
  const weekSelect = q('week-start');
  if (weekSelect) weekSelect.addEventListener('change', () => {
    picker.setWeekStart(weekSelect.value);
    render();
  });
  root.querySelectorAll('[data-preset]').forEach((b) => {
    b.addEventListener('click', () => {
      const result = picker.applyPreset(b.dataset.preset);
      if (result.ok) focusDay = picker.start;
      render();
    });
  });

  render();
  return { render, root };
}

/* ------------------------------------------------- Commit history (sample data) */

export const PICKER_OPTIONS = {
  presets: ['last7', 'last30', 'thisMonth', 'lastMonth', 'thisQuarter', 'yearToDate'],
  weekStart: 1,
  historyDays: 540
};

const REPOS = [
  { name: 'hyper-mesh-router', lang: 'Rust' },
  { name: 'wasm-container-daemon', lang: 'Go' },
  { name: 'devcraft-portfolio', lang: 'JS' }
];
const KINDS = ['feat', 'fix', 'perf', 'refactor', 'docs', 'test', 'chore'];
const SUBJECTS = {
  feat: ['add eBPF map pinning', 'support HTTP/3 early data', 'expose WASI preview2 sockets', 'add shell sandbox command'],
  fix: ['close leaked fd on reload', 'handle zero-length frame', 'correct cgroup memory limit', 'guard nil registry client'],
  perf: ['cut allocations in route lookup', 'batch ring buffer wakeups', 'cache module compile output'],
  refactor: ['split scheduler from poller', 'extract header parser', 'tidy error types'],
  docs: ['document benchmark method', 'explain failover timers', 'update install notes'],
  test: ['add flaky shutdown regression', 'cover DST boundary in cron', 'fuzz frame decoder'],
  chore: ['bump dependencies', 'tighten clippy rules', 'rotate CI cache key']
};

/** Small deterministic PRNG so the sample history is the same on every visit. */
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

/** Commits for each of the `days` days up to and including `today`. Quiet weekends, busy mid-week. */
export function buildCommits(today, days = PICKER_OPTIONS.historyDays) {
  const rand = mulberry32(2718);
  const commits = [];
  for (let d = today - days + 1; d <= today; d += 1) {
    const w = weekdayOf(d);
    const weight = w === 0 || w === 6 ? 0.35 : w === 3 ? 2.4 : 1.7;
    const count = Math.floor(rand() * weight * 2.2);
    for (let i = 0; i < count; i += 1) {
      const kind = KINDS[Math.floor(rand() * KINDS.length)];
      const list = SUBJECTS[kind];
      const repo = REPOS[Math.floor(rand() * REPOS.length)];
      commits.push({
        day: d,
        hash: Math.floor(rand() * 0xfffffff).toString(16).padStart(7, '0'),
        repo: repo.name,
        kind,
        subject: list[Math.floor(rand() * list.length)],
        added: 4 + Math.floor(rand() * 180),
        removed: Math.floor(rand() * 90)
      });
    }
  }
  return commits;
}

export function summarizeCommits(commits, start, end) {
  const inside = commits.filter((c) => c.day >= start && c.day <= end);
  const perDay = new Map();
  const repos = new Map();
  let added = 0;
  let removed = 0;
  inside.forEach((c) => {
    perDay.set(c.day, (perDay.get(c.day) || 0) + 1);
    repos.set(c.repo, (repos.get(c.repo) || 0) + 1);
    added += c.added;
    removed += c.removed;
  });
  let busiest = null;
  perDay.forEach((count, day) => {
    if (busiest === null || count > busiest.count || (count === busiest.count && day < busiest.day)) busiest = { day, count };
  });
  const span = inclusiveDayCount(start, end);
  return {
    total: inside.length,
    added,
    removed,
    activeDays: perDay.size,
    perDayAverage: Math.round((inside.length / span) * 10) / 10,
    busiest,
    repos: [...repos.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)),
    latest: inside.slice(-6).reverse()
  };
}

/** Roll commits up into at most `maxBars` equal buckets for the bar strip. */
export function bucketCommits(commits, start, end, maxBars = 30) {
  const span = inclusiveDayCount(start, end);
  const size = Math.max(1, Math.ceil(span / maxBars));
  const bars = Array.from({ length: Math.ceil(span / size) }, () => 0);
  commits.forEach((c) => {
    if (c.day >= start && c.day <= end) bars[Math.floor((c.day - start) / size)] += 1;
  });
  return { bars, size };
}

/* ---------------------------------------------------------------- Page wiring */

export function initDateRangePicker(doc = globalThis.document) {
  if (!doc) return null;
  const picker = new DeveloperPortfolioDateRangePicker({ ...PICKER_OPTIONS });
  const today = picker.today();
  const commits = buildCommits(today);
  picker.max = today;
  picker.min = today - PICKER_OPTIONS.historyDays + 1;
  const counts = new Map();
  commits.forEach((c) => counts.set(c.day, (counts.get(c.day) || 0) + 1));
  const $ = (role) => doc.querySelector(`[data-role="${role}"]`);

  const onChange = ({ startDay, endDay, phase }) => {
    const cmd = $('command');
    const list = $('commit-list');
    const bars = $('bars');
    list.textContent = '';
    bars.textContent = '';
    if (phase !== 'done') {
      cmd.textContent = phase === 'picking'
        ? `$ git log --since="${toISO(startDay)}" --until=...`
        : '$ git log --since=... --until=...';
      ['stat-commits', 'stat-active', 'stat-lines', 'stat-busiest'].forEach((r) => { $(r).textContent = '-'; });
      $('stat-repos').textContent = 'Pick a start and an end date to inspect the history.';
      return;
    }
    cmd.textContent = `$ git log --since="${toISO(startDay)}" --until="${toISO(endDay)}" --oneline`;
    const s = summarizeCommits(commits, startDay, endDay);
    $('stat-commits').textContent = String(s.total);
    $('stat-active').textContent = `${s.activeDays} of ${inclusiveDayCount(startDay, endDay)}`;
    $('stat-lines').textContent = `+${s.added} / -${s.removed}`;
    $('stat-busiest').textContent = s.busiest ? `${formatShort(s.busiest.day)} (${s.busiest.count})` : 'none';
    $('stat-repos').textContent = s.repos.length
      ? s.repos.map(([name, n]) => `${name} ${n}`).join('  |  ')
      : 'No commits in this window.';
    const b = bucketCommits(commits, startDay, endDay);
    const peak = Math.max(1, ...b.bars);
    b.bars.forEach((n) => {
      const bar = doc.createElement('span');
      bar.className = 'drp-bar';
      bar.style.height = `${Math.max(6, Math.round((n / peak) * 100))}%`;
      bar.title = `${n} commits`;
      bars.appendChild(bar);
    });
    $('bar-note').textContent = `${b.size === 1 ? 'one bar per day' : `one bar per ${b.size} days`}, tallest = ${peak} commits`;
    s.latest.forEach((c) => {
      const li = doc.createElement('li');
      const hash = doc.createElement('code');
      hash.textContent = c.hash;
      const msg = doc.createElement('span');
      msg.textContent = `${c.kind}(${c.repo}): ${c.subject}`;
      const when = doc.createElement('time');
      when.textContent = formatShort(c.day);
      li.append(hash, msg, when);
      list.appendChild(li);
    });
  };

  const mounted = mountPicker(doc, picker, {
    onChange,
    markers: (n) => (counts.get(n) >= 4 ? ['hot'] : counts.get(n) ? ['warm'] : [])
  });
  if (mounted) picker.applyPreset('last30'), mounted.render();
  return { picker, commits, mounted };
}

if (typeof document !== 'undefined') initDateRangePicker(document);
