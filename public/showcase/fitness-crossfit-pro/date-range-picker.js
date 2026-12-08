/* FitnessCrossfitProDateRangePicker: zero-dependency calendar date range picker (ES module).
   Every date is a UTC day number (days since 1970-01-01), so a DST change can never move a day. */

const DAY_MS = 86400000;

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const PRESET_LABELS = {
  last7: 'Last 7 Days',
  last14: 'Last 14 Days',
  last30: 'Last 30 Days',
  last90: 'Last 90 Days',
  thisWeek: 'This Week',
  thisMonth: 'This Month',
  lastMonth: 'Last Month',
  thisQuarter: 'This Quarter',
  lastQuarter: 'Last Quarter',
  yearToDate: 'Year to Date',
  next7: 'Next 7 Days',
  next14: 'Next 14 Days',
  next30: 'Next 30 Days'
};

const zero = (n, width = 2) => String(n).padStart(width, '0');

export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Fold any month index (negative, or 12 and above) into a real { year, month }. */
export function foldMonth(year, month) {
  const total = year * 12 + month;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

export function monthLength(year, month) {
  const m = foldMonth(year, month);
  if (m.month === 1) return isLeapYear(m.year) ? 29 : 28;
  return [3, 5, 8, 10].includes(m.month) ? 30 : 31;
}

export function toDay(year, month, day) {
  const t = new Date(0);
  t.setUTCFullYear(year, month, day);
  return Math.round(t.getTime() / DAY_MS);
}

export function fromDay(dayNumber) {
  const t = new Date(dayNumber * DAY_MS);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth(), day: t.getUTCDate() };
}

/** 0 = Sunday. Day number 0 (1970-01-01) was a Thursday. */
export const weekdayOf = (dayNumber) => (((dayNumber + 4) % 7) + 7) % 7;

export function toISO(dayNumber) {
  const d = fromDay(dayNumber);
  return `${zero(d.year, 4)}-${zero(d.month + 1)}-${zero(d.day)}`;
}

/** Accepts an ISO string, a Date (read through its UTC fields), { year, month, day } or a day number. */
export function parseDay(input) {
  if (typeof input === 'number') return Number.isInteger(input) ? input : null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return toDay(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate());
  }
  if (typeof input === 'string') {
    const text = input.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!m) return null;
    const n = toDay(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return toISO(n) === text ? n : null;
  }
  if (input && typeof input === 'object' && 'year' in input) {
    const n = toDay(input.year, input.month, input.day);
    const back = fromDay(n);
    return back.year === input.year && back.month === input.month && back.day === input.day ? n : null;
  }
  return null;
}

/** Month arithmetic that clamps to the end of the target month (31 Jan + 1 month = 28 or 29 Feb). */
export function addMonthsClamped(dayNumber, amount) {
  const d = fromDay(dayNumber);
  const target = foldMonth(d.year, d.month + amount);
  return toDay(target.year, target.month, Math.min(d.day, monthLength(target.year, target.month)));
}

/** Both ends included: the same day twice is one day. */
export const countDays = (a, b) => Math.abs(b - a) + 1;

export function orderPair(a, b) {
  return a <= b ? { start: a, end: b, swapped: false } : { start: b, end: a, swapped: true };
}

export function startOfWeek(dayNumber, weekStart = 1) {
  return dayNumber - ((weekdayOf(dayNumber) - weekStart + 7) % 7);
}

export function formatShort(dayNumber) {
  const d = fromDay(dayNumber);
  return `${d.day} ${MONTH_NAMES[d.month].slice(0, 3)} ${d.year}`;
}

export function formatLong(dayNumber) {
  const d = fromDay(dayNumber);
  return `${WEEKDAY_NAMES[weekdayOf(dayNumber)]}, ${d.day} ${MONTH_NAMES[d.month]} ${d.year}`;
}

export function weekdayHeads(weekStart = 1) {
  return Array.from({ length: 7 }, (_, i) => {
    const index = (weekStart + i) % 7;
    return { index, name: WEEKDAY_NAMES[index], short: WEEKDAY_NAMES[index].slice(0, 2) };
  });
}

