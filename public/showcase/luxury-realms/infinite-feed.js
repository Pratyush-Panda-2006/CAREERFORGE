/* Luxury Realms - infinite scroll feed.
   Engine: paginated mock API, sentinel observer, dedupe, error and retry recovery.
   The engine has no DOM dependency: rendering and the observer are injected. */

export const ITEM_BUILDER = (i) => {
  const homes = ['Clifftop villa', 'Lakeside chateau', 'Skyline penthouse', 'Vineyard estate', 'Island retreat', 'Alpine chalet', 'Harbour townhouse'];
  const places = ['Amalfi', 'Lake Como', 'Monaco', 'Napa Valley', 'Santorini', 'Zermatt', 'Cap Ferrat', 'Marbella'];
  const kind = ['Sale', 'Charter', 'Off-market', 'New'];
  const price = (2.4 + ((i * 37) % 90) / 10).toFixed(1);
  return {
    id: 'res-' + String(i + 1).padStart(3, '0'),
    title: homes[i % homes.length] + ', ' + places[(i * 3) % places.length],
    meta: (3 + (i % 6)) + ' suites - ' + (420 + ((i * 29) % 700)) + ' sq m - ref LR-' + (1100 + i),
    tag: kind[i % kind.length],
    tone: ['a', 'b', 'd', 'c'][i % 4],
    value: '$' + price + 'M'
  };
};

export function buildItem(index) {
  return ITEM_BUILDER(index);
}

export function normalizeError(err) {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err.trim();
  return 'The collection could not be loaded.';
}

/* Deterministic paginated API. Every page after the first repeats the last row
   of the previous page, like an offset API where new rows shift the window. */
export function createMockApi(options = {}) {
  const total = Number.isInteger(options.total) && options.total >= 0 ? options.total : 72;
  const latency = Number.isFinite(options.latency) && options.latency >= 0 ? options.latency : 450;
  const wait = options.wait || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let failures = 0;
  let calls = 0;

  return {
    total,
    get calls() { return calls; },
    failNext(count = 1) { failures += Math.max(0, count | 0); },
    pendingFailures() { return failures; },
    async fetchPage(page, pageSize) {
      calls += 1;
      if (latency > 0) await wait(latency);
      if (failures > 0) {
        failures -= 1;
        throw new Error('Registry temporarily unavailable');
      }
      if (!Number.isInteger(page) || page < 1) throw new RangeError('page must be a positive integer');
      const start = Math.max(0, (page - 1) * pageSize - (page > 1 ? 1 : 0));
      const end = Math.min(total, page * pageSize);
      const items = [];
      for (let i = start; i < end; i += 1) items.push(buildItem(i));
      return { page, items, hasMore: end < total };
    }
  };
}

export class LuxuryRealmsInfiniteFeed {
  constructor(options = {}) {
    this.fetchPage = options.fetchPage;
    this.pageSize = Number.isInteger(options.pageSize) && options.pageSize > 0 ? options.pageSize : 8;
    this.sentinel = options.sentinel || null;
    this.rootMargin = options.rootMargin || '240px 0px';
    this.ObserverImpl = options.ObserverImpl !== undefined
      ? options.ObserverImpl
      : (typeof IntersectionObserver !== 'undefined' ? IntersectionObserver : null);
    this.onAppend = options.onAppend || (() => {});
    this.onState = options.onState || (() => {});
    this.items = [];
    this.seen = new Set();
    this.page = 1;
    this.loading = false;
    this.done = false;
    this.error = null;
    this.duplicatesSkipped = 0;
    this.observer = null;
    this.generation = 0;
    if (typeof this.fetchPage !== 'function') throw new TypeError('fetchPage must be a function');
  }

  get status() {
    if (this.error) return 'error';
    if (this.loading) return 'loading';
    if (this.done) return 'done';
    return 'idle';
  }

  emit() {
    this.onState({
      status: this.status,
      count: this.items.length,
      duplicates: this.duplicatesSkipped,
      error: this.error,
      page: this.page
    });
  }

  appendItems(items) {
    if (!Array.isArray(items)) return [];
    const added = [];
    for (const item of items) {
      if (!item || item.id === undefined || item.id === null) continue;
      if (this.seen.has(item.id)) {
        this.duplicatesSkipped += 1;
        continue;
      }
      this.seen.add(item.id);
      this.items.push(item);
      added.push(item);
    }
    if (added.length) this.onAppend(added, this.items.length);
    return added;
  }

  handleError(err) {
    this.loading = false;
    this.error = normalizeError(err);
    this.emit();
    return this.error;
  }

