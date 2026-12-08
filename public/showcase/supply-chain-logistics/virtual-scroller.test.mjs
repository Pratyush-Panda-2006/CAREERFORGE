import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SupplyChainLogisticsVirtualScroller,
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
  containerCheckDigit,
  awbCheckDigit,
  formatDelay,
  scheduleState,
  formatEta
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
  const s = new SupplyChainLogisticsVirtualScroller({ rowHeight: 50, viewportHeight: 400, overscan: 3, onRender: (st) => renders.push(st) });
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
  const s = new SupplyChainLogisticsVirtualScroller({ rowHeight: 50, viewportHeight: 400 });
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
  const s = new SupplyChainLogisticsVirtualScroller({ rowHeight: 50, viewportHeight: 400, onSelect: (item, i) => picked.push(i) });
  s.setItems(generateItems(40));
  assert.equal(s.setActive(500), 39);
  assert.equal(s.setActive(-5), 0);
  assert.equal(s.select(12), 12);
  assert.deepEqual(picked, [12]);
  assert.equal(s.activeIndex, 12);
});

test('keyboard reveal keeps the active row inside the window', () => {
  const s = new SupplyChainLogisticsVirtualScroller({ rowHeight: 50, viewportHeight: 400, overscan: 2 });
  s.setItems(generateItems(1000));
  for (let i = 0; i < 40; i += 1) s.setActive(s.activeIndex + 1);
  assert.equal(s.activeIndex, 40);
  assert.ok(s.range.firstVisible <= 40 && s.range.lastVisible >= 40);
  s.setActive(999);
  assert.equal(s.range.lastVisible, 999);
});

/* ---- Freight-Flow domain ---- */

test('containerCheckDigit follows ISO 6346', () => {
  assert.equal(containerCheckDigit('CSQU', '305438'), 3);
  assert.equal(containerCheckDigit('csqu', '305438'), 3);
  assert.equal(containerCheckDigit('MSKU', '000000') >= 0, true);
  assert.equal(containerCheckDigit('CSQ', '305438'), -1);
  assert.equal(containerCheckDigit('CSQU', '30543'), -1);
  assert.equal(containerCheckDigit('CSQU', 'ABCDEF'), -1);
  assert.equal(containerCheckDigit(), -1);
});

test('awbCheckDigit is the serial modulo 7', () => {
  assert.equal(awbCheckDigit('1234567'), 1234567 % 7);
  assert.equal(awbCheckDigit('0000007'), 0);
  assert.equal(awbCheckDigit('0000006'), 6);
  assert.equal(awbCheckDigit('123'), -1);
  assert.equal(awbCheckDigit('12345678'), -1);
  assert.equal(awbCheckDigit(null), -1);
});

test('formatDelay covers on time, minutes, hours, days and early arrivals', () => {
  assert.equal(formatDelay(0), 'On schedule');
  assert.equal(formatDelay('abc'), 'On schedule');
  assert.equal(formatDelay(45), '+45 min');
  assert.equal(formatDelay(60), '+1 h 00 m');
  assert.equal(formatDelay(125), '+2 h 05 m');
  assert.equal(formatDelay(1440), '+1 d 0 h');
  assert.equal(formatDelay(1500), '+1 d 1 h');
  assert.equal(formatDelay(-30), '30 min early');
  assert.equal(formatDelay(-90), '1 h 30 m early');
});

test('scheduleState prioritises delivered, then customs hold, then lateness', () => {
  assert.equal(scheduleState().key, 'ok');
  assert.equal(scheduleState({ delayMinutes: 30 }).key, 'slip');
  assert.equal(scheduleState({ delayMinutes: 240 }).key, 'late');
  assert.equal(scheduleState({ delayMinutes: 239 }).key, 'slip');
  assert.equal(scheduleState({ delayMinutes: -20 }).key, 'ok');
  assert.equal(scheduleState({ delayMinutes: 900, held: true }).key, 'hold');
  assert.equal(scheduleState({ delayMinutes: 900, held: true, delivered: true }).key, 'done');
});

test('formatEta counts days from 8 Dec 2026 across month and year ends', () => {
  assert.equal(formatEta(0), '8 Dec');
  assert.equal(formatEta(23), '31 Dec');
  assert.equal(formatEta(24), '1 Jan');
  assert.equal(formatEta(-8), '30 Nov');
  assert.equal(formatEta('x'), '8 Dec');
});

test('every generated container number has a valid check digit and every AWB too', () => {
  const items = generateItems(3000);
  let ocean = 0;
  let air = 0;
  for (const it of items) {
    if (it.mode === 'air') {
      const m = /^AWB 176-(\d{7})(\d)$/.exec(it.ref);
      assert.ok(m, it.ref);
      assert.equal(awbCheckDigit(m[1]), Number(m[2]));
      air += 1;
    } else {
      const m = /^([A-Z]{4}) (\d{6}) (\d)$/.exec(it.ref);
      assert.ok(m, it.ref);
      assert.equal(containerCheckDigit(m[1], m[2]), Number(m[3]));
      ocean += 1;
    }
  }
  assert.ok(ocean > air && air > 0);
});

test('generated lanes never loop back to the same port and weights are plausible', () => {
  for (const it of generateItems(4000)) {
    assert.notEqual(it.from, it.to);
    assert.ok(it.tonnes > 0 && it.tonnes < 40);
    if (it.delivered) assert.equal(it.delayMinutes, 0);
  }
});

test('describeItem words the schedule for delivered, held and delayed legs', () => {
  const base = generateItems(1)[0];
  const held = describeItem({ ...base, delivered: false, held: true, delayMinutes: 500 }, 0);
  assert.equal(held.state.key, 'hold');
  assert.ok(held.delay.startsWith('Held at'));
  const done = describeItem({ ...base, delivered: true, held: false }, 0);
  assert.equal(done.state.key, 'done');
  assert.ok(done.eta.startsWith('Arrived'));
  const late = describeItem({ ...base, delivered: false, held: false, delayMinutes: 300 }, 0);
  assert.equal(late.delay, '+5 h 00 m');
  assert.ok(late.label.includes(base.ref));
});