/** Preset bounds come from a day number for "today", never from the real clock. */
export function presetBounds(key, today, weekStart = 1) {
  const t = fromDay(today);
  const q = Math.floor(t.month / 3) * 3;
  switch (key) {
    case 'last7': return { start: today - 6, end: today };
    case 'last14': return { start: today - 13, end: today };
    case 'last30': return { start: today - 29, end: today };
    case 'last90': return { start: today - 89, end: today };
    case 'next7': return { start: today, end: today + 6 };
    case 'next14': return { start: today, end: today + 13 };
    case 'next30': return { start: today, end: today + 29 };
    case 'thisWeek': {
      const s = startOfWeek(today, weekStart);
      return { start: s, end: s + 6 };
    }
    case 'thisMonth': return { start: toDay(t.year, t.month, 1), end: toDay(t.year, t.month + 1, 0) };
    case 'lastMonth': return { start: toDay(t.year, t.month - 1, 1), end: toDay(t.year, t.month, 0) };
    case 'thisQuarter': return { start: toDay(t.year, q, 1), end: toDay(t.year, q + 3, 0) };
    case 'lastQuarter': return { start: toDay(t.year, q - 3, 1), end: toDay(t.year, q, 0) };
    case 'yearToDate': return { start: toDay(t.year, 0, 1), end: today };
    default: return null;
  }
}

function localToday() {
  const n = new Date();
  return `${zero(n.getFullYear(), 4)}-${zero(n.getMonth() + 1)}-${zero(n.getDate())}`;
}

export class FitnessCrossfitProDateRangePicker {
  /**
   * options.clock           () => ISO string or Date (UTC fields); defaults to the local calendar day
   * options.weekStart       0 = Sunday, 1 = Monday, ...
   * options.min / max       inclusive bounds
   * options.blockedDates    dates that cannot be picked as an end of the range
   * options.blockedWeekdays weekday numbers that cannot be picked as an end of the range
   * options.presets         preset keys offered by the page
   */
  constructor(options = {}) {
    this.clock = options.clock || localToday;
    this.weekStart = (((options.weekStart ?? 1) % 7) + 7) % 7;
    this.min = options.min == null ? null : parseDay(options.min);
    this.max = options.max == null ? null : parseDay(options.max);
    this.blocked = new Set((options.blockedDates || []).map(parseDay).filter((n) => n !== null));
    this.blockedWeekdays = new Set(options.blockedWeekdays || []);
    this.presets = options.presets || ['last7', 'last30', 'thisQuarter'];
    this.stage = 'empty'; // empty -> anchored (first end chosen) -> complete
    this.anchor = null;
    this.start = null;
    this.end = null;
    this.hovered = null;
    this.notice = '';
    const t = fromDay(this.today());
    this.view = { year: t.year, month: t.month };
  }

  today() {
    const n = parseDay(this.clock());
    if (n === null) throw new TypeError('clock() must return an ISO date string or a Date');
    return n;
  }

  inBounds(day) {
    return !((this.min !== null && day < this.min) || (this.max !== null && day > this.max));
  }

  isBlocked(day) {
    return this.blocked.has(day) || this.blockedWeekdays.has(weekdayOf(day));
  }

  isSelectable(day) {
    return this.inBounds(day) && !this.isBlocked(day);
  }

  /** Days of the shown range (the live preview while anchored), or null. */
  shownRange() {
    if (this.stage === 'complete') return { start: this.start, end: this.end };
    if (this.stage === 'anchored') {
      const other = this.hovered !== null && this.isSelectable(this.hovered) ? this.hovered : this.anchor;
      const o = orderPair(this.anchor, other);
      return { start: o.start, end: o.end };
    }
    return null;
  }

  /** Grid model for one month. Always six rows so the card keeps its height. Does not move the view. */
  renderMonth(year, month) {
    const m = foldMonth(year, month);
    const first = toDay(m.year, m.month, 1);
    const lead = (weekdayOf(first) - this.weekStart + 7) % 7;
    const today = this.today();
    const shown = this.shownRange();
    const weeks = [];
    for (let r = 0; r < 6; r += 1) {
      const row = [];
      for (let c = 0; c < 7; c += 1) {
        const n = first - lead + r * 7 + c;
        const d = fromDay(n);
        let edge = null;
        if (shown && n >= shown.start && n <= shown.end) {
          if (shown.start === shown.end) edge = 'single';
          else if (n === shown.start) edge = 'start';
          else if (n === shown.end) edge = 'end';
        }
        row.push({
          iso: toISO(n),
          dayNumber: n,
          day: d.day,
          inMonth: d.month === m.month && d.year === m.year,
          weekday: weekdayOf(n),
          today: n === today,
          blocked: this.isBlocked(n),
          selectable: this.isSelectable(n),
          inRange: shown ? n >= shown.start && n <= shown.end : false,
          edge,
          preview: this.stage === 'anchored'
        });
      }
      weeks.push(row);
    }
    return {
      year: m.year,
      month: m.month,
      title: `${MONTH_NAMES[m.month]} ${m.year}`,
      weekdays: weekdayHeads(this.weekStart),
      weeks
    };
  }

