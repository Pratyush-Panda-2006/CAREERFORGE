import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeveloperPortfolioSortableList } from './drag-list-sorter.js';

const DEFAULT = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];

test('starts in the default pinned order', () => {
  const list = new DeveloperPortfolioSortableList();
  assert.deepEqual(list.getOrder(), DEFAULT);
  assert.equal(list.size, 6);
  assert.equal(list.serialize(), 'r1 > r2 > r3 > r4 > r5 > r6');
  assert.equal(list.isDefaultOrder(), true);
});

test('moveItem moves forward and backward', () => {
  const list = new DeveloperPortfolioSortableList();
  assert.equal(list.moveItem(0, 2), true);
  assert.deepEqual(list.getOrder(), ['r2', 'r3', 'r1', 'r4', 'r5', 'r6']);
  assert.equal(list.moveItem(5, 0), true);
  assert.deepEqual(list.getOrder(), ['r6', 'r2', 'r3', 'r1', 'r4', 'r5']);
  assert.equal(list.isDefaultOrder(), false);
});

test('moveItem rejects out of range, fractional, non-numeric and identical indexes', () => {
  const list = new DeveloperPortfolioSortableList();
  for (const [a, b] of [[-1, 2], [0, 6], [6, 0], [1.5, 2], [2, NaN], [3, 3], ['1', 2], [undefined, 1]]) {
    assert.equal(list.moveItem(a, b), false, `${a} -> ${b}`);
  }
  assert.deepEqual(list.getOrder(), DEFAULT);
});

test('moves never lose or duplicate items and are deterministic', () => {
  const run = () => {
    const list = new DeveloperPortfolioSortableList();
    for (let i = 0; i < 40; i += 1) list.moveItem((i * 7) % 6, (i * 5 + 1) % 6);
    return list.getOrder();
  };
  assert.deepEqual([...run()].sort(), DEFAULT);
  assert.deepEqual(run(), run());
});

test('moveById clamps at both ends and ignores unknown ids', () => {
  const list = new DeveloperPortfolioSortableList();
  assert.equal(list.moveById('r1', -1), false);
  assert.equal(list.moveById('r6', 1), false);
  assert.equal(list.moveById('r3', -1), true);
  assert.deepEqual(list.getOrder().slice(0, 3), ['r1', 'r3', 'r2']);
  assert.equal(list.moveById('r2', 99), true);
  assert.equal(list.getOrder().at(-1), 'r2');
  assert.equal(list.moveById('nope', 1), false);
});

test('getOrder and getItems return copies', () => {
  const list = new DeveloperPortfolioSortableList();
  list.getOrder().reverse();
  list.getItems()[0].name = 'changed';
  assert.equal(list.getOrder()[0], 'r1');
  assert.equal(list.items[0].name, 'tinyfs-kernel');
});

test('does not mutate the array passed in', () => {
  const source = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  const list = new DeveloperPortfolioSortableList(source);
  list.moveItem(0, 1);
  assert.deepEqual(source.map((i) => i.id), ['a', 'b']);
});

test('works with empty and single item lists', () => {
  const empty = new DeveloperPortfolioSortableList([]);
  assert.equal(empty.moveItem(0, 0), false);
  assert.equal(empty.serialize(), '');
  const one = new DeveloperPortfolioSortableList([{ id: 'x', name: 'X' }]);
  assert.equal(one.moveItem(0, 0), false);
  assert.equal(one.moveById('x', 1), false);
});

test('restore applies an order, ignores unknown ids and keeps missing ones', () => {
  const list = new DeveloperPortfolioSortableList();
  list.restore('r3, zzz, r1, r3');
  assert.deepEqual(list.getOrder(), ['r3', 'r1', 'r2', 'r4', 'r5', 'r6']);
  list.restore(['r6', 'r5']);
  assert.deepEqual(list.getOrder().slice(0, 2), ['r6', 'r5']);
  list.restore('r2 > r1');
  assert.deepEqual(list.getOrder().slice(0, 2), ['r2', 'r1']);
  list.restore('');
  assert.equal(list.size, 6);
});

test('reset restores the default order and notifies', () => {
  const list = new DeveloperPortfolioSortableList();
  const types = [];
  list.subscribe((e) => types.push(e.type));
  list.moveItem(0, 5);
  list.reset();
  assert.deepEqual(list.getOrder(), DEFAULT);
  assert.deepEqual(types, ['move', 'reset']);
});

test('subscribe reports moves and unsubscribe stops it', () => {
  const list = new DeveloperPortfolioSortableList();
  const events = [];
  const off = list.subscribe((e) => events.push(e));
  list.moveItem(1, 0);
  assert.equal(events.length, 1);
  assert.deepEqual([events[0].type, events[0].from, events[0].to, events[0].item.id], ['move', 1, 0, 'r2']);
  off();
  list.moveItem(0, 1);
  assert.equal(events.length, 1);
});

