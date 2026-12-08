/**
 * SKYWAY-EXPRESS - windowed virtual list scroller for the air corridor flight log
 * Issue #5656 - NSoC 26 Level 2 feature
 *
 * Only the flight rows inside the viewport, plus a small overscan buffer, are in the DOM and
 * those nodes are recycled as the log scrolls. Window maths, key handling, battery and ETA
 * helpers and the seeded flight log are plain exports that `node --test` covers without a browser.
 */

/* ------------------------------------------------------------------ */
/* Domain: autonomous delivery flights                                 */
/* ------------------------------------------------------------------ */

export const ITEM_NOUN = 'flight';
export const ITEM_NOUN_PLURAL = 'flights';
export const DATA_SEED = 5656;
const LOG_CLOCK = Date.UTC(2026, 11, 8, 6, 30, 0);

export const HUBS = ['Harbor Pad', 'Midtown Roof', 'Mill District', 'Airport North', 'Campus Quad', 'Riverside Dock', 'Stadium Deck', 'Old Town Hub'];
export const CORRIDORS = ['A1', 'A2', 'B3', 'B4', 'C1', 'C7', 'D2', 'E5'];
export const CARGO = ['Insulin cooler', 'Lab samples', 'Hot meal box', 'Parcel S', 'Parcel M', 'Spare part', 'Blood bag', 'Grocery tote'];
export const STATUSES = ['En route', 'Climbing', 'Landed', 'Holding', 'Returning'];

const AIRFRAMES = ['SK', 'WR', 'FN', 'HX'];

/** Battery bar helper: number of lit segments out of `segments` for a charge percent. */
export function batterySegments(percent, segments = 5) {
  const p = Math.min(100, Math.max(0, Number(percent) || 0));
  const n = Math.max(1, Math.trunc(segments) || 1);
  return p <= 0 ? 0 : Math.max(1, Math.ceil((p / 100) * n));
}

export function batteryLevel(percent) {
  const p = Number(percent) || 0;
  if (p < 20) return 'low';
  if (p < 50) return 'mid';
  return 'ok';
}

/** Minutes left to touchdown formatted as 'Mm SSs'; null/negative means no ETA. */
export function formatEta(seconds) {
  const s = Math.trunc(Number(seconds));
  if (!Number.isFinite(s) || s < 0) return '--';
  return Math.floor(s / 60) + 'm ' + zeroPad(s % 60, 2) + 's';
}

export function statusTone(status) {
  if (status === 'Holding') return 'warn';
  if (status === 'Returning') return 'info';
  if (status === 'Landed') return 'done';
  return 'live';
}

export function formatClock(ms) {
  const d = new Date(ms);
  return zeroPad(d.getUTCHours(), 2) + ':' + zeroPad(d.getUTCMinutes(), 2) + 'Z';
}

/** Deterministic log; the first N flights are identical for every dataset size. */
export function generateItems(count, seed = DATA_SEED) {
  const total = Math.max(0, Math.trunc(Number(count)) || 0);
  const rows = new Array(total);
  for (let i = 0; i < total; i += 1) {
    const rnd = mulberry32(seed + i * 4093);
    const from = Math.floor(rnd() * HUBS.length);
    let to = Math.floor(rnd() * (HUBS.length - 1));
    if (to >= from) to += 1;
    const status = pick(rnd, STATUSES);
    const battery = status === 'Returning' ? 8 + Math.floor(rnd() * 30) : 15 + Math.floor(rnd() * 85);
    rows[i] = {
      id: 'FL-' + zeroPad(i + 1, 6),
      callsign: pick(rnd, AIRFRAMES) + '-' + zeroPad(Math.floor(rnd() * 900) + 100, 3),
      corridor: pick(rnd, CORRIDORS),
      from: HUBS[from],
      to: HUBS[to],
      cargo: pick(rnd, CARGO),
      payloadKg: Number((0.3 + rnd() * 4.2).toFixed(1)),
      altitudeM: 60 + Math.floor(rnd() * 8) * 15,
      battery,
      status,
      etaSeconds: status === 'Landed' ? -1 : 40 + Math.floor(rnd() * 1100),
      departedAt: LOG_CLOCK - i * 23000
    };
  }
  return rows;
}

export function describeItem(item) {
  return {
    title: item.callsign + '  ' + item.from + ' to ' + item.to,
    sub: item.cargo + ', ' + item.payloadKg.toFixed(1) + ' kg, corridor ' + item.corridor + ', ' + item.altitudeM + ' m',
    status: item.status,
    tone: statusTone(item.status),
    eta: formatEta(item.etaSeconds),
    battery: Math.round(item.battery),
    lit: batterySegments(item.battery),
    level: batteryLevel(item.battery),
    clock: formatClock(item.departedAt)
  };
}

