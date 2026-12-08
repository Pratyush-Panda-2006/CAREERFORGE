import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SupplyChainLogisticsComparator, clampPercent, nearestSnap, stepSnap, stepFromKey, percentFromPointer, describeSplit, readoutText,
  normalizeOrientation, frameWidthFor, isRtl, initComparators,
  VIEWPORT_PRESETS, SNAP_POINTS, SNAP_THRESHOLD, KEY_STEP, KEY_STEP_LARGE, DEFAULT_PERCENT, DEFAULT_ORIENTATION, LABELS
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

function build(options = {}) {
  const root = fakeEl();
  const frame = fakeEl();
  const handle = fakeEl();
  const readout = fakeEl();
  root.querySelector = (sel) => ({
    '[data-cmp-frame]': frame, '[data-cmp-handle]': handle, '[data-cmp-readout]': readout
  }[sel] || null);
  const cmp = new SupplyChainLogisticsComparator(root, options);
  return { root, frame, handle, readout, cmp };
}

test('project constants match the design', () => {
  assert.equal(KEY_STEP, 4);
  assert.equal(KEY_STEP_LARGE, 12);
  assert.equal(SNAP_THRESHOLD, 3);
  assert.equal(DEFAULT_PERCENT, 40);
  assert.equal(DEFAULT_ORIENTATION, 'horizontal');
  assert.deepEqual(LABELS, {"before":"Sheet","after":"Map"});
  assert.deepEqual([...SNAP_POINTS], [25, 50, 75]);
  assert.deepEqual(Object.keys(VIEWPORT_PRESETS), ['desktop', 'tablet', 'mobile']);
});

test('clampPercent limits to 0-100 and survives junk input', () => {
  assert.equal(clampPercent(-20), 0);
  assert.equal(clampPercent(140), 100);
  assert.equal(clampPercent(33.5), 33.5);
  assert.equal(clampPercent('42'), 42);
  assert.equal(clampPercent(NaN), DEFAULT_PERCENT);
  assert.equal(clampPercent(undefined, 10), 10);
  assert.equal(clampPercent(Infinity, 7), 7);
  assert.equal(clampPercent(null, 3), 3);
  assert.equal(clampPercent(0), 0);
  assert.equal(clampPercent(100), 100);
});

test('nearestSnap respects the threshold and picks the closest point', () => {
  assert.equal(nearestSnap(25 + SNAP_THRESHOLD), 25);
  assert.equal(nearestSnap(50 - SNAP_THRESHOLD), 50);
  assert.equal(nearestSnap(50 + SNAP_THRESHOLD + 0.5), null);
  assert.equal(nearestSnap(12), null);
  assert.equal(nearestSnap(60, [58, 62], 5), 58);
  assert.equal(nearestSnap(10, []), null);
});

test('stepSnap walks the snap points and stops at the edges', () => {
  assert.equal(stepSnap(50, 1), 75);
  assert.equal(stepSnap(50, -1), 25);
  assert.equal(stepSnap(80, 1), 100);
  assert.equal(stepSnap(10, -1), 0);
  assert.equal(stepSnap(0, 1), 25);
  assert.equal(stepSnap(100, -1), 75);
  assert.equal(stepSnap(30, 1, [40, 20, 60]), 40);
});

test('stepFromKey: arrows, shift, page keys, home and end', () => {
  const o = { orientation: 'horizontal' };
  assert.equal(stepFromKey('ArrowRight', 50, o), 50 + KEY_STEP);
  assert.equal(stepFromKey('ArrowLeft', 50, o), 50 - KEY_STEP);
  assert.equal(stepFromKey('ArrowUp', 50, o), 50 + KEY_STEP);
  assert.equal(stepFromKey('ArrowDown', 50, o), 50 - KEY_STEP);
  assert.equal(stepFromKey('ArrowRight', 50, { ...o, shiftKey: true }), 50 + KEY_STEP_LARGE);
  assert.equal(stepFromKey('PageUp', 50, o), 50 + KEY_STEP_LARGE);
  assert.equal(stepFromKey('PageDown', 50, o), 50 - KEY_STEP_LARGE);
  assert.equal(stepFromKey('Home', 50, o), 0);
  assert.equal(stepFromKey('End', 50, o), 100);
  assert.equal(stepFromKey('ArrowRight', 99, o), 100);
  assert.equal(stepFromKey('ArrowLeft', 1, o), 0);
  assert.equal(stepFromKey('Tab', 50, o), null);
  assert.equal(stepFromKey('a', 50, o), null);
});

