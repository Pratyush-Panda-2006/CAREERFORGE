import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PetAdoptionHavenVirtualScroller,
  DATASET_SIZES,
  DEFAULT_OVERSCAN,
  DEFAULT_ROW_HEIGHT,
  clamp,
  visibleWindow,
  maxScrollTop,
  offsetForRow,
  offsetToReveal,
  keyTarget,
  mulberry32,
  generateItems,
  describeItem,
  pickMessage,
  PICK_CLEARED,
  loadedMessage,
  jumpMessage,
  formatAge, daysInCare, stayBand, bandLabel, initialOf, speciesFor, SPECIES, NAMES, SHELTERS,
} from './virtual-scroller.js';

const RH = 50;
const VH = 400;

test('clamp keeps values inside the bounds', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(42, 0, 10), 10);
});

test('defaults match the documented dataset sizes', () => {
  assert.deepEqual(DATASET_SIZES, [1000, 10000, 50000]);
  assert.ok(DEFAULT_ROW_HEIGHT > 0);
  assert.ok(DEFAULT_OVERSCAN >= 0);
});

test('maxScrollTop never goes negative', () => {
  assert.equal(maxScrollTop(100, RH, VH), 100 * RH - VH);
  assert.equal(maxScrollTop(3, RH, VH), 0);
  assert.equal(maxScrollTop(0, RH, VH), 0);
});

test('visibleWindow at the top shows the first rows plus overscan below', () => {
  const r = visibleWindow({ scrollTop: 0, viewportHeight: VH, rowHeight: RH, total: 1000, overscan: 3 });
  assert.equal(r.firstVisible, 0);
  assert.equal(r.lastVisible, 7);
  assert.equal(r.start, 0);
  assert.equal(r.end, 11);
  assert.equal(r.count, 11);
});

test('visibleWindow mid-list is widened by the overscan on both sides', () => {
  const r = visibleWindow({ scrollTop: 5000, viewportHeight: VH, rowHeight: RH, total: 1000, overscan: 4 });
  assert.equal(r.firstVisible, 100);
  assert.equal(r.lastVisible, 107);
  assert.equal(r.start, 96);
  assert.equal(r.end, 112);
});

test('visibleWindow handles a partial row at the top edge', () => {
  const r = visibleWindow({ scrollTop: 75, viewportHeight: VH, rowHeight: RH, total: 1000, overscan: 0 });
  assert.equal(r.firstVisible, 1);
  assert.equal(r.lastVisible, 9);
  assert.equal(r.count, 9);
});

test('visibleWindow clamps at the end of the list', () => {
  const r = visibleWindow({ scrollTop: 10 ** 9, viewportHeight: VH, rowHeight: RH, total: 1000, overscan: 5 });
  assert.equal(r.end, 1000);
  assert.equal(r.lastVisible, 999);
  assert.equal(r.firstVisible, 992);
});

test('visibleWindow tolerates negative and non numeric offsets', () => {
  const a = visibleWindow({ scrollTop: -500, viewportHeight: VH, rowHeight: RH, total: 100, overscan: 2 });
  const b = visibleWindow({ scrollTop: 'abc', viewportHeight: VH, rowHeight: RH, total: 100, overscan: 2 });
  assert.equal(a.start, 0);
  assert.deepEqual(a, b);
});

test('visibleWindow is empty for an empty list or an unmeasured viewport', () => {
  const empty = { start: 0, end: 0, firstVisible: 0, lastVisible: -1, count: 0 };
  assert.deepEqual(visibleWindow({ total: 0, viewportHeight: VH }), empty);
  assert.deepEqual(visibleWindow({ total: 50, viewportHeight: 0 }), empty);
  assert.deepEqual(visibleWindow({ total: 50, viewportHeight: VH, rowHeight: 0 }), empty);
  assert.deepEqual(visibleWindow(), empty);
});

test('visibleWindow with fewer rows than the viewport shows them all', () => {
  const r = visibleWindow({ scrollTop: 0, viewportHeight: VH, rowHeight: RH, total: 3, overscan: 5 });
  assert.equal(r.start, 0);
  assert.equal(r.end, 3);
  assert.equal(r.lastVisible, 2);
});

