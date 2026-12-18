// CloudPulse date range picker.
// A zero-dependency range selector: a pure date engine (UTC day numbers, so DST
// never shifts a date), a range state machine and a small DOM layer on top.

const MS_PER_DAY = 86400000;

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
export const WEEKDAY_NAMES = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'
];
export const PRESET_KEYS = ['last7', 'last30', 'thisMonth', 'lastMonth', 'thisQuarter'];
export const PRESET_LABELS = {
  last7: 'Last 7 Days',
  last30: 'Last 30 Days',
  thisMonth: 'This Month',
  lastMonth: 'Last Month',
  thisQuarter: 'This Quarter'
};

/* ------------------------------------------------------------------ */
/* Pure date maths. A "day number" is whole days since 1970-01-01 UTC.  */
/* ------------------------------------------------------------------ */

export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

// month may overflow (12 -> January of next year, -1 -> December of last year)
export function normalizeMonth(year, month) {
  const total = year * 12 + month;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

export function daysInMonth(year, month) {
  const { year: y, month: m } = normalizeMonth(year, month);
  if (m === 1) return isLeapYear(y) ? 29 : 28;
  return [3, 5, 8, 10].includes(m) ? 30 : 31;
}

export const toDayNumber = (year, month, day) => Math.round(Date.UTC(year, month, day) / MS_PER_DAY);

export function fromDayNumber(dayNumber) {
  const date = new Date(dayNumber * MS_PER_DAY);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate() };
}

