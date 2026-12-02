import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DAW_PRESETS,
  MusicDawStudioSplitPane,
  STORAGE_KEY,
  calculateBarDurationMs,
  computeMixTelemetry,
  pointerToRatio,
  snapRatio,
} from './split-layout.js';

function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

function fakeHandle() {
  const handle = new EventTarget();
  handle.attrs = {};
  handle.captured = [];
  handle.setAttribute = (name, value) => {
    handle.attrs[name] = String(value);
  };
  handle.setPointerCapture = (id) => handle.captured.push(id);
  handle.releasePointerCapture = () => {};
  return handle;
}

function fakeContainer(rect) {
  const css = {};
  const classes = new Set();
  return {
    css,
    classes,
    style: {
      setProperty: (name, value) => {
        css[name] = value;
      },
    },
    dataset: {},
    classList: {
      toggle: (name, force) => {
        const next = force === undefined ? !classes.has(name) : Boolean(force);
        if (next) classes.add(name);
        else classes.delete(name);
      },
    },
    querySelectorAll: () => [],
    getBoundingClientRect: () => rect,
  };
}

const evt = (type, props) => Object.assign(new Event(type, { cancelable: true }), props);
const make = (options = {}) => new MusicDawStudioSplitPane(null, { storage: memoryStorage(), ...options });

test('setRatio clamps to bounds, snaps when requested, and ignores invalid values', () => {
  const split = make();
  assert.equal(split.setRatio(4), 15);
  assert.equal(split.setRatio(120), 85);
  assert.equal(split.setRatio(33.3333), 33.33);
  assert.equal(split.setRatio('wide'), 33.33);
  assert.equal(split.setRatio(null), 33.33);
  assert.equal(split.setRatio(''), 33.33);
  assert.equal(split.setRatio(Infinity), 33.33);
  assert.equal(split.setRatio(28.5, { snap: true }), 30);
  assert.equal(split.setRatio(28.5, { snap: false }), 28.5);
});

test('snapRatio snaps only within threshold of snap points', () => {
  assert.equal(snapRatio(52), 50);
  assert.equal(snapRatio(68.5), 70);
  assert.equal(snapRatio(26), 25);
  assert.equal(snapRatio(40), 40);
  assert.equal(snapRatio(31, [30, 32]), 32);
});

test('pointerToRatio maps clientX for horizontal and clientY for vertical', () => {
  const rect = { left: 40, top: 100, width: 800, height: 400 };
  assert.equal(pointerToRatio(240, 0, rect, 'horizontal'), 25);
  assert.equal(pointerToRatio(0, 400, rect, 'vertical'), 75);
  assert.equal(pointerToRatio(10, 10, { left: 0, top: 0, width: 0, height: 0 }), 50);
  assert.equal(
    pointerToRatio(10 + 200 + 7, 0, { left: 10, top: 0, width: 814, height: 300, gutter: 14 }, 'horizontal'),
    25
  );
  assert.equal(
    pointerToRatio(0, 20 + 150 + 7, { left: 0, top: 20, width: 500, height: 314, gutter: 14 }, 'vertical'),
    50
  );
});

test('toggleOrientation flips between horizontal and vertical', () => {
  const split = make();
  assert.equal(split.orientation, 'horizontal');
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  assert.equal(split.toggleOrientation('vertical'), 'vertical');
  assert.equal(split.toggleOrientation('diagonal'), 'horizontal');
});

test('keyboard navigation adjusts ratio, collapses, and handles Home/End', () => {
  const split = make();
  assert.equal(split.handleKey('ArrowRight'), true);
  assert.equal(split.ratio, 55);
  assert.equal(split.handleKey('ArrowLeft', { shift: true }), true);
  assert.equal(split.ratio, 54);
  assert.equal(split.handleKey('ArrowDown'), true);
  assert.equal(split.handleKey('ArrowUp'), true);
  assert.equal(split.ratio, 54);
  assert.equal(split.handleKey('Home'), true);
  assert.equal(split.ratio, 15);
  assert.equal(split.handleKey('End'), true);
  assert.equal(split.ratio, 85);
  assert.equal(split.handleKey('Enter'), true);
  assert.equal(split.collapsed, 'first');
  assert.equal(split.valueNow, 0);
  assert.equal(split.handleKey('Enter'), true);
  assert.equal(split.collapsed, null);
  assert.equal(split.valueNow, 85);
  assert.equal(split.handleKey('x'), false);
});

