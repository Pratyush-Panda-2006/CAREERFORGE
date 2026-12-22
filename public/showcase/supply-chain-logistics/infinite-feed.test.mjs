import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SupplyChainLogisticsInfiniteFeed,
  PAGE_SIZE,
  TOTAL_ITEMS,
  EDGE_OVERLAP,
  ID_PREFIX,
  mulberry32,
  itemAt,
  pageBounds,
  createMockApi,
  describeCount
} from './infinite-feed.js';

const make = (opts = {}) => {
  const api = createMockApi({ latency: 0, ...opts.api });
  const feed = new SupplyChainLogisticsInfiniteFeed({ fetchPage: (p) => api.fetchPage(p), ...opts.feed });
  return { api, feed };
};

test('mulberry32 is deterministic and stays in [0, 1)', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 50; i += 1) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
  assert.notEqual(mulberry32(1)(), mulberry32(2)());
});

test('itemAt gives the same item for the same index', () => {
  assert.deepEqual(itemAt(7), itemAt(7));
  assert.notDeepEqual(itemAt(7), itemAt(8));
});

test('itemAt ids are unique, prefixed and zero padded', () => {
  const ids = new Set();
  for (let i = 0; i < TOTAL_ITEMS; i += 1) ids.add(itemAt(i).id);
  assert.equal(ids.size, TOTAL_ITEMS);
  assert.equal(itemAt(0).id, ID_PREFIX + '-0001');
  assert.equal(itemAt(131).id, ID_PREFIX + '-0132');
});

test('itemAt returns well formed items with meters in 0..100', () => {
  for (let i = 0; i < TOTAL_ITEMS; i += 1) {
    const it = itemAt(i);
    assert.ok(it.title && it.subtitle && it.tag && it.color);
    assert.equal(it.stats.length, 2);
    assert.ok(Number.isInteger(it.meter) && it.meter >= 0 && it.meter <= 100, it.id + ' meter ' + it.meter);
  }
});

test('pageBounds: first page has no overlap and later pages repeat the seam rows', () => {
  assert.deepEqual(pageBounds(0), { start: 0, end: PAGE_SIZE, hasMore: true });
  const p1 = pageBounds(1);
  assert.equal(p1.start, PAGE_SIZE - EDGE_OVERLAP);
  assert.equal(p1.end, PAGE_SIZE * 2);
});

test('pageBounds: last page ends at the total and reports no more', () => {
  const last = Math.ceil(TOTAL_ITEMS / PAGE_SIZE) - 1;
  const b = pageBounds(last);
  assert.equal(b.end, TOTAL_ITEMS);
  assert.equal(b.hasMore, false);
});

test('pageBounds: past the end and negative pages are clamped', () => {
  const past = pageBounds(999);
  assert.equal(past.start, TOTAL_ITEMS);
  assert.equal(past.end, TOTAL_ITEMS);
  assert.equal(past.hasMore, false);
  assert.equal(pageBounds(-4).start, 0);
});

test('mock api serves overlapping pages and counts calls', async () => {
  const api = createMockApi({ latency: 0 });
  const p0 = await api.fetchPage(0);
  const p1 = await api.fetchPage(1);
  assert.equal(p0.items.length, PAGE_SIZE);
  assert.equal(p1.items[0].id, p0.items[PAGE_SIZE - EDGE_OVERLAP].id);
  assert.deepEqual(api.calls, [0, 1]);
});

test('mock api failNext rejects exactly the requested number of calls', async () => {
  const api = createMockApi({ latency: 0 });
  api.failNext(2);
  await assert.rejects(api.fetchPage(0), /Simulated network failure/);
  await assert.rejects(api.fetchPage(0), /Simulated network failure/);
  const ok = await api.fetchPage(0);
  assert.equal(ok.items.length, PAGE_SIZE);
  assert.equal(api.pendingFailures, 0);
});

test('constructor requires a fetchPage function', () => {
  assert.throws(() => new SupplyChainLogisticsInfiniteFeed({}), TypeError);
  assert.throws(() => new SupplyChainLogisticsInfiniteFeed(), TypeError);
});

test('loadNextPage loads the first page and advances the page counter', async () => {
  const { feed } = make();
  const res = await feed.loadNextPage();
  assert.equal(res.added, PAGE_SIZE);
  assert.equal(feed.page, 1);
  assert.equal(feed.items.length, PAGE_SIZE);
  assert.equal(feed.state, 'idle');
});

