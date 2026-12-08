/**
 * SYNAPSE-EEG - calendar date range selector for the recording archive
 * Issue #5599 - NSoC 26 Level 2 feature
 *
 * Pick the window of EEG sessions to review. The engine below is pure (UTC day numbers, an
 * injectable clock, no DOM) so `node --test` covers it; the page wiring at the bottom paints
 * two months side by side with a per-day session heat and a summary of the chosen window.
 */

const MS_PER_DAY = 86400000;

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const PRESET_LABELS = {
  last7: 'Last 7 Days',
  last30: 'Last 30 Days',
  last90: 'Last 90 Days',
  thisMonth: 'This Month',
  lastMonth: 'Last Month',
  thisQuarter: 'This Quarter',
  lastQuarter: 'Last Quarter',
  yearToDate: 'Year to Date'
};

/* ------------------------------------------------------------------ */
/* UTC calendar maths (day number = days since 1970-01-01)              */
/* ------------------------------------------------------------------ */

const two = (n) => String(n).padStart(2, '0');

export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Fold any month index (negative, or above 11) into a real { year, month }. */
export function normalizeMonth(year, month) {
  const total = year * 12 + month;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

export function daysInMonth(year, month) {
  const m = normalizeMonth(year, month);
  if (m.month === 1) return isLeapYear(m.year) ? 29 : 28;
  return [3, 5, 8, 10].includes(m.month) ? 30 : 31;
}

export function toDayNumber(year, month, day) {
  const t = new Date(0);
  t.setUTCFullYear(year, month, day);
  return Math.floor(t.getTime() / MS_PER_DAY);
}

export function fromDayNumber(n) {
  const t = new Date(n * MS_PER_DAY);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth(), day: t.getUTCDate() };
}

/** 0 = Sunday. Day 0 (1970-01-01) was a Thursday. */
export const weekdayOf = (n) => (((n + 4) % 7) + 7) % 7;

export function toISO(n) {
  const d = fromDayNumber(n);
  return String(d.year).padStart(4, '0') + '-' + two(d.month + 1) + '-' + two(d.day);
}

/** Accepts 'YYYY-MM-DD', a Date (its UTC fields), { year, month, day } or an integer day number. */
export function parseDay(input) {
  if (typeof input === 'number') return Number.isInteger(input) ? input : null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime())
      ? null
      : toDayNumber(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate());
  }
  if (typeof input === 'string') {
    const text = input.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!m) return null;
    const n = toDayNumber(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return toISO(n) === text ? n : null;
  }
  if (input && typeof input === 'object' && 'year' in input) {
    const n = toDayNumber(input.year, input.month, input.day);
    const back = fromDayNumber(n);
    return back.year === input.year && back.month === input.month && back.day === input.day ? n : null;
  }
  return null;
}

/** Month arithmetic that clamps to the last day (31 Jan + 1 month = 28 or 29 Feb). */
export function addMonths(n, amount) {
  const d = fromDayNumber(n);
  const t = normalizeMonth(d.year, d.month + amount);
  return toDayNumber(t.year, t.month, Math.min(d.day, daysInMonth(t.year, t.month)));
}

export const inclusiveDays = (a, b) => Math.abs(b - a) + 1;

export function orderRange(a, b) {
  return a <= b ? { start: a, end: b, swapped: false } : { start: b, end: a, swapped: true };
}

export function formatShort(n) {
  const d = fromDayNumber(n);
  return d.day + ' ' + MONTH_NAMES[d.month].slice(0, 3) + ' ' + d.year;
}

export function formatLong(n) {
  const d = fromDayNumber(n);
  return WEEKDAY_NAMES[weekdayOf(n)] + ' ' + d.day + ' ' + MONTH_NAMES[d.month] + ' ' + d.year;
}

export function weekdayLabels(weekStart = 0) {
  return Array.from({ length: 7 }, (_, i) => {
    const index = (weekStart + i) % 7;
    return { index, name: WEEKDAY_NAMES[index], short: WEEKDAY_NAMES[index].slice(0, 2) };
  });
}

