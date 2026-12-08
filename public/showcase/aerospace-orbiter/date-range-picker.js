/**
 * Aerospace Orbiter - calendar date range picker for ground-station contact windows.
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
  { key: 'yearToDate', label: 'Year to Date' },
  { key: 'next7', label: 'Next 7 Days' }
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

/** Deterministic ground-station contact count for one day (demo data, not random). */
export function contactsOn(iso) {
  let h = (toDayNumber(iso) * 2246822519) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return 4 + (h % 6);
}

/* ---------- engine ---------- */

function resolveClock(today) {
  if (typeof today === 'function') return () => toIso(today()) || toIso(new Date());
  const fixed = toIso(today);
  return fixed ? () => fixed : () => toIso(new Date());
}

export class AerospaceOrbiterDateRangePicker {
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

  countContacts() {
    const r = this.getSelectedRange();
    if (!r || !r.complete) return 0;
    let total = 0;
    for (let i = 0; i < r.days; i += 1) {
      const d = addDays(r.start, i);
      if (!this.isDisabled(d)) total += contactsOn(d);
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
      case 'next7': return [t, addDays(t, 6)];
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

/** Average low Earth orbit: about 15.6 revolutions a day (92 minute period). */
export const ORBITS_PER_DAY = 15.6;

export function orbitsIn(days) {
  const n = Number(days);
  return Number.isFinite(n) && n > 0 ? Math.round(n * ORBITS_PER_DAY) : 0;
}

export function describeRange(range, contacts = 0) {
  if (!range) return 'No window selected.';
  if (!range.complete) return `Window opens ${formatLong(range.start)}. Choose the closing date.`;
  const days = range.days === 1 ? '1 day' : `${range.days} days`;
  return `Window ${formatLong(range.start)} to ${formatLong(range.end)}, ${days}, about ${orbitsIn(range.days)} orbits, ${contacts} ground contacts.`;
}
/* ---------- browser view ---------- */

function mountView(root) {
  const $ = (name) => root.querySelector(`[data-ref="${name}"]`);
  const el = {
    months: $('months'), title: $('title'), prev: $('prev'), next: $('next'), presets: $('presets'),
    readout: $('readout'), days: $('days'), orbits: $('orbits'), contacts: $('contacts'), live: $('live'), clear: $('clear')
  };

  const now = new Date();
  const todayIso = toIso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
  // The range-safety office closes two days next week; they cannot start or end a window.
  const closed = [addDays(todayIso, 5), addDays(todayIso, 6)];
  const options = { today: todayIso, weekStart: 1, min: addDays(todayIso, -300), max: addDays(todayIso, 45), disabled: closed };
  const picker = new AerospaceOrbiterDateRangePicker(options);
  const narrow = window.matchMedia('(max-width: 720px)');

  let focusIso = todayIso;
  const cells = new Map();

  const panelCount = () => (narrow.matches ? 1 : 2);
  const say = (text) => { el.live.textContent = text; };

  function visibleBounds() {
    const first = startOfMonth(picker.viewYear, picker.viewMonth);
    const last = addMonths(first, panelCount() - 1);
    const p = partsOf(last);
    return { first, last: endOfMonth(p.year, p.month) };
  }

  function buildMonths() {
    el.months.textContent = '';
    cells.clear();
    const count = panelCount();
    const labels = [];
    const b = visibleBounds();
    if (compareIso(focusIso, b.first) < 0 || compareIso(focusIso, b.last) > 0) focusIso = b.first;

    for (let i = 0; i < count; i += 1) {
      const model = picker.renderMonth(picker.viewYear, picker.viewMonth + i);
      labels.push(model.label);
      const panel = document.createElement('div');
      panel.className = 'ar-month';
      const h = document.createElement('h3');
      h.id = `ar-month-${i}`;
      h.textContent = model.label;
      const grid = document.createElement('div');
      grid.className = 'ar-grid';
      grid.setAttribute('role', 'grid');
      grid.setAttribute('aria-labelledby', h.id);
      const head = document.createElement('div');
      head.className = 'ar-row ar-head';
      head.setAttribute('role', 'row');
      for (const w of model.weekdays) {
        const c = document.createElement('div');
        c.setAttribute('role', 'columnheader');
        c.setAttribute('aria-label', w.name);
        c.textContent = w.short;
        head.appendChild(c);
      }
      grid.appendChild(head);
      for (const week of model.weeks) {
        if (!week.some((c) => c.inMonth)) continue;
        const row = document.createElement('div');
        row.className = 'ar-row';
        row.setAttribute('role', 'row');
        for (const c of week) {
          if (!c.inMonth) {
            const gap = document.createElement('span');
            gap.className = 'ar-gap';
            gap.setAttribute('role', 'gridcell');
            gap.setAttribute('aria-hidden', 'true');
            row.appendChild(gap);
            continue;
          }
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'ar-day';
          btn.dataset.iso = c.iso;
          btn.setAttribute('role', 'gridcell');
          btn.textContent = String(c.day);
          const note = (c.today ? ', today' : '') + (c.disabled ? ', unavailable' : '');
          btn.setAttribute('aria-label', formatLong(c.iso) + note);
          row.appendChild(btn);
          cells.set(c.iso, btn);
        }
        grid.appendChild(row);
      }
      panel.append(h, grid);
      el.months.appendChild(panel);
    }
    el.title.textContent = count === 1 ? labels[0] : `${labels[0]} to ${labels[labels.length - 1]}`;
    paint();
  }

  function matchesPreset(key) {
    const probe = new AerospaceOrbiterDateRangePicker(options);
    const r = probe.applyPreset(key);
    return Boolean(r) && r.start === picker.start && r.end === picker.end;
  }

  // Classes are toggled in place, so hovering never replaces a button mid-click.
  function paint() {
    const today = picker.today();
    for (const [iso, btn] of cells) {
      const f = picker.classify(iso);
      const off = picker.isDisabled(iso);
      btn.classList.toggle('is-start', f.start);
      btn.classList.toggle('is-end', f.end);
      btn.classList.toggle('is-between', f.inRange);
      btn.classList.toggle('is-preview', f.preview && (f.inRange || f.start || f.end));
      btn.classList.toggle('is-today', iso === today);
      btn.classList.toggle('is-off', off);
      if (off) btn.setAttribute('aria-disabled', 'true');
      else btn.removeAttribute('aria-disabled');
      btn.setAttribute('aria-selected', String(f.start || f.end || f.inRange));
      btn.tabIndex = iso === focusIso ? 0 : -1;
    }
    el.prev.disabled = !picker.canNavigate(-1);
    el.next.disabled = !picker.canNavigate(panelCount());
    root.dataset.phase = picker.phase;
    const range = picker.getSelectedRange();
    if (range && range.complete) {
      el.readout.textContent = range.iso;
      el.days.textContent = String(range.days);
      el.orbits.textContent = `~${orbitsIn(range.days)}`;
      el.contacts.textContent = String(picker.countContacts());
    } else {
      el.readout.textContent = range ? `${range.start} / ...` : 'Not selected';
      el.days.textContent = range ? '1' : '0';
      el.orbits.textContent = '0';
      el.contacts.textContent = '0';
    }
    for (const btn of el.presets.querySelectorAll('button')) {
      btn.setAttribute('aria-pressed', String(Boolean(range && range.complete) && matchesPreset(btn.dataset.key)));
    }
  }

  function focusDay(iso) {
    focusIso = iso;
    const b = visibleBounds();
    if (compareIso(iso, b.first) < 0) {
      const p = partsOf(iso);
      picker.setView(p.year, p.month);
      buildMonths();
    } else if (compareIso(iso, b.last) > 0) {
      const p = partsOf(iso);
      picker.setView(p.year, p.month - (panelCount() - 1));
      buildMonths();
    } else {
      paint();
    }
    const btn = cells.get(iso);
    if (btn) btn.focus();
  }

  function pick(iso) {
    const res = picker.selectDate(iso);
    if (!res.ok) {
      say(`${formatLong(iso)} is unavailable. Pick another date.`);
      return;
    }
    focusIso = iso;
    paint();
    say(describeRange(res.range, picker.countContacts()));
  }

  el.months.addEventListener('click', (e) => {
    const btn = e.target.closest('.ar-day');
    if (btn) pick(btn.dataset.iso);
  });
  el.months.addEventListener('pointerover', (e) => {
    const btn = e.target.closest('.ar-day');
    if (!btn || picker.phase !== 'picking') return;
    picker.setHover(btn.dataset.iso);
    paint();
  });
  el.months.addEventListener('pointerleave', () => {
    if (picker.phase !== 'picking') return;
    picker.setHover(null);
    paint();
  });
  el.months.addEventListener('focusin', (e) => {
    const btn = e.target.closest('.ar-day');
    if (!btn) return;
    focusIso = btn.dataset.iso;
    if (picker.phase === 'picking') {
      picker.setHover(focusIso);
      paint();
    }
  });
  el.months.addEventListener('keydown', (e) => {
    const btn = e.target.closest('.ar-day');
    if (!btn) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(btn.dataset.iso);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      picker.clearSelection();
      paint();
      say('Window cleared.');
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
      e.preventDefault();
      focusDay(picker.moveFocus(btn.dataset.iso, e.key, { shift: e.shiftKey }));
    }
  });

  el.prev.addEventListener('click', () => { if (picker.navigate(-1)) buildMonths(); });
  el.next.addEventListener('click', () => { if (picker.canNavigate(panelCount()) && picker.navigate(1)) buildMonths(); });
  el.clear.addEventListener('click', () => {
    picker.clearSelection();
    paint();
    say('Window cleared.');
  });
  narrow.addEventListener('change', buildMonths);

  for (const p of PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ar-chip';
    btn.dataset.key = p.key;
    btn.textContent = p.label;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      const r = picker.applyPreset(p.key);
      if (!r) {
        say(`${p.label} has no selectable days.`);
        return;
      }
      // Keep the end of the window in view, but show the start month first when it fits.
      const sp = partsOf(r.start);
      const ep = partsOf(r.end);
      const span = (ep.year - sp.year) * 12 + (ep.month - sp.month);
      if (span < panelCount()) picker.setView(sp.year, sp.month);
      else picker.setView(ep.year, ep.month - (panelCount() - 1));
      focusIso = r.end;
      buildMonths();
      say(`${p.label}. ${describeRange(r, picker.countContacts())}`);
    });
    el.presets.appendChild(btn);
  }

  buildMonths();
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
