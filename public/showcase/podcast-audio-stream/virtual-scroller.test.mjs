import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PodcastAudioStreamVirtualScroller,
  DATASET_SIZES,
  DEFAULT_OVERSCAN,
  DEFAULT_ROW_HEIGHT,
  clamp,
  computeVisibleRange,
  describeItem,
  generateItems,
  maxScrollTop,
  mulberry32,
  nextIndexForKey,
  scrollTopForIndex,
  scrollTopToReveal,
  formatPlays,
  waveBars
} from './virtual-scroller.js';

const RH = 40;
const VH = 400;

test('clamp keeps values inside the bounds', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(99, 0, 10), 10);
});

test('maxScrollTop is zero when the list is shorter than the viewport', () => {
  assert.equal(maxScrollTop(5, RH, VH), 0);
  assert.equal(maxScrollTop(10, RH, VH), 0);
  assert.equal(maxScrollTop(100, RH, VH), 3600);
});

test('range at the top includes overscan only below', () => {
  const r = computeVisibleRange({ scrollTop: 0, viewportHeight: VH, rowHeight: RH, total: 1000, overscan: 4 });
  assert.deepEqual(r, { start: 0, end: 14, firstVisible: 0, lastVisible: 9, count: 14 });
});

test('range in the middle is widened on both sides', () => {
  const r = computeVisibleRange({ scrollTop: 4000, viewportHeight: VH, rowHeight: RH, total: 1000, overscan: 3 });
  assert.equal(r.firstVisible, 100);
  assert.equal(r.lastVisible, 109);
  assert.equal(r.start, 97);
  assert.equal(r.end, 113);
});

test('a partially scrolled row counts as visible', () => {
  const r = computeVisibleRange({ scrollTop: 50, viewportHeight: VH, rowHeight: RH, total: 1000, overscan: 0 });
  assert.equal(r.firstVisible, 1);
  assert.equal(r.lastVisible, 11);
  assert.equal(r.count, 11);
});

test('range at the very bottom stops at the last row', () => {
  const total = 1000;
  const r = computeVisibleRange({ scrollTop: 1e9, viewportHeight: VH, rowHeight: RH, total, overscan: 5 });
  assert.equal(r.end, total);
  assert.equal(r.lastVisible, total - 1);
  assert.equal(r.firstVisible, total - 10);
});

test('overscan 0 renders exactly the visible rows', () => {
  const r = computeVisibleRange({ scrollTop: 800, viewportHeight: VH, rowHeight: RH, total: 500, overscan: 0 });
  assert.equal(r.start, r.firstVisible);
  assert.equal(r.end, r.lastVisible + 1);
});

test('a short list renders every row and nothing more', () => {
  const r = computeVisibleRange({ scrollTop: 0, viewportHeight: VH, rowHeight: RH, total: 3, overscan: 5 });
  assert.deepEqual([r.start, r.end, r.count], [0, 3, 3]);
});

test('empty list and zero-size inputs give an empty window', () => {
  const empty = { start: 0, end: 0, firstVisible: 0, lastVisible: -1, count: 0 };
  assert.deepEqual(computeVisibleRange({ total: 0, viewportHeight: VH, rowHeight: RH }), empty);
  assert.deepEqual(computeVisibleRange({ total: 10, viewportHeight: 0, rowHeight: RH }), empty);
  assert.deepEqual(computeVisibleRange({ total: 10, viewportHeight: VH, rowHeight: 0 }), empty);
  assert.deepEqual(computeVisibleRange(), empty);
});

test('negative, NaN and non-finite offsets are treated safely', () => {
  const top = computeVisibleRange({ scrollTop: 0, viewportHeight: VH, rowHeight: RH, total: 100, overscan: 2 });
  assert.deepEqual(computeVisibleRange({ scrollTop: -500, viewportHeight: VH, rowHeight: RH, total: 100, overscan: 2 }), top);
  assert.deepEqual(computeVisibleRange({ scrollTop: NaN, viewportHeight: VH, rowHeight: RH, total: 100, overscan: 2 }), top);
  const bottom = computeVisibleRange({ scrollTop: Infinity, viewportHeight: VH, rowHeight: RH, total: 100, overscan: 2 });
  assert.equal(bottom.end, 100);
});

