/* Synapse Academy - date range picker.
   Pure date maths and selection logic live in the exported helpers and in the
   EdtechAcademyDateRangePicker class (which runs headless when no root element is given).
   The DOM layer at the bottom only wires the page. */

const MS_DAY = 86400000;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const PAGE_CONFIG = {
  "weekStart": 1,
  "min": {
    "offset": -400
  },
  "max": {
    "offset": 150
  },
  "disabledWeekdays": [
    0
  ],
  "disabledRules": [
    "12-25",
    "01-01",
    "08-15"
  ],
  "disabledOffsets": [],
  "blockSpanning": false,
  "fixedToday": null,
  "presets": [
    {
      "key": "last7",
      "label": "Last 7 Days",
      "type": "lastDays",
      "n": 7
    },
    {
      "key": "last30",
      "label": "Last 30 Days",
      "type": "lastDays",
      "n": 30
    },
    {
      "key": "thisQuarter",
      "label": "This Quarter",
      "type": "thisQuarter"
    },
    {
      "key": "thisSemester",
      "label": "This Semester",
      "type": "thisHalf"
    },
    {
      "key": "next14",
      "label": "Next 14 Days",
      "type": "nextDays",
      "n": 14
    }
  ],
  "summary": {
    "itemsLabel": "Sessions",
    "valueLabel": "Contact hours",
    "averageLabel": "Avg length",
    "prefix": "",
    "suffix": " h",
    "emptyText": "No sessions are scheduled in this range."
  },
  "items": [
    {
      "offset": -96,
      "title": "Linear Algebra for ML: lecture 4",
      "meta": "Hall B, Prof. Iyer",
      "value": 1.5
    },
    {
      "offset": -81,
      "title": "Python Systems Lab: pointers and memory",
      "meta": "Lab 2",
      "value": 3
    },
    {
      "offset": -66,
      "title": "Midterm: Data Structures",
      "meta": "Exam Hall",
      "value": 2
    },
    {
      "offset": -52,
      "title": "Neural Networks: backprop workshop",
      "meta": "Studio 5",
      "value": 2
    },
    {
      "offset": -41,
      "title": "Probability seminar",
      "meta": "Room 204",
      "value": 1.5
    },
    {
      "offset": -33,
      "title": "Capstone proposal review",
      "meta": "Online",
      "value": 1
    },
    {
      "offset": -24,
      "title": "Distributed Systems lecture 9",
      "meta": "Hall A",
      "value": 1.5
    },
    {
      "offset": -17,
      "title": "Database Lab: query tuning",
      "meta": "Lab 1",
      "value": 3
    },
    {
      "offset": -12,
      "title": "Ethics in AI debate",
      "meta": "Room 110",
      "value": 1.5
    },
    {
      "offset": -8,
      "title": "Algorithms problem clinic",
      "meta": "Room 204",
      "value": 2
    },
    {
      "offset": -5,
      "title": "Graded quiz: Compilers",
      "meta": "Online",
      "value": 1
    },
    {
      "offset": -2,
      "title": "Computer Vision lab check-in",
      "meta": "Lab 3",
      "value": 2
    },
    {
      "offset": 0,
      "title": "Office hours: capstone teams",
      "meta": "Room 301",
      "value": 1
    },
    {
      "offset": 3,
      "title": "Reinforcement Learning lecture 11",
      "meta": "Hall B",
      "value": 1.5
    },
    {
      "offset": 8,
      "title": "Final project demo day",
      "meta": "Auditorium",
      "value": 4
    },
    {
      "offset": 14,
      "title": "End-term: Operating Systems",
      "meta": "Exam Hall",
      "value": 3
    },
    {
      "offset": 27,
      "title": "Winter break bridge course",
      "meta": "Online",
      "value": 2
    },
    {
      "offset": 40,
      "title": "Spring orientation",
      "meta": "Auditorium",
      "value": 2
    },
    {
      "offset": 62,
      "title": "Statistics lecture 1",
      "meta": "Hall A",
      "value": 1.5
    },
    {
      "offset": 90,
      "title": "Research methods workshop",
      "meta": "Studio 5",
      "value": 3
    }
  ]
};

