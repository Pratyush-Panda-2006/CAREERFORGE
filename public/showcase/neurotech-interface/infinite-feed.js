/* SYNAPSE-EEG recording epoch feed: infinite scroll with an IntersectionObserver sentinel.
   Pure paging logic (dedupe, error state, request ordering) lives in NeurotechInterfaceInfiniteFeed
   and the helpers below so it can be unit tested without a DOM. */

const POOLS = {
  channels: ['Fp1', 'Fz', 'C3', 'Cz', 'C4', 'Pz', 'O1', 'Oz'],
  bands: [['Alpha burst', '#a78bfa', 10], ['Beta rhythm', '#38bdf8', 20], ['Theta wave', '#34d399', 6], ['Sleep spindle', '#f0abfc', 13], ['Artifact: blink', '#f87171', 3]],
  tasks: ['Eyes closed rest', 'Motor imagery, left hand', 'Visual oddball', 'Mental arithmetic', 'Eyes open rest', 'Breath focus']
};

export const PAGE_SIZE = 12;
export const TOTAL_ITEMS = 132;
export const EDGE_OVERLAP = 2;
export const ID_PREFIX = 'EP';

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

/* Deterministic item for a zero-based index: the same index always gives the same item. */
export function itemAt(index) {
  const r = mulberry32(index * 7919 + 6580);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const band = pick(POOLS.bands);
  const ch = pick(POOLS.channels);
  const amp = (8 + r() * 70).toFixed(1);
  const quality = band[0].startsWith('Artifact') ? 20 + Math.floor(r() * 30) : 55 + Math.floor(r() * 45);
  const secs = index * 2;
  const clock = String(Math.floor(secs / 60)).padStart(2, '0') + ':' + String(secs % 60).padStart(2, '0');
  return {
    id: 'EP-' + String(index + 1).padStart(4, '0'),
    title: band[0] + ' on ' + ch,
    subtitle: pick(POOLS.tasks) + ' / t=' + clock,
    tag: band[0].startsWith('Artifact') ? 'Reject' : 'Keep', color: band[1],
    stats: [['Amplitude', amp + ' uV'], ['Peak', band[2] + ' Hz']],
    meterLabel: 'Signal quality', meter: quality, wave: band[2]
  };
}

export function pageBounds(page, { total = TOTAL_ITEMS, pageSize = PAGE_SIZE, overlap = EDGE_OVERLAP } = {}) {
  const p = Math.max(0, Math.floor(page));
  const start = Math.min(total, Math.max(0, p * pageSize - (p > 0 ? overlap : 0)));
  const end = Math.min(total, (p + 1) * pageSize);
  return { start, end, hasMore: end < total };
}

/* Mock paged API. Each page after the first repeats the last rows of the previous page,
   the way a live feed drifts when new rows arrive, so the feed has to de-duplicate. */
export function createMockApi({ total = TOTAL_ITEMS, pageSize = PAGE_SIZE, overlap = EDGE_OVERLAP, latency = 420 } = {}) {
  let pendingFailures = 0;
  const calls = [];
  return {
    calls,
    failNext(count = 1) { pendingFailures += Math.max(0, count); },
    get pendingFailures() { return pendingFailures; },
    fetchPage(page) {
      calls.push(page);
      return new Promise((resolve, reject) => {
        const finish = () => {
          if (pendingFailures > 0) {
            pendingFailures -= 1;
            reject(new Error('Simulated network failure while loading page ' + (page + 1)));
            return;
          }
          const { start, end, hasMore } = pageBounds(page, { total, pageSize, overlap });
          const items = [];
          for (let i = start; i < end; i += 1) items.push(itemAt(i));
          resolve({ items, page, hasMore, total });
        };
        if (latency > 0) setTimeout(finish, latency); else finish();
      });
    }
  };
}

export function describeCount(loaded, total, noun) {
  const n = Math.max(0, loaded | 0);
  const t = Math.max(n, total | 0);
  return n + ' of ' + t + ' ' + noun;
}

export class NeurotechInterfaceInfiniteFeed {
  constructor(options = {}) {
    const o = options || {};
    if (typeof o.fetchPage !== 'function') throw new TypeError('fetchPage must be a function');
    this.fetchPage = o.fetchPage;
    this.list = o.list || null;
    this.sentinel = o.sentinel || null;
    this.spinner = o.spinner || null;
    this.retryButton = o.retryButton || null;
    this.counter = o.counter || null;
    this.status = o.status || null;
    this.root = o.root || null;
    this.rootMargin = o.rootMargin || '240px 0px';
    this.renderItem = typeof o.renderItem === 'function' ? o.renderItem : null;
    this.onChange = typeof o.onChange === 'function' ? o.onChange : null;
    this.noun = o.noun || 'epochs';
    this.page = 0;
    this.items = [];
    this.seen = new Set();
    this.duplicates = 0;
    this.total = 0;
    this.loading = false;
    this.done = false;
    this.error = null;
    this._token = 0;
    this._observer = null;
    this._onScroll = null;
    this._sync();
  }

