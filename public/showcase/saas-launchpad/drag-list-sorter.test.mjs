import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SaasLaunchpadSortableList } from './drag-list-sorter.js';

const IDS = ['dns', 'billing', 'onboard', 'status', 'seed', 'announce'];
const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), data };
};

test('starts in the default launch order', () => {
  const list = new SaasLaunchpadSortableList();
  assert.deepEqual(list.getOrder(), IDS);
  assert.equal(list.size, 6);
  assert.equal(list.serialize(), IDS.join(' > '));
});

test('moveItem moves forward and backward', () => {
  const list = new SaasLaunchpadSortableList();
  assert.equal(list.moveItem(0, 2), true);
  assert.deepEqual(list.getOrder(), ['billing', 'onboard', 'dns', 'status', 'seed', 'announce']);
  assert.equal(list.moveItem(5, 0), true);
  assert.deepEqual(list.getOrder(), ['announce', 'billing', 'onboard', 'dns', 'status', 'seed']);
});

test('moveItem rejects out of range, fractional and identical indexes', () => {
  const list = new SaasLaunchpadSortableList();
  for (const [a, b] of [[-1, 2], [0, 6], [6, 0], [1.5, 2], [2, NaN], [3, 3], ['1', 2], [undefined, 1]]) {
    assert.equal(list.moveItem(a, b), false, `${a} -> ${b}`);
  }
  assert.deepEqual(list.getOrder(), IDS);
});

test('moves never lose or duplicate steps', () => {
  const list = new SaasLaunchpadSortableList();
  for (let i = 0; i < 60; i += 1) list.moveItem((i * 7) % 6, (i * 5 + 1) % 6);
  assert.deepEqual([...list.getOrder()].sort(), [...IDS].sort());
});

test('moveById clamps at both ends and ignores unknown ids', () => {
  const list = new SaasLaunchpadSortableList();
  assert.equal(list.moveById('dns', -1), false);
  assert.equal(list.moveById('announce', 1), false);
  assert.equal(list.moveById('onboard', -1), true);
  assert.deepEqual(list.getOrder().slice(0, 3), ['dns', 'onboard', 'billing']);
  assert.equal(list.moveById('billing', 99), true);
  assert.equal(list.getOrder().at(-1), 'billing');
  assert.equal(list.moveById('nope', 1), false);
});

test('getOrder and getItems return copies', () => {
  const list = new SaasLaunchpadSortableList();
  list.getOrder().reverse();
  list.getItems()[0].name = 'changed';
  assert.equal(list.getOrder()[0], 'dns');
  assert.equal(list.items[0].name, 'Point custom domain and TLS');
});

test('does not mutate the array passed in', () => {
  const source = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  const list = new SaasLaunchpadSortableList(source);
  list.moveItem(0, 1);
  assert.deepEqual(source.map((i) => i.id), ['a', 'b']);
});

test('works with empty and single step lists', () => {
  const empty = new SaasLaunchpadSortableList([]);
  assert.equal(empty.moveItem(0, 0), false);
  assert.equal(empty.serialize(), '');
  const one = new SaasLaunchpadSortableList([{ id: 'x', name: 'X' }]);
  assert.equal(one.moveItem(0, 0), false);
  assert.equal(one.moveById('x', 1), false);
});

test('restore applies a saved order, ignores unknown ids and keeps missing ones', () => {
  const list = new SaasLaunchpadSortableList();
  list.restore('onboard > zzz > dns > onboard');
  assert.deepEqual(list.getOrder(), ['onboard', 'dns', 'billing', 'status', 'seed', 'announce']);
  list.restore(['announce', 'seed']);
  assert.deepEqual(list.getOrder().slice(0, 2), ['announce', 'seed']);
  list.restore('');
  assert.equal(list.size, 6);
  list.restore('status,dns');
  assert.deepEqual(list.getOrder().slice(0, 2), ['status', 'dns']);
});

test('order is saved and loaded through storage', () => {
  const storage = memory();
  const a = new SaasLaunchpadSortableList(undefined, { storage });
  a.moveItem(0, 3);
  const b = new SaasLaunchpadSortableList(undefined, { storage });
  assert.equal(b.load(), true);
  assert.equal(b.serialize(), a.serialize());
});