/* ---------- date maths (UTC day numbers, so DST can never move a date) ---------- */

export function pad(n, width = 2) {
  return String(n).padStart(width, '0');
}

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month) {
  const y = year + Math.floor(month / 12);
  const m = ((month % 12) + 12) % 12;
  if (m === 1) return isLeapYear(y) ? 29 : 28;
  return [4, 6, 9, 11].includes(m + 1) ? 30 : 31;
}

/** Parse a strict YYYY-MM-DD string. Returns a day number or null. */
export function parseISO(text) {
  if (typeof text !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo - 1)) return null;
  return Date.UTC(y, mo - 1, d) / MS_DAY;
}

export function fromDayNumber(n) {
  const dt = new Date(n * MS_DAY);
  return `${pad(dt.getUTCFullYear(), 4)}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Accepts an ISO string or a Date (read as the calendar day the user sees). */
export function normalizeDate(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return `${pad(value.getFullYear(), 4)}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  const n = parseISO(value);
  return n === null ? null : fromDayNumber(n);
}

export function addDays(iso, days) {
  return fromDayNumber(parseISO(iso) + days);
}

export function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12;
  return `${pad(ny, 4)}-${pad(nm + 1)}-${pad(Math.min(d, daysInMonth(ny, nm)))}`;
}

export function weekdayOf(iso) {
  return (((parseISO(iso) + 4) % 7) + 7) % 7;
}

