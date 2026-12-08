import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AerospaceOrbiterVirtualScroller, DATASET_SIZES, STATUSES,
  sanitiseCount, totalHeight, clampScrollTop, visibleRange, scrollTopForIndex, keyToIndex,
  mulberry32, makeItem, generateItems
} from './virtual-scroller.js';

function fakeNode() {
  const node = {
    style: {}, dataset: {}, attrs: {}, id: '', removed: false, bound: 0,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    remove() { this.removed = true; if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  };
  return node;
}
function fakeContainer() {
  return {
    style: {}, children: [],
    append(node) { node.parent = this; this.children.push(node); }
  };
}
function fakeViewport(height = 440) {
  const listeners = {};
  return {
    clientHeight: height, scrollTop: 0, listeners,
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn); },
    fire(type, event = {}) { for (const fn of [...(listeners[type] ?? [])]) fn(event); }
  };
}
function setup({ count = 1000, height = 440, rowHeight = 44, overscan = 6, ...rest } = {}) {
  const viewport = fakeViewport(height);
  const content = fakeContainer();
  const scheduled = [];
  const scroller = new AerospaceOrbiterVirtualScroller({
    viewport, content, items: generateItems(count), rowHeight, overscan,
    createRow: fakeNode, bindRow: (node, item) => { node.bound += 1; node.item = item; },
    schedule: (fn) => { scheduled.push(fn); return scheduled.length; },
    ...rest
  });
  return { scroller, viewport, content, scheduled };
}

test('sanitiseCount and totalHeight reject junk and fractions', () => {
  assert.equal(sanitiseCount(10.9), 10);
  for (const bad of [NaN, -3, 0, 'x', null, undefined, Infinity]) assert.equal(sanitiseCount(bad), 0, String(bad));
  assert.equal(totalHeight(50000, 44), 2200000);
  assert.equal(totalHeight(-1, 44), 0);
});

test('clampScrollTop keeps the offset inside the scrollable range', () => {
  assert.equal(clampScrollTop(-50, 100, 440, 44), 0);
  assert.equal(clampScrollTop(1e9, 100, 440, 44), 100 * 44 - 440);
  assert.equal(clampScrollTop(NaN, 100, 440, 44), 0);
  assert.equal(clampScrollTop(100, 5, 440, 44), 0);
});

test('visibleRange at the top includes overscan only below', () => {
  const r = visibleRange({ scrollTop: 0, viewportHeight: 440, rowHeight: 44, count: 1000, overscan: 6 });
  assert.deepEqual(r, { start: 0, end: 16, firstVisible: 0, lastVisible: 9, count: 1000 });
});

test('visibleRange in the middle adds overscan on both sides', () => {
  const r = visibleRange({ scrollTop: 4400, viewportHeight: 440, rowHeight: 44, count: 1000, overscan: 6 });
  assert.equal(r.firstVisible, 100);
  assert.equal(r.lastVisible, 109);
  assert.equal(r.start, 94);
  assert.equal(r.end, 116);
});

test('visibleRange handles a partly scrolled row', () => {
  const r = visibleRange({ scrollTop: 50, viewportHeight: 440, rowHeight: 44, count: 1000, overscan: 0 });
  assert.equal(r.firstVisible, 1);
  assert.equal(r.lastVisible, 11);
  assert.equal(r.end - r.start, 11);
});

test('visibleRange at the bottom is clamped to the last row', () => {
  const r = visibleRange({ scrollTop: 1e12, viewportHeight: 440, rowHeight: 44, count: 1000, overscan: 6 });
  assert.equal(r.end, 1000);
  assert.equal(r.lastVisible, 999);
  assert.equal(r.firstVisible, 990);
});

test('visibleRange for empty, tiny and degenerate input', () => {
  assert.deepEqual(visibleRange({ scrollTop: 0, viewportHeight: 440, count: 0 }), { start: 0, end: 0, firstVisible: 0, lastVisible: -1, count: 0 });
  const small = visibleRange({ scrollTop: 0, viewportHeight: 440, rowHeight: 44, count: 3, overscan: 6 });
  assert.equal(small.end, 3);
  assert.equal(small.lastVisible, 2);
  const flat = visibleRange({ scrollTop: 0, viewportHeight: 0, rowHeight: 44, count: 100, overscan: 2 });
  assert.equal(flat.start, 0);
  assert.ok(flat.end >= 1 && flat.end <= 4);
  assert.equal(visibleRange({ scrollTop: NaN, viewportHeight: NaN, rowHeight: 44, count: 10 }).start, 0);
  assert.equal(visibleRange({ scrollTop: 0, viewportHeight: 440, rowHeight: 0, count: 10 }).end, 0);
});

