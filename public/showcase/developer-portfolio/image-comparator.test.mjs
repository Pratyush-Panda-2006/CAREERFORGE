import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DeveloperPortfolioComparator,
  clampPercent,
  snapToNearest,
  pointerToPercent,
  keyboardTarget,
  resolveViewport,
  describeSplit,
  normalizeOrientation,
  VIEWPORT_PRESETS,
  SNAP_POINTS
} from './image-comparator.js';

function makeStubs(rect = { left: 100, top: 50, width: 400, height: 200 }) {
  const attrs = {};
  const styles = {};
  const handlers = {};
  const classes = new Set();
  const stage = {
    getBoundingClientRect: () => rect,
    style: { setProperty: (k, v) => { styles[k] = v; } },
    setAttribute: (k, v) => { attrs.stage = { ...(attrs.stage || {}), [k]: v }; },
    addEventListener: (t, fn) => { handlers[t] = fn; },
    removeEventListener: (t) => { delete handlers[t]; },
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
    captured: null,
    setPointerCapture(id) { this.captured = id; },
    releasePointerCapture() { this.captured = null; }
  };
  const handleAttrs = {};
  const handleHandlers = {};
  const handle = {
    setAttribute: (k, v) => { handleAttrs[k] = v; },
    addEventListener: (t, fn) => { handleHandlers[t] = fn; },
    removeEventListener: () => {}
  };
  const readout = { textContent: '' };
  const frame = { style: { setProperty: (k, v) => { styles[k] = v; } } };
  return { stage, handle, readout, frame, attrs, styles, handlers, handleAttrs, handleHandlers, classes };
}

describe('clampPercent', () => {
  it('keeps values in 0-100', () => {
    assert.equal(clampPercent(-20), 0);
    assert.equal(clampPercent(140), 100);
    assert.equal(clampPercent(37.5), 37.5);
  });
  it('falls back for non-numeric input', () => {
    assert.equal(clampPercent('abc'), 50);
    assert.equal(clampPercent(undefined, 10), 10);
    assert.equal(clampPercent(NaN, 30), 30);
    assert.equal(clampPercent('', 20), 20);
    assert.equal(clampPercent('64'), 64);
  });
});

describe('snapToNearest', () => {
  it('snaps within the threshold only', () => {
    assert.equal(snapToNearest(26.5), 25);
    assert.equal(snapToNearest(48), 50);
    assert.equal(snapToNearest(99), 100);
    assert.equal(snapToNearest(37), 37);
  });
  it('supports custom points and threshold', () => {
    assert.equal(snapToNearest(40, [33, 66], 10), 33);
    assert.equal(snapToNearest(40, [33, 66], 2), 40);
    assert.deepEqual([...SNAP_POINTS], [0, 25, 50, 75, 100]);
  });
});

describe('pointerToPercent', () => {
  it('maps coordinates and clamps outside the stage', () => {
    assert.equal(pointerToPercent(300, 100, 400), 50);
    assert.equal(pointerToPercent(50, 100, 400), 0);
    assert.equal(pointerToPercent(900, 100, 400), 100);
  });
  it('returns null without a usable size', () => {
    assert.equal(pointerToPercent(10, 0, 0), null);
    assert.equal(pointerToPercent(NaN, 0, 100), null);
  });
});

describe('keyboardTarget', () => {
  it('steps horizontally and clamps', () => {
    assert.equal(keyboardTarget('ArrowRight', 50), 52);
    assert.equal(keyboardTarget('ArrowLeft', 50), 48);
    assert.equal(keyboardTarget('ArrowLeft', 1), 0);
    assert.equal(keyboardTarget('ArrowRight', 99), 100);
    assert.equal(keyboardTarget('ArrowUp', 50), 52);
    assert.equal(keyboardTarget('ArrowDown', 50), 48);
  });
  it('handles page/home/end', () => {
    assert.equal(keyboardTarget('PageUp', 50), 60);
    assert.equal(keyboardTarget('PageDown', 5), 0);
    assert.equal(keyboardTarget('Home', 50), 0);
    assert.equal(keyboardTarget('End', 50), 100);
  });
  it('follows the divider in vertical orientation', () => {
    assert.equal(keyboardTarget('ArrowDown', 50, { orientation: 'vertical' }), 52);
    assert.equal(keyboardTarget('ArrowUp', 50, { orientation: 'vertical' }), 48);
  });
  it('honours custom steps and ignores other keys', () => {
    assert.equal(keyboardTarget('ArrowRight', 50, { step: 5 }), 55);
    assert.equal(keyboardTarget('PageUp', 50, { largeStep: 25 }), 75);
    assert.equal(keyboardTarget('Enter', 50), null);
    assert.equal(keyboardTarget('a', 50), null);
  });
});