test('saveLayoutState and loadLayoutState persist and validate safely', () => {
  const storage = memoryStorage();
  const first = make({ storage });
  first.setRatio(70);
  first.toggleOrientation();
  first.collapse('second');
  assert.deepEqual(first.saveLayoutState(), { ratio: 70, orientation: 'vertical', collapsed: 'second' });
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), {
    ratio: 70,
    orientation: 'vertical',
    collapsed: 'second',
  });

  const restored = make({ storage });
  assert.equal(restored.loadLayoutState(), true);
  assert.equal(restored.ratio, 70);
  assert.equal(restored.orientation, 'vertical');
  assert.equal(restored.collapsed, 'second');

  assert.equal(make({ storage: memoryStorage({ [STORAGE_KEY]: '{broken' }) }).loadLayoutState(), false);
  const clamped = make({
    storage: memoryStorage({
      [STORAGE_KEY]: JSON.stringify({ ratio: 999, orientation: 'diagonal', collapsed: 'both' }),
    }),
  });
  assert.equal(clamped.loadLayoutState(), true);
  assert.equal(clamped.ratio, 85);
  assert.equal(clamped.orientation, 'horizontal');
  assert.equal(clamped.collapsed, null);

  const throwing = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('quota');
    },
  };
  const resilient = make({ storage: throwing });
  assert.equal(resilient.loadLayoutState(), false);
  assert.equal(resilient.saveLayoutState(), null);
});

test('initDrag wires ARIA, pointer drag, snapping, keyboard, double-click, and cleanup', () => {
  const storage = memoryStorage();
  const container = fakeContainer({ left: 0, top: 0, width: 1000, height: 500 });
  const split = new MusicDawStudioSplitPane(container, { storage });
  const handle = fakeHandle();

  const unbind = split.initDrag(handle);
  assert.equal(handle.attrs.role, 'separator');
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuenow'], '50');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');

  handle.dispatchEvent(evt('pointerdown', { button: 0, pointerId: 4 }));
  assert.deepEqual(handle.captured, [4]);
  assert.equal(container.classes.has('is-dragging'), true);

  handle.dispatchEvent(evt('pointermove', { pointerId: 4, clientX: 285, clientY: 0, shiftKey: false }));
  assert.equal(split.ratio, 30);

  handle.dispatchEvent(evt('pointermove', { pointerId: 4, clientX: 285, clientY: 0, shiftKey: true }));
  assert.equal(split.ratio, 28.5);

  handle.dispatchEvent(evt('pointermove', { pointerId: 99, clientX: 700, clientY: 0 }));
  assert.equal(split.ratio, 28.5);
  assert.equal(storage.data.size, 0);

  handle.dispatchEvent(evt('pointerup', { pointerId: 4 }));
  assert.equal(container.classes.has('is-dragging'), false);
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 28.5);
  assert.equal(container.css['--first'], '28.5');
  assert.equal(container.css['--second'], '71.5');

  const keyEvent = evt('keydown', { key: 'End', shiftKey: false });
  handle.dispatchEvent(keyEvent);
  assert.equal(keyEvent.defaultPrevented, true);
  assert.equal(split.ratio, 85);

  handle.dispatchEvent(evt('dblclick', {}));
  assert.equal(split.ratio, 50);

  split.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  split.forceStacked = true;
  split.toggleOrientation('horizontal');
  assert.equal(container.dataset.orientation, 'vertical');

  unbind();
  handle.dispatchEvent(evt('keydown', { key: 'Home' }));
  assert.equal(split.ratio, 50);
});

test('DAW telemetry helpers compute bar timing, mute, and solo accurately', () => {
  assert.equal(calculateBarDurationMs(120), 2000);
  const preset = DAW_PRESETS[0];
  const base = computeMixTelemetry(preset.tracks, preset.bpm, preset.swing);
  assert.equal(base.activeChannels, 4);
  assert.equal(base.totalTriggers, 17);
  assert.ok(base.masterLoad > 0 && base.masterLoad <= 100);

  const soloedTracks = preset.tracks.map((t, i) => ({ ...t, solo: i === 0 }));
  const soloed = computeMixTelemetry(soloedTracks, preset.bpm, preset.swing);
  assert.equal(soloed.activeChannels, 1);
  assert.equal(soloed.totalTriggers, 2);
});