  setView(year, month) {
    this.view = foldMonth(year, month);
    return this.view;
  }

  /** Move the first visible month; `span` is how many months the page shows at once. */
  canShift(amount, span = 1) {
    const v = foldMonth(this.view.year, this.view.month + amount);
    const first = toDay(v.year, v.month, 1);
    const last = toDay(v.year, v.month + span, 0);
    if (amount < 0) return this.min === null || last >= this.min;
    return this.max === null || first <= this.max;
  }

  shift(amount, span = 1) {
    if (!this.canShift(amount, span)) return false;
    this.setView(this.view.year, this.view.month + amount);
    return true;
  }

  _refuse(message) {
    this.notice = message;
    return { ok: false, status: 'rejected', message, range: this.getSelectedRange() };
  }

  /** First pick anchors, second pick completes (swapped when it is earlier), the next pick starts over. */
  selectDate(date) {
    const day = parseDay(date);
    if (day === null) return this._refuse('That is not a valid date.');
    if (!this.inBounds(day)) return this._refuse(`${formatShort(day)} is outside the available dates.`);
    if (this.isBlocked(day)) return this._refuse(`${formatShort(day)} is not available.`);
    this.hovered = null;
    if (this.stage === 'anchored') {
      const o = orderPair(this.anchor, day);
      this.start = o.start;
      this.end = o.end;
      this.stage = 'complete';
      this.notice = this.describe();
      return { ok: true, status: 'complete', swapped: o.swapped, message: this.notice, range: this.getSelectedRange() };
    }
    this.anchor = day;
    this.start = day;
    this.end = null;
    this.stage = 'anchored';
    this.notice = this.describe();
    return { ok: true, status: 'anchor', swapped: false, message: this.notice, range: this.getSelectedRange() };
  }

  hoverDate(date) {
    const day = date === null ? null : parseDay(date);
    this.hovered = this.stage === 'anchored' ? day : null;
    return this.hovered;
  }

  /** Pull each end of a preset inwards until it sits on a day that can be picked. */
  _snap(bounds) {
    let { start, end } = bounds;
    if (this.min !== null && start < this.min) start = this.min;
    if (this.max !== null && end > this.max) end = this.max;
    while (start <= end && this.isBlocked(start)) start += 1;
    while (end >= start && this.isBlocked(end)) end -= 1;
    return start <= end ? { start, end } : null;
  }

  applyPreset(presetKey) {
    const raw = presetBounds(presetKey, this.today(), this.weekStart);
    if (!raw) return this._refuse(`"${presetKey}" is not a known preset.`);
    const r = this._snap(raw);
    if (!r) return this._refuse(`${PRESET_LABELS[presetKey]} has no days that can be picked.`);
    this.anchor = r.start;
    this.start = r.start;
    this.end = r.end;
    this.stage = 'complete';
    this.hovered = null;
    const v = fromDay(r.start);
    this.setView(v.year, v.month);
    this.notice = this.describe();
    return { ok: true, status: 'preset', preset: presetKey, message: this.notice, range: this.getSelectedRange() };
  }

  /** The preset whose snapped range equals the committed one, if any. */
  activePreset() {
    if (this.stage !== 'complete') return null;
    for (const key of this.presets) {
      const raw = presetBounds(key, this.today(), this.weekStart);
      const r = raw && this._snap(raw);
      if (r && r.start === this.start && r.end === this.end) return key;
    }
    return null;
  }

  getSelectedRange() {
    const done = this.stage === 'complete';
    return {
      start: this.start === null ? null : toISO(this.start),
      end: done ? toISO(this.end) : null,
      days: done ? countDays(this.start, this.end) : 0,
      interval: done ? `${toISO(this.start)}/${toISO(this.end)}` : null,
      complete: done,
      stage: this.stage
    };
  }

  /** Sentence for the live region. */
  describe() {
    if (this.stage === 'empty') return 'No dates selected.';
    if (this.stage === 'anchored') return `Starting ${formatLong(this.anchor)}. Pick the last day.`;
    const n = countDays(this.start, this.end);
    return `${formatLong(this.start)} to ${formatLong(this.end)}, ${n} ${n === 1 ? 'day' : 'days'}.`;
  }

