import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelInfiniteFeed, createMockApi, buildItem, normalizeError } from './infinite-feed.js';

const noWait = () => Promise.resolve();

function makeFeed(extra = {}, apiOpts = {}) {
  const api = createMockApi({ total: 20, latency: 0, wait: noWait, ...apiOpts });
  const feed = new CybersecuritySentinelInfiniteFeed({
    fetchPage: (page, size) => api.fetchPage(page, size),
    pageSize: 5,
    ObserverImpl: null,
    ...extra
  });
  return { api, feed };
}

class FakeObserver {
  static last = null;
  constructor(cb, opts) {
    this.cb = cb;
    this.opts = opts;
    this.observed = [];
    this.unobserved = 0;
    this.disconnected = false;
    FakeObserver.last = this;
  }
  observe(el) { this.observed.push(el); }
  unobserve() { this.unobserved += 1; }
  disconnect() { this.disconnected = true; }
  fire(isIntersecting = true) { this.cb([{ isIntersecting }]); }
}

test('buildItem is deterministic and has the feed fields', () => {
  assert.deepEqual(buildItem(7), buildItem(7));
  const item = buildItem(3);
  for (const key of ['id', 'title', 'meta', 'tag', 'tone', 'value']) assert.ok(item[key] !== undefined && item[key] !== '', key);
  assert.notEqual(buildItem(1).id, buildItem(2).id);
});

test('mock api returns pages, overlap row and hasMore flag', async () => {
  const api = createMockApi({ total: 12, latency: 0, wait: noWait });
  const p1 = await api.fetchPage(1, 5);
  const p2 = await api.fetchPage(2, 5);
  const p3 = await api.fetchPage(3, 5);
  assert.equal(p1.items.length, 5);
  assert.equal(p2.items.length, 6);
  assert.equal(p1.hasMore, true);
  assert.equal(p2.items[0].id, p1.items[4].id);
  assert.equal(p3.hasMore, false);
  assert.equal(p3.items[p3.items.length - 1].id, buildItem(11).id);
});

test('mock api rejects invalid pages and honours failNext', async () => {
  const api = createMockApi({ total: 5, latency: 0, wait: noWait });
  await assert.rejects(() => api.fetchPage(0, 5), RangeError);
  api.failNext(2);
  assert.equal(api.pendingFailures(), 2);
  await assert.rejects(() => api.fetchPage(1, 5));
  await assert.rejects(() => api.fetchPage(1, 5));
  const ok = await api.fetchPage(1, 5);
  assert.equal(ok.items.length, 5);
});

test('mock api with zero total is empty and finished', async () => {
  const api = createMockApi({ total: 0, latency: 0, wait: noWait });
  const page = await api.fetchPage(1, 5);
  assert.deepEqual(page.items, []);
  assert.equal(page.hasMore, false);
});

test('constructor requires fetchPage', () => {
  assert.throws(() => new CybersecuritySentinelInfiniteFeed({}), TypeError);
});

test('appendItems dedupes by id and ignores bad input', () => {
  const { feed } = makeFeed();
  const a = { id: 'x1', title: 'A' };
  assert.equal(feed.appendItems([a, a, { id: 'x2' }]).length, 2);
  assert.equal(feed.items.length, 2);
  assert.equal(feed.duplicatesSkipped, 1);
  assert.deepEqual(feed.appendItems(null), []);
  assert.deepEqual(feed.appendItems([null, {}, { id: null }]), []);
  assert.equal(feed.items.length, 2);
});

test('appendItems notifies onAppend only when something was added', () => {
  const calls = [];
  const { feed } = makeFeed({ onAppend: (added, total) => calls.push([added.length, total]) });
  feed.appendItems([{ id: 1 }, { id: 2 }]);
  feed.appendItems([{ id: 1 }]);
  assert.deepEqual(calls, [[2, 2]]);
});

test('loadNextPage appends page by page and skips the repeated row', async () => {
  const { feed } = makeFeed();
  const first = await feed.loadNextPage();
  assert.equal(first.length, 5);
  const second = await feed.loadNextPage();
  assert.equal(second.length, 5);
  assert.equal(feed.items.length, 10);
  assert.equal(feed.duplicatesSkipped, 1);
  assert.equal(new Set(feed.items.map((i) => i.id)).size, feed.items.length);
});

test('loadNextPage runs to the end and then stops', async () => {
  const { api, feed } = makeFeed();
  while (feed.status !== 'done') await feed.loadNextPage();
  assert.equal(feed.items.length, 20);
  const calls = api.calls;
  assert.equal(await feed.loadNextPage(), null);
  assert.equal(api.calls, calls);
});