test('the window stays tiny for 50,000 rows at any offset', () => {
  for (const top of [0, 1, 12345, 1250000, 2499600]) {
    const r = visibleWindow({ scrollTop: top, viewportHeight: 520, rowHeight: RH, total: 50000, overscan: 6 });
    assert.ok(r.count <= 12 + 12, 'window of ' + r.count + ' at ' + top);
    assert.ok(r.start >= 0 && r.end <= 50000);
  }
});

test('visibleWindow is deterministic', () => {
  const args = { scrollTop: 8123, viewportHeight: VH, rowHeight: RH, total: 9999, overscan: 5 };
  assert.deepEqual(visibleWindow(args), visibleWindow({ ...args }));
});

test('offsetForRow aligns to the top, the centre and clamps to the end', () => {
  const o = { total: 1000, rowHeight: RH, viewportHeight: VH };
  assert.equal(offsetForRow(10, o), 500);
  assert.equal(offsetForRow(10, { ...o, align: 'center' }), 500 - (VH - RH) / 2);
  assert.equal(offsetForRow(2, { ...o, align: 'center' }), 0);
  assert.equal(offsetForRow(999, o), maxScrollTop(1000, RH, VH));
  assert.equal(offsetForRow(-5, o), 0);
  assert.equal(offsetForRow(5000, o), maxScrollTop(1000, RH, VH));
  assert.equal(offsetForRow('x', o), 0);
  assert.equal(offsetForRow(3, { ...o, total: 0 }), 0);
});

test('offsetToReveal scrolls the least amount', () => {
  const o = { total: 1000, rowHeight: RH, viewportHeight: VH };
  assert.equal(offsetToReveal(5, 0, o), 0);
  assert.equal(offsetToReveal(8, 0, o), 50);
  assert.equal(offsetToReveal(2, 500, o), 100);
  assert.equal(offsetToReveal(20, 600, o), 650);
  assert.equal(offsetToReveal(999, 0, o), maxScrollTop(1000, RH, VH));
  assert.equal(offsetToReveal(1, 0, { ...o, total: 0 }), 0);
});

test('keyTarget implements the listbox keys', () => {
  assert.equal(keyTarget('ArrowDown', 0, 100, 10), 1);
  assert.equal(keyTarget('ArrowUp', 5, 100, 10), 4);
  assert.equal(keyTarget('PageDown', 5, 100, 10), 15);
  assert.equal(keyTarget('PageUp', 25, 100, 10), 15);
  assert.equal(keyTarget('Home', 50, 100, 10), 0);
  assert.equal(keyTarget('End', 50, 100, 10), 99);
});

test('keyTarget clamps at both ends and from "no active row"', () => {
  assert.equal(keyTarget('ArrowUp', 0, 100), 0);
  assert.equal(keyTarget('ArrowDown', 99, 100), 99);
  assert.equal(keyTarget('PageDown', 95, 100, 10), 99);
  assert.equal(keyTarget('PageUp', 3, 100, 10), 0);
  assert.equal(keyTarget('ArrowDown', -1, 100), 0);
  assert.equal(keyTarget('ArrowUp', -1, 100), 0);
  assert.equal(keyTarget('PageDown', -1, 100, 10), 9);
});

test('keyTarget ignores other keys and empty lists', () => {
  assert.equal(keyTarget('a', 3, 100), null);
  assert.equal(keyTarget('Tab', 3, 100), null);
  assert.equal(keyTarget('ArrowDown', 0, 0), null);
  assert.equal(keyTarget('PageDown', 0, 50, 0), 1);
});

test('mulberry32 repeats for a seed and differs between seeds', () => {
  const a = mulberry32(7);
  const b = mulberry32(7);
  const seqA = [a(), a(), a(), a()];
  assert.deepEqual(seqA, [b(), b(), b(), b()]);
  assert.notDeepEqual(seqA, [mulberry32(8)(), 0, 0, 0]);
  for (const v of seqA) assert.ok(v >= 0 && v < 1);
});

test('generateItems builds exactly the requested count', () => {
  assert.equal(generateItems(0).length, 0);
  assert.equal(generateItems(-4).length, 0);
  assert.equal(generateItems('12').length, 12);
  assert.equal(generateItems(1000).length, 1000);
  assert.equal(generateItems(NaN).length, 0);
});

test('generateItems is deterministic and prefix stable across sizes', () => {
  const small = generateItems(40);
  assert.deepEqual(small, generateItems(40));
  assert.deepEqual(generateItems(400).slice(0, 40), small);
  assert.notDeepEqual(generateItems(40, 99), small);
});

