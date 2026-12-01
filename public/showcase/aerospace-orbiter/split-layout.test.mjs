import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AerospaceOrbiterSplitPane,
  computeOrbit,
  orbitSketch,
  pointerToRatio,
  PRESETS,
  snapToPoint,
  STORAGE_KEY,
} from './split-layout.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

// Enough of an element for initDrag: attributes and real event dispatch.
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

const pane = (options = {}) => new AerospaceOrbiterSplitPane(null, { storage: memoryStorage(), ...options });
const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

test('setRatio clamps to the min and max and ignores junk', () => {
  const split = pane();
  assert.equal(split.setRatio(2), 20);
  assert.equal(split.setRatio(99), 80);
  assert.equal(split.setRatio(61.237), 61.24);
  assert.equal(split.setRatio('wide'), 61.24);
  assert.equal(split.setRatio(Infinity), 61.24);
});

test('snapping pulls only values close to a snap point', () => {
  assert.equal(snapToPoint(52), 50);
  assert.equal(snapToPoint(44), 44);
  near(snapToPoint(65), 200 / 3, 1e-9);
  assert.equal(snapToPoint(77.9), 75);
  assert.equal(pane().setRatio(24, { snap: true }), 25);
  assert.equal(pane().setRatio(24), 24);
});

test('pointerToRatio reads x side by side and y when stacked', () => {
  const rect = { left: 40, top: 100, width: 800, height: 400 };
  assert.equal(pointerToRatio({ x: 240, y: 0 }, rect, 'horizontal'), 25);
  assert.equal(pointerToRatio({ x: 0, y: 300 }, rect, 'vertical'), 50);
  assert.equal(pointerToRatio({ x: 5, y: 5 }, { left: 0, top: 0, width: 0, height: 0 }), 50);
});

test('arrow keys, Shift, Home and End resize from the keyboard', () => {
  const split = pane();
  assert.equal(split.handleKey('ArrowRight'), true);
  assert.equal(split.ratio, 52);
  split.handleKey('ArrowLeft', true);
  assert.equal(split.ratio, 42);
  split.handleKey('ArrowDown');
  split.handleKey('ArrowUp');
  assert.equal(split.ratio, 42);
  split.handleKey('End');
  assert.equal(split.ratio, 80);
  split.handleKey('Home');
  assert.equal(split.ratio, 20);
  assert.equal(split.handleKey('x'), false);
});

test('Enter collapses the inputs pane and a second Enter restores the split', () => {
  const split = pane({ ratio: 35 });
  split.handleKey('Enter');
  assert.equal(split.collapsed, 'first');
  assert.equal(split.visibleRatio, 0);
  split.handleKey('Enter');
  assert.equal(split.collapsed, null);
  assert.equal(split.visibleRatio, 35);
});

test('an arrow key on a collapsed pane opens it from the edge', () => {
  const split = pane({ ratio: 60 });
  assert.equal(split.toggleCollapse('second'), 'second');
  assert.equal(split.visibleRatio, 100);
  split.handleKey('ArrowLeft', true);
  assert.equal(split.collapsed, null);
  assert.equal(split.ratio, 80);
  assert.equal(split.toggleCollapse('both'), null);
});

test('toggleOrientation flips the layout and narrow screens always stack', () => {
  const split = pane();
  assert.equal(split.toggleOrientation(), 'vertical');
  assert.equal(split.toggleOrientation(), 'horizontal');
  split.setNarrow(true);
  assert.equal(split.orientation, 'horizontal');
  assert.equal(split.layout, 'vertical');
  split.setNarrow(false);
  assert.equal(split.layout, 'horizontal');
});

test('saveLayoutState round trips through storage', () => {
  const storage = memoryStorage();
  const split = pane({ storage });
  split.setRatio(33);
  split.toggleOrientation();
  split.toggleCollapse('first');
  assert.equal(split.saveLayoutState(), true);
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEY)), { ratio: 33, orientation: 'vertical', collapsed: 'first' });

  const again = pane({ storage });
  assert.equal(again.loadLayoutState(), true);
  assert.equal(again.ratio, 33);
  assert.equal(again.orientation, 'vertical');
  assert.equal(again.collapsed, 'first');
});

