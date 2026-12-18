/* Agritech Precision Farming - windowed virtual list scroller (field sensor readings).
 * Pure range math + a DOM-recycling class. The engine has no hard DOM
 * dependency: rows are created and bound through callbacks, so the same
 * code runs under `node --test`. */

export const DATASET_SIZES = Object.freeze([1000, 10000, 50000]);
export const DEFAULT_ROW_HEIGHT = 60;
export const DEFAULT_OVERSCAN = 7;

/** Clamp an index into [0, count - 1]; -1 for an empty list. */
export function clampIndex(idx, count) {
  if (!(count > 0)) return -1;
  const n = Math.trunc(Number(idx));
  if (Number.isNaN(n)) return 0;
  return Math.min(count - 1, Math.max(0, n));
}

/**
 * Visible window for a scroll position.
 * first/last are the rows actually on screen, start/end (end exclusive)
 * include the overscan buffer.
 */
export function computeWindow({ count, rowHeight, viewportHeight, scrollTop, overscan = DEFAULT_OVERSCAN }) {
  const total = Math.max(0, count | 0) * rowHeight;
  if (!(count > 0) || !(rowHeight > 0)) {
    return { start: 0, end: 0, first: 0, last: -1, totalHeight: 0, offsetTop: 0 };
  }
  const maxScroll = Math.max(0, total - Math.max(0, viewportHeight));
  const top = Math.min(maxScroll, Math.max(0, Number(scrollTop) || 0));
  const first = Math.min(count - 1, Math.floor(top / rowHeight));
  const last = Math.min(count - 1, Math.max(first, Math.ceil((top + Math.max(0, viewportHeight)) / rowHeight) - 1));
  const pad = Math.max(0, overscan | 0);
  const start = Math.max(0, first - pad);
  const end = Math.min(count, last + 1 + pad);
  return { start, end, first, last, totalHeight: total, offsetTop: start * rowHeight };
}

/** scrollTop that brings `idx` into view (align: 'start' | 'center' | 'nearest'). */
export function scrollTopForIndex(idx, { count, rowHeight, viewportHeight, currentTop = 0, align = 'start' }) {
  const i = clampIndex(idx, count);
  if (i < 0) return 0;
  const maxScroll = Math.max(0, count * rowHeight - viewportHeight);
  const rowTop = i * rowHeight;
  let target = rowTop;
  if (align === 'center') target = rowTop - (viewportHeight - rowHeight) / 2;
  if (align === 'nearest') {
    if (rowTop < currentTop) target = rowTop;
    else if (rowTop + rowHeight > currentTop + viewportHeight) target = rowTop + rowHeight - viewportHeight;
    else target = currentTop;
  }
  return Math.min(maxScroll, Math.max(0, target));
}

