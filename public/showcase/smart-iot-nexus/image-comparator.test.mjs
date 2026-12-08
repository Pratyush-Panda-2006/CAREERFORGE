import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SmartIotNexusComparator, clampPercent, nearestSnap, stepSnap, stepFromKey, percentFromPointer,
  describeSplit, normalizeOrientation, frameWidthFor, VIEWPORT_PRESETS, SNAP_POINTS
} from './image-comparator.js';

function fakeEl() {
  const attrs = {};
  const listeners = {};
  const styles = {};
  return {
    attrs, listeners, styles, textContent: '', focused: false, captured: null,
    style: { setProperty: (k, v) => { styles[k] = v; } },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => attrs[k] ?? null,
    addEventListener: (t, h) => { (listeners[t] ||= []).push(h); },
    removeEventListener: (t, h) => { listeners[t] = (listeners[t] || []).filter((x) => x !== h); },
    getBoundingClientRect: () => ({ left: 100, right: 500, top: 50, bottom: 250, width: 400, height: 200 }),
    setPointerCapture(id) { this.captured = id; },
    releasePointerCapture() { this.captured = null; },
    focus() { this.focused = true; },
    querySelectorAll: () => [],
    fire(type, event) { (listeners[type] || []).forEach((h) => h(event)); }
  };
}

function build(options) {
  const root = fakeEl();
  const frame = fakeEl();
  const handle = fakeEl();
  const readout = fakeEl();
  root.querySelector = (sel) => ({
    '[data-cmp-frame]': frame, '[data-cmp-handle]': handle, '[data-cmp-readout]': readout
  }[sel] || null);
  const cmp = new SmartIotNexusComparator(root, options);
  return { root, frame, handle, readout, cmp };
}

test('clampPercent limits to 0-100 and handles junk', () => {
  assert.equal(clampPercent(-20), 0);
  assert.equal(clampPercent(140), 100);
  assert.equal(clampPercent(33.5), 33.5);
  assert.equal(clampPercent('42'), 42);
  assert.equal(clampPercent(NaN), 50);
  assert.equal(clampPercent(undefined, 10), 10);
});

test('snap helpers', () => {
  assert.deepEqual([...SNAP_POINTS], [25, 50, 75]);
  assert.equal(nearestSnap(26), 25);
  assert.equal(nearestSnap(49.5), 50);
  assert.equal(nearestSnap(60), null);
  assert.equal(stepSnap(50, 1), 75);
  assert.equal(stepSnap(50, -1), 25);
  assert.equal(stepSnap(80, 1), 100);
  assert.equal(stepSnap(10, -1), 0);
});

test('keyboard step maths: arrows, shift, page, home, end', () => {
  assert.equal(stepFromKey('ArrowRight', 50), 52);
  assert.equal(stepFromKey('ArrowLeft', 50), 48);
  assert.equal(stepFromKey('ArrowUp', 50), 52);
  assert.equal(stepFromKey('ArrowDown', 50), 48);
  assert.equal(stepFromKey('ArrowRight', 50, { shiftKey: true }), 60);
  assert.equal(stepFromKey('PageUp', 50), 60);
  assert.equal(stepFromKey('PageDown', 50), 40);
  assert.equal(stepFromKey('Home', 50), 0);
  assert.equal(stepFromKey('End', 50), 100);
  assert.equal(stepFromKey('ArrowRight', 99), 100);
  assert.equal(stepFromKey('ArrowLeft', 1), 0);
  assert.equal(stepFromKey('Tab', 50), null);
});

test('keyboard maths respects RTL and vertical orientation', () => {
  assert.equal(stepFromKey('ArrowLeft', 50, { rtl: true }), 52);
  assert.equal(stepFromKey('ArrowRight', 50, { rtl: true }), 48);
  assert.equal(stepFromKey('ArrowDown', 50, { orientation: 'vertical' }), 52);
  assert.equal(stepFromKey('ArrowUp', 50, { orientation: 'vertical' }), 48);
  // RTL does not flip a vertical split
  assert.equal(stepFromKey('ArrowRight', 50, { orientation: 'vertical', rtl: true }), 52);
});

test('pointer maths on both axes and in RTL', () => {
  const rect = { left: 100, right: 500, top: 50, bottom: 250, width: 400, height: 200 };
  assert.equal(percentFromPointer(300, 0, rect), 50);
  assert.equal(percentFromPointer(0, 0, rect), 0);
  assert.equal(percentFromPointer(900, 0, rect), 100);
  assert.equal(percentFromPointer(400, 0, rect, { rtl: true }), 25);
  assert.equal(percentFromPointer(0, 100, rect, { orientation: 'vertical' }), 25);
  assert.equal(percentFromPointer(0, 999, rect, { orientation: 'vertical' }), 100);
  assert.equal(percentFromPointer(10, 10, { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }), 50);
});

test('viewport presets and orientation normalising', () => {
  assert.deepEqual(Object.keys(VIEWPORT_PRESETS), ['desktop', 'tablet', 'mobile']);
  assert.equal(frameWidthFor('mobile'), 390);
  assert.equal(frameWidthFor('tablet'), 768);
  assert.equal(frameWidthFor('nope'), VIEWPORT_PRESETS.desktop.width);
  assert.equal(normalizeOrientation('vertical'), 'vertical');
  assert.equal(normalizeOrientation('diagonal'), 'horizontal');
  assert.equal(describeSplit(40), 'Legacy 40 percent, redesigned 60 percent');
});

