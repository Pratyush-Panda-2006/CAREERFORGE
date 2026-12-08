import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QuantumForgeComparator as Cmp,
  SNAP_POINTS,
  VIEWPORTS,
  IDEAL_BELL,
  RAW_COUNTS,
  MITIGATED_COUNTS,
  clampPercent,
  percentFromPosition,
  keyDelta,
  classicalFidelity
} from './image-comparator.js';

const fakeTarget = () => {
  const listeners = new Map();
  return {
    listeners,
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); },
    press(key, extra = {}) {
      let prevented = false;
      const fn = listeners.get('keydown');
      if (fn) fn({ key, preventDefault: () => { prevented = true; }, ...extra });
      return prevented;
    }
  };
};

test('module imports in node without a DOM', () => {
  assert.equal(typeof document, 'undefined');
  assert.deepEqual(SNAP_POINTS, [25, 50, 75]);
});

test('clampPercent bounds, rounds and falls back', () => {
  assert.equal(clampPercent(-20), 0);
  assert.equal(clampPercent(140), 100);
  assert.equal(clampPercent(33.349), 33.3);
  assert.equal(clampPercent('42'), 42);
  assert.equal(clampPercent(Infinity), 50);
  assert.equal(clampPercent(NaN, 10), 10);
  assert.equal(clampPercent(null), 50);
  assert.equal(clampPercent(''), 50);
  assert.equal(clampPercent(true), 50);
  assert.equal(clampPercent(undefined, 7), 7);
});

test('percentFromPosition maps pointer coordinates and guards empty boxes', () => {
  assert.equal(percentFromPosition(300, 100, 400), 50);
  assert.equal(percentFromPosition(100, 100, 400), 0);
  assert.equal(percentFromPosition(500, 100, 400), 100);
  assert.equal(percentFromPosition(50, 100, 400), 0);
  assert.equal(percentFromPosition(900, 100, 400), 100);
  assert.equal(percentFromPosition(300, 100, 0), null);
  assert.equal(percentFromPosition(300, 100, -5), null);
  assert.equal(percentFromPosition('x', 100, 400), null);
});

test('starts at 50 and accepts a start option', () => {
  assert.equal(new Cmp().percent, 50);
  assert.equal(new Cmp({ percent: 80 }).percent, 80);
  assert.equal(new Cmp({ percent: 'bad' }).percent, 50);
  assert.equal(new Cmp({ percent: 400 }).percent, 100);
});

test('setSplitPercent clamps, ignores invalid input and reports changes once', () => {
  const seen = [];
  const c = new Cmp({ onChange: (p) => seen.push(p) });
  assert.equal(c.setSplitPercent(30), 30);
  assert.equal(c.setSplitPercent(30), 30);
  assert.equal(c.setSplitPercent(-5), 0);
  assert.equal(c.setSplitPercent(1000), 100);
  assert.equal(c.setSplitPercent('abc'), 100);
  assert.equal(c.setSplitPercent(null), 100);
  assert.equal(c.setSplitPercent(NaN), 100);
  assert.deepEqual(seen, [30, 0, 100]);
});

test('handlePointerMove maps clientX through the stored bounds', () => {
  const c = new Cmp();
  c.setBounds({ left: 100, top: 0, width: 400, height: 225 });
  assert.equal(c.handlePointerMove(300), 50);
  assert.equal(c.handlePointerMove(100), 0);
  assert.equal(c.handlePointerMove(500), 100);
  assert.equal(c.handlePointerMove(-9999), 0);
  assert.equal(c.handlePointerMove(9999), 100);
  assert.equal(c.handlePointerMove(200), 25);
  assert.equal(c.handlePointerMove(Number.NaN), 25);
});

test('handlePointerMove does nothing before bounds are known', () => {
  const c = new Cmp({ percent: 64 });
  assert.equal(c.handlePointerMove(200), 64);
  c.setBounds(null);
  assert.deepEqual(c.bounds, { left: 0, top: 0, width: 0, height: 0 });
  assert.equal(c.handlePointerMove(200), 64);
});

