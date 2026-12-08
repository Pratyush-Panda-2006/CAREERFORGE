import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MusicDawStudioComparator,
  initMusicDawStudioComparator,
  clampPercent,
  snapToPreset,
  pointerToPercent,
  nextSplitForKey,
  resolveViewport,
  normalizeOrientation,
  SNAP_POINTS,
  VIEWPORT_PRESETS,
  describeSplit,
  readoutLabel,
  summarizeSplit,
  mountScenes,
  BARS,
  SEED,
  RAW_PEAK_DB,
  MASTER_CEILING_DB,
  RAW,
  MASTERED,
  MEASURES,
  mulberry32,
  toDb,
  fromDb,
  peakOf,
  rmsOf,
  normalizePeak,
  compress,
  generateRawMix,
  masterMix,
  measureMix,
  formatDb,
  dominantMix,
  meterFill,
  renderWave,
  renderMeters
} from './image-comparator.js';

function makeStubs(rect = { left: 100, top: 40, width: 800, height: 400 }) {
  const styles = {};
  const stageHandlers = {};
  const handleHandlers = {};
  const handleAttrs = {};
  const stageAttrs = {};
  const removed = [];
  const stage = {
    getBoundingClientRect: () => rect,
    style: { setProperty: (k, v) => { styles[k] = v; } },
    setAttribute: (k, v) => { stageAttrs[k] = v; },
    addEventListener: (t, fn) => { stageHandlers[t] = fn; },
    removeEventListener: (t) => { removed.push(t); },
    classList: { toggle(name, on) { this.last = [name, on]; } },
    setPointerCapture(id) { this.captured = id; },
    releasePointerCapture() { this.captured = null; }
  };
  const handle = {
    setAttribute: (k, v) => { handleAttrs[k] = v; },
    addEventListener: (t, fn) => { handleHandlers[t] = fn; },
    removeEventListener: (t) => { removed.push(t); },
    focus() { this.focused = true; }
  };
  const readout = { textContent: '' };
  const stats = { textContent: '' };
  const frame = { style: { setProperty: (k, v) => { styles[k] = v; } } };
  return { stage, handle, readout, stats, frame, styles, stageHandlers, handleHandlers, handleAttrs, stageAttrs, removed };
}

describe('clampPercent', () => {
  it('keeps 0-100 and falls back for junk', () => {
    assert.equal(clampPercent(-1), 0);
    assert.equal(clampPercent(101), 100);
    assert.equal(clampPercent(33.3), 33.3);
    assert.equal(clampPercent('64'), 64);
    assert.equal(clampPercent('', 12), 12);
    assert.equal(clampPercent('  ', 12), 12);
    assert.equal(clampPercent(undefined), 50);
    assert.equal(clampPercent(null, 9), 9);
    assert.equal(clampPercent(true, 9), 9);
    assert.equal(clampPercent(NaN, 3), 3);
    assert.equal(clampPercent(Infinity, 3), 3);
  });
});

describe('snapToPreset', () => {
  it('only snaps inside the radius and picks the closest point', () => {
    assert.deepEqual([...SNAP_POINTS], [25, 50, 75]);
    assert.equal(snapToPreset(26.9), 25);
    assert.equal(snapToPreset(27.1), 27.1);
    assert.equal(snapToPreset(48), 50);
    assert.equal(snapToPreset(76), 75);
    assert.equal(snapToPreset(0), 0);
    assert.equal(snapToPreset(100), 100);
    assert.equal(snapToPreset(51, [50, 52], 5), 50);
    assert.equal(snapToPreset(51.9, [50, 52], 5), 52);
    assert.equal(snapToPreset('junk'), 50);
  });
});

describe('pointerToPercent', () => {
  it('maps into the stage and clamps outside it', () => {
    assert.equal(pointerToPercent(300, 100, 800), 25);
    assert.equal(pointerToPercent(100, 100, 800), 0);
    assert.equal(pointerToPercent(900, 100, 800), 100);
    assert.equal(pointerToPercent(-50, 100, 800), 0);
    assert.equal(pointerToPercent(5000, 100, 800), 100);
  });
  it('returns null for unmeasurable stages or bad numbers', () => {
    assert.equal(pointerToPercent(10, 0, 0), null);
    assert.equal(pointerToPercent(10, 0, -4), null);
    assert.equal(pointerToPercent(NaN, 0, 100), null);
    assert.equal(pointerToPercent(10, undefined, 100), null);
  });
});

