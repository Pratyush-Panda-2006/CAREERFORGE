import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FestivalHubSplitPane, LINEUP, STORAGE_KEY, clockLabel, findClashes, pointerToRatio, setLength, snapToPoint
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
  return Object.assign(new Event('keydown', { cancelable: true }), { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
}

const makeSplit = (options = {}) => new FestivalHubSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to 20-80 and ignores junk', () => {
  const split = makeSplit();
  assert.equal(split.setRatio(3), 20);
  assert.equal(split.setRatio(99), 80);
  assert.equal(split.setRatio(61.236), 61.24);
  assert.equal(split.setRatio('wide'), 61.24);
  assert.equal(split.setRatio(Infinity), 61.24);
});

test('snapping pulls only nearby values onto a snap point', () => {
  assert.equal(snapToPoint(52), 50);
  assert.equal(snapToPoint(44), 44);
  assert.ok(Math.abs(snapToPoint(65) - 200 / 3) < 1e-9);
  assert.equal(makeSplit().setRatio(73, { snap: true }), 75);
  assert.equal(makeSplit().setRatio(73), 73);
});

test('pointerToRatio uses x side by side and y when stacked', () => {
  const rect = { left: 40, top: 100, width: 800, height: 400 };
  assert.equal(pointerToRatio({ x: 240, y: 0 }, rect, 'horizontal'), 25);
  assert.equal(pointerToRatio({ x: 0, y: 400 }, rect, 'vertical'), 75);
  assert.equal(pointerToRatio({ x: 5, y: 5 }, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('keyboard moves the split, Home/End hit the limits, Enter hides the lineup', () => {
  const split = makeSplit();
  assert.equal(split.handleKey('ArrowRight'), true);
  assert.equal(split.ratio, 55);
  split.handleKey('ArrowUp', { shift: true });
  assert.equal(split.ratio, 45);
  split.handleKey('End');
  assert.equal(split.ratio, 80);
  split.handleKey('Home');
  assert.equal(split.ratio, 20);
  split.handleKey('Enter');
  assert.equal(split.hiddenPane, 'first');
  assert.equal(split.visibleRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.hiddenPane, null);
  assert.equal(split.visibleRatio, 20);
  assert.equal(split.handleKey('x'), false);
});

test('an arrow key on a hidden pane brings it back from the edge', () => {
  const split = makeSplit({ ratio: 40 });
  assert.equal(split.togglePane('second'), 'second');
  assert.equal(split.visibleRatio, 100);
  split.handleKey('ArrowLeft');
  assert.equal(split.hiddenPane, null);
  assert.equal(split.ratio, 80);
  assert.equal(split.togglePane('both'), null);
});

test('toggleOrientation flips the layout and narrow screens always stack', () => {
  const split = makeSplit();
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  split.setNarrow(true);
  assert.equal(split.orientation, 'horizontal');
  assert.equal(split.layout, 'vertical');
});

test('saveLayoutState and loadLayoutState round trip', () => {
  const storage = memoryStorage();
  const split = makeSplit({ storage });
  split.setRatio(35);
  split.toggleOrientation();
  split.togglePane('second');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), { ratio: 35, orientation: 'vertical', hiddenPane: 'second' });

  const restored = makeSplit({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 35);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.hiddenPane, 'second');
});

test('broken saved data is ignored and storage errors do not throw', () => {
  assert.equal(makeSplit({ storage: memoryStorage({ [STORAGE_KEY]: '{oops' }) }).loadLayoutState(), false);
  const odd = makeSplit({ storage: memoryStorage({ [STORAGE_KEY]: '{"ratio":97,"orientation":"diagonal","hiddenPane":"middle"}' }) });
  assert.equal(odd.loadLayoutState(), true);
  assert.equal(odd.ratio, 80);
  assert.equal(odd.orientation, 'horizontal');
  assert.equal(odd.hiddenPane, null);
  const full = makeSplit({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } } });
  assert.equal(full.saveLayoutState(), false);
  assert.equal(makeSplit({ storage: null }).saveLayoutState(), false);
});

test('initDrag turns the gutter into a keyboard separator with live aria values', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const split = makeSplit({ storage, names: ['Lineup', 'Set details'] });
  split.initDrag(handle);
  assert.equal(handle.attrs.role, 'separator');
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuenow'], '50');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');

  const event = keydown('ArrowLeft', { shiftKey: true });
  handle.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(handle.attrs['aria-valuenow'], '40');
  assert.equal(handle.attrs['aria-valuetext'], 'Lineup 40%, Set details 60%');
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 40);

  const withCtrl = keydown('ArrowLeft', { ctrlKey: true });
  handle.dispatchEvent(withCtrl);
  assert.equal(withCtrl.defaultPrevented, false);
  assert.equal(split.ratio, 40);

  split.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attrs['aria-valuenow'], '50');
});

test('lineup helpers: clock labels, set length and clashes', () => {
  assert.equal(clockLabel('24:30'), '00:30');
  assert.equal(clockLabel('21:15'), '21:15');
  const byId = (id) => LINEUP.find((set) => set.id === id);
  assert.equal(setLength(byId('neon-apex')), '1 h 30 min');
  assert.equal(setLength(byId('cyber-kinetic')), '1 h 30 min');
  assert.equal(setLength({ start: '20:00', end: '20:45' }), '45 min');

  const clashes = findClashes(byId('neon-apex'));
  assert.deepEqual(clashes.map((c) => [c.set.id, c.overlap]), [['aura-matrix', 20]]);
  const late = findClashes(byId('synth-pulse'));
  assert.deepEqual(late.map((c) => [c.set.id, c.overlap]), [['neural-collider', 60], ['cyber-kinetic', 15]]);
  assert.deepEqual(findClashes(byId('solar-flare')).map((c) => c.set.id), ['quantum-drop']);
});