  clear() {
    this.anchor = null;
    this.start = null;
    this.end = null;
    this.hovered = null;
    this.stage = 'empty';
    this.notice = this.describe();
  }

  setWeekStart(weekStart) {
    this.weekStart = (((Number(weekStart) || 0) % 7) + 7) % 7;
  }

  /** Blocked days strictly inside the committed range. */
  blockedInside() {
    if (this.stage !== 'complete') return 0;
    let n = 0;
    for (let d = this.start; d <= this.end; d += 1) if (this.isBlocked(d)) n += 1;
    return n;
  }

  /** Pure keyboard map: the day focus moves to for `key`, clamped to [min, max]; null for other keys. */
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
      case 'PageUp': n = addMonthsClamped(day, shift ? -12 : -1); break;
      case 'PageDown': n = addMonthsClamped(day, shift ? 12 : 1); break;
      default: return null;
    }
    if (this.min !== null && n < this.min) n = this.min;
    if (this.max !== null && n > this.max) n = this.max;
    return n;
  }
}

/* ------------------------------------------------------------------ DOM layer */

function make(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Binds a picker to markup that carries data-drp / data-part attributes.
 * cfg.monthsShown  1 or 2 side by side
 * cfg.outside      'show' keeps neighbouring-month days (single month only), 'hide' leaves gaps
 * cfg.words        screen reader wording for range ends
 * cfg.marks(day)   CSS classes for small dots under a day
 * cfg.describe(day) extra screen reader text for a day
 * cfg.onChange(info) called when the committed range or stage changes
 *
 * Painting only edits classes and attributes of cells that already exist. A hover repaint therefore
 * never replaces the button under the pointer, so a click that starts after a repaint still lands.
 */
export function mountPicker(doc, picker, cfg = {}) {
  const root = doc.querySelector('[data-drp]');
  if (!root) return null;
  const part = (name) => root.querySelector(`[data-part="${name}"]`);
  const host = part('months');
  const live = part('live');
  const shown = cfg.monthsShown === 2 ? 2 : 1;
  const outside = shown === 1 && cfg.outside !== 'hide' ? 'show' : 'hide';
  const words = { start: 'range start', end: 'range end', single: 'single day range', today: 'today', blocked: 'unavailable', ...cfg.words };
  const idBase = cfg.idBase || 'drp';
  let focusDay = picker.today();
  let builtKey = '';
  let cells = new Map();
  let lastSignal = '';

  const clampDay = (n) => {
    if (picker.min !== null && n < picker.min) return picker.min;
    if (picker.max !== null && n > picker.max) return picker.max;
    return n;
  };
  focusDay = clampDay(focusDay);

  const visibleModels = () => Array.from({ length: shown }, (_, i) => picker.renderMonth(picker.view.year, picker.view.month + i));

  function build(models) {
    host.textContent = '';
    cells = new Map();
    models.forEach((model, i) => {
      const box = make(doc, 'section', 'dr-month');
      const heading = make(doc, 'h3', 'dr-month-title', model.title);
      heading.id = `${idBase}-month-${i}`;
      const table = make(doc, 'table', 'dr-grid');
      table.setAttribute('role', 'grid');
      table.setAttribute('aria-labelledby', heading.id);
      const head = make(doc, 'thead');
      const headRow = make(doc, 'tr');
      headRow.setAttribute('role', 'row');
      model.weekdays.forEach((w) => {
        const th = make(doc, 'th', 'dr-wd', w.name.slice(0, 3));
        th.scope = 'col';
        th.setAttribute('role', 'columnheader');
        th.setAttribute('abbr', w.name);
        headRow.appendChild(th);
      });
      head.appendChild(headRow);
      const body = make(doc, 'tbody');
      model.weeks.forEach((week) => {
        const tr = make(doc, 'tr');
        tr.setAttribute('role', 'row');
        week.forEach((cell) => {
          const td = make(doc, 'td', 'dr-cell');
          if (!cell.inMonth && outside === 'hide') {
            td.classList.add('dr-void');
            td.setAttribute('role', 'presentation');
            tr.appendChild(td);
            return;
          }
          td.setAttribute('role', 'gridcell');
          const btn = make(doc, 'button', 'dr-day');
          btn.type = 'button';
          btn.tabIndex = -1;
          btn.dataset.iso = cell.iso;
          const num = make(doc, 'span', 'dr-num', String(cell.day));
          const dots = make(doc, 'span', 'dr-dots');
          dots.setAttribute('aria-hidden', 'true');
          btn.append(num, dots);
          td.appendChild(btn);
          tr.appendChild(td);
          cells.set(cell.iso, { td, btn, dots, sig: '', dotSig: '' });
        });
        body.appendChild(tr);
      });
      table.append(head, body);
      box.append(heading, table);
      host.appendChild(box);
    });
  }

  function paint(models) {
    models.forEach((model) => {
      model.weeks.flat().forEach((c) => {
        const ref = cells.get(c.iso);
        if (!ref || (!c.inMonth && outside === 'hide')) return;
        const classes = ['dr-day'];
        if (!c.inMonth) classes.push('is-outside');
        if (c.today) classes.push('is-today');
        if (c.blocked) classes.push('is-blocked');
        if (!c.selectable) classes.push('is-off');
        if (c.inRange) classes.push('is-in-range');
        if (c.inRange && c.preview) classes.push('is-preview');
        if (c.edge) classes.push(`is-${c.edge}`);
        let label = formatLong(c.dayNumber);
        if (c.today) label += `, ${words.today}`;
        if (c.edge === 'start') label += `, ${words.start}`;
        if (c.edge === 'end') label += `, ${words.end}`;
        if (c.edge === 'single') label += `, ${words.single}`;
        if (c.blocked) label += `, ${words.blocked}`;
        else if (!c.selectable) label += ', outside the available dates';
        if (cfg.describe) label += cfg.describe(c.dayNumber);
        const tab = c.dayNumber === focusDay ? 0 : -1;
        const sig = `${classes.join(' ')}|${label}|${tab}|${c.selectable ? 1 : 0}|${c.edge || ''}|${c.inRange ? 1 : 0}`;
        if (ref.sig !== sig) {
          ref.sig = sig;
          ref.btn.className = classes.join(' ');
          ref.btn.setAttribute('aria-label', label);
          ref.btn.tabIndex = tab;
          if (c.selectable) ref.btn.removeAttribute('aria-disabled');
          else ref.btn.setAttribute('aria-disabled', 'true');
          if (c.today) ref.btn.setAttribute('aria-current', 'date');
          else ref.btn.removeAttribute('aria-current');
          ref.td.setAttribute('aria-selected', c.edge ? 'true' : 'false');
          ref.td.className = `dr-cell${c.inRange ? ' band' : ''}${c.edge === 'start' || c.edge === 'single' ? ' band-start' : ''}${c.edge === 'end' || c.edge === 'single' ? ' band-end' : ''}`;
        }
        const marks = cfg.marks ? cfg.marks(c.dayNumber) : [];
        const dotSig = marks.join(' ');
        if (ref.dotSig !== dotSig) {
          ref.dotSig = dotSig;
          ref.dots.textContent = '';
          marks.slice(0, 3).forEach((mk) => ref.dots.appendChild(make(doc, 'i', `dr-dot ${mk}`)));
        }
      });
    });
  }

  function readout() {
    const range = picker.getSelectedRange();
    const set = (name, text) => {
      const node = part(name);
      if (node) node.textContent = text;
    };
    set('start', picker.start === null ? 'Not set' : formatShort(picker.start));
    set('end', range.complete ? formatShort(picker.end) : 'Not set');
    set('days', range.complete ? `${range.days} ${range.days === 1 ? 'day' : 'days'}` : '0 days');
    set('iso', range.interval || 'No range selected');
    const first = picker.view;
    const last = foldMonth(first.year, first.month + shown - 1);
    set('title', shown === 1 || first.year === last.year
      ? (shown === 1 ? `${MONTH_NAMES[first.month]} ${first.year}` : `${MONTH_NAMES[first.month].slice(0, 3)} to ${MONTH_NAMES[last.month].slice(0, 3)} ${first.year}`)
      : `${MONTH_NAMES[first.month].slice(0, 3)} ${first.year} to ${MONTH_NAMES[last.month].slice(0, 3)} ${last.year}`);
    const active = picker.activePreset();
    root.querySelectorAll('[data-preset]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.preset === active ? 'true' : 'false'));
    const prev = part('prev');
    const next = part('next');
    if (prev) prev.disabled = !picker.canShift(-1, shown);
    if (next) next.disabled = !picker.canShift(1, shown);
    if (live) live.textContent = picker.notice || picker.describe();
    const signal = `${picker.stage}|${picker.start}|${picker.end}`;
    if (cfg.onChange && signal !== lastSignal) {
      lastSignal = signal;
      cfg.onChange({ range, picker, start: picker.start, end: picker.end, stage: picker.stage });
    }
  }

  function render(opts = {}) {
    // keep the roving tab stop inside the months that are on screen
    const firstShown = toDay(picker.view.year, picker.view.month, 1);
    const lastShown = toDay(picker.view.year, picker.view.month + shown, 0);
    if (focusDay < firstShown || focusDay > lastShown) focusDay = clampDay(Math.min(Math.max(picker.today(), firstShown), lastShown));
    const models = visibleModels();
    const key = `${picker.view.year}-${picker.view.month}-${picker.weekStart}-${shown}`;
    if (key !== builtKey) {
      build(models);
      builtKey = key;
    }
    paint(models);
    readout();
    if (opts.focus) {
      const ref = cells.get(toISO(focusDay));
      if (ref) ref.btn.focus();
    }
  }

  function showDay(day) {
    const d = fromDay(day);
    const firstShown = toDay(picker.view.year, picker.view.month, 1);
    const lastShown = toDay(picker.view.year, picker.view.month + shown, 0);
    if (day < firstShown) picker.setView(d.year, d.month);
    else if (day > lastShown) picker.setView(d.year, d.month - (shown - 1));
  }

  function choose(iso) {
    const result = picker.selectDate(iso);
    if (result.ok) {
      focusDay = parseDay(iso);
      if (outside === 'show') {
        const d = fromDay(focusDay);
        picker.setView(d.year, d.month);
      }
    }
    render({ focus: result.ok });
  }

  host.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-iso]');
    if (btn && host.contains(btn)) choose(btn.dataset.iso);
  });

  host.addEventListener('pointerover', (event) => {
    const btn = event.target.closest('button[data-iso]');
    if (!btn || picker.stage !== 'anchored') return;
    const day = parseDay(btn.dataset.iso);
    if (picker.hovered === day) return;
    picker.hoverDate(day);
    render();
  });
  host.addEventListener('pointerleave', () => {
    if (picker.stage !== 'anchored' || picker.hovered === null) return;
    picker.hoverDate(null);
    render();
  });
  host.addEventListener('focusin', (event) => {
    const btn = event.target.closest('button[data-iso]');
    if (!btn) return;
    focusDay = parseDay(btn.dataset.iso);
    if (picker.stage === 'anchored' && picker.hovered !== focusDay) {
      picker.hoverDate(focusDay);
      paint(visibleModels());
    }
  });

  host.addEventListener('keydown', (event) => {
    const btn = event.target.closest('button[data-iso]');
    if (!btn) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      picker.clear();
      render({ focus: true });
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(btn.dataset.iso);
      return;
    }
    const target = picker.nextFocus(btn.dataset.iso, event.key, event.shiftKey);
    if (target === null) return;
    event.preventDefault();
    focusDay = target;
    if (picker.stage === 'anchored') picker.hoverDate(target);
    showDay(target);
    render({ focus: true });
  });

  const step = (amount) => {
    if (!picker.shift(amount, shown)) return;
    render();
  };
  const prev = part('prev');
  const next = part('next');
  if (prev) prev.addEventListener('click', () => step(-1));
  if (next) next.addEventListener('click', () => step(1));
  const todayBtn = part('today');
  if (todayBtn) todayBtn.addEventListener('click', () => {
    focusDay = clampDay(picker.today());
    const d = fromDay(focusDay);
    picker.setView(d.year, d.month);
    render();
  });
  const clearBtn = part('clear');
  if (clearBtn) clearBtn.addEventListener('click', () => {
    picker.clear();
    render();
  });
  const weekSelect = part('week-start');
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
  return { render, root, picker };
}