/** Presets come from a day number for "today", never from the real clock. */
export function presetRange(key, today) {
  const t = fromDayNumber(today);
  const q = Math.floor(t.month / 3) * 3;
  switch (key) {
    case 'last7': return { start: today - 6, end: today };
    case 'last30': return { start: today - 29, end: today };
    case 'last90': return { start: today - 89, end: today };
    case 'thisMonth': return { start: toDayNumber(t.year, t.month, 1), end: toDayNumber(t.year, t.month + 1, 0) };
    case 'lastMonth': return { start: toDayNumber(t.year, t.month - 1, 1), end: toDayNumber(t.year, t.month, 0) };
    case 'thisQuarter': return { start: toDayNumber(t.year, q, 1), end: toDayNumber(t.year, q + 3, 0) };
    case 'lastQuarter': return { start: toDayNumber(t.year, q - 3, 1), end: toDayNumber(t.year, q, 0) };
    case 'yearToDate': return { start: toDayNumber(t.year, 0, 1), end: today };
    default: return null;
  }
}

/* ------------------------------------------------------------------ */
/* Recording archive: deterministic per-day EEG session data            */
/* ------------------------------------------------------------------ */

export const DATA_SEED = 5599;
export const MAX_SESSIONS_PER_DAY = 4;

function hashRandom(seed, day, salt) {
  let h = (seed ^ Math.imul(day + 7919, 2654435761) ^ Math.imul(salt + 1, 40503)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Sessions recorded on a day: count (0 to 4), hours and a 0-100 focus index. Pure and repeatable. */
export function sessionsFor(day, seed = DATA_SEED) {
  const weekend = weekdayOf(day) === 0 || weekdayOf(day) === 6;
  const cap = weekend ? 2 : MAX_SESSIONS_PER_DAY;
  const count = Math.min(cap, Math.floor(hashRandom(seed, day, 1) * (cap + 1.4)));
  if (count <= 0) return { count: 0, hours: 0, focus: null };
  const hours = Number((count * (0.6 + hashRandom(seed, day, 2) * 1.5)).toFixed(1));
  const focus = Math.round(52 + hashRandom(seed, day, 3) * 40);
  return { count, hours, focus };
}

/** Totals for an inclusive range; `skip` is a Set of day numbers with no recording (calibration). */
export function summarizeRange(a, b, { skip = new Set(), seed = DATA_SEED } = {}) {
  const { start, end } = orderRange(a, b);
  let sessions = 0;
  let hours = 0;
  let focusWeighted = 0;
  let activeDays = 0;
  let busiest = null;
  for (let d = start; d <= end; d += 1) {
    if (skip.has(d)) continue;
    const s = sessionsFor(d, seed);
    if (!s.count) continue;
    sessions += s.count;
    hours += s.hours;
    focusWeighted += s.focus * s.count;
    activeDays += 1;
    if (!busiest || s.count > busiest.count) busiest = { iso: toISO(d), count: s.count };
  }
  return {
    days: end - start + 1,
    sessions,
    activeDays,
    hours: Number(hours.toFixed(1)),
    avgFocus: sessions ? Math.round(focusWeighted / sessions) : null,
    busiest
  };
}

/** Session counts grouped into at most `maxBars` consecutive buckets (one bar per day when it fits). */
export function bucketRange(a, b, { maxBars = 36, skip = new Set(), seed = DATA_SEED } = {}) {
  const { start, end } = orderRange(a, b);
  const days = end - start + 1;
  const size = Math.max(1, Math.ceil(days / Math.max(1, maxBars)));
  const out = [];
  for (let from = start; from <= end; from += size) {
    const to = Math.min(end, from + size - 1);
    let sessions = 0;
    for (let d = from; d <= to; d += 1) if (!skip.has(d)) sessions += sessionsFor(d, seed).count;
    out.push({ start: from, end: to, sessions });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Picker state machine                                                 */
/* ------------------------------------------------------------------ */

function systemClock() {
  const n = new Date();
  return n.getFullYear() + '-' + two(n.getMonth() + 1) + '-' + two(n.getDate());
}

export class NeurotechInterfaceDateRangePicker {
  /**
   * options.clock         () => ISO string | Date, defaults to the local calendar day
   * options.weekStart     0 = Sunday ... 6 (default 1, Monday)
   * options.min / max     inclusive bounds
   * options.capAtToday    when true the days after clock() cannot be chosen
   * options.disabledDates days that cannot be chosen as an end of the range
   * options.snapPresets   shift a preset's ends inwards onto selectable days (default true)
   */
  constructor(options = {}) {
    this.clock = options.clock || systemClock;
    this.weekStart = (((options.weekStart ?? 1) % 7) + 7) % 7;
    this.min = options.min == null ? null : parseDay(options.min);
    this.max = options.max == null ? null : parseDay(options.max);
    this.capAtToday = Boolean(options.capAtToday);
    this.disabledDates = new Set((options.disabledDates || []).map(parseDay).filter((n) => n !== null));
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

  upperBound() {
    const cap = this.capAtToday ? this.today() : null;
    if (this.max === null) return cap;
    return cap === null ? this.max : Math.min(this.max, cap);
  }

  isDisabled(day) {
    const hi = this.upperBound();
    if (this.min !== null && day < this.min) return true;
    if (hi !== null && day > hi) return true;
    return this.disabledDates.has(day);
  }

  /** Build one month grid; does not change the visible month. `fixedRows` forces six rows. */
  renderMonth(year, month, { fixedRows = false } = {}) {
    const m = normalizeMonth(year, month);
    const first = toDayNumber(m.year, m.month, 1);
    const lead = (weekdayOf(first) - this.weekStart + 7) % 7;
    const length = daysInMonth(m.year, m.month);
    const rows = fixedRows ? 6 : Math.ceil((lead + length) / 7);
    const today = this.today();
    const shown = this.shownRange();
    const weeks = [];
    for (let r = 0; r < rows; r += 1) {
      const row = [];
      for (let c = 0; c < 7; c += 1) {
        const n = first - lead + r * 7 + c;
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
          inMonth: d.month === m.month && d.year === m.year,
          weekday: weekdayOf(n),
          today: n === today,
          disabled: this.isDisabled(n),
          inRange,
          edge,
          selected: edge !== null,
          preview: this.phase === 'picking' && this.hover !== null && inRange
        });
      }
      weeks.push(row);
    }
    return {
      year: m.year,
      month: m.month,
      label: MONTH_NAMES[m.month] + ' ' + m.year,
      weekdays: weekdayLabels(this.weekStart),
      weeks
    };
  }

  /** The committed range, or the live preview while the second end is still being chosen. */
  shownRange() {
    if (this.phase === 'done') return { start: this.start, end: this.end };
    if (this.phase === 'picking') {
      if (this.hover !== null && !this.isDisabled(this.hover)) {
        const o = orderRange(this.start, this.hover);
        return { start: o.start, end: o.end };
      }
      return { start: this.start, end: this.start };
    }
    return null;
  }

  reject(message) {
    this.message = message;
    return { ok: false, status: 'rejected', message, range: this.getSelectedRange() };
  }

  /** First pick sets the start, the second sets the end (swapped if earlier), a third starts over. */
  selectDate(date) {
    const day = parseDay(date);
    if (day === null) return this.reject('That is not a valid date.');
    if (this.isDisabled(day)) return this.reject(formatShort(day) + ' is not available for review.');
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
    const day = date === null || date === undefined ? null : parseDay(date);
    this.hover = this.phase === 'picking' ? day : null;
    return this.hover;
  }

  snap(range) {
    let { start, end } = range;
    const hi = this.upperBound();
    if (this.min !== null && start < this.min) start = this.min;
    if (hi !== null && end > hi) end = hi;
    if (this.snapPresets) {
      while (start <= end && this.isDisabled(start)) start += 1;
      while (end >= start && this.isDisabled(end)) end -= 1;
    }
    return start <= end && !this.isDisabled(start) && !this.isDisabled(end) ? { start, end } : null;
  }

  applyPreset(presetKey) {
    const raw = presetRange(presetKey, this.today());
    if (!raw) return this.reject('Unknown preset "' + presetKey + '".');
    const range = this.snap(raw);
    if (!range) return this.reject((PRESET_LABELS[presetKey] || presetKey) + ' has no days available for review.');
    this.start = range.start;
    this.end = range.end;
    this.phase = 'done';
    this.hover = null;
    const v = fromDayNumber(range.end);
    this.goToMonth(v.year, v.month - 1);
    this.message = this.describe();
    return { ok: true, status: 'preset', preset: presetKey, message: this.message, range: this.getSelectedRange() };
  }

  /** A completed range as day numbers, ISO strings, an inclusive day count and an ISO 8601 interval. */
  getSelectedRange() {
    if (this.phase !== 'done') return null;
    const startISO = toISO(this.start);
    const endISO = toISO(this.end);
    return {
      start: this.start,
      end: this.end,
      startISO,
      endISO,
      days: this.end - this.start + 1,
      iso: startISO + '/' + endISO
    };
  }

  /** Esc: drop a half-made pick first, then a finished range. */
  cancel() {
    if (this.phase === 'idle') return false;
    this.start = null;
    this.end = null;
    this.hover = null;
    this.phase = 'idle';
    this.message = 'Range cleared.';
    return true;
  }

  clear() {
    return this.cancel();
  }

  goToMonth(year, month) {
    const m = normalizeMonth(year, month);
    this.viewYear = m.year;
    this.viewMonth = m.month;
    return m;
  }

  shiftMonth(delta) {
    return this.goToMonth(this.viewYear, this.viewMonth + Math.trunc(Number(delta) || 0));
  }

  describe() {
    if (this.phase === 'idle') return 'No range selected.';
    if (this.phase === 'picking') return 'Start ' + formatLong(this.start) + '. Pick the last day.';
    const n = this.end - this.start + 1;
    return formatShort(this.start) + ' to ' + formatShort(this.end) + ', ' + n + (n === 1 ? ' day.' : ' days.');
  }
}

/* ------------------------------------------------------------------ */
/* Page wiring (browser only)                                           */
/* ------------------------------------------------------------------ */

const CALIBRATION_DAYS = ['2026-10-20', '2026-11-11', '2026-12-01'];

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function initPage() {
  const root = document.querySelector('[data-range-picker]');
  if (!root) return;
  const q = (name) => root.querySelector('[data-role="' + name + '"]');
  const picker = new NeurotechInterfaceDateRangePicker({
    min: '2025-01-01',
    capAtToday: true,
    weekStart: 1,
    disabledDates: CALIBRATION_DAYS
  });
  const skip = new Set(CALIBRATION_DAYS.map(parseDay));
  const monthsHost = q('months');
  const live = q('live');
  const weekSelect = q('week-start');
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let focusDay = picker.today();
  const cells = new Map();

  function announce(text) {
    live.textContent = '';
    live.textContent = text;
  }

  function cellLabel(c, extra) {
    const s = sessionsFor(c.dayNumber);
    const base = formatLong(c.dayNumber);
    if (c.disabled) {
      const why = skip.has(c.dayNumber) ? 'amplifier calibration day' : 'unavailable';
      return base + ', ' + why;
    }
    const sess = skip.has(c.dayNumber) || !s.count ? 'no sessions' : s.count + (s.count === 1 ? ' session' : ' sessions');
    return base + ', ' + sess + (extra ? ', ' + extra : '') + (c.today ? ', today' : '');
  }

  function buildMonths() {
    monthsHost.textContent = '';
    cells.clear();
    for (let i = 0; i < 2; i += 1) {
      const model = picker.renderMonth(picker.viewYear, picker.viewMonth + i);
      const block = el('section', 'drp-month');
      const heading = el('h3', 'drp-month-title', model.label);
      heading.id = 'drp-month-' + i;
      block.appendChild(heading);
      const table = el('table', 'drp-grid');
      table.setAttribute('role', 'grid');
      table.setAttribute('aria-labelledby', heading.id);
      const head = el('thead');
      const hr = el('tr');
      for (const w of model.weekdays) {
        const th = el('th', '', w.short);
        th.scope = 'col';
        th.abbr = w.name;
        th.setAttribute('aria-label', w.name);
        hr.appendChild(th);
      }
      head.appendChild(hr);
      table.appendChild(head);
      const body = el('tbody');
      for (const week of model.weeks) {
        const tr = el('tr');
        for (const c of week) {
          const td = el('td', 'drp-cell');
          td.setAttribute('role', 'gridcell');
          if (!c.inMonth) {
            td.classList.add('is-blank');
            td.setAttribute('aria-hidden', 'true');
            tr.appendChild(td);
            continue;
          }
          const btn = el('button', 'drp-day');
          btn.type = 'button';
          btn.dataset.day = String(c.dayNumber);
          const num = el('span', 'drp-num', String(c.day));
          const dots = el('span', 'drp-dots');
          dots.setAttribute('aria-hidden', 'true');
          for (let k = 0; k < MAX_SESSIONS_PER_DAY; k += 1) dots.appendChild(el('i'));
          btn.append(num, dots);
          td.appendChild(btn);
          cells.set(c.dayNumber, { td, btn, dots: dots.children });
          tr.appendChild(td);
        }
        body.appendChild(tr);
      }
      table.appendChild(body);
      block.appendChild(table);
      monthsHost.appendChild(block);
    }
    paint();
  }

  /** Update classes and labels in place; never replaces nodes, so clicks survive hover repaints. */
  function paint() {
    if (!cells.has(focusDay)) {
      const first = cells.keys().next();
      if (!first.done) focusDay = first.value;
    }
    for (let i = 0; i < 2; i += 1) {
      const model = picker.renderMonth(picker.viewYear, picker.viewMonth + i);
      for (const week of model.weeks) {
        for (const c of week) {
          const ref = cells.get(c.dayNumber);
          if (!ref || !c.inMonth) continue;
          const s = skip.has(c.dayNumber) ? { count: 0 } : sessionsFor(c.dayNumber);
          const edgeText = c.edge === 'start' ? 'range start' : c.edge === 'end' ? 'range end' : c.edge === 'single' ? 'range start' : c.inRange ? 'in range' : '';
          ref.td.className = 'drp-cell' + (c.inRange ? ' in-range' : '') + (c.edge ? ' edge-' + c.edge : '') + (c.preview ? ' is-preview' : '');
          ref.btn.className = 'drp-day' + (c.today ? ' is-today' : '') + (c.disabled ? ' is-off' : '') + (c.selected ? ' is-picked' : '') + (skip.has(c.dayNumber) ? ' is-calib' : '');
          ref.btn.style.setProperty('--heat', String(c.disabled ? 0 : s.count / MAX_SESSIONS_PER_DAY));
          ref.btn.tabIndex = c.dayNumber === focusDay ? 0 : -1;
          ref.btn.setAttribute('aria-disabled', c.disabled ? 'true' : 'false');
          ref.btn.setAttribute('aria-label', cellLabel(c, edgeText));
          ref.td.setAttribute('aria-selected', c.inRange ? 'true' : 'false');
          for (let k = 0; k < ref.dots.length; k += 1) ref.dots[k].classList.toggle('on', k < s.count);
        }
      }
    }
    const titles = monthsHost.querySelectorAll('.drp-month-title');
    titles.forEach((t, i) => { t.textContent = picker.renderMonth(picker.viewYear, picker.viewMonth + i).label; });
    renderSummary();
    renderPresetState();
  }

  function renderPresetState() {
    const range = picker.getSelectedRange();
    root.querySelectorAll('[data-preset]').forEach((b) => {
      const raw = presetRange(b.dataset.preset, picker.today());
      const snapped = raw ? picker.snap(raw) : null;
      const active = Boolean(range && snapped && snapped.start === range.start && snapped.end === range.end);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function renderSummary() {
    const range = picker.getSelectedRange();
    const set = (name, text) => { const n = q(name); if (n) n.textContent = text; };
    if (!range) {
      set('iso', picker.phase === 'picking' ? 'Pick the last day' : 'No range selected');
      set('days', '-');
      set('sessions', '-');
      set('hours', '-');
      set('focus', '-');
      set('busiest', '-');
      set('active', '-');
      q('bars').textContent = '';
      q('bars').setAttribute('aria-label', 'Daily session chart, no range selected');
      return;
    }
    const sum = summarizeRange(range.start, range.end, { skip });
    set('iso', range.iso);
    set('days', range.days + (range.days === 1 ? ' day' : ' days'));
    set('sessions', String(sum.sessions));
    set('hours', sum.hours + ' h');
    set('focus', sum.avgFocus === null ? 'n/a' : sum.avgFocus + ' / 100');
    set('busiest', sum.busiest ? formatShort(parseDay(sum.busiest.iso)) + ' (' + sum.busiest.count + ')' : 'none');
    set('active', sum.activeDays + ' of ' + sum.days);
    drawBars(range, sum);
  }

  function drawBars(range, sum) {
    const host = q('bars');
    host.textContent = '';
    const buckets = bucketRange(range.start, range.end, { maxBars: 36, skip });
    const peak = Math.max(1, ...buckets.map((b) => b.sessions));
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const w = 360;
    const h = 64;
    const gap = 2;
    const bw = Math.max(2, (w - gap * (buckets.length - 1)) / buckets.length);
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    buckets.forEach((b, i) => {
      const bh = b.sessions ? Math.max(3, (b.sessions / peak) * (h - 4)) : 1.5;
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', String(i * (bw + gap)));
      rect.setAttribute('y', String(h - bh));
      rect.setAttribute('width', String(bw));
      rect.setAttribute('height', String(bh));
      rect.setAttribute('rx', '1.5');
      rect.setAttribute('class', b.sessions ? 'bar' : 'bar zero');
      svg.appendChild(rect);
    });
    host.appendChild(svg);
    const grouped = buckets[0] && buckets[0].end > buckets[0].start;
    host.setAttribute('aria-label', (grouped ? 'Sessions per group of days' : 'Sessions per day') + ', ' + buckets.length + ' bars, ' + sum.sessions + ' sessions in total, peak ' + peak);
  }

  function focusCell(day) {
    const ref = cells.get(day);
    if (ref) ref.btn.focus({ preventScroll: reduced });
  }

  function ensureVisible(day) {
    const d = fromDayNumber(day);
    const idx = (d.year - picker.viewYear) * 12 + (d.month - picker.viewMonth);
    if (idx < 0) picker.goToMonth(d.year, d.month);
    else if (idx > 1) picker.goToMonth(d.year, d.month - 1);
    else return false;
    return true;
  }

  function moveFocus(day) {
    const hi = picker.upperBound();
    let next = day;
    if (picker.min !== null && next < picker.min) next = picker.min;
    if (hi !== null && next > hi) next = hi;
    focusDay = next;
    if (picker.phase === 'picking') picker.hoverDate(next);
    if (ensureVisible(next)) buildMonths();
    else paint();
    focusCell(next);
  }

  function pick(day) {
    focusDay = day;
    const result = picker.selectDate(day);
    paint();
    announce(result.message);
  }

  monthsHost.addEventListener('click', (event) => {
    const btn = event.target.closest('.drp-day');
    if (!btn || !monthsHost.contains(btn)) return;
    pick(Number(btn.dataset.day));
    focusCell(focusDay);
  });

  monthsHost.addEventListener('mouseover', (event) => {
    if (picker.phase !== 'picking') return;
    const btn = event.target.closest('.drp-day');
    if (!btn) return;
    picker.hoverDate(Number(btn.dataset.day));
    paint();
  });

  monthsHost.addEventListener('mouseleave', () => {
    if (picker.phase !== 'picking') return;
    picker.hoverDate(null);
    paint();
  });

  monthsHost.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const btn = event.target.closest('.drp-day');
    if (!btn) return;
    const day = Number(btn.dataset.day);
    const wd = (weekdayOf(day) - picker.weekStart + 7) % 7;
    let next = null;
    switch (event.key) {
      case 'ArrowLeft': next = day - 1; break;
      case 'ArrowRight': next = day + 1; break;
      case 'ArrowUp': next = day - 7; break;
      case 'ArrowDown': next = day + 7; break;
      case 'Home': next = day - wd; break;
      case 'End': next = day + (6 - wd); break;
      case 'PageUp': next = addMonths(day, event.shiftKey ? -12 : -1); break;
      case 'PageDown': next = addMonths(day, event.shiftKey ? 12 : 1); break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        pick(day);
        focusCell(day);
        return;
      case 'Escape':
        if (picker.cancel()) {
          event.preventDefault();
          paint();
          announce(picker.message);
        }
        return;
      default: return;
    }
    event.preventDefault();
    moveFocus(next);
  });

  root.querySelectorAll('[data-preset]').forEach((b) => {
    b.addEventListener('click', () => {
      const result = picker.applyPreset(b.dataset.preset);
      if (result.ok) focusDay = result.range.end;
      buildMonths();
      announce(result.ok ? PRESET_LABELS[b.dataset.preset] + ': ' + result.message : result.message);
    });
  });

  q('prev').addEventListener('click', () => { picker.shiftMonth(-1); buildMonths(); announce('Showing ' + picker.renderMonth(picker.viewYear, picker.viewMonth).label + ' and the next month.'); });
  q('next').addEventListener('click', () => { picker.shiftMonth(1); buildMonths(); announce('Showing ' + picker.renderMonth(picker.viewYear, picker.viewMonth).label + ' and the next month.'); });
  q('today').addEventListener('click', () => {
    focusDay = picker.today();
    const d = fromDayNumber(focusDay);
    picker.goToMonth(d.year, d.month - 1);
    buildMonths();
    announce('Showing ' + formatLong(focusDay) + '.');
  });
  q('clear').addEventListener('click', () => {
    picker.cancel();
    paint();
    announce('Range cleared.');
  });
  weekSelect.addEventListener('change', () => {
    picker.weekStart = Number(weekSelect.value);
    buildMonths();
    announce('Weeks now start on ' + WEEKDAY_NAMES[picker.weekStart] + '.');
  });

  picker.goToMonth(fromDayNumber(picker.today()).year, fromDayNumber(picker.today()).month - 1);
  buildMonths();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}
