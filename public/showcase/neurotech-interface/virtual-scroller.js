/**
 * Synapse-EEG - Windowed virtual list scroller (epoch review)
 * Issue #5596 - NSoC '26 Level 2 feature
 *
 * Keeps only the EEG epochs inside the viewport, plus an overscan buffer, in
 * the DOM and recycles those row nodes while scrolling. The range maths and
 * the recording generator are pure exports so `node --test` can cover them.
 */

/* ------------------------------------------------------------------ */
/* Range maths (pure, no DOM)                                          */
/* ------------------------------------------------------------------ */

export const DEFAULT_OVERSCAN = 8;
export const DEFAULT_ROW_HEIGHT = 60;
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
/* Synapse-EEG epoch review list                                       */
/* ------------------------------------------------------------------ */

export const BANDS = [
  { key: 'delta', label: 'Delta', range: '0.5-4 Hz' },
  { key: 'theta', label: 'Theta', range: '4-8 Hz' },
  { key: 'alpha', label: 'Alpha', range: '8-13 Hz' },
  { key: 'beta', label: 'Beta', range: '13-30 Hz' },
  { key: 'gamma', label: 'Gamma', range: '30-80 Hz' }
];
export const EPOCH_SECONDS = 2;

const CHANNELS = ['Fp1', 'Fz', 'F3', 'F4', 'C3', 'Cz', 'C4', 'Pz', 'O1', 'O2'];
const ARTIFACTS = ['Blink', 'Jaw clench', 'Head motion'];
// Mean raw band weights (delta, theta, alpha, beta, gamma) for each brain state.
const STATES = [
  { name: 'alert', weights: [8, 14, 18, 46, 14] },
  { name: 'relaxed', weights: [10, 18, 48, 18, 6] },
  { name: 'drowsy', weights: [26, 42, 18, 10, 4] },
  { name: 'deep', weights: [62, 22, 8, 6, 2] }
];