test('load without saved data, without storage or with failing storage is safe', () => {
  assert.equal(new SaasLaunchpadSortableList(undefined, { storage: memory() }).load(), false);
  assert.equal(new SaasLaunchpadSortableList().load(), false);
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const list = new SaasLaunchpadSortableList(undefined, { storage: broken });
  assert.equal(list.load(), false);
  assert.equal(list.moveItem(0, 1), true);
});

test('reset restores the default order and saves it', () => {
  const storage = memory();
  const list = new SaasLaunchpadSortableList(undefined, { storage });
  list.moveItem(0, 5);
  list.reset();
  assert.deepEqual(list.getOrder(), IDS);
  assert.equal(storage.data.get('saas-launchpad-launch-checklist-order'), IDS.join(' > '));
});

test('subscribe reports moves and unsubscribe stops it', () => {
  const list = new SaasLaunchpadSortableList();
  const events = [];
  const off = list.subscribe((e) => events.push(e));
  list.moveItem(1, 0);
  assert.equal(events.length, 1);
  assert.deepEqual([events[0].type, events[0].from, events[0].to, events[0].item.id], ['move', 1, 0, 'billing']);
  off();
  list.moveItem(0, 1);
  assert.equal(events.length, 1);
});

test('no event is emitted for a rejected move', () => {
  const list = new SaasLaunchpadSortableList();
  let count = 0;
  list.subscribe(() => { count += 1; });
  list.moveItem(2, 2);
  list.moveItem(-1, 0);
  assert.equal(count, 0);
});

test('dropIndex handles dropping above and below rows in both directions', () => {
  const list = new SaasLaunchpadSortableList();
  assert.equal(list.dropIndex(0, 3, false), 2);
  assert.equal(list.dropIndex(0, 3, true), 3);
  assert.equal(list.dropIndex(4, 1, false), 1);
  assert.equal(list.dropIndex(4, 1, true), 2);
  assert.equal(list.dropIndex(2, 2, true), 2);
  assert.equal(list.dropIndex(2, 2, false), 2);
  assert.equal(list.dropIndex(0, 9, false), -1);
  assert.equal(list.dropIndex(5, 5, true), 5);
});

test('describeMove names the step and its new position', () => {
  const list = new SaasLaunchpadSortableList();
  let text = '';
  list.subscribe((e) => { text = list.describeMove(e); });
  list.moveItem(0, 2);
  assert.equal(text, 'Point custom domain and TLS: now step 3 of 6');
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
  const list = new SaasLaunchpadSortableList();
  const box = fakeContainer();
  const said = [];
  list.bindDragAndKeyboard(box, { onAnnounce: (m) => said.push(m) });
  assert.equal(box.key('billing', 'ArrowUp'), true);
  assert.deepEqual(list.getOrder().slice(0, 2), ['billing', 'dns']);
  assert.match(said.at(-1), /step 1 of 6/);
  assert.equal(box.key('billing', 'ArrowDown', false), false);
  assert.deepEqual(list.getOrder().slice(0, 2), ['billing', 'dns']);
  box.key('billing', 'ArrowUp');
  assert.match(said.at(-1), /already the first step/);
  box.key('billing', 'End');
  assert.equal(list.getOrder().at(-1), 'billing');
  box.key('billing', 'ArrowDown');
  assert.match(said.at(-1), /already the last step/);
  box.key('billing', 'Home');
  assert.equal(list.getOrder()[0], 'billing');
  assert.equal(box.key('billing', 'x'), false);
});

test('dragging a row onto the lower half of another row drops after it', () => {
  const list = new SaasLaunchpadSortableList();
  const box = fakeContainer();
  list.bindDragAndKeyboard(box);
  box.drag('dns', 'onboard', 80);
  assert.deepEqual(list.getOrder().slice(0, 3), ['billing', 'onboard', 'dns']);
  box.drag('announce', 'billing', 10);
  assert.deepEqual(list.getOrder().slice(0, 2), ['announce', 'billing']);
});

test('dropping on the dragged row itself changes nothing', () => {
  const list = new SaasLaunchpadSortableList();
  const box = fakeContainer();
  list.bindDragAndKeyboard(box);
  box.drag('status', 'status', 80);
  assert.deepEqual(list.getOrder(), IDS);
});

test('the unbind function removes the listeners', () => {
  const list = new SaasLaunchpadSortableList();
  const box = fakeContainer();
  const off = list.bindDragAndKeyboard(box);
  assert.ok(box.handlers.keydown);
  off();
  assert.equal(box.handlers.keydown, undefined);
  assert.equal(list.bindDragAndKeyboard(null)(), undefined);
});
