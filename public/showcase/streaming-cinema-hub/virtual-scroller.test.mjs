import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  StreamingCinemaHubVirtualScroller,
  DATASET_SIZES,
  DEFAULT_OVERSCAN,
  clamp,
  computeVisibleRange,
  describeItem,
  generateItems,
  maxScrollTop,
  mulberry32,
  nextIndexForKey,
  parseJumpTarget,
  scrollTopForIndex,
  scrollTopToReveal,
  formatRuntime,
  starFill,
  ratingBand,
  decadeLabel,
  posterInitials,
  posterHue,
  screeningSlot
} from './virtual-scroller.js';

const GEO = { total: 1000, rowHeight: 50, viewportHeight: 400 };

test('clamp keeps values inside the bounds', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(99, 0, 10), 10);
});

test('maxScrollTop never goes negative', () => {
  assert.equal(maxScrollTop(1000, 50, 400), 49600);
  assert.equal(maxScrollTop(3, 50, 400), 0);
  assert.equal(maxScrollTop(0, 50, 400), 0);
});

test('computeVisibleRange at the top includes overscan only below', () => {
  const r = computeVisibleRange({ ...GEO, scrollTop: 0, overscan: 4 });
  assert.equal(r.firstVisible, 0);
  assert.equal(r.lastVisible, 7);
  assert.equal(r.start, 0);
  assert.equal(r.end, 12);
  assert.equal(r.count, 12);
});

test('computeVisibleRange in the middle pads both sides', () => {
  const r = computeVisibleRange({ ...GEO, scrollTop: 5000, overscan: 3 });
  assert.equal(r.firstVisible, 100);
  assert.equal(r.lastVisible, 107);
  assert.equal(r.start, 97);
  assert.equal(r.end, 111);
});

test('computeVisibleRange handles a partially scrolled row', () => {
  const r = computeVisibleRange({ ...GEO, scrollTop: 5025, overscan: 0 });
  assert.equal(r.firstVisible, 100);
  assert.equal(r.lastVisible, 108);
  assert.equal(r.count, 9);
});

test('computeVisibleRange clamps at the bottom and ignores an oversized scrollTop', () => {
  const r = computeVisibleRange({ ...GEO, scrollTop: 10 ** 9, overscan: 5 });
  assert.equal(r.lastVisible, 999);
  assert.equal(r.end, 1000);
  assert.equal(r.firstVisible, 992);
  assert.equal(r.start, 987);
});

test('computeVisibleRange treats negative and NaN offsets as zero', () => {
  assert.equal(computeVisibleRange({ ...GEO, scrollTop: -500 }).firstVisible, 0);
  assert.equal(computeVisibleRange({ ...GEO, scrollTop: Number.NaN }).firstVisible, 0);
});

test('computeVisibleRange returns an empty window for empty or degenerate input', () => {
  for (const bad of [{ total: 0 }, { ...GEO, total: 0 }, { ...GEO, viewportHeight: 0 }, { ...GEO, rowHeight: 0 }]) {
    const r = computeVisibleRange(bad);
    assert.equal(r.count, 0);
    assert.equal(r.start, 0);
    assert.equal(r.end, 0);
    assert.equal(r.lastVisible, -1);
  }
  assert.equal(computeVisibleRange().count, 0);
});

test('computeVisibleRange for a list shorter than the viewport shows every row', () => {
  const r = computeVisibleRange({ total: 3, rowHeight: 50, viewportHeight: 400, scrollTop: 0, overscan: 10 });
  assert.equal(r.start, 0);
  assert.equal(r.end, 3);
});

test('computeVisibleRange is deterministic and the window stays small for huge lists', () => {
  const args = { total: 50000, rowHeight: 64, viewportHeight: 560, scrollTop: 1234567, overscan: DEFAULT_OVERSCAN };
  assert.deepEqual(computeVisibleRange(args), computeVisibleRange(args));
  assert.ok(computeVisibleRange(args).count < 40);
  let worst = 0;
  for (let top = 0; top <= 50000 * 64; top += 9973) {
    worst = Math.max(worst, computeVisibleRange({ ...args, scrollTop: top }).count);
  }
  assert.ok(worst < 40, 'window never exceeds a few dozen rows, got ' + worst);
});

