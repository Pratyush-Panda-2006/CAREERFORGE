import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RealEstateLuxeVirtualScroller,
  DATASET_SIZES,
  DEFAULT_OVERSCAN,
  clamp,
  computeVisibleRange,
  describeItem,
  generateListings,
  maxScrollTop,
  mulberry32,
  nextIndexForKey,
  scrollTopForIndex,
  scrollTopToReveal
} from './virtual-scroller.js';

const RH = 96;
const VH = 560;

test('clamp and maxScrollTop', () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-5, 0, 3), 0);
  assert.equal(maxScrollTop(100, RH, VH), 100 * RH - VH);
  assert.equal(maxScrollTop(2, RH, VH), 0);
});

test('mulberry32 - seeded and repeatable', () => {
  const a = mulberry32(7);
  const b = mulberry32(7);
  const seqA = [a(), a(), a()];
  assert.deepEqual(seqA, [b(), b(), b()]);
  assert.ok(seqA.every((n) => n >= 0 && n < 1));
  assert.notEqual(mulberry32(8)(), seqA[0]);
});

test('computeVisibleRange - top of the list has no leading overscan', () => {
  const r = computeVisibleRange({ scrollTop: 0, viewportHeight: VH, rowHeight: RH, total: 1000, overscan: 5 });
  assert.equal(r.start, 0);
  assert.equal(r.firstVisible, 0);
  assert.equal(r.lastVisible, Math.ceil(VH / RH) - 1);
  assert.equal(r.end, r.lastVisible + 1 + 5);
  assert.equal(r.count, r.end - r.start);
});

test('computeVisibleRange - middle adds overscan on both sides', () => {
  const r = computeVisibleRange({ scrollTop: RH * 100, viewportHeight: RH * 10, rowHeight: RH, total: 1000, overscan: 4 });
  assert.equal(r.firstVisible, 100);
  assert.equal(r.lastVisible, 109);
  assert.equal(r.start, 96);
  assert.equal(r.end, 114);
});

test('computeVisibleRange - a partially scrolled row stays in the window', () => {
  const r = computeVisibleRange({ scrollTop: RH * 3 + 1, viewportHeight: RH * 5, rowHeight: RH, total: 100, overscan: 0 });
  assert.equal(r.firstVisible, 3);
  assert.equal(r.lastVisible, 8);
  assert.equal(r.count, 6);
});

test('computeVisibleRange - clamps scroll offsets that overshoot either end', () => {
  const o = { viewportHeight: RH * 6, rowHeight: RH, total: 40, overscan: 1 };
  const below = computeVisibleRange({ ...o, scrollTop: -500 });
  assert.equal(below.firstVisible, 0);
  const above = computeVisibleRange({ ...o, scrollTop: 1e9 });
  assert.equal(above.lastVisible, 39);
  assert.equal(above.end, 40);
  assert.equal(computeVisibleRange({ ...o, scrollTop: NaN }).firstVisible, 0);
});

test('computeVisibleRange - short lists show every row', () => {
  const r = computeVisibleRange({ scrollTop: 0, viewportHeight: RH * 20, rowHeight: RH, total: 3, overscan: 6 });
  assert.equal(r.start, 0);
  assert.equal(r.end, 3);
  assert.equal(r.lastVisible, 2);
});

test('computeVisibleRange - empty and degenerate inputs give an empty window', () => {
  assert.deepEqual(computeVisibleRange({ total: 0, viewportHeight: VH, rowHeight: RH }), {
    start: 0, end: 0, firstVisible: 0, lastVisible: -1, count: 0
  });
  assert.equal(computeVisibleRange({ total: 100, viewportHeight: 0, rowHeight: RH }).count, 0);
  assert.equal(computeVisibleRange({ total: 100, viewportHeight: VH, rowHeight: 0 }).count, 0);
  assert.equal(computeVisibleRange().count, 0);
});

test('computeVisibleRange - is deterministic for the same input', () => {
  const o = { scrollTop: 12345, viewportHeight: VH, rowHeight: RH, total: 50000, overscan: 5 };
  assert.deepEqual(computeVisibleRange(o), computeVisibleRange({ ...o }));
});

test('computeVisibleRange - 50,000 rows keep a small bounded window everywhere', () => {
  const total = 50000;
  const bound = Math.ceil(VH / RH) + 1 + 2 * DEFAULT_OVERSCAN;
  const limit = maxScrollTop(total, RH, VH);
  for (const top of [0, 1, RH * 123.4, limit / 2, limit - 1, limit]) {
    const r = computeVisibleRange({ scrollTop: top, viewportHeight: VH, rowHeight: RH, total });
    assert.ok(r.count > 0 && r.count <= bound, 'window of ' + r.count + ' at ' + top);
    assert.ok(r.start >= 0 && r.end <= total);
  }
  const last = computeVisibleRange({ scrollTop: limit, viewportHeight: VH, rowHeight: RH, total });
  assert.equal(last.lastVisible, total - 1);
});

