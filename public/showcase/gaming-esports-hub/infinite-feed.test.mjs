import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubInfiniteFeed, buildItem, createMockApi, renderItem, PAGE_SIZE, TOTAL_ITEMS } from './infinite-feed.js';

const instant = () => Promise.resolve();

function fakeElement(tag = 'div') {
  const el = {
    tag, children: [], attrs: {}, className: '', textContent: '', hidden: false,
    appendChild(child) { el.children.push(child); return child; },
    setAttribute(name, value) { el.attrs[name] = String(value); },
    focus() { el.focused = true; }
  };
  return el;
}
const fakeDoc = { createElement: (tag) => fakeElement(tag) };

class FakeObserver {
  static instances = [];
  constructor(callback, options) {
    this.callback = callback; this.options = options; this.observed = []; this.unobserved = []; this.disconnected = false;
    FakeObserver.instances.push(this);
  }
  observe(el) { this.observed.push(el); }
  unobserve(el) { this.unobserved.push(el); }
  disconnect() { this.disconnected = true; }
  fire(isIntersecting) { return this.callback([{ isIntersecting }]); }
}

function makeFeed(extra = {}) {
  const api = createMockApi({ delay: instant });
  const elements = {
    list: fakeElement('ol'), sentinel: fakeElement(), status: fakeElement(), spinner: fakeElement(),
    errorPanel: fakeElement(), errorText: fakeElement(), counter: fakeElement(), topButton: fakeElement('button'),
    topSentinel: fakeElement(), heading: fakeElement('h1')
  };
  const feed = new GamingEsportsHubInfiniteFeed({
    fetchPage: (page) => api.fetchPage(page), elements, document: fakeDoc,
    IntersectionObserver: FakeObserver, window: { scrollTo(arg) { elements.scrolled = arg; } }, ...extra
  });
  return { api, elements, feed };
}

test('buildItem is deterministic and has the expected shape', () => {
  assert.deepEqual(buildItem(5), buildItem(5));
  const item = buildItem(0);
  for (const key of ['id', 'tag', 'title', 'blurb', 'meta']) assert.equal(typeof item[key], 'string');
  assert.notEqual(buildItem(1).id, buildItem(2).id);
  assert.ok(item.value >= 0);
});

test('mock api returns page-size batches with a hasMore flag', async () => {
  const api = createMockApi({ delay: instant });
  const first = await api.fetchPage(0);
  assert.equal(first.items.length, PAGE_SIZE);
  assert.equal(first.hasMore, true);
  assert.equal(first.total, TOTAL_ITEMS);
  const last = await api.fetchPage(Math.ceil(TOTAL_ITEMS / PAGE_SIZE) - 1);
  assert.equal(last.hasMore, false);
});

test('mock api never leaves a gap and every third page overlaps the previous one', async () => {
  const api = createMockApi({ delay: instant });
  const ids = new Set();
  let overlapSeen = 0;
  for (let page = 0; page * PAGE_SIZE < TOTAL_ITEMS; page += 1) {
    const res = await api.fetchPage(page);
    for (const item of res.items) {
      if (ids.has(item.id)) overlapSeen += 1;
      ids.add(item.id);
    }
  }
  assert.equal(ids.size, TOTAL_ITEMS);
  assert.ok(overlapSeen > 0);
});

test('mock api rejects invalid pages and fails exactly as often as asked', async () => {
  const api = createMockApi({ delay: instant });
  await assert.rejects(() => api.fetchPage(-1), RangeError);
  await assert.rejects(() => api.fetchPage(1.5), RangeError);
  api.failNext(2);
  await assert.rejects(() => api.fetchPage(0), /Simulated/);
  await assert.rejects(() => api.fetchPage(0), /Simulated/);
  assert.equal((await api.fetchPage(0)).items.length, PAGE_SIZE);
});

test('mock api beyond the end returns an empty final page', async () => {
  const api = createMockApi({ delay: instant });
  const res = await api.fetchPage(50);
  assert.deepEqual(res.items, []);
  assert.equal(res.hasMore, false);
});

test('constructor requires fetchPage', () => {
  assert.throws(() => new GamingEsportsHubInfiniteFeed({}), TypeError);
});

test('appendItems adds new items and skips duplicates and invalid entries', () => {
  const { feed, elements } = makeFeed();
  assert.equal(feed.appendItems([buildItem(0), buildItem(1)]), 2);
  assert.equal(feed.appendItems([buildItem(1), buildItem(2), null, {}]), 1);
  assert.equal(feed.items.length, 3);
  assert.equal(feed.duplicatesSkipped, 1);
  assert.equal(elements.list.children.length, 3);
});