test('window always contains the visible rows', () => {
  for (let top = 0; top < 52000; top += 777) {
    const r = computeVisibleRange({ ...GEO, scrollTop: top, overscan: 2 });
    assert.ok(r.start <= r.firstVisible && r.end > r.lastVisible);
  }
});

test('scrollTopForIndex maps rows to offsets and clamps both ends', () => {
  assert.equal(scrollTopForIndex(0, GEO), 0);
  assert.equal(scrollTopForIndex(10, GEO), 500);
  assert.equal(scrollTopForIndex(999, GEO), 49600);
  assert.equal(scrollTopForIndex(5000, GEO), 49600);
  assert.equal(scrollTopForIndex(-4, GEO), 0);
  assert.equal(scrollTopForIndex('12', GEO), 600);
  assert.equal(scrollTopForIndex('abc', GEO), 0);
  assert.equal(scrollTopForIndex(3, { ...GEO, total: 0 }), 0);
});

test('scrollTopToReveal moves the minimum distance', () => {
  assert.equal(scrollTopToReveal(10, 500, GEO), 500);
  assert.equal(scrollTopToReveal(5, 500, GEO), 250);
  assert.equal(scrollTopToReveal(30, 500, GEO), 1150);
  assert.equal(scrollTopToReveal(999, 0, GEO), 49600);
  assert.equal(scrollTopToReveal(0, 800, GEO), 0);
  assert.equal(scrollTopToReveal(1, 0, { ...GEO, total: 0 }), 0);
});

test('nextIndexForKey implements the listbox keys', () => {
  assert.equal(nextIndexForKey('ArrowDown', 4, 100), 5);
  assert.equal(nextIndexForKey('ArrowUp', 4, 100), 3);
  assert.equal(nextIndexForKey('ArrowUp', 0, 100), 0);
  assert.equal(nextIndexForKey('ArrowDown', 99, 100), 99);
  assert.equal(nextIndexForKey('PageDown', 4, 100, 10), 14);
  assert.equal(nextIndexForKey('PageDown', 95, 100, 10), 99);
  assert.equal(nextIndexForKey('PageUp', 4, 100, 10), 0);
  assert.equal(nextIndexForKey('Home', 50, 100), 0);
  assert.equal(nextIndexForKey('End', 50, 100), 99);
  assert.equal(nextIndexForKey('ArrowDown', -1, 100), 0);
  assert.equal(nextIndexForKey('PageDown', -1, 100, 10), 9);
  assert.equal(nextIndexForKey('PageUp', -1, 100, 10), 0);
  assert.equal(nextIndexForKey('Tab', 4, 100), null);
  assert.equal(nextIndexForKey('ArrowDown', 0, 0), null);
});

test('parseJumpTarget validates the 1-based row number', () => {
  assert.deepEqual(parseJumpTarget('1', 1000), { ok: true, index: 0 });
  assert.deepEqual(parseJumpTarget(' 1,000 ', 1000), { ok: true, index: 999 });
  assert.deepEqual(parseJumpTarget(250, 1000), { ok: true, index: 249 });
  for (const bad of ['', 'abc', '0', '1001', '-4', '2.5', null, undefined]) {
    const r = parseJumpTarget(bad, 1000);
    assert.equal(r.ok, false, String(bad));
    assert.ok(r.reason.length > 0);
  }
});

test('mulberry32 is deterministic, seed dependent and inside [0, 1)', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const c = mulberry32(43);
  const seqA = Array.from({ length: 20 }, () => a());
  assert.deepEqual(seqA, Array.from({ length: 20 }, () => b()));
  assert.notDeepEqual(seqA, Array.from({ length: 20 }, () => c()));
  assert.ok(seqA.every((v) => v >= 0 && v < 1));
});

test('dataset sizes are 1k, 10k and 50k', () => {
  assert.deepEqual(DATASET_SIZES, [1000, 10000, 50000]);
});

