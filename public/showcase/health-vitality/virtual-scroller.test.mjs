import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HealthVitalityVirtualScroller,
  DATASET_SIZES,
  DEFAULT_OVERSCAN,
  clamp,
  computeVisibleRange,
  describeItem,
  generateWorkouts,
  maxScrollTop,
  mulberry32,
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

test('HealthVitalityVirtualScroller - setItems builds a window and exposes counts', () => {
  const s = new HealthVitalityVirtualScroller({ viewportHeight: VH, rowHeight: RH, overscan: 3 });
  const stats = s.setItems(generateWorkouts(1000));
  assert.equal(s.total, 1000);
  assert.equal(stats.range.start, 0);
  assert.equal(stats.renderedNodes, stats.range.count);
  assert.equal(stats.renderedNodes, Math.ceil(VH / RH) + 3);
  assert.equal(s.activeIndex, 0);
});

test('HealthVitalityVirtualScroller - calculateVisibleRange honours an explicit scrollTop', () => {
  const s = new HealthVitalityVirtualScroller({ viewportHeight: RH * 10, rowHeight: RH, overscan: 2 });
  s.setItems(generateWorkouts(500));
  const r = s.calculateVisibleRange(RH * 50);
  assert.equal(r.firstVisible, 50);
  assert.equal(r.start, 48);
  assert.equal(r.end, 62);
});

test('HealthVitalityVirtualScroller - scrollToIndex clamps, moves the window and returns the index', () => {
  const s = new HealthVitalityVirtualScroller({ viewportHeight: RH * 10, rowHeight: RH, overscan: 2 });
  s.setItems(generateWorkouts(1000));
  assert.equal(s.scrollToIndex(250), 250);
  assert.equal(s.range.firstVisible, 250);
  assert.equal(s.activeIndex, 250);
  assert.equal(s.scrollToIndex(-9), 0);
  assert.equal(s.range.start, 0);
  assert.equal(s.scrollToIndex(99999), 999);
  assert.equal(s.range.lastVisible, 999);
  assert.equal(s.range.end, 1000);
});

test('HealthVitalityVirtualScroller - empty and invalid datasets are safe', () => {
  const s = new HealthVitalityVirtualScroller({ viewportHeight: VH, rowHeight: RH });
  assert.equal(s.setItems([]).renderedNodes, 0);
  assert.equal(s.scrollToIndex(5), -1);
  assert.equal(s.activeIndex, -1);
  assert.equal(s.setItems(null).range.count, 0);
  assert.equal(s.setActive(3), -1);
});

test('HealthVitalityVirtualScroller - 50,000 rows render only a handful of nodes at any offset', () => {
  const s = new HealthVitalityVirtualScroller({ viewportHeight: VH, rowHeight: RH });
  const items = generateWorkouts(50000);
  assert.equal(items.length, 50000);
  s.setItems(items);
  const bound = Math.ceil(VH / RH) + 1 + 2 * DEFAULT_OVERSCAN;
  for (const idx of [0, 1, 24999, 49998, 49999, 1e9]) {
    s.scrollToIndex(idx);
    assert.ok(s.renderWindow().renderedNodes <= bound);
  }
  assert.equal(s.range.lastVisible, 49999);
});

test('HealthVitalityVirtualScroller - onRender callback receives telemetry', () => {
  let last = null;
  const s = new HealthVitalityVirtualScroller({ viewportHeight: VH, rowHeight: RH, onRender: (st) => { last = st; } });
  s.setItems(generateWorkouts(10000));
  assert.equal(last.total, 10000);
  assert.ok(last.renderMs >= 0);
  assert.ok(DATASET_SIZES.includes(10000));
});

test('generateWorkouts - deterministic, sized and prefix-stable across dataset sizes', () => {
  const a = generateWorkouts(300);
  const b = generateWorkouts(300);
  assert.deepEqual(a, b);
  assert.equal(a.length, 300);
  assert.equal(new Set(a.map((x) => x.id)).size, 300);
  assert.deepEqual(generateWorkouts(1000).slice(0, 300), a);
  assert.deepEqual(generateWorkouts(0), []);
  assert.deepEqual(generateWorkouts(-4), []);
});

test('describeItem - every generated row is displayable', () => {
  for (const item of generateWorkouts(500)) {
    const d = describeItem(item);
    assert.equal(typeof d.title, 'string');
    assert.ok(d.title.length > 0);
    assert.equal(typeof d.label, 'string');
    assert.ok(d.label.length > d.title.length - 1);
    assert.ok(!/undefined|NaN|\[object/.test(d.label), d.label);
  }
});

import { formatDuration, formatSessionDate, heartRateZone, MAX_HEART_RATE } from './virtual-scroller.js';

test('heartRateZone - five zones from the share of max heart rate', () => {
  assert.equal(MAX_HEART_RATE, 190);
  assert.equal(heartRateZone(80), 1);
  assert.equal(heartRateZone(100), 1);
  assert.equal(heartRateZone(114), 2);
  assert.equal(heartRateZone(133), 3);
  assert.equal(heartRateZone(152), 4);
  assert.equal(heartRateZone(171), 5);
  assert.equal(heartRateZone(250), 5);
  assert.equal(heartRateZone(0), 1);
  assert.equal(heartRateZone('x'), 1);
  assert.equal(heartRateZone(100, 200), 1);
  assert.equal(heartRateZone(160, 200), 4);
});

test('formatDuration - minutes and hours', () => {
  assert.equal(formatDuration(45), '45 min');
  assert.equal(formatDuration(60), '1 h');
  assert.equal(formatDuration(95), '1 h 35 min');
  assert.equal(formatDuration(0), '0 min');
  assert.equal(formatDuration(-5), '0 min');
  assert.equal(formatDuration(undefined), '0 min');
  assert.equal(formatDuration(150), '2 h 30 min');
});

test('formatSessionDate - UTC weekday, day, month and time', () => {
  assert.equal(formatSessionDate(Date.UTC(2026, 11, 8, 18, 0)), 'Tue 08 Dec, 18:00');
  assert.equal(formatSessionDate(Date.UTC(2026, 0, 4, 7, 5)), 'Sun 04 Jan, 07:05');
});

test('generateWorkouts - sessions are plausible and newest first', () => {
  const kinds = new Set(['Running', 'Cycling', 'Strength', 'Yoga', 'Swimming', 'HIIT', 'Walking', 'Rowing']);
  const rows = generateWorkouts(1200);
  for (let i = 0; i < rows.length; i += 1) {
    const w = rows[i];
    assert.match(w.id, /^VH-\d{6}$/);
    assert.ok(kinds.has(w.kind));
    assert.ok(w.minutes >= 15 && w.minutes <= 150);
    assert.ok(w.avgHr >= 72 && w.avgHr <= 186);
    assert.ok(w.calories > 0);
    if (i > 0) assert.ok(w.startedAt < rows[i - 1].startedAt);
  }
  assert.equal(new Set(rows.map((r) => r.kind)).size, 8);
});

test('describeItem - includes zone, heart rate and energy in the label', () => {
  const d = describeItem({ id: 'VH-000001', startedAt: Date.UTC(2026, 11, 8, 6, 30), kind: 'Running', short: 'RN', name: 'Tempo run', minutes: 95, avgHr: 160, calories: 1020 });
  assert.equal(d.duration, '1 h 35 min');
  assert.equal(d.zone, 4);
  assert.equal(d.value, '1,020');
  assert.match(d.label, /Tempo run, Running, Tue 08 Dec, 06:30 UTC, 1 h 35 min, heart rate zone 4 at 160 beats per minute, 1020 kilocalories/);
});