test('stepFromKey flips arrows for RTL and for a vertical split', () => {
  assert.equal(stepFromKey('ArrowLeft', 50, { orientation: 'horizontal', rtl: true }), 50 + KEY_STEP);
  assert.equal(stepFromKey('ArrowRight', 50, { orientation: 'horizontal', rtl: true }), 50 - KEY_STEP);
  assert.equal(stepFromKey('ArrowDown', 50, { orientation: 'vertical' }), 50 + KEY_STEP);
  assert.equal(stepFromKey('ArrowUp', 50, { orientation: 'vertical' }), 50 - KEY_STEP);
  assert.equal(stepFromKey('ArrowRight', 50, { orientation: 'vertical', rtl: true }), 50 + KEY_STEP);
  assert.equal(stepFromKey('ArrowRight', 'junk', { orientation: 'horizontal' }), DEFAULT_PERCENT + KEY_STEP);
});

test('percentFromPointer on both axes, in RTL, and with empty rects', () => {
  const rect = { left: 100, right: 500, top: 50, bottom: 250, width: 400, height: 200 };
  assert.equal(percentFromPointer(300, 0, rect, { orientation: 'horizontal' }), 50);
  assert.equal(percentFromPointer(0, 0, rect, { orientation: 'horizontal' }), 0);
  assert.equal(percentFromPointer(900, 0, rect, { orientation: 'horizontal' }), 100);
  assert.equal(percentFromPointer(400, 0, rect, { orientation: 'horizontal', rtl: true }), 25);
  assert.equal(percentFromPointer(0, 100, rect, { orientation: 'vertical' }), 25);
  assert.equal(percentFromPointer(0, 999, rect, { orientation: 'vertical' }), 100);
  assert.equal(percentFromPointer(10, 10, { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }, { orientation: 'horizontal' }), 50);
  assert.equal(percentFromPointer(10, 10, { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }, { orientation: 'vertical' }), 50);
  assert.equal(percentFromPointer(10, 10, null), 50);
});

test('describeSplit and readoutText use the project labels and are deterministic', () => {
  assert.equal(describeSplit(40), `${LABELS.before} view 40 percent, ${LABELS.after} view 60 percent`);
  assert.equal(readoutText(40), `${LABELS.before} 40% | ${LABELS.after} 60%`);
  assert.equal(describeSplit(40), describeSplit(40));
  assert.equal(describeSplit(-5), describeSplit(0));
  assert.equal(describeSplit(250), describeSplit(100));
  assert.equal(readoutText(33.4, { before: 'A', after: 'B' }), 'A 33% | B 67%');
});

test('viewport widths and orientation normalising', () => {
  assert.equal(frameWidthFor('desktop'), 1100);
  assert.equal(frameWidthFor('tablet'), 820);
  assert.equal(frameWidthFor('mobile'), 400);
  assert.equal(frameWidthFor('nope'), 1100);
  assert.equal(normalizeOrientation('vertical'), 'vertical');
  assert.equal(normalizeOrientation('diagonal'), 'horizontal');
  assert.equal(normalizeOrientation(undefined), 'horizontal');
});

test('isRtl reads the closest dir attribute', () => {
  assert.equal(isRtl(null), false);
  assert.equal(isRtl({}), false);
  assert.equal(isRtl({ closest: () => null }), false);
  assert.equal(isRtl({ closest: () => ({ getAttribute: () => 'rtl' }) }), true);
  assert.equal(isRtl({ closest: () => ({ getAttribute: () => 'ltr' }) }), false);
});

test('constructor starts from the project defaults', () => {
  const { cmp, handle, root, readout } = build();
  assert.equal(cmp.percent, DEFAULT_PERCENT);
  assert.equal(cmp.orientation, DEFAULT_ORIENTATION);
  assert.equal(cmp.viewport, 'desktop');
  assert.equal(handle.attrs['aria-valuenow'], String(DEFAULT_PERCENT));
  assert.equal(handle.attrs['aria-orientation'], DEFAULT_ORIENTATION);
  assert.equal(root.styles['--split'], `${DEFAULT_PERCENT}%`);
  assert.equal(root.styles['--frame-width'], '1100px');
  assert.equal(readout.textContent, readoutText(DEFAULT_PERCENT));
});

