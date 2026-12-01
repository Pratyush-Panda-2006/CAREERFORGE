import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  NonprofitImpactSplitPane, STORAGE_KEY, parsePlantingLog, pointerToRatio, snapToPoint, summarizePlantings
} from './split-layout.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value))
  };
}

// Enough of an element for initDrag: attributes plus real event dispatch.
function fakeHandle() {
  const handle = new EventTarget();
  handle.attrs = {};
  handle.setAttribute = (name, value) => { handle.attrs[name] = String(value); };
  return handle;
}

function keydown(key, extra = {}) {
  const event = new Event('keydown', { cancelable: true });
  return Object.assign(event, { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
}

const make = (options = {}) => new NonprofitImpactSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to the limits and ignores junk', () => {
  const split = make();
  assert.equal(split.setRatio(3), 20);
  assert.equal(split.setRatio(99), 80);
  assert.equal(split.setRatio(37.456), 37.46);
  assert.equal(split.setRatio('abc'), 37.46);
  assert.equal(split.setRatio(null), 37.46);
});

test('snapping only grabs values close to a snap point', () => {
  assert.equal(snapToPoint(48), 50);
  assert.equal(snapToPoint(46), 46);
  assert.ok(Math.abs(snapToPoint(65) - 200 / 3) < 1e-9);
  assert.equal(make().setRatio(73, { snap: true }), 75);
  assert.equal(make().setRatio(73), 73);
});

test('pointerToRatio uses x side by side and y when stacked', () => {
  const rect = { left: 40, top: 100, width: 800, height: 400 };
  assert.equal(pointerToRatio({ x: 240, y: 0 }, rect, 'horizontal'), 25);
  assert.equal(pointerToRatio({ x: 0, y: 300 }, rect, 'vertical'), 50);
  assert.equal(pointerToRatio({ x: 5, y: 5 }, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('keyboard moves the divider in steps and jumps to the limits', () => {
  const split = make();
  split.handleKey('ArrowRight');
  assert.equal(split.ratio, 55);
  split.handleKey('ArrowUp', { shift: true });
  assert.equal(split.ratio, 45);
  split.handleKey('End');
  assert.equal(split.ratio, 80);
  split.handleKey('Home');
  assert.equal(split.ratio, 20);
  assert.equal(split.handleKey('x'), false);
  assert.equal(split.handleKey('Escape'), false);
});

test('Enter hides the log pane and restores the earlier split', () => {
  const split = make({ ratio: 35 });
  split.handleKey('Enter');
  assert.equal(split.collapsed, 'first');
  assert.equal(split.visibleRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.collapsed, null);
  assert.equal(split.visibleRatio, 35);
});

test('an arrow key on a collapsed pane opens it again from the edge', () => {
  const split = make({ ratio: 60 });
  assert.equal(split.togglePane('second'), 'second');
  assert.equal(split.visibleRatio, 100);
  split.handleKey('ArrowLeft');
  assert.equal(split.collapsed, null);
  assert.equal(split.ratio, 80);
  assert.equal(split.togglePane('both'), null);
});

test('dragging snaps by default, Shift drags freely and Escape cancels', () => {
  const storage = memoryStorage();
  const split = make({ storage });
  const rect = { left: 0, top: 0, width: 1000, height: 500 };
  split.startDrag();
  assert.equal(split.dragTo({ x: 320, y: 0 }, rect), 33.33);
  assert.equal(split.dragTo({ x: 320, y: 0 }, rect, { free: true }), 32);
  assert.equal(split.handleKey('Escape'), true);
  assert.equal(split.ratio, 50);
  assert.equal(split.isDragging, false);
  assert.equal(storage.data.size, 0);

  split.startDrag();
  split.dragTo({ x: 700, y: 0 }, rect);
  assert.equal(split.endDrag(), true);
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 70);
  assert.equal(split.endDrag(), false);
  assert.equal(split.dragTo({ x: 100, y: 0 }, rect), 70);
});

test('toggleOrientation flips the layout and narrow screens always stack', () => {
  const split = make();
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  split.setCompact(true);
  assert.equal(split.orientation, 'horizontal');
  assert.equal(split.layout, 'vertical');
});

test('saveLayoutState and loadLayoutState round trip', () => {
  const storage = memoryStorage();
  const split = make({ storage });
  split.setRatio(40);
  split.toggleOrientation();
  split.togglePane('second');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), { ratio: 40, orientation: 'vertical', collapsed: 'second' });

  const restored = make({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 40);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.collapsed, 'second');
});

test('broken saved state is ignored and storage errors never throw', () => {
  assert.equal(make({ storage: memoryStorage({ [STORAGE_KEY]: '{oops' }) }).loadLayoutState(), false);
  const odd = make({ storage: memoryStorage({ [STORAGE_KEY]: '{"ratio":95,"orientation":"diagonal","collapsed":"all"}' }) });
  assert.equal(odd.loadLayoutState(), true);
  assert.equal(odd.ratio, 80);
  assert.equal(odd.orientation, 'horizontal');
  assert.equal(odd.collapsed, null);
  const full = make({ storage: { getItem: () => null, setItem: () => { throw new Error('quota'); } } });
  assert.equal(full.saveLayoutState(), false);
  assert.equal(make({ storage: null }).saveLayoutState(), false);
  assert.equal(make({ storage: null }).loadLayoutState(), false);
});

test('initDrag turns the handle into a separator with live aria values', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const split = make({ storage, names: ['Planting log', 'Impact summary'] });
  split.initDrag(handle);
  assert.equal(handle.attrs.role, 'separator');
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuenow'], '50');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');

  const right = keydown('ArrowRight', { shiftKey: true });
  handle.dispatchEvent(right);
  assert.equal(right.defaultPrevented, true);
  assert.equal(handle.attrs['aria-valuenow'], '60');
  assert.equal(handle.attrs['aria-valuetext'], 'Planting log 60%, Impact summary 40%');
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 60);

  const withCtrl = keydown('ArrowRight', { ctrlKey: true });
  handle.dispatchEvent(withCtrl);
  assert.equal(withCtrl.defaultPrevented, false);
  assert.equal(split.ratio, 60);

  split.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attrs['aria-valuenow'], '50');
});