test('negative or fractional overscan falls back to a sane value', () => {
  const a = computeVisibleRange({ scrollTop: 2000, viewportHeight: VH, rowHeight: RH, total: 500, overscan: -4 });
  assert.equal(a.start, a.firstVisible);
  const b = computeVisibleRange({ scrollTop: 2000, viewportHeight: VH, rowHeight: RH, total: 500, overscan: 2.9 });
  assert.equal(b.start, b.firstVisible - 2);
});

test('window size stays bounded for a 50,000 row list at every offset', () => {
  const total = 50000;
  const limit = Math.ceil(VH / RH) + 1 + 2 * DEFAULT_OVERSCAN;
  for (let top = 0; top <= total * RH; top += 123457) {
    const r = computeVisibleRange({ scrollTop: top, viewportHeight: VH, rowHeight: RH, total });
    assert.ok(r.count <= limit, 'window of ' + r.count + ' rows at ' + top);
    assert.ok(r.start >= 0 && r.end <= total);
  }
});

test('consecutive rows differ by at most one row of window movement', () => {
  const a = computeVisibleRange({ scrollTop: 4000, viewportHeight: VH, rowHeight: RH, total: 9000, overscan: 3 });
  const b = computeVisibleRange({ scrollTop: 4000 + RH, viewportHeight: VH, rowHeight: RH, total: 9000, overscan: 3 });
  assert.equal(b.start - a.start, 1);
  assert.equal(b.end - a.end, 1);
});

test('scrollTopForIndex clamps negative, NaN and out-of-range targets', () => {
  const opts = { total: 1000, rowHeight: RH, viewportHeight: VH };
  assert.equal(scrollTopForIndex(0, opts), 0);
  assert.equal(scrollTopForIndex(250, opts), 10000);
  assert.equal(scrollTopForIndex(-9, opts), 0);
  assert.equal(scrollTopForIndex(NaN, opts), 0);
  assert.equal(scrollTopForIndex(5000, opts), maxScrollTop(1000, RH, VH));
  assert.equal(scrollTopForIndex(3, { total: 0, rowHeight: RH, viewportHeight: VH }), 0);
});

test('scrollTopForIndex can centre a row', () => {
  const opts = { total: 1000, rowHeight: RH, viewportHeight: VH };
  assert.equal(scrollTopForIndex(100, { ...opts, align: 'center' }), 100 * RH - (VH - RH) / 2);
  assert.equal(scrollTopForIndex(1, { ...opts, align: 'center' }), 0);
});

test('scrollTopToReveal only moves when the row is outside the viewport', () => {
  const opts = { total: 1000, rowHeight: RH, viewportHeight: VH };
  assert.equal(scrollTopToReveal(5, 0, opts), 0);
  assert.equal(scrollTopToReveal(10, 0, opts), 40);
  assert.equal(scrollTopToReveal(2, 800, opts), 80);
  assert.equal(scrollTopToReveal(999, 0, opts), maxScrollTop(1000, RH, VH));
  assert.equal(scrollTopToReveal(4, 0, { total: 0, rowHeight: RH, viewportHeight: VH }), 0);
});

test('nextIndexForKey follows the listbox keyboard pattern', () => {
  assert.equal(nextIndexForKey('ArrowDown', 0, 100), 1);
  assert.equal(nextIndexForKey('ArrowDown', 99, 100), 99);
  assert.equal(nextIndexForKey('ArrowUp', 0, 100), 0);
  assert.equal(nextIndexForKey('ArrowUp', 5, 100), 4);
  assert.equal(nextIndexForKey('PageDown', 0, 100, 9), 9);
  assert.equal(nextIndexForKey('PageDown', 95, 100, 9), 99);
  assert.equal(nextIndexForKey('PageUp', 5, 100, 9), 0);
  assert.equal(nextIndexForKey('Home', 50, 100), 0);
  assert.equal(nextIndexForKey('End', 50, 100), 99);
});