  get state() {
    if (this.loading) return 'loading';
    if (this.error) return 'error';
    if (this.done) return 'done';
    return 'idle';
  }

  async loadNextPage() {
    if (this.loading || this.done || this.error) return { skipped: true, state: this.state };
    this.loading = true;
    const token = ++this._token;
    const page = this.page;
    this._sync();
    let response;
    try {
      response = await this.fetchPage(page);
      if (!response || !Array.isArray(response.items)) throw new Error('Malformed page response');
    } catch (err) {
      if (token !== this._token) return { skipped: true, state: this.state };
      this.handleError(err);
      return { error: this.error, state: this.state };
    }
    if (token !== this._token) return { skipped: true, state: this.state };
    const result = this.appendItems(response.items);
    if (Number.isFinite(response.total)) this.total = response.total;
    this.page = page + 1;
    this.loading = false;
    this.error = null;
    this.done = response.hasMore === false || response.items.length === 0;
    if (!this.done && this.total < this.items.length) this.total = this.items.length;
    this._sync();
    this._say(this.done
      ? 'End of the feed. ' + this.items.length + ' ' + this.noun + ' loaded.'
      : 'Loaded page ' + this.page + '. ' + this.items.length + ' ' + this.noun + ' so far.');
    if (!this.done) this._recheck();
    return { added: result.added, skipped: result.skipped, state: this.state };
  }

  appendItems(items) {
    const fresh = [];
    let skipped = 0;
    for (const item of Array.isArray(items) ? items : []) {
      if (!item || item.id === undefined || item.id === null) { skipped += 1; continue; }
      const key = String(item.id);
      if (this.seen.has(key)) { skipped += 1; continue; }
      this.seen.add(key);
      fresh.push(item);
    }
    this.duplicates += skipped;
    this.items.push(...fresh);
    if (this.list && this.renderItem && fresh.length) {
      const frag = typeof this.list.ownerDocument?.createDocumentFragment === 'function'
        ? this.list.ownerDocument.createDocumentFragment() : this.list;
      for (const item of fresh) frag.appendChild(this.renderItem(item));
      if (frag !== this.list) this.list.appendChild(frag);
    }
    this._sync();
    return { added: fresh.length, skipped };
  }

  handleError(err) {
    const message = err && err.message ? err.message : String(err || 'Unknown error');
    this.loading = false;
    this.error = message;
    this._sync();
    this._say('Could not load more ' + this.noun + '. ' + message + ' Use retry to try again.');
    return message;
  }

  retry() {
    if (!this.error) return Promise.resolve({ skipped: true, state: this.state });
    this.error = null;
    this._sync();
    return this.loadNextPage();
  }

  observeSentinel() {
    this._stopObserving();
    if (!this.sentinel) return false;
    if (typeof IntersectionObserver === 'function') {
      this._observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) this.loadNextPage();
      }, { root: this.root, rootMargin: this.rootMargin, threshold: 0 });
      this._observer.observe(this.sentinel);
      return true;
    }
    /* Fallback for very old browsers: check the sentinel position on scroll and resize. */
    if (typeof window === 'undefined') return false;
    this._onScroll = () => {
      const rect = this.sentinel.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 240) this.loadNextPage();
    };
    window.addEventListener('scroll', this._onScroll, { passive: true });
    window.addEventListener('resize', this._onScroll);
    this._onScroll();
    return true;
  }

  /* A sentinel that is still on screen after a batch will not fire again by itself. */
  _recheck() {
    if (this._observer && this.sentinel) {
      this._observer.unobserve(this.sentinel);
      this._observer.observe(this.sentinel);
    } else if (this._onScroll) {
      this._onScroll();
    }
  }

  _stopObserving() {
    if (this._observer) { this._observer.disconnect(); this._observer = null; }
    if (this._onScroll && typeof window !== 'undefined') {
      window.removeEventListener('scroll', this._onScroll);
      window.removeEventListener('resize', this._onScroll);
    }
    this._onScroll = null;
  }

  destroy() {
    this._token += 1;
    this._stopObserving();
  }

  _say(text) {
    if (this.status) this.status.textContent = text;
  }

  _sync() {
    if (this.spinner) this.spinner.hidden = !this.loading;
    if (this.retryButton) this.retryButton.hidden = !this.error;
    if (this.counter) this.counter.textContent = describeCount(this.items.length, this.total || this.items.length, this.noun);
    if (this.list && this.list.setAttribute) this.list.setAttribute('aria-busy', this.loading ? 'true' : 'false');
    if (this.sentinel) this.sentinel.hidden = this.done;
    if (this.onChange) this.onChange({ state: this.state, loaded: this.items.length, duplicates: this.duplicates, page: this.page, error: this.error });
  }
}

