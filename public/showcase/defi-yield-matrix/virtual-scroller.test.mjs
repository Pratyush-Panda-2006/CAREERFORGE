import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DefiYieldMatrixVirtualScroller,
  DATASET_SIZES,
  DEFAULT_OVERSCAN,
  clamp,
  computeVisibleRange,
  describeItem,
  formatUsd,
  generatePools,
  maxScrollTop,
  nextIndexForKey,
  scrollTopForIndex,
  scrollTopToReveal
} from './virtual-scroller.js';

const RH = 60;
const VH = 560;

test('clamp and maxScrollTop', () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-5, 0, 3), 0);
  assert.equal(maxScrollTop(100, RH, VH), 100 * RH - VH);
  assert.equal(maxScrollTop(2, RH, VH), 0);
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

test('computeVisibleRange - partially scrolled row is included', () => {
  const r = computeVisibleRange({ scrollTop: RH * 3 + 1, viewportHeight: RH * 5, rowHeight: RH, total: 100, overscan: 0 });
  assert.equal(r.firstVisible, 3);
  assert.equal(r.lastVisible, 8);
  assert.equal(r.count, 6);
});

test('computeVisibleRange - overscan 0 returns only visible rows', () => {
  const r = computeVisibleRange({ scrollTop: RH * 20, viewportHeight: RH * 7, rowHeight: RH, total: 500, overscan: 0 });
  assert.equal(r.start, 20);
  assert.equal(r.end, 27);
});

test('computeVisibleRange - bottom boundary clamps to the last row', () => {
  const total = 1000;
  const r = computeVisibleRange({ scrollTop: 1e12, viewportHeight: VH, rowHeight: RH, total, overscan: 6 });
  assert.equal(r.lastVisible, total - 1);
  assert.equal(r.end, total);
  assert.ok(r.start >= 0 && r.start < r.end);
});

test('computeVisibleRange - negative and invalid scroll offsets clamp to the top', () => {
  const base = { viewportHeight: VH, rowHeight: RH, total: 1000 };
  assert.equal(computeVisibleRange({ ...base, scrollTop: -400 }).start, 0);
  assert.equal(computeVisibleRange({ ...base, scrollTop: NaN }).firstVisible, 0);
});

test('computeVisibleRange - list shorter than the viewport shows everything', () => {
  const r = computeVisibleRange({ scrollTop: 300, viewportHeight: VH, rowHeight: RH, total: 3, overscan: 6 });
  assert.equal(r.start, 0);
  assert.equal(r.end, 3);
  assert.equal(r.lastVisible, 2);
});

