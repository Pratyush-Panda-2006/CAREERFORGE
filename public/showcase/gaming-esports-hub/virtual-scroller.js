/**
 * Vortex Arena - Windowed virtual list scroller
 * Issue #5334 - NSoC '26 Level 2 feature
 *
 * Renders very large lists (50,000+ rows) by keeping only the rows inside the
 * viewport, plus a small overscan buffer, in the DOM. Row nodes are recycled as
 * the user scrolls. The range maths are exported as pure functions so they can
 * be unit tested with `node --test` without a DOM.
 */

export const DEFAULT_OVERSCAN = 6;
export const DEFAULT_ROW_HEIGHT = 72;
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
/* Vortex Arena dataset                                                   */
/* ------------------------------------------------------------------ */

const TEAM_PREFIX = ['Vortex', 'Neon', 'Iron', 'Shadow', 'Apex', 'Crimson', 'Glitch', 'Nova', 'Frost', 'Rogue', 'Titan', 'Pulse', 'Echo', 'Zenith'];
const TEAM_SUFFIX = ['Wolves', 'Syndicate', 'Esports', 'Collective', 'Gaming', 'Vanguard', 'Reapers', 'Legion', 'Phantoms', 'Kings'];
const EVENTS = ['Vortex Masters', 'Neon Cup', 'Champions Open', 'Winter Showdown', 'Regional Qualifier', 'Arena Invitational'];
const STAGES = ['Group A', 'Group B', 'Swiss Round 3', 'Quarterfinal', 'Semifinal', 'Lower Final', 'Grand Final'];
const BEST_OF = [1, 3, 3, 5];
const MATCH_STATUS = [
  { label: 'Finished', tone: 'ok', weight: 78 },
  { label: 'Live', tone: 'bad', weight: 6 },
  { label: 'Upcoming', tone: 'info', weight: 16 }
];

function pickStatus(rnd) {
  let roll = rnd() * 100;
  for (const s of MATCH_STATUS) {
    roll -= s.weight;
    if (roll < 0) return s;
  }
  return MATCH_STATUS[0];
}

function teamName(rnd) {
  return pick(rnd, TEAM_PREFIX) + ' ' + pick(rnd, TEAM_SUFFIX);
}

/** Final series score for a best-of-N: the winner reaches (N + 1) / 2 map wins. */
export function seriesScore(bestOf, rnd) {
  const need = Math.floor(bestOf / 2) + 1;
  const loser = Math.floor(rnd() * need);
  const homeWins = rnd() < 0.5;
  return homeWins ? [need, loser] : [loser, need];
}

/** Deterministic match archive; the first N rows are identical for every dataset size. */
export function generateMatches(count, seed = 5334) {
  const total = Math.max(0, Math.trunc(Number(count)) || 0);
  const rows = new Array(total);
  for (let i = 0; i < total; i += 1) {
    const rnd = mulberry32(seed + i * 2749);
    const bestOf = pick(rnd, BEST_OF);
    const status = pickStatus(rnd);
    let home = teamName(rnd);
    let away = teamName(rnd);
    while (away === home) away = teamName(rnd);
    let scoreHome = null;
    let scoreAway = null;
    if (status.label === 'Finished') {
      [scoreHome, scoreAway] = seriesScore(bestOf, rnd);
    } else if (status.label === 'Live') {
      const need = Math.floor(bestOf / 2) + 1;
      scoreHome = Math.floor(rnd() * need);
      scoreAway = Math.floor(rnd() * need);
    }
    rows[i] = {
      id: 'VA-' + String(i + 1).padStart(6, '0'),
      event: pick(rnd, EVENTS),
      stage: pick(rnd, STAGES),
      home,
      away,
      bestOf,
      scoreHome,
      scoreAway,
      status: status.label,
      tone: status.tone
    };
  }
  return rows;
}

export function describeItem(item) {
  const played = item.scoreHome !== null && item.scoreAway !== null;
  const homeWon = item.status === 'Finished' && item.scoreHome > item.scoreAway;
  const awayWon = item.status === 'Finished' && item.scoreAway > item.scoreHome;
  const score = played ? item.scoreHome + ' : ' + item.scoreAway : 'vs';
  const verdict = homeWon ? item.home + ' won' : awayWon ? item.away + ' won' : item.status.toLowerCase();
  return {
    title: item.event,
    sub: item.stage,
    home: item.home,
    away: item.away,
    scoreHome: played ? String(item.scoreHome) : '',
    scoreAway: played ? String(item.scoreAway) : '',
    score,
    homeWon,
    awayWon,
    format: 'BO' + item.bestOf,
    status: item.status,
    tone: item.tone,
    label: item.event + ', ' + item.stage + ': ' + item.home + ' ' + score + ' ' + item.away + ', best of ' + item.bestOf + ', ' + verdict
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
  const event = add(row, 'span', 'vs-event');
  c.title = add(event, 'strong', 'vs-title');
  c.sub = add(event, 'small', 'vs-sub');
  const versus = add(row, 'span', 'vs-versus');
  c.home = add(versus, 'span', 'vs-team is-home');
  const board = add(versus, 'span', 'vs-scoreboard');
  c.scoreHome = add(board, 'span', 'vs-score-home');
  c.sep = add(board, 'i', 'vs-score-sep');
  c.scoreAway = add(board, 'span', 'vs-score-away');
  c.away = add(versus, 'span', 'vs-team is-away');
  c.format = add(row, 'span', 'vs-format');
  c.chip = add(row, 'span', 'vs-chip');
  row.__cells = c;
  return row;
}

function fillRowElement(row, item) {
  const d = describeItem(item);
  const c = row.__cells;
  c.title.textContent = d.title;
  c.sub.textContent = d.sub;
  c.home.textContent = d.home;
  c.away.textContent = d.away;
  c.home.classList.toggle('is-winner', d.homeWon);
  c.away.classList.toggle('is-winner', d.awayWon);
  const played = d.scoreHome !== '';
  c.scoreHome.textContent = played ? d.scoreHome : 'VS';
  c.sep.textContent = played ? ':' : '';
  c.scoreAway.textContent = played ? d.scoreAway : '';
  c.format.textContent = d.format;
  c.chip.textContent = d.status;
  c.chip.dataset.tone = d.tone;
  row.setAttribute('aria-label', d.label);
}

/* ------------------------------------------------------------------ */
/* Scroller                                                            */
/* ------------------------------------------------------------------ */

export class GamingEsportsHubVirtualScroller {
  constructor(options = {}) {
    this.viewport = options.viewport || null;
    this.rowHeight = options.rowHeight > 0 ? options.rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Number.isInteger(options.overscan) && options.overscan >= 0 ? options.overscan : DEFAULT_OVERSCAN;
    this.viewportHeight = options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.idPrefix = options.idPrefix || 'vortex-match';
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

  const scroller = new GamingEsportsHubVirtualScroller({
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
      cache.set(size, generateMatches(size));
      generated = nowMs() - t;
    }
    out.gen.textContent = generated ? generated.toFixed(1) + ' ms' : 'cached';
    peak = 0;
    jumpInput.max = String(size);
    jumpInput.value = '1';
    scroller.measure();
    scroller.setItems(cache.get(size));
    status.textContent = formatInt(size) + ' tournament matches loaded. Only the rows in view are in the document.';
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
