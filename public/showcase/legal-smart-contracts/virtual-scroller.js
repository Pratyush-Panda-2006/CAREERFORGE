/* Legal Smart Contracts - windowed virtual list scroller (contract clause ledger).
 * Pure range math + a DOM-recycling class. The engine has no hard DOM
 * dependency: rows are created and bound through callbacks, so the same
 * code runs under `node --test`. */

export const DATASET_SIZES = Object.freeze([1000, 10000, 50000]);
export const DEFAULT_ROW_HEIGHT = 64;
export const DEFAULT_OVERSCAN = 5;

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

function splitmix32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x9e3779b9) >>> 0;
    let z = a;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return ((z ^ (z >>> 16)) >>> 0) / 4294967296;
  };
}

export const CLAUSE_STATUSES = ['executed', 'pending', 'held', 'disputed'];
const TITLES = [
  'Limitation of liability', 'Escrow release condition', 'Milestone acceptance', 'Termination for convenience',
  'Confidentiality', 'Force majeure', 'Governing law and venue', 'IP assignment', 'Audit rights',
  'Indemnification', 'Payment schedule', 'Warranty period', 'Non-solicitation', 'Data processing addendum',
  'Change order procedure', 'Dispute escalation'
];
const PARTIES = ['Northwind LLC', 'Halcyon Labs', 'Brightwater GmbH', 'Orbit Freight Co.', 'Meridian Capital', 'Tessera Studio', 'Atlas Legal DAO', 'Pinecrest Ltd.'];
const STATUS_WEIGHTS = ['executed', 'executed', 'executed', 'pending', 'pending', 'held', 'held', 'disputed'];

/** Deterministic contract-clause rows (escrow-backed) for tests and screenshots. */
export function generateClauses(count, seed = 1969) {
  const rand = splitmix32(seed + count * 7);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const rows = new Array(count);
  for (let i = 0; i < count; i++) {
    const contract = 1000 + Math.floor(i / 12);
    const section = 1 + Math.floor(rand() * 18);
    const sub = 1 + Math.floor(rand() * 9);
    const status = pick(STATUS_WEIGHTS);
    const partyA = pick(PARTIES);
    let partyB = pick(PARTIES);
    if (partyB === partyA) partyB = PARTIES[(PARTIES.indexOf(partyA) + 1) % PARTIES.length];
    rows[i] = {
      id: i,
      contract: `LX-${contract}`,
      ref: `${section}.${sub}`,
      title: pick(TITLES),
      parties: `${partyA} / ${partyB}`,
      status,
      amount: Math.round((500 + rand() * 249500) / 50) * 50,
      milestone: 1 + Math.floor(rand() * 6)
    };
  }
  return rows;
}

/** Subset of clauses for the status filter ('all' keeps everything). */
export function filterByStatus(items, status) {
  return status === 'all' ? items : items.filter((c) => c.status === status);
}

/* ---------- engine ---------- */

export class LegalSmartContractsVirtualScroller {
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
  const viewport = $('lx-viewport');
  if (!viewport) return;
  const fmt = new Intl.NumberFormat('en-US');
  const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  let all = [];
  let lastDetail = -2;

  function renderDetail(i) {
    if (i === lastDetail) return;
    lastDetail = i;
    const c = i >= 0 ? scroller.items[i] : null;
    $('lx-detail').textContent = c
      ? `${c.contract} clause ${c.ref}, ${c.title}. Parties: ${c.parties}. Milestone ${c.milestone} of 6, ${usd.format(c.amount)} in escrow, status ${c.status}.`
      : 'Select a clause to inspect it.';
  }

