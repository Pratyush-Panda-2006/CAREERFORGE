// ORBITER-X: infinite scroll feed with IntersectionObserver sentinel and back-to-top anchor.
// The engine (class AerospaceOrbiterInfiniteFeed) is DOM-free and unit tested; mountFeed() wires it to the page.

export const FEED_CONFIG = Object.freeze({
  total: 96,
  pageSize: 12,
  seed: 4101,
  backToTopOffset: 480,
  rootMargin: '240px 0px'
});

const NOUNS = ["Starlink Relay","Cartosat Survey","Aurora Weather","Helios Solar Probe","Vega Comms","Kestrel Imager","Polaris Nav","Atlas Cargo","Meridian Radar","Zenith Cubesat"];
const ORIGINS = ["Low Earth orbit, 550 km","Sun-synchronous, 700 km","Geostationary transfer","Polar orbit, 820 km","Medium Earth orbit, 20,200 km","Lunar transfer trajectory"];
const STATES = ["Manifested","Integrated","On pad","In orbit","Delayed"];
const UNITS = "m/s delta-v";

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

// Deterministic record for a given index: same index always yields the same item.
export function makeItem(index, seed = FEED_CONFIG.seed) {
  const rand = mulberry32(seed + index * 7919);
  const noun = NOUNS[Math.floor(rand() * NOUNS.length)];
  const origin = ORIGINS[Math.floor(rand() * ORIGINS.length)];
  const state = STATES[Math.floor(rand() * STATES.length)];
  const magnitude = Math.round((1200 + rand() * 8800) * 10) / 10;
  const code = String(index + 1).padStart(4, '0');
  return {
    id: 'ORB-' + code,
    index,
    title: noun + ' ' + 'MF-' + String(index + 1).padStart(3, '0'),
    origin,
    state,
    value: magnitude.toFixed(1) + ' ' + UNITS
  };
}

// Mock paginated API. A page also repeats the last record of the previous page
// (cursor overlap), which is what real cursor APIs do and what dedupe must absorb.
export function createMockApi(options = {}) {
  const total = options.total ?? FEED_CONFIG.total;
  const seed = options.seed ?? FEED_CONFIG.seed;
  const latency = options.latency ?? 0;
  const control = { failNext: 0, calls: 0 };
  async function fetchPage(cursor, pageSize) {
    control.calls += 1;
    if (latency > 0) await new Promise((resolve) => setTimeout(resolve, latency));
    if (control.failNext > 0) {
      control.failNext -= 1;
      throw new Error('Telemetry downlink lost. Retry the manifest request.');
    }
    const start = Math.max(0, Number.isFinite(cursor) ? cursor : 0);
    const end = Math.min(total, start + pageSize);
    const items = [];
    if (start > 0) items.push(makeItem(start - 1, seed));
    for (let i = start; i < end; i += 1) items.push(makeItem(i, seed));
    return { items, nextCursor: end < total ? end : null, total };
  }
  return { fetchPage, control };
}

export function shouldShowBackToTop(scrollY, offset = FEED_CONFIG.backToTopOffset) {
  return Number.isFinite(scrollY) && scrollY > offset;
}

export class AerospaceOrbiterInfiniteFeed {
  constructor(options = {}) {
    this.api = options.api || createMockApi();
    this.pageSize = Math.max(1, options.pageSize || FEED_CONFIG.pageSize);
    this.sentinel = options.sentinel || null;
    this.observerFactory = options.observerFactory || null;
    this.rootMargin = options.rootMargin || FEED_CONFIG.rootMargin;
    this.onItems = options.onItems || (() => {});
    this.onStatus = options.onStatus || (() => {});
    this.items = [];
    this.seen = new Set();
    this.cursor = 0;
    this.hasMore = true;
    this.status = 'idle';
    this.lastError = null;
    this.duplicatesSkipped = 0;
    this.pagesLoaded = 0;
    this.observer = null;
    this.generation = 0;
  }

  setStatus(status, detail) {
    this.status = status;
    this.onStatus(status, detail || null);
  }

  // Loads one page. Ignored while a request is in flight, after the end, or in error until retry.
  async loadNextPage() {
    if (this.status === 'loading' || this.status === 'error' || !this.hasMore) return 0;
    const generation = this.generation;
    this.setStatus('loading');
    let page;
    try {
      page = await this.api.fetchPage(this.cursor, this.pageSize);
    } catch (err) {
      if (generation !== this.generation) return 0;
      this.handleError(err);
      return 0;
    }
    if (generation !== this.generation) return 0;
    const added = this.appendItems(page.items);
    this.pagesLoaded += 1;
    this.cursor = page.nextCursor === null || page.nextCursor === undefined ? this.cursor : page.nextCursor;
    this.hasMore = page.nextCursor !== null && page.nextCursor !== undefined;
    this.lastError = null;
    this.setStatus(this.hasMore ? 'ready' : 'done', { added });
    this.rearmSentinel();
    return added;
  }

  // Adds only records that have not been seen before; returns how many were added.
  appendItems(items) {
    const fresh = [];
    for (const item of Array.isArray(items) ? items : []) {
      if (!item || item.id === undefined || item.id === null) continue;
      if (this.seen.has(item.id)) {
        this.duplicatesSkipped += 1;
        continue;
      }
      this.seen.add(item.id);
      fresh.push(item);
    }
    if (fresh.length > 0) {
      this.items.push(...fresh);
      this.onItems(fresh, this.items);
    }
    return fresh.length;
  }

  handleError(err) {
    this.lastError = err instanceof Error ? err : new Error(String(err));
    this.setStatus('error', { message: this.lastError.message });
  }