test('generateItems is deterministic, sized exactly and prefix-stable', () => {
  assert.equal(generateItems(0).length, 0);
  assert.equal(generateItems(-5).length, 0);
  assert.equal(generateItems('abc').length, 0);
  assert.equal(generateItems(1000).length, 1000);
  assert.deepEqual(generateItems(300), generateItems(300));
  assert.deepEqual(generateItems(1000).slice(0, 300), generateItems(300));
});

test('generateItems gives every row a unique id and a description', () => {
  const items = generateItems(5000);
  assert.equal(new Set(items.map((it) => it.id)).size, 5000);
  for (const [i, item] of [items[0], items[1234], items[4999]].map((it, n) => [[0, 1234, 4999][n], it])) {
    const d = describeItem(item, i);
    assert.ok(d.label.length > 10);
    assert.ok(d.heading.length > 0);
    assert.ok(d.facts.length >= 5);
    assert.ok(d.announce.includes(String(i + 1)));
  }
});

test('the scroller works without a DOM: setItems, calculateVisibleRange, renderWindow, scrollToIndex', () => {
  const renders = [];
  const s = new StreamingCinemaHubVirtualScroller({ rowHeight: 50, viewportHeight: 400, overscan: 3, onRender: (st) => renders.push(st) });
  assert.equal(s.total, 0);
  assert.equal(s.renderWindow().range.count, 0);
  s.setItems(generateItems(1000));
  assert.equal(s.total, 1000);
  assert.equal(s.activeIndex, 0);
  assert.deepEqual(s.calculateVisibleRange(0), computeVisibleRange({ ...GEO, scrollTop: 0, overscan: 3 }));
  assert.deepEqual(s.calculateVisibleRange(5000), computeVisibleRange({ ...GEO, scrollTop: 5000, overscan: 3 }));
  assert.equal(s.scrollToIndex(200), 10000);
  assert.equal(s.range.firstVisible, 200);
  assert.equal(s.scrollToIndex(99999), 49600);
  assert.equal(s.range.lastVisible, 999);
  assert.equal(s.scrollToIndex(-9), 0);
  assert.ok(renders.length >= 4);
  assert.equal(renders[renders.length - 1].total, 1000);
});

test('setItems resets scroll, selection and tolerates bad input', () => {
  const s = new StreamingCinemaHubVirtualScroller({ rowHeight: 50, viewportHeight: 400 });
  s.setItems(generateItems(500));
  s.scrollToIndex(300);
  s.select(5);
  assert.equal(s.selectedIndex, 5);
  s.setItems(generateItems(100));
  assert.equal(s.scrollTop, 0);
  assert.equal(s.selectedIndex, -1);
  assert.equal(s.range.start, 0);
  s.setItems(null);
  assert.equal(s.total, 0);
  assert.equal(s.activeIndex, -1);
  assert.equal(s.setActive(3), -1);
  assert.equal(s.select(3), -1);
});

test('setActive and select clamp to the list and report through callbacks', () => {
  const picked = [];
  const s = new StreamingCinemaHubVirtualScroller({ rowHeight: 50, viewportHeight: 400, onSelect: (item, i) => picked.push(i) });
  s.setItems(generateItems(40));
  assert.equal(s.setActive(500), 39);
  assert.equal(s.setActive(-5), 0);
  assert.equal(s.select(12), 12);
  assert.deepEqual(picked, [12]);
  assert.equal(s.activeIndex, 12);
});

test('keyboard reveal keeps the active row inside the window', () => {
  const s = new StreamingCinemaHubVirtualScroller({ rowHeight: 50, viewportHeight: 400, overscan: 2 });
  s.setItems(generateItems(1000));
  for (let i = 0; i < 40; i += 1) s.setActive(s.activeIndex + 1);
  assert.equal(s.activeIndex, 40);
  assert.ok(s.range.firstVisible <= 40 && s.range.lastVisible >= 40);
  s.setActive(999);
  assert.equal(s.range.lastVisible, 999);
});