test('scrollTopForIndex - maps index to offset and clamps', () => {
  const o = { total: 1000, rowHeight: RH, viewportHeight: VH };
  assert.equal(scrollTopForIndex(10, o), 10 * RH);
  assert.equal(scrollTopForIndex(-7, o), 0);
  assert.equal(scrollTopForIndex(NaN, o), 0);
  assert.equal(scrollTopForIndex('12', o), 12 * RH);
  assert.equal(scrollTopForIndex(999, o), maxScrollTop(1000, RH, VH));
  assert.equal(scrollTopForIndex(5e9, o), maxScrollTop(1000, RH, VH));
  assert.equal(scrollTopForIndex(3, { total: 0, rowHeight: RH, viewportHeight: VH }), 0);
});

test('scrollTopToReveal - only moves when the row is out of view', () => {
  const o = { total: 1000, rowHeight: RH, viewportHeight: RH * 10 };
  assert.equal(scrollTopToReveal(5, RH * 3, o), RH * 3);
  assert.equal(scrollTopToReveal(1, RH * 3, o), RH);
  assert.equal(scrollTopToReveal(20, 0, o), RH * 21 - RH * 10);
  assert.equal(scrollTopToReveal(999, 0, o), maxScrollTop(1000, RH, RH * 10));
  assert.equal(scrollTopToReveal(4, 0, { total: 0, rowHeight: RH, viewportHeight: VH }), 0);
});

test('nextIndexForKey - arrows, paging, home and end stay inside the list', () => {
  assert.equal(nextIndexForKey('ArrowDown', 4, 10), 5);
  assert.equal(nextIndexForKey('ArrowDown', 9, 10), 9);
  assert.equal(nextIndexForKey('ArrowUp', 0, 10), 0);
  assert.equal(nextIndexForKey('ArrowUp', 5, 10), 4);
  assert.equal(nextIndexForKey('PageDown', 5, 100, 12), 17);
  assert.equal(nextIndexForKey('PageDown', 95, 100, 12), 99);
  assert.equal(nextIndexForKey('PageUp', 5, 100, 12), 0);
  assert.equal(nextIndexForKey('Home', 40, 100), 0);
  assert.equal(nextIndexForKey('End', 40, 100), 99);
  assert.equal(nextIndexForKey('ArrowDown', -1, 10), 0);
  assert.equal(nextIndexForKey('x', 3, 10), null);
  assert.equal(nextIndexForKey('ArrowDown', 0, 0), null);
});

test('RealEstateLuxeVirtualScroller - setItems builds a window and exposes counts', () => {
  const s = new RealEstateLuxeVirtualScroller({ viewportHeight: VH, rowHeight: RH, overscan: 3 });
  const stats = s.setItems(generateListings(1000));
  assert.equal(s.total, 1000);
  assert.equal(stats.range.start, 0);
  assert.equal(stats.renderedNodes, stats.range.count);
  assert.equal(stats.renderedNodes, Math.ceil(VH / RH) + 3);
  assert.equal(s.activeIndex, 0);
});

test('RealEstateLuxeVirtualScroller - calculateVisibleRange honours an explicit scrollTop', () => {
  const s = new RealEstateLuxeVirtualScroller({ viewportHeight: RH * 10, rowHeight: RH, overscan: 2 });
  s.setItems(generateListings(500));
  const r = s.calculateVisibleRange(RH * 50);
  assert.equal(r.firstVisible, 50);
  assert.equal(r.start, 48);
  assert.equal(r.end, 62);
});

test('RealEstateLuxeVirtualScroller - scrollToIndex clamps, moves the window and returns the index', () => {
  const s = new RealEstateLuxeVirtualScroller({ viewportHeight: RH * 10, rowHeight: RH, overscan: 2 });
  s.setItems(generateListings(1000));
  assert.equal(s.scrollToIndex(250), 250);
  assert.equal(s.range.firstVisible, 250);
  assert.equal(s.activeIndex, 250);
  assert.equal(s.scrollToIndex(-9), 0);
  assert.equal(s.range.start, 0);
  assert.equal(s.scrollToIndex(99999), 999);
  assert.equal(s.range.lastVisible, 999);
  assert.equal(s.range.end, 1000);
});