/** Small deterministic PRNG so every visit sees the same sample data. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------- PULSE-WOD training block data */

export const SESSION_TYPES = {
  strength: { label: 'Strength', kcal: 380, mark: 'm-str' },
  engine: { label: 'Engine AMRAP', kcal: 520, mark: 'm-eng' },
  skill: { label: 'Gymnastics skill', kcal: 300, mark: 'm-skl' },
  benchmark: { label: 'Benchmark WOD', kcal: 640, mark: 'm-ben' },
  team: { label: 'Partner WOD', kcal: 580, mark: 'm-tem' },
  rest: { label: 'Rest and mobility', kcal: 0, mark: 'm-rst' }
};

/** Index is the weekday number, 0 = Sunday. */
export const WEEK_PLAN = ['rest', 'strength', 'engine', 'skill', 'strength', 'benchmark', 'team'];

const BENCHMARKS = ['Fran', 'Cindy', 'Helen', 'Grace', 'Annie', 'Karen', 'Diane', 'Isabel'];
const LIFTS = ['Back squat 5x5', 'Deadlift 3x5', 'Push press 4x6', 'Front squat 5x3', 'Clean complex'];

export const LOG_SPAN = { back: 150, ahead: 120 };

/** One entry per day from `back` days before today to `ahead` days after it. Same input, same log. */
export function buildTrainingLog(today, span = LOG_SPAN) {
  const rand = seededRandom(7421);
  const log = new Map();
  let bench = 0;
  let lift = 0;
  for (let d = today - span.back; d <= today + span.ahead; d += 1) {
    const type = WEEK_PLAN[weekdayOf(d)];
    const info = SESSION_TYPES[type];
    const kcal = type === 'rest' ? 0 : Math.round(info.kcal * (0.92 + rand() * 0.16));
    let title = info.label;
    if (type === 'benchmark') {
      title = BENCHMARKS[bench % BENCHMARKS.length];
      bench += 1;
    } else if (type === 'strength') {
      title = LIFTS[lift % LIFTS.length];
      lift += 1;
    }
    const pr = type === 'benchmark' && d <= today && rand() < 0.3;
    log.set(d, { day: d, type, title, kcal, pr, planned: d > today });
  }
  return log;
}

