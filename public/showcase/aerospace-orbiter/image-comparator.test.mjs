import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AerospaceOrbiterComparator, VIEWPORTS, SNAP_POINTS,
  normalisePercent, percentFromPosition, magnetise, keyToPercent, describeSplit, clipFor
} from './image-comparator.js';

function fakeElement(rect = { left: 100, top: 50, width: 400, height: 200 }) {
  const attrs = {};
  const listeners = {};
  const props = {};
  return {
    attrs, listeners, props, dataset: {}, textContent: '',
    style: { setProperty: (k, v) => { props[k] = v; } },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getBoundingClientRect: () => rect,
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    removeEventListener: (type, fn) => { listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn); },
    setPointerCapture(id) { this.captured = id; },
    releasePointerCapture(id) { this.released = id; },
    focus() { this.focused = true; },
    fire(type, event) { for (const fn of [...(listeners[type] ?? [])]) fn(event); }
  };
}

test('normalisePercent clamps, rounds and rejects non numbers', () => {
  assert.equal(normalisePercent(50), 50);
  assert.equal(normalisePercent(-5), 0);
  assert.equal(normalisePercent(140), 100);
  assert.equal(normalisePercent('42.567'), 42.57);
  assert.equal(normalisePercent(' 7 '), 7);
  for (const bad of [NaN, Infinity, -Infinity, '', 'abc', null, undefined, true, {}, []]) {
    assert.equal(normalisePercent(bad), null, String(bad));
  }
  assert.equal(normalisePercent(0), 0);
  assert.equal(normalisePercent(100), 100);
});

test('percentFromPosition maps pointer coordinates and clamps at the edges', () => {
  assert.equal(percentFromPosition(300, 100, 400), 50);
  assert.equal(percentFromPosition(100, 100, 400), 0);
  assert.equal(percentFromPosition(500, 100, 400), 100);
  assert.equal(percentFromPosition(50, 100, 400), 0);
  assert.equal(percentFromPosition(9999, 100, 400), 100);
  assert.equal(percentFromPosition(200, 100, 0), null);
  assert.equal(percentFromPosition(200, 100, -5), null);
  assert.equal(percentFromPosition(NaN, 100, 400), null);
});

test('magnetise pulls near values to 25/50/75 only inside the radius', () => {
  assert.equal(magnetise(49), 50);
  assert.equal(magnetise(51.9), 50);
  assert.equal(magnetise(52.5), 52.5);
  assert.equal(magnetise(24), 25);
  assert.equal(magnetise(76.5), 75);
  assert.equal(magnetise(10), 10);
  assert.equal(magnetise(30, [30], 0), 30);
  assert.deepEqual([...SNAP_POINTS], [25, 50, 75]);
});

test('keyToPercent covers arrows, shift, pages, home and end with clamping', () => {
  assert.equal(keyToPercent(50, 'ArrowRight'), 51);
  assert.equal(keyToPercent(50, 'ArrowUp'), 51);
  assert.equal(keyToPercent(50, 'ArrowLeft'), 49);
  assert.equal(keyToPercent(50, 'ArrowDown'), 49);
  assert.equal(keyToPercent(50, 'ArrowRight', { shift: true }), 60);
  assert.equal(keyToPercent(50, 'ArrowLeft', { shift: true }), 40);
  assert.equal(keyToPercent(50, 'PageUp'), 60);
  assert.equal(keyToPercent(50, 'PageDown'), 40);
  assert.equal(keyToPercent(50, 'Home'), 0);
  assert.equal(keyToPercent(50, 'End'), 100);
  assert.equal(keyToPercent(99.5, 'ArrowRight'), 100);
  assert.equal(keyToPercent(0, 'ArrowLeft'), 0);
  assert.equal(keyToPercent(5, 'PageDown'), 0);
  assert.equal(keyToPercent(50, 'a'), null);
  assert.equal(keyToPercent(50, 'Enter'), null);
});

test('describeSplit and clipFor give stable text for the ends and the middle', () => {
  assert.equal(describeSplit(50), 'Visible light 50 percent, Thermal infrared 50 percent');
  assert.equal(describeSplit(0), 'Showing only Thermal infrared');
  assert.equal(describeSplit(100), 'Showing only Visible light');
  assert.equal(describeSplit(33.33, 'A', 'B'), 'A 33.3 percent, B 66.7 percent');
  assert.equal(describeSplit('x'), 'Showing only Thermal infrared');
  assert.equal(clipFor(25), 'inset(0 75% 0 0)');
  assert.equal(clipFor(25, 'vertical'), 'inset(0 0 75% 0)');
  assert.equal(clipFor(100), 'inset(0 0% 0 0)');
});

