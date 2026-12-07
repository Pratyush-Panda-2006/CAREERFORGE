import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LegalSmartContractsVirtualScroller as Scroller,
  CLAUSE_STATUSES, filterByStatus, computeWindow, clampIndex, scrollTopForIndex, nextIndexForKey, generateClauses, DATASET_SIZES
} from './virtual-scroller.js';

const RH = 64;      // row height
const VH = 480;      // viewport height
const OV = 5;      // overscan
const base = { rowHeight: RH, viewportHeight: VH, overscan: OV };
const onScreen = Math.ceil(VH / RH);          // rows needed to cover the viewport when aligned
const maxWindow = onScreen + 1 + 2 * OV;      // partially visible row + overscan both sides

function fakeEl() {
  return { style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
}
function makeScroller() {
  const content = { children: [], appendChild(n) { this.children.push(n); } };
  const s = new Scroller({ content, createRow: fakeEl, bindRow() {}, rowHeight: RH, overscan: OV, viewportHeight: VH });
  return { s, content };
}

test('top of the list: window starts at 0 with overscan only below', () => {
  const w = computeWindow({ count: 1000, scrollTop: 0, ...base });
  assert.equal(w.first, 0);
  assert.equal(w.last, onScreen - 1);
  assert.equal(w.start, 0);
  assert.equal(w.end, onScreen + OV);
  assert.equal(w.totalHeight, 1000 * RH);
});

test('middle of the list: overscan on both sides and a matching offset', () => {
  const w = computeWindow({ count: 1000, scrollTop: RH * 100, ...base });
  assert.equal(w.first, 100);
  assert.equal(w.start, 100 - OV);
  assert.equal(w.end, w.last + 1 + OV);
  assert.equal(w.offsetTop, (100 - OV) * RH);
});

test('a partially scrolled row still counts as visible', () => {
  const top = RH * 10 + Math.floor(RH / 2);
  const w = computeWindow({ count: 1000, scrollTop: top, ...base });
  assert.equal(w.first, 10);
  assert.equal(w.last, Math.ceil((top + VH) / RH) - 1);
});

test('bottom boundary clamps to the last row; negative scroll clamps to 0', () => {
  const w = computeWindow({ count: 1000, scrollTop: 1e9, ...base });
  assert.equal(w.last, 999);
  assert.equal(w.end, 1000);
  assert.equal(w.first, Math.floor((1000 * RH - VH) / RH));
  const neg = computeWindow({ count: 1000, scrollTop: -500, ...base });
  assert.equal(neg.first, 0);
  assert.equal(neg.start, 0);
});

test('overscan 0 renders exactly the visible rows', () => {
  const w = computeWindow({ count: 1000, scrollTop: RH * 10, ...base, overscan: 0 });
  assert.equal(w.start, w.first);
  assert.equal(w.end, w.last + 1);
});

test('a list shorter than the viewport renders every row', () => {
  const w = computeWindow({ count: 3, scrollTop: 400, ...base });
  assert.equal(w.start, 0);
  assert.equal(w.end, 3);
});

test('empty list gives an empty window and clampIndex returns -1', () => {
  const w = computeWindow({ count: 0, scrollTop: 0, ...base });
  assert.deepEqual([w.start, w.end, w.totalHeight], [0, 0, 0]);
  assert.equal(clampIndex(5, 0), -1);
});

test('50,000 rows: total height and a bounded window across the whole range', () => {
  const total = 50000 * RH;
  for (const top of [0, 1, 123457, total / 2, total - VH, total]) {
    const w = computeWindow({ count: 50000, scrollTop: top, ...base });
    assert.equal(w.totalHeight, total);
    assert.ok(w.end - w.start <= maxWindow, `window too large at ${top}`);
    assert.ok(w.end <= 50000 && w.start >= 0);
  }
});

test('clampIndex handles out of range, floats and NaN', () => {
  assert.equal(clampIndex(-4, 10), 0);
  assert.equal(clampIndex(99, 10), 9);
  assert.equal(clampIndex(3.9, 10), 3);
  assert.equal(clampIndex('x', 10), 0);
});

test('scrollTopForIndex: start, center, nearest and clamp at both ends', () => {
  const o = { count: 1000, rowHeight: RH, viewportHeight: VH };
  assert.equal(scrollTopForIndex(10, o), 10 * RH);
  assert.equal(scrollTopForIndex(10, { ...o, align: 'center' }), 10 * RH - (VH - RH) / 2);
  assert.equal(scrollTopForIndex(2, { ...o, currentTop: 0, align: 'nearest' }), 0);
  assert.equal(scrollTopForIndex(40, { ...o, currentTop: 0, align: 'nearest' }), 40 * RH + RH - VH);
  assert.equal(scrollTopForIndex(5000, o), 1000 * RH - VH);
  assert.equal(scrollTopForIndex(-3, o), 0);
  assert.equal(scrollTopForIndex(3, { count: 0, rowHeight: RH, viewportHeight: VH }), 0);
});

test('keyboard mapping covers arrows, paging, home and end', () => {
  assert.equal(nextIndexForKey('ArrowDown', 0, 100, 8), 1);
  assert.equal(nextIndexForKey('ArrowUp', 0, 100, 8), 0);
  assert.equal(nextIndexForKey('PageDown', 95, 100, 8), 99);
  assert.equal(nextIndexForKey('PageUp', 3, 100, 8), 0);
  assert.equal(nextIndexForKey('Home', 50, 100, 8), 0);
  assert.equal(nextIndexForKey('End', 50, 100, 8), 99);
  assert.equal(nextIndexForKey('a', 50, 100, 8), null);
  assert.equal(nextIndexForKey('End', 0, 0, 8), null);
});

test('generator is deterministic and sizes match the selector', () => {
  assert.deepEqual(DATASET_SIZES, [1000, 10000, 50000]);
  const a = generateClauses(1000);
  assert.deepEqual(a[999], generateClauses(1000)[999]);
  assert.equal(a.length, 1000);
  assert.equal(generateClauses(50000).length, 50000);
  assert.match(a[0].contract, /^LX-\d+$/); assert.ok(a.every((c) => CLAUSE_STATUSES.includes(c.status)));
});

test('class: setItems mounts only the window, never the whole list', () => {
  const { s, content } = makeScroller();
  const range = s.setItems(generateClauses(50000));
  assert.equal(s.live.size, range.end - range.start);
  assert.equal(content.children.length, s.live.size);
  assert.ok(s.live.size <= maxWindow);
  assert.equal(s.getMetrics().total, 50000);
});

test('class: calculateVisibleRange follows scrollTop', () => {
  const { s } = makeScroller();
  s.setItems(generateClauses(10000));
  assert.equal(s.calculateVisibleRange(RH * 5000).first, 5000);
});

test('class: scrolling recycles nodes instead of creating new ones', () => {
  const { s, content } = makeScroller();
  s.setItems(generateClauses(50000));
  for (let top = 0; top < RH * 50000; top += RH * 997) {
    s.scrollTop = top;
    s.renderWindow();
    assert.ok(s.live.size <= maxWindow);
  }
  assert.ok(s.stats.created <= maxWindow, 'pool never exceeds the largest window');
  assert.equal(content.children.length, s.stats.created);
  assert.ok(s.stats.recycled > 0);
});

test('class: scrollToIndex clamps, activates and renders the target', () => {
  const { s } = makeScroller();
  s.setItems(generateClauses(1000));
  assert.equal(s.scrollToIndex(500), 500);
  assert.ok(s.live.has(500));
  assert.equal(s.scrollToIndex(99999), 999);
  assert.ok(s.live.has(999));
  assert.equal(s.scrollToIndex(-10), 0);
  assert.equal(s.activeIndex, 0);
  assert.equal(s.scrollTop, 0);
});

test('class: empty list renders nothing', () => {
  const { s } = makeScroller();
  s.setItems([]);
  assert.equal(s.live.size, 0);
  assert.equal(s.scrollToIndex(3), -1);
  assert.equal(s.activeIndex, -1);
  assert.equal(s.handleKey('ArrowDown'), false);
});

test('class: switching dataset size resets scroll and reuses the pool', () => {
  const { s, content } = makeScroller();
  s.setItems(generateClauses(50000));
  s.scrollToIndex(40000);
  const created = s.stats.created;
  s.setItems(generateClauses(1000));
  assert.equal(s.scrollTop, 0);
  assert.equal(s.stats.created, created);
  assert.ok(s.live.has(0));
  assert.equal(content.children.length, created);
});

test('class: handleKey moves the active row and keeps it rendered', () => {
  const { s } = makeScroller();
  s.setItems(generateClauses(1000));
  assert.equal(s.handleKey('End'), true);
  assert.equal(s.activeIndex, 999);
  assert.ok(s.live.has(999));
  s.handleKey('PageUp');
  assert.ok(s.activeIndex < 999 && s.live.has(s.activeIndex));
  s.handleKey('Home');
  assert.equal(s.activeIndex, 0);
  assert.equal(s.handleKey('x'), false);
});

test('filterByStatus keeps only matching clauses and leaves "all" untouched', () => {
  const rows = generateClauses(1000);
  assert.equal(filterByStatus(rows, 'all'), rows);
  const held = filterByStatus(rows, 'held');
  assert.ok(held.length > 0 && held.length < rows.length);
  assert.ok(held.every((c) => c.status === 'held'));
  assert.equal(CLAUSE_STATUSES.reduce((n, s) => n + filterByStatus(rows, s).length, 0), rows.length);
});

test('class: a filtered list that becomes empty clears the window', () => {
  const { s } = makeScroller();
  s.setItems(generateClauses(1000));
  assert.ok(s.live.size > 0);
  s.setItems(filterByStatus([], 'held'));
  assert.equal(s.live.size, 0);
  assert.equal(s.getMetrics().total, 0);
});
