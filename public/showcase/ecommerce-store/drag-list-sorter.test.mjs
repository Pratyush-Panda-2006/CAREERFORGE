import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EcommerceStoreSortableList } from './drag-list-sorter.js';

const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), data };
};

test('starts in the default shelf order', () => {
  const list = new EcommerceStoreSortableList();
  assert.deepEqual(list.getOrder(), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
  assert.equal(list.size, 6);
  assert.equal(list.serialize(), 'p1,p2,p3,p4,p5,p6');
});

test('moveItem moves forward and backward', () => {
  const list = new EcommerceStoreSortableList();
  assert.equal(list.moveItem(0, 2), true);
  assert.deepEqual(list.getOrder(), ['p2', 'p3', 'p1', 'p4', 'p5', 'p6']);
  assert.equal(list.moveItem(5, 0), true);
  assert.deepEqual(list.getOrder(), ['p6', 'p2', 'p3', 'p1', 'p4', 'p5']);
});

test('moveItem rejects out of range, fractional and identical indexes', () => {
  const list = new EcommerceStoreSortableList();
  for (const [a, b] of [[-1, 2], [0, 6], [6, 0], [1.5, 2], [2, NaN], [3, 3], ['1', 2]]) {
    assert.equal(list.moveItem(a, b), false, `${a} -> ${b}`);
  }
  assert.equal(list.serialize(), 'p1,p2,p3,p4,p5,p6');
});

test('moves never lose or duplicate items', () => {
  const list = new EcommerceStoreSortableList();
  for (let i = 0; i < 40; i += 1) list.moveItem((i * 7) % 6, (i * 5 + 1) % 6);
  assert.deepEqual([...list.getOrder()].sort(), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
});

test('moveById clamps at both ends', () => {
  const list = new EcommerceStoreSortableList();
  assert.equal(list.moveById('p1', -1), false);
  assert.equal(list.moveById('p6', 1), false);
  assert.equal(list.moveById('p3', -1), true);
  assert.deepEqual(list.getOrder().slice(0, 3), ['p1', 'p3', 'p2']);
  assert.equal(list.moveById('p2', 99), true);
  assert.equal(list.getOrder().at(-1), 'p2');
  assert.equal(list.moveById('nope', 1), false);
});

test('getOrder returns a copy', () => {
  const list = new EcommerceStoreSortableList();
  list.getOrder().reverse();
  list.getItems()[0].name = 'changed';
  assert.equal(list.getOrder()[0], 'p1');
  assert.equal(list.items[0].name, 'CyberDeck Pro Mechanical');
});

test('does not mutate the array passed in', () => {
  const source = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  const list = new EcommerceStoreSortableList(source);
  list.moveItem(0, 1);
  assert.deepEqual(source.map((i) => i.id), ['a', 'b']);
});

test('works with empty and single item lists', () => {
  const empty = new EcommerceStoreSortableList([]);
  assert.equal(empty.moveItem(0, 0), false);
  assert.equal(empty.serialize(), '');
  const one = new EcommerceStoreSortableList([{ id: 'x', name: 'X' }]);
  assert.equal(one.moveItem(0, 0), false);
  assert.equal(one.moveById('x', 1), false);
});

test('restore applies a saved order, ignores unknown ids and keeps missing ones', () => {
  const list = new EcommerceStoreSortableList();
  list.restore('p3,zzz,p1,p3');
  assert.deepEqual(list.getOrder(), ['p3', 'p1', 'p2', 'p4', 'p5', 'p6']);
  list.restore(['p6', 'p5']);
  assert.deepEqual(list.getOrder().slice(0, 2), ['p6', 'p5']);
  list.restore('');
  assert.equal(list.size, 6);
});

test('order is saved and loaded through storage', () => {
  const storage = memory();
  const a = new EcommerceStoreSortableList(undefined, { storage });
  a.moveItem(0, 3);
  const b = new EcommerceStoreSortableList(undefined, { storage });
  assert.equal(b.load(), true);
  assert.equal(b.serialize(), a.serialize());
});

test('load without saved data, without storage or with failing storage is safe', () => {
  assert.equal(new EcommerceStoreSortableList(undefined, { storage: memory() }).load(), false);
  assert.equal(new EcommerceStoreSortableList().load(), false);
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const list = new EcommerceStoreSortableList(undefined, { storage: broken });
  assert.equal(list.load(), false);
  assert.equal(list.moveItem(0, 1), true);
});

test('reset restores the default order and saves it', () => {
  const storage = memory();
  const list = new EcommerceStoreSortableList(undefined, { storage });
  list.moveItem(0, 5);
  list.reset();
  assert.equal(list.serialize(), 'p1,p2,p3,p4,p5,p6');
  assert.equal(storage.data.get('nexus-store-shelf-order'), 'p1,p2,p3,p4,p5,p6');
});

test('subscribe reports moves and unsubscribe stops it', () => {
  const list = new EcommerceStoreSortableList();
  const events = [];
  const off = list.subscribe((e) => events.push(e));
  list.moveItem(1, 0);
  assert.equal(events.length, 1);
  assert.deepEqual([events[0].type, events[0].from, events[0].to, events[0].item.id], ['move', 1, 0, 'p2']);
  off();
  list.moveItem(0, 1);
  assert.equal(events.length, 1);
});

test('dropIndex handles dropping above and below rows in both directions', () => {
  const list = new EcommerceStoreSortableList();
  assert.equal(list.dropIndex(0, 3, false), 2);
  assert.equal(list.dropIndex(0, 3, true), 3);
  assert.equal(list.dropIndex(4, 1, false), 1);
  assert.equal(list.dropIndex(4, 1, true), 2);
  assert.equal(list.dropIndex(2, 2, true), 2);
  assert.equal(list.dropIndex(2, 2, false), 2);
  assert.equal(list.dropIndex(0, 9, false), -1);
});

test('describeMove names the item and its new position', () => {
  const list = new EcommerceStoreSortableList();
  let text = '';
  list.subscribe((e) => { text = list.describeMove(e); });
  list.moveItem(0, 2);
  assert.equal(text, 'CyberDeck Pro Mechanical moved to position 3 of 6');
});

// Minimal fake container to exercise bindDragAndKeyboard without a browser.
function fakeContainer(list) {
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
  const list = new EcommerceStoreSortableList();
  const box = fakeContainer(list);
  const said = [];
  list.bindDragAndKeyboard(box, { onAnnounce: (m) => said.push(m) });
  assert.equal(box.key('p2', 'ArrowUp'), true);
  assert.deepEqual(list.getOrder().slice(0, 2), ['p2', 'p1']);
  assert.equal(box.key('p2', 'ArrowDown', false), false);
  assert.deepEqual(list.getOrder().slice(0, 2), ['p2', 'p1']);
  box.key('p2', 'ArrowUp');
  assert.match(said.at(-1), /already first/);
  box.key('p2', 'End');
  assert.equal(list.getOrder().at(-1), 'p2');
  box.key('p2', 'Home');
  assert.equal(list.getOrder()[0], 'p2');
  assert.equal(box.key('p2', 'x'), false);
});

test('dragging a row onto the lower half of another row drops after it', () => {
  const list = new EcommerceStoreSortableList();
  const box = fakeContainer(list);
  list.bindDragAndKeyboard(box);
  box.drag('p1', 'p3', 80);
  assert.deepEqual(list.getOrder().slice(0, 3), ['p2', 'p3', 'p1']);
  box.drag('p6', 'p2', 10);
  assert.deepEqual(list.getOrder().slice(0, 2), ['p6', 'p2']);
});

test('the unbind function removes the listeners', () => {
  const list = new EcommerceStoreSortableList();
  const box = fakeContainer(list);
  const off = list.bindDragAndKeyboard(box);
  assert.ok(box.handlers.keydown);
  off();
  assert.equal(box.handlers.keydown, undefined);
  assert.equal(list.bindDragAndKeyboard(null)(), undefined);
});
