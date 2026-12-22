/* VitalityAI — infinite scroll feed.
 * Pure engine pieces (item builder, mock API, feed class) have no hard DOM
 * dependency so they can be tested in Node; the browser wiring is at the end. */

export const PAGE_SIZE = 12;
export const TOTAL_ITEMS = 96;
export const OVERLAP = 2;

const DOMAIN = {
  tags: ["Sleep","Movement","Recovery"],
  a: ["Deep sleep","Resting heart rate","Evening walk","Hydration streak","Morning light","Breathwork","Step cadence","HRV trend"],
  b: ["improved after a lighter dinner","dipped on a late screen night","held steady all week","rebounded after a rest day","peaked after a long walk","settled with a cooler bedroom","rose with earlier daylight","stayed in your usual range"],
  metaLabel: "Score",
  lo: 52,
  hi: 97,
  pre: "",
  suf: "/100",
  thousands: false,
  blurbs: ["A small change worth keeping an eye on across the next few days.","Compared with your own 30-day baseline, not with other people.","Pairs well with your usual ten-minute stretch before bed.","No action needed; this is just a note for your journal.","Your device noticed this pattern on four of the last seven days.","Share it with your coach if you would like a second opinion."]
};

/** Small deterministic hash so the same index always yields the same item. */
function hash(n) {
  let x = (n + 1) * 2654435761;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519);
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

function formatMeta(value) {
  const shown = DOMAIN.thousands ? value.toLocaleString('en-US') : String(value);
  return DOMAIN.metaLabel + ': ' + DOMAIN.pre + shown + DOMAIN.suf;
}

