import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DeveloperPortfolioVirtualScroller as Scroller,
  computeWindow, clampIndex, scrollTopForIndex, nextIndexForKey, generateCommits, DATASET_SIZES
} from './virtual-scroller.js';

const base = { rowHeight: 52, viewportHeight: 468, overscan: 6 };

function fakeEl() {
  return { style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
}
function makeScroller(extra = {}) {
  const content = { children: [], appendChild(n) { this.children.push(n); } };
  const bound = [];
  const s = new Scroller({
    content, createRow: fakeEl, bindRow: (row, item, i) => bound.push(i),
    rowHeight: 52, overscan: 6, viewportHeight: 468, ...extra
  });
  return { s, content, bound };
}

test('range at the top includes overscan only below', () => {
  const w = computeWindow({ count: 1000, scrollTop: 0, ...base });
  assert.equal(w.first, 0);
  assert.equal(w.last, 8); // 468 / 52 = 9 rows on screen
  assert.equal(w.start, 0);
  assert.equal(w.end, 15);
  assert.equal(w.totalHeight, 52000);
});

test('range in the middle adds overscan on both sides', () => {
  const w = computeWindow({ count: 1000, scrollTop: 52 * 100, ...base });
  assert.equal(w.first, 100);
  assert.equal(w.start, 94);
  assert.equal(w.end, w.last + 1 + 6);
  assert.equal(w.offsetTop, 94 * 52);
});

test('partially scrolled row counts as visible', () => {
  const w = computeWindow({ count: 1000, scrollTop: 52 * 10 + 20, ...base });
  assert.equal(w.first, 10);
  assert.equal(w.last, Math.ceil((520 + 20 + 468) / 52) - 1);
});

test('bottom boundary clamps to count and negative scroll to 0', () => {
  const w = computeWindow({ count: 1000, scrollTop: 1e9, ...base });
  assert.equal(w.last, 999);
  assert.equal(w.end, 1000);
  assert.equal(w.first, Math.floor((52000 - 468) / 52));
  const neg = computeWindow({ count: 1000, scrollTop: -500, ...base });
  assert.equal(neg.first, 0);
  assert.equal(neg.start, 0);
});

test('overscan 0 renders exactly the visible rows', () => {
  const w = computeWindow({ count: 1000, scrollTop: 520, ...base, overscan: 0 });
  assert.equal(w.start, w.first);
  assert.equal(w.end, w.last + 1);
});

test('short list smaller than the viewport renders everything', () => {
  const w = computeWindow({ count: 3, scrollTop: 400, ...base });
  assert.equal(w.start, 0);
  assert.equal(w.end, 3);
});

test('empty list gives an empty window', () => {
  const w = computeWindow({ count: 0, scrollTop: 0, ...base });
  assert.deepEqual([w.start, w.end, w.totalHeight], [0, 0, 0]);
  assert.equal(clampIndex(5, 0), -1);
});

test('50,000 rows: total height and a bounded window at any offset', () => {
  const total = 50000 * 52;
  for (const top of [0, 1, 123456, total / 2, total - 468, total]) {
    const w = computeWindow({ count: 50000, scrollTop: top, ...base });
    assert.equal(w.totalHeight, total);
    assert.ok(w.end - w.start <= 9 + 1 + 12, `window too large at ${top}`);
    assert.ok(w.end <= 50000 && w.start >= 0);
  }
});

test('clampIndex handles out of range, floats and NaN', () => {
  assert.equal(clampIndex(-4, 10), 0);
  assert.equal(clampIndex(99, 10), 9);
  assert.equal(clampIndex(3.9, 10), 3);
  assert.equal(clampIndex('x', 10), 0);
});

test('scrollTopForIndex: start, center, nearest and clamp at the end', () => {
  const o = { count: 1000, rowHeight: 52, viewportHeight: 468 };
  assert.equal(scrollTopForIndex(10, o), 520);
  assert.equal(scrollTopForIndex(10, { ...o, align: 'center' }), 520 - (468 - 52) / 2);
  assert.equal(scrollTopForIndex(5, { ...o, currentTop: 0, align: 'nearest' }), 0);
  assert.equal(scrollTopForIndex(20, { ...o, currentTop: 0, align: 'nearest' }), 20 * 52 + 52 - 468);
  assert.equal(scrollTopForIndex(5000, o), 1000 * 52 - 468);
  assert.equal(scrollTopForIndex(-3, o), 0);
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

test('generateCommits is deterministic and has the expected shape', () => {
  assert.deepEqual(DATASET_SIZES, [1000, 10000, 50000]);
  const a = generateCommits(1000);
  const b = generateCommits(1000);
  assert.deepEqual(a[999], b[999]);
  assert.equal(a.length, 1000);
  assert.match(a[0].hash, /^[0-9a-f]{7}$/);
  assert.equal(generateCommits(50000).length, 50000);
});

test('class: setItems then renderWindow mounts only the window', () => {
  const { s, content } = makeScroller();
  const range = s.setItems(generateCommits(50000));
  assert.equal(s.live.size, range.end - range.start);
  assert.equal(content.children.length, s.live.size);
  assert.ok(s.live.size <= 15);
  assert.equal(s.getMetrics().total, 50000);
});

test('class: calculateVisibleRange follows scrollTop', () => {
  const { s } = makeScroller();
  s.setItems(generateCommits(10000));
  const r = s.calculateVisibleRange(52 * 5000);
  assert.equal(r.first, 5000);
});

test('class: scrolling recycles nodes instead of creating new ones', () => {
  const { s, content } = makeScroller();
  s.setItems(generateCommits(50000));
  const created = s.stats.created;
  for (let top = 0; top < 52 * 50000; top += 52 * 997) {
    s.scrollTop = top;
    s.renderWindow();
    assert.ok(s.live.size <= 22);
  }
  assert.ok(s.stats.created <= 22, 'node pool never exceeds the largest window');
  assert.equal(content.children.length, s.stats.created);
  assert.ok(s.stats.recycled > 0);
});

test('class: scrollToIndex clamps, activates and renders the target', () => {
  const { s } = makeScroller();
  s.setItems(generateCommits(1000));
  assert.equal(s.scrollToIndex(500), 500);
  assert.ok(s.live.has(500));
  assert.equal(s.scrollToIndex(99999), 999);
  assert.ok(s.live.has(999));
  assert.equal(s.scrollToIndex(-10), 0);
  assert.equal(s.activeIndex, 0);
  assert.equal(s.scrollTop, 0);
});

test('class: empty list renders nothing and scrollToIndex returns -1', () => {
  const { s } = makeScroller();
  s.setItems([]);
  assert.equal(s.live.size, 0);
  assert.equal(s.scrollToIndex(3), -1);
  assert.equal(s.activeIndex, -1);
  assert.equal(s.handleKey('ArrowDown'), false);
});

test('class: switching dataset size resets scroll and reuses the pool', () => {
  const { s, content } = makeScroller();
  s.setItems(generateCommits(50000));
  s.scrollToIndex(40000);
  const created = s.stats.created;
  s.setItems(generateCommits(1000));
  assert.equal(s.scrollTop, 0);
  assert.equal(s.stats.created, created);
  assert.ok(s.live.has(0));
  assert.equal(content.children.length, created);
});

test('class: handleKey moves the active row and keeps it rendered', () => {
  const { s } = makeScroller();
  s.setItems(generateCommits(1000));
  assert.equal(s.handleKey('End'), true);
  assert.equal(s.activeIndex, 999);
  assert.ok(s.live.has(999));
  s.handleKey('PageUp');
  assert.ok(s.activeIndex < 999 && s.live.has(s.activeIndex));
  s.handleKey('Home');
  assert.equal(s.activeIndex, 0);
  assert.equal(s.handleKey('x'), false);
});