test('broken saved state is ignored and storage failures do not throw', () => {
  const broken = pane({ storage: memoryStorage({ [STORAGE_KEY]: '{oops' }) });
  assert.equal(broken.loadLayoutState(), false);
  assert.equal(broken.ratio, 50);

  const odd = pane({ storage: memoryStorage({ [STORAGE_KEY]: '{"ratio":97,"orientation":"sideways","collapsed":"both"}' }) });
  assert.equal(odd.loadLayoutState(), true);
  assert.equal(odd.ratio, 80);
  assert.equal(odd.orientation, 'horizontal');
  assert.equal(odd.collapsed, null);

  const full = pane({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } } });
  assert.equal(full.saveLayoutState(), false);
  assert.equal(pane({ storage: null }).saveLayoutState(), false);
  assert.equal(pane({ storage: null }).loadLayoutState(), false);
});

test('initDrag turns the handle into a keyboard separator with live aria values', () => {
  const storage = memoryStorage();
  const handle = fakeHandle();
  const split = pane({ storage, names: ['Mission inputs', 'Orbit readout'] });
  split.initDrag(handle);
  assert.equal(handle.attrs.role, 'separator');
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuenow'], '50');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');

  const right = keydown('ArrowRight', { shiftKey: true });
  handle.dispatchEvent(right);
  assert.equal(right.defaultPrevented, true);
  assert.equal(handle.attrs['aria-valuenow'], '60');
  assert.equal(handle.attrs['aria-valuetext'], 'Mission inputs 60%, Orbit readout 40%');
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEY)).ratio, 60);

  const withCtrl = keydown('ArrowRight', { ctrlKey: true });
  handle.dispatchEvent(withCtrl);
  assert.equal(withCtrl.defaultPrevented, false);
  assert.equal(split.ratio, 60);

  const tab = keydown('Tab');
  handle.dispatchEvent(tab);
  assert.equal(tab.defaultPrevented, false);

  split.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  handle.dispatchEvent(new Event('dblclick'));
  assert.equal(handle.attrs['aria-valuenow'], '50');
});

test('computeOrbit matches known periods and speeds', () => {
  const iss = computeOrbit(415, 422);
  assert.equal(iss.valid, true);
  near(iss.periodMinutes, 92.9, 0.2);
  near(iss.perigeeSpeedKms, 7.66, 0.02);

  // Geostationary: one sidereal day, about 1436.1 minutes, and a circle.
  const geo = computeOrbit(35786, 35786);
  near(geo.periodMinutes, 1436.07, 0.1);
  assert.equal(geo.eccentricity, 0);
  near(geo.perigeeSpeedKms, 3.07, 0.01);

  const gto = computeOrbit(PRESETS.gto.perigee, PRESETS.gto.apogee);
  assert.ok(gto.eccentricity > 0.7 && gto.eccentricity < 0.75);
  assert.ok(gto.perigeeSpeedKms > gto.apogeeSpeedKms);
});

test('computeOrbit rejects blank, low or reversed altitudes', () => {
  assert.match(computeOrbit('', 400).error, /both altitudes/);
  assert.match(computeOrbit('  ', 400).error, /both altitudes/);
  assert.match(computeOrbit(80, 400).error, /at least 100/);
  assert.match(computeOrbit(500, 300).error, /lower than perigee/);
  assert.match(computeOrbit(500, 500000).error, /under 400,000/);
  assert.equal(computeOrbit('400', '410').valid, true);
});

test('orbitSketch keeps the ellipse in the box with Earth on the focus', () => {
  const width = 260;
  const height = 170;
  for (const preset of Object.values(PRESETS)) {
    const s = orbitSketch(computeOrbit(preset.perigee, preset.apogee), width, height);
    assert.ok(s.cx - s.rx >= 0 && s.cx + s.rx <= width, `${preset.name} is too wide`);
    assert.ok(s.cy - s.ry >= 0 && s.cy + s.ry <= height, `${preset.name} is too tall`);
    assert.ok(s.earthX >= s.cx && s.earthX < s.perigeeX);
    near(s.perigeeX - s.cx, s.cx - s.apogeeX, 0.02);
  }
  const circle = orbitSketch(computeOrbit(35786, 35786));
  assert.equal(circle.earthX, circle.cx);
  assert.equal(circle.rx, circle.ry);
});