/** Totals for a training block. Weekly load always groups by Monday-start weeks. */
export function summarizeBlock(log, start, end) {
  const out = {
    days: countDays(start, end),
    sessions: 0,
    restDays: 0,
    kcal: 0,
    prs: 0,
    planned: 0,
    avgKcal: 0,
    byType: Object.fromEntries(Object.keys(SESSION_TYPES).map((k) => [k, 0])),
    weeks: [],
    benchmarks: []
  };
  const weeks = new Map();
  for (let d = start; d <= end; d += 1) {
    const e = log.get(d);
    if (!e) continue;
    out.byType[e.type] += 1;
    if (e.type === 'rest') out.restDays += 1;
    else {
      out.sessions += 1;
      out.kcal += e.kcal;
      if (e.planned) out.planned += 1;
    }
    if (e.pr) out.prs += 1;
    if (e.type === 'benchmark') out.benchmarks.push(e);
    const ws = startOfWeek(d, 1);
    const w = weeks.get(ws) || { weekStart: ws, kcal: 0, sessions: 0 };
    w.kcal += e.kcal;
    if (e.type !== 'rest') w.sessions += 1;
    weeks.set(ws, w);
  }
  out.weeks = [...weeks.values()].sort((a, b) => a.weekStart - b.weekStart);
  out.avgKcal = out.sessions ? Math.round(out.kcal / out.sessions) : 0;
  return out;
}