test('works with no DOM at all and starts at 50', () => {
  const c = new AerospaceOrbiterComparator();
  assert.equal(c.percent, 50);
  assert.equal(c.orientation, 'horizontal');
  assert.equal(c.viewport, 'wide');
  assert.equal(c.handlePointerMove(10, 10), 50);
  assert.equal(c.bindKeyboardControls()(), undefined);
  assert.equal(c.bindPointerControls()(), undefined);
  c.destroy();
});

test('setSplitPercent clamps, ignores bad input and fires onChange once per real change', () => {
  const seen = [];
  const c = new AerospaceOrbiterComparator({ onChange: (p) => seen.push(p) });
  assert.deepEqual(c.setSplitPercent(30), { ok: true, percent: 30, changed: true });
  assert.deepEqual(c.setSplitPercent(30), { ok: true, percent: 30, changed: false });
  assert.equal(c.setSplitPercent(-20).percent, 0);
  assert.equal(c.setSplitPercent(500).percent, 100);
  assert.deepEqual(c.setSplitPercent('nope'), { ok: false, percent: 100 });
  assert.deepEqual(c.setSplitPercent(NaN), { ok: false, percent: 100 });
  assert.deepEqual(seen, [30, 0, 100]);
});

test('initial value is clamped and invalid initial falls back to 50', () => {
  assert.equal(new AerospaceOrbiterComparator({ initial: 250 }).percent, 100);
  assert.equal(new AerospaceOrbiterComparator({ initial: 'bad' }).percent, 50);
  assert.equal(new AerospaceOrbiterComparator({ initial: 0 }).percent, 0);
});

test('handlePointerMove uses clientX in horizontal and clientY in vertical mode', () => {
  const stage = fakeElement({ left: 100, top: 50, width: 400, height: 200 });
  const c = new AerospaceOrbiterComparator({ stage, magnet: false });
  assert.equal(c.handlePointerMove(180, 999), 20);
  assert.equal(c.handlePointerMove(-100, 0), 0);
  assert.equal(c.handlePointerMove(9000, 0), 100);
  c.setOrientation('vertical');
  assert.equal(c.handlePointerMove(0, 150), 50);
  assert.equal(c.handlePointerMove(0, 60), 5);
});

test('handlePointerMove magnetises near snap points and ignores a zero sized stage', () => {
  const stage = fakeElement({ left: 0, top: 0, width: 200, height: 100 });
  const c = new AerospaceOrbiterComparator({ stage, initial: 10 });
  assert.equal(c.handlePointerMove(99, 0), 50);
  assert.equal(c.handlePointerMove(60, 0), 30);
  const empty = new AerospaceOrbiterComparator({ stage: fakeElement({ left: 0, top: 0, width: 0, height: 0 }), initial: 33 });
  assert.equal(empty.handlePointerMove(10, 10), 33);
});

test('render writes the CSS custom properties, ARIA values and the readout', () => {
  const stage = fakeElement();
  const handle = fakeElement();
  const readout = fakeElement();
  const c = new AerospaceOrbiterComparator({ stage, handle, readout, initial: 25 });
  assert.equal(stage.props['--split'], '25%');
  assert.equal(stage.dataset.orientation, 'horizontal');
  assert.equal(handle.attrs['aria-valuenow'], '25');
  assert.equal(handle.attrs['aria-valuetext'], 'Visible light 25 percent, Thermal infrared 75 percent');
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  assert.equal(readout.textContent, 'Visible light 25% / Thermal infrared 75%');
  c.toggleOrientation();
  assert.equal(handle.attrs['aria-orientation'], 'vertical');
  assert.equal(stage.dataset.orientation, 'vertical');
});

test('snap buttons reflect the current position through aria-pressed', () => {
  const buttons = [25, 50, 75].map((n) => { const b = fakeElement(); b.dataset.snap = String(n); return b; });
  const c = new AerospaceOrbiterComparator({ snapButtons: buttons });
  assert.deepEqual(buttons.map((b) => b.attrs['aria-pressed']), ['false', 'true', 'false']);
  c.setSplitPercent(75);
  assert.deepEqual(buttons.map((b) => b.attrs['aria-pressed']), ['false', 'false', 'true']);
  c.setSplitPercent(60);
  assert.deepEqual(buttons.map((b) => b.attrs['aria-pressed']), ['false', 'false', 'false']);
});