describe('nextSplitForKey', () => {
  it('arrows move 2%, pages move 10%', () => {
    assert.equal(nextSplitForKey('ArrowRight', 50), 52);
    assert.equal(nextSplitForKey('ArrowUp', 50), 52);
    assert.equal(nextSplitForKey('ArrowLeft', 50), 48);
    assert.equal(nextSplitForKey('ArrowDown', 50), 48);
    assert.equal(nextSplitForKey('PageUp', 50), 60);
    assert.equal(nextSplitForKey('PageDown', 50), 40);
  });
  it('stops at both ends', () => {
    assert.equal(nextSplitForKey('ArrowRight', 99), 100);
    assert.equal(nextSplitForKey('ArrowLeft', 1), 0);
    assert.equal(nextSplitForKey('PageUp', 95), 100);
    assert.equal(nextSplitForKey('PageDown', 4), 0);
    assert.equal(nextSplitForKey('Home', 70), 0);
    assert.equal(nextSplitForKey('End', 70), 100);
  });
  it('stacked divider follows the line on screen', () => {
    const o = { orientation: 'vertical' };
    assert.equal(nextSplitForKey('ArrowDown', 50, o), 52);
    assert.equal(nextSplitForKey('ArrowRight', 50, o), 52);
    assert.equal(nextSplitForKey('ArrowUp', 50, o), 48);
    assert.equal(nextSplitForKey('ArrowLeft', 50, o), 48);
  });
  it('custom steps and unhandled keys', () => {
    assert.equal(nextSplitForKey('ArrowRight', 10, { step: 7 }), 17);
    assert.equal(nextSplitForKey('PageDown', 30, { largeStep: 5 }), 25);
    assert.equal(nextSplitForKey('Tab', 50), null);
    assert.equal(nextSplitForKey('a', 50), null);
    assert.equal(nextSplitForKey(undefined, 50), null);
  });
});

describe('viewport presets and orientation', () => {
  it('knows phone, tablet and full width', () => {
    assert.deepEqual(Object.keys(VIEWPORT_PRESETS), ['phone', 'tablet', 'full']);
    assert.equal(resolveViewport('phone').width, 390);
    assert.equal(resolveViewport('tablet').width, 768);
    assert.equal(resolveViewport('full').width, null);
  });
  it('unknown names fall back to full width', () => {
    assert.equal(resolveViewport('watch').name, 'full');
    assert.equal(resolveViewport(undefined).name, 'full');
    assert.equal(resolveViewport('toString').name, 'full');
  });
  it('normalizeOrientation only accepts vertical', () => {
    assert.equal(normalizeOrientation('vertical'), 'vertical');
    assert.equal(normalizeOrientation('horizontal'), 'horizontal');
    assert.equal(normalizeOrientation('diagonal'), 'horizontal');
    assert.equal(normalizeOrientation(), 'horizontal');
  });
});

describe('text helpers are deterministic and complementary', () => {
  it('describeSplit and readoutLabel add up to 100', () => {
    for (const v of [0, 25, 33.4, 50, 99.6, 100]) {
      const nums = (readoutLabel(v).match(/\d+(?=%)/g) || []).map(Number);
      assert.equal(nums.length, 2);
      assert.equal(nums[0] + nums[1], 100);
      const aria = (describeSplit(v).match(/\d+(?=%)/g) || []).map(Number);
      assert.equal(aria[0] + aria[1], 100);
    }
    assert.equal(readoutLabel(40), readoutLabel(40));
    assert.notEqual(describeSplit(40, 'vertical'), describeSplit(40, 'horizontal'));
  });
  it('summarizeSplit flips at the halfway point and tolerates junk', () => {
    assert.notEqual(summarizeSplit(49.9), summarizeSplit(50));
    assert.equal(summarizeSplit(50), summarizeSplit(100));
    assert.equal(summarizeSplit(49), summarizeSplit(0));
    assert.equal(summarizeSplit('oops'), summarizeSplit(50));
  });
});