test('window size stays small for 50,000 rows wherever you scroll', () => {
  for (const top of [0, 12345, 1_000_000, 2_199_999, 2_200_000]) {
    const r = visibleRange({ scrollTop: top, viewportHeight: 440, rowHeight: 44, count: 50000, overscan: 6 });
    assert.ok(r.end - r.start <= 23, `${top}: ${r.end - r.start}`);
  }
});

test('scrollTopForIndex supports start, center and nearest alignment with clamping', () => {
  const base = { viewportHeight: 440, rowHeight: 44, count: 1000 };
  assert.equal(scrollTopForIndex(100, base), 4400);
  assert.equal(scrollTopForIndex(100, { ...base, align: 'center' }), 4400 - (440 - 44) / 2);
  assert.equal(scrollTopForIndex(0, { ...base, align: 'center' }), 0);
  assert.equal(scrollTopForIndex(999, base), 1000 * 44 - 440);
  assert.equal(scrollTopForIndex(5000, base), 1000 * 44 - 440);
  assert.equal(scrollTopForIndex(-4, base), 0);
  assert.equal(scrollTopForIndex(NaN, base), 0);
  assert.equal(scrollTopForIndex(5, { ...base, scrollTop: 0, align: 'nearest' }), 0);
  assert.equal(scrollTopForIndex(20, { ...base, scrollTop: 0, align: 'nearest' }), 21 * 44 - 440);
  assert.equal(scrollTopForIndex(2, { ...base, scrollTop: 880, align: 'nearest' }), 88);
  assert.equal(scrollTopForIndex(3, { ...base, count: 0 }), 0);
});

test('keyToIndex covers every listbox key and the edges', () => {
  const o = { count: 100, pageSize: 9 };
  assert.equal(keyToIndex(5, 'ArrowDown', o), 6);
  assert.equal(keyToIndex(5, 'ArrowUp', o), 4);
  assert.equal(keyToIndex(0, 'ArrowUp', o), 0);
  assert.equal(keyToIndex(99, 'ArrowDown', o), 99);
  assert.equal(keyToIndex(5, 'PageDown', o), 14);
  assert.equal(keyToIndex(5, 'PageUp', o), 0);
  assert.equal(keyToIndex(95, 'PageDown', o), 99);
  assert.equal(keyToIndex(50, 'Home', o), 0);
  assert.equal(keyToIndex(50, 'End', o), 99);
  assert.equal(keyToIndex(-1, 'ArrowDown', o), 1);
  assert.equal(keyToIndex(5, 'a', o), null);
  assert.equal(keyToIndex(5, 'Home', { count: 0 }), null);
});

test('the generator is deterministic, unique by id and varied', () => {
  assert.deepEqual(makeItem(42), makeItem(42));
  assert.notDeepEqual(makeItem(42), makeItem(43));
  assert.notDeepEqual(makeItem(42, 1), makeItem(42, 2));
  const items = generateItems(2000);
  assert.equal(items.length, 2000);
  assert.equal(new Set(items.map((i) => i.id)).size, 2000);
  assert.equal(items[0].id, 'OBJ-00001');
  assert.ok(items.every((i) => i.altitudeKm > 0 && STATUSES.includes(i.status)));
  assert.ok(new Set(items.map((i) => i.orbit)).size >= 3);
  assert.deepEqual(generateItems(50).map((i) => i.name), generateItems(50).map((i) => i.name));
  assert.deepEqual(generateItems(0), []);
  assert.deepEqual(generateItems(-4), []);
  assert.deepEqual([...DATASET_SIZES], [1000, 10000, 50000]);
  const a = mulberry32(7); const b = mulberry32(7);
  assert.equal(a(), b());
});

