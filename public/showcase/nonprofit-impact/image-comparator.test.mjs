import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NonprofitImpactComparator, clampPercent, nearestSnap, stepSnap, stepFromKey, percentFromPointer,
  describeSplit, readoutText, normalizeOrientation, frameWidthFor, isRtl,
  VIEWPORT_PRESETS, SNAP_POINTS, KEY_STEP, DEFAULT_PERCENT, LABELS
} from './image-comparator.js';

function fakeEl() {
  const attrs = {};
  const listeners = {};
  const styles = {};
  return {
    attrs, listeners, styles, textContent: '', focused: false, captured: null, groups: {},
    style: { setProperty: (k, v) => { styles[k] = v; } },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => attrs[k] ?? null,
    addEventListener: (t, h) => { (listeners[t] ||= []).push(h); },
    removeEventListener: (t, h) => { listeners[t] = (listeners[t] || []).filter((x) => x !== h); },
    getBoundingClientRect: () => ({ left: 100, right: 500, top: 50, bottom: 250, width: 400, height: 200 }),
    setPointerCapture(id) { this.captured = id; },
    releasePointerCapture() { this.captured = null; },
    focus() { this.focused = true; },
    querySelectorAll(sel) { return this.groups[sel] || []; },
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
  const cmp = new NonprofitImpactComparator(root, options);
  return { root, frame, handle, readout, cmp };
}

test('constants match the documented configuration', () => {
  assert.equal(KEY_STEP, 5);
  assert.equal(DEFAULT_PERCENT, 60);
  assert.deepEqual([...SNAP_POINTS], [25, 50, 75]);
  assert.deepEqual({ ...LABELS }, { before: 'cleared', after: 'restored' });
});

test('clampPercent limits to 0-100 and survives junk input', () => {
  assert.equal(clampPercent(-20), 0);
  assert.equal(clampPercent(140), 100);
  assert.equal(clampPercent(0), 0);
  assert.equal(clampPercent(100), 100);
  assert.equal(clampPercent(33.5), 33.5);
  assert.equal(clampPercent('42'), 42);
  assert.equal(clampPercent(NaN), DEFAULT_PERCENT);
  assert.equal(clampPercent(Infinity, 10), 10);
  assert.equal(clampPercent(null, 10), 10);
  assert.equal(clampPercent(undefined, 10), 10);
  assert.equal(clampPercent({}, 7), 7);
});

test('nearestSnap and stepSnap', () => {
  assert.equal(nearestSnap(26), 25);
  assert.equal(nearestSnap(49.5), 50);
  assert.equal(nearestSnap(77), 75);
  assert.equal(nearestSnap(60), null);
  assert.equal(nearestSnap(0), null);
  assert.equal(nearestSnap(50, [], 2), null);
  assert.equal(stepSnap(50, 1), 75);
  assert.equal(stepSnap(50, -1), 25);
  assert.equal(stepSnap(30, 1), 50);
  assert.equal(stepSnap(80, 1), 100);
  assert.equal(stepSnap(10, -1), 0);
  assert.equal(stepSnap(25, -1), 0);
});

test('keyboard maths: arrows, shift, page, home, end and clamping', () => {
  assert.equal(stepFromKey('ArrowRight', 50), 50 + KEY_STEP);
  assert.equal(stepFromKey('ArrowLeft', 50), 50 - KEY_STEP);
  assert.equal(stepFromKey('ArrowUp', 50), 50 + KEY_STEP);
  assert.equal(stepFromKey('ArrowDown', 50), 50 - KEY_STEP);
  assert.equal(stepFromKey('ArrowRight', 50, { shiftKey: true }), 60);
  assert.equal(stepFromKey('ArrowLeft', 50, { shiftKey: true }), 40);
  assert.equal(stepFromKey('PageUp', 50), 60);
  assert.equal(stepFromKey('PageDown', 50), 40);
  assert.equal(stepFromKey('Home', 50), 0);
  assert.equal(stepFromKey('End', 50), 100);
  assert.equal(stepFromKey('ArrowRight', 99.5), 100);
  assert.equal(stepFromKey('ArrowLeft', 0.5), 0);
  assert.equal(stepFromKey('PageUp', 95), 100);
  assert.equal(stepFromKey('PageDown', 4), 0);
  assert.equal(stepFromKey('Tab', 50), null);
  assert.equal(stepFromKey('a', 50), null);
  assert.equal(stepFromKey('Enter', 50), null);
});

test('keyboard maths respects RTL and vertical orientation', () => {
  assert.equal(stepFromKey('ArrowLeft', 50, { rtl: true }), 50 + KEY_STEP);
  assert.equal(stepFromKey('ArrowRight', 50, { rtl: true }), 50 - KEY_STEP);
  assert.equal(stepFromKey('ArrowDown', 50, { orientation: 'vertical' }), 50 + KEY_STEP);
  assert.equal(stepFromKey('ArrowUp', 50, { orientation: 'vertical' }), 50 - KEY_STEP);
  // RTL never flips a vertical split
  assert.equal(stepFromKey('ArrowRight', 50, { orientation: 'vertical', rtl: true }), 50 + KEY_STEP);
});

test('pointer maths on both axes and in RTL', () => {
  const rect = { left: 100, right: 500, top: 50, bottom: 250, width: 400, height: 200 };
  assert.equal(percentFromPointer(300, 0, rect), 50);
  assert.equal(percentFromPointer(0, 0, rect), 0);
  assert.equal(percentFromPointer(900, 0, rect), 100);
  assert.equal(percentFromPointer(400, 0, rect, { rtl: true }), 25);
  assert.equal(percentFromPointer(0, 100, rect, { orientation: 'vertical' }), 25);
  assert.equal(percentFromPointer(0, 999, rect, { orientation: 'vertical' }), 100);
  assert.equal(percentFromPointer(0, -40, rect, { orientation: 'vertical' }), 0);
  assert.equal(percentFromPointer(10, 10, { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }), 50);
  assert.equal(percentFromPointer(10, 10, null), 50);
});

test('viewport presets, orientation and wording helpers', () => {
  assert.deepEqual(Object.keys(VIEWPORT_PRESETS), ['desktop', 'tablet', 'mobile']);
  assert.equal(frameWidthFor('desktop'), 1100);
  assert.equal(frameWidthFor('tablet'), 760);
  assert.equal(frameWidthFor('mobile'), 390);
  assert.equal(frameWidthFor('nope'), 1100);
  assert.equal(normalizeOrientation('vertical'), 'vertical');
  assert.equal(normalizeOrientation('diagonal'), 'horizontal');
  assert.equal(normalizeOrientation(undefined), 'horizontal');
  assert.equal(describeSplit(40), 'Cleared 40 percent, restored 60 percent');
  assert.equal(describeSplit(250), 'Cleared 100 percent, restored 0 percent');
  assert.equal(readoutText(25), '25% cleared / 75% restored');
  assert.equal(isRtl(null), false);
  assert.equal(isRtl({}), false);
  assert.equal(isRtl({ closest: () => ({ getAttribute: () => 'rtl' }) }), true);
  assert.equal(isRtl({ closest: () => null }), false);
});

test('constructor starts at the default split and clamps the initial option', () => {
  assert.equal(build().cmp.percent, DEFAULT_PERCENT);
  assert.equal(build({ initial: 300 }).cmp.percent, 100);
  assert.equal(build({ initial: 'x' }).cmp.percent, DEFAULT_PERCENT);
  assert.equal(build({ viewport: 'tablet' }).cmp.viewport, 'tablet');
  assert.equal(build({ viewport: 'huge' }).cmp.viewport, 'desktop');
});

test('setSplitPercent clamps and publishes ARIA, CSS variables and readout', () => {
  const { cmp, handle, root, readout } = build({ initial: 50 });
  assert.equal(cmp.setSplitPercent(180), 100);
  assert.equal(handle.attrs['aria-valuenow'], '100');
  assert.equal(handle.attrs.role, 'slider');
  assert.equal(handle.attrs['aria-valuemin'], '0');
  assert.equal(handle.attrs['aria-valuemax'], '100');
  assert.equal(handle.attrs['aria-orientation'], 'horizontal');
  assert.equal(handle.attrs['aria-valuetext'], 'Cleared 100 percent, restored 0 percent');
  assert.equal(root.styles['--split'], '100%');
  assert.equal(readout.textContent, '100% cleared / 0% restored');
  assert.equal(cmp.setSplitPercent(-5), 0);
  assert.equal(cmp.setSplitPercent('abc'), 0, 'junk keeps the current value');
  assert.equal(cmp.setSplitPercent(26, { snap: true }), 25);
  assert.equal(cmp.setSplitPercent(26), 26);
  assert.equal(cmp.snapTo(75), 75);
});

test('same inputs always give the same output', () => {
  const a = build({ initial: 37 });
  const b = build({ initial: 37 });
  [10, 63.2, 99, 0].forEach((v) => {
    assert.equal(a.cmp.setSplitPercent(v), b.cmp.setSplitPercent(v));
  });
  assert.deepEqual(a.handle.attrs, b.handle.attrs);
  assert.deepEqual(a.root.styles, b.root.styles);
});

test('handlePointerMove maps clientX / clientY and snaps near the presets', () => {
  const { cmp } = build();
  assert.equal(cmp.handlePointerMove(300), 50);
  assert.equal(cmp.handlePointerMove(400), 75);
  assert.equal(cmp.handlePointerMove(250, 0, { snap: false }), 37.5);
  assert.equal(cmp.handlePointerMove(-500), 0);
  assert.equal(cmp.handlePointerMove(9000), 100);
  cmp.setOrientation('vertical');
  assert.equal(cmp.handlePointerMove(0, 100), 25);
});

test('RTL pointer mapping', () => {
  const { cmp, root } = build({ rtl: true });
  assert.equal(cmp.handlePointerMove(400), 25);
  assert.equal(root.attrs['data-dir'], 'rtl');
});

test('viewport presets and orientation update the root', () => {
  const { cmp, root, handle } = build();
  cmp.setViewport('mobile');
  assert.equal(root.styles['--frame-width'], '390px');
  assert.equal(root.attrs['data-viewport'], 'mobile');
  cmp.setViewport('bogus');
  assert.equal(cmp.viewport, 'mobile');
  assert.equal(cmp.toggleOrientation(), 'vertical');
  assert.equal(root.attrs['data-orientation'], 'vertical');
  assert.equal(handle.attrs['aria-orientation'], 'vertical');
  assert.equal(cmp.toggleOrientation(), 'horizontal');
});

test('bindKeyboardControls responds to keys and only prevents default for handled ones', () => {
  const { cmp, handle } = build({ initial: 50 });
  cmp.bindKeyboardControls();
  let prevented = 0;
  const press = (key, extra = {}) => handle.fire('keydown', { key, preventDefault: () => { prevented += 1; }, ...extra });
  press('ArrowRight');
  assert.equal(cmp.percent, 50 + KEY_STEP);
  press('ArrowLeft', { shiftKey: true });
  assert.equal(cmp.percent, 50 + KEY_STEP - 10);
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
  const { cmp, frame, handle } = build({ initial: 50 });
  cmp.bindPointerControls();
  frame.fire('pointermove', { clientX: 400, clientY: 0 });
  assert.equal(cmp.percent, 50, 'no move before pointerdown');
  frame.fire('pointerdown', { button: 2, pointerId: 3, clientX: 400, clientY: 0 });
  assert.equal(cmp.dragging, false, 'right button does not start a drag');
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
  assert.equal(cmp.percent, 67.5, 'no move after release');
});

test('bindControls wires snap, viewport and orientation buttons', () => {
  const { cmp, root } = build({ initial: 50 });
  const btn = (name, value) => {
    const el = fakeEl();
    el.attrs[name] = value;
    return el;
  };
  const snap = btn('data-cmp-snap', '25');
  const view = btn('data-cmp-viewport', 'tablet');
  const orient = btn('data-cmp-orientation', '');
  root.groups = {
    '[data-cmp-snap]': [snap], '[data-cmp-viewport]': [view], '[data-cmp-orientation]': [orient]
  };
  cmp.bindControls();
  snap.fire('click', {});
  assert.equal(cmp.percent, 25);
  assert.equal(snap.attrs['aria-pressed'], 'true');
  view.fire('click', {});
  assert.equal(cmp.viewport, 'tablet');
  assert.equal(view.attrs['aria-pressed'], 'true');
  orient.fire('click', {});
  assert.equal(cmp.orientation, 'vertical');
  assert.equal(orient.attrs['aria-pressed'], 'true');
});

test('destroy removes listeners', () => {
  const { cmp, handle, frame } = build({ initial: 50 });
  cmp.bindKeyboardControls();
  cmp.bindPointerControls();
  cmp.destroy();
  handle.fire('keydown', { key: 'End', preventDefault() {} });
  frame.fire('pointerdown', { button: 0, pointerId: 1, clientX: 400, clientY: 0 });
  assert.equal(cmp.percent, 50);
  assert.equal(cmp.dragging, false);
});
