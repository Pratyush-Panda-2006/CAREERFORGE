import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgritechPrecisionFarmingInfiniteFeed,
  FeedController,
  ID_PREFIX,
  PAGE_SIZE,
  PAGE_OVERLAP,
  TOTAL_PAGES,
  TOTAL_ITEMS,
  BACK_TO_TOP_OFFSET,
  buildItem,
  buildPage,
  clamp,
  createMockApi,
  describeLoad,
  describeProgress,
  mulberry32,
  shouldShowBackToTop,
  splitDuplicates
} from './infinite-feed.js';

const tick = () => new Promise((r) => setImmediate(r));

test('module loads in Node without a DOM and exports the feed class', () => {
  assert.equal(typeof AgritechPrecisionFarmingInfiniteFeed, 'function');
  assert.equal(typeof document, 'undefined');
});

test('clamp handles bounds and non finite input', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-1, 0, 10), 0);
  assert.equal(clamp(11, 0, 10), 10);
  assert.equal(clamp(NaN, 2, 10), 2);
});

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

test('buildItem is deterministic and well formed', () => {
  const one = buildItem(7);
  assert.deepEqual(one, buildItem(7));
  assert.equal(one.id, ID_PREFIX + '-0008');
  assert.equal(one.index, 7);
  for (const key of ['title', 'subtitle', 'badge', 'glyph']) {
    assert.equal(typeof one[key], 'string');
    assert.ok(one[key].length > 0, key);
  }
  assert.ok(['ok', 'warn', 'bad', 'info'].includes(one.tone));
  assert.ok(one.stats.length >= 3);
  for (const [label, value] of one.stats) {
    assert.equal(typeof label, 'string');
    assert.ok(String(value).length > 0);
  }
});

test('items have unique ids across the whole dataset and contain no NaN or undefined text', () => {
  const ids = new Set();
  for (let i = 0; i < TOTAL_ITEMS; i += 1) {
    const item = buildItem(i);
    ids.add(item.id);
    const text = JSON.stringify(item);
    assert.ok(!text.includes('NaN') && !text.includes('undefined'), item.id);
  }
  assert.equal(ids.size, TOTAL_ITEMS);
});

test('first page has PAGE_SIZE items and no overlap', () => {
  const page = buildPage(1);
  assert.equal(page.items.length, PAGE_SIZE);
  assert.equal(page.items[0].index, 0);
  assert.equal(page.hasMore, true);
  assert.equal(page.total, TOTAL_ITEMS);
});

test('later pages repeat the boundary rows', () => {
  const p1 = buildPage(1);
  const p2 = buildPage(2);
  assert.equal(p2.items.length, PAGE_SIZE + PAGE_OVERLAP);
  const repeated = p2.items.slice(0, PAGE_OVERLAP).map((i) => i.id);
  assert.deepEqual(repeated, p1.items.slice(-PAGE_OVERLAP).map((i) => i.id));
});

test('last page reports hasMore false and out of range pages are empty', () => {
  assert.equal(buildPage(TOTAL_PAGES).hasMore, false);
  assert.equal(buildPage(TOTAL_PAGES).items.at(-1).index, TOTAL_ITEMS - 1);
  for (const bad of [0, -1, TOTAL_PAGES + 1, 1.5, NaN, undefined]) {
    const page = buildPage(bad);
    assert.deepEqual(page.items, []);
    assert.equal(page.hasMore, false);
  }
});

test('splitDuplicates drops known ids, repeats inside one batch and malformed rows', () => {
  const known = new Set(['a']);
  const { fresh, duplicates } = splitDuplicates(known, [{ id: 'a' }, { id: 'b' }, { id: 'b' }, null, { id: 7 }, { id: 'c' }]);
  assert.deepEqual(fresh.map((i) => i.id), ['b', 'c']);
  assert.equal(duplicates, 4);
  assert.deepEqual([...known], ['a'], 'does not mutate the known set');
});

test('splitDuplicates on empty input', () => {
  assert.deepEqual(splitDuplicates(new Set(), []), { fresh: [], duplicates: 0 });
});

