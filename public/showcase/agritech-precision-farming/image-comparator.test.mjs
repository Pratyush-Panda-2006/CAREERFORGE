import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AgritechPrecisionFarmingComparator,
  clampPercent,
  snapToNearest,
  pointerToPercent,
  keyboardTarget,
  resolveViewport,
  describeSplit,
  normalizeOrientation,
  colorAt,
  ndviColor,
  rgbColor,
  ndviStats,
  formatStats,
  renderField,
  PARCELS,
  NDVI_STOPS,
  VIEWPORT_PRESETS,
  SNAP_POINTS
} from './image-comparator.js';

function makeStubs(rect = { left: 0, top: 0, width: 1000, height: 500 }) {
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
  const handle = { setAttribute: (k, v) => { handleAttrs[k] = v; }, addEventListener: (t, fn) => { handleHandlers[t] = fn; }, removeEventListener: () => {}, focus() {} };
  const readout = { textContent: '' };
  const stats = { textContent: '' };
  const frame = { style: { setProperty: (k, v) => { styles[k] = v; } } };
  return { stage, handle, readout, stats, frame, styles, stageHandlers, handleHandlers, handleAttrs, stageAttrs };
}

describe('clampPercent', () => {
  it('clamps and falls back', () => {
    assert.equal(clampPercent(-10), 0);
    assert.equal(clampPercent(250), 100);
    assert.equal(clampPercent(61.8), 61.8);
    assert.equal(clampPercent('n/a', 7), 7);
    assert.equal(clampPercent(NaN), 50);
  });
});

describe('snapToNearest', () => {
  it('snaps near grid points only', () => {
    assert.equal(snapToNearest(23), 25);
    assert.equal(snapToNearest(52.5), 50);
    assert.equal(snapToNearest(100), 100);
    assert.equal(snapToNearest(60), 60);
    assert.deepEqual([...SNAP_POINTS], [0, 25, 50, 75, 100]);
  });
});

describe('pointerToPercent', () => {
  it('maps and clamps', () => {
    assert.equal(pointerToPercent(250, 0, 1000), 25);
    assert.equal(pointerToPercent(-5, 0, 1000), 0);
    assert.equal(pointerToPercent(1200, 0, 1000), 100);
    assert.equal(pointerToPercent(5, 0, 0), null);
  });
});

describe('keyboardTarget (5% / 25% steps)', () => {
  it('arrows', () => {
    assert.equal(keyboardTarget('ArrowRight', 50), 55);
    assert.equal(keyboardTarget('ArrowLeft', 50), 45);
    assert.equal(keyboardTarget('ArrowRight', 98), 100);
    assert.equal(keyboardTarget('ArrowLeft', 2), 0);
  });
  it('page keys move a quarter of the field', () => {
    assert.equal(keyboardTarget('PageUp', 50), 75);
    assert.equal(keyboardTarget('PageDown', 50), 25);
    assert.equal(keyboardTarget('PageUp', 90), 100);
    assert.equal(keyboardTarget('Home', 50), 0);
    assert.equal(keyboardTarget('End', 50), 100);
  });
  it('north / south orientation follows the divider', () => {
    assert.equal(keyboardTarget('ArrowDown', 50, { orientation: 'vertical' }), 55);
    assert.equal(keyboardTarget('ArrowUp', 50, { orientation: 'vertical' }), 45);
  });
  it('ignores other keys', () => {
    assert.equal(keyboardTarget('Shift', 50), null);
    assert.equal(keyboardTarget('1', 50), null);
  });
});

describe('presets, orientation, aria text', () => {
  it('viewport presets', () => {
    assert.deepEqual(Object.keys(VIEWPORT_PRESETS), ['mobile', 'tablet', 'desktop']);
    assert.equal(resolveViewport('mobile').width, 390);
    assert.equal(resolveViewport('tablet').width, 768);
    assert.equal(resolveViewport('?').name, 'desktop');
  });
  it('orientation', () => {
    assert.equal(normalizeOrientation('vertical'), 'vertical');
    assert.equal(normalizeOrientation(null), 'horizontal');
  });
  it('value text', () => {
    assert.match(describeSplit(30), /Satellite RGB 30%.*NDVI crop health 70%/);
    assert.match(describeSplit(30, 'vertical'), /above the divider/);
  });
});

