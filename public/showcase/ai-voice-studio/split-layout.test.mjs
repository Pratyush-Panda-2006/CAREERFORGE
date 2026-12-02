import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiVoiceStudioSplitPane, analyzeScript, formatSeconds, pointerToRatio, snapRatio, STORAGE_KEY } from './split-layout.js';

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) };
}

// Attributes plus real events, which is all initDrag needs from the handle.
function fakeHandle() {
  const handle = new EventTarget();
  handle.attrs = {};
  handle.captured = [];
  handle.setAttribute = (name, value) => { handle.attrs[name] = String(value); };
  handle.setPointerCapture = (id) => handle.captured.push(id);
  handle.releasePointerCapture = () => {};
  return handle;
}

function fakeContainer(rect) {
  const style = {};
  return {
    style: { setProperty: (name, value) => { style[name] = value; } },
    css: style,
    dataset: {},
    classList: { toggle: () => {} },
    querySelectorAll: () => [],
    getBoundingClientRect: () => rect
  };
}

const evt = (type, props) => Object.assign(new Event(type, { cancelable: true }), props);
const make = (options = {}) => new AiVoiceStudioSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to 20-80 and ignores junk', () => {
  const split = make();
  assert.equal(split.setRatio(3), 20);
  assert.equal(split.setRatio(140), 80);
  assert.equal(split.setRatio(33.3333), 33.33);
  assert.equal(split.setRatio('wide'), 33.33);
  assert.equal(split.setRatio(Infinity), 33.33);
});

test('snapping only grabs values near 30, 50 or 70', () => {
  assert.equal(snapRatio(52), 50);
  assert.equal(snapRatio(68.5), 70);
  assert.equal(snapRatio(40), 40);
  assert.equal(snapRatio(31, [30, 32]), 32, 'the closest point wins');
  assert.equal(make().setRatio(28, { snap: true }), 30);
  assert.equal(make().setRatio(28), 28);
});

test('pointerToRatio uses x side by side and y when stacked', () => {
  const rect = { left: 40, top: 100, width: 800, height: 400 };
  assert.equal(pointerToRatio(240, 0, rect, 'horizontal'), 25);
  assert.equal(pointerToRatio(0, 400, rect, 'vertical'), 75);
  assert.equal(pointerToRatio(5, 5, { left: 0, top: 0, width: 0, height: 0 }), 50);
  // A 16px bar: the panes share 800px, so the bar's middle sits 8px past the first pane's edge.
  assert.equal(pointerToRatio(10 + 200 + 8, 0, { left: 10, top: 0, width: 816, height: 300, gutter: 16 }), 25);
  assert.equal(pointerToRatio(0, 20 + 150 + 8, { left: 0, top: 20, width: 500, height: 316, gutter: 16 }, 'vertical'), 50);
});

test('keyboard steps follow the window splitter pattern', () => {
  const split = make();
  split.handleKey('ArrowRight');
  assert.equal(split.ratio, 55);
  split.handleKey('ArrowLeft', { shift: true });
  assert.equal(split.ratio, 54);
  split.handleKey('ArrowDown');
  split.handleKey('ArrowUp');
  split.handleKey('ArrowUp');
  assert.equal(split.ratio, 49);
  split.handleKey('Home');
  assert.equal(split.ratio, 20);
  split.handleKey('End');
  assert.equal(split.ratio, 80);
  assert.equal(split.handleKey('a'), false);
});

test('Enter hides the first pane and brings it back at the old size', () => {
  const split = make();
  split.setRatio(62);
  split.handleKey('Enter');
  assert.equal(split.collapsed, 'first');
  assert.equal(split.valueNow, 0);
  split.handleKey('Enter');
  assert.equal(split.collapsed, null);
  assert.equal(split.valueNow, 62);
  split.collapse('second');
  assert.equal(split.valueNow, 100);
  split.handleKey('ArrowLeft');
  assert.equal(split.collapsed, null, 'moving the bar shows the hidden pane again');
  assert.equal(split.ratio, 80);
});

test('toggleOrientation flips between side by side and stacked', () => {
  const split = make();
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  assert.equal(split.toggleOrientation('vertical'), 'vertical');
  assert.equal(split.toggleOrientation('diagonal'), 'horizontal');
});