export function buildItem(index) {
  const r = hash(index);
  const r2 = hash(index + 7919);
  const value = DOMAIN.lo + Math.floor(r * (DOMAIN.hi - DOMAIN.lo + 1));
  return {
    id: 'hea-' + String(index + 1).padStart(4, '0'),
    index,
    tag: DOMAIN.tags[index % DOMAIN.tags.length],
    title: DOMAIN.a[Math.floor(r * 1000) % DOMAIN.a.length] + ' ' + DOMAIN.b[(index * 3 + Math.floor(r2 * 100)) % DOMAIN.b.length],
    blurb: DOMAIN.blurbs[Math.floor(r2 * 1000) % DOMAIN.blurbs.length],
    meta: formatMeta(value),
    value
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Paginated mock API. Every third page re-sends the last OVERLAP items of the
 * previous page, like a cursor that was not advanced precisely, so the feed
 * has real duplicates to remove. Page ends always line up, so nothing is skipped.
 */
export function createMockApi(options = {}) {
  const total = options.total ?? TOTAL_ITEMS;
  const pageSize = options.pageSize ?? PAGE_SIZE;
  const overlap = options.overlap ?? OVERLAP;
  const delay = options.delay ?? (() => sleep(options.latency ?? 650));
  let pendingFailures = 0;
  return {
    total,
    pageSize,
    failNext(count = 1) {
      pendingFailures += count;
    },
    get pendingFailures() {
      return pendingFailures;
    },
    async fetchPage(page) {
      await delay();
      if (!Number.isInteger(page) || page < 0) {
        throw new RangeError('Page must be a non-negative integer');
      }
      if (pendingFailures > 0) {
        pendingFailures -= 1;
        throw new Error('Simulated network error while loading page ' + (page + 1));
      }
      const end = Math.min(page * pageSize + pageSize, total);
      const start = Math.max(0, Math.min(page * pageSize - (page > 0 && page % 3 === 0 ? overlap : 0), end));
      const items = [];
      for (let i = start; i < end; i += 1) items.push(buildItem(i));
      return { items, page, total, hasMore: end < total };
    }
  };
}

/** Builds one feed card with DOM methods only (no innerHTML). */
export function renderItem(doc, item) {
  const li = doc.createElement('li');
  li.className = 'feed-card';
  li.setAttribute('data-id', item.id);
  const tag = doc.createElement('span');
  tag.className = 'feed-tag';
  tag.textContent = item.tag;
  const title = doc.createElement('h3');
  title.textContent = item.title;
  const blurb = doc.createElement('p');
  blurb.textContent = item.blurb;
  const meta = doc.createElement('p');
  meta.className = 'feed-meta';
  meta.textContent = item.meta + ' · #' + (item.index + 1);
  li.appendChild(tag);
  li.appendChild(title);
  li.appendChild(blurb);
  li.appendChild(meta);
  return li;
}

export class HealthVitalityInfiniteFeed {
  /**
   * @param {object} options
   * @param {(page:number)=>Promise<{items:object[],hasMore:boolean,total?:number}>} options.fetchPage
   * @param {object} [options.elements] list, sentinel, status, spinner, errorPanel, errorText, retryButton, counter, topButton, topSentinel
   */
  constructor(options = {}) {
    if (typeof options.fetchPage !== 'function') throw new TypeError('fetchPage is required');
    this.fetchPage = options.fetchPage;
    this.els = options.elements || {};
    this.doc = options.document || globalThis.document;
    this.ObserverCtor = options.IntersectionObserver || globalThis.IntersectionObserver;
    this.win = options.window || globalThis.window;
    this.reducedMotion = Boolean(options.reducedMotion);
    this.rootMargin = options.rootMargin || '240px 0px';
    this.items = [];
    this.seen = new Set();
    this.page = 0;
    this.total = null;
    this.loading = false;
    this.done = false;
    this.error = null;
    this.duplicatesSkipped = 0;
    this.observer = null;
    this.topObserver = null;
  }

  get stats() {
    return {
      count: this.items.length,
      total: this.total,
      page: this.page,
      duplicatesSkipped: this.duplicatesSkipped,
      loading: this.loading,
      done: this.done,
      error: this.error ? this.error.message : null
    };
  }

  /** Loads the next page unless a load is running, the feed is finished or an error awaits a retry. */
  async loadNextPage() {
    if (this.loading || this.done || this.error) return { skipped: true };
    this.loading = true;
    this.render();
    try {
      const response = await this.fetchPage(this.page);
      if (!response || !Array.isArray(response.items)) throw new TypeError('Malformed page response');
      const before = this.duplicatesSkipped;
      const added = this.appendItems(response.items);
      this.page += 1;
      if (typeof response.total === 'number') this.total = response.total;
      if (!response.hasMore) this.done = true;
      this.announce(
        added + ' more insights loaded' +
          (this.duplicatesSkipped > before ? ', ' + (this.duplicatesSkipped - before) + ' duplicate skipped' : '') +
          (this.done ? '. End of the feed.' : '.')
      );
      return { added, duplicates: this.duplicatesSkipped - before, done: this.done };
    } catch (err) {
      this.handleError(err);
      return { error: true };
    } finally {
      this.loading = false;
      this.render();
      this.rearmSentinel();
    }
  }

  /** Adds items whose id has not been seen yet and returns how many were added. */
  appendItems(items) {
    let added = 0;
    for (const item of items) {
      if (!item || item.id === undefined || item.id === null) continue;
      if (this.seen.has(item.id)) {
        this.duplicatesSkipped += 1;
        continue;
      }
      this.seen.add(item.id);
      this.items.push(item);
      added += 1;
      if (this.els.list && this.doc) this.els.list.appendChild(renderItem(this.doc, item));
    }
    return added;
  }

  handleError(err) {
    this.error = err instanceof Error ? err : new Error(String(err));
    this.announce('Could not load more insights. ' + this.error.message);
    this.render();
    return this.error;
  }

  /** Clears the error and tries the same page again. */
  retry() {
    if (!this.error) return Promise.resolve({ skipped: true });
    this.error = null;
    return this.loadNextPage();
  }

  /** Starts watching the bottom sentinel. Returns false when IntersectionObserver is unavailable. */
  observeSentinel() {
    const { sentinel } = this.els;
    if (!sentinel || typeof this.ObserverCtor !== 'function') return false;
    if (this.observer) this.observer.disconnect();
    this.observer = new this.ObserverCtor(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) this.loadNextPage();
      },
      { rootMargin: this.rootMargin }
    );
    this.observer.observe(sentinel);
    return true;
  }

  /** The observer only reports changes, so re-observe to catch a sentinel that is still in view after a load. */
  rearmSentinel() {
    if (!this.observer || this.done || this.error || !this.els.sentinel) return;
    this.observer.unobserve(this.els.sentinel);
    this.observer.observe(this.els.sentinel);
  }

  /** Shows the back-to-top button once the top sentinel has scrolled out of view. */
  observeBackToTop() {
    const { topSentinel, topButton } = this.els;
    if (!topSentinel || !topButton || typeof this.ObserverCtor !== 'function') return false;
    if (this.topObserver) this.topObserver.disconnect();
    this.topObserver = new this.ObserverCtor((entries) => {
      const last = entries[entries.length - 1];
      this.setTopVisible(!last.isIntersecting);
    });
    this.topObserver.observe(topSentinel);
    return true;
  }

  setTopVisible(visible) {
    if (!this.els.topButton) return;
    this.els.topButton.hidden = !visible;
  }

  scrollToTop() {
    if (this.win && typeof this.win.scrollTo === 'function') {
      this.win.scrollTo({ top: 0, behavior: this.reducedMotion ? 'auto' : 'smooth' });
    }
    if (this.els.heading && typeof this.els.heading.focus === 'function') {
      this.els.heading.focus({ preventScroll: true });
    }
  }

  announce(message) {
    if (this.els.status) this.els.status.textContent = message;
  }

  render() {
    const { spinner, errorPanel, errorText, counter, list, sentinel } = this.els;
    if (spinner) spinner.hidden = !this.loading;
    if (list) list.setAttribute('aria-busy', this.loading ? 'true' : 'false');
    if (errorPanel) errorPanel.hidden = !this.error;
    if (errorText && this.error) errorText.textContent = this.error.message;
    if (sentinel) sentinel.hidden = this.done;
    if (counter) {
      const shown = this.items.length;
      const of = this.total ? ' of ' + this.total : '';
      const dups = this.duplicatesSkipped ? ' · ' + this.duplicatesSkipped + ' duplicates skipped' : '';
      counter.textContent = shown + of + ' insights' + dups + (this.done ? ' · all loaded' : '');
    }
  }

  destroy() {
    if (this.observer) this.observer.disconnect();
    if (this.topObserver) this.topObserver.disconnect();
    this.observer = null;
    this.topObserver = null;
  }
}

