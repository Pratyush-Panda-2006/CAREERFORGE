/*
 * Pet Adoption Haven - infinite scroll feed
 *
 * Pure paging logic (seeded mock API, de-duplication, load state machine) is
 * exported so it can be tested in Node. The DOM class at the bottom wires it
 * to an IntersectionObserver sentinel and a back-to-top anchor.
 */

// ---------------------------------------------------------------- domain data
export const ID_PREFIX = 'PAW';
export const NOUN = 'pet';
export const NOUN_PLURAL = 'pets';
export const FAIL_LABEL = 'Simulate a network error';
export const FAIL_ARMED_LABEL = 'Next load will fail (tap to cancel)';

const NAMES = ['Biscuit', 'Juniper', 'Mochi', 'Rocket', 'Pepper', 'Olive', 'Waffles', 'Sage', 'Bruno', 'Clover', 'Nimbus', 'Tofu', 'Maple', 'Ziggy', 'Hazel', 'Pickles'];
const KINDS = [
  ['Dog', ['Beagle mix', 'Labrador mix', 'Terrier mix', 'Greyhound', 'Shepherd mix'], '\uD83D\uDC15'],
  ['Cat', ['Tabby', 'Calico', 'Siamese mix', 'Black shorthair', 'Maine Coon mix'], '\uD83D\uDC08'],
  ['Rabbit', ['Lop-eared', 'Dutch', 'Lionhead'], '\uD83D\uDC07']
];
const SHELTERS = ['Riverbend Rescue', 'Second Chance Barn', 'Harbor Paws', 'Willow Lane Shelter', 'North Hill Foster'];
const STATUS = [
  ['Available', 'ok'],
  ['Meet & greet', 'info'],
  ['Foster needed', 'warn'],
  ['Adoption pending', 'bad']
];

export function makeItem(index, rng) {
  const kind = pick(rng, KINDS);
  const name = pick(rng, NAMES);
  const status = pick(rng, STATUS);
  const years = between(rng, 0, 11);
  const months = between(rng, 1, 11);
  return {
    title: name + ' the ' + kind[1][Math.floor(rng() * kind[1].length)].toLowerCase(),
    subtitle: kind[0] + ' at ' + pick(rng, SHELTERS),
    badge: status[0],
    tone: status[1],
    glyph: kind[2],
    stats: [
      ['Age', years === 0 ? months + ' mo' : years + ' yr'],
      ['Weight', between(rng, 2, 32) + ' kg'],
      ['Vaccinated', rng() > 0.2 ? 'Yes' : 'Due soon'],
      ['Good with kids', rng() > 0.35 ? 'Yes' : 'Unknown']
    ]
  };
}

export const PAGE_SIZE = 9;
export const TOTAL_PAGES = 12;
export const PAGE_OVERLAP = 2;
export const TOTAL_ITEMS = PAGE_SIZE * TOTAL_PAGES;
export const FEED_SEED = 2210;
export const BACK_TO_TOP_OFFSET = 320;

// ------------------------------------------------------------------ pure core
export function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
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

export function pick(rng, list) {
  return list[Math.floor(rng() * list.length) % list.length];
}

export function between(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Deterministic item for a zero based global index. */
export function buildItem(index) {
  const rng = mulberry32(FEED_SEED + index * 7919);
  const item = makeItem(index, rng);
  item.id = ID_PREFIX + '-' + String(index + 1).padStart(4, '0');
  item.index = index;
  return item;
}

/**
 * One page of the mock API. Pages are 1 based. Every page after the first
 * repeats the last PAGE_OVERLAP items of the previous page, like a real
 * cursor API that re-sends boundary rows, so the feed has to de-duplicate.
 */
export function buildPage(page, pageSize = PAGE_SIZE, totalPages = TOTAL_PAGES) {
  const total = pageSize * totalPages;
  if (!Number.isInteger(page) || page < 1 || page > totalPages) {
    return { page, items: [], hasMore: false, total };
  }
  const first = (page - 1) * pageSize - (page > 1 ? PAGE_OVERLAP : 0);
  const last = page * pageSize;
  const items = [];
  for (let i = first; i < last; i += 1) items.push(buildItem(i));
  return { page, items, hasMore: page < totalPages, total };
}

/** Split incoming items into new ones and ones that were already shown. */
export function splitDuplicates(knownIds, items) {
  const seen = new Set(knownIds);
  const fresh = [];
  let duplicates = 0;
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || seen.has(item.id)) {
      duplicates += 1;
      continue;
    }
    seen.add(item.id);
    fresh.push(item);
  }
  return { fresh, duplicates };
}

