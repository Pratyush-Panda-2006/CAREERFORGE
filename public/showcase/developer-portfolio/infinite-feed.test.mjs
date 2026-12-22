import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DeveloperPortfolioInfiniteFeed,
  FEED_PROFILE,
  createRng,
  createItem,
  createMockApi,
  describeStatus
} from './infinite-feed.js';

const { pageSize, total, overlap } = FEED_PROFILE;

function fakeObserverFactory() {
  const made = [];
  const factory = (callback) => {
    const obs = {
      callback,
      targets: [],
      observeCalls: 0,
      disconnected: false,
      observe(t) { this.targets.push(t); this.observeCalls += 1; },
      unobserve(t) { this.targets = this.targets.filter((x) => x !== t); },
      disconnect() { this.disconnected = true; this.targets = []; }
    };
    made.push(obs);
    return obs;
  };
  factory.made = made;
  return factory;
}

test('createRng is deterministic and stays in [0, 1)', () => {
  const a = createRng(42);
  const b = createRng(42);
  for (let i = 0; i < 50; i += 1) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
  assert.notEqual(createRng(1)(), createRng(2)());
});

test('createItem is deterministic and has the expected shape', () => {
  const one = createItem(7);
  assert.deepEqual(one, createItem(7));
  assert.equal(one.n, 7);
  assert.match(one.id, new RegExp(`^${FEED_PROFILE.idPrefix}-0007$`));
  for (const key of ['title', 'tag', 'blurb', 'value', 'meta']) {
    assert.equal(typeof one[key], 'string');
    assert.ok(one[key].length > 0, key);
  }
  assert.notEqual(createItem(7).id, createItem(8).id);
});

test('every item in the catalogue has a unique id', () => {
  const ids = new Set();
  for (let n = 1; n <= total; n += 1) ids.add(createItem(n).id);
  assert.equal(ids.size, total);
});

test('mock API: first page has pageSize items and a next cursor', async () => {
  const api = createMockApi();
  const page = await api.fetchPage(0);
  assert.equal(page.items.length, pageSize);
  assert.equal(page.nextCursor, 1);
  assert.equal(page.total, total);
});

test('mock API: later pages repeat the overlap rows of the previous page', async () => {
  const api = createMockApi();
  const first = await api.fetchPage(0);
  const second = await api.fetchPage(1);
  const lastIds = first.items.slice(-overlap).map((i) => i.id);
  const headIds = second.items.slice(0, overlap).map((i) => i.id);
  assert.deepEqual(headIds, lastIds);
});

test('mock API: last page ends the cursor and an invalid cursor falls back to page 0', async () => {
  const api = createMockApi();
  const lastPage = Math.ceil(total / pageSize) - 1;
  const last = await api.fetchPage(lastPage);
  assert.equal(last.nextCursor, null);
  const bad = await api.fetchPage(-3);
  assert.equal(bad.items[0].n, 1);
});

test('mock API: failNext rejects once, then recovers', async () => {
  const api = createMockApi();
  api.failNext(1);
  await assert.rejects(() => api.fetchPage(0), /Network unreachable/);
  const ok = await api.fetchPage(0);
  assert.equal(ok.items.length, pageSize);
  assert.equal(api.state.calls, 2);
});

test('appendItems drops repeats, invalid rows and counts them', () => {
  const feed = new DeveloperPortfolioInfiniteFeed();
  const a = createItem(1);
  const b = createItem(2);
  assert.deepEqual(feed.appendItems([a, b]), { added: 2, skipped: 0 });
  assert.deepEqual(feed.appendItems([b, createItem(3), null, { id: '' }, { title: 'x' }]), { added: 1, skipped: 4 });
  assert.equal(feed.count, 3);
  assert.equal(feed.duplicates, 4);
  assert.deepEqual(feed.appendItems('nope'), { added: 0, skipped: 0 });
});

test('loadNextPage walks every page, never duplicates and finishes as done', async () => {
  const feed = new DeveloperPortfolioInfiniteFeed();
  let guard = 0;
  while (feed.status !== 'done' && guard < 50) {
    await feed.loadNextPage();
    guard += 1;
  }
  assert.equal(feed.status, 'done');
  assert.equal(feed.count, total);
  assert.equal(new Set(feed.items.map((i) => i.id)).size, total);
  assert.ok(feed.duplicates >= overlap);
  assert.deepEqual(await feed.loadNextPage(), { added: 0, skipped: 0, done: true });
});

