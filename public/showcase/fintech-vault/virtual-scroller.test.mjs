import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FintechVaultVirtualScroller,
  DATASET_SIZES,
  DEFAULT_OVERSCAN,
  clamp,
  computeVisibleRange,
  describeItem,
  generateTransactions,
  maxScrollTop,
  mulberry32,
  nextIndexForKey,
  scrollTopForIndex,
  scrollTopToReveal
} from './virtual-scroller.js';

const RH = 44;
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

test('FintechVaultVirtualScroller - setItems builds a window and exposes counts', () => {
  const s = new FintechVaultVirtualScroller({ viewportHeight: VH, rowHeight: RH, overscan: 3 });
  const stats = s.setItems(generateTransactions(1000));
  assert.equal(s.total, 1000);
  assert.equal(stats.range.start, 0);
  assert.equal(stats.renderedNodes, stats.range.count);
  assert.equal(stats.renderedNodes, Math.ceil(VH / RH) + 3);
  assert.equal(s.activeIndex, 0);
});

test('FintechVaultVirtualScroller - calculateVisibleRange honours an explicit scrollTop', () => {
  const s = new FintechVaultVirtualScroller({ viewportHeight: RH * 10, rowHeight: RH, overscan: 2 });
  s.setItems(generateTransactions(500));
  const r = s.calculateVisibleRange(RH * 50);
  assert.equal(r.firstVisible, 50);
  assert.equal(r.start, 48);
  assert.equal(r.end, 62);
});

test('FintechVaultVirtualScroller - scrollToIndex clamps, moves the window and returns the index', () => {
  const s = new FintechVaultVirtualScroller({ viewportHeight: RH * 10, rowHeight: RH, overscan: 2 });
  s.setItems(generateTransactions(1000));
  assert.equal(s.scrollToIndex(250), 250);
  assert.equal(s.range.firstVisible, 250);
  assert.equal(s.activeIndex, 250);
  assert.equal(s.scrollToIndex(-9), 0);
  assert.equal(s.range.start, 0);
  assert.equal(s.scrollToIndex(99999), 999);
  assert.equal(s.range.lastVisible, 999);
  assert.equal(s.range.end, 1000);
});

test('FintechVaultVirtualScroller - empty and invalid datasets are safe', () => {
  const s = new FintechVaultVirtualScroller({ viewportHeight: VH, rowHeight: RH });
  assert.equal(s.setItems([]).renderedNodes, 0);
  assert.equal(s.scrollToIndex(5), -1);
  assert.equal(s.activeIndex, -1);
  assert.equal(s.setItems(null).range.count, 0);
  assert.equal(s.setActive(3), -1);
});

test('FintechVaultVirtualScroller - 50,000 rows render only a handful of nodes at any offset', () => {
  const s = new FintechVaultVirtualScroller({ viewportHeight: VH, rowHeight: RH });
  const items = generateTransactions(50000);
  assert.equal(items.length, 50000);
  s.setItems(items);
  const bound = Math.ceil(VH / RH) + 1 + 2 * DEFAULT_OVERSCAN;
  for (const idx of [0, 1, 24999, 49998, 49999, 1e9]) {
    s.scrollToIndex(idx);
    assert.ok(s.renderWindow().renderedNodes <= bound);
  }
  assert.equal(s.range.lastVisible, 49999);
});

test('FintechVaultVirtualScroller - onRender callback receives telemetry', () => {
  let last = null;
  const s = new FintechVaultVirtualScroller({ viewportHeight: VH, rowHeight: RH, onRender: (st) => { last = st; } });
  s.setItems(generateTransactions(10000));
  assert.equal(last.total, 10000);
  assert.ok(last.renderMs >= 0);
  assert.ok(DATASET_SIZES.includes(10000));
});

test('generateTransactions - deterministic, sized and prefix-stable across dataset sizes', () => {
  const a = generateTransactions(300);
  const b = generateTransactions(300);
  assert.deepEqual(a, b);
  assert.equal(a.length, 300);
  assert.equal(new Set(a.map((x) => x.id)).size, 300);
  assert.deepEqual(generateTransactions(1000).slice(0, 300), a);
  assert.deepEqual(generateTransactions(0), []);
  assert.deepEqual(generateTransactions(-4), []);
});

test('describeItem - every generated row is displayable', () => {
  for (const item of generateTransactions(500)) {
    const d = describeItem(item);
    assert.equal(typeof d.title, 'string');
    assert.ok(d.title.length > 0);
    assert.equal(typeof d.label, 'string');
    assert.ok(d.label.length > d.title.length - 1);
    assert.ok(!/undefined|NaN|\[object/.test(d.label), d.label);
  }
});

import { formatAmount, formatPosted } from './virtual-scroller.js';

test('formatAmount - signed dollars from integer cents', () => {
  assert.equal(formatAmount(123450, 'in'), '+$1,234.50');
  assert.equal(formatAmount(1820, 'out'), '-$18.20');
  assert.equal(formatAmount(5, 'out'), '-$0.05');
  assert.equal(formatAmount(0, 'in'), '+$0.00');
  assert.equal(formatAmount(-700, 'out'), '-$7.00');
  assert.equal(formatAmount('x', 'out'), '-$0.00');
  assert.equal(formatAmount(100000000, 'in'), '+$1,000,000.00');
});

test('formatPosted - UTC month, day and time', () => {
  assert.equal(formatPosted(Date.UTC(2026, 11, 8, 12, 0)), 'Dec 08 12:00');
  assert.equal(formatPosted(Date.UTC(2026, 0, 1, 0, 5)), 'Jan 01 00:05');
  assert.equal(formatPosted(Date.UTC(2024, 1, 29, 23, 59)), 'Feb 29 23:59');
});

test('generateTransactions - ledger is newest first with sane fields', () => {
  const rows = generateTransactions(1000);
  const categories = new Set(['Groceries', 'Transport', 'Dining', 'Subscription', 'Utilities', 'Salary', 'Refund', 'Transfer', 'Investing']);
  for (let i = 0; i < rows.length; i += 1) {
    const t = rows[i];
    assert.match(t.id, /^AV-\d{6}$/);
    assert.ok(categories.has(t.category));
    assert.ok(Number.isInteger(t.cents) && t.cents > 0);
    assert.ok(t.dir === 'in' || t.dir === 'out');
    assert.match(t.account, /^(CHK|SAV|CRD)-\d{4}$/);
    if (i > 0) assert.ok(t.postedAt < rows[i - 1].postedAt, 'timestamps strictly descend at ' + i);
  }
});

test('describeItem - credits and debits read correctly', () => {
  const base = { id: 'AV-000009', postedAt: Date.UTC(2026, 11, 7, 9, 30), counterparty: 'Northwind Payroll', category: 'Salary', account: 'CHK-4012', status: 'Settled', tone: 'ok' };
  const credit = describeItem({ ...base, dir: 'in', cents: 350000 });
  assert.equal(credit.value, '+$3,500.00');
  assert.match(credit.label, /Dec 07 09:30 UTC, Northwind Payroll, Salary, account CHK-4012, credit \+\$3,500\.00, Settled/);
  assert.match(describeItem({ ...base, dir: 'out', cents: 999 }).label, /debit -\$9\.99/);
});

test('generateTransactions - mix of statuses and both money directions', () => {
  const rows = generateTransactions(4000);
  assert.ok(rows.some((r) => r.dir === 'in') && rows.some((r) => r.dir === 'out'));
  assert.equal(new Set(rows.map((r) => r.status)).size, 4);
  const settled = rows.filter((r) => r.status === 'Settled').length;
  assert.ok(settled > rows.length * 0.75);
});
