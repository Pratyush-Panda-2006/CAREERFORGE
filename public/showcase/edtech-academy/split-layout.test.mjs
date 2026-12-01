import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EdtechAcademySplitPane,
  LAYOUT_STORAGE_KEY,
  LESSON_TERMS,
  analyzeNotes,
  pointerToRatio,
  snapToNearest
} from './split-layout.js';

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value))
  };
}

// Just enough of an element for initDrag: attributes plus real event dispatch.
function fakeHandle() {
  const handle = new EventTarget();
  handle.attrs = {};
  handle.setAttribute = (name, value) => {
    handle.attrs[name] = String(value);
  };
  return handle;
}

// A container with two panes so update() can be checked without a browser.
function fakeContainer() {
  const props = {};
  const panes = [{ dataset: { pane: 'first' }, inert: false }, { dataset: { pane: 'second' }, inert: false }];
  const classes = new Set();
  return {
    props,
    panes,
    classes,
    dataset: {},
    style: { setProperty: (name, value) => { props[name] = value; } },
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) },
    querySelectorAll: () => panes,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 600 })
  };
}

function keyEvent(key, extra = {}) {
  const event = new Event('keydown', { cancelable: true });
  return Object.assign(event, { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
}

function pointerEvent(type, extra = {}) {
  return Object.assign(new Event(type, { cancelable: true }), { button: 0, pointerId: 1, clientX: 0, clientY: 0, shiftKey: false, ...extra });
}

const makePane = (options = {}) => new EdtechAcademySplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to the 20 to 80 range and ignores junk', () => {
  const split = makePane();
  assert.equal(split.setRatio(2), 20);
  assert.equal(split.setRatio(99), 80);
  assert.equal(split.setRatio(37.456), 37.46);
  assert.equal(split.setRatio('wide'), 37.46);
  assert.equal(split.setRatio(Number.POSITIVE_INFINITY), 37.46);
});

test('snapping only pulls values close to a snap point', () => {
  assert.equal(snapToNearest(48.5), 50);
  assert.equal(snapToNearest(45), 45);
  assert.equal(snapToNearest(61.9), 60);
  assert.equal(snapToNearest(29, [30, 31], 3), 30);
  assert.equal(makePane().setRatio(41, { snap: true }), 40);
  assert.equal(makePane().setRatio(41), 41);
});

test('pointerToRatio reads x side by side and y when stacked', () => {
  const rect = { left: 50, top: 100, width: 800, height: 400 };
  assert.equal(pointerToRatio(250, 0, rect, 'horizontal'), 25);
  assert.equal(pointerToRatio(0, 300, rect, 'vertical'), 50);
  assert.equal(pointerToRatio(5, 5, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('keyboard steps, Home and End move the divider', () => {
  const split = makePane();
  assert.equal(split.handleKey('ArrowRight'), true);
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
  assert.equal(split.handleKey('x'), false);
});

test('Enter hides the lesson pane and brings the old split back', () => {
  const split = makePane({ ratio: 35 });
  split.handleKey('Enter');
  assert.equal(split.collapsed, 'first');
  assert.equal(split.visibleRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.collapsed, null);
  assert.equal(split.visibleRatio, 35);
});

test('an arrow key on a hidden pane opens it again from the edge', () => {
  const split = makePane({ ratio: 45 });
  assert.equal(split.collapse('second'), 'second');
  assert.equal(split.visibleRatio, 100);
  split.handleKey('ArrowLeft');
  assert.equal(split.collapsed, null);
  assert.equal(split.ratio, 80);
  assert.equal(split.collapse('third'), null);
});

test('toggleOrientation flips the layout and narrow screens always stack', () => {
  const split = makePane();
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  split.setForceStacked(true);
  assert.equal(split.orientation, 'horizontal');
  assert.equal(split.activeOrientation, 'vertical');
});

test('update writes the ratio, orientation and inert panes onto the container', () => {
  const container = fakeContainer();
  const split = new EdtechAcademySplitPane(container, { storage: null });
  split.setRatio(30);
  assert.equal(container.props['--split-ratio'], '30');
  assert.equal(container.dataset.orientation, 'horizontal');
  split.collapse('second');
  assert.equal(container.props['--split-ratio'], '100');
  assert.equal(container.dataset.collapsed, 'second');
  assert.deepEqual(container.panes.map((p) => p.inert), [false, true]);
  split.collapse('second');
  assert.deepEqual(container.panes.map((p) => p.inert), [false, false]);
});

test('saveLayoutState and loadLayoutState round trip through storage', () => {
  const storage = memoryStorage();
  const split = makePane({ storage });
  split.setRatio(65);
  split.toggleOrientation();
  split.collapse('first');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(LAYOUT_STORAGE_KEY)), { ratio: 65, orientation: 'vertical', collapsed: 'first' });

  const restored = makePane({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 65);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.collapsed, 'first');
});

test('broken saved data is ignored and storage errors do not throw', () => {
  const broken = makePane({ storage: memoryStorage({ [LAYOUT_STORAGE_KEY]: '{oops' }) });
  assert.equal(broken.loadLayoutState(), false);
  assert.equal(broken.ratio, 50);

  const odd = makePane({ storage: memoryStorage({ [LAYOUT_STORAGE_KEY]: '{"ratio":95,"orientation":"diagonal","collapsed":"all"}' }) });
  assert.equal(odd.loadLayoutState(), true);
  assert.equal(odd.ratio, 80);
  assert.equal(odd.orientation, 'horizontal');
  assert.equal(odd.collapsed, null);

  assert.equal(makePane({ storage: memoryStorage() }).loadLayoutState(), false, 'nothing saved yet');
  const full = makePane({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } } });
  assert.equal(full.saveLayoutState(), false);
  assert.equal(makePane({ storage: null }).saveLayoutState(), false);
});