export function toISO(dayNumber) {
  const { year, month, day } = fromDayNumber(dayNumber);
  return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// Day number from an ISO string (YYYY-MM-DD) or a Date (read as its UTC calendar day).
// Returns null for anything that is not a real calendar date, e.g. 2025-02-29.
export function toDay(input) {
  if (input === null || input === undefined || input === '') return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return toDayNumber(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate());
  }
  if (typeof input !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (month < 0 || month > 11 || day < 1 || day > daysInMonth(year, month)) return null;
  return toDayNumber(year, month, day);
}

// 0 = Sunday ... 6 = Saturday. 1970-01-01 was a Thursday.
export const weekdayOf = (dayNumber) => (((dayNumber + 4) % 7) + 7) % 7;

export const addDays = (dayNumber, amount) => dayNumber + amount;

// Same day-of-month in another month, clamped (31 Jan + 1 month = 28/29 Feb).
export function addMonths(dayNumber, amount) {
  const { year, month, day } = fromDayNumber(dayNumber);
  const target = normalizeMonth(year, month + amount);
  return toDayNumber(target.year, target.month, Math.min(day, daysInMonth(target.year, target.month)));
}

// Both ends included: 2026-03-01 to 2026-03-01 is 1 day. Order does not matter.
export const inclusiveDayCount = (a, b) => Math.abs(b - a) + 1;

export function normalizeRange(a, b) {
  return a <= b ? { start: a, end: b, swapped: false } : { start: b, end: a, swapped: true };
}

// The calendar day of a clock reading, in the viewer's local time.
export function dayFromClock(clock) {
  const now = clock();
  return toDayNumber(now.getFullYear(), now.getMonth(), now.getDate());
}

export function weekdayLabels(weekStart = 0) {
  return Array.from({ length: 7 }, (_, i) => WEEKDAY_NAMES[(weekStart + i) % 7]);
}

export function formatLong(dayNumber) {
  const { year, month, day } = fromDayNumber(dayNumber);
  return `${WEEKDAY_NAMES[weekdayOf(dayNumber)]}, ${day} ${MONTH_NAMES[month]} ${year}`;
}

export function formatShort(dayNumber) {
  const { year, month, day } = fromDayNumber(dayNumber);
  return `${day} ${MONTH_NAMES[month].slice(0, 3)} ${year}`;
}

function toDaySet(list) {
  const set = new Set();
  for (const item of list || []) {
    const day = toDay(item);
    if (day !== null) set.add(day);
  }
  return set;
}

/**
 * Month grid made of whole weeks. `weekStart` is 0 (Sunday) to 6; the leading
 * offset is how many days of the previous month fill the first row.
 */
export function buildMonthGrid(year, month, options = {}) {
  const { weekStart = 0, min = null, max = null, today = null } = options;
  const disabled = options.disabled instanceof Set ? options.disabled : toDaySet(options.disabledDates);
  const view = normalizeMonth(year, month);
  const first = toDayNumber(view.year, view.month, 1);
  const length = daysInMonth(view.year, view.month);
  const offset = (weekdayOf(first) - weekStart + 7) % 7;
  const rows = Math.ceil((offset + length) / 7);
  const weeks = [];
  for (let row = 0; row < rows; row += 1) {
    const week = [];
    for (let col = 0; col < 7; col += 1) {
      const dayNumber = first - offset + row * 7 + col;
      const parts = fromDayNumber(dayNumber);
      const outOfBounds = (min !== null && dayNumber < min) || (max !== null && dayNumber > max);
      week.push({
        iso: toISO(dayNumber),
        dayNumber,
        day: parts.day,
        inMonth: parts.month === view.month && parts.year === view.year,
        weekday: weekdayOf(dayNumber),
        isToday: today !== null && dayNumber === today,
        outOfBounds,
        disabled: outOfBounds || disabled.has(dayNumber)
      });
    }
    weeks.push(week);
  }
  return {
    year: view.year,
    month: view.month,
    label: `${MONTH_NAMES[view.month]} ${view.year}`,
    daysInMonth: length,
    offset,
    weekdays: weekdayLabels(weekStart),
    weeks
  };
}

export const quarterStartMonth = (month) => Math.floor(month / 3) * 3;

export function clampRange(range, min = null, max = null) {
  if (!range) return null;
  const inside = (min === null || range.end >= min) && (max === null || range.start <= max);
  if (!inside) return null;
  let { start, end } = range;
  if (min !== null) start = Math.max(start, min);
  if (max !== null) end = Math.min(end, max);
  return start <= end ? { start, end } : null;
}

/**
 * Preset ranges worked out from "today" (a day number), then clamped to the
 * min/max bounds. Returns null for an unknown key or a range fully out of bounds.
 */
export function presetRange(key, today, bounds = {}) {
  const { year, month } = fromDayNumber(today);
  let range;
  switch (key) {
    case 'last7':
      range = { start: today - 6, end: today };
      break;
    case 'last30':
      range = { start: today - 29, end: today };
      break;
    case 'thisMonth':
      range = { start: toDayNumber(year, month, 1), end: toDayNumber(year, month, daysInMonth(year, month)) };
      break;
    case 'lastMonth': {
      const prev = normalizeMonth(year, month - 1);
      range = {
        start: toDayNumber(prev.year, prev.month, 1),
        end: toDayNumber(prev.year, prev.month, daysInMonth(prev.year, prev.month))
      };
      break;
    }
    case 'thisQuarter': {
      const startMonth = quarterStartMonth(month);
      range = {
        start: toDayNumber(year, startMonth, 1),
        end: toDayNumber(year, startMonth + 2, daysInMonth(year, startMonth + 2))
      };
      break;
    }
    default:
      return null;
  }
  return clampRange(range, bounds.min ?? null, bounds.max ?? null);
}

/* ------------------------------------------------------------------ */
/* Demo data and summary maths for the page                            */
/* ------------------------------------------------------------------ */

export function materializeRows(rows, today) {
  return rows
    .map((row) => ({ ...row, day: row.date ? toDay(row.date) : today + (row.offset || 0) }))
    .filter((row) => row.day !== null)
    .sort((a, b) => a.day - b.day);
}

export function formatValue(value, format) {
  const rounded = Math.round(value);
  switch (format) {
    case 'money': return `$${rounded.toLocaleString('en-US')}`;
    case 'hours': return `${rounded} h`;
    case 'minutes': return `${rounded} min`;
    case 'compact':
      if (rounded >= 1000000) return `${(rounded / 1000000).toFixed(2)}M`;
      if (rounded >= 1000) return `${(rounded / 1000).toFixed(1)}k`;
      return String(rounded);
    default: return String(rounded);
  }
}

export function summarizeRows(rows, range, stats) {
  const inRange = range ? rows.filter((row) => row.day >= range.start && row.day <= range.end) : [];
  const values = stats.map((stat) => {
    const numbers = inRange.map((row) => row[stat.field] || 0);
    let value = 0;
    if (stat.op === 'count') value = inRange.length;
    else if (stat.op === 'sum') value = numbers.reduce((a, b) => a + b, 0);
    else if (stat.op === 'max') value = numbers.length ? Math.max(...numbers) : 0;
    else if (stat.op === 'avg') value = numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : 0;
    return { label: stat.label, value, text: formatValue(value, stat.format) };
  });
  return { rows: inRange, stats: values };
}

export const PAGE_CONFIG = {
  weekStart: 1,
  min: '2025-01-01',
  max: 'today',
  disabledDates: [],
  disabledMode: 'endpoints',
  presets: [
    'last7',
    'last30',
    'thisMonth',
    'lastMonth',
    'thisQuarter'
  ],
  fixedToday: null,
  listSort: 'amount-desc',
  rowFormat: 'compact',
  stats: [
    {
      label: 'Total requests',
      op: 'sum',
      field: 'amount',
      format: 'compact'
    },
    {
      label: 'Daily average',
      op: 'avg',
      field: 'amount',
      format: 'compact'
    },
    {
      label: 'Peak day',
      op: 'max',
      field: 'amount',
      format: 'compact'
    }
  ],
  emptyPrompt: 'Pick a start and an end date to total the traced requests in between.',
  emptyResult: 'No trace data in this range. Retention covers the last 120 days.',
  rows: [
    {
      offset: 0,
      title: 'Traced LLM requests',
      amount: 41000
    },
    {
      offset: -1,
      title: 'Traced LLM requests',
      amount: 74392
    },
    {
      offset: -2,
      title: 'Traced LLM requests',
      amount: 68637
    },
    {
      offset: -3,
      title: 'Traced LLM requests',
      amount: 62788
    },
    {
      offset: -4,
      title: 'Traced LLM requests',
      amount: 56804
    },
    {
      offset: -5,
      title: 'Traced LLM requests',
      amount: 31402
    },
    {
      offset: -6,
      title: 'Traced LLM requests',
      amount: 51703
    },
    {
      offset: -7,
      title: 'Traced LLM requests',
      amount: 76813
    },
    {
      offset: -8,
      title: 'Traced LLM requests',
      amount: 69997
    },
    {
      offset: -9,
      title: 'Traced LLM requests',
      amount: 62943
    },
    {
      offset: -10,
      title: 'Traced LLM requests',
      amount: 55656
    },
    {
      offset: -11,
      title: 'Traced LLM requests',
      amount: 48151
    },
    {
      offset: -12,
      title: 'Traced LLM requests',
      amount: 49323
    },
    {
      offset: -13,
      title: 'Traced LLM requests',
      amount: 44450
    },
    {
      offset: -14,
      title: 'Traced LLM requests',
      amount: 63710
    },
    {
      offset: -15,
      title: 'Traced LLM requests',
      amount: 55647
    },
    {
      offset: -16,
      title: 'Traced LLM requests',
      amount: 47550
    },
    {
      offset: -17,
      title: 'Traced LLM requests',
      amount: 39467
    },
    {
      offset: -18,
      title: 'Traced LLM requests',
      amount: 70545
    },
    {
      offset: -19,
      title: 'Traced LLM requests',
      amount: 38830
    },
    {
      offset: -20,
      title: 'Traced LLM requests',
      amount: 34013
    },
    {
      offset: -21,
      title: 'Traced LLM requests',
      amount: 47271
    },
    {
      offset: -22,
      title: 'Traced LLM requests',
      amount: 39890
    },
    {
      offset: -23,
      title: 'Traced LLM requests',
      amount: 71838
    },
    {
      offset: -24,
      title: 'Traced LLM requests',
      amount: 64923
    },
    {
      offset: -25,
      title: 'Traced LLM requests',
      amount: 58246
    },
    {
      offset: -26,
      title: 'Traced LLM requests',
      amount: 32115
    },
    {
      offset: -27,
      title: 'Traced LLM requests',
      amount: 28249
    },
    {
      offset: -28,
      title: 'Traced LLM requests',
      amount: 39512
    },
    {
      offset: -29,
      title: 'Traced LLM requests',
      amount: 72712
    },
    {
      offset: -30,
      title: 'Traced LLM requests',
      amount: 66924
    },
    {
      offset: -31,
      title: 'Traced LLM requests',
      amount: 61201
    },
    {
      offset: -32,
      title: 'Traced LLM requests',
      amount: 55499
    },
    {
      offset: -33,
      title: 'Traced LLM requests',
      amount: 30857
    },
    {
      offset: -34,
      title: 'Traced LLM requests',
      amount: 27258
    },
    {
      offset: -35,
      title: 'Traced LLM requests',
      amount: 77142
    },
    {
      offset: -36,
      title: 'Traced LLM requests',
      amount: 71062
    },
    {
      offset: -37,
      title: 'Traced LLM requests',
      amount: 64792
    },
    {
      offset: -38,
      title: 'Traced LLM requests',
      amount: 58308
    },
    {
      offset: -39,
      title: 'Traced LLM requests',
      amount: 51591
    },
    {
      offset: -40,
      title: 'Traced LLM requests',
      amount: 51916
    },
    {
      offset: -41,
      title: 'Traced LLM requests',
      amount: 47457
    },
    {
      offset: -42,
      title: 'Traced LLM requests',
      amount: 69128
    },
    {
      offset: -43,
      title: 'Traced LLM requests',
      amount: 61506
    },
    {
      offset: -44,
      title: 'Traced LLM requests',
      amount: 53710
    },
    {
      offset: -45,
      title: 'Traced LLM requests',
      amount: 45773
    },
    {
      offset: -46,
      title: 'Traced LLM requests',
      amount: 76837
    },
    {
      offset: -47,
      title: 'Traced LLM requests',
      amount: 42624
    },
    {
      offset: -48,
      title: 'Traced LLM requests',
      amount: 37605
    },
    {
      offset: -49,
      title: 'Traced LLM requests',
      amount: 52601
    },
    {
      offset: -50,
      title: 'Traced LLM requests',
      amount: 44636
    },
    {
      offset: -51,
      title: 'Traced LLM requests',
      amount: 36801
    },
    {
      offset: -52,
      title: 'Traced LLM requests',
      amount: 68233
    },
    {
      offset: -53,
      title: 'Traced LLM requests',
      amount: 60763
    },
    {
      offset: -54,
      title: 'Traced LLM requests',
      amount: 33179
    },
    {
      offset: -55,
      title: 'Traced LLM requests',
      amount: 28830
    },
    {
      offset: -56,
      title: 'Traced LLM requests',
      amount: 39725
    },
    {
      offset: -57,
      title: 'Traced LLM requests',
      amount: 72284
    },
    {
      offset: -58,
      title: 'Traced LLM requests',
      amount: 65963
    },
    {
      offset: -59,
      title: 'Traced LLM requests',
      amount: 59839
    },
    {
      offset: -60,
      title: 'Traced LLM requests',
      amount: 53881
    },
    {
      offset: -61,
      title: 'Traced LLM requests',
      amount: 29792
    },
    {
      offset: -62,
      title: 'Traced LLM requests',
      amount: 26230
    },
    {
      offset: -63,
      title: 'Traced LLM requests',
      amount: 75702
    },
    {
      offset: -64,
      title: 'Traced LLM requests',
      amount: 69989
    },
    {
      offset: -65,
      title: 'Traced LLM requests',
      amount: 64221
    },
    {
      offset: -66,
      title: 'Traced LLM requests',
      amount: 58352
    },
    {
      offset: -67,
      title: 'Traced LLM requests',
      amount: 52342
    },
    {
      offset: -68,
      title: 'Traced LLM requests',
      amount: 28616
    },
    {
      offset: -69,
      title: 'Traced LLM requests',
      amount: 48894
    },
    {
      offset: -70,
      title: 'Traced LLM requests',
      amount: 72244
    },
    {
      offset: -71,
      title: 'Traced LLM requests',
      amount: 65388
    },
    {
      offset: -72,
      title: 'Traced LLM requests',
      amount: 58294
    },
    {
      offset: -73,
      title: 'Traced LLM requests',
      amount: 50969
    },
    {
      offset: -74,
      title: 'Traced LLM requests',
      amount: 82530
    },
    {
      offset: -75,
      title: 'Traced LLM requests',
      amount: 46377
    },
    {
      offset: -76,
      title: 'Traced LLM requests',
      amount: 41489
    },
    {
      offset: -77,
      title: 'Traced LLM requests',
      amount: 58919
    },
    {
      offset: -78,
      title: 'Traced LLM requests',
      amount: 50847
    },
    {
      offset: -79,
      title: 'Traced LLM requests',
      amount: 42749
    },
    {
      offset: -80,
      title: 'Traced LLM requests',
      amount: 73773
    },
    {
      offset: -81,
      title: 'Traced LLM requests',
      amount: 65765
    },
    {
      offset: -82,
      title: 'Traced LLM requests',
      amount: 35880
    },
    {
      offset: -83,
      title: 'Traced LLM requests',
      amount: 31081
    },
    {
      offset: -84,
      title: 'Traced LLM requests',
      amount: 42575
    },
    {
      offset: -85,
      title: 'Traced LLM requests',
      amount: 35232
    },
    {
      offset: -86,
      title: 'Traced LLM requests',
      amount: 67219
    },
    {
      offset: -87,
      title: 'Traced LLM requests',
      amount: 60344
    },
    {
      offset: -88,
      title: 'Traced LLM requests',
      amount: 53707
    },
    {
      offset: -89,
      title: 'Traced LLM requests',
      amount: 29324
    },
    {
      offset: -90,
      title: 'Traced LLM requests',
      amount: 25478
    },
    {
      offset: -91,
      title: 'Traced LLM requests',
      amount: 74171
    },
    {
      offset: -92,
      title: 'Traced LLM requests',
      amount: 68293
    },
    {
      offset: -93,
      title: 'Traced LLM requests',
      amount: 62518
    },
    {
      offset: -94,
      title: 'Traced LLM requests',
      amount: 56803
    },
    {
      offset: -95,
      title: 'Traced LLM requests',
      amount: 51099
    },
    {
      offset: -96,
      title: 'Traced LLM requests',
      amount: 28123
    },
    {
      offset: -97,
      title: 'Traced LLM requests',
      amount: 48756
    },
    {
      offset: -98,
      title: 'Traced LLM requests',
      amount: 72692
    },
    {
      offset: -99,
      title: 'Traced LLM requests',
      amount: 66582
    },
    {
      offset: -100,
      title: 'Traced LLM requests',
      amount: 60278
    },
    {
      offset: -101,
      title: 'Traced LLM requests',
      amount: 53755
    },
    {
      offset: -102,
      title: 'Traced LLM requests',
      amount: 46999
    },
    {
      offset: -103,
      title: 'Traced LLM requests',
      amount: 49044
    },
    {
      offset: -104,
      title: 'Traced LLM requests',
      amount: 44561
    },
    {
      offset: -105,
      title: 'Traced LLM requests',
      amount: 64420
    },
    {
      offset: -106,
      title: 'Traced LLM requests',
      amount: 56767
    },
    {
      offset: -107,
      title: 'Traced LLM requests',
      amount: 48944
    },
    {
      offset: -108,
      title: 'Traced LLM requests',
      amount: 80088
    },
    {
      offset: -109,
      title: 'Traced LLM requests',
      amount: 72040
    },
    {
      offset: -110,
      title: 'Traced LLM requests',
      amount: 39647
    },
    {
      offset: -111,
      title: 'Traced LLM requests',
      amount: 34631
    },
    {
      offset: -112,
      title: 'Traced LLM requests',
      amount: 47815
    },
    {
      offset: -113,
      title: 'Traced LLM requests',
      amount: 39868
    },
    {
      offset: -114,
      title: 'Traced LLM requests',
      amount: 71159
    },
    {
      offset: -115,
      title: 'Traced LLM requests',
      amount: 63523
    },
    {
      offset: -116,
      title: 'Traced LLM requests',
      amount: 56089
    },
    {
      offset: -117,
      title: 'Traced LLM requests',
      amount: 30305
    },
    {
      offset: -118,
      title: 'Traced LLM requests',
      amount: 25980
    },
    {
      offset: -119,
      title: 'Traced LLM requests',
      amount: 35169
    },
    {
      offset: -120,
      title: 'Traced LLM requests',
      amount: 67767
    }
  ],
  resultsTitle: 'Busiest days'
};

/* ------------------------------------------------------------------ */
/* The picker                                                          */
/* ------------------------------------------------------------------ */

export class SaasLaunchpadDateRangePicker {
  constructor(options = {}) {
    this.clock = options.clock || (() => new Date());
    this.weekStart = Number.isInteger(options.weekStart) ? ((options.weekStart % 7) + 7) % 7 : 0;
    this.min = toDay(options.min);
    this.max = toDay(options.max);
    this.disabled = toDaySet(options.disabledDates);
    // 'endpoints': a range may pass over a disabled day, only its ends are checked.
    // 'block': a range containing any disabled day is refused.
    this.disabledMode = options.disabledMode === 'block' ? 'block' : 'endpoints';
    this.presetKeys = options.presets || PRESET_KEYS;
    this.onChange = options.onChange || null;
    this.root = null;
    this.start = null;
    this.end = null;
    this.hover = null;
    this.status = 'Pick a start date.';
    this.activePreset = null;
    this.focusDay = this.clampToBounds(this.today());
    const view = fromDayNumber(this.focusDay);
    this.view = { year: view.year, month: view.month };
    this.grid = null;
    if (options.root) this.attach(options.root);
  }

  today() {
    return dayFromClock(this.clock);
  }

  clampToBounds(day) {
    if (this.min !== null && day < this.min) return this.min;
    if (this.max !== null && day > this.max) return this.max;
    return day;
  }

  isDisabled(day) {
    return (this.min !== null && day < this.min) || (this.max !== null && day > this.max) || this.disabled.has(day);
  }

  get phase() {
    if (this.start === null) return 'idle';
    return this.end === null ? 'picking' : 'done';
  }

  /** Builds (and draws, when attached) the grid for a month. Month may overflow. */
  renderMonth(year, month) {
    this.view = normalizeMonth(year, month);
    this.grid = buildMonthGrid(this.view.year, this.view.month, {
      weekStart: this.weekStart,
      min: this.min,
      max: this.max,
      disabled: this.disabled,
      today: this.today()
    });
    if (this.root) this.draw();
    return this.grid;
  }

  /** Previewed range while the second date is still being chosen. */
  effectiveRange() {
    if (this.start === null) return null;
    if (this.end !== null) return { start: this.start, end: this.end };
    if (this.hover !== null && !this.isDisabled(this.hover)) {
      const { start, end } = normalizeRange(this.start, this.hover);
      return { start, end };
    }
    return { start: this.start, end: this.start };
  }

  rangeHasDisabled(start, end) {
    for (let day = start; day <= end; day += 1) {
      if (this.isDisabled(day)) return true;
    }
    return false;
  }

  /**
   * Range state machine: first pick sets the start, second pick the end (an
   * earlier second pick is swapped), a third pick starts a new range.
   */
  selectDate(date) {
    const day = toDay(date);
    if (day === null) return this.reject('That is not a valid date.', 'invalid');
    if (this.isDisabled(day)) return this.reject(`${formatLong(day)} is not available.`, 'disabled');
    this.activePreset = null;
    if (this.phase === 'picking') {
      const { start, end, swapped } = normalizeRange(this.start, day);
      if (this.disabledMode === 'block' && this.rangeHasDisabled(start, end)) {
        return this.reject('That range includes unavailable days. Pick another end date.', 'blocked');
      }
      this.start = start;
      this.end = end;
      this.hover = null;
      this.status = `Selected ${this.describe()}.`;
      this.changed();
      return { accepted: true, status: swapped ? 'swapped' : 'range', range: this.getSelectedRange() };
    }
    this.start = day;
    this.end = null;
    this.hover = null;
    this.status = `Start ${formatLong(day)}. Now pick an end date.`;
    this.changed();
    return { accepted: true, status: 'start', range: this.getSelectedRange() };
  }

  reject(message, status) {
    this.status = message;
    if (this.root) this.paint();
    return { accepted: false, status, range: this.getSelectedRange() };
  }

  hoverDate(date) {
    this.hover = date === null ? null : toDay(date);
    if (this.root) this.paint();
  }

  /** A preset range, or null when it is unknown, out of bounds or blocked by a disabled day. */
  presetFor(presetKey) {
    const range = presetRange(presetKey, this.today(), { min: this.min, max: this.max });
    if (!range) return null;
    if (this.disabledMode === 'block' && this.rangeHasDisabled(range.start, range.end)) return null;
    return range;
  }

  applyPreset(presetKey) {
    const range = this.presetFor(presetKey);
    if (!range) {
      this.status = `${PRESET_LABELS[presetKey] || 'That preset'} has no available days.`;
      if (this.root) this.paint();
      return null;
    }
    this.start = range.start;
    this.end = range.end;
    this.hover = null;
    this.activePreset = presetKey;
    this.focusDay = range.start;
    this.status = `${PRESET_LABELS[presetKey]}: ${this.describe()}.`;
    const startParts = fromDayNumber(range.start);
    this.renderMonth(startParts.year, startParts.month);
    this.changed();
    return this.getSelectedRange();
  }

  describe() {
    if (this.start === null) return 'no range';
    const days = inclusiveDayCount(this.start, this.end ?? this.start);
    return `${formatShort(this.start)} to ${formatShort(this.end ?? this.start)}, ${days} ${days === 1 ? 'day' : 'days'}`;
  }

  /** Completed range as ISO strings plus an inclusive day count, or nulls. */
  getSelectedRange() {
    if (this.start === null || this.end === null) {
      return { start: this.start === null ? null : toISO(this.start), end: null, days: 0, iso: null };
    }
    return {
      start: toISO(this.start),
      end: toISO(this.end),
      days: inclusiveDayCount(this.start, this.end),
      iso: `${toISO(this.start)}/${toISO(this.end)}`
    };
  }

  clear() {
    this.start = null;
    this.end = null;
    this.hover = null;
    this.activePreset = null;
    this.status = 'Selection cleared. Pick a start date.';
    this.changed();
  }

  setWeekStart(weekStart) {
    this.weekStart = ((Number(weekStart) % 7) + 7) % 7;
    return this.renderMonth(this.view.year, this.view.month);
  }

  shiftMonth(amount) {
    const next = normalizeMonth(this.view.year, this.view.month + amount);
    this.focusDay = this.clampToBounds(addMonths(this.focusDay, amount));
    return this.renderMonth(next.year, next.month);
  }

  canShift(amount) {
    const next = normalizeMonth(this.view.year, this.view.month + amount);
    const first = toDayNumber(next.year, next.month, 1);
    const last = toDayNumber(next.year, next.month, daysInMonth(next.year, next.month));
    return !((this.min !== null && last < this.min) || (this.max !== null && first > this.max));
  }

  moveFocus(newDay) {
    this.focusDay = this.clampToBounds(newDay);
    const parts = fromDayNumber(this.focusDay);
    if (this.phase === 'picking') this.hover = this.focusDay;
    if (parts.year !== this.view.year || parts.month !== this.view.month) {
      this.renderMonth(parts.year, parts.month);
    } else if (this.root) {
      this.paint();
    }
    this.focusButton();
  }

  /** Keyboard model for the grid. Returns true when the key was used. */
  handleKey(event) {
    const day = this.focusDay;
    const key = event.key;
    const column = (weekdayOf(day) - this.weekStart + 7) % 7;
    let next = null;
    if (key === 'ArrowLeft') next = day - 1;
    else if (key === 'ArrowRight') next = day + 1;
    else if (key === 'ArrowUp') next = day - 7;
    else if (key === 'ArrowDown') next = day + 7;
    else if (key === 'Home') next = day - column;
    else if (key === 'End') next = day + (6 - column);
    else if (key === 'PageUp') next = addMonths(day, event.shiftKey ? -12 : -1);
    else if (key === 'PageDown') next = addMonths(day, event.shiftKey ? 12 : 1);
    if (next !== null) {
      if (event.preventDefault) event.preventDefault();
      this.moveFocus(next);
      return true;
    }
    if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
      if (event.preventDefault) event.preventDefault();
      this.selectDate(toISO(day));
      this.focusButton();
      return true;
    }
    if (key === 'Escape') {
      if (event.preventDefault) event.preventDefault();
      if (this.start !== null) {
        this.clear();
      } else {
        this.status = 'Nothing selected. Pick a start date.';
        if (this.root) this.paint();
      }
      return true;
    }
    return false;
  }

  changed() {
    if (this.root) this.paint();
    if (this.onChange) this.onChange(this.getSelectedRange(), this);
  }

  /* ---------------------------- DOM layer ---------------------------- */

  attach(root) {
    this.root = root;
    const q = (name) => root.querySelector(`[data-role="${name}"]`);
    this.els = {
      grid: q('grid'),
      title: q('month-title'),
      prev: q('prev'),
      next: q('next'),
      start: q('start'),
      end: q('end'),
      iso: q('iso'),
      days: q('days'),
      status: q('status'),
      clear: q('clear'),
      weekStart: q('week-start')
    };
    const { grid } = this.els;
    this.els.prev?.addEventListener('click', () => this.shiftMonth(-1));
    this.els.next?.addEventListener('click', () => this.shiftMonth(1));
    this.els.clear?.addEventListener('click', () => this.clear());
    this.els.weekStart?.addEventListener('change', (event) => this.setWeekStart(event.target.value));
    root.querySelectorAll('[data-preset]').forEach((button) => {
      button.addEventListener('click', () => this.applyPreset(button.dataset.preset));
    });
    grid.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-iso]');
      if (!button) return;
      this.focusDay = toDay(button.dataset.iso);
      this.selectDate(button.dataset.iso);
      this.focusButton();
    });
    grid.addEventListener('mouseover', (event) => {
      const button = event.target.closest('button[data-iso]');
      if (button && this.phase === 'picking') this.hoverDate(button.dataset.iso);
    });
    grid.addEventListener('mouseleave', () => {
      if (this.hover !== null) this.hoverDate(null);
    });
    grid.addEventListener('keydown', (event) => this.handleKey(event));
    grid.addEventListener('focusin', (event) => {
      const button = event.target.closest('button[data-iso]');
      if (!button) return;
      this.focusDay = toDay(button.dataset.iso);
      if (this.phase === 'picking') this.hoverDate(button.dataset.iso);
    });
    this.renderMonth(this.view.year, this.view.month);
  }

  draw() {
    const { grid, title } = this.els;
    const doc = grid.ownerDocument;
    if (title) title.textContent = this.grid.label;
    grid.textContent = '';
    const head = doc.createElement('thead');
    const headRow = doc.createElement('tr');
    headRow.setAttribute('role', 'row');
    this.grid.weekdays.forEach((name) => {
      const th = doc.createElement('th');
      th.setAttribute('role', 'columnheader');
      th.setAttribute('scope', 'col');
      th.setAttribute('abbr', name);
      th.textContent = name.slice(0, 3);
      headRow.append(th);
    });
    head.append(headRow);
    const body = doc.createElement('tbody');
    this.grid.weeks.forEach((week) => {
      const tr = doc.createElement('tr');
      tr.setAttribute('role', 'row');
      week.forEach((cell) => {
        const td = doc.createElement('td');
        td.setAttribute('role', 'gridcell');
        td.dataset.iso = cell.iso;
        const button = doc.createElement('button');
        button.type = 'button';
        button.dataset.iso = cell.iso;
        button.textContent = String(cell.day);
        td.append(button);
        tr.append(td);
      });
      body.append(tr);
    });
    grid.append(head, body);
    this.paint();
  }

  /** Refreshes classes and ARIA on the existing cells (does not rebuild them). */
  paint() {
    if (!this.root || !this.grid) return;
    const range = this.effectiveRange();
    const picking = this.phase === 'picking';
    const cells = this.grid.weeks.flat();
    const visibleFocus = cells.some((cell) => cell.dayNumber === this.focusDay && cell.inMonth);
    const fallback = cells.find((cell) => cell.inMonth && !cell.disabled) || cells[0];
    const focusIso = visibleFocus ? toISO(this.focusDay) : fallback.iso;
    const byIso = new Map(cells.map((cell) => [cell.iso, cell]));
    this.els.grid.querySelectorAll('td[data-iso]').forEach((td) => {
      const cell = byIso.get(td.dataset.iso);
      const button = td.firstElementChild;
      const isStart = Boolean(range) && cell.dayNumber === range.start;
      const isEnd = Boolean(range) && cell.dayNumber === range.end;
      const inside = Boolean(range) && cell.dayNumber > range.start && cell.dayNumber < range.end;
      td.className = [
        'drp-cell',
        cell.inMonth ? '' : 'is-outside',
        inside ? 'is-in-range' : '',
        isStart ? 'is-range-start' : '',
        isEnd ? 'is-range-end' : '',
        picking && (inside || isEnd) ? 'is-preview' : ''
      ].filter(Boolean).join(' ');
      button.className = [
        'drp-day',
        cell.isToday ? 'is-today' : '',
        cell.disabled ? 'is-disabled' : '',
        cell.disabled && !cell.outOfBounds ? 'is-closed' : '',
        isStart || isEnd ? 'is-edge' : ''
      ].filter(Boolean).join(' ');
      td.setAttribute('aria-selected', String(isStart || isEnd || inside));
      if (cell.disabled) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
      button.tabIndex = cell.iso === focusIso ? 0 : -1;
      const notes = [
        cell.isToday ? 'today' : '',
        isStart && !picking ? 'range start' : '',
        isEnd && !picking ? 'range end' : '',
        isStart && picking ? 'range start, choose end' : '',
        cell.disabled ? 'unavailable' : ''
      ].filter(Boolean);
      button.setAttribute('aria-label', `${formatLong(cell.dayNumber)}${notes.length ? `, ${notes.join(', ')}` : ''}`);
    });
    const done = this.getSelectedRange();
    const { start, end, iso, days, status, prev, next } = this.els;
    if (start) start.textContent = this.start === null ? '-' : toISO(this.start);
    if (end) end.textContent = this.end === null ? '-' : toISO(this.end);
    if (iso) iso.textContent = done.iso || '-';
    if (days) days.textContent = done.iso ? `${done.days} ${done.days === 1 ? 'day' : 'days'}` : '-';
    if (status) status.textContent = this.status;
    if (prev) prev.disabled = !this.canShift(-1);
    if (next) next.disabled = !this.canShift(1);
    this.root.querySelectorAll('[data-preset]').forEach((button) => {
      const available = Boolean(this.presetFor(button.dataset.preset));
      button.setAttribute('aria-pressed', String(this.activePreset === button.dataset.preset));
      button.disabled = !available;
    });
  }

  focusButton() {
    if (!this.root) return;
    const button = this.els.grid.querySelector(`button[data-iso="${toISO(this.focusDay)}"]`);
    if (button) button.focus();
  }
}

