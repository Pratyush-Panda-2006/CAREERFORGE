import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DocsPortalComparator,
  clampPercent,
  snapToNearest,
  pointerToPercent,
  keyboardTarget,
  resolveViewport,
  describeSplit,
  normalizeOrientation,
  contrastRatio,
  relativeLuminance,
  wcagLevel,
  THEME_PAIRS,
  VIEWPORT_PRESETS,
  SNAP_POINTS
} from './image-comparator.js';

function makeStubs(rect = { left: 10, top: 20, width: 500, height: 300 }) {
  const stageAttrs = {};
  const styles = {};
  const stageHandlers = {};
  const handleHandlers = {};
  const handleAttrs = {};
  const classes = new Set();
  const stage = {
    getBoundingClientRect: () => rect,
    style: { setProperty: (k, v) => { styles[k] = v; } },
    setAttribute: (k, v) => { stageAttrs[k] = v; },
    addEventListener: (t, fn) => { stageHandlers[t] = fn; },
    removeEventListener: () => {},
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
    captured: null,
    setPointerCapture(id) { this.captured = id; },
    releasePointerCapture() { this.captured = null; }
  };
  const handle = {
    setAttribute: (k, v) => { handleAttrs[k] = v; },
    addEventListener: (t, fn) => { handleHandlers[t] = fn; },
    removeEventListener: () => {},
    focus() { this.focused = true; }
  };
  const readout = { textContent: '' };
  const frame = { style: { setProperty: (k, v) => { styles[k] = v; } } };
  return { stage, handle, readout, frame, styles, stageAttrs, stageHandlers, handleHandlers, handleAttrs, classes };
}

describe('clampPercent', () => {
  it('limits to 0-100', () => {
    assert.equal(clampPercent(-1), 0);
    assert.equal(clampPercent(100.0001), 100);
    assert.equal(clampPercent(0), 0);
    assert.equal(clampPercent(12.25), 12.25);
  });
  it('uses the fallback for junk', () => {
    assert.equal(clampPercent(null, 40), 0); // Number(null) === 0
    assert.equal(clampPercent('x', 40), 40);
    assert.equal(clampPercent(Infinity, 40), 40);
    assert.equal(clampPercent('  ', 40), 40);
  });
});

describe('snapToNearest', () => {
  it('snaps within 4 percent of a point', () => {
    assert.equal(snapToNearest(29), 25);
    assert.equal(snapToNearest(54), 50);
    assert.equal(snapToNearest(71), 75);
    assert.equal(snapToNearest(30), 30);
    assert.deepEqual([...SNAP_POINTS], [0, 25, 50, 75, 100]);
  });
  it('accepts custom points', () => {
    assert.equal(snapToNearest(61, [60, 90], 2), 60);
    assert.equal(snapToNearest(70, [60, 90], 2), 70);
  });
});

describe('pointerToPercent', () => {
  it('converts and clamps', () => {
    assert.equal(pointerToPercent(260, 10, 500), 50);
    assert.equal(pointerToPercent(-100, 10, 500), 0);
    assert.equal(pointerToPercent(5000, 10, 500), 100);
  });
  it('rejects empty rects', () => {
    assert.equal(pointerToPercent(5, 0, 0), null);
    assert.equal(pointerToPercent(5, 0, -3), null);
  });
});

describe('keyboardTarget (5% / 20% steps)', () => {
  it('arrows move by 5', () => {
    assert.equal(keyboardTarget('ArrowRight', 50), 55);
    assert.equal(keyboardTarget('ArrowLeft', 50), 45);
    assert.equal(keyboardTarget('ArrowLeft', 3), 0);
    assert.equal(keyboardTarget('ArrowRight', 98), 100);
  });
  it('page keys move by 20, home/end jump', () => {
    assert.equal(keyboardTarget('PageUp', 50), 70);
    assert.equal(keyboardTarget('PageDown', 50), 30);
    assert.equal(keyboardTarget('PageDown', 10), 0);
    assert.equal(keyboardTarget('Home', 80), 0);
    assert.equal(keyboardTarget('End', 20), 100);
  });
  it('vertical orientation follows the divider', () => {
    assert.equal(keyboardTarget('ArrowDown', 50, { orientation: 'vertical' }), 55);
    assert.equal(keyboardTarget('ArrowUp', 50, { orientation: 'vertical' }), 45);
    assert.equal(keyboardTarget('ArrowRight', 50, { orientation: 'vertical' }), 55);
  });
  it('ignores unrelated keys', () => {
    assert.equal(keyboardTarget(' ', 50), null);
    assert.equal(keyboardTarget('Escape', 50), null);
  });
});