describe('viewport presets and orientation', () => {
  it('resolves known presets and falls back to desktop', () => {
    assert.equal(resolveViewport('mobile').width, 390);
    assert.equal(resolveViewport('tablet').width, 768);
    assert.equal(resolveViewport('desktop').width, null);
    assert.equal(resolveViewport('watch').name, 'desktop');
    assert.equal(resolveViewport('__proto__').name, 'desktop');
    assert.deepEqual(Object.keys(VIEWPORT_PRESETS), ['mobile', 'tablet', 'desktop']);
  });
  it('normalizes orientation', () => {
    assert.equal(normalizeOrientation('vertical'), 'vertical');
    assert.equal(normalizeOrientation('diagonal'), 'horizontal');
    assert.equal(normalizeOrientation(undefined), 'horizontal');
  });
  it('describes the split for assistive tech', () => {
    assert.match(describeSplit(62), /Plain HTML 62%.*terminal theme 38%/);
    assert.match(describeSplit(10, 'vertical'), /above the divider/);
  });
});

describe('DeveloperPortfolioComparator', () => {
  it('setSplitPercent clamps, snaps on request and updates the DOM state', () => {
    const s = makeStubs();
    const cmp = new DeveloperPortfolioComparator(s, { initial: 50 });
    assert.equal(s.styles['--split'], '50%');
    assert.equal(cmp.setSplitPercent(130), 100);
    assert.equal(cmp.setSplitPercent(-5), 0);
    assert.equal(cmp.setSplitPercent(48, { snap: true }), 50);
    assert.equal(cmp.setSplitPercent(48), 48);
    assert.equal(s.handleAttrs.role, 'slider');
    assert.equal(s.handleAttrs['aria-valuenow'], '48');
    assert.equal(s.handleAttrs['aria-valuemin'], '0');
    assert.equal(s.handleAttrs['aria-valuemax'], '100');
    assert.match(s.handleAttrs['aria-valuetext'], /48%/);
    assert.match(s.readout.textContent, /48% plain/);
  });

  it('handlePointerMove maps clientX in horizontal and clientY in vertical mode', () => {
    const s = makeStubs();
    const cmp = new DeveloperPortfolioComparator(s);
    assert.equal(cmp.handlePointerMove(200, 0), 25);
    assert.equal(cmp.handlePointerMove(0, 0), 0);
    cmp.setOrientation('vertical');
    assert.equal(s.attrs.stage['data-orientation'], 'vertical');
    assert.equal(s.handleAttrs['aria-orientation'], 'vertical');
    assert.equal(cmp.handlePointerMove(0, 150), 50);
  });

  it('keyboard controls prevent default only for handled keys', () => {
    const s = makeStubs();
    const cmp = new DeveloperPortfolioComparator(s, { initial: 50 });
    cmp.bindKeyboardControls();
    let prevented = 0;
    const press = (key) => s.handleHandlers.keydown({ key, preventDefault: () => { prevented++; } });
    press('ArrowRight');
    assert.equal(cmp.percent, 52);
    press('End');
    assert.equal(cmp.percent, 100);
    press('Home');
    assert.equal(cmp.percent, 0);
    press('PageUp');
    assert.equal(cmp.percent, 10);
    press('Tab');
    assert.equal(cmp.percent, 10);
    assert.equal(prevented, 4);
  });

  it('pointer drag uses pointer capture and snaps on release', () => {
    const s = makeStubs();
    const cmp = new DeveloperPortfolioComparator(s, { initial: 50 });
    cmp.bindPointerControls();
    s.handlers.pointerdown({ pointerId: 7, clientX: 100, clientY: 0, button: 0 });
    assert.equal(s.stage.captured, 7);
    assert.ok(s.classes.has('is-dragging'));
    s.handlers.pointermove({ clientX: 208, clientY: 0 });
    assert.equal(cmp.percent, 27);
    s.handlers.pointerup({ pointerId: 7 });
    assert.equal(s.stage.captured, null);
    assert.equal(cmp.percent, 25);
    assert.ok(!s.classes.has('is-dragging'));
    // moves after release are ignored
    s.handlers.pointermove({ clientX: 400, clientY: 0 });
    assert.equal(cmp.percent, 25);
  });

  it('does not snap on release when snapping is off', () => {
    const s = makeStubs();
    const cmp = new DeveloperPortfolioComparator(s, { snap: false });
    cmp.bindPointerControls();
    s.handlers.pointerdown({ pointerId: 1, clientX: 208, clientY: 0, button: 0 });
    s.handlers.pointerup({ pointerId: 1 });
    assert.equal(cmp.percent, 27);
  });

  it('viewport presets drive the frame width', () => {
    const s = makeStubs();
    const cmp = new DeveloperPortfolioComparator(s);
    cmp.setViewport('mobile');
    assert.equal(s.styles['--frame-width'], '390px');
    cmp.setViewport('desktop');
    assert.equal(s.styles['--frame-width'], '100%');
  });
});