test('parsePlantingLog keeps good lines and reports bad ones by number', () => {
  const { entries, problems } = parsePlantingLog([
    '# comment',
    '2026-03-14, East ridge, Mahogany, 120, 104',
    '',
    '2026-13-40, East ridge, Mahogany, 10, 5',
    '2026-03-15, River, Inga, 10',
    '2026-03-15, River, Inga, 10, 12',
    '2026-03-15, , Inga, 10, 2',
    '2026-03-15, River, Inga, 1.5, 1'
  ].join('\n'));
  assert.deepEqual(entries, [{ line: 2, date: '2026-03-14', site: 'East ridge', species: 'Mahogany', planted: 120, alive: 104 }]);
  assert.deepEqual(problems.map((p) => p.line), [4, 5, 6, 7, 8]);
  assert.match(problems[1].message, /expected 5 values, found 4/);
  assert.match(problems[2].message, /cannot be more than planted/);
});

test('summarizePlantings totals saplings, survival and species', () => {
  const { entries } = parsePlantingLog([
    '2026-03-14, East ridge, Mahogany, 100, 80',
    '2026-03-14, east ridge, Inga, 50, 50',
    '2026-04-02, River, mahogany, 100, 90'
  ].join('\n'));
  const summary = summarizePlantings(entries);
  assert.equal(summary.planted, 250);
  assert.equal(summary.alive, 220);
  assert.equal(summary.survival, 88);
  assert.equal(summary.sites, 2);
  assert.deepEqual(summary.species, [
    { name: 'Mahogany', planted: 200, alive: 170, survival: 85 },
    { name: 'Inga', planted: 50, alive: 50, survival: 100 }
  ]);
  assert.deepEqual(summarizePlantings([]), { planted: 0, alive: 0, survival: 0, sites: 0, species: [] });
});
