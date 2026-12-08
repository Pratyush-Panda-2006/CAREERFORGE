/**
 * Vanguard Luxe Estates - Windowed virtual list scroller
 * Issue #5310 - NSoC '26 Level 2 feature
 *
 * Renders very large lists (50,000+ rows) by keeping only the rows inside the
 * viewport, plus a small overscan buffer, in the DOM. Row nodes are recycled as
 * the user scrolls. The range maths are exported as pure functions so they can
 * be unit tested with `node --test` without a DOM.
 */

export const DEFAULT_OVERSCAN = 6;
export const DEFAULT_ROW_HEIGHT = 96;
export const DATASET_SIZES = [1000, 10000, 50000];
const MAX_SPARE_NODES = 8;

/* ------------------------------------------------------------------ */
/* Pure helpers                                                        */
/* ------------------------------------------------------------------ */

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
 * Visible window for a scroll offset. `start` is inclusive and `end` exclusive,
 * both already widened by `overscan` rows and clamped to the list.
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

/** Scroll offset that puts `index` at the top of the viewport (clamped). */
export function scrollTopForIndex(index, { total = 0, rowHeight = DEFAULT_ROW_HEIGHT, viewportHeight = 0 } = {}) {
  if (!(total > 0)) return 0;
  const i = clamp(toIndex(index), 0, total - 1);
  return clamp(i * rowHeight, 0, maxScrollTop(total, rowHeight, viewportHeight));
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

/** Keyboard navigation: returns the new active index or null if the key is not handled. */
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

/* ------------------------------------------------------------------ */
/* Vanguard Luxe Estates dataset                                                   */
/* ------------------------------------------------------------------ */

const STREETS = ['Aurelian Way', 'Marlowe Terrace', 'Harbour Crest', 'Belvedere Row', 'Silverpine Drive', 'Cobalt Lane', 'Regent Gardens', 'Kingfisher Quay', 'Ashgrove Close', 'Solano Heights', 'Olympia Court', 'Vesper Hill'];
const DISTRICTS = [
  { name: 'Skyline Quarter', city: 'Manhattan, NY', hue: 215 },
  { name: 'Coral Ridge', city: 'Miami, FL', hue: 175 },
  { name: 'Mulholland', city: 'Los Angeles, CA', hue: 28 },
  { name: 'Lakeshore', city: 'Chicago, IL', hue: 200 },
  { name: 'Old Harbour', city: 'Boston, MA', hue: 12 },
  { name: 'Pacific Heights', city: 'San Francisco, CA', hue: 260 },
  { name: 'Cherry Creek', city: 'Denver, CO', hue: 95 }
];
const HOME_TYPES = [
  { type: 'Penthouse', beds: [2, 5], baths: [2, 6], sqft: [2200, 6800], price: [2.4, 24] },
  { type: 'Villa', beds: [4, 9], baths: [4, 11], sqft: [5200, 14000], price: [4.8, 42] },
  { type: 'Townhouse', beds: [3, 5], baths: [3, 6], sqft: [2400, 4800], price: [1.9, 9.5] },
  { type: 'Estate', beds: [6, 12], baths: [7, 14], sqft: [9000, 26000], price: [9, 78] },
  { type: 'Loft', beds: [1, 3], baths: [1, 3], sqft: [1400, 3600], price: [1.2, 6.4] }
];
const LISTING_STATUS = [
  { label: 'Active', tone: 'good', weight: 52 },
  { label: 'New', tone: 'info', weight: 16 },
  { label: 'Under offer', tone: 'warn', weight: 20 },
  { label: 'Sold', tone: 'bad', weight: 12 }
];

function between(rnd, [lo, hi]) {
  return lo + Math.floor(rnd() * (hi - lo + 1));
}

function pickStatus(rnd) {
  let roll = rnd() * 100;
  for (const s of LISTING_STATUS) {
    roll -= s.weight;
    if (roll < 0) return s;
  }
  return LISTING_STATUS[0];
}

/** Compact price: $1.25M, $18.4M, never scientific notation. */
export function formatPrice(dollars) {
  const value = Math.max(0, Number(dollars) || 0);
  if (value >= 1e6) return '$' + (Math.round(value / 1e4) / 100).toFixed(2).replace(/\.?0+$/, '') + 'M';
  return '$' + Math.round(value / 1000) + 'K';
}

/** Deterministic listing rows; the first N rows are identical for every dataset size. */
export function generateListings(count, seed = 5310) {
  const total = Math.max(0, Math.trunc(Number(count)) || 0);
  const rows = new Array(total);
  for (let i = 0; i < total; i += 1) {
    const rnd = mulberry32(seed + i * 4001);
    const home = pick(rnd, HOME_TYPES);
    const district = pick(rnd, DISTRICTS);
    const status = pickStatus(rnd);
    rows[i] = {
      id: 'VG-' + String(i + 1).padStart(6, '0'),
      number: 10 + Math.floor(rnd() * 980),
      street: pick(rnd, STREETS),
      district: district.name,
      city: district.city,
      hue: district.hue + Math.floor(rnd() * 24),
      type: home.type,
      beds: between(rnd, home.beds),
      baths: between(rnd, home.baths),
      sqft: Math.round(between(rnd, home.sqft) / 10) * 10,
      price: Math.round((home.price[0] + rnd() * (home.price[1] - home.price[0])) * 20) * 50000,
      status: status.label,
      tone: status.tone
    };
  }
  return rows;
}

export function describeItem(item) {
  const title = item.number + ' ' + item.street;
  const sub = item.district + ', ' + item.city;
  const layout = item.beds + ' bd · ' + item.baths + ' ba · ' + item.sqft.toLocaleString('en-US') + ' sq ft';
  const value = formatPrice(item.price);
  return {
    title,
    sub,
    ref: item.id,
    type: item.type,
    beds: String(item.beds),
    baths: String(item.baths),
    sqft: item.sqft.toLocaleString('en-US'),
    status: item.status,
    tone: item.tone,
    value,
    label: item.type + ' at ' + title + ', ' + sub + ', ' + layout + ', ' + item.status + ', ' + value
  };
}

/* ------------------------------------------------------------------ */
/* Row DOM (built once per pooled node, refilled on recycle)           */
/* ------------------------------------------------------------------ */

function nowMs() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function createRowElement() {
  const row = document.createElement('div');
  row.className = 'vs-row';
  row.setAttribute('role', 'option');
  const add = (parent, tag, cls) => {
    const el = document.createElement(tag);
    el.className = cls;
    parent.appendChild(el);
    return el;
  };
  const c = {};
  c.thumb = add(row, 'span', 'vs-thumb');
  c.type = add(c.thumb, 'b', 'vs-type');
  const main = add(row, 'span', 'vs-main');
  c.ref = add(main, 'span', 'vs-ref');
  c.title = add(main, 'strong', 'vs-title');
  c.sub = add(main, 'small', 'vs-sub');
  const specs = add(row, 'dl', 'vs-specs');
  const spec = (name) => {
    const box = add(specs, 'div', 'vs-spec');
    add(box, 'dt', 'vs-spec-name').textContent = name;
    return add(box, 'dd', 'vs-spec-value');
  };
  c.beds = spec('Beds');
  c.baths = spec('Baths');
  c.sqft = spec('Sq ft');
  const status = add(row, 'span', 'vs-state');
  c.badge = add(status, 'span', 'vs-badge');
  c.price = add(row, 'span', 'vs-price');
  row.__cells = c;
  return row;
}

function fillRowElement(row, item) {
  const d = describeItem(item);
  const c = row.__cells;
  c.thumb.style.setProperty('--hue', String(item.hue));
  c.type.textContent = d.type;
  c.ref.textContent = d.ref;
  c.title.textContent = d.title;
  c.sub.textContent = d.sub;
  c.beds.textContent = d.beds;
  c.baths.textContent = d.baths;
  c.sqft.textContent = d.sqft;
  c.badge.textContent = d.status;
  c.badge.dataset.tone = d.tone;
  c.price.textContent = d.value;
  row.setAttribute('aria-label', d.label);
}

/* ------------------------------------------------------------------ */
/* Scroller                                                            */
/* ------------------------------------------------------------------ */

export class RealEstateLuxeVirtualScroller {
  constructor(options = {}) {
    this.viewport = options.viewport || null;
    this.rowHeight = options.rowHeight > 0 ? options.rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Number.isInteger(options.overscan) && options.overscan >= 0 ? options.overscan : DEFAULT_OVERSCAN;
    this.viewportHeight = options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.idPrefix = options.idPrefix || 'vanguard-listing';
    this.onRender = typeof options.onRender === 'function' ? options.onRender : null;
    this.onSelect = typeof options.onSelect === 'function' ? options.onSelect : null;
    this.items = [];
    this.scrollTop = 0;
    this.activeIndex = -1;
    this.selectedIndex = -1;
    this.range = computeVisibleRange({ total: 0 });
    this.nodes = new Map();
    this.spare = [];
    this.layoutDirty = true;
    this.frame = 0;
    this.spacer = null;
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
      keydown: (event) => this.onKeyDown(event),
      click: (event) => this.onClick(event)
    };
    vp.addEventListener('scroll', this.handlers.scroll, { passive: true });
    vp.addEventListener('keydown', this.handlers.keydown);
    vp.addEventListener('click', this.handlers.click);
  }

  destroy() {
    if (!this.viewport || !this.handlers) return;
    this.viewport.removeEventListener('scroll', this.handlers.scroll);
    this.viewport.removeEventListener('keydown', this.handlers.keydown);
    this.viewport.removeEventListener('click', this.handlers.click);
    if (this.frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.handlers = null;
  }

  get total() {
    return this.items.length;
  }

  setItems(items) {
    this.items = Array.isArray(items) ? items : [];
    this.activeIndex = this.items.length ? 0 : -1;
    this.selectedIndex = -1;
    this.scrollTop = 0;
    for (const node of this.nodes.values()) this.release(node);
    this.nodes.clear();
    this.layoutDirty = true;
    if (this.viewport) {
      this.updateSpacer();
      this.viewport.scrollTop = 0;
    }
    return this.renderWindow();
  }

  updateSpacer() {
    if (this.spacer) this.spacer.style.height = this.items.length * this.rowHeight + 'px';
  }

  /** Re-read viewport height and the CSS row height (it changes at the mobile breakpoint). */
  measure() {
    if (!this.viewport) return this.renderWindow();
    const anchor = this.range.firstVisible;
    this.viewportHeight = this.viewport.clientHeight;
    const cssHeight = parseFloat(getComputedStyle(this.viewport).getPropertyValue('--row-h'));
    if (cssHeight > 0 && cssHeight !== this.rowHeight) {
      this.rowHeight = cssHeight;
      this.layoutDirty = true;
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
      if (!node || this.layoutDirty) {
        if (!node) {
          node = this.acquire();
          this.nodes.set(i, node);
        }
        this.bind(node, i);
      }
    }
    this.layoutDirty = false;
    this.syncActiveDescendant();
  }

  acquire() {
    let node = this.spare.pop();
    if (node) {
      node.hidden = false;
    } else {
      node = createRowElement();
      this.spacer.appendChild(node);
    }
    return node;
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
    const next = clamp(value, 0, limit);
    this.scrollTop = next;
    if (this.viewport) this.viewport.scrollTop = next;
  }

  markActive(index, on) {
    const node = this.nodes.get(index);
    if (node) node.classList.toggle('is-active', on);
  }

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

  /** Scroll so `idx` (0-based, clamped) is the first visible row and make it active. */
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

  const scroller = new RealEstateLuxeVirtualScroller({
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
        : 'Selected ' + describeItem(item).title + ', row ' + formatInt(scroller.selectedIndex + 1) + '.';
    }
  });

  const cache = new Map();
  function load(size) {
    let generated = 0;
    if (!cache.has(size)) {
      const t = nowMs();
      cache.set(size, generateListings(size));
      generated = nowMs() - t;
    }
    out.gen.textContent = generated ? generated.toFixed(1) + ' ms' : 'cached';
    peak = 0;
    jumpInput.max = String(size);
    jumpInput.value = '1';
    scroller.measure();
    scroller.setItems(cache.get(size));
    status.textContent = formatInt(size) + ' property listings loaded. Only the rows in view are in the document.';
  }

  sizeSelect.addEventListener('change', () => load(Number(sizeSelect.value)));

  jumpForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const total = scroller.total;
    const row = Number(jumpInput.value);
    if (!Number.isInteger(row) || row < 1 || row > total) {
      status.textContent = 'Enter a whole row number between 1 and ' + formatInt(total) + '.';
      jumpInput.setAttribute('aria-invalid', 'true');
      return;
    }
    jumpInput.removeAttribute('aria-invalid');
    scroller.scrollToIndex(row - 1);
    viewport.focus({ preventScroll: true });
    status.textContent = 'Jumped to row ' + formatInt(row) + ' of ' + formatInt(total) + '.';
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
