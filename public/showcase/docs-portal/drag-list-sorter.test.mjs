import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DocsPortalSortableList } from './drag-list-sorter.js';

const DEFAULT = 'intro,auth,agents,dispatch,webhooks,limits';

test('starts in the published sidebar order', () => {
  const list = new DocsPortalSortableList();
  assert.deepEqual(list.getOrder(), ['intro', 'auth', 'agents', 'dispatch', 'webhooks', 'limits']);
  assert.equal(list.size, 6);
  assert.equal(list.serialize(), DEFAULT);
  assert.equal(list.isDefaultOrder(), true);
});

test('moveItem moves forward and backward', () => {
  const list = new DocsPortalSortableList();
  assert.equal(list.moveItem(0, 2), true);
  assert.deepEqual(list.getOrder(), ['auth', 'agents', 'intro', 'dispatch', 'webhooks', 'limits']);
  assert.equal(list.moveItem(5, 0), true);
  assert.deepEqual(list.getOrder(), ['limits', 'auth', 'agents', 'intro', 'dispatch', 'webhooks']);
  assert.equal(list.isDefaultOrder(), false);
});

test('moveItem rejects out of range, fractional and identical indexes', () => {
  const list = new DocsPortalSortableList();
  for (const [a, b] of [[-1, 2], [0, 6], [6, 0], [1.5, 2], [2, NaN], [3, 3], ['1', 2], [undefined, 1]]) {
    assert.equal(list.moveItem(a, b), false, `${a} -> ${b}`);
  }
  assert.equal(list.serialize(), DEFAULT);
});

test('moves never lose or duplicate pages', () => {
  const list = new DocsPortalSortableList();
  for (let i = 0; i < 50; i += 1) list.moveItem((i * 7) % 6, (i * 5 + 1) % 6);
  assert.deepEqual([...list.getOrder()].sort(), [...DEFAULT.split(',')].sort());
});

test('moveById clamps at both ends', () => {
  const list = new DocsPortalSortableList();
  assert.equal(list.moveById('intro', -1), false);
  assert.equal(list.moveById('limits', 1), false);
  assert.equal(list.moveById('agents', -1), true);
  assert.deepEqual(list.getOrder().slice(0, 3), ['intro', 'agents', 'auth']);
  assert.equal(list.moveById('auth', 99), true);
  assert.equal(list.getOrder().at(-1), 'auth');
  assert.equal(list.moveById('missing', 1), false);
});

test('getOrder and getItems return copies', () => {
  const list = new DocsPortalSortableList();
  list.getOrder().reverse();
  list.getItems()[0].title = 'changed';
  assert.equal(list.getOrder()[0], 'intro');
  assert.equal(list.items[0].title, 'Introduction');
});

test('does not mutate the array passed in', () => {
  const source = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }];
  const list = new DocsPortalSortableList(source);
  list.moveItem(0, 1);
  assert.deepEqual(source.map((i) => i.id), ['a', 'b']);
});

test('works with empty and single item lists', () => {
  const empty = new DocsPortalSortableList([]);
  assert.equal(empty.moveItem(0, 0), false);
  assert.equal(empty.serialize(), '');
  assert.equal(empty.isDefaultOrder(), true);
  const one = new DocsPortalSortableList([{ id: 'x', title: 'X' }]);
  assert.equal(one.moveItem(0, 0), false);
  assert.equal(one.moveById('x', 1), false);
});

test('restore applies an order, ignores unknown ids and keeps missing ones', () => {
  const list = new DocsPortalSortableList();
  list.restore('agents,zzz,intro,agents');
  assert.deepEqual(list.getOrder(), ['agents', 'intro', 'auth', 'dispatch', 'webhooks', 'limits']);
  list.restore(['limits', 'webhooks']);
  assert.deepEqual(list.getOrder().slice(0, 2), ['limits', 'webhooks']);
  list.restore('');
  assert.equal(list.size, 6);
  list.restore(null);
  assert.equal(list.size, 6);
});

test('reset restores the default order and notifies', () => {
  const list = new DocsPortalSortableList();
  const types = [];
  list.subscribe((e) => types.push(e.type));
  list.moveItem(0, 5);
  list.reset();
  assert.equal(list.serialize(), DEFAULT);
  assert.deepEqual(types, ['move', 'reset']);
});

