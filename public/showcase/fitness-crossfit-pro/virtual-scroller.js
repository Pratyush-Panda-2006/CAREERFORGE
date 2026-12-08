/**
 * Pulse-WOD - Windowed virtual list scroller (training session log)
 * Issue #5634 - NSoC '26 Level 2 feature
 *
 * Keeps only the sessions inside the viewport, plus an overscan buffer, in the
 * DOM and recycles those row nodes while scrolling. The range maths and the
 * session generator are pure exports so `node --test` can cover them.
 */

/* ------------------------------------------------------------------ */
/* Range maths (pure, no DOM)                                          */
/* ------------------------------------------------------------------ */

export const DEFAULT_OVERSCAN = 6;
export const DEFAULT_ROW_HEIGHT = 72;
export const DATASET_SIZES = [1000, 10000, 50000];
const MAX_SPARE_NODES = 10;

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function toIndex(value) {
  const n = Math.trunc(Number(value));
  return Number.isNaN(n) ? 0 : n;
}

export function maxScrollTop(total, rowHeight, viewportHeight) {
  return Math.max(0, total * rowHeight - viewportHeight);
}

/**
 * Visible window for a scroll offset. `start` is inclusive and `end` is
 * exclusive; both are widened by `overscan` rows and clamped to the list.
 */
export function computeVisibleRange({
  scrollTop = 0,
  viewportHeight = 0,
  rowHeight = DEFAULT_ROW_HEIGHT,
  total = 0,
  overscan = DEFAULT_OVERSCAN
} = {}) {
  if (!(total > 0) || !(rowHeight > 0) || !(viewportHeight > 0)) {
    return { start: 0, end: 0, firstVisible: 0, lastVisible: -1, count: 0 };
  }
  const pad = Math.max(0, Math.trunc(overscan) || 0);
  const top = clamp(Number(scrollTop) || 0, 0, maxScrollTop(total, rowHeight, viewportHeight));
  const firstVisible = Math.min(total - 1, Math.floor(top / rowHeight));
  const lastVisible = Math.min(total - 1, Math.max(firstVisible, Math.ceil((top + viewportHeight) / rowHeight) - 1));
  const start = Math.max(0, firstVisible - pad);
  const end = Math.min(total, lastVisible + 1 + pad);
  return { start, end, firstVisible, lastVisible, count: end - start };
}

/** Scroll offset that puts row `index` at the top of the viewport (clamped to the list). */
export function scrollTopForIndex(index, { total = 0, rowHeight = DEFAULT_ROW_HEIGHT, viewportHeight = 0 } = {}) {
  if (!(total > 0)) return 0;
  const i = clamp(toIndex(index), 0, total - 1);
  return clamp(i * rowHeight, 0, maxScrollTop(total, rowHeight, viewportHeight));
}

/** Smallest scroll change that brings row `index` fully into view. */
export function scrollTopToReveal(index, currentTop, { total = 0, rowHeight = DEFAULT_ROW_HEIGHT, viewportHeight = 0 } = {}) {
  if (!(total > 0)) return 0;
  const i = clamp(toIndex(index), 0, total - 1);
  const rowTop = i * rowHeight;
  const rowBottom = rowTop + rowHeight;
  let next = Number(currentTop) || 0;
  if (rowTop < next) next = rowTop;
  else if (rowBottom > next + viewportHeight) next = rowBottom - viewportHeight;
  return clamp(next, 0, maxScrollTop(total, rowHeight, viewportHeight));
}

/** Listbox keyboard model. Returns the next active index, or null when the key is not handled. */
export function nextIndexForKey(key, current, total, pageSize = 8) {
  if (!(total > 0)) return null;
  const cur = current >= 0 ? current : -1;
  const page = Math.max(1, Math.trunc(pageSize) || 1);
  switch (key) {
    case 'ArrowDown': return clamp(cur + 1, 0, total - 1);
    case 'ArrowUp': return clamp(cur < 0 ? 0 : cur - 1, 0, total - 1);
    case 'PageDown': return clamp(cur < 0 ? page - 1 : cur + page, 0, total - 1);
    case 'PageUp': return clamp(cur < 0 ? 0 : cur - page, 0, total - 1);
    case 'Home': return 0;
    case 'End': return total - 1;
    default: return null;
  }
}