describe('MusicDawStudioComparator', () => {
  it('setSplitPercent clamps, snaps on request and mirrors state into ARIA, readout and stats', () => {
    const s = makeStubs();
    const cmp = new MusicDawStudioComparator(s, { initial: 50 });
    assert.equal(s.handleAttrs.role, 'slider');
    assert.equal(s.handleAttrs['aria-valuemin'], '0');
    assert.equal(s.handleAttrs['aria-valuemax'], '100');
    assert.equal(s.styles['--split'], '50%');
    assert.equal(cmp.setSplitPercent(250), 100);
    assert.equal(s.styles['--split'], '100%');
    assert.equal(cmp.setSplitPercent(-8), 0);
    assert.equal(cmp.setSplitPercent(26, { snap: true }), 25);
    assert.equal(cmp.setSplitPercent(26), 26);
    assert.equal(cmp.setSplitPercent('bad'), 26);
    assert.equal(s.handleAttrs['aria-valuenow'], '26');
    assert.equal(s.handleAttrs['aria-valuetext'], describeSplit(26, 'horizontal'));
    assert.equal(s.readout.textContent, readoutLabel(26));
    assert.equal(s.stats.textContent, summarizeSplit(26));
  });

  it('snapping can be switched off and onChange fires with the stored value', () => {
    const seen = [];
    const s = makeStubs();
    const cmp = new MusicDawStudioComparator(s, { snap: false, onChange: (v) => seen.push(v) });
    assert.equal(cmp.setSplitPercent(26, { snap: true }), 26);
    assert.deepEqual(seen, [26]);
  });

  it('constructor sanitises options', () => {
    const cmp = new MusicDawStudioComparator({}, { initial: 'zzz', orientation: 'sideways', viewport: 'nope' });
    assert.equal(cmp.percent, 50);
    assert.equal(cmp.orientation, 'horizontal');
    assert.equal(cmp.viewport.name, 'full');
    assert.equal(new MusicDawStudioComparator({}, { initial: 400 }).percent, 100);
  });

  it('handlePointerMove reads X for horizontal and Y for vertical splits', () => {
    const s = makeStubs();
    const cmp = new MusicDawStudioComparator(s);
    assert.equal(cmp.handlePointerMove(300, 999), 25);
    assert.equal(cmp.handlePointerMove(-40, 0), 0);
    cmp.setOrientation('vertical');
    assert.equal(s.stageAttrs['data-orientation'], 'vertical');
    assert.equal(s.handleAttrs['aria-orientation'], 'vertical');
    assert.equal(cmp.handlePointerMove(0, 240), 50);
  });

  it('handlePointerMove ignores unmeasurable stages', () => {
    const empty = makeStubs({ left: 0, top: 0, width: 0, height: 0 });
    const cmp = new MusicDawStudioComparator(empty, { initial: 40 });
    assert.equal(cmp.handlePointerMove(10, 10), null);
    assert.equal(cmp.percent, 40);
    assert.equal(new MusicDawStudioComparator({}).handlePointerMove(10, 10), null);
  });

  it('keyboard controls act on the handle and swallow only handled keys', () => {
    const s = makeStubs();
    const cmp = new MusicDawStudioComparator(s, { initial: 50 });
    cmp.bindKeyboardControls();
    let prevented = 0;
    const press = (key) => s.handleHandlers.keydown({ key, preventDefault: () => { prevented++; } });
    press('ArrowRight');
    assert.equal(cmp.percent, 52);
    press('PageDown');
    assert.equal(cmp.percent, 42);
    press('End');
    assert.equal(cmp.percent, 100);
    press('Home');
    assert.equal(cmp.percent, 0);
    press('Tab');
    assert.equal(prevented, 4);
    assert.equal(cmp.handleKey({ key: 'x' }), false);
  });

  it('pointer drag: capture, live move, snap on release, no movement afterwards', () => {
    const s = makeStubs();
    const cmp = new MusicDawStudioComparator(s);
    cmp.bindPointerControls();
    s.stageHandlers.pointerdown({ pointerId: 7, clientX: 500, clientY: 0, button: 0 });
    assert.equal(s.stage.captured, 7);
    assert.equal(s.handle.focused, true);
    assert.deepEqual(s.stage.classList.last, ['is-dragging', true]);
    assert.equal(cmp.percent, 50);
    s.stageHandlers.pointermove({ clientX: 697, clientY: 0 });
    assert.equal(cmp.percent, 74.625);
    s.stageHandlers.pointerup({ pointerId: 7 });
    assert.equal(cmp.percent, 75);
    assert.equal(s.stage.captured, null);
    assert.deepEqual(s.stage.classList.last, ['is-dragging', false]);
    s.stageHandlers.pointermove({ clientX: 120, clientY: 0 });
    assert.equal(cmp.percent, 75);
  });

  it('secondary buttons do not start a drag and cancel ends one', () => {
    const s = makeStubs();
    const cmp = new MusicDawStudioComparator(s);
    cmp.bindPointerControls();
    s.stageHandlers.pointerdown({ pointerId: 1, clientX: 200, button: 2 });
    assert.equal(cmp.dragging, false);
    s.stageHandlers.pointerdown({ pointerId: 1, clientX: 200, button: 0 });
    assert.equal(cmp.dragging, true);
    s.stageHandlers.pointercancel({ pointerId: 1 });
    assert.equal(cmp.dragging, false);
  });

  it('viewport presets change the frame width variable', () => {
    const s = makeStubs();
    const cmp = new MusicDawStudioComparator(s);
    assert.equal(s.styles['--frame-width'], '100%');
    cmp.setViewport('phone');
    assert.equal(s.styles['--frame-width'], '390px');
    cmp.setViewport('tablet');
    assert.equal(s.styles['--frame-width'], '768px');
    cmp.setViewport('bogus');
    assert.equal(s.styles['--frame-width'], '100%');
  });

  it('destroy removes every listener it added', () => {
    const s = makeStubs();
    const cmp = new MusicDawStudioComparator(s);
    cmp.bindKeyboardControls();
    cmp.bindPointerControls();
    cmp.destroy();
    assert.ok(s.removed.includes('keydown'));
    assert.ok(s.removed.includes('pointerdown'));
    assert.ok(s.removed.includes('lostpointercapture'));
    assert.equal(cmp.cleanups.length, 0);
  });

  it('init helper returns null without a document or root element', () => {
    assert.equal(initMusicDawStudioComparator(null), null);
    assert.equal(initMusicDawStudioComparator({ getElementById: () => null }), null);
  });
});