test('saveLayoutState and loadLayoutState round trip through storage', () => {
  const storage = memoryStorage();
  const first = make({ storage });
  first.setRatio(35);
  first.toggleOrientation();
  first.collapse('second');
  assert.deepEqual(first.saveLayoutState(), { ratio: 35, orientation: 'vertical', collapsed: 'second' });
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), { ratio: 35, orientation: 'vertical', collapsed: 'second' });
  const second = make({ storage });
  assert.equal(second.loadLayoutState(), true);
  assert.equal(second.ratio, 35);
  assert.equal(second.orientation, 'vertical');
  assert.equal(second.collapsed, 'second');
});

test('bad saved data is ignored and storage errors never throw', () => {
  assert.equal(make({ storage: memoryStorage({ [STORAGE_KEY]: '{oops' }) }).loadLayoutState(), false);
  const partial = make({ storage: memoryStorage({ [STORAGE_KEY]: JSON.stringify({ ratio: 999, orientation: 'sideways', collapsed: 'both' }) }) });
  assert.equal(partial.loadLayoutState(), true);
  assert.equal(partial.ratio, 80);
  assert.equal(partial.orientation, 'horizontal');
  assert.equal(partial.collapsed, null);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); } };
  const split = make({ storage: throwing });
  assert.equal(split.loadLayoutState(), false);
  assert.equal(split.saveLayoutState(), null);
  assert.equal(make({ storage: null }).saveLayoutState()?.ratio, 50);
});

test('initDrag wires the separator, pointer drags and keys', () => {
  const storage = memoryStorage();
  const container = fakeContainer({ left: 0, top: 0, width: 1000, height: 500 });
  const split = new AiVoiceStudioSplitPane(container, { storage });
  const handle = fakeHandle();
  const unbind = split.initDrag(handle);
  assert.equal(handle.attrs.role, 'separator');
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuenow'], '50');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');
  assert.equal(handle.attrs['aria-valuetext'], 'Script 50%, Preview 50%');

  handle.dispatchEvent(evt('pointerdown', { button: 0, pointerId: 7 }));
  assert.deepEqual(handle.captured, [7]);
  handle.dispatchEvent(evt('pointermove', { pointerId: 7, clientX: 285, clientY: 0, shiftKey: false }));
  assert.equal(split.ratio, 30, 'snapped to 30');
  handle.dispatchEvent(evt('pointermove', { pointerId: 7, clientX: 285, clientY: 0, shiftKey: true }));
  assert.equal(split.ratio, 28.5, 'Shift skips the snap');
  handle.dispatchEvent(evt('pointermove', { pointerId: 99, clientX: 700, clientY: 0 }));
  assert.equal(split.ratio, 28.5, 'other pointers are ignored');
  assert.equal(storage.data.size, 0, 'nothing saved mid drag');
  handle.dispatchEvent(evt('pointerup', { pointerId: 7 }));
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 28.5);
  assert.equal(container.css['--first'], '28.5');

  const key = evt('keydown', { key: 'End', shiftKey: false });
  handle.dispatchEvent(key);
  assert.ok(key.defaultPrevented);
  assert.equal(handle.attrs['aria-valuenow'], '80');
  handle.dispatchEvent(evt('dblclick', {}));
  assert.equal(split.ratio, 50);

  split.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'horizontal', 'stacked panes get a horizontal bar');
  split.forceStacked = true;
  split.toggleOrientation('horizontal');
  assert.equal(container.dataset.orientation, 'vertical', 'narrow screens always stack');

  unbind();
  handle.dispatchEvent(evt('keydown', { key: 'Home' }));
  assert.equal(split.ratio, 50);
});

test('analyzeScript times each line from word count and pause tags', () => {
  const result = analyzeScript('Hello there, friend. [pause] This line has six words now!\n[pause 2s]\nDone.', 120);
  assert.equal(result.words, 10);
  assert.equal(result.pauses, 2);
  assert.deepEqual(result.sentences.map((s) => s.seconds), [1.5, 3.5, 2, 0.5]);
  assert.equal(result.sentences[2].text, '(pause)');
  assert.equal(result.totalSeconds, 7.5);
  assert.equal(analyzeScript("It's a well-known take", 150).words, 4);
  assert.deepEqual(analyzeScript('   ').sentences, []);
  assert.equal(formatSeconds(75.4), '1:15');
});