test('constructor honours explicit options', () => {
  const { cmp, root } = build({ initial: 80, orientation: 'vertical', viewport: 'mobile', rtl: true, prefersReducedMotion: true });
  assert.equal(cmp.percent, 80);
  assert.equal(cmp.orientation, 'vertical');
  assert.equal(root.attrs['data-viewport'], 'mobile');
  assert.equal(root.attrs['data-dir'], 'rtl');
  assert.equal(root.attrs['data-reduced-motion'], 'true');
  assert.equal(build({ initial: 'oops' }).cmp.percent, DEFAULT_PERCENT);
  assert.equal(build({ viewport: 'bogus' }).cmp.viewport, 'desktop');
});

test('setSplitPercent clamps and updates ARIA, CSS variable and readout', () => {
  const { cmp, handle, root, readout } = build();
  assert.equal(cmp.setSplitPercent(180), 100);
  assert.equal(handle.attrs['aria-valuenow'], '100');
  assert.equal(handle.attrs.role, 'slider');
  assert.equal(handle.attrs['aria-valuemin'], '0');
  assert.equal(handle.attrs['aria-valuemax'], '100');
  assert.equal(handle.attrs['aria-valuetext'], describeSplit(100));
  assert.equal(root.styles['--split'], '100%');
  assert.equal(readout.textContent, readoutText(100));
  assert.equal(cmp.setSplitPercent(-5), 0);
  assert.equal(cmp.setSplitPercent('abc'), 0, 'junk keeps the last value');
  assert.equal(cmp.setSplitPercent(26, { snap: true }), 25);
  assert.equal(cmp.setSplitPercent(26), 26);
  assert.equal(cmp.setSplitPercent(37.46), 37.46);
  assert.equal(root.styles['--split'], '37.5%');
});

test('handlePointerMove maps clientX and clientY and snaps', () => {
  const { cmp } = build({ orientation: 'horizontal' });
  assert.equal(cmp.handlePointerMove(300), 50);
  assert.equal(cmp.handlePointerMove(400), 75);
  assert.equal(cmp.handlePointerMove(250, 0, { snap: false }), 37.5);
  cmp.setOrientation('vertical');
  assert.equal(cmp.handlePointerMove(0, 100), 25);
  assert.equal(cmp.handlePointerMove(0, 130, { snap: false }), 40);
});

test('RTL pointer mapping mirrors the horizontal axis only', () => {
  const { cmp, root } = build({ rtl: true, orientation: 'horizontal' });
  assert.equal(cmp.handlePointerMove(400), 25);
  assert.equal(root.attrs['data-dir'], 'rtl');
  cmp.setOrientation('vertical');
  assert.equal(cmp.handlePointerMove(400, 150), 50);
});

test('viewport presets, orientation toggle and reset update the root', () => {
  const { cmp, root } = build({ orientation: 'horizontal' });
  cmp.setViewport('mobile');
  assert.equal(root.styles['--frame-width'], '400px');
  assert.equal(root.attrs['data-viewport'], 'mobile');
  cmp.setViewport('bogus');
  assert.equal(cmp.viewport, 'mobile');
  assert.equal(cmp.toggleOrientation(), 'vertical');
  assert.equal(root.attrs['data-orientation'], 'vertical');
  assert.equal(cmp.toggleOrientation(), 'horizontal');
  cmp.setSplitPercent(5);
  assert.equal(cmp.reset(), DEFAULT_PERCENT);
  assert.equal(cmp.snapTo(75), 75);
});

test('bindKeyboardControls steps, prevents default and ignores other keys', () => {
  const { cmp, handle } = build({ initial: 50, orientation: 'horizontal' });
  cmp.bindKeyboardControls();
  let prevented = 0;
  const press = (key, extra = {}) => handle.fire('keydown', { key, preventDefault: () => { prevented += 1; }, ...extra });
  press('ArrowRight');
  assert.equal(cmp.percent, 50 + KEY_STEP);
  press('ArrowLeft', { shiftKey: true });
  assert.equal(cmp.percent, 50 + KEY_STEP - KEY_STEP_LARGE);
  press('End');
  assert.equal(cmp.percent, 100);
  press('Home');
  assert.equal(cmp.percent, 0);
  press('PageUp');
  assert.equal(cmp.percent, KEY_STEP_LARGE);
  press('a');
  press('Tab');
  assert.equal(cmp.percent, KEY_STEP_LARGE);
  assert.equal(prevented, 5);
  assert.equal(handle.attrs['aria-valuenow'], String(Math.round(KEY_STEP_LARGE)));
});

