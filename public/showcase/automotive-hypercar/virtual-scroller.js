/**\n * Apex Dynamics - windowed virtual list scroller for the build configurator archive\n * Issue #5411 - NSoC 26 Level 2 feature\n *\n * Only the configuration rows inside the viewport, plus a small overscan buffer, are in\n * the DOM; those nodes are recycled while scrolling. Range maths, keyboard maths, the\n * performance formulas and the dataset are pure exports that `node --test` covers.\n */

export const DEFAULT_OVERSCAN = 5;
export const DEFAULT_ROW_HEIGHT = 76;
export const DATASET_SIZES = [1000, 10000, 50000];
const MAX_SPARE_NODES = 6;

/* ------------------------------------------------------------------ */
/* Pure range maths (no DOM)                                           */
/* ------------------------------------------------------------------ */

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function toIndex(value) {
  const n = Math.trunc(Number(value));
  return Number.isNaN(n) ? 0 : n;
}

/** Largest scrollTop a list of `total` rows can reach inside a viewport. */
export function maxScrollTop(total, rowHeight, viewportHeight) {
  return Math.max(0, total * rowHeight - viewportHeight);
}

/**
 * Window for a scroll offset. `start` is inclusive, `end` exclusive; both are
 * already widened by `overscan` rows and clamped to the list. `firstVisible` and
 * `lastVisible` describe the rows that actually intersect the viewport.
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
  const bottomRow = Math.ceil((top + viewportHeight) / rowHeight) - 1;
  const lastVisible = Math.min(total - 1, Math.max(firstVisible, bottomRow));
  const start = Math.max(0, firstVisible - pad);
  const end = Math.min(total, lastVisible + 1 + pad);
  return { start, end, firstVisible, lastVisible, count: end - start };
}

/** Scroll offset that places `index` at the top ('start') or middle ('center') of the viewport. */
export function scrollTopForIndex(index, { total = 0, rowHeight = DEFAULT_ROW_HEIGHT, viewportHeight = 0, align = 'start' } = {}) {
  if (!(total > 0)) return 0;
  const i = clamp(toIndex(index), 0, total - 1);
  const offset = align === 'center' ? (viewportHeight - rowHeight) / 2 : 0;
  return clamp(i * rowHeight - offset, 0, maxScrollTop(total, rowHeight, viewportHeight));
}

/** Smallest scroll change that brings `index` fully into view. */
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

