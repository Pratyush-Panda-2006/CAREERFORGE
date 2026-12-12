/**
 * VitalityAI - Windowed virtual list scroller
 * Issue #5346 - NSoC '26 Level 2 feature
 *
 * Renders very large lists (50,000+ rows) by keeping only the rows inside the
 * viewport, plus a small overscan buffer, in the DOM. Row nodes are recycled as
 * the user scrolls. The range maths are exported as pure functions so they can
 * be unit tested with `node --test` without a DOM.
 */

export const DEFAULT_OVERSCAN = 6;
export const DEFAULT_ROW_HEIGHT = 64;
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
/* VitalityAI dataset                                                   */
/* ------------------------------------------------------------------ */

const ACTIVITIES = [
  { kind: 'Running', short: 'RN', names: ['Easy run', 'Tempo run', 'Interval run', 'Long run', 'Hill repeats'], kcalPerMin: [9, 14], hr: [138, 178], minutes: [20, 95] },
  { kind: 'Cycling', short: 'CY', names: ['Commute ride', 'Endurance ride', 'Spin class', 'Climb session'], kcalPerMin: [7, 12], hr: [120, 165], minutes: [25, 150] },
  { kind: 'Strength', short: 'ST', names: ['Upper body', 'Lower body', 'Full body', 'Core and mobility', 'Push day'], kcalPerMin: [4, 8], hr: [95, 135], minutes: [30, 80] },
  { kind: 'Yoga', short: 'YG', names: ['Morning flow', 'Restorative yoga', 'Power yoga', 'Yin session'], kcalPerMin: [2, 5], hr: [72, 105], minutes: [20, 75] },
  { kind: 'Swimming', short: 'SW', names: ['Lap swim', 'Technique drills', 'Open water swim'], kcalPerMin: [7, 11], hr: [118, 155], minutes: [25, 70] },
  { kind: 'HIIT', short: 'HI', names: ['Tabata block', 'Circuit training', 'Sprint intervals'], kcalPerMin: [10, 16], hr: [150, 186], minutes: [15, 40] },
  { kind: 'Walking', short: 'WK', names: ['Lunch walk', 'Evening stroll', 'Trail walk'], kcalPerMin: [3, 6], hr: [88, 120], minutes: [20, 110] },
  { kind: 'Rowing', short: 'RW', names: ['Steady row', '2k pieces', 'Pyramid row'], kcalPerMin: [8, 13], hr: [128, 170], minutes: [20, 60] }
];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LOG_EPOCH = Date.UTC(2026, 11, 8, 18, 0, 0);
export const MAX_HEART_RATE = 190;

function between(rnd, [lo, hi]) {
  return Math.round(lo + rnd() * (hi - lo));
}

/** Heart-rate zone 1 to 5 from an average heart rate (zone 1 below 60 percent of max). */
export function heartRateZone(avgHr, maxHr = MAX_HEART_RATE) {
  const percent = ((Number(avgHr) || 0) * 100) / (Number(maxHr) || MAX_HEART_RATE);
  return Math.min(5, Math.max(1, Math.floor((percent - 50) / 10 + 1e-9) + 1));
}

/** 'Mon 08 Dec, 17:42' in UTC. */
export function formatSessionDate(timestamp) {
  const d = new Date(timestamp);
  return DAYS[d.getUTCDay()] + ' ' + String(d.getUTCDate()).padStart(2, '0') + ' ' + MONTHS[d.getUTCMonth()] + ', ' +
    String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
}

/** 95 -> '1 h 35 min', 45 -> '45 min', 60 -> '1 h'. */
export function formatDuration(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return r + ' min';
  return r === 0 ? h + ' h' : h + ' h ' + r + ' min';
}