describe('viewport presets, orientation, aria text', () => {
  it('has mobile, tablet and desktop', () => {
    assert.deepEqual(Object.keys(VIEWPORT_PRESETS), ['mobile', 'tablet', 'desktop']);
    assert.equal(resolveViewport('mobile').width, 390);
    assert.equal(resolveViewport('tablet').width, 768);
    assert.equal(resolveViewport('nope').name, 'desktop');
  });
  it('normalizes orientation', () => {
    assert.equal(normalizeOrientation('vertical'), 'vertical');
    assert.equal(normalizeOrientation('x'), 'horizontal');
  });
  it('describes both themes', () => {
    const t = describeSplit(70);
    assert.match(t, /Dark theme 70%/);
    assert.match(t, /light theme 30%/);
    assert.match(describeSplit(70, 'vertical'), /above the divider/);
  });
});

describe('contrast helpers', () => {
  it('computes known WCAG ratios', () => {
    assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21);
    assert.equal(contrastRatio('#777777', '#777777'), 1);
    assert.ok(Math.abs(contrastRatio('#767676', '#ffffff') - 4.54) < 0.02);
  });
  it('is symmetric and rejects bad colours', () => {
    assert.equal(contrastRatio('#123456', '#fedcba'), contrastRatio('#fedcba', '#123456'));
    assert.equal(contrastRatio('red', '#fff'), null);
    assert.equal(relativeLuminance('#zzzzzz'), null);
  });
  it('maps ratio to level', () => {
    assert.equal(wcagLevel(7), 'AAA');
    assert.equal(wcagLevel(4.5), 'AA');
    assert.equal(wcagLevel(3), 'fail');
    assert.equal(wcagLevel(null), 'n/a');
  });
  it('both portal themes pass AAA for body text', () => {
    for (const { text, bg } of Object.values(THEME_PAIRS)) {
      assert.equal(wcagLevel(contrastRatio(text, bg)), 'AAA');
    }
  });
});

describe('DocsPortalComparator', () => {
  it('setSplitPercent clamps, snaps on request, updates ARIA and readout', () => {
    const s = makeStubs();
    const cmp = new DocsPortalComparator(s, { initial: 50 });
    assert.equal(s.styles['--split'], '50%');
    assert.equal(cmp.setSplitPercent(500), 100);
    assert.equal(cmp.setSplitPercent(-9), 0);
    assert.equal(cmp.setSplitPercent(27, { snap: true }), 25);
    assert.equal(cmp.setSplitPercent(27), 27);
    assert.equal(s.handleAttrs.role, 'slider');
    assert.equal(s.handleAttrs['aria-valuenow'], '27');
    assert.match(s.handleAttrs['aria-valuetext'], /Dark theme 27%/);
    assert.match(s.readout.textContent, /27% dark \/ 73% light/);
  });

  it('handlePointerMove reads X for horizontal and Y for vertical', () => {
    const s = makeStubs();
    const cmp = new DocsPortalComparator(s);
    assert.equal(cmp.handlePointerMove(135, 9999), 25);
    cmp.setOrientation('vertical');
    assert.equal(s.handleAttrs['aria-orientation'], 'vertical');
    assert.equal(cmp.handlePointerMove(9999, 170), 50);
  });

  it('keyboard handler updates the split and swallows only handled keys', () => {
    const s = makeStubs();
    const cmp = new DocsPortalComparator(s, { initial: 40 });
    cmp.bindKeyboardControls();
    let prevented = 0;
    const press = (key) => s.handleHandlers.keydown({ key, preventDefault: () => { prevented++; } });
    press('ArrowRight');
    assert.equal(cmp.percent, 45);
    press('PageUp');
    assert.equal(cmp.percent, 65);
    press('Home');
    assert.equal(cmp.percent, 0);
    press('x');
    assert.equal(prevented, 3);
  });

  it('pointer lifecycle captures, drags and snaps on release', () => {
    const s = makeStubs();
    const cmp = new DocsPortalComparator(s);
    cmp.bindPointerControls();
    s.stageHandlers.pointerdown({ pointerId: 3, clientX: 260, clientY: 0, button: 0 });
    assert.equal(s.stage.captured, 3);
    assert.equal(s.handle.focused, true);
    s.stageHandlers.pointermove({ clientX: 140, clientY: 0 });
    assert.equal(cmp.percent, 26);
    s.stageHandlers.pointerup({ pointerId: 3 });
    assert.equal(cmp.percent, 25);
    assert.equal(s.stage.captured, null);
    s.stageHandlers.pointermove({ clientX: 500, clientY: 0 });
    assert.equal(cmp.percent, 25);
  });

  it('ignores secondary mouse buttons', () => {
    const s = makeStubs();
    const cmp = new DocsPortalComparator(s);
    cmp.bindPointerControls();
    s.stageHandlers.pointerdown({ pointerId: 1, clientX: 400, clientY: 0, button: 2 });
    assert.equal(cmp.percent, 50);
    assert.equal(cmp.dragging, false);
  });

  it('viewport presets set the frame width', () => {
    const s = makeStubs();
    const cmp = new DocsPortalComparator(s);
    cmp.setViewport('tablet');
    assert.equal(s.styles['--frame-width'], '768px');
    cmp.setViewport('desktop');
    assert.equal(s.styles['--frame-width'], '100%');
  });
});