export function createRowElement() {
  const row = makeEl('div', 'sw-row');
  row.setAttribute('role', 'option');
  const c = {};
  c.dot = makeEl('i', 'sw-dot', row);
  c.dot.setAttribute('aria-hidden', 'true');
  c.clock = makeEl('span', 'sw-clock', row);
  const main = makeEl('span', 'sw-main', row);
  c.title = makeEl('strong', 'sw-title', main);
  c.sub = makeEl('small', 'sw-sub', main);
  c.status = makeEl('span', 'sw-status', row);
  c.eta = makeEl('span', 'sw-eta', row);
  const cell = makeEl('span', 'sw-batt', row);
  cell.setAttribute('aria-hidden', 'true');
  c.cells = [];
  for (let s = 0; s < 5; s += 1) c.cells.push(makeEl('i', 'sw-seg', cell));
  c.pct = makeEl('b', 'sw-pct', cell);
  row.__cells = c;
  return row;
}

export function fillRowElement(row, item) {
  const d = describeItem(item);
  const c = row.__cells;
  row.dataset.tone = d.tone;
  row.dataset.level = d.level;
  c.clock.textContent = d.clock;
  c.title.textContent = d.title;
  c.sub.textContent = d.sub;
  c.status.textContent = d.status;
  c.eta.textContent = d.eta;
  c.pct.textContent = d.battery + '%';
  c.cells.forEach((seg, k) => seg.classList.toggle('on', k < d.lit));
  row.setAttribute('aria-label', item.id + ', ' + d.title + ', ' + d.status + ', ' + d.sub + ', battery ' + d.battery + ' percent, arrival ' + d.eta);
}

export const PICK_CLEARED = 'Flight unpinned from the dispatch board.';
export function pickMessage(item, position) {
  return item.callsign + ' (flight ' + position.toLocaleString('en-US') + ') pinned to the dispatch board.';
}
export function loadedMessage(size) {
  return size + ' flights loaded. Only the rows on screen are in the page.';
}
export function jumpMessage(row, total) {
  return 'Scrolled to flight ' + row + ' of ' + total + '.';
}

/* ------------------------------------------------------------------ */
/* Window maths (pure, no DOM)                                         */
/* ------------------------------------------------------------------ */

export const DEFAULT_OVERSCAN = 6;
export const DEFAULT_ROW_HEIGHT = 48;
export const DATASET_SIZES = [1000, 10000, 50000];
const MAX_SPARE_NODES = 8;

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function wholeNumber(value) {
  const n = Math.trunc(Number(value));
  return Number.isNaN(n) ? 0 : n;
}

/** Highest scrollTop a list of `total` rows can reach in a viewport of the given height. */
export function maxScrollTop(total, rowHeight, viewportHeight) {
  return Math.max(0, total * rowHeight - viewportHeight);
}

/**
 * Window for a scroll offset. `start` is inclusive and `end` exclusive, both widened by
 * `overscan` rows and clamped to the list. `firstVisible` / `lastVisible` are the rows that
 * really intersect the viewport (lastVisible is -1 for an empty window).
 */
export function visibleWindow({
  scrollTop = 0,
  viewportHeight = 0,
  rowHeight = DEFAULT_ROW_HEIGHT,
  total = 0,
  overscan = DEFAULT_OVERSCAN
} = {}) {
  if (!(total > 0) || !(rowHeight > 0) || !(viewportHeight > 0)) {
    return { start: 0, end: 0, firstVisible: 0, lastVisible: -1, count: 0 };
  }
  const buffer = Math.max(0, Math.trunc(overscan) || 0);
  const top = clamp(Number(scrollTop) || 0, 0, maxScrollTop(total, rowHeight, viewportHeight));
  const firstVisible = Math.min(total - 1, Math.floor(top / rowHeight));
  const lastVisible = Math.min(total - 1, Math.max(firstVisible, Math.ceil((top + viewportHeight) / rowHeight) - 1));
  const start = Math.max(0, firstVisible - buffer);
  const end = Math.min(total, lastVisible + 1 + buffer);
  return { start, end, firstVisible, lastVisible, count: end - start };
}

/** scrollTop that puts row `index` at the top ('start') or in the middle ('center'). */
export function offsetForRow(index, { total = 0, rowHeight = DEFAULT_ROW_HEIGHT, viewportHeight = 0, align = 'start' } = {}) {
  if (!(total > 0)) return 0;
  const i = clamp(wholeNumber(index), 0, total - 1);
  const shift = align === 'center' ? (viewportHeight - rowHeight) / 2 : 0;
  return clamp(i * rowHeight - shift, 0, maxScrollTop(total, rowHeight, viewportHeight));
}