/* Browser wiring: only runs when the page contains the feed markup. */
if (typeof document !== 'undefined' && document.querySelector('[data-infinite-feed]')) {
  const $ = (id) => document.getElementById(id);
  const api = createMockApi();
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const feed = new HealthVitalityInfiniteFeed({
    fetchPage: (page) => api.fetchPage(page),
    reducedMotion: reduced,
    elements: {
      list: $('feed-list'),
      sentinel: $('feed-sentinel'),
      status: $('feed-status'),
      spinner: $('feed-loading'),
      errorPanel: $('feed-error'),
      errorText: $('feed-error-text'),
      counter: $('feed-counter'),
      topButton: $('back-to-top'),
      topSentinel: $('top-sentinel'),
      heading: $('feed-heading')
    }
  });
  $('retry-button').addEventListener('click', () => feed.retry());
  $('simulate-error').addEventListener('click', () => {
    api.failNext();
    const button = $('simulate-error');
    button.setAttribute('aria-pressed', 'true');
    feed.announce('The next page will fail once. Scroll to trigger it.');
    setTimeout(() => button.setAttribute('aria-pressed', 'false'), 1500);
  });
  $('back-to-top').addEventListener('click', () => feed.scrollToTop());
  $('load-more').addEventListener('click', () => feed.loadNextPage());
  const hasObserver = feed.observeSentinel();
  feed.observeBackToTop();
  if (!hasObserver) {
    $('load-more').hidden = false;
  }
  feed.render();
  feed.loadNextPage();
  window.__feed = feed;
}
