import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PodcastAudioStreamSortableList, DEFAULT_SEGMENTS, formatClock } from './drag-list-sorter.js';

const IDS = DEFAULT_SEGMENTS.map((s) => s.id);

test('starts in the default running order', () => {
  const list = new PodcastAudioStreamSortableList();
  assert.deepEqual(list.getOrder(), IDS);
  assert.equal(list.size, 7);
  assert.equal(list.serialize(), IDS.join(','));
});

test('moveItem moves forward and backward', () => {
  const list = new PodcastAudioStreamSortableList();
  assert.equal(list.moveItem(0, 2), true);
  assert.deepEqual(list.getOrder().slice(0, 3), ['theme', 'news', 'cold-open']);
  assert.equal(list.moveItem(6, 0), true);
  assert.equal(list.getOrder()[0], 'outro');
});

test('moveItem rejects out of range, fractional and identical indexes', () => {
  const list = new PodcastAudioStreamSortableList();
  for (const [a, b] of [[-1, 2], [0, 7], [7, 0], [1.5, 2], [2, NaN], [3, 3], ['1', 2], [undefined, 1]]) {
    assert.equal(list.moveItem(a, b), false, `${a} -> ${b}`);
  }
  assert.equal(list.serialize(), IDS.join(','));
});

test('moves never lose or duplicate segments', () => {
  const list = new PodcastAudioStreamSortableList();
  for (let i = 0; i < 60; i += 1) list.moveItem((i * 7) % 7, (i * 5 + 1) % 7);
  assert.deepEqual([...list.getOrder()].sort(), [...IDS].sort());
});

test('moveById clamps at both ends and rejects unknown ids', () => {
  const list = new PodcastAudioStreamSortableList();
  assert.equal(list.moveById('cold-open', -1), false);
  assert.equal(list.moveById('outro', 1), false);
  assert.equal(list.moveById('outro', -50), true);
  assert.equal(list.getOrder()[0], 'outro');
  assert.equal(list.moveById('nope', 1), false);
  assert.equal(list.moveById('news', 0.5), false);
});

test('getItems returns copies', () => {
  const list = new PodcastAudioStreamSortableList();
  list.getItems()[0].title = 'changed';
  assert.equal(list.getItems()[0].title, 'Cold open teaser');
});

test('constructor does not mutate the supplied array', () => {
  const src = [{ id: 'a', title: 'A', seconds: 10, kind: 'News', host: 'x' }, { id: 'b', title: 'B', seconds: 20, kind: 'News', host: 'x' }];
  const list = new PodcastAudioStreamSortableList(src);
  list.moveItem(0, 1);
  assert.deepEqual(src.map((s) => s.id), ['a', 'b']);
});

test('formatClock handles minutes, hours and bad input', () => {
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(75), '01:15');
  assert.equal(formatClock(3600), '1:00:00');
  assert.equal(formatClock(3725.9), '1:02:05');
  assert.equal(formatClock(-5), '00:00');
  assert.equal(formatClock(NaN), '00:00');
});

test('totalSeconds sums segments and does not change when reordering', () => {
  const list = new PodcastAudioStreamSortableList();
  assert.equal(list.totalSeconds(), 75 + 45 + 420 + 1500 + 60 + 480 + 90);
  const before = list.totalSeconds();
  list.moveItem(3, 0);
  assert.equal(list.totalSeconds(), before);
});

test('startOffsets follow the current order', () => {
  const list = new PodcastAudioStreamSortableList();
  assert.deepEqual(list.startOffsets().slice(0, 3), [{ id: 'cold-open', start: 0 }, { id: 'theme', start: 75 }, { id: 'news', start: 120 }]);
  list.moveItem(3, 0);
  const offsets = list.startOffsets();
  assert.equal(offsets[0].id, 'interview');
  assert.equal(offsets[1].start, 1500);
});

test('startOffsets is empty for an empty list', () => {
  assert.deepEqual(new PodcastAudioStreamSortableList([]).startOffsets(), []);
});

test('default order has no warnings', () => {
  assert.deepEqual(new PodcastAudioStreamSortableList().warnings(), []);
});

