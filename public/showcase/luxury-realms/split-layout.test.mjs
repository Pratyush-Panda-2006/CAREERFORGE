import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAYOUT_KEY, LuxuryRealmsSplitPane, pointerToPercent, RESIDENCES, snapToNearest } from './split-layout.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value))
  };
}

// Divider stand-in: attributes plus real event dispatch, 14px wide like the CSS.
function fakeHandle() {
  const handle = new EventTarget();
  handle.attrs = {};
  handle.setAttribute = (name, value) => { handle.attrs[name] = String(value); };
  handle.getBoundingClientRect = () => ({ width: 14, height: 14 });
  return handle;
}

// Dock stand-in with two panes, a class list and a fixed 1014 x 600 box.
function fakeDock() {
  const classes = new Set();
  const props = {};
  const panes = [{ dataset: { pane: 'first' }, inert: false }, { dataset: { pane: 'second' }, inert: false }];
  return {
    panes,
    classes,
    props,
    dataset: {},
    style: { setProperty: (name, value) => { props[name] = value; } },
    classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name) },
    querySelectorAll: () => panes,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1014, height: 600 })
  };
}

function event(type, extra = {}) {
  return Object.assign(new Event(type, { cancelable: true }), { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
}

const split = (options = {}) => new LuxuryRealmsSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to the limits and ignores junk', () => {
  const pane = split();
  assert.equal(pane.setRatio(3), 15);
  assert.equal(pane.setRatio(99), 85);
  assert.equal(pane.setRatio(41.236), 41.24);
  assert.equal(pane.setRatio('wide'), 41.24);
  assert.equal(pane.setRatio(Infinity), 41.24);
});

test('snapping settles on the golden ratio and quarters only when close', () => {
  assert.equal(snapToNearest(60), 61.8);
  assert.equal(snapToNearest(40), 38.2);
  assert.equal(snapToNearest(56), 56);
  assert.equal(snapToNearest(49.9), 50);
  assert.equal(split().setRatio(73, { snap: true }), 75);
  assert.equal(split().setRatio(73), 73);
});

