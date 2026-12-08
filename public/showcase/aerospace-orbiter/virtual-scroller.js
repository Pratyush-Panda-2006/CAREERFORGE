/* ORBITER-X virtual scroller: a windowed catalogue of tracked orbital objects.
 *
 * The range maths, the deterministic data generator and the AerospaceOrbiterVirtualScroller class
 * work without a real DOM (elements and the row factory are injectable), so they can be tested in Node.
 * Only the visible rows plus an overscan buffer exist as DOM nodes, and those nodes are recycled.
 */

export const DEFAULT_ROW_HEIGHT = 44;
export const DEFAULT_OVERSCAN = 6;
export const MAX_POOL = 64;
export const DATASET_SIZES = Object.freeze([1000, 10000, 50000]);

/** Largest integer count that makes sense for a row total (guards NaN, negatives and fractions). */
export function sanitiseCount(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function totalHeight(count, rowHeight = DEFAULT_ROW_HEIGHT) {
  return sanitiseCount(count) * rowHeight;
}

/** Clamps a scroll offset to the scrollable range of the list. */
export function clampScrollTop(scrollTop, count, viewportHeight, rowHeight = DEFAULT_ROW_HEIGHT) {
  const max = Math.max(0, totalHeight(count, rowHeight) - Math.max(0, viewportHeight));
  const top = Number.isFinite(scrollTop) ? scrollTop : 0;
  return Math.min(max, Math.max(0, top));
}

/**
 * Rows to render for a scroll offset. start is inclusive, end exclusive; firstVisible and lastVisible
 * are the rows actually on screen (lastVisible is -1 for an empty list).
 */
export function visibleRange({ scrollTop, viewportHeight, rowHeight = DEFAULT_ROW_HEIGHT, count, overscan = DEFAULT_OVERSCAN }) {
  const total = sanitiseCount(count);
  if (total === 0 || !(rowHeight > 0)) return { start: 0, end: 0, firstVisible: 0, lastVisible: -1, count: 0 };
  const height = Math.max(0, Number.isFinite(viewportHeight) ? viewportHeight : 0);
  const top = clampScrollTop(scrollTop, total, height, rowHeight);
  const first = Math.min(total - 1, Math.floor(top / rowHeight));
  const last = Math.min(total - 1, Math.max(first, Math.ceil((top + height) / rowHeight) - 1));
  const pad = Math.max(0, Math.floor(overscan));
  return {
    start: Math.max(0, first - pad),
    end: Math.min(total, last + 1 + pad),
    firstVisible: first,
    lastVisible: last,
    count: total
  };
}

/** Scroll offset that brings row idx into view. align: 'start' | 'center' | 'nearest'. */
export function scrollTopForIndex(idx, { scrollTop = 0, viewportHeight, rowHeight = DEFAULT_ROW_HEIGHT, count, align = 'start' }) {
  const total = sanitiseCount(count);
  if (total === 0) return 0;
  const index = Math.min(total - 1, Math.max(0, Math.floor(Number.isFinite(idx) ? idx : 0)));
  const rowTop = index * rowHeight;
  let target = rowTop;
  if (align === 'center') target = rowTop - (viewportHeight - rowHeight) / 2;
  else if (align === 'nearest') {
    if (rowTop < scrollTop) target = rowTop;
    else if (rowTop + rowHeight > scrollTop + viewportHeight) target = rowTop + rowHeight - viewportHeight;
    else target = scrollTop;
  }
  return clampScrollTop(target, total, viewportHeight, rowHeight);
}

/** The new active row for a listbox key, or null when the key is not a navigation key. */
export function keyToIndex(current, key, { count, pageSize = 10 }) {
  const total = sanitiseCount(count);
  if (total === 0) return null;
  const at = Number.isFinite(current) && current >= 0 ? Math.min(total - 1, current) : 0;
  const page = Math.max(1, Math.floor(pageSize));
  switch (key) {
    case 'ArrowDown': return Math.min(total - 1, at + 1);
    case 'ArrowUp': return Math.max(0, at - 1);
    case 'PageDown': return Math.min(total - 1, at + page);
    case 'PageUp': return Math.max(0, at - page);
    case 'Home': return 0;
    case 'End': return total - 1;
    default: return null;
  }
}

/* ---------- deterministic catalogue ---------- */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PREFIX = ['Aurora', 'Helios', 'Kestrel', 'Vanguard', 'Polaris', 'Meridian', 'Ibis', 'Cirrus', 'Talos', 'Nimbus', 'Sable', 'Orion'];
const SUFFIX = ['Relay', 'Scout', 'Array', 'Beacon', 'Survey', 'Link', 'Sentinel', 'Probe'];
const ORBITS = [
  { code: 'LEO', min: 400, max: 1200 },
  { code: 'MEO', min: 8000, max: 20200 },
  { code: 'GEO', min: 35780, max: 35792 },
  { code: 'HEO', min: 1000, max: 39000 }
];
export const STATUSES = ['Nominal', 'Nominal', 'Nominal', 'Standby', 'Drifting', 'Safe mode'];

/** One catalogue entry. The same (index, seed) always gives the same object. */
export function makeItem(index, seed = 2026) {
  const rand = mulberry32((Math.imul(index + 1, 2654435761) ^ seed) >>> 0);
  const orbit = ORBITS[Math.floor(rand() * ORBITS.length)];
  return {
    id: `OBJ-${String(index + 1).padStart(5, '0')}`,
    name: `${PREFIX[Math.floor(rand() * PREFIX.length)]} ${SUFFIX[Math.floor(rand() * SUFFIX.length)]} ${1 + Math.floor(rand() * 99)}`,
    orbit: orbit.code,
    altitudeKm: Math.round(orbit.min + rand() * (orbit.max - orbit.min)),
    status: STATUSES[Math.floor(rand() * STATUSES.length)]
  };
}

export function generateItems(count, seed = 2026) {
  const total = sanitiseCount(count);
  const items = new Array(total);
  for (let i = 0; i < total; i += 1) items[i] = makeItem(i, seed);
  return items;
}

/* ---------- the scroller ---------- */

export class AerospaceOrbiterVirtualScroller {
  constructor({
    viewport = null, content = null, items = [], rowHeight = DEFAULT_ROW_HEIGHT, overscan = DEFAULT_OVERSCAN,
    createRow = null, bindRow = null, onRender = null, onActive = null, schedule = null
  } = {}) {
    this.viewport = viewport;
    this.content = content ?? viewport;
    this.rowHeight = rowHeight > 0 ? rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Math.max(0, Math.floor(overscan));
    this.createRow = createRow ?? (() => globalThis.document.createElement('div'));
    this.bindRow = bindRow ?? ((node, item, idx) => { node.textContent = String(item?.name ?? item ?? idx); });
    this.onRender = onRender;
    this.onActive = onActive;
    this.schedule = schedule ?? ((fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16)));
    this.items = [];
    this.active = new Map();
    this.free = [];
    this.detached = new WeakSet();
    this.activeIndex = -1;
    this.range = visibleRange({ scrollTop: 0, viewportHeight: 0, rowHeight: this.rowHeight, count: 0, overscan: this.overscan });
    this.stats = { renders: 0, created: 0, reused: 0, rendered: 0 };
    this.frame = 0;
    this.cleanups = [];
    this.setItems(items);
  }

  get count() { return this.items.length; }

  get viewportHeight() { return this.viewport?.clientHeight ?? 0; }

  get scrollTop() { return this.viewport?.scrollTop ?? 0; }

  get totalHeight() { return totalHeight(this.count, this.rowHeight); }

  /** Replaces the dataset. Rows are rebound from the top and the active row is reset. */
  setItems(items) {
    this.items = Array.isArray(items) ? items : [];
    this.activeIndex = -1;
    if (this.content?.style) this.content.style.height = `${this.totalHeight}px`;
    if (this.viewport && this.viewport.scrollTop) this.viewport.scrollTop = 0;
    for (const node of this.active.values()) this.free.push(node);
    this.active.clear();
    return this.renderWindow(0);
  }

  calculateVisibleRange(scrollTop = this.scrollTop) {
    return visibleRange({ scrollTop, viewportHeight: this.viewportHeight, rowHeight: this.rowHeight, count: this.count, overscan: this.overscan });
  }

  /** Renders exactly the rows in range, recycling nodes that scrolled out of it. */
  renderWindow(scrollTop = this.scrollTop) {
    const range = this.calculateVisibleRange(scrollTop);
    this.range = range;
    let created = 0;
    let reused = 0;
    for (const [idx, node] of this.active) {
      if (idx < range.start || idx >= range.end) { this.active.delete(idx); this.free.push(node); }
    }
    for (let idx = range.start; idx < range.end; idx += 1) {
      let node = this.active.get(idx);
      if (!node) {
        node = this.free.pop();
        if (node) {
          reused += 1;
          if (this.detached.has(node)) { this.detached.delete(node); this.content?.append?.(node); }
        } else { node = this.createRow(); created += 1; this.content?.append?.(node); }
        this.active.set(idx, node);
        this.place(node, idx);
      }
    }
    // Spare nodes leave the DOM so the live count stays small, but stay pooled for the next scroll.
    for (const node of this.free) {
      if (!this.detached.has(node)) { node.remove?.(); this.detached.add(node); }
    }
    if (this.free.length > MAX_POOL) this.free.length = MAX_POOL;
    this.stats = { renders: this.stats.renders + 1, created: this.stats.created + created, reused: this.stats.reused + reused, rendered: this.active.size };
    if (typeof this.onRender === 'function') this.onRender({ range, stats: this.stats });
    return range;
  }

  place(node, idx) {
    if (node.style) node.style.transform = `translateY(${idx * this.rowHeight}px)`;
    if (node.style) node.style.height = `${this.rowHeight}px`;
    node.dataset ??= {};
    node.dataset.index = String(idx);
    node.setAttribute?.('aria-posinset', String(idx + 1));
    node.setAttribute?.('aria-setsize', String(this.count));
    node.setAttribute?.('aria-selected', String(idx === this.activeIndex));
    node.id = `orbiter-row-${idx}`;
    this.bindRow(node, this.items[idx], idx);
  }

  /** Scrolls row idx into view (clamped to the dataset) and renders synchronously. */
  scrollToIndex(idx, { align = 'start' } = {}) {
    if (this.count === 0) return { ok: false, index: -1, scrollTop: 0 };
    const index = Math.min(this.count - 1, Math.max(0, Math.floor(Number.isFinite(idx) ? idx : 0)));
    const top = scrollTopForIndex(index, { scrollTop: this.scrollTop, viewportHeight: this.viewportHeight, rowHeight: this.rowHeight, count: this.count, align });
    if (this.viewport) this.viewport.scrollTop = top;
    this.renderWindow(top);
    return { ok: true, index, scrollTop: top };
  }

  setActive(idx, { reveal = true } = {}) {
    if (this.count === 0) return -1;
    const index = Math.min(this.count - 1, Math.max(0, Math.floor(Number.isFinite(idx) ? idx : 0)));
    const previous = this.activeIndex;
    this.activeIndex = index;
    if (reveal) this.scrollToIndex(index, { align: 'nearest' });
    for (const [at, node] of this.active) node.setAttribute?.('aria-selected', String(at === index));
    if (previous !== index && typeof this.onActive === 'function') this.onActive(index, this.items[index]);
    return index;
  }

  /** Applies a listbox key. Returns true when the key was handled. */
  handleKey(key) {
    const pageSize = Math.max(1, Math.floor(this.viewportHeight / this.rowHeight) - 1);
    const next = keyToIndex(this.activeIndex < 0 ? this.range.firstVisible : this.activeIndex, key, { count: this.count, pageSize });
    if (next === null) return false;
    this.setActive(next);
    return true;
  }

  /** Listens for scroll (one render per animation frame) and keys. Returns an unbind function. */
  bind() {
    const view = this.viewport;
    if (!view?.addEventListener) return () => {};
    const onScroll = () => {
      if (this.frame) return;
      this.frame = this.schedule(() => { this.frame = 0; this.renderWindow(); });
    };
    const onKey = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (this.handleKey(event.key)) event.preventDefault();
    };
    view.addEventListener('scroll', onScroll, { passive: true });
    view.addEventListener('keydown', onKey);
    const off = () => {
      view.removeEventListener('scroll', onScroll);
      view.removeEventListener('keydown', onKey);
    };
    this.cleanups.push(off);
    return off;
  }

  destroy() {
    for (const off of this.cleanups.splice(0)) off();
    if (this.frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame);
    this.frame = 0;
    for (const node of this.active.values()) node.remove?.();
    this.active.clear();
    this.free.length = 0;
  }
}