/* ---------- Demo wiring (browser only) ---------- */

function buildCard(doc, item) {
  const li = doc.createElement('li');
  li.className = 'ff-card';
  li.dataset.id = item.id;
  li.style.setProperty('--stripe', item.color || '#8b5cf6');
  
  const head = doc.createElement('div');
  head.className = 'ff-head';
  const id = doc.createElement('span');
  id.className = 'ff-id';
  id.textContent = item.id;
  const tag = doc.createElement('span');
  tag.className = 'ff-tag';
  tag.textContent = item.tag;
  head.append(id, tag);
  const title = doc.createElement('h3');
  title.className = 'ff-title';
  title.textContent = item.title;
  const sub = doc.createElement('p');
  sub.className = 'ff-sub';
  sub.textContent = item.subtitle;
  const stats = doc.createElement('dl');
  stats.className = 'ff-stats';
  for (const [label, value] of item.stats) {
    const box = doc.createElement('div');
    box.className = 'ff-stat';
    const dt = doc.createElement('dt');
    dt.textContent = label;
    const dd = doc.createElement('dd');
    dd.textContent = value;
    box.append(dt, dd);
    stats.appendChild(box);
  }
  const row = doc.createElement('div');
  row.className = 'ff-meter-row';
  const label = doc.createElement('span');
  label.textContent = item.meterLabel + ' ' + item.meter + '%';
  const meter = doc.createElement('div');
  meter.className = 'ff-meter';
  meter.setAttribute('role', 'img');
  meter.setAttribute('aria-label', item.meterLabel + ' ' + item.meter + ' percent');
  const fill = doc.createElement('span');
  fill.style.width = item.meter + '%';
  meter.appendChild(fill);
  row.append(label, meter);
  li.append(head, title, sub, stats, row);
  if (item.wave) {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'ff-wave');
    svg.setAttribute('viewBox', '0 0 200 30');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    let d = '';
    for (let x = 0; x <= 200; x += 4) {
      const y = 15 + Math.sin((x / 200) * Math.PI * 2 * (item.wave / 3)) * 11;
      d += (x === 0 ? 'M' : 'L') + x + ' ' + y.toFixed(1);
    }
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.6');
    svg.appendChild(path);
    li.appendChild(svg);
  }
  return li;
}

export function initDemo(doc = document) {
  const q = (name) => doc.querySelector('[data-' + name + ']');
  const list = q('feed');
  if (!list) return null;
  const api = createMockApi();
  const feed = new NeurotechInterfaceInfiniteFeed({
    fetchPage: (page) => api.fetchPage(page),
    list,
    sentinel: q('sentinel'),
    spinner: q('spinner'),
    retryButton: q('retry'),
    counter: q('counter'),
    status: q('status'),
    renderItem: (item) => buildCard(doc, item),
    onChange: (s) => {
      const dup = q('dupes');
      if (dup) dup.textContent = String(s.duplicates);
      const end = q('end');
      if (end) end.hidden = s.state !== 'done';
      const err = q('error-text');
      if (err) err.textContent = s.error || '';
      const box = q('error-box');
      if (box) box.hidden = !s.error;
      list.parentElement.dataset.state = s.state;
    }
  });
  const failBtn = q('fail');
  if (failBtn) {
    failBtn.addEventListener('click', () => {
      api.failNext(1);
      failBtn.setAttribute('aria-pressed', 'true');
      const note = q('status');
      if (note) note.textContent = 'The next batch will fail. Scroll down to see the retry control.';
    });
  }
  const retry = q('retry');
  if (retry) retry.addEventListener('click', () => { if (failBtn) failBtn.setAttribute('aria-pressed', 'false'); feed.retry(); });

  const top = q('top');
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const heading = doc.getElementById('top');
  const goTop = (event) => {
    if (event) event.preventDefault();
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    if (heading) heading.focus({ preventScroll: true });
  };
  if (top) {
    top.addEventListener('click', goTop);
    const toggle = () => { top.hidden = window.scrollY < 600; };
    window.addEventListener('scroll', toggle, { passive: true });
    toggle();
  }
  const endTop = q('end-top');
  if (endTop) endTop.addEventListener('click', goTop);

  feed.observeSentinel();
  feed.loadNextPage();
  return feed;
}

if (typeof document !== 'undefined' && document.querySelector('[data-feed]')) {
  initDemo(document);
}