  async retry() {
    if (this.status !== 'error') return 0;
    this.lastError = null;
    this.status = 'ready';
    return this.loadNextPage();
  }

  // Watches the bottom sentinel; falls back to an immediate load when no observer is available.
  observeSentinel() {
    if (this.observer) return this.observer;
    const Factory = this.observerFactory ||
      (typeof IntersectionObserver !== 'undefined'
        ? (cb, opts) => new IntersectionObserver(cb, opts)
        : null);
    if (!Factory || !this.sentinel) {
      this.loadNextPage();
      return null;
    }
    this.observer = Factory((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) this.loadNextPage();
    }, { rootMargin: this.rootMargin });
    this.observer.observe(this.sentinel);
    return this.observer;
  }

  // An observer only reports changes, so re-observe after each page in case the sentinel is still in view.
  rearmSentinel() {
    if (!this.observer || !this.hasMore) return;
    this.observer.unobserve(this.sentinel);
    this.observer.observe(this.sentinel);
  }

  disconnect() {
    if (this.observer) this.observer.disconnect();
    this.observer = null;
  }

  reset() {
    this.generation += 1;
    this.disconnect();
    this.items = [];
    this.seen = new Set();
    this.cursor = 0;
    this.hasMore = true;
    this.status = 'idle';
    this.lastError = null;
    this.duplicatesSkipped = 0;
    this.pagesLoaded = 0;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

export function mountFeed(doc = document) {
  const feedEl = doc.getElementById('feed-list');
  const sentinel = doc.getElementById('feed-sentinel');
  const countEl = doc.getElementById('feed-count');
  const statusEl = doc.getElementById('feed-status');
  const spinner = doc.getElementById('feed-spinner');
  const errorBox = doc.getElementById('feed-error');
  const errorText = doc.getElementById('feed-error-text');
  const retryBtn = doc.getElementById('feed-retry');
  const failBtn = doc.getElementById('feed-fail');
  const resetBtn = doc.getElementById('feed-reset');
  const topBtn = doc.getElementById('back-to-top');
  const topAnchor = doc.getElementById('feed-top');
  const endEl = doc.getElementById('feed-end');
  const win = doc.defaultView;
  const reduceMotion = () => win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const api = createMockApi({ latency: 350 });
  const total = FEED_CONFIG.total;

  const feed = new AerospaceOrbiterInfiniteFeed({
    api,
    sentinel,
    onItems(fresh, all) {
      const html = fresh.map((item) => {
        const pos = all.indexOf(item) + 1;
        return '<article class="feed-item" tabindex="0" aria-posinset="' + pos + '" aria-setsize="' + total + '" aria-labelledby="t-' + item.id + '">' +
          '<span class="feed-item__id">' + escapeHtml(item.id) + '</span>' +
          '<h2 id="t-' + item.id + '" class="feed-item__title">' + escapeHtml(item.title) + '</h2>' +
          '<p class="feed-item__meta">' + escapeHtml(item.origin) + '</p>' +
          '<div class="feed-item__row"><span class="feed-item__state" data-state="' + escapeHtml(item.state.toLowerCase().replace(/[^a-z]+/g, '-')) + '">' + escapeHtml(item.state) + '</span>' +
          '<span class="feed-item__value">' + escapeHtml(item.value) + '</span></div></article>';
      }).join('');
      feedEl.insertAdjacentHTML('beforeend', html);
      countEl.textContent = all.length + ' of ' + total + ' manifest entries';
    },
    onStatus(status, detail) {
      const busy = status === 'loading';
      feedEl.setAttribute('aria-busy', busy ? 'true' : 'false');
      spinner.hidden = !busy;
      errorBox.hidden = status !== 'error';
      endEl.hidden = status !== 'done';
      if (status === 'error') {
        errorText.textContent = detail.message;
        statusEl.textContent = 'Loading failed. Use Retry to continue.';
      } else if (status === 'loading') {
        statusEl.textContent = 'Loading more manifest entries.';
      } else if (status === 'done') {
        statusEl.textContent = 'End of feed. All ' + total + ' manifest entries loaded.';
      } else if (status === 'ready') {
        statusEl.textContent = feed.items.length + ' manifest entries loaded.';
      }
    }
  });

  retryBtn.addEventListener('click', () => feed.retry());
  failBtn.addEventListener('click', () => {
    api.control.failNext = 1;
    failBtn.setAttribute('aria-pressed', 'true');
    statusEl.textContent = 'The next request will fail.';
  });
  resetBtn.addEventListener('click', () => {
    feed.reset();
    feedEl.innerHTML = '';
    countEl.textContent = '0 of ' + total + ' manifest entries';
    failBtn.setAttribute('aria-pressed', 'false');
    api.control.failNext = 0;
    errorBox.hidden = true;
    endEl.hidden = true;
    feed.observeSentinel();
  });

  let ticking = false;
  function updateTop() {
    ticking = false;
    topBtn.hidden = !shouldShowBackToTop(win.scrollY);
  }
  win.addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      win.requestAnimationFrame(updateTop);
    }
  }, { passive: true });
  topBtn.addEventListener('click', () => {
    win.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
    topAnchor.focus({ preventScroll: true });
  });

  const origFail = api.fetchPage;
  api.fetchPage = async (cursor, size) => {
    try {
      return await origFail(cursor, size);
    } finally {
      if (api.control.failNext === 0) failBtn.setAttribute('aria-pressed', 'false');
    }
  };

  feed.observeSentinel();
  doc.defaultView.__feed = feed;
  return feed;
}

if (typeof document !== 'undefined' && document.getElementById('feed-list')) {
  mountFeed(document);
}