describe('NDVI colour model', () => {
  it('interpolates between stops and clamps at the ends', () => {
    assert.equal(colorAt(NDVI_STOPS, -5), NDVI_STOPS[0][1]);
    assert.equal(colorAt(NDVI_STOPS, 5), NDVI_STOPS[NDVI_STOPS.length - 1][1]);
    assert.equal(colorAt(NDVI_STOPS, 0.3), '#f97316');
    assert.match(ndviColor(0.375), /^#[0-9a-f]{6}$/);
    assert.equal(colorAt(NDVI_STOPS, NaN), NDVI_STOPS[0][1]);
  });
  it('low NDVI is reddish and high NDVI is green', () => {
    const r = (hex) => parseInt(hex.slice(1, 3), 16);
    const g = (hex) => parseInt(hex.slice(3, 5), 16);
    assert.ok(r(ndviColor(0.1)) > g(ndviColor(0.1)));
    assert.ok(g(ndviColor(0.8)) > r(ndviColor(0.8)));
    assert.notEqual(rgbColor(0.2), ndviColor(0.2));
  });
  it('parcel model is a 4 x 3 grid covering the whole field', () => {
    assert.equal(PARCELS.length, 12);
    assert.equal(PARCELS.reduce((a, p) => a + p.w * p.h, 0), 100 * 60);
    assert.ok(PARCELS.every((p) => p.ndvi >= -1 && p.ndvi <= 1));
  });
});

describe('ndviStats', () => {
  it('covers everything at 0% and nothing at 100%', () => {
    const all = ndviStats(PARCELS, 0);
    assert.equal(Math.round(all.coverage), 100);
    const meanAll = PARCELS.reduce((a, p) => a + p.w * p.h * p.ndvi, 0) / 6000;
    assert.ok(Math.abs(all.mean - meanAll) < 1e-9);
    const none = ndviStats(PARCELS, 100);
    assert.equal(none.coverage, 0);
    assert.equal(none.mean, null);
    assert.equal(formatStats(none), 'NDVI hidden');
  });
  it('is area weighted at a split inside a parcel column', () => {
    const half = ndviStats(PARCELS, 50);
    assert.ok(Math.abs(half.coverage - 50) < 1e-9);
    assert.ok(half.mean > 0.6 && half.mean < 0.75);
  });
  it('differs by orientation and reports stressed share', () => {
    const h = ndviStats(PARCELS, 50, 'horizontal');
    const v = ndviStats(PARCELS, 50, 'vertical');
    assert.notEqual(h.mean, v.mean);
    const south = ndviStats(PARCELS, 70, 'vertical');
    assert.ok(south.stressedShare > 0);
    assert.match(formatStats(h), /^Mean NDVI \d\.\d\d/);
  });
});

describe('renderField', () => {
  it('produces inline svg with one rect per parcel plus background and pattern', () => {
    const ndvi = renderField(PARCELS, 'ndvi');
    const rgb = renderField(PARCELS, 'rgb');
    assert.ok(ndvi.startsWith('<svg'));
    assert.equal((ndvi.match(/<rect/g) || []).length, 2 + PARCELS.length);
    assert.equal((rgb.match(/<text/g) || []).length, 0);
    assert.equal((ndvi.match(/<text/g) || []).length, PARCELS.length);
    assert.ok(!/https?:|<image|url\(http/.test(ndvi + rgb));
  });
});

describe('AgritechPrecisionFarmingComparator', () => {
  it('setSplitPercent clamps, snaps on request, updates ARIA, readout and stats', () => {
    const s = makeStubs();
    const cmp = new AgritechPrecisionFarmingComparator(s, { initial: 50 });
    assert.match(s.stats.textContent, /Mean NDVI/);
    assert.equal(cmp.setSplitPercent(180), 100);
    assert.equal(s.stats.textContent, 'NDVI hidden');
    assert.equal(cmp.setSplitPercent(-4), 0);
    assert.match(s.stats.textContent, /Mean NDVI 0\.61/);
    assert.equal(cmp.setSplitPercent(23, { snap: true }), 25);
    assert.equal(cmp.setSplitPercent(23), 23);
    assert.equal(s.handleAttrs.role, 'slider');
    assert.equal(s.handleAttrs['aria-valuenow'], '23');
    assert.match(s.readout.textContent, /23% satellite \/ 77% NDVI/);
  });

  it('handlePointerMove uses X horizontally and Y vertically', () => {
    const s = makeStubs();
    const cmp = new AgritechPrecisionFarmingComparator(s);
    assert.equal(cmp.handlePointerMove(300, 999), 30);
    cmp.setOrientation('vertical');
    assert.equal(s.handleAttrs['aria-orientation'], 'vertical');
    assert.equal(cmp.handlePointerMove(999, 100), 20);
  });

  it('keyboard binding', () => {
    const s = makeStubs();
    const cmp = new AgritechPrecisionFarmingComparator(s, { initial: 50 });
    cmp.bindKeyboardControls();
    let prevented = 0;
    const press = (key) => s.handleHandlers.keydown({ key, preventDefault: () => { prevented++; } });
    press('ArrowLeft');
    assert.equal(cmp.percent, 45);
    press('PageUp');
    assert.equal(cmp.percent, 70);
    press('Home');
    assert.equal(cmp.percent, 0);
    press('Escape');
    assert.equal(prevented, 3);
  });

  it('pointer drag with capture and snap on release', () => {
    const s = makeStubs();
    const cmp = new AgritechPrecisionFarmingComparator(s);
    cmp.bindPointerControls();
    s.stageHandlers.pointerdown({ pointerId: 4, clientX: 500, clientY: 0, button: 0 });
    assert.equal(s.stage.captured, 4);
    s.stageHandlers.pointermove({ clientX: 740, clientY: 0 });
    assert.equal(cmp.percent, 74);
    s.stageHandlers.pointerup({ pointerId: 4 });
    assert.equal(cmp.percent, 75);
    assert.equal(s.stage.captured, null);
    s.stageHandlers.pointermove({ clientX: 100, clientY: 0 });
    assert.equal(cmp.percent, 75);
  });

  it('viewport presets', () => {
    const s = makeStubs();
    const cmp = new AgritechPrecisionFarmingComparator(s);
    cmp.setViewport('tablet');
    assert.equal(s.styles['--frame-width'], '768px');
    cmp.setViewport('desktop');
    assert.equal(s.styles['--frame-width'], '100%');
  });
});