test('state stays in memory only: a new instance starts from the default', () => {
  const a = new DocsPortalSortableList();
  a.moveItem(0, 3);
  assert.equal(new DocsPortalSortableList().serialize(), DEFAULT);
});

test('subscribe reports moves and unsubscribe stops it', () => {
  const list = new DocsPortalSortableList();
  const events = [];
  const off = list.subscribe((e) => events.push(e));
  list.moveItem(1, 0);
  assert.equal(events.length, 1);
  assert.deepEqual([events[0].type, events[0].from, events[0].to, events[0].item.id], ['move', 1, 0, 'auth']);
  off();
  list.moveItem(0, 1);
  assert.equal(events.length, 1);
});

test('a rejected move emits nothing', () => {
  const list = new DocsPortalSortableList();
  let count = 0;
  list.subscribe(() => { count += 1; });
  list.moveItem(2, 2);
  list.moveItem(-1, 0);
  assert.equal(count, 0);
});

test('dropIndex handles dropping above and below rows in both directions', () => {
  const list = new DocsPortalSortableList();
  assert.equal(list.dropIndex(0, 3, false), 2);
  assert.equal(list.dropIndex(0, 3, true), 3);
  assert.equal(list.dropIndex(4, 1, false), 1);
  assert.equal(list.dropIndex(4, 1, true), 2);
  assert.equal(list.dropIndex(2, 2, true), 2);
  assert.equal(list.dropIndex(2, 2, false), 2);
  assert.equal(list.dropIndex(0, 9, false), -1);
  assert.equal(list.dropIndex(-1, 2, false), -1);
});

test('describeMove names the page and its new position', () => {
  const list = new DocsPortalSortableList();
  let text = '';
  list.subscribe((e) => { text = list.describeMove(e); });
  list.moveItem(0, 2);
  assert.equal(text, 'Introduction moved to position 3 of 6 in the sidebar');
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
  const list = new DocsPortalSortableList();
  const box = fakeContainer();
  const said = [];
  list.bindDragAndKeyboard(box, { onAnnounce: (m) => said.push(m) });
  assert.equal(box.key('auth', 'ArrowUp'), true);
  assert.deepEqual(list.getOrder().slice(0, 2), ['auth', 'intro']);
  assert.match(said.at(-1), /Authentication moved to position 1 of 6/);
  assert.equal(box.key('auth', 'ArrowDown', false), false);
  assert.deepEqual(list.getOrder().slice(0, 2), ['auth', 'intro']);
  box.key('auth', 'ArrowUp');
  assert.match(said.at(-1), /already first/);
  box.key('auth', 'End');
  assert.equal(list.getOrder().at(-1), 'auth');
  box.key('auth', 'ArrowDown');
  assert.match(said.at(-1), /already last/);
  box.key('auth', 'Home');
  assert.equal(list.getOrder()[0], 'auth');
  assert.equal(box.key('auth', 'x'), false);
});

test('onChange receives the id of the moved page', () => {
  const list = new DocsPortalSortableList();
  const box = fakeContainer();
  const changed = [];
  list.bindDragAndKeyboard(box, { onChange: (id) => changed.push(id) });
  box.key('agents', 'ArrowUp');
  assert.deepEqual(changed, ['agents']);
});

test('dragging a row onto the lower half of another row drops after it', () => {
  const list = new DocsPortalSortableList();
  const box = fakeContainer();
  list.bindDragAndKeyboard(box);
  box.drag('intro', 'agents', 80);
  assert.deepEqual(list.getOrder().slice(0, 3), ['auth', 'agents', 'intro']);
  box.drag('limits', 'auth', 10);
  assert.deepEqual(list.getOrder().slice(0, 2), ['limits', 'auth']);
  assert.equal(list.drag, null);
});

test('dropping a row on itself changes nothing', () => {
  const list = new DocsPortalSortableList();
  const box = fakeContainer();
  list.bindDragAndKeyboard(box);
  box.drag('agents', 'agents', 80);
  assert.equal(list.serialize(), DEFAULT);
});

test('the unbind function removes the listeners', () => {
  const list = new DocsPortalSortableList();
  const box = fakeContainer();
  const off = list.bindDragAndKeyboard(box);
  assert.ok(box.handlers.keydown);
  off();
  assert.equal(box.handlers.keydown, undefined);
  assert.equal(list.bindDragAndKeyboard(null)(), undefined);
});