test('nextIndexForKey handles no focus yet, unknown keys and empty lists', () => {
  assert.equal(nextIndexForKey('ArrowDown', -1, 10), 0);
  assert.equal(nextIndexForKey('ArrowUp', -1, 10), 0);
  assert.equal(nextIndexForKey('PageDown', -1, 100, 8), 7);
  assert.equal(nextIndexForKey('a', 3, 10), null);
  assert.equal(nextIndexForKey('Home', 0, 0), null);
  assert.equal(nextIndexForKey('PageDown', 0, 100, 0), 1);
});

test('mulberry32 is deterministic and stays in [0, 1)', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const c = mulberry32(43);
  const seqA = Array.from({ length: 20 }, () => a());
  const seqB = Array.from({ length: 20 }, () => b());
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, Array.from({ length: 20 }, () => c()));
  assert.ok(seqA.every((v) => v >= 0 && v < 1));
});

test('dataset sizes offer 1k, 10k and 50k', () => {
  assert.deepEqual(DATASET_SIZES, [1000, 10000, 50000]);
});

test('generateItems is deterministic and prefix-stable across sizes', () => {
  const small = generateItems(1000);
  const large = generateItems(10000);
  assert.equal(small.length, 1000);
  assert.deepEqual(small, large.slice(0, 1000));
  assert.deepEqual(generateItems(50), generateItems(50));
});

test('generateItems handles empty and invalid counts', () => {
  assert.deepEqual(generateItems(0), []);
  assert.deepEqual(generateItems(-5), []);
  assert.deepEqual(generateItems('abc'), []);
  assert.equal(generateItems(7.9).length, 7);
});

test('50,000 generated rows all describe cleanly', () => {
  const rows = generateItems(50000);
  assert.equal(rows.length, 50000);
  for (let i = 0; i < rows.length; i += 997) {
    const d = describeItem(rows[i]);
    assert.ok(d.title && d.sub && d.value, 'row ' + i + ' has display text');
    assert.ok(['good', 'warn', 'bad', 'info'].includes(d.tone));
    assert.ok(!/undefined|NaN/.test(Object.values(d).join(' ')), 'row ' + i + ' has no undefined or NaN');
  }
});

test('podcast: episodes are numbered from one and reference known tiers', () => {
  const rows = generateItems(300);
  assert.equal(rows[0].episode, 1);
  assert.equal(rows[299].episode, 300);
  assert.ok(rows.every((r) => ['free', 'premium', 'live'].includes(r.tier)));
  assert.ok(rows.every((r) => r.minutes >= 18 && r.minutes < 102));
});

test('podcast: a different seed gives a different catalogue', () => {
  assert.notDeepEqual(generateItems(30, 1), generateItems(30, 2));
});

test('podcast: formatPlays abbreviates thousands and millions', () => {
  assert.equal(formatPlays(0), '0 plays');
  assert.equal(formatPlays(999), '999 plays');
  assert.equal(formatPlays(1500), '1.5K plays');
  assert.equal(formatPlays(250000), '250K plays');
  assert.equal(formatPlays(2400000), '2.4M plays');
});

test('podcast: waveBars is deterministic and stays inside 24-93 percent', () => {
  const a = waveBars(1234);
  assert.deepEqual(a, waveBars(1234));
  assert.notDeepEqual(a, waveBars(1235));
  assert.equal(a.length, 14);
  assert.ok(a.every((h) => h >= 24 && h < 94));
  assert.equal(waveBars(5, 0).length, 0);
});