/** Smallest scroll change that makes row `index` fully visible. */
export function offsetToReveal(index, currentTop, { total = 0, rowHeight = DEFAULT_ROW_HEIGHT, viewportHeight = 0 } = {}) {
  if (!(total > 0)) return 0;
  const i = clamp(wholeNumber(index), 0, total - 1);
  const rowTop = i * rowHeight;
  const rowBottom = rowTop + rowHeight;
  let next = Number(currentTop) || 0;
  if (rowTop < next) next = rowTop;
  else if (rowBottom > next + viewportHeight) next = rowBottom - viewportHeight;
  return clamp(next, 0, maxScrollTop(total, rowHeight, viewportHeight));
}

/** Listbox keys: the index to move to, or null when the key is not one we handle. */
export function keyTarget(key, current, total, pageSize = 8) {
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

/** Seeded PRNG: the same seed always yields the same dataset. */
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

export function pick(rnd, list) {
  return list[Math.floor(rnd() * list.length) % list.length];
}

export function zeroPad(value, width) {
  return String(value).padStart(width, '0');
}

export function makeEl(tag, cls, parent) {
  const el = document.createElement(tag);
  el.className = cls;
  if (parent) parent.appendChild(el);
  return el;
}

/* ------------------------------------------------------------------ */
/* Scroller                                                            */
/* ------------------------------------------------------------------ */

function nowMs() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export class DroneDeliverySkywayVirtualScroller {
  constructor(options = {}) {
    this.viewport = options.viewport || null;
    this.rowHeight = options.rowHeight > 0 ? options.rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Number.isInteger(options.overscan) && options.overscan >= 0 ? options.overscan : DEFAULT_OVERSCAN;
    this.viewportHeight = options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.idPrefix = options.idPrefix || 'sw-log';
    this.onRender = typeof options.onRender === 'function' ? options.onRender : null;
    this.onPick = typeof options.onPick === 'function' ? options.onPick : null;
    this.items = [];
    this.scrollTop = 0;
    this.activeIndex = -1;
    this.pickedIndex = -1;
    this.range = visibleWindow({ total: 0 });
    this.nodes = new Map();
    this.spare = [];
    this.rebind = true;
    this.frame = 0;
    this.spacer = null;
    this.handlers = null;
    this.reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.viewport) this.mount();
  }

  get total() {
    return this.items.length;
  }

  mount() {
    const vp = this.viewport;
    vp.classList.add('sw-viewport');
    this.spacer = document.createElement('div');
    this.spacer.className = 'sw-spacer';
    this.spacer.setAttribute('role', 'presentation');
    vp.replaceChildren(this.spacer);
    this.handlers = {
      scroll: () => this.scheduleRender(),
      keydown: (event) => this.onKeyDown(event),
      click: (event) => this.onClick(event)
    };
    vp.addEventListener('scroll', this.handlers.scroll, { passive: true });
    vp.addEventListener('keydown', this.handlers.keydown);
    vp.addEventListener('click', this.handlers.click);
  }

  destroy() {
    if (this.frame) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame);
      clearTimeout(this.frame);
      this.frame = 0;
    }
    if (!this.viewport || !this.handlers) return;
    this.viewport.removeEventListener('scroll', this.handlers.scroll);
    this.viewport.removeEventListener('keydown', this.handlers.keydown);
    this.viewport.removeEventListener('click', this.handlers.click);
    this.handlers = null;
  }

  /** Swap the dataset: back to the top, first row active, nothing picked. */
  setItems(items) {
    this.items = Array.isArray(items) ? items : [];
    this.activeIndex = this.items.length ? 0 : -1;
    this.pickedIndex = -1;
    this.scrollTop = 0;
    for (const node of this.nodes.values()) this.release(node);
    this.nodes.clear();
    this.rebind = true;
    if (this.viewport) {
      this.updateSpacer();
      this.viewport.scrollTop = 0;
    }
    return this.renderWindow();
  }

  updateSpacer() {
    if (this.spacer) this.spacer.style.height = this.items.length * this.rowHeight + 'px';
  }

  /** Re-read the viewport height and the CSS row height (it changes at breakpoints). */
  measure() {
    if (!this.viewport) return this.renderWindow();
    const anchor = this.range.firstVisible;
    this.viewportHeight = this.viewport.clientHeight;
    const cssHeight = parseFloat(getComputedStyle(this.viewport).getPropertyValue('--row-h'));
    if (cssHeight > 0 && cssHeight !== this.rowHeight) {
      this.rowHeight = cssHeight;
      this.rebind = true;
      this.updateSpacer();
      this.viewport.scrollTop = anchor * cssHeight;
    }
    return this.renderWindow();
  }

  calculateVisibleRange(scrollTop = this.scrollTop) {
    return visibleWindow({
      scrollTop,
      viewportHeight: this.viewportHeight,
      rowHeight: this.rowHeight,
      total: this.items.length,
      overscan: this.overscan
    });
  }

  /** Bring the DOM in line with the scroll position; returns telemetry for the readout. */
  renderWindow() {
    const started = nowMs();
    const top = this.viewport ? this.viewport.scrollTop : this.scrollTop;
    this.scrollTop = top;
    const range = this.calculateVisibleRange(top);
    this.range = range;
    if (this.viewport) this.syncDom(range);
    const stats = {
      range,
      total: this.items.length,
      scrollTop: top,
      renderedNodes: this.viewport ? this.nodes.size : range.count,
      domNodes: this.spacer ? this.spacer.childElementCount : 0,
      renderMs: nowMs() - started
    };
    if (this.onRender) this.onRender(stats);
    return stats;
  }

  syncDom(range) {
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
        this.bind(node, i);
      } else if (this.rebind) {
        this.bind(node, i);
      }
    }
    this.rebind = false;
    this.syncActiveDescendant();
  }

  acquire() {
    const node = this.spare.pop();
    if (node) {
      node.hidden = false;
      return node;
    }
    const fresh = createRowElement();
    this.spacer.appendChild(fresh);
    return fresh;
  }

  release(node) {
    node.hidden = true;
    node.removeAttribute('id');
    node.classList.remove('is-active', 'is-landed');
    this.spare.push(node);
    if (this.spare.length > MAX_SPARE_NODES) this.spare.shift().remove();
  }

  bind(node, index) {
    fillRowElement(node, this.items[index], index);
    node.id = this.idPrefix + '-row-' + index;
    node.dataset.index = String(index);
    node.style.transform = 'translate3d(0,' + index * this.rowHeight + 'px,0)';
    node.setAttribute('aria-posinset', String(index + 1));
    node.setAttribute('aria-setsize', String(this.items.length));
    node.setAttribute('aria-selected', index === this.pickedIndex ? 'true' : 'false');
    node.classList.toggle('is-active', index === this.activeIndex);
  }

  syncActiveDescendant() {
    if (!this.viewport) return;
    const node = this.nodes.get(this.activeIndex);
    if (node) this.viewport.setAttribute('aria-activedescendant', node.id);
    else this.viewport.removeAttribute('aria-activedescendant');
  }

  scheduleRender() {
    if (this.frame) return;
    const run = () => {
      this.frame = 0;
      this.renderWindow();
    };
    this.frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : setTimeout(run, 16);
  }

  setScrollTop(value) {
    const limit = maxScrollTop(this.items.length, this.rowHeight, this.viewportHeight);
    const next = clamp(Number(value) || 0, 0, limit);
    this.scrollTop = next;
    if (this.viewport) this.viewport.scrollTop = next;
  }

  markActive(index, on) {
    const node = this.nodes.get(index);
    if (node) node.classList.toggle('is-active', on);
  }

  /** Move the active descendant, scrolling just far enough to reveal it. */
  setActive(index, { reveal = true } = {}) {
    if (!this.items.length) {
      this.activeIndex = -1;
      return -1;
    }
    const next = clamp(wholeNumber(index), 0, this.items.length - 1);
    this.markActive(this.activeIndex, false);
    this.activeIndex = next;
    if (reveal) {
      this.setScrollTop(offsetToReveal(next, this.viewport ? this.viewport.scrollTop : this.scrollTop, {
        total: this.items.length,
        rowHeight: this.rowHeight,
        viewportHeight: this.viewportHeight
      }));
    }
    this.renderWindow();
    this.markActive(next, true);
    return next;
  }

  /** Scroll so row `idx` (0-based, clamped) is at the top of the list and make it active. */
  scrollToIndex(idx) {
    if (!this.items.length) return -1;
    const target = clamp(wholeNumber(idx), 0, this.items.length - 1);
    this.markActive(this.activeIndex, false);
    this.activeIndex = target;
    this.setScrollTop(offsetForRow(target, {
      total: this.items.length,
      rowHeight: this.rowHeight,
      viewportHeight: this.viewportHeight
    }));
    this.renderWindow();
    this.markActive(target, true);
    this.flash(target);
    return target;
  }

  flash(index) {
    const node = this.nodes.get(index);
    if (!node || this.reducedMotion) return;
    node.classList.remove('is-landed');
    void node.offsetWidth;
    node.classList.add('is-landed');
  }

  /** Toggle the picked row (Enter, Space or a click). */
  pick(index) {
    if (index < 0 || index >= this.items.length) return;
    const previous = this.nodes.get(this.pickedIndex);
    if (previous) previous.setAttribute('aria-selected', 'false');
    this.pickedIndex = this.pickedIndex === index ? -1 : index;
    const node = this.nodes.get(index);
    if (node) node.setAttribute('aria-selected', this.pickedIndex === index ? 'true' : 'false');
    if (this.onPick) this.onPick(this.pickedIndex, this.items[index]);
  }

  onKeyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter' || event.key === ' ') {
      if (this.activeIndex >= 0) {
        event.preventDefault();
        this.pick(this.activeIndex);
      }
      return;
    }
    const pageSize = Math.max(1, this.range.lastVisible - this.range.firstVisible);
    const next = keyTarget(event.key, this.activeIndex, this.items.length, pageSize);
    if (next === null) return;
    event.preventDefault();
    this.setActive(next);
  }

  onClick(event) {
    const row = event.target.closest ? event.target.closest('.sw-row') : null;
    if (!row || !this.viewport.contains(row)) return;
    const index = Number(row.dataset.index);
    this.viewport.focus({ preventScroll: true });
    this.setActive(index);
    this.pick(index);
  }
}