test('second page drops the overlapping rows and counts the duplicates', async () => {
  const { feed } = make();
  await feed.loadNextPage();
  const res = await feed.loadNextPage();
  assert.equal(res.skipped, EDGE_OVERLAP);
  assert.equal(res.added, PAGE_SIZE);
  assert.equal(feed.duplicates, EDGE_OVERLAP);
  assert.equal(new Set(feed.items.map((i) => i.id)).size, feed.items.length);
});

test('loading every page ends with each item exactly once and state done', async () => {
  const { feed } = make();
  for (let i = 0; i < 40 && !feed.done; i += 1) await feed.loadNextPage();
  assert.equal(feed.done, true);
  assert.equal(feed.state, 'done');
  assert.equal(feed.items.length, TOTAL_ITEMS);
  assert.deepEqual(feed.items.map((i) => i.id), Array.from({ length: TOTAL_ITEMS }, (_, i) => itemAt(i).id));
});

test('loadNextPage after the end does nothing', async () => {
  const { api, feed } = make();
  while (!feed.done) await feed.loadNextPage();
  const calls = api.calls.length;
  const res = await feed.loadNextPage();
  assert.equal(res.skipped, true);
  assert.equal(api.calls.length, calls);
});

test('concurrent loadNextPage calls only fetch one page', async () => {
  const { api, feed } = make({ api: { latency: 5 } });
  const [a, b, c] = await Promise.all([feed.loadNextPage(), feed.loadNextPage(), feed.loadNextPage()]);
  assert.equal(api.calls.length, 1);
  assert.equal(a.added, PAGE_SIZE);
  assert.equal(b.skipped, true);
  assert.equal(c.skipped, true);
});

test('a failed load enters the error state and keeps the page counter', async () => {
  const { api, feed } = make();
  await feed.loadNextPage();
  api.failNext(1);
  const res = await feed.loadNextPage();
  assert.match(res.error, /Simulated network failure/);
  assert.equal(feed.state, 'error');
  assert.equal(feed.page, 1);
  assert.equal(feed.items.length, PAGE_SIZE);
});

test('while in the error state loadNextPage does not hammer the api', async () => {
  const { api, feed } = make();
  api.failNext(1);
  await feed.loadNextPage();
  const calls = api.calls.length;
  const res = await feed.loadNextPage();
  assert.equal(res.skipped, true);
  assert.equal(api.calls.length, calls);
});

test('retry reloads the same page and recovers', async () => {
  const { api, feed } = make();
  await feed.loadNextPage();
  api.failNext(1);
  await feed.loadNextPage();
  const res = await feed.retry();
  assert.equal(res.state, 'idle');
  assert.equal(feed.error, null);
  assert.equal(feed.page, 2);
  assert.deepEqual(api.calls, [0, 1, 1]);
});

test('retry without an error is a no-op', async () => {
  const { api, feed } = make();
  const res = await feed.retry();
  assert.equal(res.skipped, true);
  assert.equal(api.calls.length, 0);
});

test('two failures in a row need two retries', async () => {
  const { api, feed } = make();
  api.failNext(2);
  await feed.loadNextPage();
  await feed.retry();
  assert.equal(feed.state, 'error');
  await feed.retry();
  assert.equal(feed.state, 'idle');
  assert.equal(feed.items.length, PAGE_SIZE);
});

test('handleError accepts strings, errors and empty values', () => {
  const { feed } = make();
  assert.equal(feed.handleError(new Error('boom')), 'boom');
  assert.equal(feed.handleError('plain text'), 'plain text');
  assert.equal(feed.handleError(null), 'Unknown error');
  assert.equal(feed.state, 'error');
});

test('a malformed response is treated as an error', async () => {
  const feed = new SupplyChainLogisticsInfiniteFeed({ fetchPage: async () => ({ nope: true }) });
  const res = await feed.loadNextPage();
  assert.match(res.error, /Malformed/);
  assert.equal(feed.state, 'error');
});

test('an empty page marks the feed as done', async () => {
  const feed = new SupplyChainLogisticsInfiniteFeed({ fetchPage: async () => ({ items: [], hasMore: true, total: 0 }) });
  await feed.loadNextPage();
  assert.equal(feed.done, true);
  assert.equal(feed.items.length, 0);
});

test('appendItems skips repeated ids, missing ids and non-arrays', () => {
  const { feed } = make();
  const r1 = feed.appendItems([{ id: 'a' }, { id: 'b' }, { id: 'a' }, null, {}, { id: 0 }]);
  assert.deepEqual(r1, { added: 3, skipped: 3 });
  assert.deepEqual(feed.appendItems(undefined), { added: 0, skipped: 0 });
  assert.deepEqual(feed.appendItems([{ id: 'b' }, { id: 'c' }]), { added: 1, skipped: 1 });
  assert.equal(feed.duplicates, 4);
});