test('setItems sizes the spacer and renders the first window', () => {
  const { scroller, content } = setup({ count: 50000 });
  assert.equal(content.style.height, `${50000 * 44}px`);
  assert.equal(scroller.range.start, 0);
  assert.equal(scroller.range.end, 16);
  assert.equal(content.children.length, 16);
  assert.equal(scroller.stats.rendered, 16);
});

test('rows are positioned with translateY, labelled and bound to the right item', () => {
  const { scroller, content } = setup();
  const third = content.children[2];
  assert.equal(third.style.transform, 'translateY(88px)');
  assert.equal(third.attrs['aria-posinset'], '3');
  assert.equal(third.attrs['aria-setsize'], '1000');
  assert.equal(third.id, 'orbiter-row-2');
  assert.equal(third.item.id, 'OBJ-00003');
  assert.equal(scroller.items.length, 1000);
});

test('scrolling recycles nodes instead of creating new ones', () => {
  const { scroller, viewport, content } = setup({ count: 50000 });
  viewport.scrollTop = 44 * 30;
  scroller.renderWindow();
  const before = scroller.stats.created;
  const reusedBefore = scroller.stats.reused;
  viewport.scrollTop = 44 * 31;
  scroller.renderWindow();
  viewport.scrollTop = 44 * 30;
  scroller.renderWindow();
  assert.equal(scroller.stats.created, before);
  assert.ok(scroller.stats.reused > reusedBefore);
  assert.equal(content.children.length, 22);
  assert.equal(scroller.range.firstVisible, 30);
  const row30 = content.children.find((n) => n.dataset.index === '30');
  assert.equal(row30.item.id, 'OBJ-00031');
});

test('the node count never exceeds the window even after many jumps through 50,000 rows', () => {
  const { scroller, content } = setup({ count: 50000 });
  for (const idx of [49999, 0, 25000, 12345, 40000, 7]) {
    scroller.scrollToIndex(idx);
    assert.ok(content.children.length <= 23, `${idx}: ${content.children.length}`);
    assert.equal(scroller.active.size, content.children.length);
  }
  assert.ok(scroller.stats.created <= 23);
});

test('spare nodes leave the DOM but are pooled and reattached on demand', () => {
  const { scroller, content } = setup({ count: 50000 });
  scroller.scrollToIndex(25000, { align: 'center' });
  const created = scroller.stats.created;
  scroller.setItems(generateItems(3));
  assert.equal(content.children.length, 3);
  assert.ok(scroller.free.length >= 1);
  scroller.setItems(generateItems(50000));
  assert.equal(scroller.stats.created, created);
  assert.equal(content.children.length, scroller.active.size);
  assert.ok(scroller.free.length <= 64);
});

test('an unchanged range does not rebind any row', () => {
  const { scroller, content } = setup();
  const bound = content.children.map((n) => n.bound);
  scroller.renderWindow();
  assert.deepEqual(content.children.map((n) => n.bound), bound);
});

test('scrollToIndex clamps, aligns and reports', () => {
  const { scroller, viewport } = setup({ count: 1000 });
  assert.deepEqual(scroller.scrollToIndex(100), { ok: true, index: 100, scrollTop: 4400 });
  assert.equal(viewport.scrollTop, 4400);
  assert.equal(scroller.range.firstVisible, 100);
  assert.equal(scroller.scrollToIndex(5000).index, 999);
  assert.equal(scroller.scrollToIndex(-9).index, 0);
  assert.equal(viewport.scrollTop, 0);
  assert.equal(scroller.scrollToIndex(NaN).index, 0);
  assert.equal(scroller.scrollToIndex(500, { align: 'center' }).scrollTop, 500 * 44 - 198);
});

test('scrollToIndex on an empty list is a safe no-op', () => {
  const { scroller, content } = setup({ count: 0 });
  assert.deepEqual(scroller.scrollToIndex(3), { ok: false, index: -1, scrollTop: 0 });
  assert.equal(content.children.length, 0);
  assert.equal(scroller.range.lastVisible, -1);
});