test('setSplitPercent clamps and updates ARIA, CSS vars and readout', () => {
  const { cmp, handle, root, readout } = build({ initial: 50 });
  assert.equal(cmp.setSplitPercent(180), 100);
  assert.equal(handle.attrs['aria-valuenow'], '100');
  assert.equal(handle.attrs.role, 'slider');
  assert.equal(handle.attrs['aria-valuemin'], '0');
  assert.equal(handle.attrs['aria-valuemax'], '100');
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  assert.equal(handle.attrs['aria-valuetext'], 'Legacy 100 percent, redesigned 0 percent');
  assert.equal(root.styles['--split'], '100%');
  assert.equal(readout.textContent, '100% legacy / 0% redesigned');
  assert.equal(cmp.setSplitPercent(-5), 0);
  assert.equal(cmp.setSplitPercent('abc'), 0);
  assert.equal(cmp.setSplitPercent(26, { snap: true }), 25);
});

test('handlePointerMove maps clientX / clientY and snaps', () => {
  const { cmp } = build();
  assert.equal(cmp.handlePointerMove(300), 50);
  assert.equal(cmp.handlePointerMove(400), 75);
  assert.equal(cmp.handlePointerMove(250, 0, { snap: false }), 37.5);
  cmp.setOrientation('vertical');
  assert.equal(cmp.handlePointerMove(0, 100), 25);
});

test('RTL pointer mapping', () => {
  const { cmp, root } = build({ rtl: true });
  assert.equal(cmp.handlePointerMove(400), 25);
  assert.equal(root.attrs['data-dir'], 'rtl');
});

test('viewport presets and orientation update the root', () => {
  const { cmp, root } = build();
  cmp.setViewport('mobile');
  assert.equal(root.styles['--frame-width'], '390px');
  assert.equal(root.attrs['data-viewport'], 'mobile');
  cmp.setViewport('bogus');
  assert.equal(cmp.viewport, 'mobile');
  assert.equal(cmp.toggleOrientation(), 'vertical');
  assert.equal(root.attrs['data-orientation'], 'vertical');
  assert.equal(cmp.toggleOrientation(), 'horizontal');
});

test('bindKeyboardControls responds to keys and prevents default', () => {
  const { cmp, handle } = build({ initial: 50 });
  cmp.bindKeyboardControls();
  let prevented = 0;
  const press = (key, extra = {}) => handle.fire('keydown', { key, preventDefault: () => { prevented += 1; }, ...extra });
  press('ArrowRight');
  assert.equal(cmp.percent, 52);
  press('ArrowLeft', { shiftKey: true });
  assert.equal(cmp.percent, 42);
  press('End');
  assert.equal(cmp.percent, 100);
  press('Home');
  assert.equal(cmp.percent, 0);
  press('PageUp');
  assert.equal(cmp.percent, 10);
  press('a');
  assert.equal(cmp.percent, 10);
  assert.equal(prevented, 5);
});

test('pointer drag uses capture, moves and releases', () => {
  const { cmp, frame, handle } = build();
  cmp.bindPointerControls();
  frame.fire('pointermove', { clientX: 400, clientY: 0 });
  assert.equal(cmp.percent, 50, 'no move before pointerdown');
  frame.fire('pointerdown', { button: 0, pointerId: 7, clientX: 300, clientY: 0 });
  assert.equal(cmp.dragging, true);
  assert.equal(frame.captured, 7);
  assert.equal(handle.focused, true);
  frame.fire('pointermove', { clientX: 400, clientY: 0, shiftKey: true });
  assert.equal(cmp.percent, 75);
  frame.fire('pointermove', { clientX: 370, clientY: 0, shiftKey: true });
  assert.equal(cmp.percent, 67.5);
  frame.fire('pointerup', { pointerId: 7 });
  assert.equal(cmp.dragging, false);
  assert.equal(frame.captured, null);
  frame.fire('pointermove', { clientX: 120, clientY: 0 });
  assert.equal(cmp.percent, 67.5);
});

test('destroy removes listeners', () => {
  const { cmp, handle } = build();
  cmp.bindKeyboardControls();
  cmp.destroy();
  handle.fire('keydown', { key: 'End', preventDefault() {} });
  assert.equal(cmp.percent, 50);
});

test('IoT console presets carry control room, tablet and handheld widths', () => {
  assert.equal(VIEWPORT_PRESETS.desktop.label, 'Control room');
  assert.equal(VIEWPORT_PRESETS.tablet.width, 768);
  assert.equal(VIEWPORT_PRESETS.mobile.width, 390);
  assert.equal(frameWidthFor('handheld'), VIEWPORT_PRESETS.desktop.width);
});

test('describeSplit rounds and clamps for the legacy and redesigned screens', () => {
  assert.equal(describeSplit(0), 'Legacy 0 percent, redesigned 100 percent');
  assert.equal(describeSplit(99.6), 'Legacy 100 percent, redesigned 0 percent');
  assert.equal(describeSplit(-20), 'Legacy 0 percent, redesigned 100 percent');
  assert.equal(describeSplit('abc'), 'Legacy 50 percent, redesigned 50 percent');
});

test('keyboard maths is symmetric: a step up then a step down returns to the start', () => {
  for (const start of [10, 33.3, 50, 90]) {
    const up = stepFromKey('ArrowRight', start);
    assert.equal(stepFromKey('ArrowLeft', up), start);
  }
  assert.equal(stepFromKey('ArrowRight', 100), 100);
  assert.equal(stepFromKey('ArrowLeft', 0), 0);
});