export const MAX_BARS = 16;

function drawWeekBars(doc, svg, weeks) {
  const NS = 'http://www.w3.org/2000/svg';
  svg.textContent = '';
  const shown = weeks.slice(-MAX_BARS);
  if (!shown.length) {
    svg.setAttribute('aria-label', 'Weekly load chart, no weeks in this block');
    return;
  }
  const peak = Math.max(...shown.map((w) => w.kcal), 1);
  const slot = 300 / shown.length;
  const base = 92;
  const line = doc.createElementNS(NS, 'line');
  line.setAttribute('x1', '0');
  line.setAttribute('x2', '300');
  line.setAttribute('y1', String(base));
  line.setAttribute('y2', String(base));
  line.setAttribute('class', 'wk-base');
  svg.appendChild(line);
  shown.forEach((w, i) => {
    const h = Math.max(2, Math.round((w.kcal / peak) * 78));
    const rect = doc.createElementNS(NS, 'rect');
    rect.setAttribute('x', String(Math.round(i * slot + slot * 0.18)));
    rect.setAttribute('width', String(Math.max(3, Math.round(slot * 0.64))));
    rect.setAttribute('y', String(base - h));
    rect.setAttribute('height', String(h));
    rect.setAttribute('rx', '2');
    rect.setAttribute('class', w.kcal === peak ? 'wk-bar wk-peak' : 'wk-bar');
    const tip = doc.createElementNS(NS, 'title');
    tip.textContent = `Week of ${formatShort(w.weekStart)}: ${w.kcal} kcal, ${w.sessions} sessions`;
    rect.appendChild(tip);
    svg.appendChild(rect);
  });
  const label = (x, anchor, text) => {
    const t = doc.createElementNS(NS, 'text');
    t.setAttribute('x', String(x));
    t.setAttribute('y', '108');
    t.setAttribute('text-anchor', anchor);
    t.setAttribute('class', 'wk-label');
    t.textContent = text;
    svg.appendChild(t);
  };
  label(0, 'start', formatShort(shown[0].weekStart).slice(0, -5));
  label(300, 'end', formatShort(shown[shown.length - 1].weekStart).slice(0, -5));
  const top = shown.find((w) => w.kcal === peak);
  svg.setAttribute('aria-label', `Weekly load, ${shown.length} weeks, peak ${peak} kcal in the week of ${formatShort(top.weekStart)}`);
}