test('initDrag wires the separator role, aria values and keyboard', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const split = makePane({ storage, paneNames: ['Lesson', 'Notes'] });
  split.initDrag(handle);
  assert.equal(handle.attrs.role, 'separator');
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuenow'], '50');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');

  const press = keyEvent('ArrowLeft', { shiftKey: true });
  handle.dispatchEvent(press);
  assert.equal(press.defaultPrevented, true);
  assert.equal(handle.attrs['aria-valuenow'], '40');
  assert.equal(handle.attrs['aria-valuetext'], 'Lesson 40%, Notes 60%');
  assert.equal(JSON.parse(storage.data.get(LAYOUT_STORAGE_KEY)).ratio, 40);

  const withCtrl = keyEvent('ArrowLeft', { ctrlKey: true });
  handle.dispatchEvent(withCtrl);
  assert.equal(withCtrl.defaultPrevented, false);
  assert.equal(split.ratio, 40);

  split.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attrs['aria-valuenow'], '50');
});

test('pointer dragging snaps, Shift drags freely and release saves', () => {
  const storage = memoryStorage();
  const container = fakeContainer();
  const handle = fakeHandle();
  const split = new EdtechAcademySplitPane(container, { storage });
  split.initDrag(handle);

  handle.dispatchEvent(pointerEvent('pointermove', { clientX: 300 }));
  assert.equal(split.ratio, 50, 'moving without pressing does nothing');

  handle.dispatchEvent(pointerEvent('pointerdown'));
  assert.equal(container.classes.has('is-resizing'), true);
  handle.dispatchEvent(pointerEvent('pointermove', { clientX: 312 }));
  assert.equal(split.ratio, 30, '31.2% snaps to 30');
  handle.dispatchEvent(pointerEvent('pointermove', { clientX: 312, shiftKey: true }));
  assert.equal(split.ratio, 31.2);
  handle.dispatchEvent(pointerEvent('pointerup'));
  assert.equal(container.classes.has('is-resizing'), false);
  assert.equal(JSON.parse(storage.data.get(LAYOUT_STORAGE_KEY)).ratio, 31.2);

  handle.dispatchEvent(pointerEvent('pointerdown', { button: 2 }));
  assert.equal(split.dragging, false, 'right click does not start a drag');
});

test('analyzeNotes counts words, reading time and covered key terms', () => {
  const empty = analyzeNotes('');
  assert.equal(empty.words, 0);
  assert.equal(empty.readingMinutes, 0);
  assert.equal(empty.covered.length, 0);
  assert.equal(empty.missing.length, LESSON_TERMS.length);

  const notes = analyzeNotes('Prefill reads the prompt once. Each decoding step reuses the key-value cache, and vLLM pages it with PagedAttention.');
  assert.equal(notes.words, 18);
  assert.equal(notes.readingMinutes, 1);
  assert.deepEqual(notes.covered, ['Prefill', 'Decode step', 'KV cache', 'PagedAttention']);
  assert.deepEqual(notes.missing, ['Continuous batching', 'Quantization']);

  assert.deepEqual(analyzeNotes('Quantisation to INT4 plus in-flight batching').covered, ['Continuous batching', 'Quantization']);
  assert.equal(analyzeNotes('word '.repeat(401)).readingMinutes, 3);
  assert.equal(analyzeNotes(null).words, 0);
});