/* ---------- page wiring (browser only) ---------- */

function startPage() {
  const $ = (id) => document.getElementById(id);
  const viewport = $('vsViewport');
  const content = $('vsContent');
  const fmt = new Intl.NumberFormat('en-US');
  let count = Number($('vsSize').value);

  const createRow = () => {
    const row = document.createElement('div');
    row.className = 'vs-row';
    row.setAttribute('role', 'option');
    for (const cls of ['vs-n', 'vs-id', 'vs-name', 'vs-orbit', 'vs-alt', 'vs-status']) {
      const cell = document.createElement('span');
      cell.className = cls;
      row.append(cell);
    }
    row.addEventListener('click', () => scroller.setActive(Number(row.dataset.index), { reveal: false }));
    return row;
  };
  const bindRow = (node, item, idx) => {
    const cells = node.children;
    cells[0].textContent = fmt.format(idx + 1);
    cells[1].textContent = item.id;
    cells[2].textContent = item.name;
    cells[3].textContent = item.orbit;
    cells[4].textContent = `${fmt.format(item.altitudeKm)} km`;
    cells[5].textContent = item.status;
    cells[5].dataset.status = item.status.replace(' ', '-').toLowerCase();
  };
  const paintTelemetry = ({ range, stats }) => {
    $('vsRendered').textContent = fmt.format(viewport.querySelectorAll('.vs-row').length);
    $('vsTotal').textContent = fmt.format(range.count);
    $('vsRange').textContent = range.count ? `${fmt.format(range.firstVisible + 1)} to ${fmt.format(range.lastVisible + 1)}` : 'none';
    $('vsRecycled').textContent = fmt.format(stats.reused);
    $('vsCreated').textContent = fmt.format(stats.created);
  };
  const scroller = new AerospaceOrbiterVirtualScroller({
    viewport, content, createRow, bindRow, onRender: paintTelemetry,
    onActive: (idx, item) => {
      viewport.setAttribute('aria-activedescendant', `orbiter-row-${idx}`);
      $('vsDetail').textContent = `Row ${fmt.format(idx + 1)} of ${fmt.format(scroller.count)}: ${item.name}, ${item.orbit} at ${fmt.format(item.altitudeKm)} km, ${item.status}.`;
    }
  });
  const load = (size) => {
    count = size;
    const started = performance.now();
    scroller.setItems(generateItems(size));
    viewport.removeAttribute('aria-activedescendant');
    $('vsBuild').textContent = `${fmt.format(size)} objects generated in ${Math.max(1, Math.round(performance.now() - started))} ms`;
    $('vsJump').max = String(size);
    $('vsDetail').textContent = 'Select a row, or use the arrow keys, Page Up, Page Down, Home and End.';
  };
  scroller.bind();
  $('vsSize').addEventListener('change', (event) => load(Number(event.target.value)));
  $('vsJumpForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const raw = Number($('vsJump').value);
    if (!Number.isFinite(raw) || raw < 1) { $('vsJumpNote').textContent = 'Enter a row number from 1 upwards.'; return; }
    const result = scroller.scrollToIndex(raw - 1, { align: 'center' });
    scroller.setActive(result.index, { reveal: false });
    $('vsJumpNote').textContent = `Jumped to row ${fmt.format(result.index + 1)}${raw - 1 > result.index ? ` (the last row, ${fmt.format(scroller.count)})` : ''}.`;
  });
  window.addEventListener('pagehide', () => scroller.destroy());
  load(count);
}

if (typeof document !== 'undefined' && document.getElementById('vsViewport')) startPage();