test('generated ids are unique and padded', () => {
  const rows = generateItems(2000);
  assert.equal(new Set(rows.map((r) => r.id)).size, 2000);
  assert.match(rows[0].id, /^[A-Z]{2}-000001$/);
  assert.match(rows[1999].id, /^[A-Z]{2}-002000$/);
});

test('50,000 rows can be generated and described quickly', () => {
  const rows = generateItems(50000);
  assert.equal(rows.length, 50000);
  const d = describeItem(rows[49999]);
  assert.ok(d.title.length > 0);
});

test('messages mention the row count and the position', () => {
  const rows = generateItems(3);
  assert.match(pickMessage(rows[2], 3), /3/);
  assert.ok(PICK_CLEARED.length > 0);
  assert.match(loadedMessage('50,000'), /50,000/);
  assert.match(jumpMessage('12', '50,000'), /12/);
  assert.match(jumpMessage('12', '50,000'), /50,000/);
});

/* ---------- scroller class without a DOM ---------- */

function makeScroller(total = 1000) {
  const s = new PetAdoptionHavenVirtualScroller({ rowHeight: RH, viewportHeight: VH, overscan: 3 });
  s.setItems(generateItems(total));
  return s;
}

test('setItems reports the first window and activates row 0', () => {
  const s = new PetAdoptionHavenVirtualScroller({ rowHeight: RH, viewportHeight: VH, overscan: 3 });
  const stats = s.setItems(generateItems(500));
  assert.equal(stats.total, 500);
  assert.equal(stats.range.start, 0);
  assert.equal(stats.range.end, 11);
  assert.equal(stats.renderedNodes, 11);
  assert.equal(s.activeIndex, 0);
  assert.equal(s.total, 500);
});

test('setItems accepts junk and empties the list', () => {
  const s = makeScroller();
  const stats = s.setItems(null);
  assert.equal(stats.total, 0);
  assert.equal(stats.range.count, 0);
  assert.equal(s.activeIndex, -1);
  assert.equal(s.scrollToIndex(5), -1);
  assert.equal(s.setActive(3), -1);
});

test('calculateVisibleRange follows the scroll offset', () => {
  const s = makeScroller();
  const r = s.calculateVisibleRange(5000);
  assert.equal(r.firstVisible, 100);
  assert.equal(r.start, 97);
  assert.equal(s.calculateVisibleRange(0).start, 0);
});

test('scrollToIndex moves the offset and renders that window', () => {
  const s = makeScroller();
  assert.equal(s.scrollToIndex(200), 200);
  assert.equal(s.scrollTop, 200 * RH);
  assert.equal(s.range.firstVisible, 200);
  assert.equal(s.activeIndex, 200);
});

test('scrollToIndex clamps out of range and fractional indexes', () => {
  const s = makeScroller(100);
  assert.equal(s.scrollToIndex(-9), 0);
  assert.equal(s.scrollToIndex(5000), 99);
  assert.equal(s.scrollTop, maxScrollTop(100, RH, VH));
  assert.equal(s.scrollToIndex(7.9), 7);
  assert.equal(s.scrollToIndex('abc'), 0);
});

test('renderWindow reports the same window as calculateVisibleRange', () => {
  const s = makeScroller();
  s.scrollToIndex(321);
  const stats = s.renderWindow();
  assert.deepEqual(stats.range, s.calculateVisibleRange(s.scrollTop));
  assert.ok(stats.renderMs >= 0);
});

test('onRender fires for every render with telemetry', () => {
  const seen = [];
  const s = new PetAdoptionHavenVirtualScroller({ rowHeight: RH, viewportHeight: VH, overscan: 2, onRender: (st) => seen.push(st) });
  s.setItems(generateItems(100));
  s.scrollToIndex(50);
  assert.ok(seen.length >= 2);
  assert.equal(seen[seen.length - 1].range.firstVisible, 50);
});

test('setActive reveals rows with the smallest scroll', () => {
  const s = makeScroller();
  s.setActive(3);
  assert.equal(s.scrollTop, 0);
  s.setActive(20);
  assert.equal(s.scrollTop, 21 * RH - VH);
  s.setActive(0);
  assert.equal(s.scrollTop, 0);
  assert.equal(s.setActive(10 ** 6), 999);
});