/** Turns raw non-negative weights into whole percentages that always add up to 100. */
export function normalizePowers(raw) {
  const list = Array.from({ length: BANDS.length }, (_, i) => Math.max(0, Number(raw && raw[i]) || 0));
  const sum = list.reduce((a, b) => a + b, 0);
  if (sum === 0) return list.map(() => 100 / BANDS.length);
  const exact = list.map((v) => (v / sum) * 100);
  const floors = exact.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => [v - floors[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k += 1, left -= 1) floors[order[k][1]] += 1;
  return floors;
}

/** Band with the largest share; the lower band wins a tie. */
export function dominantBand(powers) {
  let best = 0;
  for (let i = 1; i < BANDS.length; i += 1) if ((powers[i] || 0) > (powers[best] || 0)) best = i;
  return BANDS[best];
}

/** Engagement index, 0-100, from the beta share against alpha + theta (50 means they are equal). */
export function focusIndex(powers) {
  const [, theta = 0, alpha = 0, beta = 0] = powers || [];
  const slow = alpha + theta;
  if (slow <= 0) return beta > 0 ? 100 : 0;
  const ratio = beta / slow;
  return Math.round((100 * ratio) / (1 + ratio));
}

export function focusState(score) {
  if (score >= 55) return { label: 'Locked in', tone: 'good' };
  if (score >= 35) return { label: 'Steady', tone: 'warn' };
  return { label: 'Drifting', tone: 'bad' };
}

/** Epoch index to a recording clock, "HH:MM:SS" (hours keep counting past 24). */
export function epochTimestamp(index, epochSeconds = EPOCH_SECONDS) {
  const total = Math.max(0, Math.trunc(Number(index) || 0)) * Math.max(1, Number(epochSeconds) || EPOCH_SECONDS);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

/** Deterministic recording; the first N epochs are identical for every dataset size. */
export function generateItems(count, seed = 5596) {
  const total = Math.max(0, Math.trunc(Number(count)) || 0);
  const rows = new Array(total);
  let state = 0;
  for (let i = 0; i < total; i += 1) {
    const rnd = mulberry32(seed + i * 3571);
    // The brain state drifts slowly: it changes roughly once every 12 epochs.
    const drift = mulberry32(seed + Math.floor(i / 12) * 104729);
    state = Math.floor(drift() * STATES.length);
    const weights = STATES[state].weights.map((w) => Math.max(0.5, w * (0.7 + rnd() * 0.6)));
    const powers = normalizePowers(weights);
    const roll = rnd();
    rows[i] = {
      id: 'EP-' + String(i + 1).padStart(6, '0'),
      epoch: i + 1,
      state: STATES[state].name,
      channel: pick(rnd, CHANNELS),
      powers,
      artifact: roll < 0.08 ? ARTIFACTS[0] : roll < 0.12 ? ARTIFACTS[1] : roll < 0.15 ? ARTIFACTS[2] : null,
      microvolts: Math.round((8 + rnd() * 70) * 10) / 10
    };
  }
  return rows;
}

export function describeItem(item, index = 0) {
  const dominant = dominantBand(item.powers);
  const focus = focusIndex(item.powers);
  const fs = focusState(focus);
  const clock = epochTimestamp(item.epoch - 1);
  const mix = BANDS.map((b, n) => b.label + ' ' + item.powers[n] + '%').join(', ');
  const label = 'Epoch ' + item.epoch + ' at ' + clock + ', channel ' + item.channel + ', ' + dominant.label + ' dominant, focus ' + focus + ' ' + fs.label.toLowerCase() + (item.artifact ? ', artifact: ' + item.artifact.toLowerCase() : '');
  return {
    clock,
    channel: item.channel,
    dominant,
    focus,
    focusLabel: fs,
    powers: item.powers,
    artifact: item.artifact,
    label,
    announce: 'Epoch ' + item.epoch + ' opened, position ' + (index + 1) + '. ' + dominant.label + ' dominant, focus ' + focus + '.',
    kicker: item.id + ' / ' + clock,
    heading: 'Epoch ' + item.epoch.toLocaleString('en-US') + ' (' + dominant.label + ')',
    facts: [
      ['Channel', item.channel],
      ['Window', EPOCH_SECONDS + ' s at ' + clock],
      ['Dominant band', dominant.label + ' ' + dominant.range],
      ['Focus index', focus + ' / ' + fs.label],
      ['Peak amplitude', item.microvolts.toFixed(1) + ' uV'],
      ['Artifact', item.artifact || 'None'],
      ['Band mix', mix]
    ]
  };
}

function createRowElement() {
  const row = document.createElement('div');
  row.className = 'vs-row';
  row.setAttribute('role', 'option');
  const c = {};
  c.clock = addEl(row, 'span', 'ey-clock');
  const chan = addEl(row, 'span', 'ey-chan');
  c.channel = addEl(chan, 'strong', 'ey-channel');
  c.artifact = addEl(chan, 'small', 'ey-artifact');
  const bar = addEl(row, 'span', 'ey-bar');
  bar.setAttribute('aria-hidden', 'true');
  c.segs = BANDS.map((b) => {
    const seg = addEl(bar, 'i', 'ey-seg');
    seg.dataset.band = b.key;
    return seg;
  });
  c.band = addEl(row, 'span', 'ey-band');
  const focus = addEl(row, 'span', 'ey-focus');
  c.score = addEl(focus, 'strong', 'ey-score');
  c.state = addEl(focus, 'small', 'ey-state');
  row.__cells = c;
  return row;
}

function fillRowElement(row, d) {
  const c = row.__cells;
  c.clock.textContent = d.clock;
  c.channel.textContent = d.channel;
  c.artifact.textContent = d.artifact || 'Clean signal';
  c.artifact.dataset.flag = d.artifact ? 'on' : 'off';
  d.powers.forEach((p, n) => {
    c.segs[n].style.flexGrow = String(p);
  });
  c.band.textContent = d.dominant.label;
  c.band.dataset.band = d.dominant.key;
  c.score.textContent = String(d.focus);
  c.score.dataset.tone = d.focusLabel.tone;
  c.state.textContent = d.focusLabel.label;
}


/* ------------------------------------------------------------------ */
/* Scroller                                                            */
/* ------------------------------------------------------------------ */

export class NeurotechInterfaceVirtualScroller {
  constructor(options = {}) {
    this.viewport = options.viewport || null;
    this.rowHeight = options.rowHeight > 0 ? options.rowHeight : DEFAULT_ROW_HEIGHT;
    this.overscan = Number.isInteger(options.overscan) && options.overscan >= 0 ? options.overscan : DEFAULT_OVERSCAN;
    this.viewportHeight = options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.idPrefix = options.idPrefix || 'eeg-epoch';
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

  const scroller = new NeurotechInterfaceVirtualScroller({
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