export function compareISO(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function inclusiveDays(start, end) {
  return parseISO(end) - parseISO(start) + 1;
}

export function formatLong(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${WEEKDAY_SHORT[weekdayOf(iso)]} ${d} ${MONTH_NAMES[m - 1].slice(0, 3)} ${y}`;
}

export function monthTitle(year, month) {
  return `${MONTH_NAMES[month]} ${year}`;
}

/** Whole weeks covering the month. weekStart is 0 (Sunday) to 6. */
export function buildMonthGrid(year, month, weekStart = 0) {
  const y = year + Math.floor(month / 12);
  const m = ((month % 12) + 12) % 12;
  const first = `${pad(y, 4)}-${pad(m + 1)}-01`;
  const offset = (weekdayOf(first) - weekStart + 7) % 7;
  const total = Math.ceil((offset + daysInMonth(y, m)) / 7) * 7;
  const weeks = [];
  let cursor = addDays(first, -offset);
  for (let i = 0; i < total; i += 7) {
    const week = [];
    for (let j = 0; j < 7; j += 1) {
      week.push({ iso: cursor, inMonth: Number(cursor.slice(5, 7)) === m + 1 });
      cursor = addDays(cursor, 1);
    }
    weeks.push(week);
  }
  return { year: y, month: m, weeks };
}

/* ---------- availability rules ---------- */

/** Rules are 'MM-DD' (every year) or '*-DD' (every month). */
export function matchesRule(iso, rule) {
  const [, m, d] = iso.split('-');
  if (/^\*-\d{2}$/.test(rule)) return rule.slice(2) === d;
  return rule === `${m}-${d}`;
}

export function normalizeConstraints(options = {}) {
  return {
    min: options.min ? normalizeDate(options.min) : null,
    max: options.max ? normalizeDate(options.max) : null,
    disabledWeekdays: new Set(options.disabledWeekdays || []),
    disabledRules: [...(options.disabledRules || [])],
    disabledDates: new Set((options.disabledDates || []).map(normalizeDate).filter(Boolean))
  };
}

/** Returns null when the day is available, otherwise a short reason code. */
export function disabledReason(iso, c) {
  if (c.min && iso < c.min) return 'before-min';
  if (c.max && iso > c.max) return 'after-max';
  if (c.disabledDates.has(iso)) return 'blocked';
  if (c.disabledWeekdays.has(weekdayOf(iso))) return 'weekday';
  if (c.disabledRules.some((rule) => matchesRule(iso, rule))) return 'holiday';
  return null;
}

export function countEnabled(start, end, c) {
  let count = 0;
  for (let n = parseISO(start); n <= parseISO(end); n += 1) {
    if (!disabledReason(fromDayNumber(n), c)) count += 1;
  }
  return count;
}

export function hasDisabledBetween(start, end, c) {
  for (let n = parseISO(start); n <= parseISO(end); n += 1) {
    if (disabledReason(fromDayNumber(n), c)) return true;
  }
  return false;
}

/** Trim a range inwards until both ends are available. Returns null if nothing is left. */
export function trimRange(range, c) {
  let start = range.start;
  let end = range.end;
  while (start <= end && disabledReason(start, c)) start = addDays(start, 1);
  while (end >= start && disabledReason(end, c)) end = addDays(end, -1);
  return start <= end ? { start, end } : null;
}

export function nextEnabled(iso, c, limit = 14) {
  let cursor = iso;
  for (let i = 0; i <= limit; i += 1) {
    if (!disabledReason(cursor, c)) return cursor;
    cursor = addDays(cursor, 1);
  }
  return null;
}

/* ---------- presets ---------- */

/** Resolve a preset spec to a raw range from "today". Pure and clock-free. */
export function presetRange(spec, today) {
  const [y, m, d] = today.split('-').map(Number);
  const monthStart = (yy, mm) => `${pad(yy, 4)}-${pad(mm + 1)}-01`;
  const monthEnd = (yy, mm) => `${pad(yy, 4)}-${pad(mm + 1)}-${pad(daysInMonth(yy, mm))}`;
  const quarter = Math.floor((m - 1) / 3);
  switch (spec.type) {
    case 'lastDays':
      return { start: addDays(today, -(spec.n - 1)), end: today };
    case 'nextDays':
      return { start: today, end: addDays(today, spec.n - 1) };
    case 'thisMonth':
      return { start: monthStart(y, m - 1), end: monthEnd(y, m - 1) };
    case 'lastMonth': {
      const prev = addMonths(monthStart(y, m - 1), -1);
      const py = Number(prev.slice(0, 4));
      const pm = Number(prev.slice(5, 7)) - 1;
      return { start: monthStart(py, pm), end: monthEnd(py, pm) };
    }
    case 'thisQuarter':
      return { start: monthStart(y, quarter * 3), end: monthEnd(y, quarter * 3 + 2) };
    case 'lastQuarter': {
      const qy = quarter === 0 ? y - 1 : y;
      const qq = quarter === 0 ? 3 : quarter - 1;
      return { start: monthStart(qy, qq * 3), end: monthEnd(qy, qq * 3 + 2) };
    }
    case 'thisYear':
      return { start: `${pad(y, 4)}-01-01`, end: today };
    case 'thisHalf':
      return m <= 6
        ? { start: `${pad(y, 4)}-01-01`, end: `${pad(y, 4)}-06-30` }
        : { start: `${pad(y, 4)}-07-01`, end: `${pad(y, 4)}-12-31` };
    case 'since': {
      let candidate = `${pad(y, 4)}-${spec.monthDay}`;
      if (parseISO(candidate) === null) candidate = `${pad(y, 4)}-${spec.monthDay.slice(0, 3)}28`;
      if (candidate > today) candidate = addMonths(candidate, -12);
      return { start: candidate, end: today };
    }
    default:
      return null;
  }
}

/** Keyboard model: where does a key move the focused day? */
export function keyTarget(key, iso, weekStart = 0, shift = false) {
  switch (key) {
    case 'ArrowLeft': return addDays(iso, -1);
    case 'ArrowRight': return addDays(iso, 1);
    case 'ArrowUp': return addDays(iso, -7);
    case 'ArrowDown': return addDays(iso, 7);
    case 'Home': return addDays(iso, -((weekdayOf(iso) - weekStart + 7) % 7));
    case 'End': return addDays(iso, 6 - ((weekdayOf(iso) - weekStart + 7) % 7));
    case 'PageUp': return addMonths(iso, shift ? -12 : -1);
    case 'PageDown': return addMonths(iso, shift ? 12 : 1);
    default: return null;
  }
}

const REASON_TEXT = {
  invalid: 'That is not a valid date.',
  'before-min': 'That date is before the earliest allowed day.',
  'after-max': 'That date is after the latest allowed day.',
  blocked: 'That day is not available.',
  weekday: 'That weekday is not available.',
  holiday: 'That day is closed for the holiday.',
  'spans-disabled': 'That range would include days that are not available.',
  empty: 'No available days in that preset.'
};

/* ---------- the picker ---------- */

export class EdtechAcademyDateRangePicker {
  constructor(options = {}) {
    this.root = options.root || null;
    this.clock = options.clock || (() => new Date());
    this.weekStart = options.weekStart ?? 0;
    this.constraints = normalizeConstraints(options);
    this.blockSpanning = Boolean(options.blockSpanning);
    this.presets = options.presets || [
      { key: 'last7', label: 'Last 7 Days', type: 'lastDays', n: 7 },
      { key: 'last30', label: 'Last 30 Days', type: 'lastDays', n: 30 },
      { key: 'thisQuarter', label: 'This Quarter', type: 'thisQuarter' }
    ];
    this.onChange = options.onChange || null;
    this.start = null;
    this.end = null;
    this.hover = null;
    this.activePreset = null;
    this.message = '';
    this.cells = new Map();
    const today = this.today();
    this.viewYear = Number(today.slice(0, 4));
    this.viewMonth = Number(today.slice(5, 7)) - 1;
    this.focusIso = today;
    if (this.root) this.mount();
    this.renderMonth(this.viewYear, this.viewMonth);
  }

  today() {
    return normalizeDate(this.clock());
  }

  isPicking() {
    return this.start !== null && this.end === null;
  }

  /* --- model --- */

  /** Range being shown: the committed one, or start..hover while picking. */
  displayRange() {
    if (this.start && this.end) return { start: this.start, end: this.end, preview: false };
    if (this.isPicking() && this.hover) {
      const a = compareISO(this.hover, this.start) < 0 ? this.hover : this.start;
      const b = a === this.start ? this.hover : this.start;
      return { start: a, end: b, preview: true };
    }
    if (this.isPicking()) return { start: this.start, end: this.start, preview: true };
    return null;
  }

  cellState(iso) {
    const reason = disabledReason(iso, this.constraints);
    const range = this.displayRange();
    const isStart = Boolean(range) && iso === range.start;
    const isEnd = Boolean(range) && iso === range.end;
    return {
      iso,
      reason,
      disabled: reason !== null,
      today: iso === this.today(),
      start: isStart,
      end: isEnd,
      single: isStart && isEnd,
      inRange: Boolean(range) && iso > range.start && iso < range.end,
      preview: Boolean(range) && range.preview
    };
  }

  renderMonth(year, month) {
    const grid = buildMonthGrid(year, month, this.weekStart);
    this.viewYear = grid.year;
    this.viewMonth = grid.month;
    const first = `${pad(grid.year, 4)}-${pad(grid.month + 1)}-01`;
    const last = `${pad(grid.year, 4)}-${pad(grid.month + 1)}-${pad(daysInMonth(grid.year, grid.month))}`;
    if (this.focusIso < first || this.focusIso > last) {
      const anchor = this.start && this.start >= first && this.start <= last ? this.start
        : this.today() >= first && this.today() <= last ? this.today() : first;
      this.focusIso = anchor;
    }
    const model = {
      year: grid.year,
      month: grid.month,
      title: monthTitle(grid.year, grid.month),
      weeks: grid.weeks.map((week) => week.map((cell) => ({
        ...this.cellState(cell.iso),
        day: Number(cell.iso.slice(8, 10)),
        inMonth: cell.inMonth
      })))
    };
    this.model = model;
    if (this.root) this.paintGrid(model);
    return model;
  }

  /* --- selection state machine --- */

  toISO(input) {
    return normalizeDate(input);
  }

  selectDate(input) {
    const iso = this.toISO(input);
    if (!iso) return this.reject('invalid');
    const reason = disabledReason(iso, this.constraints);
    if (reason) return this.reject(reason);
    this.activePreset = null;
    if (this.start === null || this.end !== null) {
      this.start = iso;
      this.end = null;
      this.hover = null;
      this.say(`Start date ${formatLong(iso)}. Now choose an end date.`);
    } else {
      const a = compareISO(iso, this.start) < 0 ? iso : this.start;
      const b = a === this.start ? iso : this.start;
      if (this.blockSpanning && hasDisabledBetween(a, b, this.constraints)) return this.reject('spans-disabled');
      this.start = a;
      this.end = b;
      this.hover = null;
      const range = this.getSelectedRange();
      this.say(`Range selected, ${formatLong(a)} to ${formatLong(b)}, ${range.days} ${range.days === 1 ? 'day' : 'days'}.`);
    }
    this.focusIso = iso;
    this.afterChange();
    return { ok: true, complete: this.end !== null, range: this.getSelectedRange() };
  }

  reject(reason) {
    this.say(REASON_TEXT[reason] || 'That date cannot be picked.');
    this.paint();
    return { ok: false, reason };
  }

  /** Preview the range while an end date is still being chosen. */
  setHover(input) {
    if (!this.isPicking()) return null;
    const iso = input === null ? null : this.toISO(input);
    this.hover = iso && !disabledReason(iso, this.constraints) ? iso : null;
    this.paint();
    return this.displayRange();
  }

  applyPreset(key) {
    const spec = this.presets.find((p) => p.key === key);
    if (!spec) return { ok: false, reason: 'unknown-preset' };
    const raw = presetRange(spec, this.today());
    const trimmed = raw ? trimRange(raw, this.constraints) : null;
    if (!trimmed) {
      this.say(`${spec.label}: ${REASON_TEXT.empty}`);
      return { ok: false, reason: 'empty' };
    }
    if (this.blockSpanning && hasDisabledBetween(trimmed.start, trimmed.end, this.constraints)) {
      this.say(`${spec.label}: ${REASON_TEXT['spans-disabled']}`);
      return { ok: false, reason: 'spans-disabled' };
    }
    this.start = trimmed.start;
    this.end = trimmed.end;
    this.hover = null;
    this.activePreset = key;
    this.focusIso = trimmed.start;
    const clipped = trimmed.start !== raw.start || trimmed.end !== raw.end;
    const range = this.getSelectedRange();
    this.say(`${spec.label}: ${formatLong(range.start)} to ${formatLong(range.end)}, ${range.days} days${clipped ? ', trimmed to the available window' : ''}.`);
    this.renderMonth(Number(trimmed.start.slice(0, 4)), Number(trimmed.start.slice(5, 7)) - 1);
    this.afterChange(true);
    return { ok: true, clipped, range };
  }

  clear() {
    this.start = null;
    this.end = null;
    this.hover = null;
    this.activePreset = null;
    this.say('Selection cleared.');
    this.afterChange();
  }

  /** Escape: drop a half-made pick first, then a finished range. */
  cancel() {
    this.clear();
  }

  setWeekStart(value) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > 6) return false;
    this.weekStart = n;
    this.renderMonth(this.viewYear, this.viewMonth);
    return true;
  }

  getSelectedRange() {
    if (!this.start || !this.end) {
      return { start: this.start, end: null, days: this.start ? 1 : 0, enabledDays: 0, iso: null };
    }
    return {
      start: this.start,
      end: this.end,
      days: inclusiveDays(this.start, this.end),
      enabledDays: countEnabled(this.start, this.end, this.constraints),
      iso: `${this.start}/${this.end}`
    };
  }

  say(text) {
    this.message = text;
    if (this.root) {
      const live = this.root.querySelector('[data-role="status"]');
      if (live) live.textContent = text;
    }
  }

  afterChange(skipRender) {
    if (!skipRender) this.renderMonth(this.viewYear, this.viewMonth);
    if (this.root) this.paintReadout();
    if (this.onChange) this.onChange(this.getSelectedRange(), this);
  }

  /* --- keyboard --- */

  moveFocus(iso, focusDom = true) {
    const c = this.constraints;
    if ((c.min && iso < c.min) || (c.max && iso > c.max)) return false;
    this.focusIso = iso;
    if (Number(iso.slice(0, 4)) !== this.viewYear || Number(iso.slice(5, 7)) - 1 !== this.viewMonth) {
      this.renderMonth(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1);
    }
    if (this.isPicking()) this.setHover(iso); else this.paint();
    if (this.root && focusDom) {
      const cell = this.cells.get(iso);
      if (cell) cell.focus();
    }
    return true;
  }

  handleKey(event) {
    const key = event.key;
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      this.selectDate(this.focusIso);
      this.focusCell();
      return true;
    }
    if (key === 'Escape') {
      event.preventDefault();
      this.cancel();
      this.focusCell();
      return true;
    }
    const target = keyTarget(key, this.focusIso, this.weekStart, event.shiftKey);
    if (!target) return false;
    event.preventDefault();
    this.moveFocus(target);
    return true;
  }

  focusCell() {
    const cell = this.cells.get(this.focusIso);
    if (cell) cell.focus();
  }

  /* --- DOM --- */

  mount() {
    const root = this.root;
    this.gridEl = root.querySelector('[data-role="grid"]');
    this.titleEl = root.querySelector('[data-role="month-title"]');
    this.prevBtn = root.querySelector('[data-role="prev"]');
    this.nextBtn = root.querySelector('[data-role="next"]');
    // Delegated listeners on the grid: cells are never replaced by hover painting,
    // so a click that follows a hover always lands on the same element.
    this.gridEl.addEventListener('click', (event) => {
      const cell = event.target.closest('[data-iso]');
      if (cell) this.selectDate(cell.dataset.iso);
    });
    this.gridEl.addEventListener('mouseover', (event) => {
      const cell = event.target.closest('[data-iso]');
      if (cell && this.isPicking()) this.setHover(cell.dataset.iso);
    });
    this.gridEl.addEventListener('mouseleave', () => {
      if (this.isPicking()) this.setHover(null);
    });
    this.gridEl.addEventListener('focusin', (event) => {
      const cell = event.target.closest('[data-iso]');
      if (!cell || cell.dataset.iso === this.focusIso) return;
      this.focusIso = cell.dataset.iso;
      if (this.isPicking()) this.setHover(this.focusIso); else this.paint();
    });
    this.gridEl.addEventListener('keydown', (event) => this.handleKey(event));
    this.prevBtn.addEventListener('click', () => this.renderMonth(this.viewYear, this.viewMonth - 1));
    this.nextBtn.addEventListener('click', () => this.renderMonth(this.viewYear, this.viewMonth + 1));
    root.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => this.applyPreset(btn.dataset.preset));
    });
    const clearBtn = root.querySelector('[data-role="clear"]');
    if (clearBtn) clearBtn.addEventListener('click', () => this.clear());
    const weekSel = root.querySelector('[data-role="week-start"]');
    if (weekSel) {
      weekSel.value = String(this.weekStart);
      weekSel.addEventListener('change', () => this.setWeekStart(weekSel.value));
    }
  }

  paintGrid(model) {
    const doc = this.gridEl.ownerDocument;
    const key = `${model.year}-${model.month}-${this.weekStart}`;
    if (key === this.gridKey) {
      // Same month on screen: only restyle, so the focused cell keeps focus.
      this.paint();
      this.paintReadout();
      return;
    }
    this.gridKey = key;
    this.titleEl.textContent = model.title;
    const head = doc.createElement('thead');
    const headRow = doc.createElement('tr');
    for (let i = 0; i < 7; i += 1) {
      const dayIndex = (this.weekStart + i) % 7;
      const th = doc.createElement('th');
      th.scope = 'col';
      th.abbr = WEEKDAY_NAMES[dayIndex];
      th.textContent = WEEKDAY_SHORT[dayIndex].slice(0, 2);
      headRow.append(th);
    }
    head.append(headRow);
    const body = doc.createElement('tbody');
    this.cells = new Map();
    model.weeks.forEach((week) => {
      const tr = doc.createElement('tr');
      week.forEach((cell) => {
        const td = doc.createElement('td');
        td.setAttribute('role', 'gridcell');
        td.dataset.iso = cell.iso;
        td.textContent = String(cell.day);
        td.classList.add('drp-day');
        if (!cell.inMonth) td.classList.add('is-outside');
        this.cells.set(cell.iso, td);
        tr.append(td);
      });
      body.append(tr);
    });
    this.gridEl.replaceChildren(head, body);
    this.paint();
    const c = this.constraints;
    const firstOfView = `${pad(this.viewYear, 4)}-${pad(this.viewMonth + 1)}-01`;
    const lastOfView = `${pad(this.viewYear, 4)}-${pad(this.viewMonth + 1)}-${pad(daysInMonth(this.viewYear, this.viewMonth))}`;
    this.prevBtn.disabled = Boolean(c.min) && c.min >= firstOfView;
    this.nextBtn.disabled = Boolean(c.max) && c.max <= lastOfView;
    this.paintReadout();
  }

  /** Update classes in place; never rebuilds the cells. */
  paint() {
    if (!this.root) return;
    this.cells.forEach((td, iso) => {
      const s = this.cellState(iso);
      td.classList.toggle('is-disabled', s.disabled);
      td.classList.toggle('is-today', s.today);
      td.classList.toggle('is-start', s.start);
      td.classList.toggle('is-end', s.end);
      td.classList.toggle('is-single', s.single);
      td.classList.toggle('is-in-range', s.inRange);
      td.classList.toggle('is-preview', s.preview && (s.start || s.end || s.inRange));
      const committed = this.start && this.end && iso >= this.start && iso <= this.end;
      td.setAttribute('aria-selected', committed || (this.isPicking() && iso === this.start) ? 'true' : 'false');
      if (s.disabled) td.setAttribute('aria-disabled', 'true'); else td.removeAttribute('aria-disabled');
      td.tabIndex = iso === this.focusIso ? 0 : -1;
      let label = formatLong(iso);
      if (s.today) label += ', today';
      if (s.start && !s.single) label += ', range start';
      if (s.end && !s.single) label += ', range end';
      if (s.disabled) label += `, unavailable (${reasonLabel(s.reason)})`;
      td.setAttribute('aria-label', label);
      td.title = s.disabled ? reasonLabel(s.reason) : '';
    });
    this.root.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.preset === this.activePreset ? 'true' : 'false');
    });
  }

  paintReadout() {
    const r = this.getSelectedRange();
    const set = (role, text) => {
      const el = this.root.querySelector(`[data-role="${role}"]`);
      if (el) el.textContent = text;
    };
    set('start', r.start ? formatLong(r.start) : '-');
    set('end', r.end ? formatLong(r.end) : '-');
    set('days', r.end ? `${r.days} ${r.days === 1 ? 'day' : 'days'} (${r.enabledDays} available)` : '-');
    set('iso', r.iso || (r.start ? `${r.start}/...` : '-'));
  }
}

function reasonLabel(reason) {
  return {
    'before-min': 'before the allowed window',
    'after-max': 'after the allowed window',
    blocked: 'not available',
    weekday: 'closed this weekday',
    holiday: 'holiday closure'
  }[reason] || 'unavailable';
}

/* ---------- demo data: items placed relative to "today" ---------- */

export function resolveBound(bound, today) {
  if (!bound) return null;
  if (bound.date) return bound.date;
  return addDays(today, bound.offset);
}

export function buildConstraintOptions(config, today) {
  return {
    min: resolveBound(config.min, today),
    max: resolveBound(config.max, today),
    disabledWeekdays: config.disabledWeekdays,
    disabledRules: config.disabledRules,
    disabledDates: (config.disabledOffsets || []).map((o) => addDays(today, o)),
    blockSpanning: config.blockSpanning
  };
}

/** Place each demo item on a date; items that fall on a closed day slide to the next open one. */
export function materializeItems(items, today, constraints) {
  return items
    .map((item, index) => {
      let date = addDays(today, item.offset);
      const open = nextEnabled(date, constraints);
      if (open) date = open;
      return { ...item, date, index };
    })
    .sort((a, b) => compareISO(a.date, b.date) || a.index - b.index);
}

export function summarizeItems(items, range) {
  const inside = range ? items.filter((it) => it.date >= range.start && it.date <= range.end) : [];
  return {
    items: inside,
    count: inside.length,
    total: inside.reduce((sum, it) => sum + it.value, 0)
  };
}

export function formatValue(value, config) {
  const rounded = Math.round(value * 10) / 10;
  return `${config.summary.prefix || ''}${rounded.toLocaleString('en-US')}${config.summary.suffix || ''}`;
}

function renderResults(page, config, items, range) {
  const doc = page.ownerDocument;
  const head = page.querySelector('[data-role="results-head"]');
  const stats = page.querySelector('[data-role="stats"]');
  const list = page.querySelector('[data-role="list"]');
  const summary = summarizeItems(items, range);
  head.textContent = range
    ? `${config.summary.itemsLabel} from ${formatLong(range.start)} to ${formatLong(range.end)}`
    : `${config.summary.itemsLabel}: choose a range to filter`;
  const tiles = [
    [config.summary.itemsLabel, String(summary.count)],
    [config.summary.valueLabel, formatValue(summary.total, config)],
    [config.summary.averageLabel, summary.count ? formatValue(summary.total / summary.count, config) : '-']
  ];
  stats.replaceChildren(...tiles.map(([label, value]) => {
    const div = doc.createElement('div');
    const dt = doc.createElement('span');
    const dd = doc.createElement('strong');
    dt.textContent = label;
    dd.textContent = value;
    div.append(dt, dd);
    return div;
  }));
  const shown = (range ? summary.items : items.slice(0, 5)).slice(0, 8);
  const rows = shown.map((it) => {
    const li = doc.createElement('li');
    const date = doc.createElement('time');
    date.dateTime = it.date;
    date.textContent = formatLong(it.date);
    const body = doc.createElement('span');
    const title = doc.createElement('b');
    title.textContent = it.title;
    const meta = doc.createElement('small');
    meta.textContent = it.meta;
    body.append(title, meta);
    const value = doc.createElement('em');
    value.textContent = formatValue(it.value, config);
    li.append(date, body, value);
    return li;
  });
  if (range && summary.count > shown.length) {
    const more = doc.createElement('li');
    more.className = 'drp-more';
    more.textContent = `+ ${summary.count - shown.length} more in this range`;
    rows.push(more);
  }
  if (range && summary.count === 0) {
    const none = doc.createElement('li');
    none.className = 'drp-more';
    none.textContent = config.summary.emptyText;
    rows.push(none);
  }
  list.replaceChildren(...rows);
}

export function initPage(doc = globalThis.document) {
  const page = doc.querySelector('[data-date-range-picker]');
  if (!page) return null;
  const config = PAGE_CONFIG;
  const clock = () => (config.fixedToday ? new Date(...config.fixedToday) : new Date());
  const today = normalizeDate(clock());
  const options = buildConstraintOptions(config, today);
  const constraints = normalizeConstraints(options);
  const items = materializeItems(config.items, today, constraints);
  const picker = new EdtechAcademyDateRangePicker({
    root: page,
    clock,
    weekStart: config.weekStart,
    presets: config.presets,
    ...options,
    onChange: (range) => renderResults(page, config, items, range.end ? range : null)
  });
  renderResults(page, config, items, null);
  doc.defaultView.__dateRangePicker = picker;
  return picker;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initPage());
  } else {
    initPage();
  }
}