test('vertical orientation uses clientY', () => {
  const c = new Cmp({ orientation: 'vertical' });
  c.setBounds({ left: 0, top: 50, width: 400, height: 200 });
  assert.equal(c.handlePointerMove(9999, 150), 50);
  assert.equal(c.handlePointerMove(0, 50), 0);
  assert.equal(c.handlePointerMove(0, 250), 100);
});

test('drag state follows begin and end', () => {
  const c = new Cmp();
  c.setBounds({ left: 0, top: 0, width: 200, height: 100 });
  assert.equal(c.dragging, false);
  assert.equal(c.beginDrag(50), 25);
  assert.equal(c.dragging, true);
  c.endDrag();
  assert.equal(c.dragging, false);
});

test('keyDelta follows slider conventions per orientation', () => {
  assert.equal(keyDelta('ArrowRight'), 2);
  assert.equal(keyDelta('ArrowLeft'), -2);
  assert.equal(keyDelta('ArrowUp'), 2);
  assert.equal(keyDelta('ArrowDown'), -2);
  assert.equal(keyDelta('ArrowRight', { shift: true }), 10);
  assert.equal(keyDelta('PageUp'), 10);
  assert.equal(keyDelta('PageDown'), -10);
  assert.equal(keyDelta('ArrowUp', { orientation: 'vertical' }), -2);
  assert.equal(keyDelta('ArrowDown', { orientation: 'vertical' }), 2);
  assert.equal(keyDelta('PageDown', { orientation: 'vertical' }), 10);
  assert.equal(keyDelta('a'), null);
  assert.equal(keyDelta('Enter'), null);
});

test('handleKey steps, jumps to the edges and rejects other keys', () => {
  const c = new Cmp({ percent: 50 });
  assert.equal(c.handleKey('ArrowRight'), true);
  assert.equal(c.percent, 52);
  c.handleKey('ArrowLeft', { shift: true });
  assert.equal(c.percent, 42);
  c.handleKey('PageUp');
  assert.equal(c.percent, 52);
  c.handleKey('Home');
  assert.equal(c.percent, 0);
  c.handleKey('ArrowLeft');
  assert.equal(c.percent, 0);
  c.handleKey('End');
  assert.equal(c.percent, 100);
  c.handleKey('ArrowRight');
  assert.equal(c.percent, 100);
  assert.equal(c.handleKey('x'), false);
  assert.equal(c.percent, 100);
});

test('custom step sizes are used and invalid ones fall back', () => {
  const c = new Cmp({ step: 5, bigStep: 20 });
  c.handleKey('ArrowRight');
  assert.equal(c.percent, 55);
  c.handleKey('ArrowRight', { shift: true });
  assert.equal(c.percent, 75);
  const d = new Cmp({ step: -1, bigStep: 'x' });
  assert.equal(d.step, 2);
  assert.equal(d.bigStep, 10);
});

test('bindKeyboardControls wires keydown, prevents default for handled keys and unbinds', () => {
  const c = new Cmp();
  const t = fakeTarget();
  const unbind = c.bindKeyboardControls(t);
  assert.equal(t.press('ArrowRight'), true);
  assert.equal(c.percent, 52);
  assert.equal(t.press('Tab'), false);
  assert.equal(c.percent, 52);
  assert.equal(t.press('ArrowRight', { ctrlKey: true }), false);
  assert.equal(c.percent, 52);
  assert.equal(t.press('End'), true);
  assert.equal(c.percent, 100);
  unbind();
  assert.equal(t.listeners.size, 0);
  t.press('Home');
  assert.equal(c.percent, 100);
});

test('bindKeyboardControls tolerates missing targets', () => {
  const c = new Cmp();
  assert.equal(typeof c.bindKeyboardControls(null), 'function');
  assert.equal(typeof c.bindKeyboardControls({}), 'function');
  assert.doesNotThrow(() => c.bindKeyboardControls(undefined)());
});

test('snapTo only accepts the 25, 50 and 75 presets', () => {
  const c = new Cmp();
  assert.equal(c.snapTo(25), 25);
  assert.equal(c.snapTo(75), 75);
  assert.equal(c.snapTo(60), 75);
  assert.equal(c.snapTo('50'), 50);
  assert.equal(c.snapTo(null), 50);
});

