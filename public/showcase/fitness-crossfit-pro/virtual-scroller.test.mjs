import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FitnessCrossfitProVirtualScroller,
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
  MAX_HR,
  formatClock,
  hrZone,
  formatScore,
  sessionDate,
  summarizeWindow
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
  const s = new FitnessCrossfitProVirtualScroller({ rowHeight: 50, viewportHeight: 400, overscan: 3, onRender: (st) => renders.push(st) });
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
  const s = new FitnessCrossfitProVirtualScroller({ rowHeight: 50, viewportHeight: 400 });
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
  const s = new FitnessCrossfitProVirtualScroller({ rowHeight: 50, viewportHeight: 400, onSelect: (item, i) => picked.push(i) });
  s.setItems(generateItems(40));
  assert.equal(s.setActive(500), 39);
  assert.equal(s.setActive(-5), 0);
  assert.equal(s.select(12), 12);
  assert.deepEqual(picked, [12]);
  assert.equal(s.activeIndex, 12);
});

test('keyboard reveal keeps the active row inside the window', () => {
  const s = new FitnessCrossfitProVirtualScroller({ rowHeight: 50, viewportHeight: 400, overscan: 2 });
  s.setItems(generateItems(1000));
  for (let i = 0; i < 40; i += 1) s.setActive(s.activeIndex + 1);
  assert.equal(s.activeIndex, 40);
  assert.ok(s.range.firstVisible <= 40 && s.range.lastVisible >= 40);
  s.setActive(999);
  assert.equal(s.range.lastVisible, 999);
});

/* ---- Pulse-WOD domain ---- */

test('formatClock renders minutes and zero padded seconds', () => {
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(59), '0:59');
  assert.equal(formatClock(872), '14:32');
  assert.equal(formatClock(3600), '60:00');
  assert.equal(formatClock(-4), '0:00');
  assert.equal(formatClock('x'), '0:00');
  assert.equal(formatClock(59.6), '1:00');
});

test('hrZone changes zone at 60, 70, 80 and 90 percent of max heart rate', () => {
  assert.equal(hrZone(100).zone, 1);
  assert.equal(hrZone(113).zone, 1);
  assert.equal(hrZone(114).zone, 2);
  assert.equal(hrZone(133).zone, 3);
  assert.equal(hrZone(152).zone, 4);
  assert.equal(hrZone(171).zone, 5);
  assert.equal(hrZone(190).name, 'Max effort');
  assert.equal(hrZone(150, 150).zone, 5);
  assert.equal(hrZone(150, 0).zone, 3);
  assert.equal(hrZone('x').zone, 1);
});

test('formatScore handles all three formats and capped efforts', () => {
  assert.equal(formatScore({ format: 'for-time', score: 872, capped: false }), '14:32');
  assert.equal(formatScore({ format: 'for-time', score: 900, capped: true }), '15:00 (capped)');
  assert.equal(formatScore({ format: 'amrap', rounds: 7, reps: 12 }), '7 rds + 12');
  assert.equal(formatScore({ format: 'emom', intervals: 18, totalIntervals: 20 }), '18/20 min');
});

test('sessionDate logs three sessions per day, newest on 8 Dec 2026', () => {
  assert.deepEqual(sessionDate(0), { day: 8, month: 'Dec', year: 2026, weekday: 'Tue' });
  assert.deepEqual(sessionDate(2), sessionDate(0));
  assert.deepEqual(sessionDate(3), { day: 7, month: 'Dec', year: 2026, weekday: 'Mon' });
  assert.equal(sessionDate(3 * 8).month, 'Nov');
  assert.equal(sessionDate(3 * 366).year, 2025);
  assert.deepEqual(sessionDate(-9), sessionDate(0));
  assert.deepEqual(sessionDate('x'), sessionDate(0));
});

test('summarizeWindow totals energy and averages heart rate over a range', () => {
  const items = [
    { kcal: 100, avgHr: 120 },
    { kcal: 200, avgHr: 140 },
    { kcal: 300, avgHr: 160 },
    { kcal: 400, avgHr: 180 }
  ];
  assert.deepEqual(summarizeWindow(items, { start: 1, end: 3, count: 2 }), { rows: 2, kcal: 500, avgHr: 150 });
  assert.deepEqual(summarizeWindow(items, { start: 0, end: 99, count: 99 }), { rows: 4, kcal: 1000, avgHr: 150 });
  assert.deepEqual(summarizeWindow(items, { start: 0, end: 0, count: 0 }), { rows: 0, kcal: 0, avgHr: 0 });
  assert.deepEqual(summarizeWindow([], { start: 0, end: 5, count: 5 }), { rows: 0, kcal: 0, avgHr: 0 });
  assert.deepEqual(summarizeWindow(null, null), { rows: 0, kcal: 0, avgHr: 0 });
});

test('generated sessions have format-appropriate scores and sane vitals', () => {
  const items = generateItems(4000);
  const formats = new Set();
  for (const it of items) {
    formats.add(it.format);
    assert.ok(it.avgHr >= 112 && it.avgHr <= 200, 'hr ' + it.avgHr);
    assert.ok(it.kcal >= 100 && it.kcal <= 900, 'kcal ' + it.kcal);
    assert.ok(it.rpe >= 5 && it.rpe <= 10);
    if (it.format === 'for-time') assert.ok(it.score > 300);
    if (it.format === 'amrap') assert.ok(it.rounds >= 3 && it.reps < 20);
    if (it.format === 'emom') assert.ok(it.intervals <= it.totalIntervals && it.intervals >= 8);
  }
  assert.deepEqual([...formats].sort(), ['amrap', 'emom', 'for-time']);
});

test('describeItem words the session and clamps the energy bar', () => {
  const base = generateItems(1)[0];
  const d = describeItem({ ...base, index: 0, name: 'Iron Ladder', format: 'for-time', score: 872, capped: false, kcal: 950, avgHr: 175, rpe: 9 }, 11);
  assert.equal(d.score, '14:32');
  assert.equal(d.kcalPct, 100);
  assert.equal(d.zone.zone, 5);
  assert.ok(d.label.includes('Tue 8 Dec 2026'));
  assert.ok(d.announce.includes('session 12'));
  assert.equal(d.facts.find((f) => f[0] === 'Zone')[1], 'Max effort');
});
