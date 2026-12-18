/* Developer Portfolio - windowed virtual list scroller (commit log).
 * Pure range math + a DOM-recycling class. The engine has no hard DOM
 * dependency: rows are created and bound through callbacks, so the same
 * code runs under `node --test`. */

export const DATASET_SIZES = Object.freeze([1000, 10000, 50000]);
export const DEFAULT_ROW_HEIGHT = 52;
export const DEFAULT_OVERSCAN = 6;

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

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VERBS = ['feat', 'fix', 'refactor', 'perf', 'docs', 'test', 'chore', 'build'];
const SCOPES = ['api', 'cli', 'router', 'auth', 'parser', 'cache', 'ui', 'ci', 'deps', 'worker', 'schema', 'logger'];
const SUBJECTS = [
  'add retry with exponential backoff', 'handle empty payloads', 'memoize expensive selectors',
  'split bundle by route', 'tighten input validation', 'replace polling with websockets',
  'cover edge cases in the tokenizer', 'bump toolchain to latest LTS', 'trim cold start time',
  'document the plugin hooks', 'fix off-by-one in pagination', 'stream large uploads in chunks',
  'drop unused feature flags', 'harden CORS defaults', 'speed up the diff renderer',
  'migrate config to typed schema', 'dedupe concurrent requests', 'surface build warnings in CI'
];
const REPOS = ['portfolio-site', 'rust-tokenizer', 'edge-router', 'dotfiles', 'ml-notebooks', 'open-pr-bot'];
const STATES = ['merged', 'merged', 'merged', 'open', 'review'];

/** Deterministic commit-log rows so tests and screenshots are reproducible. */
export function generateCommits(count, seed = 2026) {
  const rand = mulberry32(seed + count);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const rows = new Array(count);
  for (let i = 0; i < count; i++) {
    const hash = Math.floor(rand() * 0xfffffff).toString(16).padStart(7, '0');
    rows[i] = {
      id: i,
      hash,
      type: pick(VERBS),
      message: `${pick(SCOPES)}: ${pick(SUBJECTS)}`,
      repo: pick(REPOS),
      added: Math.floor(rand() * 420),
      removed: Math.floor(rand() * 180),
      state: pick(STATES),
      daysAgo: Math.floor((i / Math.max(1, count)) * 900 + rand() * 3)
    };
  }
  return rows;
}

/* ---------- engine ---------- */

export class DeveloperPortfolioVirtualScroller {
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
  const viewport = $('dp-viewport');
  if (!viewport) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fmt = new Intl.NumberFormat('en-US');
  const stateLabel = { merged: 'merged', open: 'open', review: 'in review' };

  const scroller = new DeveloperPortfolioVirtualScroller({
    viewport, content: $('dp-rows'), spacer: $('dp-spacer'),
    createRow() {
      const row = document.createElement('div');
      row.className = 'dp-row';
      row.setAttribute('role', 'option');
      row.innerHTML = '<span class="dp-hash"></span><span class="dp-msg"></span>' +
        '<span class="dp-repo"></span><span class="dp-diff"><b class="add"></b><b class="del"></b></span>' +
        '<span class="dp-state"></span>';
      return row;
    },
    bindRow(row, item, index) {
      row.id = `dp-row-${index}`;
      row.setAttribute('aria-posinset', String(index + 1));
      row.setAttribute('aria-setsize', String(scroller.items.length));
      row.dataset.index = String(index);
      row.children[0].textContent = item.hash;
      row.children[1].textContent = `${item.type}(${item.message.replace(': ', '): ')}`;
      row.children[2].textContent = item.repo;
      row.children[3].children[0].textContent = `+${item.added}`;
      row.children[3].children[1].textContent = `-${item.removed}`;
      row.children[4].textContent = stateLabel[item.state];
      row.children[4].dataset.state = item.state;
      row.setAttribute('aria-label', `Row ${index + 1}: ${item.hash} ${item.type} ${item.message}, ${item.repo}, ${stateLabel[item.state]}`);
    },
    onRender(m) {
      $('dp-rendered').textContent = fmt.format(m.rendered);
      $('dp-total').textContent = fmt.format(m.total);
      $('dp-range').textContent = m.total ? `${fmt.format(m.start + 1)}-${fmt.format(m.end + 1)}` : '-';
      $('dp-ms').textContent = m.renderMs.toFixed(2);
      $('dp-reuse').textContent = m.created ? `${fmt.format(m.recycled)} reused / ${fmt.format(m.created)} created` : '-';
      const a = scroller.activeIndex;
      if (a >= 0 && scroller.live.has(a)) viewport.setAttribute('aria-activedescendant', `dp-row-${a}`);
      else viewport.removeAttribute('aria-activedescendant');
      $('dp-position').textContent = a >= 0 ? `Selected row ${fmt.format(a + 1)} of ${fmt.format(m.total)}` : 'No rows';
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
    const row = e.target.closest('.dp-row');
    if (!row) return;
    scroller.activeIndex = Number(row.dataset.index);
    scroller.renderWindow();
    viewport.focus({ preventScroll: true });
  });
  new ResizeObserver(() => scroller.renderWindow()).observe(viewport);

  function load(size) {
    const t0 = performance.now();
    scroller.setItems(generateCommits(size));
    $('dp-status').textContent = `Loaded ${fmt.format(size)} commits in ${(performance.now() - t0).toFixed(0)} ms. Only ${scroller.live.size} rows are in the DOM.`;
  }
  $('dp-size').addEventListener('change', (e) => load(Number(e.target.value)));
  $('dp-jump-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('dp-jump');
    const raw = parseInt(input.value, 10);
    if (Number.isNaN(raw)) { $('dp-status').textContent = 'Enter a row number to jump to.'; return; }
    const i = scroller.scrollToIndex(raw - 1, 'start');
    input.value = String(i + 1);
    $('dp-status').textContent = raw - 1 === i ? `Jumped to row ${fmt.format(i + 1)}.` : `Row ${fmt.format(raw)} is out of range, clamped to row ${fmt.format(i + 1)}.`;
    viewport.focus({ preventScroll: true });
  });
  $('dp-top').addEventListener('click', () => { scroller.scrollToIndex(0); viewport.focus(); });
  $('dp-bottom').addEventListener('click', () => { scroller.scrollToIndex(scroller.items.length - 1, 'start'); viewport.focus(); });

  // Smooth native scrolling is never forced: motion preference is read once for the optional auto-scroll demo.
  let timer = 0;
  const demo = $('dp-demo');
  demo.addEventListener('click', () => {
    if (timer) { clearInterval(timer); timer = 0; demo.setAttribute('aria-pressed', 'false'); demo.textContent = 'Auto-scroll'; return; }
    if (reduceMotion.matches) { $('dp-status').textContent = 'Auto-scroll is disabled because reduced motion is requested.'; return; }
    demo.setAttribute('aria-pressed', 'true'); demo.textContent = 'Stop';
    timer = setInterval(() => { viewport.scrollTop += 900; }, 16);
  });
  if (reduceMotion.matches) demo.disabled = true;

  load(Number($('dp-size').value));
  window.__dpScroller = scroller;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPage);
  else initPage();
}
