/**
 * Automata - Windowed virtual list scroller (robot cell cycle log)
 * Issue #5585 - NSoC '26 Level 2 feature
 *
 * Only the log lines inside the viewport, plus an overscan buffer, are kept in
 * the DOM; their row nodes are recycled while scrolling. The range maths and
 * the cycle generator are pure exports so `node --test` can cover them.
 */

/* ------------------------------------------------------------------ */
/* Range maths (pure, no DOM)                                          */
/* ------------------------------------------------------------------ */

export const DEFAULT_OVERSCAN = 6;
export const DEFAULT_ROW_HEIGHT = 56;
export const DATASET_SIZES = [1000, 10000, 50000];
const MAX_SPARE_NODES = 10;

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
 * Visible window for a scroll offset. `start` is inclusive and `end` is
 * exclusive; both are widened by `overscan` rows and clamped to the list.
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

/** Scroll offset that puts row `index` at the top of the viewport (clamped to the list). */
export function scrollTopForIndex(index, { total = 0, rowHeight = DEFAULT_ROW_HEIGHT, viewportHeight = 0 } = {}) {
  if (!(total > 0)) return 0;
  const i = clamp(toIndex(index), 0, total - 1);
  return clamp(i * rowHeight, 0, maxScrollTop(total, rowHeight, viewportHeight));
}

/** Smallest scroll change that brings row `index` fully into view. */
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

