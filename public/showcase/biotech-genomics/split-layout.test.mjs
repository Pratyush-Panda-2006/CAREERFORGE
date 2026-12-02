import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeSequence, BiotechGenomicsSplitPane, ratioFromPointer, snapRatio, STORAGE_KEY } from './split-layout.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

// Just enough of a DOM element for initDrag: attributes plus real event dispatch.
function fakeHandle() {
  const handle = new EventTarget();
  handle.attributes = {};
  handle.setAttribute = (name, value) => { handle.attributes[name] = String(value); };
  return handle;
}

function key(name, extra = {}) {
  const event = new Event('keydown', { cancelable: true });
  return Object.assign(event, { key: name, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
}

const pane = (options = {}) => new BiotechGenomicsSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio keeps the split between the min and max', () => {
  const split = pane();
  assert.equal(split.setRatio(5), 20);
  assert.equal(split.setRatio(95), 80);
  assert.equal(split.setRatio(42.567), 42.57);
  assert.equal(split.setRatio('nope'), 42.57);
});

test('snapping only pulls values that are close to a snap point', () => {
  assert.equal(snapRatio(48), 50);
  assert.equal(snapRatio(45), 45);
  assert.ok(Math.abs(snapRatio(35) - 100 / 3) < 1e-9);
  assert.equal(snapRatio(73.5), 75);
  assert.equal(pane().setRatio(26, { snap: true }), 25);
  assert.equal(pane().setRatio(26), 26);
});

test('ratioFromPointer reads x when side by side and y when stacked', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 };
  assert.equal(ratioFromPointer(200, 999, rect, 'horizontal'), 25);
  assert.equal(ratioFromPointer(999, 100, rect, 'vertical'), 25);
  assert.equal(ratioFromPointer(10, 10, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('arrow keys, Home and End move the split by keyboard', () => {
  const split = pane();
  split.handleKey('ArrowRight');
  assert.equal(split.ratio, 55);
  split.handleKey('ArrowLeft', { shift: true });
  assert.equal(split.ratio, 45);
  split.handleKey('ArrowDown');
  split.handleKey('ArrowUp');
  assert.equal(split.ratio, 45);
  split.handleKey('End');
  assert.equal(split.ratio, 80);
  split.handleKey('Home');
  assert.equal(split.ratio, 20);
  assert.equal(split.handleKey('a'), false);
});

test('Enter collapses the first pane and brings the old split back', () => {
  const split = pane({ ratio: 40 });
  split.handleKey('Enter');
  assert.equal(split.collapsed, 'first');
  assert.equal(split.shownRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.collapsed, null);
  assert.equal(split.shownRatio, 40);
});

test('an arrow key on a collapsed pane expands it again', () => {
  const split = pane({ ratio: 60 });
  assert.equal(split.collapse('second'), 'second');
  assert.equal(split.shownRatio, 100);
  split.handleKey('ArrowLeft');
  assert.equal(split.collapsed, null);
  assert.equal(split.ratio, 80);
  assert.equal(split.collapse('middle'), null);
});

test('toggleOrientation flips the layout and narrow screens always stack', () => {
  const split = pane();
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  split.setCompact(true);
  assert.equal(split.orientation, 'horizontal');
  assert.equal(split.effectiveOrientation, 'vertical');
});

test('saveLayoutState and loadLayoutState round trip through storage', () => {
  const storage = memoryStorage();
  const split = pane({ storage });
  split.setRatio(30);
  split.toggleOrientation();
  split.collapse('second');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), { ratio: 30, orientation: 'vertical', collapsed: 'second' });

  const restored = pane({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 30);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.collapsed, 'second');
});

test('bad saved data is ignored and storage errors do not throw', () => {
  const broken = pane({ storage: memoryStorage({ [STORAGE_KEY]: '{not json' }) });
  assert.equal(broken.loadLayoutState(), false);
  assert.equal(broken.ratio, 50);

  const odd = pane({ storage: memoryStorage({ [STORAGE_KEY]: '{"ratio":3,"orientation":"diagonal","collapsed":"both"}' }) });
  assert.equal(odd.loadLayoutState(), true);
  assert.equal(odd.ratio, 20);
  assert.equal(odd.orientation, 'horizontal');
  assert.equal(odd.collapsed, null);

  const full = pane({ storage: { getItem: () => null, setItem: () => { throw new Error('quota'); } } });
  assert.equal(full.saveLayoutState(), false);
  assert.equal(pane({ storage: null }).saveLayoutState(), false);
});

test('initDrag makes the gutter a keyboard separator with live aria values', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const split = pane({ storage, labels: ['Sequence', 'Analysis'] });
  split.initDrag(handle);
  assert.equal(handle.attributes.role, 'separator');
  assert.equal(handle.attributes.tabindex, '0');
  assert.equal(handle.attributes['aria-valuenow'], '50');
  assert.equal(handle.attributes['aria-orientation'], 'vertical');

  const event = key('ArrowRight', { shiftKey: true });
  handle.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(handle.attributes['aria-valuenow'], '60');
  assert.equal(handle.attributes['aria-valuetext'], 'Sequence 60%, Analysis 40%');
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 60);

  const ignored = key('ArrowRight', { ctrlKey: true });
  handle.dispatchEvent(ignored);
  assert.equal(ignored.defaultPrevented, false);
  assert.equal(split.ratio, 60);

  split.toggleOrientation();
  assert.equal(handle.attributes['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attributes['aria-valuenow'], '50');
});

test('analyzeSequence counts bases, GC share and the reverse complement', () => {
  const result = analyzeSequence('atgc GGCC\n12 nA');
  assert.equal(result.length, 10);
  assert.deepEqual(result.counts, { A: 2, C: 3, G: 3, T: 1, other: 1 });
  assert.equal(result.gc, 60);
  assert.equal(result.reverseComplement, 'TNGGCCGCAT');
  assert.deepEqual(analyzeSequence(''), { length: 0, counts: { A: 0, C: 0, G: 0, T: 0, other: 0 }, gc: 0, reverseComplement: '' });
});