/** Listbox keyboard maths: the new active index, or null when the key is not handled. */
export function nextIndexForKey(key, current, total, pageSize = 10) {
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

/** Small seeded PRNG so every dataset is reproducible. */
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

function pad(value, width) {
  return String(value).padStart(width, '0');
}

/* ------------------------------------------------------------------ */
/* Domain data and row layout                                          */
/* ------------------------------------------------------------------ */

export const ITEM_NOUN = 'configuration';
export const ITEM_NOUN_PLURAL = 'configurations';

const TRIMS = [
  { name: 'Zero Base', hp: 1100, price: 285000 },
  { name: 'Zero Track', hp: 1450, price: 346000 },
  { name: 'Zero Apex', hp: 1700, price: 418000 },
  { name: 'Zero Apex Evo', hp: 1850, price: 497000 }
];
const PAINTS = [
  { name: 'Plasma Red', hex: '#ef4444' },
  { name: 'Obsidian', hex: '#18181b' },
  { name: 'Ion Silver', hex: '#cbd5e1' },
  { name: 'Solar Amber', hex: '#f59e0b' },
  { name: 'Glacier White', hex: '#f4f4f5' },
  { name: 'Cobalt Pulse', hex: '#2563eb' }
];
const WHEELS = [
  { name: '20in Forged', hp: 0, price: 0 },
  { name: '21in Aero', hp: 20, price: 6500 },
  { name: '21in Carbon', hp: 35, price: 14800 }
];
const INTERIORS = ['Alcantara Black', 'Carbon and Tan', 'Crimson Leather', 'Titanium Grey'];
const BATTERIES = [
  { kwh: 90, price: 0 },
  { kwh: 110, price: 18500 }
];
const STATUSES = [
  { id: 'draft', label: 'Draft', tone: 'info' },
  { id: 'reserved', label: 'Reserved', tone: 'warn' },
  { id: 'slot', label: 'Build slot', tone: 'good' }
];
export const MAX_HP = 2000;

/** Performance figures for a build; pure so the tests can pin the formulas. */
export function driveFigures(hp, kwh) {
  const power = Math.max(0, Math.round(Number(hp) || 0));
  const zeroTo100 = Math.max(1.6, Math.round((3.4 - (power - 900) / 700) * 10) / 10);
  const range = Math.max(0, Math.round((Number(kwh) || 0) * 4.6 - Math.max(0, power - 900) * 0.12));
  return { hp: power, zeroTo100, range };
}

/** Deterministic build sheets; the first N rows are identical for every dataset size. */
export function generateItems(count, seed = 5411) {
  const total = Math.max(0, Math.trunc(Number(count)) || 0);
  const rows = new Array(total);
  for (let i = 0; i < total; i += 1) {
    const rnd = mulberry32(seed + i * 7919);
    const trim = pick(rnd, TRIMS);
    const paint = pick(rnd, PAINTS);
    const wheels = pick(rnd, WHEELS);
    const battery = pick(rnd, BATTERIES);
    const roll = rnd();
    const status = roll < 0.5 ? STATUSES[0] : roll < 0.8 ? STATUSES[1] : STATUSES[2];
    const perf = driveFigures(trim.hp + wheels.hp, battery.kwh);
    rows[i] = {
      id: 'CFG-' + pad(i + 1, 6),
      trim: trim.name,
      paint: paint.name,
      swatch: paint.hex,
      wheels: wheels.name,
      interior: pick(rnd, INTERIORS),
      kwh: battery.kwh,
      hp: perf.hp,
      zeroTo100: perf.zeroTo100,
      range: perf.range,
      price: trim.price + wheels.price + battery.price + Math.round(rnd() * 12) * 2500,
      status: status.id
    };
  }
  return rows;
}

export function formatPrice(price) {
  return '$' + Math.round(Number(price) || 0).toLocaleString('en-US');
}

/** Share of the 2,000 hp ceiling, 0-100, used for the power gauge. */
export function powerShare(hp) {
  const share = (Number(hp) || 0) / MAX_HP * 100;
  return Math.min(100, Math.max(0, Math.round(share * 10) / 10));
}

export function describeItem(item) {
  const status = STATUSES.find((s) => s.id === item.status) || STATUSES[0];
  return {
    title: item.trim + ' in ' + item.paint,
    sub: item.wheels + ' wheels, ' + item.interior + ', ' + item.kwh + ' kWh',
    tag: item.id,
    pill: status.label,
    tone: status.tone,
    value: formatPrice(item.price),
    meta: item.hp.toLocaleString('en-US') + ' hp, 0-100 in ' + item.zeroTo100.toFixed(1) + ' s, ' + item.range + ' km'
  };
}

function makeEl(tag, cls, parent) {
  const el = document.createElement(tag);
  el.className = cls;
  if (parent) parent.appendChild(el);
  return el;
}

export function createRowElement() {
  const row = makeEl('div', 'vs-row');
  row.setAttribute('role', 'option');
  const c = {};
  c.swatch = makeEl('span', 'vs-swatch', row);
  const main = makeEl('span', 'vs-main', row);
  c.title = makeEl('strong', 'vs-title', main);
  c.sub = makeEl('small', 'vs-sub', main);
  c.tag = makeEl('small', 'vs-id', main);
  const gauge = makeEl('span', 'vs-gauge', row);
  gauge.setAttribute('aria-hidden', 'true');
  c.fill = makeEl('i', 'vs-gauge-fill', gauge);
  c.hp = makeEl('b', 'vs-gauge-label', gauge);
  const specs = makeEl('span', 'vs-specs', row);
  c.zero = makeEl('span', 'vs-spec', specs);
  c.range = makeEl('span', 'vs-spec', specs);
  c.value = makeEl('span', 'vs-value', row);
  c.pill = makeEl('span', 'vs-pill', row);
  row.__cells = c;
  return row;
}

export function fillRowElement(row, item) {
  const d = describeItem(item);
  const c = row.__cells;
  c.swatch.style.setProperty('--paint', item.swatch);
  c.title.textContent = d.title;
  c.sub.textContent = d.sub;
  c.tag.textContent = d.tag;
  c.fill.style.width = powerShare(item.hp) + '%';
  c.hp.textContent = item.hp.toLocaleString('en-US') + ' hp';
  c.zero.textContent = item.zeroTo100.toFixed(1) + ' s';
  c.zero.dataset.unit = '0-100';
  c.range.textContent = item.range + ' km';
  c.range.dataset.unit = 'range';
  c.value.textContent = d.value;
  c.pill.textContent = d.pill;
  c.pill.dataset.tone = d.tone;
  row.setAttribute('aria-label', d.tag + ', ' + d.title + ', ' + d.sub + ', ' + d.meta + ', ' + d.value + ', ' + d.pill);
}

/* ------------------------------------------------------------------ */
/* Scroller                                                            */
/* ------------------------------------------------------------------ */

function nowMs() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export class AutomotiveHypercarVirtualScroller {
  constructor(options = {}) {
    this.viewport = options.viewport || null;
    this.rowHeight = options.rowHeight > 0 ? options.rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Number.isInteger(options.overscan) && options.overscan >= 0 ? options.overscan : DEFAULT_OVERSCAN;
    this.viewportHeight = options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.idPrefix = options.idPrefix || 'apex-vs';
    this.onRender = typeof options.onRender === 'function' ? options.onRender : null;
    this.onSelect = typeof options.onSelect === 'function' ? options.onSelect : null;
    this.items = [];
    this.scrollTop = 0;
    this.activeIndex = -1;
    this.selectedIndex = -1;
    this.range = computeVisibleRange({ total: 0 });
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
    vp.classList.add('vs-viewport');
    this.spacer = document.createElement('div');
    this.spacer.className = 'vs-spacer';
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

  /** Replace the dataset; the list returns to the top and the first row becomes active. */
  setItems(items) {
    this.items = Array.isArray(items) ? items : [];
    this.activeIndex = this.items.length ? 0 : -1;
    this.selectedIndex = -1;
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

  /** Re-read the viewport height and the CSS row height (it can change at breakpoints). */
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
    return computeVisibleRange({
      scrollTop,
      viewportHeight: this.viewportHeight,
      rowHeight: this.rowHeight,
      total: this.items.length,
      overscan: this.overscan
    });
  }

  /** Bring the DOM in line with the current scroll position and report telemetry. */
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
    node.id = this.idPrefix + '-opt-' + index;
    node.dataset.index = String(index);
    node.style.transform = 'translate3d(0,' + index * this.rowHeight + 'px,0)';
    node.setAttribute('aria-posinset', String(index + 1));
    node.setAttribute('aria-setsize', String(this.items.length));
    node.setAttribute('aria-selected', index === this.selectedIndex ? 'true' : 'false');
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

  /** Move the active descendant; scrolls just enough to reveal it unless `reveal` is false. */
  setActive(index, { reveal = true } = {}) {
    if (!this.items.length) {
      this.activeIndex = -1;
      return -1;
    }
    const next = clamp(toIndex(index), 0, this.items.length - 1);
    this.markActive(this.activeIndex, false);
    this.activeIndex = next;
    if (reveal) {
      this.setScrollTop(scrollTopToReveal(next, this.viewport ? this.viewport.scrollTop : this.scrollTop, {
        total: this.items.length,
        rowHeight: this.rowHeight,
        viewportHeight: this.viewportHeight
      }));
    }
    this.renderWindow();
    this.markActive(next, true);
    return next;
  }

  /** Scroll so `idx` (0-based, clamped) sits at the top of the list and make it active. */
  scrollToIndex(idx) {
    if (!this.items.length) return -1;
    const target = clamp(toIndex(idx), 0, this.items.length - 1);
    this.markActive(this.activeIndex, false);
    this.activeIndex = target;
    this.setScrollTop(scrollTopForIndex(target, {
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

  select(index) {
    if (index < 0 || index >= this.items.length) return;
    const previous = this.nodes.get(this.selectedIndex);
    if (previous) previous.setAttribute('aria-selected', 'false');
    this.selectedIndex = this.selectedIndex === index ? -1 : index;
    const node = this.nodes.get(index);
    if (node) node.setAttribute('aria-selected', this.selectedIndex === index ? 'true' : 'false');
    if (this.onSelect) this.onSelect(this.selectedIndex, this.items[index]);
  }

  onKeyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter' || event.key === ' ') {
      if (this.activeIndex >= 0) {
        event.preventDefault();
        this.select(this.activeIndex);
      }
      return;
    }
    const pageSize = Math.max(1, this.range.lastVisible - this.range.firstVisible);
    const next = nextIndexForKey(event.key, this.activeIndex, this.items.length, pageSize);
    if (next === null) return;
    event.preventDefault();
    this.setActive(next);
  }

  onClick(event) {
    const row = event.target.closest ? event.target.closest('.vs-row') : null;
    if (!row || !this.viewport.contains(row)) return;
    const index = Number(row.dataset.index);
    this.viewport.focus({ preventScroll: true });
    this.setActive(index);
    this.select(index);
  }
}

/* ------------------------------------------------------------------ */
/* Page wiring (browser only)                                          */
/* ------------------------------------------------------------------ */

function formatInt(value) {
  return Number(value).toLocaleString('en-US');
}

function initPage() {
  const viewport = document.getElementById('vs-viewport');
  if (!viewport) return;
  const $ = (id) => document.getElementById(id);
  const sizeSelect = $('vs-size');
  const jumpForm = $('vs-jump-form');
  const jumpInput = $('vs-jump');
  const status = $('vs-status');
  const out = {
    total: $('vs-stat-total'),
    rendered: $('vs-stat-rendered'),
    pool: $('vs-stat-pool'),
    range: $('vs-stat-range'),
    render: $('vs-stat-render'),
    peak: $('vs-stat-peak'),
    scroll: $('vs-stat-scroll'),
    gen: $('vs-stat-gen')
  };
  let peak = 0;

  const scroller = new AutomotiveHypercarVirtualScroller({
    viewport,
    onRender(stats) {
      peak = Math.max(peak, stats.renderMs);
      out.total.textContent = formatInt(stats.total);
      out.rendered.textContent = formatInt(stats.renderedNodes);
      out.pool.textContent = formatInt(stats.domNodes);
      out.range.textContent = stats.range.count
        ? formatInt(stats.range.start + 1) + ' - ' + formatInt(stats.range.end)
        : 'none';
      out.render.textContent = stats.renderMs.toFixed(2) + ' ms';
      out.peak.textContent = peak.toFixed(2) + ' ms';
      out.scroll.textContent = formatInt(Math.round(stats.scrollTop)) + ' px';
    },
    onSelect(index, item) {
      status.textContent = index < 0
        ? 'Selection cleared.'
        : 'Selected ' + describeItem(item).title + ', ' + ITEM_NOUN + ' ' + formatInt(index + 1) + '.';
    }
  });

  const cache = new Map();
  function load(size) {
    let generated = 0;
    if (!cache.has(size)) {
      const t = nowMs();
      cache.set(size, generateItems(size));
      generated = nowMs() - t;
    }
    out.gen.textContent = generated ? generated.toFixed(1) + ' ms' : 'cached';
    peak = 0;
    jumpInput.max = String(size);
    jumpInput.value = '1';
    jumpInput.removeAttribute('aria-invalid');
    scroller.measure();
    scroller.setItems(cache.get(size));
    status.textContent = formatInt(size) + ' ' + ITEM_NOUN_PLURAL + ' loaded. Only the rows in view are in the document.';
  }

  sizeSelect.addEventListener('change', () => load(Number(sizeSelect.value)));

  jumpForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const total = scroller.total;
    const row = Number(jumpInput.value);
    if (!Number.isInteger(row) || row < 1 || row > total) {
      status.textContent = 'Enter a whole number between 1 and ' + formatInt(total) + '.';
      jumpInput.setAttribute('aria-invalid', 'true');
      return;
    }
    jumpInput.removeAttribute('aria-invalid');
    scroller.scrollToIndex(row - 1);
    viewport.focus({ preventScroll: true });
    status.textContent = 'Jumped to ' + ITEM_NOUN + ' ' + formatInt(row) + ' of ' + formatInt(total) + '.';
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