  async loadNextPage() {
    if (this.loading || this.done || this.error) return null;
    this.loading = true;
    const generation = this.generation;
    this.emit();
    let result;
    try {
      result = await this.fetchPage(this.page, this.pageSize);
    } catch (err) {
      if (generation !== this.generation) return null;
      this.handleError(err);
      return null;
    }
    if (generation !== this.generation) return null;
    const added = this.appendItems(result && result.items);
    this.page += 1;
    this.loading = false;
    if (!result || !result.hasMore) this.done = true;
    this.emit();
    this.rewatch();
    return added;
  }

  async retry() {
    if (!this.error) return null;
    this.error = null;
    return this.loadNextPage();
  }

  reset() {
    this.generation += 1;
    this.items = [];
    this.seen = new Set();
    this.page = 1;
    this.loading = false;
    this.done = false;
    this.error = null;
    this.duplicatesSkipped = 0;
    this.emit();
  }

  observeSentinel() {
    if (this.observer) return this.observer;
    if (!this.sentinel || typeof this.ObserverImpl !== 'function') return null;
    this.observer = new this.ObserverImpl((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) this.loadNextPage();
    }, { rootMargin: this.rootMargin });
    this.observer.observe(this.sentinel);
    return this.observer;
  }

  /* An observer only fires on a change, so after a page that did not push the
     sentinel out of range we re-observe to get a fresh intersection callback. */
  rewatch() {
    if (!this.observer || this.done || this.error) return;
    this.observer.unobserve(this.sentinel);
    this.observer.observe(this.sentinel);
  }

  disconnect() {
    if (this.observer) this.observer.disconnect();
    this.observer = null;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function boot() {
  const list = document.getElementById('lrm-list');
  const sentinel = document.getElementById('lrm-sentinel');
  const countEl = document.getElementById('lrm-count');
  const statusEl = document.getElementById('lrm-status');
  const retryBtn = document.getElementById('lrm-retry');
  const failBtn = document.getElementById('lrm-fail');
  const resetBtn = document.getElementById('lrm-reset');
  const loader = document.getElementById('lrm-loader');
  const moreBtn = document.getElementById('lrm-more');
  if (!list || !sentinel) return null;

  const api = createMockApi({ total: 72, latency: 450 });
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const feed = new LuxuryRealmsInfiniteFeed({
    fetchPage: (page, size) => api.fetchPage(page, size),
    pageSize: 8,
    sentinel,
    onAppend(added) {
      const html = added.map((item) => (
        '<li class="card" data-id="' + escapeHtml(item.id) + '"' + (reduce ? '' : ' data-enter') + '>' +
        '<span class="tag tag-' + escapeHtml(item.tone) + '">' + escapeHtml(item.tag) + '</span>' +
        '<div class="card-body"><h3>' + escapeHtml(item.title) + '</h3><p>' + escapeHtml(item.meta) + '</p></div>' +
        '<span class="value">' + escapeHtml(item.value) + '</span></li>'
      )).join('');
      list.insertAdjacentHTML('beforeend', html);
    },
    onState(state) {
      countEl.textContent = state.count + ' loaded';
      list.setAttribute('aria-busy', state.status === 'loading' ? 'true' : 'false');
      loader.hidden = state.status !== 'loading';
      retryBtn.hidden = state.status !== 'error';
      moreBtn.hidden = !(state.status === 'idle' && !feed.observer);
      if (state.status === 'loading') statusEl.textContent = 'Opening the next set of residences.';
      else if (state.status === 'error') statusEl.textContent = state.error.replace(/[.\s]+$/, '') + '. Press retry to continue from page ' + state.page + '.';
      else if (state.status === 'done') statusEl.textContent = 'That completes the current collection.' + ' ' + state.count + ' items, ' + state.duplicates + ' repeated rows skipped.';
      else statusEl.textContent = state.count + ' items loaded. Scroll for more.';
    }
  });

  retryBtn.addEventListener('click', () => feed.retry());
  moreBtn.addEventListener('click', () => feed.loadNextPage());
  failBtn.addEventListener('click', () => {
    api.failNext(1);
    failBtn.setAttribute('aria-pressed', 'true');
    statusEl.textContent = 'The next page request will fail once.';
    failBtn.dataset.armed = 'true';
  });
  resetBtn.addEventListener('click', () => {
    list.innerHTML = '';
    feed.reset();
    failBtn.setAttribute('aria-pressed', 'false');
    feed.loadNextPage();
  });
  const origHandle = feed.handleError.bind(feed);
  feed.handleError = (err) => {
    failBtn.setAttribute('aria-pressed', 'false');
    return origHandle(err);
  };

  feed.observeSentinel();
  feed.loadNextPage();
  window.LuxuryRealmsInfiniteFeedInstance = feed;
  return feed;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
