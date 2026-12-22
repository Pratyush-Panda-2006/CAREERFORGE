/**
 * Aetheria Studio - infinite scroll feed (work archive feed)
 * IntersectionObserver sentinel, paged mock API, id based de-duplication and
 * error / retry recovery. The engine has no DOM dependency, so it is unit
 * tested with `node --test infinite-feed.test.mjs`.
 */

export const FEED_PROFILE = {
  "brand": "Aetheria Studio",
  "seed": 8812,
  "idPrefix": "case",
  "total": 72,
  "pageSize": 9,
  "overlap": 1,
  "valueLabel": "Duration"
};

/** Small deterministic PRNG (mulberry32). */
export function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

function between(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function pad(n, width) {
  return String(n).padStart(width, '0');
}

const P = FEED_PROFILE;

function describe(rng, n) {
  const works = ['Brand refresh', 'Design system', 'Launch site', 'Product tour', 'App redesign', 'Campaign microsite', 'Motion identity', 'Pitch deck'];
  const clients = ['Northwind Freight', 'Lumen Bank', 'Fernhill Coffee', 'Orbital Labs', 'Kite Health', 'Marlow Arts', 'Tidewater Co-op', 'Juniper Rail'];
  const tags = ['Branding', 'Web', 'Motion', 'Strategy', 'Product'];
  const leads = ['Ines', 'Tomas', 'Priya', 'Koji', 'Marta', 'Dele'];
  const weeks = between(rng, 3, 18);
  return {
    title: pick(rng, works) + ' for ' + pick(rng, clients),
    tag: pick(rng, tags),
    blurb: pick(rng, ['Shipped on a two-sprint cadence with weekly client reviews.', 'Started from a workshop week and ended with a handoff kit.', 'Rebuilt the core flow, then tested it with ' + between(rng, 8, 40) + ' users.']),
    value: weeks + ' weeks',
    meta: 'Led by ' + pick(rng, leads) + ' - ' + (2021 + (n % 5)) + ' - ' + between(rng, 3, 9) + ' people'
  };
}

/** Build the n-th (1 based) feed item. Same n always gives the same item. */
export function createItem(n, profile = FEED_PROFILE) {
  const rng = createRng(profile.seed * 7919 + n);
  const body = describe(rng, n);
  return {
    id: `${profile.idPrefix}-${pad(n, 4)}`,
    n,
    title: body.title,
    tag: body.tag,
    blurb: body.blurb,
    value: body.value,
    meta: body.meta
  };
}

/**
 * Paginated mock API. Page k returns `pageSize` items and, from page 1 on,
 * repeats the last `overlap` items of the previous page, like a real cursor
 * API that shifts while new rows arrive. The feed has to drop those repeats.
 */
export function createMockApi(options = {}) {
  const profile = options.profile || FEED_PROFILE;
  const latency = options.latency ?? 0;
  const state = { calls: 0, failures: options.failures || 0 };
  return {
    state,
    failNext(count = 1) {
      state.failures += count;
    },
    fetchPage(cursor) {
      state.calls += 1;
      const page = Number.isInteger(cursor) && cursor >= 0 ? cursor : 0;
      return new Promise((resolve, reject) => {
        const run = () => {
          if (state.failures > 0) {
            state.failures -= 1;
            reject(new Error('Network unreachable'));
            return;
          }
          const start = Math.max(0, page * profile.pageSize - (page > 0 ? profile.overlap : 0));
          const end = Math.min(profile.total, (page + 1) * profile.pageSize);
          const items = [];
          for (let n = start + 1; n <= end; n += 1) items.push(createItem(n, profile));
          resolve({ items, nextCursor: end >= profile.total ? null : page + 1, total: profile.total });
        };
        if (latency > 0) setTimeout(run, latency);
        else run();
      });
    }
  };
}

export function describeStatus(status, count, total, errorMessage) {
  if (status === 'loading') return `Loading more. ${count} of ${total} loaded.`;
  if (status === 'error') return `Could not load more${errorMessage ? ` (${errorMessage})` : ''}. ${count} of ${total} loaded. Use retry.`;
  if (status === 'done') return `End of feed. All ${count} of ${total} loaded.`;
  return `${count} of ${total} loaded.`;
}

export class AgencyStudioInfiniteFeed {
  constructor(options = {}) {
    this.profile = options.profile || FEED_PROFILE;
    this.api = options.api || createMockApi({ profile: this.profile, latency: options.latency ?? 0 });
    this.refs = options.refs || {};
    this.doc = options.document || (typeof document !== 'undefined' ? document : null);
    this.observerFactory =
      options.observerFactory ||
      (typeof IntersectionObserver !== 'undefined'
        ? (callback) => new IntersectionObserver(callback, { rootMargin: '0px 0px 240px 0px' })
        : null);
    this.items = [];
    this.ids = new Set();
    this.cursor = 0;
    this.status = 'idle';
    this.error = null;
    this.duplicates = 0;
    this.pages = 0;
    this.errors = 0;
    this.forceError = false;
    this.inflight = null;
    this.observer = null;
  }

  get count() {
    return this.items.length;
  }

  get total() {
    return this.profile.total;
  }

  /** Make the next page request fail once, for the "simulate error" button. */
  simulateError() {
    this.forceError = true;
    this.announce('Next load will fail once. Scroll down or press load more.');
    this.render();
  }

  /** Add items that are not in the feed yet. Returns what was kept and skipped. */
  appendItems(items) {
    const fresh = [];
    let skipped = 0;
    if (!Array.isArray(items)) return { added: 0, skipped: 0 };
    for (const item of items) {
      if (!item || typeof item.id !== 'string' || item.id === '') {
        skipped += 1;
        continue;
      }
      if (this.ids.has(item.id)) {
        skipped += 1;
        continue;
      }
      this.ids.add(item.id);
      this.items.push(item);
      fresh.push(item);
    }
    this.duplicates += skipped;
    this.renderItems(fresh);
    return { added: fresh.length, skipped };
  }

  /** Fetch the next page. Concurrent callers share one request. */
  loadNextPage() {
    if (this.inflight) return this.inflight;
    if (this.status === 'done') return Promise.resolve({ added: 0, skipped: 0, done: true });
    if (this.status === 'error') return Promise.resolve({ added: 0, skipped: 0, blocked: true });
    this.status = 'loading';
    this.render();
    this.inflight = (async () => {
      // Yield once so `this.inflight` is assigned before the finally block clears it.
      await Promise.resolve();
      try {
        if (this.forceError) {
          this.forceError = false;
          throw new Error('Simulated network failure');
        }
        const page = await this.api.fetchPage(this.cursor);
        const result = this.appendItems(page.items);
        this.cursor = page.nextCursor;
        this.pages += 1;
        this.error = null;
        this.status = page.nextCursor === null || page.nextCursor === undefined ? 'done' : 'idle';
        this.render();
        if (this.status === 'done') this.disconnect();
        else this.rearm();
        return { ...result, done: this.status === 'done' };
      } catch (err) {
        this.handleError(err);
        return { added: 0, skipped: 0, error: true };
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }

  /** Move to the error state. Nothing loads automatically until retry(). */
  handleError(err) {
    const message = err && err.message ? err.message : 'Unknown error';
    this.status = 'error';
    this.error = message;
    this.errors += 1;
    this.render();
    return message;
  }

  retry() {
    if (this.status !== 'error') return this.loadNextPage();
    this.status = 'idle';
    this.error = null;
    return this.loadNextPage();
  }

  /** Watch the bottom sentinel. Returns false when no observer is available. */
  observeSentinel() {
    this.disconnect();
    const target = this.refs.sentinel;
    if (!target || !this.observerFactory) {
      this.setManualMode(true);
      return false;
    }
    this.observer = this.observerFactory((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && this.status === 'idle') this.loadNextPage();
    });
    this.observer.observe(target);
    this.setManualMode(false);
    return true;
  }

  disconnect() {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
  }

  /** IntersectionObserver only fires on change: re-observe so a still visible sentinel loads again. */
  rearm() {
    if (this.observer && this.refs.sentinel) {
      this.observer.unobserve(this.refs.sentinel);
      this.observer.observe(this.refs.sentinel);
    }
  }

  setManualMode(on) {
    if (this.refs.more) this.refs.more.hidden = !on;
  }

  announce(text) {
    if (this.refs.status) this.refs.status.textContent = text;
  }

  renderItems(items) {
    const list = this.refs.list;
    if (!list || !this.doc || items.length === 0) return;
    const frag = this.doc.createDocumentFragment();
    for (const item of items) frag.appendChild(this.buildCard(item));
    list.appendChild(frag);
  }

  buildCard(item) {
    const doc = this.doc;
    const card = doc.createElement('article');
    card.className = 'feed-card';
    card.tabIndex = 0;
    card.dataset.id = item.id;
    card.setAttribute('aria-posinset', String(item.n));
    card.setAttribute('aria-setsize', String(this.total));
    card.setAttribute('aria-label', `${item.title}, ${item.tag}, ${this.profile.valueLabel} ${item.value}`);
    const make = (tag, cls, text) => {
      const el = doc.createElement(tag);
      el.className = cls;
      el.textContent = text;
      return el;
    };
    card.appendChild(make('span', 'card-index', pad(item.n, 3)));
    const body = doc.createElement('div');
    body.className = 'card-body';
    body.appendChild(make('span', 'card-tag', item.tag));
    body.appendChild(make('h3', 'card-title', item.title));
    body.appendChild(make('p', 'card-blurb', item.blurb));
    body.appendChild(make('span', 'card-meta', item.meta));
    card.appendChild(body);
    const side = doc.createElement('div');
    side.className = 'card-side';
    side.appendChild(make('span', 'card-value-label', this.profile.valueLabel));
    side.appendChild(make('strong', 'card-value', item.value));
    card.appendChild(side);
    return card;
  }

  render() {
    const r = this.refs;
    const loading = this.status === 'loading';
    if (r.list) r.list.setAttribute('aria-busy', loading ? 'true' : 'false');
    if (r.spinner) r.spinner.hidden = !loading;
    if (r.error) r.error.hidden = this.status !== 'error';
    if (r.errorText) r.errorText.textContent = this.error ? `${this.error}. Your ${this.count} loaded items are safe.` : '';
    if (r.end) r.end.hidden = this.status !== 'done';
    if (r.counter) r.counter.textContent = `${this.count} / ${this.total}`;
    if (r.dupes) r.dupes.textContent = String(this.duplicates);
    if (r.simulate) r.simulate.setAttribute('aria-pressed', this.forceError ? 'true' : 'false');
    if (r.root) r.root.dataset.state = this.status;
    this.announce(describeStatus(this.status, this.count, this.total, this.error));
  }
}

function queryRefs(root) {
  const pick = (name) => root.querySelector(`[data-ref="${name}"]`);
  return {
    root,
    list: pick('list'),
    sentinel: pick('sentinel'),
    spinner: pick('spinner'),
    error: pick('error'),
    errorText: pick('error-text'),
    retry: pick('retry'),
    simulate: pick('simulate'),
    more: pick('more'),
    end: pick('end'),
    counter: pick('counter'),
    dupes: pick('dupes'),
    status: pick('status')
  };
}

export function mountInfiniteFeed(root, options = {}) {
  const refs = queryRefs(root);
  const feed = new AgencyStudioInfiniteFeed({ refs, latency: 380, ...options });
  if (refs.retry) refs.retry.addEventListener('click', () => feed.retry());
  if (refs.simulate) refs.simulate.addEventListener('click', () => feed.simulateError());
  if (refs.more) refs.more.addEventListener('click', () => feed.loadNextPage());
  feed.render();
  feed.observeSentinel();
  feed.loadNextPage();
  return feed;
}

if (typeof document !== 'undefined') {
  const boot = () => {
    const root = document.querySelector('[data-infinite-feed]');
    if (root && !root.__feed) {
      root.__feed = mountInfiniteFeed(root);
      window.infiniteFeed = root.__feed;
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