test('pointerToPercent reads the right axis and centres the divider on the pointer', () => {
  const rect = { left: 100, top: 40, width: 414, height: 214 };
  assert.equal(pointerToPercent(307, 0, rect, 'horizontal', 14), 50);
  assert.equal(pointerToPercent(0, 147, rect, 'vertical', 14), 50);
  assert.equal(pointerToPercent(200, 0, rect, 'horizontal'), (100 / 414) * 100);
  assert.equal(pointerToPercent(5, 5, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('keyboard steps, limits and Enter folding follow the window splitter pattern', () => {
  const pane = split();
  pane.handleKey('ArrowRight');
  assert.equal(pane.ratio, 55);
  pane.handleKey('ArrowUp', { shift: true });
  assert.equal(pane.ratio, 45);
  pane.handleKey('Home');
  assert.equal(pane.ratio, 15);
  pane.handleKey('End');
  assert.equal(pane.ratio, 85);
  assert.equal(pane.handleKey('Tab'), false);

  pane.handleKey('Enter');
  assert.equal(pane.folded, 'first');
  assert.equal(pane.visibleRatio, 0);
  pane.handleKey('Enter');
  assert.equal(pane.folded, null);
  assert.equal(pane.visibleRatio, 85);

  // An arrow key on a folded pane opens it at the nearest limit.
  pane.fold('first');
  pane.handleKey('ArrowRight');
  assert.equal(pane.folded, null);
  assert.equal(pane.ratio, 15);
  pane.fold('second');
  pane.handleKey('ArrowLeft');
  assert.equal(pane.ratio, 85);
});

test('fold toggles and keeps the old split underneath', () => {
  const pane = split({ ratio: 38.2 });
  assert.equal(pane.fold('second'), 'second');
  assert.equal(pane.visibleRatio, 100);
  assert.equal(pane.fold('first'), 'first');
  assert.equal(pane.fold('first'), null);
  assert.equal(pane.visibleRatio, 38.2);
  assert.equal(pane.fold('sideways'), null);
});

test('stacked mode forces vertical without losing the chosen orientation', () => {
  const pane = split();
  assert.equal(pane.toggleOrientation(), 'vertical');
  assert.equal(pane.toggleOrientation(), 'horizontal');
  pane.setStacked(true);
  assert.equal(pane.layout, 'vertical');
  assert.equal(pane.orientation, 'horizontal');
  pane.setStacked(false);
  assert.equal(pane.layout, 'horizontal');
});

test('saveLayoutState and restoreLayoutState round trip, bad data is ignored', () => {
  const storage = memoryStorage();
  const pane = split({ storage });
  pane.setRatio(61.8);
  pane.toggleOrientation();
  pane.fold('second');
  assert.equal(pane.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(LAYOUT_KEY)), { ratio: 61.8, orientation: 'vertical', folded: 'second' });

  const copy = split({ storage });
  assert.equal(copy.restoreLayoutState(), true);
  assert.deepEqual([copy.ratio, copy.orientation, copy.folded], [61.8, 'vertical', 'second']);

  const junk = split({ storage: memoryStorage({ [LAYOUT_KEY]: '{"ratio":500,"orientation":"diagonal","folded":"both"}' }) });
  junk.restoreLayoutState();
  assert.deepEqual([junk.ratio, junk.orientation, junk.folded], [85, 'horizontal', null]);
  assert.equal(split({ storage: memoryStorage({ [LAYOUT_KEY]: '{oops' }) }).restoreLayoutState(), false);
  assert.equal(split({ storage: null }).saveLayoutState(), false);
  const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  assert.equal(split({ storage: full }).saveLayoutState(), false);
});

test('initDrag wires separator ARIA and keyboard resizing on the divider', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const pane = split({ storage, names: ['Gallery', 'Details'] }).initDrag(handle);
  assert.equal(handle.attrs.role, 'separator');
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuenow'], '50');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');

  const right = event('keydown', { key: 'ArrowRight', shiftKey: true });
  handle.dispatchEvent(right);
  assert.equal(right.defaultPrevented, true);
  assert.equal(handle.attrs['aria-valuenow'], '60');
  assert.equal(handle.attrs['aria-valuetext'], 'Gallery 60%, Details 40%');
  assert.equal(JSON.parse(storage.data.get(LAYOUT_KEY)).ratio, 60);

  const withCtrl = event('keydown', { key: 'ArrowRight', ctrlKey: true });
  handle.dispatchEvent(withCtrl);
  assert.equal(withCtrl.defaultPrevented, false);
  assert.equal(pane.ratio, 60);

  pane.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  handle.dispatchEvent(event('dblclick'));
  assert.equal(handle.attrs['aria-valuenow'], '50');
});

test('pointer drag snaps, Shift drags freely and Escape cancels', () => {
  const storage = memoryStorage();
  const dock = fakeDock();
  const handle = fakeHandle();
  const pane = new LuxuryRealmsSplitPane(dock, { storage }).initDrag(handle);

  handle.dispatchEvent(event('pointerdown', { button: 0, pointerId: 1 }));
  assert.equal(dock.classes.has('is-dragging'), true);
  // 1014px dock minus 14px divider: x = 7 + 0.6 * 1000 lands on 60%, which snaps to 61.8.
  handle.dispatchEvent(event('pointermove', { clientX: 607, clientY: 10 }));
  assert.equal(pane.ratio, 61.8);
  assert.equal(dock.props['--ratio'], '61.8');
  handle.dispatchEvent(event('pointermove', { clientX: 607, clientY: 10, shiftKey: true }));
  assert.equal(pane.ratio, 60);
  handle.dispatchEvent(event('pointerup'));
  assert.equal(dock.classes.has('is-dragging'), false);
  assert.equal(JSON.parse(storage.data.get(LAYOUT_KEY)).ratio, 60);

  handle.dispatchEvent(event('pointerdown', { button: 0, pointerId: 2 }));
  handle.dispatchEvent(event('pointermove', { clientX: 257, clientY: 10 }));
  assert.equal(pane.ratio, 25);
  handle.dispatchEvent(event('keydown', { key: 'Escape' }));
  assert.equal(pane.ratio, 60);
  assert.equal(pane.isDragging, false);
  handle.dispatchEvent(event('pointermove', { clientX: 257, clientY: 10 }));
  assert.equal(pane.ratio, 60);

  // A right click never starts a drag.
  handle.dispatchEvent(event('pointerdown', { button: 2 }));
  assert.equal(pane.isDragging, false);
});

test('folding marks the hidden pane inert so focus cannot land in it', () => {
  const dock = fakeDock();
  const pane = new LuxuryRealmsSplitPane(dock, { storage: null });
  pane.fold('first');
  assert.deepEqual(dock.panes.map((p) => p.inert), [true, false]);
  assert.equal(dock.dataset.folded, 'first');
  assert.equal(dock.props['--ratio'], '0');
  pane.fold('second');
  assert.deepEqual(dock.panes.map((p) => p.inert), [false, true]);
  pane.fold('second');
  assert.deepEqual(dock.panes.map((p) => p.inert), [false, false]);
});

test('every residence has rooms with a drawn scene', () => {
  const scenes = new Set(['lagoon', 'pool', 'suite', 'terrace', 'beach', 'cellar', 'helipad', 'dining']);
  for (const residence of RESIDENCES) {
    assert.ok(residence.rooms.length >= 2, residence.id);
    for (const room of residence.rooms) assert.ok(scenes.has(room.scene), `${residence.id}: ${room.scene}`);
  }
});