test('computeVisibleRange - empty list and zero-size viewport give an empty window', () => {
  assert.deepEqual(computeVisibleRange({ total: 0, viewportHeight: VH, rowHeight: RH }), {
    start: 0, end: 0, firstVisible: 0, lastVisible: -1, count: 0
  });
  assert.equal(computeVisibleRange({ total: 100, viewportHeight: 0, rowHeight: RH }).count, 0);
  assert.equal(computeVisibleRange({ total: 100, viewportHeight: VH, rowHeight: 0 }).count, 0);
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

test('DefiYieldMatrixVirtualScroller - setItems builds a window and exposes counts', () => {
  const s = new DefiYieldMatrixVirtualScroller({ viewportHeight: VH, rowHeight: RH, overscan: 3 });
  const stats = s.setItems(generatePools(1000));
  assert.equal(s.total, 1000);
  assert.equal(stats.range.start, 0);
  assert.equal(stats.renderedNodes, stats.range.count);
  assert.equal(stats.renderedNodes, Math.ceil(VH / RH) + 3);
  assert.equal(s.activeIndex, 0);
});

test('DefiYieldMatrixVirtualScroller - calculateVisibleRange honours explicit scrollTop', () => {
  const s = new DefiYieldMatrixVirtualScroller({ viewportHeight: RH * 10, rowHeight: RH, overscan: 2 });
  s.setItems(generatePools(500));
  const r = s.calculateVisibleRange(RH * 50);
  assert.equal(r.firstVisible, 50);
  assert.equal(r.start, 48);
  assert.equal(r.end, 62);
});

test('DefiYieldMatrixVirtualScroller - scrollToIndex clamps, moves the window and returns the index', () => {
  const s = new DefiYieldMatrixVirtualScroller({ viewportHeight: RH * 10, rowHeight: RH, overscan: 2 });
  s.setItems(generatePools(1000));
  assert.equal(s.scrollToIndex(250), 250);
  assert.equal(s.range.firstVisible, 250);
  assert.equal(s.activeIndex, 250);
  assert.equal(s.scrollToIndex(-9), 0);
  assert.equal(s.range.start, 0);
  assert.equal(s.scrollToIndex(99999), 999);
  assert.equal(s.range.lastVisible, 999);
  assert.equal(s.range.end, 1000);
});

test('DefiYieldMatrixVirtualScroller - empty and invalid datasets are safe', () => {
  const s = new DefiYieldMatrixVirtualScroller({ viewportHeight: VH, rowHeight: RH });
  assert.equal(s.setItems([]).renderedNodes, 0);
  assert.equal(s.scrollToIndex(5), -1);
  assert.equal(s.activeIndex, -1);
  assert.equal(s.setItems(null).range.count, 0);
  assert.equal(s.setActive(3), -1);
});

test('DefiYieldMatrixVirtualScroller - 50,000 rows render only a handful of nodes at any offset', () => {
  const s = new DefiYieldMatrixVirtualScroller({ viewportHeight: VH, rowHeight: RH });
  const items = generatePools(50000);
  assert.equal(items.length, 50000);
  s.setItems(items);
  const bound = Math.ceil(VH / RH) + 1 + 2 * DEFAULT_OVERSCAN;
  for (const idx of [0, 1, 24999, 49998, 49999, 1e9]) {
    s.scrollToIndex(idx);
    assert.ok(s.renderWindow().renderedNodes <= bound);
  }
  assert.equal(s.range.lastVisible, 49999);
});

test('DefiYieldMatrixVirtualScroller - onRender callback receives telemetry', () => {
  let last = null;
  const s = new DefiYieldMatrixVirtualScroller({ viewportHeight: VH, rowHeight: RH, onRender: (st) => { last = st; } });
  s.setItems(generatePools(10000));
  assert.equal(last.total, 10000);
  assert.ok(last.renderMs >= 0);
  assert.ok(DATASET_SIZES.includes(10000));
});

test('generatePools - deterministic, sized and unique', () => {
  const a = generatePools(300);
  assert.deepEqual(a, generatePools(300));
  assert.equal(a.length, 300);
  assert.equal(new Set(a.map((x) => x.id)).size, 300);
  assert.deepEqual(generatePools(1000).slice(0, 300), a);
  assert.deepEqual(generatePools(0), []);
  assert.deepEqual(generatePools(-4), []);
  assert.deepEqual(generatePools('abc'), []);
});

test('generatePools - a different seed gives different pools', () => {
  assert.notDeepEqual(generatePools(20, 1), generatePools(20, 2));
});

test('generatePools - fields stay inside realistic DeFi ranges', () => {
  for (const p of generatePools(500)) {
    assert.match(p.id, /^YM-\d{6}$/);
    assert.ok(p.tvl >= 1e5 && p.tvl <= 1e9, 'tvl ' + p.tvl);
    assert.ok(p.apy > 0 && p.apy < 60, 'apy ' + p.apy);
    assert.ok(Number.isInteger(p.risk) && p.risk >= 1 && p.risk <= 5);
    assert.ok(p.chain.length > 0 && p.protocol.length > 0 && p.asset.length > 0);
  }
});

test('describeItem - every generated pool is displayable', () => {
  for (const item of generatePools(500)) {
    const d = describeItem(item);
    for (const key of ['title', 'sub', 'tag', 'pill', 'value']) {
      assert.equal(typeof d[key], 'string');
      assert.ok(d[key].length > 0, key + ' empty');
    }
    assert.ok(['good', 'warn', 'bad'].includes(d.tone));
    assert.match(d.value, /^\d+\.\d{2}% APY$/);
  }
});

test('describeItem - risk score maps to tone and label', () => {
  const base = { id: 'YM-000001', protocol: 'Aave', asset: 'USDC', kind: 'Lending', chain: 'Base', tvl: 2500000, apy: 4.5 };
  assert.equal(describeItem({ ...base, risk: 1 }).tone, 'good');
  assert.equal(describeItem({ ...base, risk: 2 }).tone, 'good');
  assert.equal(describeItem({ ...base, risk: 3 }).tone, 'warn');
  assert.equal(describeItem({ ...base, risk: 4 }).tone, 'bad');
  assert.equal(describeItem({ ...base, risk: 5 }).pill, 'High risk 5/5');
  assert.equal(describeItem({ ...base, risk: 1 }).title, 'Aave USDC Lending');
});

test('formatUsd - scales to K, M and B and tolerates bad input', () => {
  assert.equal(formatUsd(950), '$950');
  assert.equal(formatUsd(12500), '$13K');
  assert.equal(formatUsd(2500000), '$2.5M');
  assert.equal(formatUsd(3210000000), '$3.21B');
  assert.equal(formatUsd(-5), '$0');
  assert.equal(formatUsd(NaN), '$0');
});

test('DefiYieldMatrixVirtualScroller - rows added for the full 50k pool set stay recycled', () => {
  const s = new DefiYieldMatrixVirtualScroller({ viewportHeight: VH, rowHeight: RH });
  s.setItems(generatePools(50000));
  assert.equal(s.total, 50000);
  s.scrollToIndex(31337);
  assert.equal(s.range.firstVisible, 31337);
  assert.ok(s.renderWindow().renderedNodes < 40);
});