test('pointer drag captures, moves, snaps and releases', () => {
  const { cmp, frame, handle } = build({ orientation: 'horizontal' });
  cmp.bindPointerControls();
  frame.fire('pointermove', { clientX: 400, clientY: 0 });
  assert.equal(cmp.percent, DEFAULT_PERCENT, 'no move before pointerdown');
  frame.fire('pointerdown', { button: 2, pointerId: 1, clientX: 300, clientY: 0 });
  assert.equal(cmp.dragging, false, 'right button is ignored');
  frame.fire('pointerdown', { button: 0, pointerId: 7, clientX: 300, clientY: 0, preventDefault() {} });
  assert.equal(cmp.dragging, true);
  assert.equal(frame.captured, 7);
  assert.equal(handle.focused, true);
  assert.equal(cmp.percent, 50, 'pointerdown jumps and snaps to 50');
  frame.fire('pointermove', { clientX: 370, clientY: 0, shiftKey: true });
  assert.equal(cmp.percent, 67.5);
  frame.fire('pointermove', { clientX: 400, clientY: 0 });
  assert.equal(cmp.percent, 75);
  frame.fire('pointerup', { pointerId: 7 });
  assert.equal(cmp.dragging, false);
  assert.equal(frame.captured, null);
  frame.fire('pointermove', { clientX: 120, clientY: 0 });
  assert.equal(cmp.percent, 75, 'no move after release');
});

test('pointercancel also ends a drag', () => {
  const { cmp, frame } = build({ orientation: 'horizontal' });
  cmp.bindPointerControls();
  frame.fire('pointerdown', { button: 0, pointerId: 3, clientX: 200, clientY: 0, preventDefault() {} });
  assert.equal(cmp.dragging, true);
  frame.fire('pointercancel', { pointerId: 3 });
  assert.equal(cmp.dragging, false);
});

test('bindControls wires snap, viewport, orientation and reset buttons', () => {
  const { cmp, root } = build({ orientation: 'horizontal' });
  const mk = (attr, value) => {
    const b = fakeEl();
    b.attrs[attr] = value;
    return b;
  };
  const snap = mk('data-cmp-snap', '25');
  const vp = mk('data-cmp-viewport', 'tablet');
  const ori = mk('data-cmp-orientation', '');
  const rst = mk('data-cmp-reset', '');
  root.querySelectorAll = (sel) => ({
    '[data-cmp-snap]': [snap], '[data-cmp-viewport]': [vp], '[data-cmp-orientation]': [ori], '[data-cmp-reset]': [rst]
  }[sel] || []);
  cmp.bindControls();
  snap.fire('click', {});
  assert.equal(cmp.percent, 25);
  assert.equal(snap.attrs['aria-pressed'], 'true');
  vp.fire('click', {});
  assert.equal(cmp.viewport, 'tablet');
  assert.equal(vp.attrs['aria-pressed'], 'true');
  ori.fire('click', {});
  assert.equal(cmp.orientation, 'vertical');
  assert.equal(ori.attrs['aria-pressed'], 'true');
  rst.fire('click', {});
  assert.equal(cmp.percent, DEFAULT_PERCENT);
});

test('destroy removes listeners and initComparators is safe without a DOM', () => {
  const { cmp, handle } = build({ initial: 50 });
  cmp.bindKeyboardControls();
  cmp.destroy();
  handle.fire('keydown', { key: 'End', preventDefault() {} });
  assert.equal(cmp.percent, 50);
  assert.deepEqual(initComparators(null), []);
  const noParts = new SupplyChainLogisticsComparator({ querySelector: () => null, style: {} }, {});
  assert.equal(noParts.setSplitPercent(30), 30);
  assert.equal(noParts.handlePointerMove(10), 30);
});
