/**
 * Cine-Stream - Windowed virtual list scroller (film catalogue)
 * Issue #5623 - NSoC '26 Level 2 feature
 *
 * Keeps only the titles inside the viewport, plus an overscan buffer, in the
 * DOM and recycles those row nodes while scrolling. The range maths and the
 * catalogue generator are pure exports so `node --test` can cover them.
 */

/* ------------------------------------------------------------------ */
/* Range maths (pure, no DOM)                                          */
/* ------------------------------------------------------------------ */

export const DEFAULT_OVERSCAN = 4;
export const DEFAULT_ROW_HEIGHT = 104;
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
/* Cine-Stream film catalogue                                          */
/* ------------------------------------------------------------------ */

const ADJECTIVES = ['Quiet', 'Midnight', 'Paper', 'Hollow', 'Golden', 'Last', 'Velvet', 'Distant', 'Borrowed', 'Silent', 'Broken', 'Electric', 'Winter', 'Salt', 'Crimson', 'Narrow'];
const NOUNS = ['Harbour', 'Ledger', 'Orchard', 'Signal', 'Lantern', 'Meridian', 'Carousel', 'Frontier', 'Cartographer', 'Tide', 'Archive', 'Mirage', 'Station', 'Wedding', 'Garden', 'Verdict'];
const PLACES = ['Lisbon', 'the North', 'Glass', 'Static', 'Ash', 'Morning', 'Bamboo', 'the Deep', 'Kyoto', 'Brass'];
const GIVEN = ['Ana', 'Idris', 'Mei', 'Tomas', 'Noor', 'Lucas', 'Saoirse', 'Kenji', 'Amara', 'Pavel', 'Inès', 'Rafael'];
const FAMILY = ['Okonkwo', 'Lindqvist', 'Moreau', 'Tanaka', 'Haddad', 'Varga', 'Delgado', 'Ibarra', 'Novak', 'Achterberg', 'Sandoval', 'Rao'];
const GENRES = ['Drama', 'Noir', 'Sci-fi', 'Documentary', 'Comedy', 'Thriller', 'Animation', 'Romance', 'Western', 'Mystery'];
const FORMATS = [
  { label: '4K HDR', flags: ['4K', 'HDR'] },
  { label: '4K Atmos', flags: ['4K', 'Atmos'] },
  { label: '2K restoration', flags: ['2K', 'Restored'] },
  { label: '4K', flags: ['4K'] },
  { label: 'HD', flags: ['HD'] }
];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SLOTS = ['18:00', '19:30', '20:15', '21:00', '22:30'];
const SKIP_WORDS = new Set(['the', 'a', 'an', 'of', 'and', '&']);

/** 127 -> "2 h 07 min", 60 -> "1 h 00 min", 45 -> "45 min". */
export function formatRuntime(minutes) {
  const m = Math.max(0, Math.trunc(Number(minutes)) || 0);
  if (m < 60) return m + ' min';
  return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min';
}

/** Percentage of a 5-star meter to fill for a 0-10 rating (clamped, rounded to whole percent). */
export function starFill(rating) {
  const r = Math.min(10, Math.max(0, Number(rating) || 0));
  return Math.round(r * 10);
}

export function ratingBand(rating) {
  const r = Number(rating) || 0;
  if (r >= 8) return { label: 'Acclaimed', tone: 'good' };
  if (r >= 6.5) return { label: 'Well liked', tone: 'warn' };
  return { label: 'Divisive', tone: 'bad' };
}

export function decadeLabel(year) {
  const y = Math.trunc(Number(year));
  if (!(y >= 1000)) return 'Unknown era';
  return Math.floor(y / 10) * 10 + 's';
}

/** Up to two letters taken from the significant words of a title: "The Quiet Harbour" -> "QH". */
export function posterInitials(title) {
  const words = String(title || '').split(/\s+/).filter((w) => w && !SKIP_WORDS.has(w.toLowerCase()));
  return words.slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
}