test('warnings flag an early ad, a misplaced outro and a late intro', () => {
  const list = new PodcastAudioStreamSortableList();
  list.moveItem(4, 0);
  assert.ok(list.warnings().some((w) => w.includes('Sponsor read starts before the 3:00 mark')));
  list.reset();
  list.moveItem(6, 0);
  assert.ok(list.warnings().some((w) => w.includes('Outro and next week is not the last segment')));
  list.reset();
  list.moveItem(0, 5);
  assert.ok(list.warnings().some((w) => w.includes('Cold open teaser sits after the show has started')));
});

test('restore applies a string, ignores unknown ids and keeps missing ones at the end', () => {
  const list = new PodcastAudioStreamSortableList();
  const order = list.restore('outro, ghost ,news');
  assert.deepEqual(order.slice(0, 2), ['outro', 'news']);
  assert.equal(order.length, 7);
  assert.deepEqual([...order].sort(), [...IDS].sort());
});

test('restore accepts an array and tolerates empty or null input', () => {
  const list = new PodcastAudioStreamSortableList();
  list.restore(['news', 'news', 'theme']);
  assert.deepEqual(list.getOrder().slice(0, 2), ['news', 'theme']);
  const kept = list.getOrder();
  list.restore('');
  list.restore(null);
  assert.deepEqual(list.getOrder(), kept);
});

test('snapshot keeps the order in memory and restores it', () => {
  const list = new PodcastAudioStreamSortableList();
  assert.equal(list.restoreSnapshot(), false);
  list.moveItem(0, 3);
  const saved = list.saveSnapshot();
  list.moveItem(5, 0);
  assert.notDeepEqual(list.getOrder(), saved);
  assert.equal(list.restoreSnapshot(), true);
  assert.deepEqual(list.getOrder(), saved);
});

test('snapshot is a copy and cannot be changed from outside', () => {
  const list = new PodcastAudioStreamSortableList();
  const saved = list.saveSnapshot();
  saved.reverse();
  list.moveItem(0, 1);
  list.restoreSnapshot();
  assert.deepEqual(list.getOrder(), IDS);
});

test('reset returns to the default order', () => {
  const list = new PodcastAudioStreamSortableList();
  list.moveItem(0, 6);
  list.reset();
  assert.deepEqual(list.getOrder(), IDS);
});

test('subscribe reports moves, restores and resets, and can unsubscribe', () => {
  const list = new PodcastAudioStreamSortableList();
  const events = [];
  const off = list.subscribe((e) => events.push(e.type));
  list.moveItem(0, 1);
  list.moveItem(1, 1);
  list.restore('news');
  list.reset();
  off();
  list.moveItem(0, 1);
  assert.deepEqual(events, ['move', 'restore', 'reset']);
});

test('dropIndex follows upper and lower half and rejects bad indexes', () => {
  const list = new PodcastAudioStreamSortableList();
  assert.equal(list.dropIndex(0, 3, false), 2);
  assert.equal(list.dropIndex(0, 3, true), 3);
  assert.equal(list.dropIndex(5, 1, false), 1);
  assert.equal(list.dropIndex(5, 1, true), 2);
  assert.equal(list.dropIndex(6, 6, true), 6);
  assert.equal(list.dropIndex(-1, 2, true), -1);
  assert.equal(list.dropIndex(2, 9, true), -1);
});

test('describeMove reads out the new slot', () => {
  const list = new PodcastAudioStreamSortableList();
  let text = '';
  list.subscribe((e) => { if (e.type === 'move') text = list.describeMove(e); });
  list.moveItem(2, 0);
  assert.equal(text, 'AI headlines of the week moved to slot 1 of 7');
});

test('bindDragAndKeyboard tolerates a missing container and returns a disposer', () => {
  const list = new PodcastAudioStreamSortableList();
  assert.equal(typeof list.bindDragAndKeyboard(null), 'function');
});

test('empty list is safe', () => {
  const list = new PodcastAudioStreamSortableList([]);
  assert.equal(list.size, 0);
  assert.equal(list.moveItem(0, 0), false);
  assert.equal(list.totalSeconds(), 0);
  assert.deepEqual(list.warnings(), []);
  assert.equal(list.serialize(), '');
});