/** Listbox keyboard model. Returns the next active index, or null when the key is not handled. */
export function nextIndexForKey(key, current, total, pageSize = 8) {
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

/** Parses the "jump to row" box: 1-based text in, 0-based index out. */
export function parseJumpTarget(text, total) {
  const raw = String(text == null ? '' : text).trim().replace(/,/g, '');
  if (!/^\d+$/.test(raw)) return { ok: false, reason: 'Enter a whole row number.' };
  const row = Number(raw);
  if (row < 1 || row > total) {
    return { ok: false, reason: 'Pick a row between 1 and ' + total.toLocaleString('en-US') + '.' };
  }
  return { ok: true, index: row - 1 };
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

function nowMs() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function addEl(parent, tag, cls) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  parent.appendChild(el);
  return el;
}

/* ------------------------------------------------------------------ */
/* Automata robot cell cycle log                                       */
/* ------------------------------------------------------------------ */

export const MAX_JOINTS = 7;

const MODELS = [
  { name: 'AX-6 Delta', joints: 6, reach: 1.4 },
  { name: 'SCARA-4', joints: 4, reach: 0.65 },
  { name: 'Gantry-3', joints: 3, reach: 2.2 },
  { name: 'Cobra-7', joints: 7, reach: 0.95 }
];
const TASKS = [
  { name: 'Seam weld', base: 14000, payload: 9 },
  { name: 'Pick and place', base: 2400, payload: 3 },
  { name: 'Palletise', base: 9000, payload: 24 },
  { name: 'Deburr', base: 11000, payload: 6 },
  { name: 'Screw drive', base: 3600, payload: 2 },
  { name: 'Glue bead', base: 6200, payload: 4 },
  { name: 'Vision inspect', base: 1800, payload: 1 }
];
const FAULTS = [
  ['E-2041', 'Joint torque limit'],
  ['E-1177', 'Encoder drift'],
  ['E-3320', 'Gripper no part'],
  ['E-4102', 'Safety light curtain'],
  ['E-2216', 'Path collision stop']
];
const BAY_LETTERS = 'ABCDEF';

/** Torque load band: below 70 percent is healthy, 70-90 warns, above 90 is red and over 100 is an overload. */
export function loadTone(percent) {
  const p = Number(percent);
  if (!(p >= 0)) return 'good';
  if (p > 90) return 'bad';
  if (p >= 70) return 'warn';
  return 'good';
}

/** 1240 -> "1.24 s", 12500 -> "12.5 s", 64000 -> "1 m 04 s". */
export function formatCycle(ms) {
  const n = Math.max(0, Math.round(Number(ms) || 0));
  if (n < 10000) return (n / 1000).toFixed(2) + ' s';
  if (n < 60000) return (n / 1000).toFixed(1) + ' s';
  return Math.floor(n / 60000) + ' m ' + String(Math.floor((n % 60000) / 1000)).padStart(2, '0') + ' s';
}

/** Joint with the highest torque load; joint numbers are 1-based. */
export function peakJoint(torque) {
  const list = Array.isArray(torque) ? torque : [];
  if (!list.length) return { joint: 0, percent: 0 };
  let best = 0;
  for (let i = 1; i < list.length; i += 1) if (list[i] > list[best]) best = i;
  return { joint: best + 1, percent: list[best] };
}

/** Cell label from a bay letter and a station number, for example "C4". */
export function cellName(bay, station) {
  const b = BAY_LETTERS[Math.max(0, Math.min(BAY_LETTERS.length - 1, Math.trunc(Number(bay)) || 0))];
  const s = Math.max(1, Math.min(8, Math.trunc(Number(station)) || 1));
  return b + s;
}

/** Outcome of a cycle: a fault code wins over a retry; everything else is a clean cycle. */
export function resultState(item) {
  if (item.fault) return { key: 'fault', label: item.fault[0], tone: 'bad' };
  if (item.retries > 0) return { key: 'retry', label: 'Retry x' + item.retries, tone: 'warn' };
  return { key: 'ok', label: 'Clean', tone: 'good' };
}

/** Deterministic cycle log; the first N rows are identical for every dataset size. */
export function generateItems(count, seed = 5585) {
  const total = Math.max(0, Math.trunc(Number(count)) || 0);
  const rows = new Array(total);
  for (let i = 0; i < total; i += 1) {
    const rnd = mulberry32(seed + i * 4093);
    const model = pick(rnd, MODELS);
    const task = pick(rnd, TASKS);
    const bay = Math.floor(rnd() * BAY_LETTERS.length);
    const station = 1 + Math.floor(rnd() * 8);
    const stress = rnd();
    const torque = [];
    for (let j = 0; j < model.joints; j += 1) {
      const heavy = stress > 0.9 ? 40 : 0;
      torque.push(Math.min(128, Math.round(18 + rnd() * 52 + heavy + (j === 1 ? 10 : 0))));
    }
    const roll = rnd();
    const fault = roll < 0.05 ? FAULTS[Math.floor(rnd() * FAULTS.length)] : null;
    const retries = !fault && roll < 0.16 ? 1 + Math.floor(rnd() * 2) : 0;
    rows[i] = {
      id: 'AU-' + String(i + 1).padStart(6, '0'),
      cycle: 100000 + i,
      cell: cellName(bay, station),
      model: model.name,
      reach: model.reach,
      task: task.name,
      payload: Math.round(task.payload * (0.5 + rnd()) * 10) / 10,
      cycleMs: Math.round(task.base * (0.8 + rnd() * 0.5) + (fault ? 2500 : 0) + retries * task.base * 0.4),
      torque,
      fault,
      retries
    };
  }
  return rows;
}

export function describeItem(item, index = 0) {
  const result = resultState(item);
  const peak = peakJoint(item.torque);
  const cycle = formatCycle(item.cycleMs);
  const peakText = 'J' + peak.joint + ' at ' + peak.percent + '%';
  const label = 'Cell ' + item.cell + ', ' + item.model + ', ' + item.task + ', cycle ' + cycle + ', peak torque ' + peakText + ', ' + (item.fault ? 'fault ' + item.fault[0] + ', ' + item.fault[1] : result.label.toLowerCase());
  return {
    cell: item.cell,
    model: item.model,
    task: item.task,
    cycle,
    peak,
    peakText,
    result,
    torque: item.torque,
    label,
    announce: 'Cycle ' + item.cycle + ' on cell ' + item.cell + ' opened, log line ' + (index + 1) + '. ' + (item.fault ? 'Fault ' + item.fault[1] + '.' : result.label + '.'),
    kicker: 'Cycle #' + item.cycle + ' / cell ' + item.cell,
    heading: item.task + ' on ' + item.model,
    facts: [
      ['Cycle time', cycle],
      ['Peak torque', peakText],
      ['Payload', item.payload.toFixed(1) + ' kg'],
      ['Reach', item.reach.toFixed(2) + ' m'],
      ['Outcome', item.fault ? item.fault[0] + ' ' + item.fault[1] : result.label],
      ['Joint loads', item.torque.map((t, n) => 'J' + (n + 1) + ' ' + t + '%').join(', ')]
    ]
  };
}

function createRowElement() {
  const row = document.createElement('div');
  row.className = 'vs-row';
  row.setAttribute('role', 'option');
  const c = {};
  const id = addEl(row, 'span', 'rb-id');
  c.led = addEl(id, 'i', 'rb-led');
  const idText = addEl(id, 'span', 'rb-idtext');
  c.cell = addEl(idText, 'strong', 'rb-cell');
  c.model = addEl(idText, 'small', 'rb-model');
  c.task = addEl(row, 'span', 'rb-task');
  const bars = addEl(row, 'span', 'rb-bars');
  bars.setAttribute('aria-hidden', 'true');
  c.bars = [];
  for (let j = 0; j < MAX_JOINTS; j += 1) c.bars.push(addEl(bars, 'i', 'rb-bar'));
  c.cycle = addEl(row, 'span', 'rb-cycle');
  const res = addEl(row, 'span', 'rb-result');
  c.chip = addEl(res, 'span', 'vs-chip');
  row.__cells = c;
  return row;
}

function fillRowElement(row, d) {
  const c = row.__cells;
  c.cell.textContent = 'Cell ' + d.cell;
  c.model.textContent = d.model;
  c.led.dataset.tone = d.result.tone;
  c.task.textContent = d.task;
  c.cycle.textContent = d.cycle;
  for (let j = 0; j < MAX_JOINTS; j += 1) {
    const bar = c.bars[j];
    const pct = d.torque[j];
    bar.hidden = pct === undefined;
    if (pct !== undefined) {
      bar.style.setProperty('--h', Math.min(100, pct) + '%');
      bar.dataset.tone = loadTone(pct);
    }
  }
  c.chip.textContent = d.result.label;
  c.chip.dataset.tone = d.result.tone;
}


/* ------------------------------------------------------------------ */
/* Scroller                                                            */
/* ------------------------------------------------------------------ */

export class RoboticsAutomataVirtualScroller {
  constructor(options = {}) {
    this.viewport = options.viewport || null;
    this.rowHeight = options.rowHeight > 0 ? options.rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Number.isInteger(options.overscan) && options.overscan >= 0 ? options.overscan : DEFAULT_OVERSCAN;
    this.viewportHeight = options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.idPrefix = options.idPrefix || 'au-cycle';
    this.onRender = typeof options.onRender === 'function' ? options.onRender : null;
    this.onActive = typeof options.onActive === 'function' ? options.onActive : null;
    this.onSelect = typeof options.onSelect === 'function' ? options.onSelect : null;
    this.items = [];
    this.scrollTop = 0;
    this.activeIndex = -1;
    this.selectedIndex = -1;
    this.range = computeVisibleRange({ total: 0 });
    this.nodes = new Map();
    this.spare = [];
    this.created = 0;
    this.reused = 0;
    this.peakMs = 0;
    this.frame = 0;
    this.spacer = null;
    this.handlers = null;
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
      keydown: (event) => this.handleKey(event),
      click: (event) => this.handleClick(event)
    };
    vp.addEventListener('scroll', this.handlers.scroll, { passive: true });
    vp.addEventListener('keydown', this.handlers.keydown);
    vp.addEventListener('click', this.handlers.click);
  }

  destroy() {
    if (this.viewport && this.handlers) {
      this.viewport.removeEventListener('scroll', this.handlers.scroll);
      this.viewport.removeEventListener('keydown', this.handlers.keydown);
      this.viewport.removeEventListener('click', this.handlers.click);
    }
    if (this.frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.handlers = null;
  }

  get total() {
    return this.items.length;
  }

  /** Replaces the dataset, resets scroll/selection and renders the first window. */
  setItems(items) {
    this.items = Array.isArray(items) ? items : [];
    this.activeIndex = this.items.length ? 0 : -1;
    this.selectedIndex = -1;
    this.scrollTop = 0;
    this.peakMs = 0;
    for (const node of this.nodes.values()) this.release(node);
    this.nodes.clear();
    if (this.viewport) {
      this.updateSpacer();
      this.viewport.scrollTop = 0;
      this.viewport.removeAttribute('aria-activedescendant');
    }
    const result = this.renderWindow();
    if (this.onActive) this.onActive(this.activeItem(), this.activeIndex);
    return result;
  }

  activeItem() {
    return this.activeIndex >= 0 ? this.items[this.activeIndex] : null;
  }

  updateSpacer() {
    if (this.spacer) this.spacer.style.height = this.items.length * this.rowHeight + 'px';
  }

  /** Re-reads the viewport height and the CSS row height (it changes at the mobile breakpoint). */
  measure() {
    if (!this.viewport) return this.renderWindow();
    const vp = this.viewport;
    const anchor = this.range.firstVisible;
    this.viewportHeight = vp.clientHeight;
    const cssHeight = parseFloat(getComputedStyle(vp).getPropertyValue('--row-h'));
    if (cssHeight > 0 && cssHeight !== this.rowHeight) {
      this.rowHeight = cssHeight;
      this.updateSpacer();
      vp.scrollTop = anchor * cssHeight;
      this.scrollTop = vp.scrollTop;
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

  scheduleRender() {
    if (this.frame) return;
    const run = () => {
      this.frame = 0;
      if (this.viewport) this.scrollTop = this.viewport.scrollTop;
      this.renderWindow();
    };
    if (typeof requestAnimationFrame === 'function') this.frame = requestAnimationFrame(run);
    else run();
  }

  acquire() {
    const spare = this.spare.pop();
    if (spare) {
      this.reused += 1;
      spare.hidden = false;
      return spare;
    }
    this.created += 1;
    const node = createRowElement();
    this.viewport.appendChild(node);
    return node;
  }

  release(node) {
    node.hidden = true;
    node.removeAttribute('id');
    if (this.spare.length < MAX_SPARE_NODES) this.spare.push(node);
    else node.remove();
  }

  /** Brings the DOM in line with the current scroll offset: rows outside the window are recycled. */
  renderWindow() {
    const t0 = nowMs();
    const range = this.calculateVisibleRange();
    this.range = range;
    if (this.viewport) {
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
          node.__index = -1;
        }
        this.decorate(node, i);
      }
    }
    const ms = nowMs() - t0;
    if (ms > this.peakMs) this.peakMs = ms;
    const stats = this.stats(ms);
    if (this.onRender) this.onRender(stats);
    return stats;
  }

  decorate(node, i) {
    if (node.__index !== i) {
      const d = describeItem(this.items[i], i);
      fillRowElement(node, d);
      node.__index = i;
      node.dataset.index = String(i);
      node.id = this.idPrefix + '-' + i;
      node.style.transform = 'translateY(' + i * this.rowHeight + 'px)';
      node.setAttribute('aria-posinset', String(i + 1));
      node.setAttribute('aria-setsize', String(this.items.length));
      node.setAttribute('aria-label', d.label);
    }
    node.classList.toggle('is-active', i === this.activeIndex);
    node.setAttribute('aria-selected', i === this.selectedIndex ? 'true' : 'false');
  }

  stats(ms = 0) {
    return {
      total: this.items.length,
      rendered: this.nodes.size,
      pool: this.nodes.size + this.spare.length,
      range: this.range,
      ms,
      peakMs: this.peakMs,
      scrollTop: this.scrollTop,
      created: this.created,
      reused: this.reused
    };
  }

  /** Scrolls so that row `idx` is at the top of the viewport, then renders. Returns the scroll offset used. */
  scrollToIndex(idx) {
    const top = scrollTopForIndex(idx, { total: this.items.length, rowHeight: this.rowHeight, viewportHeight: this.viewportHeight });
    this.scrollTop = top;
    if (this.viewport) this.viewport.scrollTop = top;
    this.renderWindow();
    return top;
  }

  /** Makes row `idx` the active (keyboard) row and optionally scrolls it into view. */
  setActive(idx, { reveal = true } = {}) {
    if (!this.items.length) return -1;
    const i = clamp(toIndex(idx), 0, this.items.length - 1);
    this.activeIndex = i;
    if (reveal) {
      const top = scrollTopToReveal(i, this.viewport ? this.viewport.scrollTop : this.scrollTop, {
        total: this.items.length,
        rowHeight: this.rowHeight,
        viewportHeight: this.viewportHeight
      });
      this.scrollTop = top;
      if (this.viewport) this.viewport.scrollTop = top;
    }
    this.renderWindow();
    if (this.viewport) this.viewport.setAttribute('aria-activedescendant', this.idPrefix + '-' + i);
    if (this.onActive) this.onActive(this.items[i], i);
    return i;
  }

  select(idx) {
    if (!this.items.length) return -1;
    const i = clamp(toIndex(idx), 0, this.items.length - 1);
    this.selectedIndex = i;
    this.setActive(i, { reveal: false });
    if (this.onSelect) this.onSelect(this.items[i], i);
    return i;
  }

  handleKey(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter' || event.key === ' ') {
      if (this.activeIndex >= 0) {
        event.preventDefault();
        this.select(this.activeIndex);
      }
      return;
    }
    const pageSize = Math.max(1, Math.floor(this.viewportHeight / this.rowHeight) - 1);
    const next = nextIndexForKey(event.key, this.activeIndex, this.items.length, pageSize);
    if (next === null) return;
    event.preventDefault();
    this.setActive(next);
  }

  handleClick(event) {
    const row = event.target && event.target.closest ? event.target.closest('.vs-row') : null;
    if (!row || row.dataset.index === undefined) return;
    this.select(Number(row.dataset.index));
    this.viewport.focus({ preventScroll: true });
  }

  flash(idx) {
    const node = this.nodes.get(idx);
    if (!node || this.reducedMotion) return;
    node.classList.remove('is-landed');
    void node.offsetWidth;
    node.classList.add('is-landed');
  }
}