test('viewport presets change the ratio and unknown ones are refused', () => {
  const stage = fakeElement();
  const c = new AerospaceOrbiterComparator({ stage });
  assert.equal(c.setViewport('square'), true);
  assert.equal(c.ratio, 1);
  assert.equal(stage.props['--ratio'], '1');
  assert.equal(c.setViewport('tall'), true);
  assert.equal(c.ratio, 0.75);
  assert.equal(c.setViewport('cinema'), false);
  assert.equal(c.viewport, 'tall');
  assert.equal(new AerospaceOrbiterComparator({ viewport: 'nope' }).viewport, 'wide');
  assert.equal(Object.keys(VIEWPORTS).length, 4);
});

test('orientation toggles and normalises junk to horizontal', () => {
  const c = new AerospaceOrbiterComparator();
  assert.equal(c.toggleOrientation(), 'vertical');
  assert.equal(c.toggleOrientation(), 'horizontal');
  assert.equal(c.setOrientation('diagonal'), 'horizontal');
  assert.equal(new AerospaceOrbiterComparator({ orientation: 'vertical' }).orientation, 'vertical');
});

test('bindKeyboardControls steps with arrows, prevents default and can be unbound', () => {
  const handle = fakeElement();
  const c = new AerospaceOrbiterComparator({ handle });
  const off = c.bindKeyboardControls();
  const press = (key, extra = {}) => {
    const event = { key, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, prevented: false, preventDefault() { this.prevented = true; }, ...extra };
    handle.fire('keydown', event);
    return event;
  };
  assert.equal(press('ArrowRight').prevented, true);
  assert.equal(c.percent, 51);
  press('ArrowLeft', { shiftKey: true });
  assert.equal(c.percent, 41);
  press('End'); assert.equal(c.percent, 100);
  press('Home'); assert.equal(c.percent, 0);
  press('PageUp'); assert.equal(c.percent, 10);
  assert.equal(press('x').prevented, false);
  assert.equal(press('ArrowRight', { ctrlKey: true }).prevented, false);
  assert.equal(c.percent, 10);
  off();
  press('ArrowRight');
  assert.equal(c.percent, 10);
});

test('pointer dragging captures the pointer, tracks moves and releases it', () => {
  const stage = fakeElement({ left: 0, top: 0, width: 1000, height: 500 });
  const handle = fakeElement();
  const c = new AerospaceOrbiterComparator({ stage, handle, magnet: false });
  c.bindPointerControls();
  stage.fire('pointermove', { clientX: 900, clientY: 0 });
  assert.equal(c.percent, 50);
  stage.fire('pointerdown', { button: 0, pointerId: 7, clientX: 200, clientY: 10, preventDefault() {} });
  assert.equal(stage.captured, 7);
  assert.equal(c.dragging, true);
  assert.equal(c.percent, 20);
  assert.equal(handle.focused, true);
  stage.fire('pointermove', { clientX: 650, clientY: 10 });
  assert.equal(c.percent, 65);
  stage.fire('pointerup', { pointerId: 7 });
  assert.equal(c.dragging, false);
  assert.equal(stage.released, 7);
  stage.fire('pointermove', { clientX: 10, clientY: 10 });
  assert.equal(c.percent, 65);
  stage.fire('pointerdown', { button: 2, pointerId: 8, clientX: 10, clientY: 10, preventDefault() {} });
  assert.equal(c.dragging, false);
  c.destroy();
  stage.fire('pointerdown', { button: 0, pointerId: 9, clientX: 10, clientY: 10, preventDefault() {} });
  assert.equal(c.percent, 65);
});

test('behaviour is deterministic for the same sequence of inputs', () => {
  const run = () => {
    const stage = fakeElement({ left: 0, top: 0, width: 640, height: 360 });
    const c = new AerospaceOrbiterComparator({ stage });
    return [c.handlePointerMove(100), c.handlePointerMove(321), c.setSplitPercent(75).percent, c.handleKey('PageDown'), c.percent];
  };
  assert.deepEqual(run(), run());
});
