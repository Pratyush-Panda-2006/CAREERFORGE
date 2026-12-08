/**
 * Freight-Flow - Windowed virtual list scroller (shipment manifest)
 * Issue #5574 - NSoC '26 Level 2 feature
 *
 * Keeps only the shipments inside the viewport, plus an overscan buffer, in the
 * DOM and recycles those row nodes while the user scrolls. The range maths and
 * the manifest generator are pure exports so `node --test` can cover them
 * without a browser.
 */

/* ------------------------------------------------------------------ */
/* Range maths (pure, no DOM)                                          */
/* ------------------------------------------------------------------ */

export const DEFAULT_OVERSCAN = 5;
export const DEFAULT_ROW_HEIGHT = 64;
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
/* Freight-Flow shipment manifest                                      */
/* ------------------------------------------------------------------ */

const PORTS = [
  ['SGSIN', 'Singapore'], ['NLRTM', 'Rotterdam'], ['CNSHA', 'Shanghai'], ['USLAX', 'Los Angeles'],
  ['DEHAM', 'Hamburg'], ['AEJEA', 'Jebel Ali'], ['KRPUS', 'Busan'], ['BRSSZ', 'Santos'],
  ['ZADUR', 'Durban'], ['AUSYD', 'Sydney'], ['INNSA', 'Nhava Sheva'], ['GBFXT', 'Felixstowe'],
  ['USNYC', 'New York'], ['JPYOK', 'Yokohama'], ['MXZLO', 'Manzanillo'], ['ESVLC', 'Valencia']
];
const OWNERS = ['FFLU', 'TRMU', 'NORU', 'CGMU', 'SEAU', 'KLNU', 'MRTU', 'BXAU'];
const CARGO = ['Consumer electronics', 'Frozen produce', 'Auto parts', 'Textiles', 'Industrial chemicals', 'Machinery', 'Flat-pack furniture', 'Medical supplies', 'Coffee beans', 'Solar panels'];
const MODES = [
  { key: 'ocean', label: 'Ocean', tag: 'OCN', carriers: ['Northern Meridian Line', 'Cape Gate Shipping', 'Blue Arc Lines'] },
  { key: 'rail', label: 'Rail', tag: 'RAIL', carriers: ['Trans-Steppe Rail', 'EuroBridge Intermodal'] },
  { key: 'air', label: 'Air', tag: 'AIR', carriers: ['Skyline Cargo', 'Polar Express Air'] }
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const BASE_DATE_UTC = Date.UTC(2026, 11, 8);

const ISO_LETTERS = (() => {
  const map = {};
  let value = 10;
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    if (value % 11 === 0) value += 1;
    map[ch] = value;
    value += 1;
  }
  return map;
})();

/** ISO 6346 check digit for a 4-letter owner/category code plus a 6-digit serial. Returns -1 for bad input. */
export function containerCheckDigit(prefix, serial) {
  const text = String(prefix || '').toUpperCase() + String(serial || '');
  if (!/^[A-Z]{4}\d{6}$/.test(text)) return -1;
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const ch = text[i];
    const value = i < 4 ? ISO_LETTERS[ch] : Number(ch);
    sum += value * 2 ** i;
  }
  return (sum % 11) % 10;
}

/** Air waybill check digit: the 7-digit serial modulo 7. Returns -1 for bad input. */
export function awbCheckDigit(serial) {
  const text = String(serial || '');
  if (!/^\d{7}$/.test(text)) return -1;
  return Number(text) % 7;
}

/** Minutes late (positive), early (negative) or zero, as short text. */
export function formatDelay(minutes) {
  const m = Math.trunc(Number(minutes)) || 0;
  if (m === 0) return 'On schedule';
  const abs = Math.abs(m);
  let span;
  if (abs < 60) span = abs + ' min';
  else if (abs < 1440) span = Math.floor(abs / 60) + ' h ' + String(abs % 60).padStart(2, '0') + ' m';
  else span = Math.floor(abs / 1440) + ' d ' + Math.floor((abs % 1440) / 60) + ' h';
  return m > 0 ? '+' + span : span + ' early';
}

/** Schedule state for the status chip. `held` means a customs hold, `delivered` a finished leg. */
export function scheduleState({ delayMinutes = 0, held = false, delivered = false } = {}) {
  if (delivered) return { key: 'done', label: 'Delivered', tone: 'done' };
  if (held) return { key: 'hold', label: 'Customs hold', tone: 'bad' };
  if (delayMinutes >= 240) return { key: 'late', label: 'Delayed', tone: 'bad' };
  if (delayMinutes > 0) return { key: 'slip', label: 'Slipping', tone: 'warn' };
  return { key: 'ok', label: 'On schedule', tone: 'good' };
}

/** Day offset from 8 Dec 2026 as "14 Jan". */
export function formatEta(dayOffset) {
  const d = new Date(BASE_DATE_UTC + Math.trunc(Number(dayOffset) || 0) * 86400000);
  return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()];
}