/** Parses the "jump to row" box: 1-based text in, 0-based index out. */
export function parseJumpTarget(text, total) {
  const raw = String(text == null ? '' : text).trim().replace(/,/g, '');
  if (!/^\d+$/.test(raw)) return { ok: false, reason: 'Enter a whole row number.' };
  const row = Number(raw);
  if (row < 1 || row > total) {
    return { ok: false, reason: 'Pick a row between 1 and ' + total.toLocaleString('en-US') + '.' };
  }
  return { ok: true, index: row - 1 };
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rnd, list) {
  return list[Math.floor(rnd() * list.length) % list.length];
}

function nowMs() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function addEl(parent, tag, cls) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  parent.appendChild(el);
  return el;
}

/* ------------------------------------------------------------------ */
/* Pulse-WOD session log                                               */
/* ------------------------------------------------------------------ */

export const MAX_HR = 190;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LOG_END_UTC = Date.UTC(2026, 11, 8);
const SESSIONS_PER_DAY = 3;
const WORKOUTS = [
  { name: 'Iron Ladder', format: 'for-time', base: 780, load: 0.8 },
  { name: 'Chipper 40', format: 'for-time', base: 1260, load: 0.9 },
  { name: 'Sprint Pyramid', format: 'for-time', base: 540, load: 1 },
  { name: 'Engine Builder', format: 'amrap', base: 1200, load: 0.75 },
  { name: 'Barbell Complex', format: 'amrap', base: 900, load: 0.7 },
  { name: 'Tabata Burn', format: 'emom', base: 960, load: 1 },
  { name: 'Row and Run', format: 'emom', base: 1200, load: 0.85 },
  { name: 'Kettlebell Clean-up', format: 'amrap', base: 720, load: 0.65 }
];
const FORMAT_LABELS = { 'for-time': 'For time', amrap: 'AMRAP', emom: 'EMOM' };
const ZONE_NAMES = ['Recovery', 'Aerobic', 'Tempo', 'Threshold', 'Max effort'];