export function shouldShowBackToTop(scrollY, offset = BACK_TO_TOP_OFFSET) {
  return Number.isFinite(scrollY) && scrollY > offset;
}

export function describeProgress(shown, total) {
  if (!total) return 'No ' + NOUN_PLURAL + ' yet';
  return 'Showing ' + shown + ' of ' + total + ' ' + NOUN_PLURAL;
}

export function describeLoad(pageNumber, freshCount, duplicates) {
  let text = 'Page ' + pageNumber + ' loaded, ' + freshCount + ' new ' + (freshCount === 1 ? NOUN : NOUN_PLURAL);
  if (duplicates > 0) text += ', ' + duplicates + ' repeated skipped';
  return text + '.';
}

/**
 * Mock paginated API. delay is in ms (0 resolves on the next microtask).
 * failNext() makes the next request reject once.
 */
export function createMockApi({ delay = 450, pageSize = PAGE_SIZE, totalPages = TOTAL_PAGES } = {}) {
  let failures = 0;
  const log = [];
  return {
    log,
    failNext(count = 1) {
      failures += count;
    },
    pendingFailures() {
      return failures;
    },
    cancelFailure() {
      failures = 0;
    },
    fetchPage(page) {
      log.push(page);
      return new Promise((resolve, reject) => {
        const finish = () => {
          if (failures > 0) {
            failures -= 1;
            reject(new Error('Request failed (HTTP 503) for page ' + page));
            return;
          }
          resolve(buildPage(page, pageSize, totalPages));
        };
        if (delay > 0) setTimeout(finish, delay);
        else Promise.resolve().then(finish);
      });
    }
  };
}

/**
 * Load state machine. status: idle | loading | error | done.
 * A page is never requested twice in parallel, an error stops automatic
 * loading until retry() is called, and a stale response (after destroy) is
 * ignored.
 */
export class FeedController {
  constructor({ fetchPage, onAppend, onError, onChange } = {}) {
    if (typeof fetchPage !== 'function') throw new TypeError('fetchPage must be a function');
    this.fetchPage = fetchPage;
    this.onAppend = onAppend || (() => {});
    this.onError = onError || (() => {});
    this.onChange = onChange || (() => {});
    this.items = [];
    this.ids = new Set();
    this.nextPage = 1;
    this.pagesLoaded = 0;
    this.duplicatesSkipped = 0;
    this.total = 0;
    this.status = 'idle';
    this.error = null;
    this.destroyed = false;
    this._ticket = 0;
  }

  get count() {
    return this.items.length;
  }

  async loadNextPage() {
    if (this.destroyed) return { loaded: false, reason: 'destroyed' };
    if (this.status !== 'idle') return { loaded: false, reason: this.status };
    const ticket = (this._ticket += 1);
    const page = this.nextPage;
    this.status = 'loading';
    this.error = null;
    this.onChange(this);
    let response;
    try {
      response = await this.fetchPage(page);
      if (!response || !Array.isArray(response.items)) throw new TypeError('Malformed page response');
    } catch (err) {
      if (this.destroyed || ticket !== this._ticket) return { loaded: false, reason: 'stale' };
      this.status = 'error';
      this.error = err instanceof Error ? err.message : String(err);
      this.onError(err, this);
      this.onChange(this);
      return { loaded: false, reason: 'error' };
    }
    if (this.destroyed || ticket !== this._ticket) return { loaded: false, reason: 'stale' };
    const { fresh, duplicates } = splitDuplicates(this.ids, response.items);
    for (const item of fresh) {
      this.ids.add(item.id);
      this.items.push(item);
    }
    this.duplicatesSkipped += duplicates;
    this.nextPage = page + 1;
    this.pagesLoaded += 1;
    if (Number.isFinite(response.total)) this.total = response.total;
    this.status = response.hasMore === false ? 'done' : 'idle';
    this.onAppend(fresh, { page, duplicates, controller: this });
    this.onChange(this);
    return { loaded: true, page, fresh: fresh.length, duplicates };
  }

