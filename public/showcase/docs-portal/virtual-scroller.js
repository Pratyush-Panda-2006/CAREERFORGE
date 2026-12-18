/* Docs Portal - windowed virtual list scroller (API endpoint reference).
 * Pure range math + a DOM-recycling class. The engine has no hard DOM
 * dependency: rows are created and bound through callbacks, so the same
 * code runs under `node --test`. */

export const DATASET_SIZES = Object.freeze([1000, 10000, 50000]);
export const DEFAULT_ROW_HEIGHT = 56;
export const DEFAULT_OVERSCAN = 8;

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

function xorshift32(seed) {
  let x = (seed ^ 0x9e3779b9) >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}

export const METHODS = ['GET', 'GET', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const RESOURCES = ['users', 'orders', 'invoices', 'webhooks', 'models', 'migrations', 'sessions', 'teams', 'api-keys', 'events', 'schemas', 'queries', 'tokens', 'projects'];
const SUB = ['', '/{id}', '/{id}/members', '/{id}/audit', '/search', '/export', '/{id}/restore', '/batch'];
const VERBS = { GET: 'Retrieve', POST: 'Create', PUT: 'Replace', PATCH: 'Update', DELETE: 'Delete' };
const SCOPES = ['read:data', 'write:data', 'admin', 'billing:read', 'events:write'];
const STABILITY = ['stable', 'stable', 'stable', 'beta', 'deprecated'];

/** Deterministic API reference rows (endpoints) for tests and screenshots. */
export function generateEndpoints(count, seed = 7) {
  const rand = xorshift32(seed * 31 + count);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const rows = new Array(count);
  for (let i = 0; i < count; i++) {
    const method = pick(METHODS);
    const resource = pick(RESOURCES);
    const sub = pick(SUB);
    const version = `v${1 + Math.floor(rand() * 3)}`;
    const noun = resource.replace(/-/g, ' ');
    const single = sub === '/{id}' || sub === '/{id}/restore';
    const one = noun.replace(/ies$/, 'y').replace(/s$/, '');
    rows[i] = {
      id: i,
      method,
      path: `/${version}/${resource}${sub}`,
      summary: `${VERBS[method]} ${sub.includes('search') ? 'matching ' : single ? 'a single ' : ''}${single ? one : noun}${sub.includes('audit') ? ' (audit entries)' : sub.includes('members') ? ' (members)' : sub.includes('export') ? ' as a CSV export' : ''}`,
      scope: pick(SCOPES),
      status: method === 'POST' ? 201 : method === 'DELETE' ? 204 : 200,
      p50: 8 + Math.floor(rand() * 240),
      stability: pick(STABILITY)
    };
  }
  return rows;
}

/* ---------- engine ---------- */

export class DocsPortalVirtualScroller {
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
  const viewport = $('dx-viewport');
  if (!viewport) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fmt = new Intl.NumberFormat('en-US');
  let lastDetail = -2;

  function renderDetail(i) {
    if (i === lastDetail) return;
    lastDetail = i;
    const e = i >= 0 ? scroller.items[i] : null;
    $('dx-detail-title').textContent = e ? `${e.method} ${e.path}` : 'No endpoint selected';
    $('dx-detail-body').textContent = e
      ? `curl -X ${e.method} https://api.prisma.dev${e.path.replace('{id}', 'ep_' + e.id)} \\\n  -H "Authorization: Bearer $PRISMA_KEY"\n\n# scope: ${e.scope}  |  ${e.status}  |  p50 ${e.p50} ms  |  ${e.stability}`
      : '';
  }

  const scroller = new DocsPortalVirtualScroller({
    viewport, content: $('dx-rows'), spacer: $('dx-spacer'),
    createRow() {
      const row = document.createElement('div');
      row.className = 'dx-row';
      row.setAttribute('role', 'row');
      row.innerHTML = '<span role="gridcell" class="dx-method"></span><span role="gridcell" class="dx-endpoint"><code></code><small></small></span>' +
        '<span role="gridcell" class="dx-scope"></span><span role="gridcell" class="dx-p50"></span><span role="gridcell" class="dx-stab"></span>';
      return row;
    },
    bindRow(row, e, index) {
      row.id = `dx-row-${index}`;
      row.dataset.index = String(index);
      row.setAttribute('aria-rowindex', String(index + 2)); // row 1 is the header
      const [m, ep, sc, p50, st] = row.children;
      m.textContent = e.method; m.dataset.method = e.method;
      ep.children[0].textContent = e.path;
      ep.children[1].textContent = e.summary;
      sc.textContent = e.scope;
      p50.textContent = `${e.p50} ms`;
      st.textContent = e.stability; st.dataset.stab = e.stability;
    },
    onRender(m) {
      $('dx-rendered').textContent = fmt.format(m.rendered);
      $('dx-total').textContent = fmt.format(m.total);
      $('dx-range').textContent = m.total ? `${fmt.format(m.start + 1)} - ${fmt.format(m.end + 1)}` : '-';
      $('dx-ms').textContent = m.renderMs.toFixed(2);
      $('dx-reuse').textContent = m.created ? `${m.created} created, ${fmt.format(m.recycled)} rebinds` : '-';
      const a = scroller.activeIndex;
      if (a >= 0 && scroller.live.has(a)) viewport.setAttribute('aria-activedescendant', `dx-row-${a}`);
      else viewport.removeAttribute('aria-activedescendant');
      $('dx-position').textContent = a >= 0 ? `Endpoint ${fmt.format(a + 1)} of ${fmt.format(m.total)}` : 'No endpoints';
      renderDetail(a);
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
    const row = e.target.closest('.dx-row');
    if (!row) return;
    scroller.activeIndex = Number(row.dataset.index);
    scroller.renderWindow();
    viewport.focus({ preventScroll: true });
  });
  new ResizeObserver(() => scroller.renderWindow()).observe(viewport);

  function load(size) {
    const t0 = performance.now();
    lastDetail = -2;
    scroller.setItems(generateEndpoints(size));
    viewport.setAttribute('aria-rowcount', String(size + 1));
    $('dx-status').textContent = `${fmt.format(size)} endpoints ready in ${(performance.now() - t0).toFixed(0)} ms; ${scroller.live.size} rows mounted.`;
  }
  $('dx-size').addEventListener('change', (e) => load(Number(e.target.value)));
  $('dx-jump-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('dx-jump');
    const raw = parseInt(input.value, 10);
    if (Number.isNaN(raw)) { $('dx-status').textContent = 'Type an endpoint number first.'; return; }
    const i = scroller.scrollToIndex(raw - 1, 'center');
    input.value = String(i + 1);
    $('dx-status').textContent = raw - 1 === i ? `Moved to endpoint ${fmt.format(i + 1)}.` : `${fmt.format(raw)} is outside the list; clamped to ${fmt.format(i + 1)}.`;
    viewport.focus({ preventScroll: true });
  });
  document.querySelectorAll('[data-jump]').forEach((btn) => btn.addEventListener('click', () => {
    scroller.scrollToIndex(btn.dataset.jump === 'end' ? scroller.items.length - 1 : 0, 'start');
    viewport.focus();
  }));

  load(Number($('dx-size').value));
  window.__dxScroller = scroller;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}