/** Stable hue (0-359) for a poster, derived from the title text. */
export function posterHue(title) {
  let h = 7;
  for (const ch of String(title || '')) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/** Watch-party slot number to "Fri 19:30"; 0 means the title is on demand only. */
export function screeningSlot(slot) {
  const n = Math.trunc(Number(slot)) || 0;
  if (n <= 0) return 'On demand';
  const day = WEEKDAYS[(n * 3) % WEEKDAYS.length];
  return day + ' ' + SLOTS[n % SLOTS.length];
}

function makeTitle(rnd) {
  const t = rnd();
  if (t < 0.35) return 'The ' + pick(rnd, ADJECTIVES) + ' ' + pick(rnd, NOUNS);
  if (t < 0.6) return pick(rnd, NOUNS) + ' of ' + pick(rnd, PLACES);
  if (t < 0.8) return pick(rnd, ADJECTIVES) + ' ' + pick(rnd, NOUNS);
  return pick(rnd, NOUNS) + ' & ' + pick(rnd, NOUNS);
}

/** Deterministic catalogue; the first N titles are identical for every dataset size. */
export function generateItems(count, seed = 5623) {
  const total = Math.max(0, Math.trunc(Number(count)) || 0);
  const rows = new Array(total);
  for (let i = 0; i < total; i += 1) {
    const rnd = mulberry32(seed + i * 5003);
    const title = makeTitle(rnd);
    const g1 = pick(rnd, GENRES);
    let g2 = pick(rnd, GENRES);
    if (g2 === g1) g2 = null;
    const format = pick(rnd, FORMATS);
    const roll = rnd();
    rows[i] = {
      id: 'CS-' + String(i + 1).padStart(6, '0'),
      title,
      director: pick(rnd, GIVEN) + ' ' + pick(rnd, FAMILY),
      year: 1962 + Math.floor(rnd() * 65),
      minutes: 74 + Math.floor(rnd() * 115),
      genres: g2 ? [g1, g2] : [g1],
      rating: Math.round((4 + rnd() * 5.4) * 10) / 10,
      votes: Math.floor(120 + rnd() * rnd() * 90000),
      format,
      slot: roll < 0.3 ? 0 : 1 + Math.floor(rnd() * 28)
    };
  }
  return rows;
}

export function describeItem(item, index = 0) {
  const band = ratingBand(item.rating);
  const runtime = formatRuntime(item.minutes);
  const genres = item.genres.join(' / ');
  const screening = screeningSlot(item.slot);
  const label = item.title + ', ' + item.year + ', directed by ' + item.director + ', ' + runtime + ', ' + genres + ', rated ' + item.rating.toFixed(1) + ' out of 10, ' + item.format.label + ', ' + (item.slot ? 'watch party ' + screening : 'on demand');
  return {
    title: item.title,
    initials: posterInitials(item.title),
    hue: posterHue(item.title),
    byline: item.director + ' / ' + item.year + ' / ' + runtime,
    genres: item.genres,
    rating: item.rating.toFixed(1),
    fill: starFill(item.rating),
    band,
    flags: item.format.flags,
    screening,
    label,
    announce: item.title + ' opened, title ' + (index + 1) + ' of the catalogue. ' + band.label + ', ' + screening + '.',
    kicker: item.id + ' / ' + decadeLabel(item.year),
    heading: item.title + ' (' + item.year + ')',
    facts: [
      ['Director', item.director],
      ['Runtime', runtime],
      ['Genres', genres],
      ['Audience score', item.rating.toFixed(1) + ' / ' + band.label],
      ['Votes', item.votes.toLocaleString('en-US')],
      ['Master', item.format.label],
      ['Watch party', screening]
    ]
  };
}

function createRowElement() {
  const row = document.createElement('div');
  row.className = 'vs-row';
  row.setAttribute('role', 'option');
  const c = {};
  const poster = addEl(row, 'span', 'cn-poster');
  poster.setAttribute('aria-hidden', 'true');
  c.poster = poster;
  c.initials = addEl(poster, 'b', 'cn-initials');
  const main = addEl(row, 'span', 'cn-main');
  c.title = addEl(main, 'strong', 'cn-title');
  c.byline = addEl(main, 'small', 'cn-byline');
  c.genres = addEl(main, 'span', 'cn-genres');
  const rate = addEl(row, 'span', 'cn-rate');
  c.stars = addEl(rate, 'span', 'cn-stars');
  c.stars.setAttribute('aria-hidden', 'true');
  c.rating = addEl(rate, 'strong', 'cn-score');
  c.band = addEl(rate, 'small', 'cn-band');
  c.flags = addEl(row, 'span', 'cn-flags');
  c.screening = addEl(row, 'span', 'cn-slot');
  row.__cells = c;
  return row;
}

function fillRowElement(row, d) {
  const c = row.__cells;
  c.poster.style.setProperty('--hue', String(d.hue));
  c.initials.textContent = d.initials;
  c.title.textContent = d.title;
  c.byline.textContent = d.byline;
  c.genres.replaceChildren(...d.genres.map((g) => {
    const chip = document.createElement('em');
    chip.textContent = g;
    return chip;
  }));
  c.stars.style.setProperty('--fill', d.fill + '%');
  c.rating.textContent = d.rating;
  c.band.textContent = d.band.label;
  c.band.dataset.tone = d.band.tone;
  c.flags.replaceChildren(...d.flags.map((f) => {
    const chip = document.createElement('i');
    chip.textContent = f;
    return chip;
  }));
  c.screening.textContent = d.screening;
  c.screening.dataset.demand = String(d.screening === 'On demand');
}


/* ------------------------------------------------------------------ */
/* Scroller                                                            */
/* ------------------------------------------------------------------ */

export class StreamingCinemaHubVirtualScroller {
  constructor(options = {}) {
    this.viewport = options.viewport || null;
    this.rowHeight = options.rowHeight > 0 ? options.rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Number.isInteger(options.overscan) && options.overscan >= 0 ? options.overscan : DEFAULT_OVERSCAN;
    this.viewportHeight = options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.idPrefix = options.idPrefix || 'cine-title';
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

  const scroller = new StreamingCinemaHubVirtualScroller({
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