  async retry() {
    if (this.destroyed || this.status !== 'error') return { loaded: false, reason: this.status };
    this.status = 'idle';
    this.error = null;
    return this.loadNextPage();
  }

  reset() {
    this._ticket += 1;
    this.items = [];
    this.ids = new Set();
    this.nextPage = 1;
    this.pagesLoaded = 0;
    this.duplicatesSkipped = 0;
    this.total = 0;
    this.status = 'idle';
    this.error = null;
    this.onChange(this);
  }

  destroy() {
    this.destroyed = true;
    this._ticket += 1;
  }
}

// -------------------------------------------------------------------- DOM glue

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class PetAdoptionHavenInfiniteFeed {
  constructor(root, options = {}) {
    this.root = root;
    this.list = root.querySelector('[data-feed-list]');
    this.sentinel = root.querySelector('[data-sentinel]');
    this.topSentinel = root.querySelector('[data-top-sentinel]');
    this.spinner = root.querySelector('[data-spinner]');
    this.skeleton = root.querySelector('[data-skeleton]');
    this.errorBox = root.querySelector('[data-error]');
    this.errorText = root.querySelector('[data-error-text]');
    this.retryBtn = root.querySelector('[data-retry]');
    this.failBtn = root.querySelector('[data-simulate-error]');
    this.loadMoreBtn = root.querySelector('[data-load-more]');
    this.endNote = root.querySelector('[data-end]');
    this.counter = root.querySelector('[data-count]');
    this.dupLabel = root.querySelector('[data-dups]');
    this.live = root.querySelector('[data-live]');
    this.backTop = root.querySelector('[data-back-to-top]');
    this.heading = root.querySelector('[data-feed-heading]');
    this.reducedMotion =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : { matches: false };
    this.api = options.api || createMockApi({ delay: options.delay });
    this.observer = null;
    this.topObserver = null;
    this.controller = new FeedController({
      fetchPage: (page) => this.api.fetchPage(page),
      onAppend: (items, info) => this.appendItems(items, info),
      onError: (err) => this.handleError(err),
      onChange: () => this.syncChrome()
    });
    this._bind();
    this.syncChrome();
    this.observeSentinel();
    this._observeTop();
  }

  _bind() {
    this._onRetry = () => this.retry();
    this._onFail = () => this.toggleFailure();
    this._onMore = () => this.loadNextPage();
    this._onTop = () => this.scrollToTop();
    this._onScroll = () => this._updateBackTop(shouldShowBackToTop(window.scrollY));
    if (this.retryBtn) this.retryBtn.addEventListener('click', this._onRetry);
    if (this.failBtn) this.failBtn.addEventListener('click', this._onFail);
    if (this.loadMoreBtn) this.loadMoreBtn.addEventListener('click', this._onMore);
    if (this.backTop) this.backTop.addEventListener('click', this._onTop);
    if (typeof IntersectionObserver === 'undefined') {
      window.addEventListener('scroll', this._onScroll, { passive: true });
    }
  }

  /** Watch the bottom sentinel. Calling it again re-arms the observer so a sentinel that is still visible fires once more. */
  observeSentinel() {
    if (!this.sentinel) return false;
    if (typeof IntersectionObserver === 'undefined') {
      if (this.loadMoreBtn) this.loadMoreBtn.hidden = false;
      return false;
    }
    if (this.observer) this.observer.disconnect();
    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) this.loadNextPage();
      },
      { root: null, rootMargin: '0px 0px 240px 0px', threshold: 0 }
    );
    this.observer.observe(this.sentinel);
    return true;
  }

  _observeTop() {
    if (!this.topSentinel || typeof IntersectionObserver === 'undefined') return;
    this.topObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        this._updateBackTop(!entry.isIntersecting && window.scrollY > 0);
      },
      { threshold: 0 }
    );
    this.topObserver.observe(this.topSentinel);
  }

  _updateBackTop(visible) {
    if (this.backTop) this.backTop.classList.toggle('is-visible', Boolean(visible));
  }

  async loadNextPage() {
    const result = await this.controller.loadNextPage();
    return result;
  }

  retry() {
    return this.controller.retry();
  }

  toggleFailure() {
    const armed = this.api.pendingFailures() > 0;
    if (armed) this.api.cancelFailure();
    else this.api.failNext(1);
    this.syncChrome();
  }

  /** Render freshly loaded items and re-arm the sentinel. */
  appendItems(items, info = {}) {
    if (!this.list) return;
    const frag = document.createDocumentFragment();
    for (const item of items) frag.appendChild(this._renderItem(item));
    this.list.appendChild(frag);
    if (this.live && info.page) {
      this.live.textContent = describeLoad(info.page, items.length, info.duplicates || 0);
    }
    // The sentinel may still be on screen after a short page: re-arm so we keep filling the viewport.
    if (this.controller.status === 'idle') this.observeSentinel();
  }

  handleError(err) {
    const message = err instanceof Error ? err.message : String(err);
    if (this.errorText) this.errorText.textContent = message;
    if (this.live) this.live.textContent = 'Loading failed. ' + message + ' Use Retry to try again.';
    this.syncChrome();
    if (this.retryBtn && this.errorBox && !this.errorBox.hidden) this.retryBtn.focus({ preventScroll: true });
  }

  scrollToTop() {
    const behavior = this.reducedMotion.matches ? 'auto' : 'smooth';
    window.scrollTo({ top: 0, behavior });
    if (this.heading) this.heading.focus({ preventScroll: true });
  }

  syncChrome() {
    const c = this.controller;
    const loading = c.status === 'loading';
    const failed = c.status === 'error';
    const done = c.status === 'done';
    this.root.setAttribute('aria-busy', loading ? 'true' : 'false');
    this.root.dataset.status = c.status;
    if (this.list) this.list.setAttribute('aria-busy', loading ? 'true' : 'false');
    if (this.spinner) this.spinner.hidden = !loading;
    if (this.skeleton) this.skeleton.hidden = !loading;
    if (this.errorBox) this.errorBox.hidden = !failed;
    if (this.endNote) this.endNote.hidden = !done;
    if (this.counter) this.counter.textContent = describeProgress(c.count, c.total || TOTAL_ITEMS);
    if (this.dupLabel) this.dupLabel.textContent = c.duplicatesSkipped + ' repeats skipped';
    if (this.sentinel) this.sentinel.hidden = done;
    if (this.loadMoreBtn && typeof IntersectionObserver === 'undefined') {
      this.loadMoreBtn.hidden = done || failed;
      this.loadMoreBtn.disabled = loading;
    }
    if (this.failBtn) {
      const armed = this.api.pendingFailures() > 0;
      this.failBtn.setAttribute('aria-pressed', armed ? 'true' : 'false');
      this.failBtn.textContent = armed ? FAIL_ARMED_LABEL : FAIL_LABEL;
    }
  }

  _renderItem(item) {
    const li = el('li', 'feed-item');
    li.dataset.id = item.id;
    li.dataset.tone = item.tone;
    const mark = el('span', 'item-mark', item.glyph);
    mark.setAttribute('aria-hidden', 'true');
    const body = el('div', 'item-body');
    const head = el('div', 'item-head');
    head.appendChild(el('span', 'item-id', item.id));
    head.appendChild(el('span', 'item-badge', item.badge));
    body.appendChild(head);
    body.appendChild(el('h3', 'item-title', item.title));
    body.appendChild(el('p', 'item-sub', item.subtitle));
    const stats = el('dl', 'item-stats');
    for (const [label, value] of item.stats) {
      const wrap = el('div');
      wrap.appendChild(el('dt', null, label));
      wrap.appendChild(el('dd', null, value));
      stats.appendChild(wrap);
    }
    body.appendChild(stats);
    li.appendChild(mark);
    li.appendChild(body);
    return li;
  }

  destroy() {
    this.controller.destroy();
    if (this.observer) this.observer.disconnect();
    if (this.topObserver) this.topObserver.disconnect();
    if (this.retryBtn) this.retryBtn.removeEventListener('click', this._onRetry);
    if (this.failBtn) this.failBtn.removeEventListener('click', this._onFail);
    if (this.loadMoreBtn) this.loadMoreBtn.removeEventListener('click', this._onMore);
    if (this.backTop) this.backTop.removeEventListener('click', this._onTop);
    if (typeof window !== 'undefined') window.removeEventListener('scroll', this._onScroll);
  }
}

if (typeof document !== 'undefined') {
  const boot = () => {
    const root = document.querySelector('[data-infinite-feed]');
    if (root) window.infiniteFeed = new PetAdoptionHavenInfiniteFeed(root);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