test('renderItem builds a card with text only', () => {
  const li = renderItem(fakeDoc, buildItem(3));
  assert.equal(li.className, 'feed-card');
  assert.equal(li.children.length, 4);
  assert.equal(li.children[1].tag, 'h3');
  assert.match(li.children[3].textContent, /#4$/);
});

test('loadNextPage appends one page and updates the counter and live status', async () => {
  const { feed, elements } = makeFeed();
  const res = await feed.loadNextPage();
  assert.equal(res.added, PAGE_SIZE);
  assert.equal(feed.page, 1);
  assert.match(elements.counter.textContent, new RegExp('^' + PAGE_SIZE + ' of ' + TOTAL_ITEMS));
  assert.match(elements.status.textContent, /loaded/);
  assert.equal(elements.spinner.hidden, true);
});

test('loading all pages ends with done, all items unique and duplicates counted', async () => {
  const { feed, elements } = makeFeed();
  let guard = 0;
  while (!feed.done && guard < 50) { await feed.loadNextPage(); guard += 1; }
  assert.equal(feed.done, true);
  assert.equal(feed.items.length, TOTAL_ITEMS);
  assert.equal(new Set(feed.items.map((i) => i.id)).size, TOTAL_ITEMS);
  assert.ok(feed.duplicatesSkipped > 0);
  assert.equal(elements.sentinel.hidden, true);
  assert.deepEqual(await feed.loadNextPage(), { skipped: true });
});

test('concurrent loadNextPage calls only fetch once', async () => {
  let calls = 0;
  const { feed } = makeFeed({ fetchPage: async (page) => { calls += 1; return createMockApi({ delay: instant }).fetchPage(page); } });
  const [a, b] = await Promise.all([feed.loadNextPage(), feed.loadNextPage()]);
  assert.equal(calls, 1);
  assert.ok(a.skipped || b.skipped);
});

test('a failed fetch shows the error panel, blocks loading and retry recovers the same page', async () => {
  const { api, feed, elements } = makeFeed();
  await feed.loadNextPage();
  api.failNext();
  const res = await feed.loadNextPage();
  assert.equal(res.error, true);
  assert.equal(feed.page, 1);
  assert.equal(elements.errorPanel.hidden, false);
  assert.match(elements.errorText.textContent, /Simulated/);
  assert.deepEqual(await feed.loadNextPage(), { skipped: true });
  const retried = await feed.retry();
  assert.equal(retried.added > 0, true);
  assert.equal(feed.page, 2);
  assert.equal(elements.errorPanel.hidden, true);
  assert.deepEqual(await feed.retry(), { skipped: true });
});

test('handleError wraps non-Error values and a malformed response counts as an error', async () => {
  const { feed } = makeFeed({ fetchPage: async () => ({ nope: true }) });
  assert.equal(feed.handleError('boom').message, 'boom');
  feed.error = null;
  const res = await feed.loadNextPage();
  assert.equal(res.error, true);
  assert.match(feed.stats.error, /Malformed/);
});

test('observeSentinel loads when intersecting and re-arms after each load', async () => {
  FakeObserver.instances.length = 0;
  const { feed, elements } = makeFeed();
  assert.equal(feed.observeSentinel(), true);
  const observer = FakeObserver.instances[0];
  assert.deepEqual(observer.observed, [elements.sentinel]);
  observer.fire(false);
  await Promise.resolve();
  assert.equal(feed.items.length, 0);
  observer.fire(true);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(feed.items.length, PAGE_SIZE);
  assert.equal(observer.unobserved.length, 1);
  assert.equal(observer.observed.length, 2);
});

test('observeSentinel reports false without IntersectionObserver or a sentinel', () => {
  const { feed } = makeFeed({ IntersectionObserver: undefined });
  feed.ObserverCtor = undefined;
  assert.equal(feed.observeSentinel(), false);
  const other = makeFeed();
  other.feed.els.sentinel = null;
  assert.equal(other.feed.observeSentinel(), false);
});

test('back to top button follows the top sentinel and scrolls instantly with reduced motion', () => {
  FakeObserver.instances.length = 0;
  const { feed, elements } = makeFeed({ reducedMotion: true });
  assert.equal(feed.observeBackToTop(), true);
  const observer = FakeObserver.instances[0];
  observer.fire(false);
  assert.equal(elements.topButton.hidden, false);
  observer.fire(true);
  assert.equal(elements.topButton.hidden, true);
  feed.scrollToTop();
  assert.deepEqual(elements.scrolled, { top: 0, behavior: 'auto' });
  assert.equal(elements.heading.focused, true);
});

test('scrollToTop uses smooth scrolling by default', () => {
  const { feed, elements } = makeFeed();
  feed.scrollToTop();
  assert.equal(elements.scrolled.behavior, 'smooth');
});

test('destroy disconnects both observers', () => {
  FakeObserver.instances.length = 0;
  const { feed } = makeFeed();
  feed.observeSentinel();
  feed.observeBackToTop();
  feed.destroy();
  assert.ok(FakeObserver.instances.every((o) => o.disconnected));
  assert.equal(feed.observer, null);
});