/* ---- Cine-Stream domain ---- */

test('formatRuntime shows minutes under an hour and h/min above', () => {
  assert.equal(formatRuntime(0), '0 min');
  assert.equal(formatRuntime(45), '45 min');
  assert.equal(formatRuntime(60), '1 h 00 min');
  assert.equal(formatRuntime(127), '2 h 07 min');
  assert.equal(formatRuntime(-5), '0 min');
  assert.equal(formatRuntime('abc'), '0 min');
});

test('starFill maps 0-10 onto 0-100 percent and clamps', () => {
  assert.equal(starFill(0), 0);
  assert.equal(starFill(7.3), 73);
  assert.equal(starFill(10), 100);
  assert.equal(starFill(14), 100);
  assert.equal(starFill(-2), 0);
  assert.equal(starFill('x'), 0);
});

test('ratingBand splits at 6.5 and 8', () => {
  assert.equal(ratingBand(8).label, 'Acclaimed');
  assert.equal(ratingBand(7.9).label, 'Well liked');
  assert.equal(ratingBand(6.5).label, 'Well liked');
  assert.equal(ratingBand(6.4).label, 'Divisive');
  assert.equal(ratingBand(undefined).tone, 'bad');
});

test('decadeLabel and posterInitials handle odd input', () => {
  assert.equal(decadeLabel(1999), '1990s');
  assert.equal(decadeLabel(2026), '2020s');
  assert.equal(decadeLabel('x'), 'Unknown era');
  assert.equal(posterInitials('The Quiet Harbour'), 'QH');
  assert.equal(posterInitials('Harbour of Lisbon'), 'HL');
  assert.equal(posterInitials('Salt & Static'), 'SS');
  assert.equal(posterInitials(''), '?');
  assert.equal(posterInitials(null), '?');
});

test('posterHue is stable and inside 0-359', () => {
  assert.equal(posterHue('The Quiet Harbour'), posterHue('The Quiet Harbour'));
  assert.notEqual(posterHue('The Quiet Harbour'), posterHue('Velvet Mirage'));
  for (const t of ['', 'a', 'A very long title with many characters in it', 'Ça va']) {
    const h = posterHue(t);
    assert.ok(h >= 0 && h < 360);
  }
});

test('screeningSlot is on demand for zero and a weekday plus time otherwise', () => {
  assert.equal(screeningSlot(0), 'On demand');
  assert.equal(screeningSlot(-3), 'On demand');
  assert.equal(screeningSlot('x'), 'On demand');
  for (let n = 1; n <= 28; n += 1) assert.match(screeningSlot(n), /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d$/);
  assert.equal(screeningSlot(1), screeningSlot(1));
});

test('generated films fall inside realistic ranges', () => {
  const items = generateItems(5000);
  let demand = 0;
  for (const it of items) {
    assert.ok(it.year >= 1962 && it.year <= 2026);
    assert.ok(it.minutes >= 74 && it.minutes <= 188);
    assert.ok(it.rating >= 4 && it.rating <= 9.4);
    assert.ok(it.genres.length >= 1 && it.genres.length <= 2);
    assert.ok(new Set(it.genres).size === it.genres.length);
    assert.ok(it.title.length > 3);
    if (it.slot === 0) demand += 1;
  }
  assert.ok(demand > 1000 && demand < 2000, 'on demand titles ' + demand);
});

test('describeItem builds a poster, byline and screening line', () => {
  const base = generateItems(1)[0];
  const d = describeItem({ ...base, title: 'The Quiet Harbour', year: 1987, minutes: 127, rating: 8.4, slot: 0 }, 6);
  assert.equal(d.initials, 'QH');
  assert.ok(d.byline.includes('2 h 07 min'));
  assert.equal(d.band.label, 'Acclaimed');
  assert.equal(d.fill, 84);
  assert.equal(d.screening, 'On demand');
  assert.ok(d.label.includes('on demand'));
  assert.ok(d.announce.includes('title 7'));
  assert.equal(d.kicker.split(' / ')[1], '1980s');
});