test('failed moves emit nothing', () => {
  const list = new DeveloperPortfolioSortableList();
  let count = 0;
  list.subscribe(() => { count += 1; });
  list.moveItem(2, 2);
  list.moveItem(-1, 2);
  assert.equal(count, 0);
});

test('dropIndex handles dropping above and below rows in both directions', () => {
  const list = new DeveloperPortfolioSortableList();
  assert.equal(list.dropIndex(0, 3, false), 2);
  assert.equal(list.dropIndex(0, 3, true), 3);
  assert.equal(list.dropIndex(4, 1, false), 1);
  assert.equal(list.dropIndex(4, 1, true), 2);
  assert.equal(list.dropIndex(2, 2, true), 2);
  assert.equal(list.dropIndex(2, 2, false), 2);
  assert.equal(list.dropIndex(0, 5, true), 5);
  assert.equal(list.dropIndex(0, 9, false), -1);
  assert.equal(list.dropIndex(-1, 2, false), -1);
});

test('describeMove names the repo and its new number', () => {
  const list = new DeveloperPortfolioSortableList();
  let text = '';
  list.subscribe((e) => { text = list.describeMove(e); });
  list.moveItem(0, 2);
  assert.equal(text, 'Pinned repo tinyfs-kernel is now number 3 of 6');
});

// Minimal fake container to exercise bindDragAndKeyboard without a browser.
function fakeContainer() {
  const handlers = {};
  const rowFor = (id) => ({ dataset: { id }, closest: (sel) => (sel === '[data-id]' ? rowFor(id) : null), classList: { add() {}, remove() {} }, getBoundingClientRect: () => ({ top: 0, height: 100 }) });
  const target = (id) => ({ closest: (sel) => (sel === '[data-id]' ? rowFor(id) : null) });
  return {
    handlers,
    addEventListener: (t, fn) => { handlers[t] = fn; },
    removeEventListener: (t) => { delete handlers[t]; },
    querySelectorAll: () => [],
    key(id, key, altKey = true) {
      let prevented = false;
      handlers.keydown({ target: target(id), key, altKey, preventDefault: () => { prevented = true; } });
      return prevented;
    },
    drag(fromId, overId, clientY) {
      handlers.dragstart({ target: target(fromId), dataTransfer: { setData() {} } });
      const ev = { target: target(overId), clientY, preventDefault() {} };
      handlers.dragover(ev);
      handlers.drop(ev);
      handlers.dragend({});
    }
  };
}

test('Alt+Arrow keys reorder, plain arrows and edges do not', () => {
  const list = new DeveloperPortfolioSortableList();
  const box = fakeContainer();
  const said = [];
  list.bindDragAndKeyboard(box, { onAnnounce: (m) => said.push(m) });
  assert.equal(box.key('r2', 'ArrowUp'), true);
  assert.deepEqual(list.getOrder().slice(0, 2), ['r2', 'r1']);
  assert.match(said.at(-1), /tinyfs|pagecache/);
  assert.equal(box.key('r2', 'ArrowDown', false), false);
  assert.deepEqual(list.getOrder().slice(0, 2), ['r2', 'r1']);
  box.key('r2', 'ArrowUp');
  assert.match(said.at(-1), /already pinned first/);
  box.key('r2', 'End');
  assert.equal(list.getOrder().at(-1), 'r2');
  box.key('r2', 'ArrowDown');
  assert.match(said.at(-1), /already pinned last/);
  box.key('r2', 'Home');
  assert.equal(list.getOrder()[0], 'r2');
  assert.equal(box.key('r2', 'x'), false);
});

test('dragging a row onto the lower half of another row drops after it', () => {
  const list = new DeveloperPortfolioSortableList();
  const box = fakeContainer();
  list.bindDragAndKeyboard(box);
  box.drag('r1', 'r3', 80);
  assert.deepEqual(list.getOrder().slice(0, 3), ['r2', 'r3', 'r1']);
  box.drag('r6', 'r2', 10);
  assert.deepEqual(list.getOrder().slice(0, 2), ['r6', 'r2']);
});

test('the unbind function removes the listeners', () => {
  const list = new DeveloperPortfolioSortableList();
  const box = fakeContainer();
  const off = list.bindDragAndKeyboard(box);
  assert.ok(box.handlers.keydown);
  off();
  assert.equal(box.handlers.keydown, undefined);
  assert.equal(list.bindDragAndKeyboard(null)(), undefined);
});