/* ------------------------------------------------------------------ */
/* Page bootstrap (skipped when imported from Node for tests)          */
/* ------------------------------------------------------------------ */

function listItem(doc, className, text) {
  const li = doc.createElement('li');
  li.className = className;
  li.textContent = text;
  return li;
}

function renderResults(page, config, rows, range) {
  const summary = summarizeRows(rows, range, config.stats);
  const statsEl = page.querySelector('[data-role="stats"]');
  const listEl = page.querySelector('[data-role="list"]');
  const headEl = page.querySelector('[data-role="results-head"]');
  const doc = page.ownerDocument;
  statsEl.textContent = '';
  summary.stats.forEach((stat) => {
    const box = doc.createElement('div');
    box.className = 'drp-stat';
    const value = doc.createElement('strong');
    value.textContent = stat.text;
    const label = doc.createElement('span');
    label.textContent = stat.label;
    box.append(value, label);
    statsEl.append(box);
  });
  listEl.textContent = '';
  const ordered = config.listSort === 'amount-desc'
    ? [...summary.rows].sort((a, b) => b.amount - a.amount)
    : summary.rows;
  const shown = ordered.slice(0, 6);
  headEl.textContent = range
    ? `${config.resultsTitle}: ${formatShort(range.start)} to ${formatShort(range.end)}`
    : `${config.resultsTitle}: choose a range`;
  if (!range) {
    listEl.append(listItem(doc, 'drp-empty', config.emptyPrompt));
    return;
  }
  if (!shown.length) {
    listEl.append(listItem(doc, 'drp-empty', config.emptyResult));
    return;
  }
  shown.forEach((row) => {
    const li = doc.createElement('li');
    const when = doc.createElement('time');
    when.dateTime = toISO(row.day);
    when.textContent = formatShort(row.day);
    const what = doc.createElement('span');
    what.textContent = row.title;
    const value = doc.createElement('b');
    value.textContent = formatValue(row.amount, config.rowFormat);
    li.append(when, what, value);
    listEl.append(li);
  });
  if (ordered.length > shown.length) {
    listEl.append(listItem(doc, 'drp-more', `+ ${ordered.length - shown.length} more in this range`));
  }
}

export function initDateRangePicker(doc = globalThis.document) {
  const page = doc.querySelector('[data-date-range-picker]');
  if (!page) return null;
  const config = PAGE_CONFIG;
  const clock = config.fixedToday ? () => new Date(...config.fixedToday) : () => new Date();
  let rows = [];
  const picker = new SaasLaunchpadDateRangePicker({
    root: page,
    clock,
    weekStart: config.weekStart,
    min: config.min,
    max: config.max === 'today' ? toISO(dayFromClock(clock)) : config.max,
    disabledDates: config.disabledDates,
    disabledMode: config.disabledMode,
    presets: config.presets,
    onChange: (range, instance) => {
      const complete = instance.start !== null && instance.end !== null;
      renderResults(page, config, rows, complete ? { start: instance.start, end: instance.end } : null);
    }
  });
  rows = materializeRows(config.rows, picker.today());
  renderResults(page, config, rows, null);
  doc.defaultView.__datePicker = picker;
  return picker;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initDateRangePicker());
  } else {
    initDateRangePicker();
  }
}
