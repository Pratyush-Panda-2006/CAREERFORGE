import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AerospaceOrbiterInfiniteFeed, FEED_CONFIG, createMockApi, makeItem, mulberry32, shouldShowBackToTop } from './infinite-feed.js';

function fakeObserverFactory() {
  const log = { observed: [], unobserved: [], disconnected: 0, options: null, callback: null };
  const factory = (callback, options) => {
    log.callback = callback;
    log.options = options;
    return {
      observe: (el) => log.observed.push(el),
      unobserve: (el) => log.unobserved.push(el),
      disconnect: () => { log.disconnected += 1; }
    };
  };
  return { factory, log };
}

const sentinel = { id: 'sentinel' };

test('mulberry32 is deterministic and stays in [0, 1)', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 50; i += 1) {
    const value = a();
    assert.equal(value, b());
    assert.ok(value >= 0 && value < 1);
  }
});

test('makeItem is deterministic for the same index and seed', () => {
  assert.deepEqual(makeItem(7), makeItem(7));
  assert.notDeepEqual(makeItem(7), makeItem(8));
});

test('makeItem produces unique zero padded ids', () => {
  const ids = new Set();
  for (let i = 0; i < 300; i += 1) ids.add(makeItem(i).id);
  assert.equal(ids.size, 300);
  assert.match(makeItem(0).id, /^ORB-0001$/);
});

test('makeItem fills every display field', () => {
  const item = makeItem(3);
  for (const key of ['id', 'title', 'origin', 'state', 'value']) {
    assert.equal(typeof item[key], 'string');
    assert.ok(item[key].length > 0, key);
  }
  assert.match(item.value, /m\/s delta-v$/);
});

test('mock api first page has no overlap record', async () => {
  const api = createMockApi({ total: 50 });
  const page = await api.fetchPage(0, 10);
  assert.equal(page.items.length, 10);
  assert.equal(page.items[0].index, 0);
  assert.equal(page.nextCursor, 10);
});

test('mock api later pages repeat the previous last record', async () => {
  const api = createMockApi({ total: 50 });
  const page = await api.fetchPage(10, 10);
  assert.equal(page.items.length, 11);
  assert.equal(page.items[0].index, 9);
  assert.equal(page.nextCursor, 20);
});

test('mock api last page ends with a null cursor and never passes total', async () => {
  const api = createMockApi({ total: 25 });
  const page = await api.fetchPage(20, 10);
  assert.equal(page.nextCursor, null);
  assert.equal(page.items.at(-1).index, 24);
});

test('mock api rejects once when failNext is set, then recovers', async () => {
  const api = createMockApi({ total: 30 });
  api.control.failNext = 1;
  await assert.rejects(() => api.fetchPage(0, 10), /Telemetry downlink lost. Retry the manifest request./);
  const page = await api.fetchPage(0, 10);
  assert.equal(page.items.length, 10);
});

test('loadNextPage appends one page and reports ready', async () => {
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi({ total: 40 }), pageSize: 10 });
  const added = await feed.loadNextPage();
  assert.equal(added, 10);
  assert.equal(feed.items.length, 10);
  assert.equal(feed.status, 'ready');
  assert.equal(feed.hasMore, true);
});

test('overlapping records are deduplicated across pages', async () => {
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi({ total: 40 }), pageSize: 10 });
  await feed.loadNextPage();
  await feed.loadNextPage();
  assert.equal(feed.items.length, 20);
  assert.equal(feed.duplicatesSkipped, 1);
  assert.equal(new Set(feed.items.map((item) => item.id)).size, 20);
});

test('appendItems skips malformed entries and returns the added count', () => {
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi() });
  const added = feed.appendItems([{ id: 'a' }, null, {}, { id: 'a' }, { id: 'b' }, 'x']);
  assert.equal(added, 2);
  assert.equal(feed.duplicatesSkipped, 1);
  assert.equal(feed.appendItems(undefined), 0);
});

test('onItems receives only the fresh records', async () => {
  const batches = [];
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi({ total: 30 }), pageSize: 10, onItems: (fresh) => batches.push(fresh.length) });
  await feed.loadNextPage();
  await feed.loadNextPage();
  assert.deepEqual(batches, [10, 10]);
});

test('concurrent loadNextPage calls issue a single request', async () => {
  const api = createMockApi({ total: 40, latency: 5 });
  const feed = new AerospaceOrbiterInfiniteFeed({ api, pageSize: 10 });
  await Promise.all([feed.loadNextPage(), feed.loadNextPage(), feed.loadNextPage()]);
  assert.equal(api.control.calls, 1);
  assert.equal(feed.items.length, 10);
});

test('draining the feed ends in done with every record exactly once', async () => {
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi({ total: 33 }), pageSize: 10 });
  let guard = 0;
  while (feed.hasMore && guard < 20) {
    await feed.loadNextPage();
    guard += 1;
  }
  assert.equal(feed.status, 'done');
  assert.equal(feed.items.length, 33);
  assert.equal(feed.pagesLoaded, 4);
});

test('no request is made after the end of the feed', async () => {
  const api = createMockApi({ total: 10 });
  const feed = new AerospaceOrbiterInfiniteFeed({ api, pageSize: 10 });
  await feed.loadNextPage();
  assert.equal(feed.status, 'done');
  assert.equal(await feed.loadNextPage(), 0);
  assert.equal(api.control.calls, 1);
});