/* ------------------------------------------------------------------ */
/* Page wiring (browser only)                                          */
/* ------------------------------------------------------------------ */

function formatInt(value) {
  return Number(value).toLocaleString('en-US');
}

function initPage() {
  const viewport = document.getElementById('sw-viewport');
  if (!viewport) return;
  const $ = (id) => document.getElementById(id);
  const sizeSelect = $('sw-size');
  const jumpForm = $('sw-jump-form');
  const jumpInput = $('sw-jump');
  const status = $('sw-status');
  const out = {};
  document.querySelectorAll('[data-stat]').forEach((el) => { out[el.dataset.stat] = el; });
  const setStat = (name, text) => { if (out[name]) out[name].textContent = text; };
  let peak = 0;

  const scroller = new DroneDeliverySkywayVirtualScroller({
    viewport,
    onRender(stats) {
      peak = Math.max(peak, stats.renderMs);
      setStat('total', formatInt(stats.total));
      setStat('rendered', formatInt(stats.renderedNodes));
      setStat('pool', formatInt(stats.domNodes));
      setStat('range', stats.range.count
        ? formatInt(stats.range.start + 1) + ' to ' + formatInt(stats.range.end)
        : 'none');
      setStat('render', stats.renderMs.toFixed(2) + ' ms');
      setStat('peak', peak.toFixed(2) + ' ms');
      setStat('scroll', formatInt(Math.round(stats.scrollTop)) + ' px');
      setStat('share', stats.total ? (stats.renderedNodes / stats.total * 100).toFixed(stats.total > 5000 ? 2 : 1) + '%' : '0%');
    },
    onPick(index, item) {
      status.textContent = index < 0
        ? PICK_CLEARED
        : pickMessage(item, index + 1);
    }
  });

  const cache = new Map();
  function load(size) {
    let built = 0;
    if (!cache.has(size)) {
      const t = nowMs();
      cache.set(size, generateItems(size));
      built = nowMs() - t;
    }
    setStat('gen', built ? built.toFixed(1) + ' ms' : 'cached');
    peak = 0;
    jumpInput.max = String(size);
    jumpInput.value = '1';
    jumpInput.removeAttribute('aria-invalid');
    scroller.measure();
    scroller.setItems(cache.get(size));
    status.textContent = loadedMessage(formatInt(size));
  }

  sizeSelect.addEventListener('change', () => load(Number(sizeSelect.value)));

  jumpForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const total = scroller.total;
    const row = Number(jumpInput.value);
    if (!Number.isInteger(row) || row < 1 || row > total) {
      status.textContent = 'Type a whole number from 1 to ' + formatInt(total) + '.';
      jumpInput.setAttribute('aria-invalid', 'true');
      return;
    }
    jumpInput.removeAttribute('aria-invalid');
    scroller.scrollToIndex(row - 1);
    viewport.focus({ preventScroll: true });
    status.textContent = jumpMessage(formatInt(row), formatInt(total));
  });

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => scroller.measure()).observe(viewport);
  } else {
    window.addEventListener('resize', () => scroller.measure());
  }

  load(Number(sizeSelect.value));
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}