test('switching dataset size rebuilds the window from the top', () => {
  const { scroller, viewport, content } = setup({ count: 50000 });
  scroller.scrollToIndex(30000);
  viewport.scrollTop = 30000 * 44;
  scroller.setItems(generateItems(1000));
  assert.equal(viewport.scrollTop, 0);
  assert.equal(scroller.count, 1000);
  assert.equal(content.style.height, `${1000 * 44}px`);
  assert.equal(content.children.length, 16);
  scroller.setItems(generateItems(3));
  assert.equal(content.children.length, 3);
  scroller.setItems('not an array');
  assert.equal(scroller.count, 0);
  assert.equal(content.children.length, 0);
});

test('active row: setActive reveals it, updates aria-selected and notifies once', () => {
  const seen = [];
  const { scroller, content } = setup({ onActive: (i) => seen.push(i) });
  scroller.setActive(60);
  assert.equal(scroller.activeIndex, 60);
  const selected = content.children.filter((n) => n.attrs['aria-selected'] === 'true');
  assert.deepEqual(selected.map((n) => n.dataset.index), ['60']);
  scroller.setActive(60);
  assert.deepEqual(seen, [60]);
  assert.equal(scroller.setActive(99999), 999);
});

test('handleKey moves the active row and ignores other keys', () => {
  const { scroller } = setup();
  assert.equal(scroller.handleKey('ArrowDown'), true);
  assert.equal(scroller.activeIndex, 1);
  scroller.handleKey('End');
  assert.equal(scroller.activeIndex, 999);
  assert.equal(scroller.range.lastVisible, 999);
  scroller.handleKey('Home');
  assert.equal(scroller.activeIndex, 0);
  scroller.handleKey('PageDown');
  assert.equal(scroller.activeIndex, 9);
  assert.equal(scroller.stats.created, scroller.stats.rendered);
  assert.equal(scroller.handleKey('q'), false);
});

test('bind: scroll events render once per scheduled frame and can be unbound', () => {
  const { scroller, viewport, scheduled } = setup({ count: 50000 });
  const off = scroller.bind();
  viewport.scrollTop = 44 * 500;
  viewport.fire('scroll');
  viewport.fire('scroll');
  viewport.fire('scroll');
  assert.equal(scheduled.length, 1);
  const rendersBefore = scroller.stats.renders;
  scheduled.shift()();
  assert.equal(scroller.stats.renders, rendersBefore + 1);
  assert.equal(scroller.range.firstVisible, 500);
  viewport.fire('scroll');
  assert.equal(scheduled.length, 1);
  off();
  scheduled.length = 0;
  viewport.fire('scroll');
  assert.equal(scheduled.length, 0);
});

test('bind: arrow keys are handled and prevented, modified keys are not', () => {
  const { scroller, viewport } = setup();
  scroller.bind();
  const press = (key, extra = {}) => {
    const event = { key, altKey: false, ctrlKey: false, metaKey: false, prevented: false, preventDefault() { this.prevented = true; }, ...extra };
    viewport.fire('keydown', event);
    return event;
  };
  assert.equal(press('ArrowDown').prevented, true);
  assert.equal(scroller.activeIndex, 1);
  assert.equal(press('ArrowDown', { ctrlKey: true }).prevented, false);
  assert.equal(press('x').prevented, false);
  assert.equal(scroller.activeIndex, 1);
});

test('destroy removes rows and listeners', () => {
  const { scroller, viewport, content, scheduled } = setup();
  scroller.bind();
  scroller.destroy();
  assert.equal(content.children.length, 0);
  assert.equal(scroller.active.size, 0);
  viewport.fire('scroll');
  assert.equal(scheduled.length, 0);
});

test('onRender receives the range and stats', () => {
  const calls = [];
  const { scroller } = setup({ onRender: (info) => calls.push(info) });
  scroller.scrollToIndex(200);
  const last = calls.at(-1);
  assert.equal(last.range.firstVisible, 200);
  assert.equal(last.stats.rendered, scroller.stats.rendered);
});

test('works with no viewport at all (pure model)', () => {
  const scroller = new AerospaceOrbiterVirtualScroller({ items: generateItems(10), createRow: fakeNode, bindRow() {} });
  assert.equal(scroller.viewportHeight, 0);
  assert.equal(scroller.calculateVisibleRange(0).firstVisible, 0);
  assert.equal(scroller.bind()(), undefined);
});