test('shouldShowBackToTop uses a strict threshold', () => {
  assert.equal(shouldShowBackToTop(0), false);
  assert.equal(shouldShowBackToTop(BACK_TO_TOP_OFFSET), false);
  assert.equal(shouldShowBackToTop(BACK_TO_TOP_OFFSET + 1), true);
  assert.equal(shouldShowBackToTop(NaN), false);
  assert.equal(shouldShowBackToTop(50, 10), true);
});

test('describeProgress and describeLoad produce readable text', () => {
  assert.match(describeProgress(0, 0), /^No /);
  assert.match(describeProgress(12, 120), /^Showing 12 of 120 /);
  assert.match(describeLoad(2, 10, 2), /^Page 2 loaded, 10 new .*2 repeated skipped\.$/);
  assert.ok(!/repeated/.test(describeLoad(1, 1, 0)));
  assert.match(describeLoad(1, 1, 0), /1 new [a-z -]+[^s]\.$|1 new /);
});

test('mock api resolves pages and logs requests', async () => {
  const api = createMockApi({ delay: 0 });
  const page = await api.fetchPage(3);
  assert.equal(page.page, 3);
  assert.deepEqual(api.log, [3]);
});

test('mock api failNext rejects exactly once and can be cancelled', async () => {
  const api = createMockApi({ delay: 0 });
  api.failNext();
  assert.equal(api.pendingFailures(), 1);
  await assert.rejects(api.fetchPage(1), /503/);
  assert.equal(api.pendingFailures(), 0);
  assert.equal((await api.fetchPage(1)).items.length, PAGE_SIZE);
  api.failNext(2);
  api.cancelFailure();
  assert.equal(api.pendingFailures(), 0);
});

test('FeedController requires a fetchPage function', () => {
  assert.throws(() => new FeedController({}), TypeError);
});

test('controller loads pages in order and de-duplicates the overlap', async () => {
  const api = createMockApi({ delay: 0 });
  const appended = [];
  const c = new FeedController({ fetchPage: api.fetchPage, onAppend: (items, info) => appended.push([items.length, info.duplicates]) });
  await c.loadNextPage();
  await c.loadNextPage();
  await c.loadNextPage();
  assert.deepEqual(api.log, [1, 2, 3]);
  assert.deepEqual(appended, [[PAGE_SIZE, 0], [PAGE_SIZE, PAGE_OVERLAP], [PAGE_SIZE, PAGE_OVERLAP]]);
  assert.equal(c.count, PAGE_SIZE * 3);
  assert.equal(c.duplicatesSkipped, PAGE_OVERLAP * 2);
  assert.equal(new Set(c.items.map((i) => i.id)).size, c.count);
  assert.equal(c.total, TOTAL_ITEMS);
});

test('concurrent loadNextPage calls issue a single request', async () => {
  const api = createMockApi({ delay: 0 });
  const c = new FeedController({ fetchPage: api.fetchPage });
  const [a, b, d] = await Promise.all([c.loadNextPage(), c.loadNextPage(), c.loadNextPage()]);
  assert.equal(a.loaded, true);
  assert.deepEqual([b.reason, d.reason], ['loading', 'loading']);
  assert.deepEqual(api.log, [1]);
});

test('controller reaches done on the last page and refuses further loads', async () => {
  const api = createMockApi({ delay: 0 });
  const c = new FeedController({ fetchPage: api.fetchPage });
  for (let i = 0; i < TOTAL_PAGES; i += 1) await c.loadNextPage();
  assert.equal(c.status, 'done');
  assert.equal(c.count, TOTAL_ITEMS);
  const again = await c.loadNextPage();
  assert.deepEqual(again, { loaded: false, reason: 'done' });
  assert.equal(api.log.length, TOTAL_PAGES);
});