describe('PRNG and dB helpers', () => {
  it('mulberry32 repeats for a seed and stays in [0, 1)', () => {
    const a = mulberry32(5);
    const b = mulberry32(5);
    for (let i = 0; i < 50; i++) {
      const v = a();
      assert.equal(v, b());
      assert.ok(v >= 0 && v < 1);
    }
    assert.notEqual(mulberry32(5)(), mulberry32(6)());
  });
  it('toDb and fromDb round trip and handle silence', () => {
    assert.equal(toDb(1), 0);
    assert.ok(Math.abs(toDb(0.5) + 6.0206) < 1e-3);
    assert.equal(toDb(0), -Infinity);
    assert.equal(toDb(-1), -Infinity);
    assert.ok(Math.abs(fromDb(toDb(0.37)) - 0.37) < 1e-12);
    assert.equal(formatDb(-Infinity), '-inf dB');
    assert.equal(formatDb(-3.456), '-3.5 dB');
  });
  it('peakOf and rmsOf', () => {
    assert.equal(peakOf([0.2, -0.9, 0.4]), 0.9);
    assert.equal(peakOf([]), 0);
    assert.equal(rmsOf([]), 0);
    assert.equal(rmsOf([0.5, 0.5, 0.5, 0.5]), 0.5);
    assert.ok(Math.abs(rmsOf([3, 4]) - Math.sqrt(12.5)) < 1e-12);
  });
});