  const scroller = new LegalSmartContractsVirtualScroller({
    viewport, content: $('lx-rows'), spacer: $('lx-spacer'),
    createRow() {
      const row = document.createElement('div');
      row.className = 'lx-row';
      row.setAttribute('role', 'option');
      row.innerHTML = '<span class="lx-ref"></span><span class="lx-main"><strong></strong><small></small></span>' +
        '<span class="lx-money"></span><span class="lx-chip"></span>';
      return row;
    },
    bindRow(row, c, index) {
      row.id = `lx-row-${index}`;
      row.dataset.index = String(index);
      row.dataset.status = c.status;
      row.setAttribute('aria-posinset', String(index + 1));
      row.setAttribute('aria-setsize', String(scroller.items.length));
      const [ref, main, money, chip] = row.children;
      ref.textContent = `\u00a7 ${c.ref}`;
      main.children[0].textContent = c.title;
      main.children[1].textContent = `${c.contract} \u00b7 ${c.parties}`;
      money.textContent = usd.format(c.amount);
      chip.textContent = c.status; chip.dataset.status = c.status;
      row.setAttribute('aria-label', `${c.contract} clause ${c.ref} ${c.title}, ${usd.format(c.amount)}, ${c.status}`);
    },
    onRender(m) {
      $('lx-rendered').textContent = fmt.format(m.rendered);
      $('lx-total').textContent = fmt.format(m.total);
      $('lx-range').textContent = m.total ? `${fmt.format(m.start + 1)}\u2013${fmt.format(m.end + 1)}` : '\u2014';
      $('lx-ms').textContent = m.renderMs.toFixed(2);
      $('lx-reuse').textContent = `${m.created} built \u00b7 ${fmt.format(m.recycled)} reused`;
      const a = scroller.activeIndex;
      if (a >= 0 && scroller.live.has(a)) viewport.setAttribute('aria-activedescendant', `lx-row-${a}`);
      else viewport.removeAttribute('aria-activedescendant');
      $('lx-position').textContent = a >= 0 ? `Clause ${fmt.format(a + 1)} of ${fmt.format(m.total)}` : 'No clauses';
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
    const row = e.target.closest('.lx-row');
    if (!row) return;
    scroller.activeIndex = Number(row.dataset.index);
    scroller.renderWindow();
    viewport.focus({ preventScroll: true });
  });
  new ResizeObserver(() => scroller.renderWindow()).observe(viewport);

  function apply() {
    const status = document.querySelector('input[name=lx-filter]:checked').value;
    lastDetail = -2;
    const items = filterByStatus(all, status);
    scroller.setItems(items);
    viewport.setAttribute('aria-label', `Contract clauses, ${fmt.format(items.length)} rows. Arrow keys, Page Up, Page Down, Home and End move the selection.`);
    $('lx-status').textContent = `${fmt.format(items.length)} clauses${status === 'all' ? '' : ' with status ' + status}; ${scroller.live.size} rows in the DOM.`;
  }
  function load(size) {
    const t0 = performance.now();
    all = generateClauses(size);
    apply();
    $('lx-gen').textContent = `Generated ${fmt.format(size)} clauses in ${(performance.now() - t0).toFixed(0)} ms`;
  }
  $('lx-size').addEventListener('change', (e) => load(Number(e.target.value)));
  document.querySelectorAll('input[name=lx-filter]').forEach((r) => r.addEventListener('change', apply));
  $('lx-jump-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('lx-jump');
    const raw = parseInt(input.value, 10);
    if (Number.isNaN(raw)) { $('lx-status').textContent = 'Enter a clause number to jump to.'; return; }
    const i = scroller.scrollToIndex(raw - 1, 'start');
    if (i < 0) { $('lx-status').textContent = 'There are no clauses to jump to.'; return; }
    input.value = String(i + 1);
    $('lx-status').textContent = raw - 1 === i ? `Jumped to clause ${fmt.format(i + 1)}.` : `Clause ${fmt.format(raw)} does not exist; showing the nearest, ${fmt.format(i + 1)}.`;
    viewport.focus({ preventScroll: true });
  });

  load(Number($('lx-size').value));
  window.__lxScroller = scroller;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}