test('RealEstateLuxeVirtualScroller - empty and invalid datasets are safe', () => {
  const s = new RealEstateLuxeVirtualScroller({ viewportHeight: VH, rowHeight: RH });
  assert.equal(s.setItems([]).renderedNodes, 0);
  assert.equal(s.scrollToIndex(5), -1);
  assert.equal(s.activeIndex, -1);
  assert.equal(s.setItems(null).range.count, 0);
  assert.equal(s.setActive(3), -1);
});

test('RealEstateLuxeVirtualScroller - 50,000 rows render only a handful of nodes at any offset', () => {
  const s = new RealEstateLuxeVirtualScroller({ viewportHeight: VH, rowHeight: RH });
  const items = generateListings(50000);
  assert.equal(items.length, 50000);
  s.setItems(items);
  const bound = Math.ceil(VH / RH) + 1 + 2 * DEFAULT_OVERSCAN;
  for (const idx of [0, 1, 24999, 49998, 49999, 1e9]) {
    s.scrollToIndex(idx);
    assert.ok(s.renderWindow().renderedNodes <= bound);
  }
  assert.equal(s.range.lastVisible, 49999);
});

test('RealEstateLuxeVirtualScroller - onRender callback receives telemetry', () => {
  let last = null;
  const s = new RealEstateLuxeVirtualScroller({ viewportHeight: VH, rowHeight: RH, onRender: (st) => { last = st; } });
  s.setItems(generateListings(10000));
  assert.equal(last.total, 10000);
  assert.ok(last.renderMs >= 0);
  assert.ok(DATASET_SIZES.includes(10000));
});

test('generateListings - deterministic, sized and prefix-stable across dataset sizes', () => {
  const a = generateListings(300);
  const b = generateListings(300);
  assert.deepEqual(a, b);
  assert.equal(a.length, 300);
  assert.equal(new Set(a.map((x) => x.id)).size, 300);
  assert.deepEqual(generateListings(1000).slice(0, 300), a);
  assert.deepEqual(generateListings(0), []);
  assert.deepEqual(generateListings(-4), []);
});

test('describeItem - every generated row is displayable', () => {
  for (const item of generateListings(500)) {
    const d = describeItem(item);
    assert.equal(typeof d.title, 'string');
    assert.ok(d.title.length > 0);
    assert.equal(typeof d.label, 'string');
    assert.ok(d.label.length > d.title.length - 1);
    assert.ok(!/undefined|NaN|\[object/.test(d.label), d.label);
  }
});

import { formatPrice } from './virtual-scroller.js';

test('formatPrice - compact dollar amounts', () => {
  assert.equal(formatPrice(1250000), '$1.25M');
  assert.equal(formatPrice(18400000), '$18.4M');
  assert.equal(formatPrice(5000000), '$5M');
  assert.equal(formatPrice(950000), '$950K');
  assert.equal(formatPrice(-3), '$0K');
  assert.equal(formatPrice('abc'), '$0K');
});

test('generateListings - luxury register fields stay in range', () => {
  const types = new Set(['Penthouse', 'Villa', 'Townhouse', 'Estate', 'Loft']);
  const statuses = new Set(['Active', 'New', 'Under offer', 'Sold']);
  for (const home of generateListings(800)) {
    assert.match(home.id, /^VG-\d{6}$/);
    assert.ok(types.has(home.type) && statuses.has(home.status));
    assert.ok(home.beds >= 1 && home.baths >= 1 && home.sqft >= 1400);
    assert.ok(home.price >= 1000000 && home.price <= 80000000, 'price ' + home.price);
    assert.equal(home.price % 50000, 0);
    assert.ok(['good', 'info', 'warn', 'bad'].includes(home.tone));
  }
});

test('describeItem - builds a readable address, layout and price label', () => {
  const home = { id: 'VG-000001', number: 214, street: 'Aurelian Way', district: 'Skyline Quarter', city: 'Manhattan, NY', hue: 220, type: 'Penthouse', beds: 3, baths: 4, sqft: 3210, price: 7250000, status: 'Under offer', tone: 'warn' };
  const d = describeItem(home);
  assert.equal(d.title, '214 Aurelian Way');
  assert.equal(d.value, '$7.25M');
  assert.equal(d.sqft, '3,210');
  assert.match(d.label, /Penthouse at 214 Aurelian Way.*3 bd · 4 ba · 3,210 sq ft.*Under offer.*\$7\.25M/);
});

test('generateListings - every status and type appears across a large register', () => {
  const rows = generateListings(3000);
  assert.equal(new Set(rows.map((r) => r.status)).size, 4);
  assert.equal(new Set(rows.map((r) => r.type)).size, 5);
});