/** Deterministic manifest; the first N rows are identical for every dataset size. */
export function generateItems(count, seed = 5574) {
  const total = Math.max(0, Math.trunc(Number(count)) || 0);
  const rows = new Array(total);
  for (let i = 0; i < total; i += 1) {
    const rnd = mulberry32(seed + i * 7919);
    const mode = MODES[rnd() < 0.62 ? 0 : rnd() < 0.55 ? 1 : 2];
    const from = pick(rnd, PORTS);
    let to = pick(rnd, PORTS);
    if (to[0] === from[0]) to = PORTS[(PORTS.indexOf(from) + 5) % PORTS.length];
    let ref;
    if (mode.key === 'air') {
      const serial = String(Math.floor(rnd() * 10000000)).padStart(7, '0');
      ref = 'AWB 176-' + serial + awbCheckDigit(serial);
    } else {
      const owner = pick(rnd, OWNERS);
      const serial = String(Math.floor(rnd() * 1000000)).padStart(6, '0');
      ref = owner + ' ' + serial + ' ' + containerCheckDigit(owner, serial);
    }
    const roll = rnd();
    const delayRoll = rnd();
    const delivered = roll < 0.2;
    const held = !delivered && roll > 0.94;
    const delayMinutes = delayRoll < 0.5 ? 0 : delayRoll < 0.58 ? -Math.floor(rnd() * 90) - 5 : Math.floor(rnd() * 2200) + 10;
    rows[i] = {
      id: 'FF-' + String(i + 1).padStart(6, '0'),
      mode: mode.key,
      modeLabel: mode.label,
      tag: mode.tag,
      carrier: pick(rnd, mode.carriers),
      ref,
      cargo: pick(rnd, CARGO),
      from: from[0],
      fromName: from[1],
      to: to[0],
      toName: to[1],
      tonnes: mode.key === 'air' ? Math.round((0.2 + rnd() * 9.3) * 10) / 10 : Math.round((4 + rnd() * 24) * 10) / 10,
      delayMinutes: delivered ? 0 : delayMinutes,
      held,
      delivered,
      etaDays: Math.floor(rnd() * 40) - (delivered ? 12 : 0)
    };
  }
  return rows;
}

export function describeItem(item, index = 0) {
  const state = scheduleState(item);
  const delay = item.delivered ? 'Delivered' : item.held ? 'Held at ' + item.toName : formatDelay(item.delayMinutes);
  const eta = (item.delivered ? 'Arrived ' : 'ETA ') + formatEta(item.etaDays);
  const lane = item.fromName + ' to ' + item.toName;
  const load = item.tonnes.toFixed(1) + ' t';
  const label = item.modeLabel + ' shipment ' + item.ref + ', ' + item.cargo + ', ' + lane + ', ' + state.label.toLowerCase() + (item.delivered ? '' : ', ' + delay) + ', ' + load;
  return {
    ref: item.ref,
    cargo: item.cargo,
    tag: item.tag,
    mode: item.mode,
    lane,
    from: item.from,
    to: item.to,
    fromName: item.fromName,
    toName: item.toName,
    state,
    delay,
    eta,
    load,
    label,
    announce: 'Opened ' + item.ref + ', row ' + (index + 1) + ' of the manifest. ' + state.label + '.',
    kicker: item.id + ' / ' + item.modeLabel + ' leg',
    heading: item.ref,
    facts: [
      ['Cargo', item.cargo],
      ['Carrier', item.carrier],
      ['Origin', item.fromName + ' (' + item.from + ')'],
      ['Destination', item.toName + ' (' + item.to + ')'],
      ['Schedule', state.label + (item.delivered || delay === state.label ? '' : ' / ' + delay)],
      ['Arrival', eta],
      ['Gross weight', load]
    ]
  };
}

function createRowElement() {
  const row = document.createElement('div');
  row.className = 'vs-row';
  row.setAttribute('role', 'option');
  const c = {};
  c.mode = addEl(row, 'span', 'fr-mode');
  const main = addEl(row, 'span', 'fr-main');
  c.ref = addEl(main, 'strong', 'fr-ref');
  c.cargo = addEl(main, 'small', 'fr-cargo');
  const lane = addEl(row, 'span', 'fr-lane');
  const codes = addEl(lane, 'span', 'fr-codes');
  c.from = addEl(codes, 'b', 'fr-code');
  addEl(codes, 'i', 'fr-arrow');
  c.to = addEl(codes, 'b', 'fr-code');
  c.names = addEl(lane, 'small', 'fr-names');
  const status = addEl(row, 'span', 'fr-status');
  c.chip = addEl(status, 'span', 'fr-chip');
  c.delay = addEl(status, 'small', 'fr-delay');
  const load = addEl(row, 'span', 'fr-load');
  c.load = addEl(load, 'strong', 'fr-tonnes');
  c.eta = addEl(load, 'small', 'fr-eta');
  row.__cells = c;
  return row;
}

function fillRowElement(row, d) {
  const c = row.__cells;
  c.mode.textContent = d.tag;
  c.mode.dataset.mode = d.mode;
  c.ref.textContent = d.ref;
  c.cargo.textContent = d.cargo;
  c.from.textContent = d.from;
  c.to.textContent = d.to;
  c.names.textContent = d.lane;
  c.chip.textContent = d.state.label;
  c.chip.dataset.tone = d.state.tone;
  c.delay.textContent = d.delay;
  c.load.textContent = d.load;
  c.eta.textContent = d.eta;
}


/* ------------------------------------------------------------------ */
/* Scroller                                                            */
/* ------------------------------------------------------------------ */

export class SupplyChainLogisticsVirtualScroller {
  constructor(options = {}) {
    this.viewport = options.viewport || null;
    this.rowHeight = options.rowHeight > 0 ? options.rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Number.isInteger(options.overscan) && options.overscan >= 0 ? options.overscan : DEFAULT_OVERSCAN;
    this.viewportHeight = options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.idPrefix = options.idPrefix || 'ff-leg';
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

  const scroller = new SupplyChainLogisticsVirtualScroller({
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