test('concurrent loadNextPage calls issue a single request', async () => {
  const { api, feed } = makeFeed();
  const [a, b, c] = await Promise.all([feed.loadNextPage(), feed.loadNextPage(), feed.loadNextPage()]);
  assert.equal(api.calls, 1);
  assert.equal(a.length, 5);
  assert.equal(b, null);
  assert.equal(c, null);
});

test('error sets error state, blocks loading, and retry recovers', async () => {
  const states = [];
  const { api, feed } = makeFeed({ onState: (s) => states.push(s.status) });
  await feed.loadNextPage();
  api.failNext(1);
  assert.equal(await feed.loadNextPage(), null);
  assert.equal(feed.status, 'error');
  assert.ok(feed.error.length > 0);
  const calls = api.calls;
  assert.equal(await feed.loadNextPage(), null);
  assert.equal(api.calls, calls);
  const added = await feed.retry();
  assert.equal(added.length, 5);
  assert.equal(feed.status, 'idle');
  assert.equal(feed.page, 3);
  assert.ok(states.includes('error') && states.includes('loading'));
});

test('retry without an error does nothing', async () => {
  const { api, feed } = makeFeed();
  assert.equal(await feed.retry(), null);
  assert.equal(api.calls, 0);
});

test('a failed first page keeps the page number so retry asks for page 1', async () => {
  const { api, feed } = makeFeed();
  api.failNext(2);
  await feed.loadNextPage();
  assert.equal(feed.page, 1);
  await feed.retry();
  assert.equal(feed.status, 'error');
  assert.equal(feed.page, 1);
  const added = await feed.retry();
  assert.equal(added.length, 5);
});

test('handleError normalises errors, strings and unknown values', () => {
  const { feed } = makeFeed();
  assert.equal(feed.handleError(new Error('boom')), 'boom');
  assert.equal(normalizeError('  text  '), 'text');
  assert.ok(normalizeError(undefined).length > 0);
  assert.ok(normalizeError({}).length > 0);
  assert.equal(feed.status, 'error');
});

test('reset ignores a response that arrives after it', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const feed = new CybersecuritySentinelInfiniteFeed({
    fetchPage: async () => { await gate; return { items: [{ id: 'late' }], hasMore: true }; },
    ObserverImpl: null
  });
  const pending = feed.loadNextPage();
  feed.reset();
  release();
  assert.equal(await pending, null);
  assert.equal(feed.items.length, 0);
  assert.equal(feed.status, 'idle');
});

test('a missing result object finishes the feed without throwing', async () => {
  const feed = new CybersecuritySentinelInfiniteFeed({ fetchPage: async () => null, ObserverImpl: null });
  const added = await feed.loadNextPage();
  assert.deepEqual(added, []);
  assert.equal(feed.status, 'done');
});

test('observeSentinel returns null without a sentinel or observer', () => {
  assert.equal(makeFeed({ sentinel: {} }).feed.observeSentinel(), null);
  assert.equal(makeFeed({ ObserverImpl: FakeObserver }).feed.observeSentinel(), null);
});

test('observeSentinel loads on intersection, ignores non-intersecting, and is idempotent', async () => {
  const sentinel = { id: 's' };
  const { api, feed } = makeFeed({ sentinel, ObserverImpl: FakeObserver });
  const obs = feed.observeSentinel();
  assert.equal(feed.observeSentinel(), obs);
  assert.equal(obs.observed[0], sentinel);
  assert.ok(obs.opts.rootMargin.length > 0);
  obs.fire(false);
  assert.equal(api.calls, 0);
  obs.fire(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(api.calls, 1);
  assert.equal(feed.items.length, 5);
  assert.equal(obs.unobserved, 1);
  assert.equal(obs.observed.length, 2);
});

test('the observer does not retry automatically while in error state', async () => {
  const { api, feed } = makeFeed({ sentinel: {}, ObserverImpl: FakeObserver });
  const obs = feed.observeSentinel();
  api.failNext(1);
  obs.fire(true);
  await new Promise((resolve) => setImmediate(resolve));
  const calls = api.calls;
  obs.fire(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(api.calls, calls);
  assert.equal(feed.status, 'error');
});

test('disconnect releases the observer', () => {
  const { feed } = makeFeed({ sentinel: {}, ObserverImpl: FakeObserver });
  const obs = feed.observeSentinel();
  feed.disconnect();
  assert.equal(obs.disconnected, true);
  assert.equal(feed.observer, null);
});