test('numeric and string ids that look alike count as the same row', () => {
  const { feed } = make();
  feed.appendItems([{ id: 1 }]);
  assert.deepEqual(feed.appendItems([{ id: '1' }]), { added: 0, skipped: 1 });
});

test('destroy during a request discards its result', async () => {
  const { feed } = make({ api: { latency: 5 } });
  const pending = feed.loadNextPage();
  feed.destroy();
  const res = await pending;
  assert.equal(res.skipped, true);
  assert.equal(feed.items.length, 0);
});

test('describeCount formats and never shows loaded above total', () => {
  assert.equal(describeCount(12, 132, 'items'), '12 of 132 items');
  assert.equal(describeCount(20, 5, 'items'), '20 of 20 items');
  assert.equal(describeCount(-3, 0, 'items'), '0 of 0 items');
});

/* ---- DOM-facing parts with tiny stand-ins ---- */

function fakeList() {
  const list = {
    children: [],
    attrs: {},
    appendChild(node) { if (node && node.children) this.children.push(...node.children); else this.children.push(node); return node; },
    setAttribute(k, v) { this.attrs[k] = v; }
  };
  return list;
}

test('appendItems renders each new item once through renderItem', () => {
  const list = fakeList();
  const feed = new SupplyChainLogisticsInfiniteFeed({ fetchPage: async () => ({ items: [] }), list, renderItem: (i) => ({ id: i.id }) });
  feed.appendItems([{ id: 'x' }, { id: 'y' }, { id: 'x' }]);
  assert.deepEqual(list.children, [{ id: 'x' }, { id: 'y' }]);
});

test('state flags drive spinner, retry button, counter and aria-busy', async () => {
  const spinner = { hidden: true };
  const retryButton = { hidden: true };
  const counter = { textContent: '' };
  const status = { textContent: '' };
  const list = fakeList();
  const api = createMockApi({ latency: 0 });
  const seen = [];
  const feed = new SupplyChainLogisticsInfiniteFeed({
    fetchPage: (p) => api.fetchPage(p), list, spinner, retryButton, counter, status,
    renderItem: (i) => ({ id: i.id }), onChange: (s) => seen.push(s.state)
  });
  assert.equal(spinner.hidden, true);
  const p = feed.loadNextPage();
  assert.equal(spinner.hidden, false);
  assert.equal(list.attrs['aria-busy'], 'true');
  await p;
  assert.equal(spinner.hidden, true);
  assert.equal(list.attrs['aria-busy'], 'false');
  assert.match(counter.textContent, /^12 of 132 /);
  assert.match(status.textContent, /Loaded page 1/);
  api.failNext(1);
  await feed.loadNextPage();
  assert.equal(retryButton.hidden, false);
  assert.match(status.textContent, /Could not load more/);
  await feed.retry();
  assert.equal(retryButton.hidden, true);
  assert.ok(seen.includes('loading') && seen.includes('error') && seen.includes('idle'));
});

test('observeSentinel returns false without a sentinel', () => {
  const { feed } = make();
  assert.equal(feed.observeSentinel(), false);
});

test('observeSentinel loads when intersecting and re-observes after each batch', async () => {
  const observers = [];
  const saved = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    constructor(cb, opts) { this.cb = cb; this.opts = opts; this.log = []; observers.push(this); }
    observe(el) { this.log.push('observe'); this.el = el; }
    unobserve() { this.log.push('unobserve'); }
    disconnect() { this.log.push('disconnect'); }
  };
  try {
    const sentinel = { hidden: false };
    const { api, feed } = make({ feed: { sentinel, rootMargin: '100px 0px' } });
    assert.equal(feed.observeSentinel(), true);
    const io = observers[0];
    assert.equal(io.opts.rootMargin, '100px 0px');
    io.cb([{ isIntersecting: false }]);
    assert.equal(api.calls.length, 0);
    io.cb([{ isIntersecting: true }]);
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(api.calls, [0]);
    assert.deepEqual(io.log, ['observe', 'unobserve', 'observe']);
    feed.observeSentinel();
    assert.ok(io.log.includes('disconnect'));
    feed.destroy();
    assert.ok(observers[1].log.includes('disconnect'));
  } finally {
    globalThis.IntersectionObserver = saved;
  }
});

test('sentinel is hidden once the feed is done', async () => {
  const sentinel = { hidden: false };
  const { feed } = make({ feed: { sentinel } });
  while (!feed.done) await feed.loadNextPage();
  assert.equal(sentinel.hidden, true);
});