test('an api error switches to error state and blocks automatic loading', async () => {
  const api = createMockApi({ total: 40 });
  const statuses = [];
  const feed = new AerospaceOrbiterInfiniteFeed({ api, pageSize: 10, onStatus: (s) => statuses.push(s) });
  api.control.failNext = 1;
  assert.equal(await feed.loadNextPage(), 0);
  assert.equal(feed.status, 'error');
  assert.match(feed.lastError.message, /Telemetry downlink lost. Retry the manifest request./);
  assert.equal(await feed.loadNextPage(), 0);
  assert.equal(api.control.calls, 1);
  assert.deepEqual(statuses, ['loading', 'error']);
});

test('retry recovers from an error and keeps earlier items', async () => {
  const api = createMockApi({ total: 40 });
  const feed = new AerospaceOrbiterInfiniteFeed({ api, pageSize: 10 });
  await feed.loadNextPage();
  api.control.failNext = 1;
  await feed.loadNextPage();
  assert.equal(feed.status, 'error');
  const added = await feed.retry();
  assert.equal(added, 10);
  assert.equal(feed.status, 'ready');
  assert.equal(feed.lastError, null);
  assert.equal(feed.items.length, 20);
});

test('retry does nothing when there is no error', async () => {
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi() });
  assert.equal(await feed.retry(), 0);
});

test('handleError wraps non Error values', () => {
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi() });
  feed.handleError('boom');
  assert.ok(feed.lastError instanceof Error);
  assert.equal(feed.lastError.message, 'boom');
  assert.equal(feed.status, 'error');
});

test('observeSentinel observes the sentinel with the configured margin', () => {
  const { factory, log } = fakeObserverFactory();
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi(), sentinel, observerFactory: factory });
  feed.observeSentinel();
  assert.deepEqual(log.observed, [sentinel]);
  assert.equal(log.options.rootMargin, FEED_CONFIG.rootMargin);
});

test('observeSentinel is idempotent', () => {
  const { factory, log } = fakeObserverFactory();
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi(), sentinel, observerFactory: factory });
  const first = feed.observeSentinel();
  const second = feed.observeSentinel();
  assert.equal(first, second);
  assert.equal(log.observed.length, 1);
});

test('an intersecting entry loads the next page, a non intersecting one does not', async () => {
  const api = createMockApi({ total: 40 });
  const { factory, log } = fakeObserverFactory();
  const feed = new AerospaceOrbiterInfiniteFeed({ api, pageSize: 10, sentinel, observerFactory: factory });
  feed.observeSentinel();
  log.callback([{ isIntersecting: false }]);
  assert.equal(api.control.calls, 0);
  log.callback([{ isIntersecting: true }]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(api.control.calls, 1);
  assert.equal(feed.items.length, 10);
});

test('the sentinel is re-armed after a page so a still visible sentinel loads again', async () => {
  const { factory, log } = fakeObserverFactory();
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi({ total: 40 }), pageSize: 10, sentinel, observerFactory: factory });
  feed.observeSentinel();
  await feed.loadNextPage();
  assert.deepEqual(log.unobserved, [sentinel]);
  assert.equal(log.observed.length, 2);
});

test('the sentinel is not re-armed once the feed is finished', async () => {
  const { factory, log } = fakeObserverFactory();
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi({ total: 10 }), pageSize: 10, sentinel, observerFactory: factory });
  feed.observeSentinel();
  await feed.loadNextPage();
  assert.equal(log.unobserved.length, 0);
});

test('without IntersectionObserver or a sentinel the first page still loads', async () => {
  const api = createMockApi({ total: 20 });
  const feed = new AerospaceOrbiterInfiniteFeed({ api, pageSize: 10 });
  assert.equal(feed.observeSentinel(), null);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(feed.items.length, 10);
});

test('reset clears state and discards an in-flight response', async () => {
  const api = createMockApi({ total: 40, latency: 10 });
  const { factory, log } = fakeObserverFactory();
  const feed = new AerospaceOrbiterInfiniteFeed({ api, pageSize: 10, sentinel, observerFactory: factory });
  feed.observeSentinel();
  const pending = feed.loadNextPage();
  feed.reset();
  await pending;
  assert.equal(feed.items.length, 0);
  assert.equal(feed.status, 'idle');
  assert.equal(feed.cursor, 0);
  assert.equal(feed.observer, null);
  assert.equal(log.disconnected, 1);
  assert.equal(await feed.loadNextPage(), 10);
});

test('disconnect releases the observer', () => {
  const { factory, log } = fakeObserverFactory();
  const feed = new AerospaceOrbiterInfiniteFeed({ api: createMockApi(), sentinel, observerFactory: factory });
  feed.observeSentinel();
  feed.disconnect();
  assert.equal(log.disconnected, 1);
  assert.equal(feed.observer, null);
});

test('shouldShowBackToTop respects the offset boundary and bad input', () => {
  assert.equal(shouldShowBackToTop(0), false);
  assert.equal(shouldShowBackToTop(FEED_CONFIG.backToTopOffset), false);
  assert.equal(shouldShowBackToTop(FEED_CONFIG.backToTopOffset + 1), true);
  assert.equal(shouldShowBackToTop(100, 50), true);
  assert.equal(shouldShowBackToTop(NaN), false);
  assert.equal(shouldShowBackToTop(undefined), false);
});