/** Index reached from `current` by a keyboard key; null when the key is not handled. */
export function nextIndexForKey(key, current, count, pageSize) {
  if (!(count > 0)) return null;
  const cur = current < 0 ? 0 : current;
  const page = Math.max(1, pageSize | 0);
  switch (key) {
    case 'ArrowDown': return Math.min(count - 1, cur + 1);
    case 'ArrowUp': return Math.max(0, cur - 1);
    case 'PageDown': return Math.min(count - 1, cur + page);
    case 'PageUp': return Math.max(0, cur - page);
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

/* ---------- dataset ---------- */

function lcg(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const CROPS = ['Maize', 'Winter wheat', 'Soybean', 'Rice paddy', 'Cotton', 'Sugarcane', 'Tomato', 'Barley'];
const BLOCKS = ['A', 'B', 'C', 'D', 'E', 'F'];

/** Field-sensor health from a reading; shared by the generator and the live-update demo. */
export function classifyReading({ moisture, ph, battery }) {
  if (battery < 15 || ph < 5.3 || ph > 7.9) return 'alert';
  if (moisture < 25) return 'dry';
  if (moisture > 75) return 'wet';
  return 'ok';
}

/** Deterministic soil-sensor rows (one reading per sensor) for tests and screenshots. */
export function generateSensors(count, seed = 303) {
  const rand = lcg(seed * 977 + count);
  const rows = new Array(count);
  for (let i = 0; i < count; i++) {
    const moisture = Math.round((8 + rand() * 80) * 10) / 10;
    const ph = rand() < 0.03 ? 8.3 : Math.round((5.5 + rand() * 2.3) * 10) / 10;
    const battery = 10 + Math.floor(rand() * 91);
    const crop = CROPS[Math.floor(rand() * CROPS.length)];
    rows[i] = {
      id: i,
      sensor: `SN-${String(i + 1).padStart(5, '0')}`,
      plot: `Block ${BLOCKS[Math.floor(rand() * BLOCKS.length)]}-${String(1 + Math.floor(rand() * 40)).padStart(2, '0')}`,
      crop,
      moisture,
      temp: Math.round((9 + rand() * 24) * 10) / 10,
      ph,
      battery,
      minutesAgo: Math.floor(rand() * 90),
      status: classifyReading({ moisture, ph, battery })
    };
  }
  return rows;
}

/* ---------- engine ---------- */

export class AgritechPrecisionFarmingVirtualScroller {
  /**
   * @param {object} opts
   * @param {object} [opts.viewport]   scrollable element (null for headless use)
   * @param {object} [opts.content]    absolutely positioned layer rows live in
   * @param {object} [opts.spacer]     element that carries the total height
   * @param {function} opts.createRow  () => element
   * @param {function} opts.bindRow    (element, item, index) => void
   */
  constructor(opts = {}) {
    this.viewport = opts.viewport || null;
    this.content = opts.content || null;
    this.spacer = opts.spacer || null;
    this.createRow = opts.createRow || (() => ({ style: {}, setAttribute() {} }));
    this.bindRow = opts.bindRow || (() => {});
    this.onRender = opts.onRender || (() => {});
    this.rowHeight = opts.rowHeight || DEFAULT_ROW_HEIGHT;
    this.overscan = opts.overscan == null ? DEFAULT_OVERSCAN : opts.overscan;
    this.viewportHeight = opts.viewportHeight || 480;
    this.items = [];
    this.scrollTop = 0;
    this.activeIndex = -1;
    this.range = computeWindow({ count: 0, rowHeight: this.rowHeight, viewportHeight: this.viewportHeight, scrollTop: 0, overscan: this.overscan });
    this.live = new Map(); // item index -> row element
    this.pool = [];        // detached rows waiting for reuse
    this.stats = { created: 0, recycled: 0, renders: 0, lastRenderMs: 0 };
  }

  setItems(items) {
    this.items = Array.isArray(items) ? items : [];
    this.activeIndex = this.items.length ? 0 : -1;
    for (const row of this.live.values()) this.pool.push(row);
    this.live.clear();
    this.scrollTop = 0;
    if (this.viewport) this.viewport.scrollTop = 0;
    if (this.spacer) this.spacer.style.height = `${this.items.length * this.rowHeight}px`;
    return this.renderWindow();
  }

  /** Visible range for a scroll offset; defaults to the current one. */
  calculateVisibleRange(scrollTop = this.scrollTop) {
    if (this.viewport && this.viewport.clientHeight) this.viewportHeight = this.viewport.clientHeight;
    return computeWindow({
      count: this.items.length,
      rowHeight: this.rowHeight,
      viewportHeight: this.viewportHeight,
      scrollTop,
      overscan: this.overscan
    });
  }

  /** Mount only [start, end); rows scrolled out of range are rebound, not recreated. */
  renderWindow() {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (this.viewport) this.scrollTop = this.viewport.scrollTop;
    const range = this.calculateVisibleRange(this.scrollTop);
    this.range = range;

    for (const [idx, row] of this.live) {
      if (idx < range.start || idx >= range.end) {
        this.live.delete(idx);
        this.pool.push(row);
      }
    }
    for (let i = range.start; i < range.end; i++) {
      let row = this.live.get(i);
      const fresh = !row;
      if (fresh) {
        row = this.pool.pop();
        if (row) this.stats.recycled++;
        else {
          row = this.createRow();
          this.stats.created++;
          if (this.content) this.content.appendChild(row);
        }
        this.live.set(i, row);
      }
      row.style.transform = `translateY(${i * this.rowHeight}px)`;
      row.style.height = `${this.rowHeight}px`;
      if (fresh) this.bindRow(row, this.items[i], i);
      this.markActive(row, i);
    }
    for (const row of this.pool) row.style.display = 'none';
    for (const row of this.live.values()) row.style.display = '';

    this.stats.renders++;
    this.stats.lastRenderMs = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
    this.onRender(this.getMetrics());
    return range;
  }

  markActive(row, i) {
    const on = i === this.activeIndex;
    row.setAttribute('aria-selected', on ? 'true' : 'false');
    if (row.classList) row.classList.toggle('is-active', on);
  }

  /** Scroll so item `idx` is visible (clamped); returns the clamped index. */
  scrollToIndex(idx, align = 'start') {
    const i = clampIndex(idx, this.items.length);
    if (i < 0) return -1;
    this.activeIndex = i;
    const top = scrollTopForIndex(i, {
      count: this.items.length, rowHeight: this.rowHeight,
      viewportHeight: this.viewport && this.viewport.clientHeight ? this.viewport.clientHeight : this.viewportHeight,
      currentTop: this.scrollTop, align
    });
    this.scrollTop = top;
    if (this.viewport) this.viewport.scrollTop = top;
    this.renderWindow();
    return i;
  }

  /** Move the active row by keyboard; returns true when the key was handled. */
  handleKey(key) {
    const page = Math.max(1, Math.floor(this.viewportHeight / this.rowHeight) - 1);
    const next = nextIndexForKey(key, this.activeIndex, this.items.length, page);
    if (next === null) return false;
    this.scrollToIndex(next, 'nearest');
    return true;
  }

  getMetrics() {
    return {
      total: this.items.length,
      rendered: this.live.size,
      start: this.range.first,
      end: this.range.last,
      created: this.stats.created,
      recycled: this.stats.recycled,
      renderMs: this.stats.lastRenderMs,
      totalHeight: this.range.totalHeight
    };
  }
}

/* ---------- page wiring (browser only) ---------- */

function initPage() {
  const $ = (id) => document.getElementById(id);
  const viewport = $('ag-viewport');
  if (!viewport) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fmt = new Intl.NumberFormat('en-US');
  const label = { ok: 'Healthy', dry: 'Dry', wet: 'Waterlogged', alert: 'Alert' };

  function bind(row, s, index) {
    row.id = `ag-row-${index}`;
    row.dataset.index = String(index);
    row.dataset.status = s.status;
    row.setAttribute('aria-posinset', String(index + 1));
    row.setAttribute('aria-setsize', String(scroller.items.length));
    const [id, gauge, temp, bat, st] = row.children;
    id.children[0].textContent = s.sensor;
    id.children[1].textContent = `${s.plot} \u00b7 ${s.crop}`;
    gauge.children[0].firstElementChild.style.width = `${Math.min(100, s.moisture)}%`;
    gauge.children[1].textContent = `${s.moisture.toFixed(1)}%`;
    temp.textContent = `${s.temp.toFixed(1)}\u00b0C \u00b7 pH ${s.ph.toFixed(1)}`;
    bat.textContent = `${s.battery}%`;
    bat.dataset.low = s.battery < 15 ? 'true' : 'false';
    st.textContent = label[s.status];
    row.setAttribute('aria-label', `${s.sensor}, ${s.plot}, ${s.crop}: soil moisture ${s.moisture} percent, ${s.temp} degrees, pH ${s.ph}, battery ${s.battery} percent, ${label[s.status]}`);
  }

  const scroller = new AgritechPrecisionFarmingVirtualScroller({
    viewport, content: $('ag-rows'), spacer: $('ag-spacer'),
    createRow() {
      const row = document.createElement('div');
      row.className = 'ag-row';
      row.setAttribute('role', 'option');
      row.innerHTML = '<span class="ag-id"><strong></strong><small></small></span>' +
        '<span class="ag-gauge"><span class="ag-track"><i></i></span><b></b></span>' +
        '<span class="ag-temp"></span><span class="ag-bat"></span><span class="ag-state"></span>';
      return row;
    },
    bindRow: bind,
    onRender(m) {
      $('ag-rendered').textContent = fmt.format(m.rendered);
      $('ag-total').textContent = fmt.format(m.total);
      $('ag-range').textContent = m.total ? `${fmt.format(m.start + 1)}-${fmt.format(m.end + 1)}` : 'none';
      $('ag-ms').textContent = m.renderMs.toFixed(2);
      $('ag-reuse').textContent = `${m.created} nodes, ${fmt.format(m.recycled)} rebinds`;
      const a = scroller.activeIndex;
      if (a >= 0 && scroller.live.has(a)) viewport.setAttribute('aria-activedescendant', `ag-row-${a}`);
      else viewport.removeAttribute('aria-activedescendant');
      $('ag-position').textContent = a >= 0 ? `Sensor ${fmt.format(a + 1)} of ${fmt.format(m.total)}` : 'No sensors';
    }
  });

  let frame = 0;
  viewport.addEventListener('scroll', () => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; scroller.renderWindow(); });
  }, { passive: true });
  viewport.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (scroller.handleKey(e.key)) e.preventDefault();
  });
  viewport.addEventListener('click', (e) => {
    const row = e.target.closest('.ag-row');
    if (!row) return;
    scroller.activeIndex = Number(row.dataset.index);
    scroller.renderWindow();
    viewport.focus({ preventScroll: true });
  });
  new ResizeObserver(() => scroller.renderWindow()).observe(viewport);

  function load(size) {
    const t0 = performance.now();
    scroller.setItems(generateSensors(size));
    const alerts = scroller.items.reduce((n, s) => n + (s.status === 'alert' ? 1 : 0), 0);
    $('ag-alerts').textContent = fmt.format(alerts);
    $('ag-status').textContent = `${fmt.format(size)} sensors loaded in ${(performance.now() - t0).toFixed(0)} ms; ${scroller.live.size} rows mounted.`;
  }
  $('ag-size').addEventListener('change', (e) => load(Number(e.target.value)));
  $('ag-jump-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('ag-jump');
    const raw = parseInt(input.value, 10);
    if (Number.isNaN(raw)) { $('ag-status').textContent = 'Enter a sensor number to jump to.'; return; }
    const i = scroller.scrollToIndex(raw - 1, 'start');
    input.value = String(i + 1);
    $('ag-status').textContent = raw - 1 === i ? `Jumped to sensor ${fmt.format(i + 1)}.` : `Sensor ${fmt.format(raw)} is out of range, moved to ${fmt.format(i + 1)}.`;
    viewport.focus({ preventScroll: true });
  });

  // Live readings: only the mounted rows are re-read, which is the point of windowing.
  const live = $('ag-live');
  let timer = 0;
  let tick = 0;
  function pulse() {
    tick++;
    for (const [i, row] of scroller.live) {
      const s = scroller.items[i];
      s.moisture = Math.max(3, Math.min(97, Math.round((s.moisture + Math.sin(tick + i) * 1.4) * 10) / 10));
      s.minutesAgo = 0;
      s.status = classifyReading(s);
      bind(row, s, i);
    }
  }
  live.addEventListener('click', () => {
    if (timer) { clearInterval(timer); timer = 0; live.setAttribute('aria-pressed', 'false'); live.textContent = 'Start live readings'; return; }
    live.setAttribute('aria-pressed', 'true'); live.textContent = 'Pause live readings';
    pulse();
    timer = setInterval(pulse, reduceMotion.matches ? 3000 : 1000);
  });

  load(Number($('ag-size').value));
  window.__agScroller = scroller;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}