test('nearestSnap picks the closest preset', () => {
  const c = new Cmp({ percent: 10 });
  assert.equal(c.nearestSnap(), 25);
  c.setSplitPercent(40);
  assert.equal(c.nearestSnap(), 50);
  c.setSplitPercent(62.6);
  assert.equal(c.nearestSnap(), 75);
  c.setSplitPercent(100);
  assert.equal(c.nearestSnap(), 75);
});

test('orientation and viewport presets', () => {
  const c = new Cmp();
  assert.equal(c.orientation, 'horizontal');
  assert.equal(c.toggleOrientation(), 'vertical');
  assert.equal(c.setOrientation('diagonal'), 'vertical');
  assert.equal(c.toggleOrientation(), 'horizontal');
  assert.equal(c.viewport, 'desktop');
  assert.equal(c.setViewport('phone'), 'phone');
  assert.equal(c.viewportWidth, VIEWPORTS.phone.width);
  assert.equal(c.setViewport('watch'), 'phone');
  assert.equal(new Cmp({ viewport: 'tablet' }).viewportWidth, 640);
  assert.equal(new Cmp({ viewport: 'nope' }).viewport, 'desktop');
  assert.equal(new Cmp({ orientation: 'nope' }).orientation, 'horizontal');
});

test('clipPath reveals the before layer from the matching edge', () => {
  const c = new Cmp({ percent: 30 });
  assert.equal(c.clipPath, 'inset(0 70% 0 0)');
  c.setSplitPercent(100);
  assert.equal(c.clipPath, 'inset(0 0% 0 0)');
  c.setSplitPercent(0);
  assert.equal(c.clipPath, 'inset(0 100% 0 0)');
  c.setOrientation('vertical');
  c.setSplitPercent(25);
  assert.equal(c.clipPath, 'inset(0 0 75% 0)');
});

test('aria attributes describe the slider', () => {
  const c = new Cmp({ percent: 62.5 });
  const a = c.aria;
  assert.equal(a.role, 'slider');
  assert.equal(a['aria-valuemin'], 0);
  assert.equal(a['aria-valuemax'], 100);
  assert.equal(a['aria-valuenow'], 62.5);
  assert.equal(a['aria-valuetext'], 'Before 62.5 percent, after 37.5 percent');
  assert.equal(a['aria-orientation'], 'horizontal');
  c.setOrientation('vertical');
  assert.equal(c.aria['aria-orientation'], 'vertical');
  assert.equal(new Cmp({ percent: 0 }).ariaValueText, 'Before 0 percent, after 100 percent');
});

test('classicalFidelity is 1 for the ideal run and lower for noisy runs', () => {
  assert.equal(classicalFidelity(IDEAL_BELL), 1);
  assert.equal(classicalFidelity([5, 0, 0, 5]), 1);
  const raw = classicalFidelity(RAW_COUNTS);
  const fixed = classicalFidelity(MITIGATED_COUNTS);
  assert.ok(raw > 0.7 && raw < 0.9, String(raw));
  assert.ok(fixed > 0.95 && fixed <= 1, String(fixed));
  assert.ok(fixed > raw);
});

test('classicalFidelity handles empty, wrong-length and bad counts', () => {
  assert.equal(classicalFidelity([0, 0, 0, 0]), 0);
  assert.equal(classicalFidelity([1, 2]), 0);
  assert.equal(classicalFidelity(null), 0);
  assert.ok(Math.abs(classicalFidelity([-5, NaN, 'x', 10]) - 0.5) < 1e-9); // bad entries count as zero
  assert.equal(classicalFidelity([0, 10, 0, 0]), 0);
  assert.equal(classicalFidelity([500, 0, 0, 500], [0, 0, 0, 0]), 0);
});

test('demo counts all total 1,000 shots', () => {
  for (const counts of [RAW_COUNTS, MITIGATED_COUNTS, IDEAL_BELL]) {
    assert.equal(counts.reduce((a, b) => a + b, 0), 1000);
  }
});