test('an error stops automatic loading until retry, and retry fetches the same page', async () => {
  const api = createMockApi({ delay: 0 });
  const errors = [];
  const c = new FeedController({ fetchPage: api.fetchPage, onError: (e) => errors.push(e.message) });
  await c.loadNextPage();
  api.failNext();
  const failed = await c.loadNextPage();
  assert.deepEqual(failed, { loaded: false, reason: 'error' });
  assert.equal(c.status, 'error');
  assert.match(c.error, /page 2/);
  assert.equal(errors.length, 1);
  assert.deepEqual(await c.loadNextPage(), { loaded: false, reason: 'error' });
  assert.deepEqual(api.log, [1, 2], 'no automatic second attempt');
  const ok = await c.retry();
  assert.equal(ok.loaded, true);
  assert.equal(ok.page, 2);
  assert.equal(c.status, 'idle');
  assert.equal(c.error, null);
  assert.deepEqual(api.log, [1, 2, 2]);
  assert.equal(c.count, PAGE_SIZE * 2);
});

test('retry does nothing when there is no error', async () => {
  const c = new FeedController({ fetchPage: createMockApi({ delay: 0 }).fetchPage });
  assert.deepEqual(await c.retry(), { loaded: false, reason: 'idle' });
});

test('a failed retry returns to the error state', async () => {
  const api = createMockApi({ delay: 0 });
  const c = new FeedController({ fetchPage: api.fetchPage });
  api.failNext(2);
  await c.loadNextPage();
  assert.equal((await c.retry()).reason, 'error');
  assert.equal(c.status, 'error');
  assert.equal((await c.retry()).loaded, true);
});

test('a malformed response is treated as an error', async () => {
  const c = new FeedController({ fetchPage: async () => ({ nope: true }) });
  const r = await c.loadNextPage();
  assert.equal(r.reason, 'error');
  assert.match(c.error, /Malformed/);
});

test('a non Error rejection is turned into a message', async () => {
  const c = new FeedController({ fetchPage: () => Promise.reject('offline') });
  await c.loadNextPage();
  assert.equal(c.error, 'offline');
});

test('a page made only of repeats adds nothing but still advances', async () => {
  const same = buildPage(1);
  const c = new FeedController({ fetchPage: async (p) => (p === 1 ? same : { ...same, page: p }) });
  await c.loadNextPage();
  const r = await c.loadNextPage();
  assert.equal(r.fresh, 0);
  assert.equal(r.duplicates, PAGE_SIZE);
  assert.equal(c.nextPage, 3);
  assert.equal(c.count, PAGE_SIZE);
});

test('an empty last page with hasMore false finishes the feed', async () => {
  const c = new FeedController({ fetchPage: async () => ({ items: [], hasMore: false }) });
  const r = await c.loadNextPage();
  assert.equal(r.loaded, true);
  assert.equal(c.status, 'done');
  assert.equal(c.count, 0);
});

test('responses that arrive after destroy are ignored', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const appended = [];
  const c = new FeedController({ fetchPage: async () => { await gate; return buildPage(1); }, onAppend: (i) => appended.push(i) });
  const pending = c.loadNextPage();
  c.destroy();
  release();
  assert.equal((await pending).reason, 'stale');
  assert.equal(appended.length, 0);
  assert.equal(c.count, 0);
  assert.deepEqual(await c.loadNextPage(), { loaded: false, reason: 'destroyed' });
});

test('reset discards an in-flight response and starts over', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const c = new FeedController({ fetchPage: async (p) => { if (p === 1 && release) await gate; return buildPage(p); } });
  const pending = c.loadNextPage();
  c.reset();
  release();
  assert.equal((await pending).reason, 'stale');
  assert.equal(c.count, 0);
  assert.equal(c.nextPage, 1);
  assert.equal(c.status, 'idle');
  release = null;
  assert.equal((await c.loadNextPage()).loaded, true);
});

test('onChange fires for loading and settled states', async () => {
  const states = [];
  const c = new FeedController({ fetchPage: createMockApi({ delay: 0 }).fetchPage, onChange: (ctl) => states.push(ctl.status) });
  await c.loadNextPage();
  await tick();
  assert.deepEqual(states, ['loading', 'idle']);
});

test('the same inputs always produce the same feed', async () => {
  const run = async () => {
    const c = new FeedController({ fetchPage: createMockApi({ delay: 0 }).fetchPage });
    await c.loadNextPage();
    await c.loadNextPage();
    return c.items.map((i) => i.id + i.title + i.badge);
  };
  assert.deepEqual(await run(), await run());
});