/** 872 s -> "14:32"; hours roll into minutes. */
export function formatClock(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

/** Heart-rate zone 1-5 from the share of max heart rate (below 60 percent is zone 1). */
export function hrZone(bpm, maxHr = MAX_HR) {
  const ratio = (Number(bpm) || 0) / (Number(maxHr) > 0 ? Number(maxHr) : MAX_HR);
  const zone = ratio < 0.6 ? 1 : ratio < 0.7 ? 2 : ratio < 0.8 ? 3 : ratio < 0.9 ? 4 : 5;
  return { zone, name: ZONE_NAMES[zone - 1] };
}

/** Score text for a session: a clock for "for time", rounds plus reps for AMRAP, intervals for EMOM. */
export function formatScore(item) {
  if (item.format === 'for-time') return formatClock(item.score) + (item.capped ? ' (capped)' : '');
  if (item.format === 'amrap') return item.rounds + ' rds + ' + item.reps;
  return item.intervals + '/' + item.totalIntervals + ' min';
}

/** Date of session number `index` (0 is the newest, on 8 Dec 2026); three sessions are logged per day. */
export function sessionDate(index) {
  const back = Math.floor(Math.max(0, Math.trunc(Number(index) || 0)) / SESSIONS_PER_DAY);
  const d = new Date(LOG_END_UTC - back * 86400000);
  return { day: d.getUTCDate(), month: MONTHS[d.getUTCMonth()], year: d.getUTCFullYear(), weekday: WEEKDAYS[d.getUTCDay()] };
}

/** Energy and heart rate across the rows in a window (a range from the scroller). */
export function summarizeWindow(items, range) {
  if (!Array.isArray(items) || !range || !(range.count > 0)) return { rows: 0, kcal: 0, avgHr: 0 };
  let kcal = 0;
  let hr = 0;
  let rows = 0;
  const end = Math.min(range.end, items.length);
  for (let i = Math.max(0, range.start); i < end; i += 1) {
    kcal += items[i].kcal;
    hr += items[i].avgHr;
    rows += 1;
  }
  return { rows, kcal, avgHr: rows ? Math.round(hr / rows) : 0 };
}

/** Deterministic training log; the first N sessions are identical for every dataset size. */
export function generateItems(count, seed = 5634) {
  const total = Math.max(0, Math.trunc(Number(count)) || 0);
  const rows = new Array(total);
  for (let i = 0; i < total; i += 1) {
    const rnd = mulberry32(seed + i * 2753);
    const w = pick(rnd, WORKOUTS);
    const effort = 0.85 + rnd() * 0.3;
    const item = {
      id: 'PW-' + String(i + 1).padStart(6, '0'),
      index: i,
      name: w.name,
      format: w.format,
      rpe: 5 + Math.floor(rnd() * 6),
      avgHr: Math.round(112 + w.load * 40 * effort + rnd() * 22),
      kcal: Math.round(w.base * 0.5 * w.load * effort + 60 + rnd() * 90),
      score: 0,
      capped: false,
      rounds: 0,
      reps: 0,
      intervals: 0,
      totalIntervals: 0
    };
    if (w.format === 'for-time') {
      item.score = Math.round(w.base * (0.8 + rnd() * 0.5));
      item.capped = rnd() < 0.06;
      if (item.capped) item.score = Math.round(w.base * 1.5);
    } else if (w.format === 'amrap') {
      item.rounds = 3 + Math.floor(rnd() * 9);
      item.reps = Math.floor(rnd() * 20);
    } else {
      item.totalIntervals = 20 + 4 * Math.floor(rnd() * 3);
      item.intervals = Math.max(8, item.totalIntervals - Math.floor(rnd() * rnd() * 10));
    }
    rows[i] = item;
  }
  return rows;
}

export function describeItem(item, index = 0) {
  const date = sessionDate(item.index);
  const zone = hrZone(item.avgHr);
  const score = formatScore(item);
  const format = FORMAT_LABELS[item.format];
  const when = date.weekday + ' ' + date.day + ' ' + date.month + ' ' + date.year;
  const label = when + ', ' + item.name + ', ' + format + ', score ' + score + ', ' + item.kcal + ' kilocalories, average heart rate ' + item.avgHr + ' in zone ' + zone.zone + ', effort ' + item.rpe + ' out of 10';
  return {
    date,
    name: item.name,
    format,
    score,
    kcal: item.kcal,
    kcalPct: Math.min(100, Math.round((item.kcal / 700) * 100)),
    zone,
    avgHr: item.avgHr,
    label,
    announce: item.name + ' on ' + when + ' opened, session ' + (index + 1) + ' in the log. Score ' + score + '.',
    kicker: item.id + ' / ' + date.weekday + ' ' + date.day + ' ' + date.month,
    heading: item.name + ' (' + format + ')',
    facts: [
      ['Date', when],
      ['Score', score],
      ['Energy', item.kcal + ' kcal'],
      ['Average heart rate', item.avgHr + ' bpm / zone ' + zone.zone],
      ['Zone', zone.name],
      ['Effort (RPE)', item.rpe + ' / 10']
    ]
  };
}

function createRowElement() {
  const row = document.createElement('div');
  row.className = 'vs-row';
  row.setAttribute('role', 'option');
  const c = {};
  const date = addEl(row, 'span', 'pw-date');
  c.day = addEl(date, 'strong', 'pw-day');
  c.month = addEl(date, 'small', 'pw-month');
  const main = addEl(row, 'span', 'pw-main');
  c.name = addEl(main, 'strong', 'pw-name');
  c.format = addEl(main, 'small', 'pw-format');
  c.score = addEl(row, 'span', 'pw-score');
  const burn = addEl(row, 'span', 'pw-burn');
  c.kcal = addEl(burn, 'strong', 'pw-kcal');
  const track = addEl(burn, 'span', 'pw-track');
  track.setAttribute('aria-hidden', 'true');
  c.fill = addEl(track, 'i', 'pw-fill');
  const zone = addEl(row, 'span', 'pw-zone');
  c.zone = addEl(zone, 'span', 'pw-zonepill');
  c.hr = addEl(zone, 'small', 'pw-hr');
  row.__cells = c;
  return row;
}

function fillRowElement(row, d) {
  const c = row.__cells;
  c.day.textContent = String(d.date.day);
  c.month.textContent = d.date.month + ' ' + d.date.year;
  c.name.textContent = d.name;
  c.format.textContent = d.format;
  c.score.textContent = d.score;
  c.kcal.textContent = d.kcal + ' kcal';
  c.fill.style.width = d.kcalPct + '%';
  c.zone.textContent = 'Z' + d.zone.zone;
  c.zone.dataset.zone = String(d.zone.zone);
  c.hr.textContent = d.avgHr + ' bpm';
}


/* ------------------------------------------------------------------ */
/* Scroller                                                            */
/* ------------------------------------------------------------------ */

export class FitnessCrossfitProVirtualScroller {
  constructor(options = {}) {
    this.viewport = options.viewport || null;
    this.rowHeight = options.rowHeight > 0 ? options.rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Number.isInteger(options.overscan) && options.overscan >= 0 ? options.overscan : DEFAULT_OVERSCAN;
    this.viewportHeight = options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.idPrefix = options.idPrefix || 'pw-session';
    this.onRender = typeof options.onRender === 'function' ? options.onRender : null;
    this.onActive = typeof options.onActive === 'function' ? options.onActive : null;
    this.onSelect = typeof options.onSelect === 'function' ? options.onSelect : null;
    this.items = [];
    this.scrollTop = 0;
    this.activeIndex = -1;
    this.selectedIndex = -1;
    this.range = computeVisibleRange({ total: 0 });
    this.nodes = new Map();
    this.spare = [];
    this.created = 0;
    this.reused = 0;
    this.peakMs = 0;
    this.frame = 0;
    this.spacer = null;
    this.handlers = null;
    this.reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.viewport) this.mount();
  }

  mount() {
    const vp = this.viewport;
    vp.classList.add('vs-viewport');
    this.spacer = document.createElement('div');
    this.spacer.className = 'vs-spacer';
    this.spacer.setAttribute('role', 'presentation');
    vp.replaceChildren(this.spacer);
    this.handlers = {
      scroll: () => this.scheduleRender(),
      keydown: (event) => this.handleKey(event),
      click: (event) => this.handleClick(event)
    };
    vp.addEventListener('scroll', this.handlers.scroll, { passive: true });
    vp.addEventListener('keydown', this.handlers.keydown);
    vp.addEventListener('click', this.handlers.click);
  }

  destroy() {
    if (this.viewport && this.handlers) {
      this.viewport.removeEventListener('scroll', this.handlers.scroll);
      this.viewport.removeEventListener('keydown', this.handlers.keydown);
      this.viewport.removeEventListener('click', this.handlers.click);
    }
    if (this.frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.handlers = null;
  }

  get total() {
    return this.items.length;
  }

  /** Replaces the dataset, resets scroll/selection and renders the first window. */
  setItems(items) {
    this.items = Array.isArray(items) ? items : [];
    this.activeIndex = this.items.length ? 0 : -1;
    this.selectedIndex = -1;
    this.scrollTop = 0;
    this.peakMs = 0;
    for (const node of this.nodes.values()) this.release(node);
    this.nodes.clear();
    if (this.viewport) {
      this.updateSpacer();
      this.viewport.scrollTop = 0;
      this.viewport.removeAttribute('aria-activedescendant');
    }
    const result = this.renderWindow();
    if (this.onActive) this.onActive(this.activeItem(), this.activeIndex);
    return result;
  }

  activeItem() {
    return this.activeIndex >= 0 ? this.items[this.activeIndex] : null;
  }

  updateSpacer() {
    if (this.spacer) this.spacer.style.height = this.items.length * this.rowHeight + 'px';
  }

  /** Re-reads the viewport height and the CSS row height (it changes at the mobile breakpoint). */
  measure() {
    if (!this.viewport) return this.renderWindow();
    const vp = this.viewport;
    const anchor = this.range.firstVisible;
    this.viewportHeight = vp.clientHeight;
    const cssHeight = parseFloat(getComputedStyle(vp).getPropertyValue('--row-h'));
    if (cssHeight > 0 && cssHeight !== this.rowHeight) {
      this.rowHeight = cssHeight;
      this.updateSpacer();
      vp.scrollTop = anchor * cssHeight;
      this.scrollTop = vp.scrollTop;
    }
    return this.renderWindow();
  }

  calculateVisibleRange(scrollTop = this.scrollTop) {
    return computeVisibleRange({
      scrollTop,
      viewportHeight: this.viewportHeight,
      rowHeight: this.rowHeight,
      total: this.items.length,
      overscan: this.overscan
    });
  }

  scheduleRender() {
    if (this.frame) return;
    const run = () => {
      this.frame = 0;
      if (this.viewport) this.scrollTop = this.viewport.scrollTop;
      this.renderWindow();
    };
    if (typeof requestAnimationFrame === 'function') this.frame = requestAnimationFrame(run);
    else run();
  }

  acquire() {
    const spare = this.spare.pop();
    if (spare) {
      this.reused += 1;
      spare.hidden = false;
      return spare;
    }
    this.created += 1;
    const node = createRowElement();
    this.viewport.appendChild(node);
    return node;
  }

  release(node) {
    node.hidden = true;
    node.removeAttribute('id');
    if (this.spare.length < MAX_SPARE_NODES) this.spare.push(node);
    else node.remove();
  }

  /** Brings the DOM in line with the current scroll offset: rows outside the window are recycled. */
  renderWindow() {
    const t0 = nowMs();
    const range = this.calculateVisibleRange();
    this.range = range;
    if (this.viewport) {
      for (const [index, node] of this.nodes) {
        if (index < range.start || index >= range.end) {
          this.nodes.delete(index);
          this.release(node);
        }
      }
      for (let i = range.start; i < range.end; i += 1) {
        let node = this.nodes.get(i);
        if (!node) {
          node = this.acquire();
          this.nodes.set(i, node);
          node.__index = -1;
        }
        this.decorate(node, i);
      }
    }
    const ms = nowMs() - t0;
    if (ms > this.peakMs) this.peakMs = ms;
    const stats = this.stats(ms);
    if (this.onRender) this.onRender(stats);
    return stats;
  }

  decorate(node, i) {
    if (node.__index !== i) {
      const d = describeItem(this.items[i], i);
      fillRowElement(node, d);
      node.__index = i;
      node.dataset.index = String(i);
      node.id = this.idPrefix + '-' + i;
      node.style.transform = 'translateY(' + i * this.rowHeight + 'px)';
      node.setAttribute('aria-posinset', String(i + 1));
      node.setAttribute('aria-setsize', String(this.items.length));
      node.setAttribute('aria-label', d.label);
    }
    node.classList.toggle('is-active', i === this.activeIndex);
    node.setAttribute('aria-selected', i === this.selectedIndex ? 'true' : 'false');
  }

  stats(ms = 0) {
    return {
      total: this.items.length,
      rendered: this.nodes.size,
      pool: this.nodes.size + this.spare.length,
      range: this.range,
      ms,
      peakMs: this.peakMs,
      scrollTop: this.scrollTop,
      created: this.created,
      reused: this.reused
    };
  }

  /** Scrolls so that row `idx` is at the top of the viewport, then renders. Returns the scroll offset used. */
  scrollToIndex(idx) {
    const top = scrollTopForIndex(idx, { total: this.items.length, rowHeight: this.rowHeight, viewportHeight: this.viewportHeight });
    this.scrollTop = top;
    if (this.viewport) this.viewport.scrollTop = top;
    this.renderWindow();
    return top;
  }

  /** Makes row `idx` the active (keyboard) row and optionally scrolls it into view. */
  setActive(idx, { reveal = true } = {}) {
    if (!this.items.length) return -1;
    const i = clamp(toIndex(idx), 0, this.items.length - 1);
    this.activeIndex = i;
    if (reveal) {
      const top = scrollTopToReveal(i, this.viewport ? this.viewport.scrollTop : this.scrollTop, {
        total: this.items.length,
        rowHeight: this.rowHeight,
        viewportHeight: this.viewportHeight
      });
      this.scrollTop = top;
      if (this.viewport) this.viewport.scrollTop = top;
    }
    this.renderWindow();
    if (this.viewport) this.viewport.setAttribute('aria-activedescendant', this.idPrefix + '-' + i);
    if (this.onActive) this.onActive(this.items[i], i);
    return i;
  }

  select(idx) {
    if (!this.items.length) return -1;
    const i = clamp(toIndex(idx), 0, this.items.length - 1);
    this.selectedIndex = i;
    this.setActive(i, { reveal: false });
    if (this.onSelect) this.onSelect(this.items[i], i);
    return i;
  }

  handleKey(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter' || event.key === ' ') {
      if (this.activeIndex >= 0) {
        event.preventDefault();
        this.select(this.activeIndex);
      }
      return;
    }
    const pageSize = Math.max(1, Math.floor(this.viewportHeight / this.rowHeight) - 1);
    const next = nextIndexForKey(event.key, this.activeIndex, this.items.length, pageSize);
    if (next === null) return;
    event.preventDefault();
    this.setActive(next);
  }

  handleClick(event) {
    const row = event.target && event.target.closest ? event.target.closest('.vs-row') : null;
    if (!row || row.dataset.index === undefined) return;
    this.select(Number(row.dataset.index));
    this.viewport.focus({ preventScroll: true });
  }

  flash(idx) {
    const node = this.nodes.get(idx);
    if (!node || this.reducedMotion) return;
    node.classList.remove('is-landed');
    void node.offsetWidth;
    node.classList.add('is-landed');
  }
}