/** Deterministic workout history, newest first; the first N rows are identical for every dataset size. */
export function generateWorkouts(count, seed = 5346) {
  const total = Math.max(0, Math.trunc(Number(count)) || 0);
  const rows = new Array(total);
  for (let i = 0; i < total; i += 1) {
    const rnd = mulberry32(seed + i * 5003);
    const kind = pick(rnd, ACTIVITIES);
    const minutes = between(rnd, kind.minutes);
    const avgHr = between(rnd, kind.hr);
    rows[i] = {
      id: 'VH-' + String(i + 1).padStart(6, '0'),
      startedAt: LOG_EPOCH - i * 330 * 60000 - Math.floor(rnd() * 90) * 60000,
      kind: kind.kind,
      short: kind.short,
      name: pick(rnd, kind.names),
      minutes,
      avgHr,
      calories: Math.round(minutes * between(rnd, kind.kcalPerMin))
    };
  }
  return rows;
}

export function describeItem(item) {
  const zone = heartRateZone(item.avgHr);
  const when = formatSessionDate(item.startedAt);
  const duration = formatDuration(item.minutes);
  return {
    title: item.name,
    sub: when + ' · ' + item.kind,
    kind: item.kind,
    short: item.short,
    duration,
    zone,
    zoneText: 'Zone ' + zone + ' · ' + item.avgHr + ' bpm',
    value: item.calories.toLocaleString('en-US'),
    label: item.name + ', ' + item.kind + ', ' + when + ' UTC, ' + duration + ', heart rate zone ' + zone + ' at ' + item.avgHr + ' beats per minute, ' + item.calories + ' kilocalories'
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
  c.badge = add(row, 'span', 'vs-badge');
  const main = add(row, 'span', 'vs-main');
  c.title = add(main, 'strong', 'vs-title');
  c.sub = add(main, 'small', 'vs-sub');
  c.duration = add(row, 'span', 'vs-duration');
  const zone = add(row, 'span', 'vs-zone');
  const meter = add(zone, 'span', 'vs-meter');
  c.pips = [1, 2, 3, 4, 5].map(() => add(meter, 'i', 'vs-pip'));
  c.zoneText = add(zone, 'span', 'vs-zone-text');
  c.energy = add(row, 'span', 'vs-energy');
  c.unit = add(c.energy, 'small', 'vs-unit');
  c.unit.textContent = 'kcal';
  c.energyValue = document.createTextNode('');
  c.energy.insertBefore(c.energyValue, c.unit);
  row.__cells = c;
  return row;
}

function fillRowElement(row, item) {
  const d = describeItem(item);
  const c = row.__cells;
  c.badge.textContent = d.short;
  c.badge.dataset.kind = d.kind;
  c.title.textContent = d.title;
  c.sub.textContent = d.sub;
  c.duration.textContent = d.duration;
  c.pips.forEach((pip, k) => pip.classList.toggle('on', k < d.zone));
  c.zoneText.textContent = d.zoneText;
  c.energyValue.nodeValue = d.value;
  row.setAttribute('aria-label', d.label);
}

/* ------------------------------------------------------------------ */
/* Scroller                                                            */
/* ------------------------------------------------------------------ */

export class HealthVitalityVirtualScroller {
  constructor(options = {}) {
    this.viewport = options.viewport || null;
    this.rowHeight = options.rowHeight > 0 ? options.rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Number.isInteger(options.overscan) && options.overscan >= 0 ? options.overscan : DEFAULT_OVERSCAN;
    this.viewportHeight = options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.idPrefix = options.idPrefix || 'vitality-log';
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

  const scroller = new HealthVitalityVirtualScroller({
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
      cache.set(size, generateWorkouts(size));
      generated = nowMs() - t;
    }
    out.gen.textContent = generated ? generated.toFixed(1) + ' ms' : 'cached';
    peak = 0;
    jumpInput.max = String(size);
    jumpInput.value = '1';
    scroller.measure();
    scroller.setItems(cache.get(size));
    status.textContent = formatInt(size) + ' workout logs loaded. Only the rows in view are in the document.';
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