test('concurrent loadNextPage calls share one request', async () => {
  const api = createMockApi({ latency: 5 });
  const feed = new DeveloperPortfolioInfiniteFeed({ api });
  const [x, y] = await Promise.all([feed.loadNextPage(), feed.loadNextPage()]);
  assert.equal(api.state.calls, 1);
  assert.equal(x, y);
  assert.equal(feed.count, pageSize);
});

test('an API failure moves to error, blocks auto loading and retry recovers', async () => {
  const api = createMockApi();
  const feed = new DeveloperPortfolioInfiniteFeed({ api });
  await feed.loadNextPage();
  api.failNext(1);
  const failed = await feed.loadNextPage();
  assert.equal(failed.error, true);
  assert.equal(feed.status, 'error');
  assert.equal(feed.error, 'Network unreachable');
  assert.equal(feed.count, pageSize);
  const blocked = await feed.loadNextPage();
  assert.equal(blocked.blocked, true);
  assert.equal(api.state.calls, 2);
  const again = await feed.retry();
  assert.equal(feed.status, 'idle');
  assert.ok(again.added > 0);
  assert.equal(feed.error, null);
  assert.equal(feed.errors, 1);
});

test('simulateError fails exactly one load without touching the API', async () => {
  const api = createMockApi();
  const feed = new DeveloperPortfolioInfiniteFeed({ api });
  feed.simulateError();
  await feed.loadNextPage();
  assert.equal(feed.status, 'error');
  assert.match(feed.error, /Simulated/);
  assert.equal(api.state.calls, 0);
  await feed.retry();
  assert.equal(feed.status, 'idle');
  assert.equal(api.state.calls, 1);
});

test('handleError tolerates odd error values', () => {
  const feed = new DeveloperPortfolioInfiniteFeed();
  assert.equal(feed.handleError(new Error('boom')), 'boom');
  assert.equal(feed.handleError(undefined), 'Unknown error');
  assert.equal(feed.status, 'error');
  assert.equal(feed.errors, 2);
});

test('observeSentinel loads on intersect, ignores non-intersect and re-arms after a page', async () => {
  const factory = fakeObserverFactory();
  const sentinel = {};
  const api = createMockApi();
  const feed = new DeveloperPortfolioInfiniteFeed({ api, observerFactory: factory, refs: { sentinel } });
  assert.equal(feed.observeSentinel(), true);
  const obs = factory.made[0];
  assert.deepEqual(obs.targets, [sentinel]);
  obs.callback([{ isIntersecting: false }]);
  assert.equal(api.state.calls, 0);
  obs.callback([{ isIntersecting: true }]);
  await feed.inflight;
  assert.equal(api.state.calls, 1);
  assert.equal(obs.observeCalls, 2);
  assert.deepEqual(obs.targets, [sentinel]);
});

test('observer does nothing while loading or in error state', async () => {
  const factory = fakeObserverFactory();
  const api = createMockApi({ latency: 5 });
  const feed = new DeveloperPortfolioInfiniteFeed({ api, observerFactory: factory, refs: { sentinel: {} } });
  feed.observeSentinel();
  const obs = factory.made[0];
  obs.callback([{ isIntersecting: true }]);
  obs.callback([{ isIntersecting: true }]);
  await feed.inflight;
  assert.equal(api.state.calls, 1);
  feed.handleError(new Error('x'));
  obs.callback([{ isIntersecting: true }]);
  assert.equal(api.state.calls, 1);
});

test('observeSentinel reports false without an observer and disconnects when the feed is done', async () => {
  const noObserver = new DeveloperPortfolioInfiniteFeed({ observerFactory: null, refs: { sentinel: {} } });
  noObserver.observerFactory = null;
  assert.equal(noObserver.observeSentinel(), false);

  const factory = fakeObserverFactory();
  const feed = new DeveloperPortfolioInfiniteFeed({ observerFactory: factory, refs: { sentinel: {} } });
  feed.observeSentinel();
  while (feed.status !== 'done') await feed.loadNextPage();
  assert.equal(factory.made[0].disconnected, true);
});

test('describeStatus covers every state', () => {
  assert.match(describeStatus('idle', 12, 96), /12 of 96 loaded/);
  assert.match(describeStatus('loading', 12, 96), /Loading more/);
  assert.match(describeStatus('error', 12, 96, 'offline'), /offline/);
  assert.match(describeStatus('done', 96, 96), /End of feed/);
});
