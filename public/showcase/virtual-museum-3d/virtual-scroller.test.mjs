import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VirtualMuseum3dVirtualScroller,
  DATASET_SIZES,
  DEFAULT_OVERSCAN,
  clamp,
  computeVisibleRange,
  describeItem,
  formatYear,
  generateArtifacts,
  maxScrollTop,
  nextIndexForKey,
  scrollTopForIndex,
  scrollTopToReveal
} from './virtual-scroller.js';

const RH = 64;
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

test('VirtualMuseum3dVirtualScroller - setItems builds a window and exposes counts', () => {
  const s = new VirtualMuseum3dVirtualScroller({ viewportHeight: VH, rowHeight: RH, overscan: 3 });
  const stats = s.setItems(generateArtifacts(1000));
  assert.equal(s.total, 1000);
  assert.equal(stats.range.start, 0);
  assert.equal(stats.renderedNodes, stats.range.count);
  assert.equal(stats.renderedNodes, Math.ceil(VH / RH) + 3);
  assert.equal(s.activeIndex, 0);
});

test('VirtualMuseum3dVirtualScroller - calculateVisibleRange honours explicit scrollTop', () => {
  const s = new VirtualMuseum3dVirtualScroller({ viewportHeight: RH * 10, rowHeight: RH, overscan: 2 });
  s.setItems(generateArtifacts(500));
  const r = s.calculateVisibleRange(RH * 50);
  assert.equal(r.firstVisible, 50);
  assert.equal(r.start, 48);
  assert.equal(r.end, 62);
});

test('VirtualMuseum3dVirtualScroller - scrollToIndex clamps, moves the window and returns the index', () => {
  const s = new VirtualMuseum3dVirtualScroller({ viewportHeight: RH * 10, rowHeight: RH, overscan: 2 });
  s.setItems(generateArtifacts(1000));
  assert.equal(s.scrollToIndex(250), 250);
  assert.equal(s.range.firstVisible, 250);
  assert.equal(s.activeIndex, 250);
  assert.equal(s.scrollToIndex(-9), 0);
  assert.equal(s.range.start, 0);
  assert.equal(s.scrollToIndex(99999), 999);
  assert.equal(s.range.lastVisible, 999);
  assert.equal(s.range.end, 1000);
});

test('VirtualMuseum3dVirtualScroller - empty and invalid datasets are safe', () => {
  const s = new VirtualMuseum3dVirtualScroller({ viewportHeight: VH, rowHeight: RH });
  assert.equal(s.setItems([]).renderedNodes, 0);
  assert.equal(s.scrollToIndex(5), -1);
  assert.equal(s.activeIndex, -1);
  assert.equal(s.setItems(null).range.count, 0);
  assert.equal(s.setActive(3), -1);
});

test('VirtualMuseum3dVirtualScroller - 50,000 rows render only a handful of nodes at any offset', () => {
  const s = new VirtualMuseum3dVirtualScroller({ viewportHeight: VH, rowHeight: RH });
  const items = generateArtifacts(50000);
  assert.equal(items.length, 50000);
  s.setItems(items);
  const bound = Math.ceil(VH / RH) + 1 + 2 * DEFAULT_OVERSCAN;
  for (const idx of [0, 1, 24999, 49998, 49999, 1e9]) {
    s.scrollToIndex(idx);
    assert.ok(s.renderWindow().renderedNodes <= bound);
  }
  assert.equal(s.range.lastVisible, 49999);
});

test('VirtualMuseum3dVirtualScroller - onRender callback receives telemetry', () => {
  let last = null;
  const s = new VirtualMuseum3dVirtualScroller({ viewportHeight: VH, rowHeight: RH, onRender: (st) => { last = st; } });
  s.setItems(generateArtifacts(10000));
  assert.equal(last.total, 10000);
  assert.ok(last.renderMs >= 0);
  assert.ok(DATASET_SIZES.includes(10000));
});

test('generateArtifacts - deterministic, sized and unique', () => {
  const a = generateArtifacts(300);
  const b = generateArtifacts(300);
  assert.deepEqual(a, b);
  assert.equal(a.length, 300);
  assert.equal(new Set(a.map((x) => x.id)).size, 300);
  assert.deepEqual(generateArtifacts(1000).slice(0, 300), a);
  assert.deepEqual(generateArtifacts(0), []);
  assert.deepEqual(generateArtifacts(-4), []);
});

test('describeItem - every generated row is displayable', () => {
  for (const item of generateArtifacts(500)) {
    const d = describeItem(item);
    for (const key of ['title', 'sub', 'tag', 'pill', 'value']) {
      assert.equal(typeof d[key], 'string');
      assert.ok(d[key].length > 0, key + ' empty');
    }
    assert.ok(['good', 'warn', 'bad', 'info'].includes(d.tone));
  }
});

test('generateArtifacts - catalogue fields fit a museum record', () => {
  for (const p of generateArtifacts(400)) {
    assert.match(p.id, /^LV-\d{6}$/);
    assert.ok(Number.isInteger(p.year) && p.year !== 0 && p.year >= -3000 && p.year <= 1450);
    assert.ok(p.room >= 1 && p.room <= 24);
    assert.ok(['On display', 'On loan', 'In conservation', 'In storage'].includes(p.status));
  }
});

test('generateArtifacts - most pieces are on display', () => {
  const rows = generateArtifacts(2000);
  const shown = rows.filter((row) => row.status === 'On display').length;
  assert.ok(shown > 1200 && shown < 1600, 'on display share ' + shown);
});

test('formatYear - BC, AD and the missing year zero', () => {
  assert.equal(formatYear(-540), 'c. 540 BC');
  assert.equal(formatYear(1100), 'c. 1100 AD');
  assert.equal(formatYear(0), 'undated');
  assert.equal(formatYear('abc'), 'undated');
});

test('describeItem - status tones follow the display state', () => {
  const base = { id: 'LV-000001', name: 'A', wing: 'Greek', year: -500, room: 3 };
  assert.equal(describeItem({ ...base, status: 'On display' }).tone, 'good');
  assert.equal(describeItem({ ...base, status: 'On loan' }).tone, 'warn');
  assert.equal(describeItem({ ...base, status: 'In storage' }).tone, 'bad');
  assert.equal(describeItem({ ...base, status: 'On display' }).value, 'c. 500 BC');
  assert.equal(describeItem({ ...base, status: 'On display' }).sub, 'LV-000001 · Room 3');
});
