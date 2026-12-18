import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LegalSmartContractsComparator,
  clampPercent,
  snapToNearest,
  pointerToPercent,
  keyboardTarget,
  resolveViewport,
  describeSplit,
  normalizeOrientation,
  countRevealed,
  measureMarkers,
  VIEWPORT_PRESETS,
  SNAP_POINTS
} from './image-comparator.js';

function makeStubs(rect = { left: 0, top: 0, width: 800, height: 400 }) {
  const styles = {};
  const stageHandlers = {};
  const handleHandlers = {};
  const handleAttrs = {};
  const stageAttrs = {};
  const stage = {
    getBoundingClientRect: () => rect,
    style: { setProperty: (k, v) => { styles[k] = v; } },
    setAttribute: (k, v) => { stageAttrs[k] = v; },
    addEventListener: (t, fn) => { stageHandlers[t] = fn; },
    removeEventListener: () => {},
    classList: { toggle() {} },
    setPointerCapture(id) { this.captured = id; },
    releasePointerCapture() { this.captured = null; }
  };
  const handle = {
    setAttribute: (k, v) => { handleAttrs[k] = v; },
    addEventListener: (t, fn) => { handleHandlers[t] = fn; },
    removeEventListener: () => {},
    focus() {}
  };
  const readout = { textContent: '' };
  const changes = { textContent: '' };
  const frame = { style: { setProperty: (k, v) => { styles[k] = v; } } };
  return { stage, handle, readout, changes, frame, styles, stageHandlers, handleHandlers, handleAttrs, stageAttrs };
}

describe('clampPercent', () => {
  it('limits to 0-100 and handles junk', () => {
    assert.equal(clampPercent(-0.5), 0);
    assert.equal(clampPercent(101), 100);
    assert.equal(clampPercent(33.3), 33.3);
    assert.equal(clampPercent('zzz', 12), 12);
    assert.equal(clampPercent(undefined), 50);
    assert.equal(clampPercent('75'), 75);
  });
});

describe('snapToNearest (2% magnet)', () => {
  it('snaps only when within 2%', () => {
    assert.equal(snapToNearest(26.5), 25);
    assert.equal(snapToNearest(51.9), 50);
    assert.equal(snapToNearest(98.2), 100);
    assert.equal(snapToNearest(28), 28);
    assert.equal(snapToNearest(0.4), 0);
    assert.deepEqual([...SNAP_POINTS], [0, 25, 50, 75, 100]);
  });
});

describe('pointerToPercent', () => {
  it('maps and clamps', () => {
    assert.equal(pointerToPercent(400, 0, 800), 50);
    assert.equal(pointerToPercent(-20, 0, 800), 0);
    assert.equal(pointerToPercent(2000, 0, 800), 100);
    assert.equal(pointerToPercent(300, 100, 400), 50);
  });
  it('is null for a zero-size stage', () => {
    assert.equal(pointerToPercent(5, 0, 0), null);
    assert.equal(pointerToPercent(undefined, 0, 100), null);
  });
});

describe('keyboardTarget (1% / 10% steps)', () => {
  it('fine arrows', () => {
    assert.equal(keyboardTarget('ArrowRight', 50), 51);
    assert.equal(keyboardTarget('ArrowLeft', 50), 49);
    assert.equal(keyboardTarget('ArrowLeft', 0), 0);
    assert.equal(keyboardTarget('ArrowRight', 100), 100);
  });
  it('page and edge keys', () => {
    assert.equal(keyboardTarget('PageUp', 95), 100);
    assert.equal(keyboardTarget('PageDown', 55), 45);
    assert.equal(keyboardTarget('Home', 55), 0);
    assert.equal(keyboardTarget('End', 55), 100);
  });
  it('top / bottom orientation follows the divider', () => {
    assert.equal(keyboardTarget('ArrowDown', 50, { orientation: 'vertical' }), 51);
    assert.equal(keyboardTarget('ArrowUp', 50, { orientation: 'vertical' }), 49);
    assert.equal(keyboardTarget('ArrowLeft', 50, { orientation: 'vertical' }), 49);
  });
  it('returns null for other keys', () => {
    assert.equal(keyboardTarget('Enter', 50), null);
    assert.equal(keyboardTarget('Tab', 50), null);
  });
});

describe('presets, orientation, aria text', () => {
  it('viewport presets', () => {
    assert.deepEqual(Object.keys(VIEWPORT_PRESETS), ['mobile', 'tablet', 'desktop']);
    assert.equal(resolveViewport('mobile').width, 390);
    assert.equal(resolveViewport('tablet').width, 768);
    assert.equal(resolveViewport('desktop').width, null);
    assert.equal(resolveViewport(undefined).name, 'desktop');
  });
  it('orientation', () => {
    assert.equal(normalizeOrientation('vertical'), 'vertical');
    assert.equal(normalizeOrientation('horizontal'), 'horizontal');
    assert.equal(normalizeOrientation(3), 'horizontal');
  });
  it('value text names both versions', () => {
    assert.match(describeSplit(40), /Original draft 40%.*redlined amendment 60%/);
    assert.match(describeSplit(40, 'vertical'), /above the divider/);
  });
});