test('pick toggles the picked row and calls back', () => {
  const calls = [];
  const s = new PetAdoptionHavenVirtualScroller({ rowHeight: RH, viewportHeight: VH, onPick: (i, item) => calls.push([i, item.id]) });
  s.setItems(generateItems(20));
  s.pick(4);
  assert.equal(s.pickedIndex, 4);
  s.pick(4);
  assert.equal(s.pickedIndex, -1);
  s.pick(99);
  s.pick(-1);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1].endsWith('000005'), true);
});

test('setItems clears a previous pick and returns to the top', () => {
  const s = makeScroller();
  s.scrollToIndex(300);
  s.pick(300);
  s.setItems(generateItems(10));
  assert.equal(s.pickedIndex, -1);
  assert.equal(s.scrollTop, 0);
  assert.equal(s.activeIndex, 0);
});

test('a destroyed headless scroller is harmless', () => {
  const s = makeScroller();
  s.destroy();
  s.destroy();
  assert.equal(s.total, 1000);
});

/* ---------- domain: animals in care ---------- */

test('formatAge switches from months to years at two', () => {
  assert.equal(formatAge(0), '0 mo');
  assert.equal(formatAge(5), '5 mo');
  assert.equal(formatAge(23), '23 mo');
  assert.equal(formatAge(24), '2 yr');
  assert.equal(formatAge(47), '3 yr');
  assert.equal(formatAge(-1), 'age unknown');
  assert.equal(formatAge('abc'), 'age unknown');
  assert.equal(formatAge(undefined), 'age unknown');
});

test('daysInCare counts whole days and never goes negative', () => {
  const today = Date.UTC(2026, 11, 8);
  assert.equal(daysInCare(today, today), 0);
  assert.equal(daysInCare(today - 86400000, today), 1);
  assert.equal(daysInCare(Date.UTC(2026, 0, 1), today), 341);
  assert.equal(daysInCare(today + 5 * 86400000, today), 0);
  assert.equal(daysInCare(NaN, today), 0);
});

test('stayBand and bandLabel cover the thresholds', () => {
  assert.equal(stayBand(0), 'new');
  assert.equal(stayBand(29), 'new');
  assert.equal(stayBand(30), 'medium');
  assert.equal(stayBand(89), 'medium');
  assert.equal(stayBand(90), 'long');
  assert.equal(bandLabel('new'), 'New arrival');
  assert.equal(bandLabel('medium'), 'Settled in');
  assert.equal(bandLabel('long'), 'Longest waiting');
});

test('initialOf upper-cases and falls back', () => {
  assert.equal(initialOf('mochi'), 'M');
  assert.equal(initialOf('  otis'), 'O');
  assert.equal(initialOf(''), '?');
  assert.equal(initialOf(null), '?');
});

test('speciesFor falls back to dogs', () => {
  assert.equal(speciesFor('cat').label, 'Cat');
  assert.equal(speciesFor('dragon'), SPECIES[0]);
});

test('every generated animal is internally consistent', () => {
  const rows = generateItems(3000);
  for (const r of rows) {
    const sp = speciesFor(r.species);
    assert.ok(sp.breeds.includes(r.breed), r.id);
    assert.ok(NAMES.includes(r.name));
    assert.ok(SHELTERS.includes(r.shelter));
    assert.ok(r.ageMonths >= 2 && r.ageMonths < 175, r.id);
    assert.ok(r.weightKg > 0);
    assert.ok(daysInCare(r.intakeDay) >= 0);
  }
  for (const s of SPECIES) assert.ok(rows.some((r) => r.species === s.key), s.key);
  assert.ok(rows.some((r) => r.vaccinated) && rows.some((r) => !r.vaccinated));
});

test('describeItem builds the card text', () => {
  const today = Date.UTC(2026, 11, 8);
  const d = describeItem({ id: 'AN-1', name: 'Juniper', species: 'cat', breed: 'Calico', ageMonths: 30, weightKg: 4.25, shelter: 'Cedar Cattery', note: 'Loves a lap', vaccinated: false, intakeDay: today - 100 * 86400000 });
  assert.equal(d.initial, 'J');
  assert.equal(d.title, 'Juniper, Calico');
  assert.match(d.sub, /Cat, 2 yr, 4\.3 kg|Cat, 2 yr, 4\.2 kg/);
  assert.equal(d.stay, '100 days in care');
  assert.equal(d.band, 'long');
  assert.equal(d.vax, 'Vaccines due');
});

test('pickMessage names the animal', () => {
  assert.match(pickMessage({ name: 'Moose' }, 14), /Moose/);
});