/* ------------------------------------------------------------------ */
/* Page wiring (runs only in a browser, never under node --test)       */
/* ------------------------------------------------------------------ */

function fmtInt(n) {
  return Math.round(n).toLocaleString('en-US');
}

function renderDetail(panel, item, index) {
  const d = describeItem(item, index);
  const frag = document.createDocumentFragment();
  const kicker = document.createElement('p');
  kicker.className = 'vs-detail-kicker';
  kicker.textContent = d.kicker;
  const title = document.createElement('h2');
  title.className = 'vs-detail-title';
  title.textContent = d.heading;
  const list = document.createElement('dl');
  list.className = 'vs-facts';
  for (const [label, value] of d.facts) {
    const wrap = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    wrap.append(dt, dd);
    list.appendChild(wrap);
  }
  frag.append(kicker, title, list);
  panel.replaceChildren(frag);
}

function boot() {
  const root = document.querySelector('[data-vs-root]');
  if (!root) return;
  const q = (name) => root.querySelector('[data-vs="' + name + '"]');
  const stat = (name) => root.querySelector('[data-stat="' + name + '"]');
  const viewport = q('viewport');
  const live = q('live');
  const detail = q('detail');
  const jumpForm = q('jump-form');
  const jumpInput = q('jump-input');
  const jumpMsg = q('jump-msg');
  const sizeButtons = Array.from(root.querySelectorAll('[data-size]'));
  let size = 50000;
  let lastSizeAnnounced = 0;

  const say = (text) => {
    if (live) live.textContent = text;
  };

  const scroller = new FitnessCrossfitProVirtualScroller({
    viewport,
    onRender(s) {
      const set = (name, text) => {
        const el = stat(name);
        if (el) el.textContent = text;
      };
      set('total', fmtInt(s.total));
      set('rendered', fmtInt(s.rendered));
      set('pool', fmtInt(s.pool));
      set('range', s.range.count ? fmtInt(s.range.start + 1) + ' to ' + fmtInt(s.range.end) : 'none');
      set('render', s.ms.toFixed(2) + ' ms');
      set('peak', s.peakMs.toFixed(2) + ' ms');
      set('scroll', fmtInt(s.scrollTop) + ' px');
      set('recycled', fmtInt(s.reused));
      const sum = summarizeWindow(scroller.items, s.range);
      set('kcal', fmtInt(sum.kcal) + ' kcal');
      set('hr', sum.avgHr ? sum.avgHr + ' bpm' : '-');
    },
    onActive(item, index) {
      if (detail && item) renderDetail(detail, item, index);
    },
    onSelect(item, index) {
      say(describeItem(item, index).announce);
    }
  });

  const load = (count) => {
    size = count;
    const t0 = nowMs();
    const items = generateItems(count);
    const built = nowMs() - t0;
    scroller.measure();
    scroller.setItems(items);
    const buildEl = stat('build');
    if (buildEl) buildEl.textContent = built.toFixed(0) + ' ms';
    if (jumpInput) {
      jumpInput.max = String(count);
      jumpInput.value = '1';
    }
    if (jumpMsg) jumpMsg.textContent = '';
    for (const b of sizeButtons) b.setAttribute('aria-pressed', String(Number(b.dataset.size) === count));
    if (lastSizeAnnounced !== count) say(fmtInt(count) + ' rows loaded. Only ' + fmtInt(scroller.nodes.size) + ' are in the page.');
    lastSizeAnnounced = count;
  };

  for (const b of sizeButtons) b.addEventListener('click', () => load(Number(b.dataset.size)));

  if (jumpForm) {
    jumpForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const result = parseJumpTarget(jumpInput.value, scroller.total);
      if (!result.ok) {
        jumpMsg.textContent = result.reason;
        jumpMsg.dataset.state = 'error';
        jumpInput.setAttribute('aria-invalid', 'true');
        return;
      }
      jumpMsg.textContent = 'Jumped to row ' + fmtInt(result.index + 1) + '.';
      jumpMsg.dataset.state = 'ok';
      jumpInput.removeAttribute('aria-invalid');
      scroller.scrollToIndex(result.index);
      scroller.setActive(result.index, { reveal: false });
      scroller.flash(result.index);
      viewport.focus({ preventScroll: true });
    });
  }

  if (typeof ResizeObserver === 'function') {
    let pending = 0;
    new ResizeObserver(() => {
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        scroller.measure();
      });
    }).observe(viewport);
  } else {
    window.addEventListener('resize', () => scroller.measure());
  }

  load(size);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