/* ------------------------------------------------------------------- Page wiring */

export const PAGE_OPTIONS = {
  weekStart: 1,
  presets: ['last7', 'last30', 'thisWeek', 'thisMonth', 'thisQuarter', 'lastQuarter']
};

export function initDateRangePicker(doc = globalThis.document) {
  if (!doc) return null;
  const today = new FitnessCrossfitProDateRangePicker().today();
  const picker = new FitnessCrossfitProDateRangePicker({
    ...PAGE_OPTIONS,
    min: today - LOG_SPAN.back,
    max: today + LOG_SPAN.ahead
  });
  const log = buildTrainingLog(today);
  const part = (name) => doc.querySelector(`[data-part="${name}"]`);
  const el = (tag, cls, text) => make(doc, tag, cls, text);

  const onChange = ({ start, end, stage }) => {
    const list = part('bench-list');
    const chips = part('type-chips');
    list.textContent = '';
    chips.textContent = '';
    if (stage !== 'complete') {
      ['stat-sessions', 'stat-rest', 'stat-kcal', 'stat-prs'].forEach((n) => { part(n).textContent = '-'; });
      drawWeekBars(doc, part('week-bars'), []);
      list.appendChild(el('li', 'wk-empty', stage === 'anchored'
        ? 'Now pick the last day of the block.'
        : 'Pick the first and last day of a block to see its workload.'));
      return;
    }
    const s = summarizeBlock(log, start, end);
    part('stat-sessions').textContent = `${s.sessions} of ${s.days}`;
    part('stat-rest').textContent = String(s.restDays);
    part('stat-kcal').textContent = s.kcal.toLocaleString('en-US');
    part('stat-prs').textContent = String(s.prs);
    Object.entries(SESSION_TYPES).forEach(([key, info]) => {
      if (s.byType[key]) chips.appendChild(el('span', `wk-chip ${info.mark}`, `${s.byType[key]} ${info.label}`));
    });
    drawWeekBars(doc, part('week-bars'), s.weeks);
    if (!s.benchmarks.length) {
      list.appendChild(el('li', 'wk-empty', 'No benchmark workouts fall inside this block.'));
      return;
    }
    s.benchmarks.slice(0, 5).forEach((b) => {
      const li = el('li', 'wk-bench');
      li.append(
        el('time', 'wk-when', formatShort(b.day).slice(0, -5)),
        el('strong', '', b.title),
        el('span', b.pr ? 'wk-tag pr' : 'wk-tag', b.pr ? 'New PR' : b.planned ? 'Planned' : `${b.kcal} kcal`)
      );
      list.appendChild(li);
    });
    if (s.benchmarks.length > 5) list.appendChild(el('li', 'wk-empty', `+ ${s.benchmarks.length - 5} more benchmark days`));
  };

  const mounted = mountPicker(doc, picker, {
    idBase: 'wod',
    monthsShown: 1,
    outside: 'show',
    onChange,
    words: { start: 'block starts here', end: 'block ends here', single: 'one-day block', today: 'today, session day' },
    marks: (n) => {
      const e = log.get(n);
      return e && e.type !== 'rest' ? [SESSION_TYPES[e.type].mark] : [];
    },
    describe: (n) => {
      const e = log.get(n);
      if (!e) return '';
      return e.type === 'rest' ? ', rest day' : `, ${e.title}${e.pr ? ', personal record' : ''}`;
    }
  });
  if (mounted) {
    picker.applyPreset('last30');
    mounted.render();
  }
  return { picker, log, mounted };
}

if (typeof document !== 'undefined') initDateRangePicker(document);