describe('amendment counter', () => {
  it('counts markers that are right of (or below) the divider', () => {
    const marks = [20, 45, 70, 90];
    assert.equal(countRevealed(marks, 0), 4);
    assert.equal(countRevealed(marks, 50), 2);
    assert.equal(countRevealed(marks, 70), 1);
    assert.equal(countRevealed(marks, 100), 0);
  });
  it('is safe on bad input', () => {
    assert.equal(countRevealed(undefined, 50), 0);
    assert.equal(countRevealed([NaN, 80], 50), 1);
  });
  it('measureMarkers converts element centres to percentages', () => {
    const stage = { getBoundingClientRect: () => ({ left: 100, top: 100, width: 400, height: 200 }) };
    const nodes = [
      { getBoundingClientRect: () => ({ left: 100, top: 100, width: 40, height: 20 }) },
      { getBoundingClientRect: () => ({ left: 380, top: 190, width: 40, height: 20 }) }
    ];
    const doc = { querySelectorAll: () => ({ forEach: (fn) => nodes.forEach(fn) }) };
    const m = measureMarkers(doc, stage);
    assert.deepEqual(m.horizontal, [5, 75]);
    assert.deepEqual(m.vertical, [5, 50]);
    assert.deepEqual(measureMarkers(doc, { getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }) }), { horizontal: [], vertical: [] });
  });
});

describe('LegalSmartContractsComparator', () => {
  it('setSplitPercent clamps, snaps on request, updates ARIA, readout and counter', () => {
    const s = makeStubs();
    const cmp = new LegalSmartContractsComparator(s, { initial: 50 });
    cmp.setMarkers({ horizontal: [10, 40, 60, 85], vertical: [20, 30, 70, 90] });
    assert.equal(s.changes.textContent, '2 of 4 amendments visible');
    assert.equal(cmp.setSplitPercent(240), 100);
    assert.equal(s.changes.textContent, '0 of 4 amendments visible');
    assert.equal(cmp.setSplitPercent(-3), 0);
    assert.equal(s.changes.textContent, '4 of 4 amendments visible');
    assert.equal(cmp.setSplitPercent(26, { snap: true }), 25);
    assert.equal(cmp.setSplitPercent(26), 26);
    assert.equal(s.handleAttrs['aria-valuenow'], '26');
    assert.equal(s.handleAttrs.role, 'slider');
    assert.match(s.readout.textContent, /26% original \/ 74% redline/);
  });

  it('switching orientation swaps the marker set', () => {
    const s = makeStubs();
    const cmp = new LegalSmartContractsComparator(s, { initial: 50 });
    cmp.setMarkers({ horizontal: [60, 70], vertical: [10, 20] });
    assert.equal(cmp.revealedCount(), 2);
    cmp.setOrientation('vertical');
    assert.equal(cmp.revealedCount(), 0);
    assert.equal(s.stageAttrs['data-orientation'], 'vertical');
  });

  it('handlePointerMove uses X horizontally and Y vertically', () => {
    const s = makeStubs();
    const cmp = new LegalSmartContractsComparator(s);
    assert.equal(cmp.handlePointerMove(200, 999), 25);
    cmp.setOrientation('vertical');
    assert.equal(cmp.handlePointerMove(999, 100), 25);
  });

  it('keyboard binding moves in 1% steps', () => {
    const s = makeStubs();
    const cmp = new LegalSmartContractsComparator(s, { initial: 50 });
    cmp.bindKeyboardControls();
    let prevented = 0;
    const press = (key) => s.handleHandlers.keydown({ key, preventDefault: () => { prevented++; } });
    press('ArrowRight'); press('ArrowRight');
    assert.equal(cmp.percent, 52);
    press('PageDown');
    assert.equal(cmp.percent, 42);
    press('End');
    assert.equal(cmp.percent, 100);
    press('q');
    assert.equal(prevented, 4);
  });

  it('pointer drag snaps on release only when enabled', () => {
    const s = makeStubs();
    const cmp = new LegalSmartContractsComparator(s);
    cmp.bindPointerControls();
    s.stageHandlers.pointerdown({ pointerId: 2, clientX: 400, clientY: 0, button: 0 });
    assert.equal(s.stage.captured, 2);
    s.stageHandlers.pointermove({ clientX: 408, clientY: 0 });
    assert.equal(cmp.percent, 51);
    s.stageHandlers.pointerup({ pointerId: 2 });
    assert.equal(cmp.percent, 50);

    const s2 = makeStubs();
    const cmp2 = new LegalSmartContractsComparator(s2, { snap: false });
    cmp2.bindPointerControls();
    s2.stageHandlers.pointerdown({ pointerId: 2, clientX: 408, clientY: 0, button: 0 });
    s2.stageHandlers.pointerup({ pointerId: 2 });
    assert.equal(cmp2.percent, 51);
  });

  it('viewport presets set --frame-width', () => {
    const s = makeStubs();
    const cmp = new LegalSmartContractsComparator(s);
    cmp.setViewport('mobile');
    assert.equal(s.styles['--frame-width'], '390px');
    cmp.setViewport('bogus');
    assert.equal(s.styles['--frame-width'], '100%');
  });
});