test('podcast: describeItem labels the tier and episode tag', () => {
  const d = describeItem({ episode: 42, show: 'Deep Compute', topic: 'T', guest: 'A B', role: 'Founder', minutes: 30, plays: 1200, tier: 'live', wave: 3 });
  assert.equal(d.tag, 'EP 00042');
  assert.equal(d.pill, 'Live taping');
  assert.equal(d.tone, 'warn');
  assert.equal(d.value, '30 min');
  assert.equal(d.meta, '1.2K plays');
  assert.equal(describeItem({ episode: 1, show: 's', topic: 't', guest: 'g', role: 'r', minutes: 1, plays: 1, tier: 'nope', wave: 1 }).pill, 'Free');
});

test('class: setItems on a headless scroller reports a bounded window', () => {
  const s = new PodcastAudioStreamVirtualScroller({ rowHeight: RH, viewportHeight: VH, overscan: 3 });
  const stats = s.setItems(generateItems(50000));
  assert.equal(stats.total, 50000);
  assert.equal(stats.range.start, 0);
  assert.equal(stats.range.end, 13);
  assert.equal(stats.renderedNodes, 13);
  assert.equal(s.activeIndex, 0);
});

test('class: calculateVisibleRange matches the pure function', () => {
  const s = new PodcastAudioStreamVirtualScroller({ rowHeight: RH, viewportHeight: VH, overscan: 2 });
  s.setItems(generateItems(1000));
  const expected = computeVisibleRange({ scrollTop: 1234, viewportHeight: VH, rowHeight: RH, total: 1000, overscan: 2 });
  assert.deepEqual(s.calculateVisibleRange(1234), expected);
});

test('class: scrollToIndex clamps and moves the window', () => {
  const s = new PodcastAudioStreamVirtualScroller({ rowHeight: RH, viewportHeight: VH, overscan: 0 });
  s.setItems(generateItems(10000));
  assert.equal(s.scrollToIndex(2500), 2500);
  assert.equal(s.range.firstVisible, 2500);
  assert.equal(s.scrollToIndex(-4), 0);
  assert.equal(s.range.firstVisible, 0);
  assert.equal(s.scrollToIndex(NaN), 0);
  assert.equal(s.scrollToIndex(99999), 9999);
  assert.equal(s.range.end, 10000);
  assert.equal(s.activeIndex, 9999);
});

test('class: scrollToIndex on an empty list does nothing', () => {
  const s = new PodcastAudioStreamVirtualScroller({ rowHeight: RH, viewportHeight: VH });
  s.setItems([]);
  assert.equal(s.scrollToIndex(5), -1);
  assert.equal(s.activeIndex, -1);
  assert.equal(s.renderWindow().renderedNodes, 0);
});

test('class: setItems resets scroll, selection and tolerates bad input', () => {
  const s = new PodcastAudioStreamVirtualScroller({ rowHeight: RH, viewportHeight: VH });
  s.setItems(generateItems(500));
  s.scrollToIndex(300);
  s.setItems(null);
  assert.equal(s.total, 0);
  assert.equal(s.scrollTop, 0);
  assert.equal(s.activeIndex, -1);
  s.setItems(generateItems(20));
  assert.equal(s.activeIndex, 0);
  assert.equal(s.range.start, 0);
});

test('class: onRender receives telemetry on every render', () => {
  const seen = [];
  const s = new PodcastAudioStreamVirtualScroller({ rowHeight: RH, viewportHeight: VH, onRender: (st) => seen.push(st) });
  s.setItems(generateItems(100));
  s.scrollToIndex(50);
  assert.equal(seen.length, 2);
  assert.ok(seen.every((st) => st.renderMs >= 0 && st.total === 100));
});

test('class: defaults are sane', () => {
  const s = new PodcastAudioStreamVirtualScroller();
  assert.equal(s.rowHeight, DEFAULT_ROW_HEIGHT);
  assert.equal(s.overscan, DEFAULT_OVERSCAN);
  assert.equal(s.total, 0);
  assert.deepEqual(s.calculateVisibleRange(0), computeVisibleRange({ total: 0 }));
});
