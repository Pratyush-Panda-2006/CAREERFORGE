/**\n * Sentinel - windowed virtual list scroller for the SIEM alert feed\n * Issue #5440 - NSoC 26 Level 2 feature\n *\n * Only the alert lines inside the viewport, plus a small overscan buffer, are in the DOM;\n * those nodes are recycled while scrolling. Range maths, keyboard maths, severity\n * bucketing and the dataset are pure exports that `node --test` covers without a DOM.\n */

export const DEFAULT_OVERSCAN = 5;
export const DEFAULT_ROW_HEIGHT = 56;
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

export const ITEM_NOUN = 'alert';
export const ITEM_NOUN_PLURAL = 'alerts';

const RULES = [
  { name: 'Ransomware encryption burst', tactic: 'Impact', technique: 'T1486', weight: 62 },
  { name: 'Credential stuffing wave', tactic: 'Credential Access', technique: 'T1110', weight: 38 },
  { name: 'SQL injection probe', tactic: 'Initial Access', technique: 'T1190', weight: 30 },
  { name: 'Lateral movement over SMB', tactic: 'Lateral Movement', technique: 'T1021', weight: 52 },
  { name: 'DNS tunnelling beacon', tactic: 'Command and Control', technique: 'T1071', weight: 46 },
  { name: 'Impossible travel sign-in', tactic: 'Initial Access', technique: 'T1078', weight: 34 },
  { name: 'Privilege escalation attempt', tactic: 'Privilege Escalation', technique: 'T1068', weight: 55 },
  { name: 'Port scan sweep', tactic: 'Discovery', technique: 'T1046', weight: 12 },
  { name: 'Large outbound transfer', tactic: 'Exfiltration', technique: 'T1041', weight: 48 },
  { name: 'Malicious macro executed', tactic: 'Execution', technique: 'T1204', weight: 42 }
];
const HOSTS = ['web-edge', 'db-core', 'vpn-gw', 'hr-laptop', 'build-agent', 'mail-relay', 'file-srv', 'dc-primary', 'iot-hub'];
const VERDICTS = [
  { label: 'Blocked', tone: 'good' },
  { label: 'Quarantined', tone: 'info' },
  { label: 'Investigating', tone: 'warn' },
  { label: 'Escalated', tone: 'bad' }
];
export const SEVERITIES = ['info', 'low', 'medium', 'high', 'critical'];
const SEVERITY_TAGS = { info: 'INFO', low: 'LOW', medium: 'MED', high: 'HIGH', critical: 'CRIT' };
const FEED_START = Date.UTC(2026, 11, 8, 23, 59, 58);
const STEP_SECONDS = 9;

/** Map a 0-100 risk score to a severity bucket. */
export function severityFor(score) {
  const s = Number(score);
  if (!(s >= 0)) return 'info';
  if (s >= 85) return 'critical';
  if (s >= 65) return 'high';
  if (s >= 40) return 'medium';
  if (s >= 20) return 'low';
  return 'info';
}

export function formatStamp(timestamp) {
  const iso = new Date(timestamp).toISOString();
  return iso.slice(5, 10) + ' ' + iso.slice(11, 19);
}

/** Deterministic alert feed (newest first); the first N rows are identical for every size. */
export function generateItems(count, seed = 5440) {
  const total = Math.max(0, Math.trunc(Number(count)) || 0);
  const rows = new Array(total);
  for (let i = 0; i < total; i += 1) {
    const rnd = mulberry32(seed + i * 7919);
    const rule = pick(rnd, RULES);
    const score = Math.min(100, Math.round(rule.weight + rnd() * 38));
    const severity = severityFor(score);
    const verdictRoll = rnd();
    const escalate = severity === 'critical' && verdictRoll < 0.45;
    const verdict = escalate ? VERDICTS[3]
      : verdictRoll < 0.55 ? VERDICTS[0]
      : verdictRoll < 0.78 ? VERDICTS[1]
      : VERDICTS[2];
    rows[i] = {
      id: 'ALR-' + pad(i + 1, 6),
      at: FEED_START - i * STEP_SECONDS * 1000 - Math.floor(rnd() * 5) * 1000,
      rule: rule.name,
      tactic: rule.tactic,
      technique: rule.technique,
      score,
      severity,
      src: [1 + Math.floor(rnd() * 223), Math.floor(rnd() * 256), Math.floor(rnd() * 256), 1 + Math.floor(rnd() * 254)].join('.'),
      host: pick(rnd, HOSTS) + '-' + pad(1 + Math.floor(rnd() * 24), 2),
      events: 1 + Math.floor(rnd() * rnd() * 480),
      verdict: verdict.label
    };
  }
  return rows;
}

export function describeItem(item) {
  const verdict = VERDICTS.find((v) => v.label === item.verdict) || VERDICTS[2];
  return {
    title: item.rule,
    sub: item.src + ' > ' + item.host + '  ' + item.technique + ' ' + item.tactic,
    tag: SEVERITY_TAGS[item.severity] || 'INFO',
    pill: verdict.label,
    tone: verdict.tone,
    value: formatStamp(item.at),
    meta: item.events + (item.events === 1 ? ' event' : ' events')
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
  c.time = makeEl('span', 'vs-time', row);
  c.sev = makeEl('span', 'vs-sev', row);
  const main = makeEl('span', 'vs-main', row);
  c.title = makeEl('strong', 'vs-title', main);
  c.sub = makeEl('small', 'vs-sub', main);
  c.events = makeEl('span', 'vs-events', row);
  c.pill = makeEl('span', 'vs-pill', row);
  row.__cells = c;
  return row;
}

export function fillRowElement(row, item, index) {
  const d = describeItem(item);
  const c = row.__cells;
  c.time.textContent = d.value;
  c.sev.textContent = d.tag;
  row.dataset.severity = item.severity;
  c.title.textContent = d.title;
  c.sub.textContent = d.sub;
  c.events.textContent = d.meta;
  c.pill.textContent = d.pill;
  c.pill.dataset.tone = d.tone;
  row.setAttribute('aria-label', item.id + ', ' + d.tag + ' severity, ' + d.title + ', ' + d.sub + ', ' + d.meta + ', ' + d.pill + ', ' + d.value);
}

/* ------------------------------------------------------------------ */
/* Scroller                                                            */
/* ------------------------------------------------------------------ */

function nowMs() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export class CybersecuritySentinelVirtualScroller {
  constructor(options = {}) {
    this.viewport = options.viewport || null;
    this.rowHeight = options.rowHeight > 0 ? options.rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Number.isInteger(options.overscan) && options.overscan >= 0 ? options.overscan : DEFAULT_OVERSCAN;
    this.viewportHeight = options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.idPrefix = options.idPrefix || 'sentinel-vs';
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

  const scroller = new CybersecuritySentinelVirtualScroller({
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