/* ------------------------------------------------------------------ */
/* Page wiring (runs only in a browser, never under node --test)       */
/* ------------------------------------------------------------------ */

function fmtInt(n) {
  return Math.round(n).toLocaleString('en-US');
}

function renderDetail(panel, item, index) {
  const d = describeItem(item, index);
  const frag = document.createDocumentFragment();
  const kicker = document.createElement('p');
  kicker.className = 'vs-detail-kicker';
  kicker.textContent = d.kicker;
  const title = document.createElement('h2');
  title.className = 'vs-detail-title';
  title.textContent = d.heading;
  const list = document.createElement('dl');
  list.className = 'vs-facts';
  for (const [label, value] of d.facts) {
    const wrap = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    wrap.append(dt, dd);
    list.appendChild(wrap);
  }
  frag.append(kicker, title, list);
  panel.replaceChildren(frag);
}

function boot() {
  const root = document.querySelector('[data-vs-root]');
  if (!root) return;
  const q = (name) => root.querySelector('[data-vs="' + name + '"]');
  const stat = (name) => root.querySelector('[data-stat="' + name + '"]');
  const viewport = q('viewport');
  const live = q('live');
  const detail = q('detail');
  const jumpForm = q('jump-form');
  const jumpInput = q('jump-input');
  const jumpMsg = q('jump-msg');
  const sizeButtons = Array.from(root.querySelectorAll('[data-size]'));
  let size = 50000;
  let lastSizeAnnounced = 0;

  const say = (text) => {
    if (live) live.textContent = text;
  };

  const scroller = new RoboticsAutomataVirtualScroller({
    viewport,
    onRender(s) {
      const set = (name, text) => {
        const el = stat(name);
        if (el) el.textContent = text;
      };
      set('total', fmtInt(s.total));
      set('rendered', fmtInt(s.rendered));
      set('pool', fmtInt(s.pool));
      set('range', s.range.count ? fmtInt(s.range.start + 1) + ' to ' + fmtInt(s.range.end) : 'none');
      set('render', s.ms.toFixed(2) + ' ms');
      set('peak', s.peakMs.toFixed(2) + ' ms');
      set('scroll', fmtInt(s.scrollTop) + ' px');
      set('recycled', fmtInt(s.reused));
    },
    onActive(item, index) {
      if (detail && item) renderDetail(detail, item, index);
    },
    onSelect(item, index) {
      say(describeItem(item, index).announce);
    }
  });

  const load = (count) => {
    size = count;
    const t0 = nowMs();
    const items = generateItems(count);
    const built = nowMs() - t0;
    scroller.measure();
    scroller.setItems(items);
    const buildEl = stat('build');
    if (buildEl) buildEl.textContent = built.toFixed(0) + ' ms';
    if (jumpInput) {
      jumpInput.max = String(count);
      jumpInput.value = '1';
    }
    if (jumpMsg) jumpMsg.textContent = '';
    for (const b of sizeButtons) b.setAttribute('aria-pressed', String(Number(b.dataset.size) === count));
    if (lastSizeAnnounced !== count) say(fmtInt(count) + ' rows loaded. Only ' + fmtInt(scroller.nodes.size) + ' are in the page.');
    lastSizeAnnounced = count;
  };

  for (const b of sizeButtons) b.addEventListener('click', () => load(Number(b.dataset.size)));

  if (jumpForm) {
    jumpForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const result = parseJumpTarget(jumpInput.value, scroller.total);
      if (!result.ok) {
        jumpMsg.textContent = result.reason;
        jumpMsg.dataset.state = 'error';
        jumpInput.setAttribute('aria-invalid', 'true');
        return;
      }
      jumpMsg.textContent = 'Jumped to row ' + fmtInt(result.index + 1) + '.';
      jumpMsg.dataset.state = 'ok';
      jumpInput.removeAttribute('aria-invalid');
      scroller.scrollToIndex(result.index);
      scroller.setActive(result.index, { reveal: false });
      scroller.flash(result.index);
      viewport.focus({ preventScroll: true });
    });
  }

  if (typeof ResizeObserver === 'function') {
    let pending = 0;
    new ResizeObserver(() => {
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        scroller.measure();
      });
    }).observe(viewport);
  } else {
    window.addEventListener('resize', () => scroller.measure());
  }

  load(size);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