describe('normalizePeak and compress', () => {
  it('normalizePeak puts the loudest sample on the target', () => {
    const out = normalizePeak([0.1, -0.4, 0.2], -6);
    assert.ok(Math.abs(peakOf(out) - fromDb(-6)) < 1e-12);
    assert.ok(out[1] < 0);
    assert.deepEqual(normalizePeak([0, 0], -3), [0, 0]);
    assert.deepEqual(normalizePeak([], -3), []);
  });
  it('compress leaves quiet samples alone and squeezes loud ones', () => {
    const out = compress([0.1, 0.2, 0.6, -0.6], { threshold: 0.2, ratio: 4 });
    assert.equal(out[0], 0.1);
    assert.equal(out[1], 0.2);
    assert.ok(Math.abs(out[2] - 0.3) < 1e-12);
    assert.ok(Math.abs(out[3] + 0.3) < 1e-12);
  });
  it('a ratio below one never boosts', () => {
    assert.ok(Math.abs(compress([0.9], { threshold: 0.2, ratio: 0.5 })[0] - 0.9) < 1e-12);
  });
});

describe('demo mix', () => {
  it('is deterministic with 96 bars between 0 and 1', () => {
    assert.equal(RAW.length, BARS);
    assert.deepEqual(generateRawMix(), [...RAW]);
    assert.notDeepEqual(generateRawMix(1), [...RAW]);
    assert.ok(RAW.every((v) => v > 0 && v <= 1));
    assert.equal(generateRawMix(SEED, 8).length, 8);
    assert.deepEqual(generateRawMix(SEED, 0), []);
  });
  it('raw bounce peaks at -3.5 dB, mastered at -0.3 dB', () => {
    assert.ok(Math.abs(MEASURES.before.peakDb - RAW_PEAK_DB) < 1e-9);
    assert.ok(Math.abs(MEASURES.after.peakDb - MASTER_CEILING_DB) < 1e-9);
  });
  it('mastering is louder on average and has less crest', () => {
    assert.ok(MEASURES.after.rmsDb > MEASURES.before.rmsDb + 3);
    assert.ok(MEASURES.after.crestDb < MEASURES.before.crestDb);
    assert.ok(MEASURES.before.crestDb > 6);
  });
  it('measureMix on silence is -inf without NaN peaks', () => {
    const m = measureMix([0, 0]);
    assert.equal(m.peakDb, -Infinity);
    assert.equal(m.crestDb, 0);
    assert.equal(m.rmsDb, -Infinity);
  });
  it('masterMix is pure', () => {
    assert.deepEqual(masterMix(RAW), [...MASTERED]);
    assert.equal(RAW[0], generateRawMix()[0]);
  });
});

describe('wording and meters', () => {
  it('summary follows the dominant waveform', () => {
    assert.equal(dominantMix(50), 'before');
    assert.equal(dominantMix(49.5), 'after');
    assert.match(summarizeSplit(80), /^Raw bounce: peak -3\.5 dB, RMS -\d+\.\d dB, crest \d+\.\d dB/);
    assert.match(summarizeSplit(20), /^Mastered: peak -0\.3 dB, RMS -\d+\.\d dB, \d+\.\d dB louder on average/);
    assert.match(describeSplit(10, 'vertical'), /upper part/);
  });
  it('meterFill maps -30..0 dB to 0..100 and clamps', () => {
    assert.equal(meterFill(-30), 0);
    assert.equal(meterFill(-15), 50);
    assert.equal(meterFill(0), 100);
    assert.equal(meterFill(6), 100);
    assert.equal(meterFill(-80), 0);
    assert.equal(meterFill(-Infinity), 0);
    assert.equal(meterFill(NaN), 0);
  });
  it('meters list both mixes', () => {
    const html = renderMeters();
    assert.equal((html.match(/meter-row/g) || []).length, 2);
    assert.match(html, /Mastered/);
  });
});

describe('inline scenes', () => {
  it('waveforms draw one bar per sample and no external assets', () => {
    for (const id of ['before', 'after']) {
      const svg = renderWave(id);
      assert.equal((svg.match(/<rect x=/g) || []).length, BARS);
      assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
      assert.ok(!/NaN|undefined|https?:|<image/.test(svg));
    }
    assert.notEqual(renderWave('before'), renderWave('after'));
  });
  it('mountScenes fills hosts and tolerates missing ones', () => {
    const hosts = { 'scene-before': {}, 'scene-after': {}, 'cmp-meters': {} };
    mountScenes({ getElementById: (id) => hosts[id] || null });
    assert.match(hosts['scene-before'].innerHTML, /<svg/);
    assert.match(hosts['cmp-meters'].innerHTML, /meter-row/);
    assert.doesNotThrow(() => mountScenes({ getElementById: () => null }));
  });
});
