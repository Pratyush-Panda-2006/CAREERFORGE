import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FitnessCrossfitProComparator,
  initFitnessCrossfitProComparator,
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
  SEGMENTS,
  SESSIONS,
  METRICS,
  poseFromAngles,
  jointAngle,
  barPath,
  measureSession,
  dominantSession,
  depthPhrase,
  renderSession,
  renderMetricRows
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

describe('FitnessCrossfitProComparator', () => {
  it('setSplitPercent clamps, snaps on request and mirrors state into ARIA, readout and stats', () => {
    const s = makeStubs();
    const cmp = new FitnessCrossfitProComparator(s, { initial: 50 });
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
    const cmp = new FitnessCrossfitProComparator(s, { snap: false, onChange: (v) => seen.push(v) });
    assert.equal(cmp.setSplitPercent(26, { snap: true }), 26);
    assert.deepEqual(seen, [26]);
  });

  it('constructor sanitises options', () => {
    const cmp = new FitnessCrossfitProComparator({}, { initial: 'zzz', orientation: 'sideways', viewport: 'nope' });
    assert.equal(cmp.percent, 50);
    assert.equal(cmp.orientation, 'horizontal');
    assert.equal(cmp.viewport.name, 'full');
    assert.equal(new FitnessCrossfitProComparator({}, { initial: 400 }).percent, 100);
  });

  it('handlePointerMove reads X for horizontal and Y for vertical splits', () => {
    const s = makeStubs();
    const cmp = new FitnessCrossfitProComparator(s);
    assert.equal(cmp.handlePointerMove(300, 999), 25);
    assert.equal(cmp.handlePointerMove(-40, 0), 0);
    cmp.setOrientation('vertical');
    assert.equal(s.stageAttrs['data-orientation'], 'vertical');
    assert.equal(s.handleAttrs['aria-orientation'], 'vertical');
    assert.equal(cmp.handlePointerMove(0, 240), 50);
  });

  it('handlePointerMove ignores unmeasurable stages', () => {
    const empty = makeStubs({ left: 0, top: 0, width: 0, height: 0 });
    const cmp = new FitnessCrossfitProComparator(empty, { initial: 40 });
    assert.equal(cmp.handlePointerMove(10, 10), null);
    assert.equal(cmp.percent, 40);
    assert.equal(new FitnessCrossfitProComparator({}).handlePointerMove(10, 10), null);
  });

  it('keyboard controls act on the handle and swallow only handled keys', () => {
    const s = makeStubs();
    const cmp = new FitnessCrossfitProComparator(s, { initial: 50 });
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
    const cmp = new FitnessCrossfitProComparator(s);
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
    const cmp = new FitnessCrossfitProComparator(s);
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
    const cmp = new FitnessCrossfitProComparator(s);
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
    const cmp = new FitnessCrossfitProComparator(s);
    cmp.bindKeyboardControls();
    cmp.bindPointerControls();
    cmp.destroy();
    assert.ok(s.removed.includes('keydown'));
    assert.ok(s.removed.includes('pointerdown'));
    assert.ok(s.removed.includes('lostpointercapture'));
    assert.equal(cmp.cleanups.length, 0);
  });

  it('init helper returns null without a document or root element', () => {
    assert.equal(initFitnessCrossfitProComparator(null), null);
    assert.equal(initFitnessCrossfitProComparator({ getElementById: () => null }), null);
  });
});

describe('squat geometry', () => {
  it('standing pose stacks the joints upward from the ankle', () => {
    const p = poseFromAngles({ shin: 0, thigh: 0, torso: 0 }, [10, 100]);
    assert.deepEqual(p.knee, [10, 100 - SEGMENTS.shin]);
    assert.deepEqual(p.hip, [10, 100 - SEGMENTS.shin - SEGMENTS.thigh]);
    assert.deepEqual(p.shoulder, [10, 100 - SEGMENTS.shin - SEGMENTS.thigh - SEGMENTS.torso]);
  });
  it('a horizontal thigh puts the hip level with the knee', () => {
    const p = poseFromAngles({ shin: 20, thigh: -90, torso: 20 });
    assert.ok(Math.abs(p.hip[1] - p.knee[1]) < 1e-9);
    assert.ok(p.hip[0] < p.knee[0]);
  });
  it('jointAngle measures straight, right and degenerate cases', () => {
    assert.ok(Math.abs(jointAngle([0, 0], [0, 1], [0, 2]) - 180) < 1e-9);
    assert.ok(Math.abs(jointAngle([1, 1], [0, 1], [0, 0]) - 90) < 1e-9);
    assert.equal(jointAngle([2, 2], [2, 2], [5, 5]), 0);
  });
  it('barPath starts at lockout, ends at the bottom and has samples + 1 points', () => {
    const path = barPath(SESSIONS.after.angles, 0, 8);
    assert.equal(path.length, 9);
    assert.deepEqual(path[0], poseFromAngles({ shin: 1, thigh: -1, torso: 1 }).shoulder);
    const end = poseFromAngles(SESSIONS.after.angles).shoulder;
    assert.ok(Math.abs(path[8][0] - end[0]) < 1e-9 && Math.abs(path[8][1] - end[1]) < 1e-9);
    assert.deepEqual(barPath(SESSIONS.after.angles, 2), barPath(SESSIONS.after.angles, 2));
  });
});

describe('session measurements', () => {
  it('week 1 stops above parallel and week 12 goes below it', () => {
    assert.ok(METRICS.before.depthCm < 0);
    assert.ok(METRICS.after.depthCm > 0);
  });
  it('week 12 has a deeper knee, a more upright torso and a straighter bar', () => {
    assert.ok(METRICS.after.kneeAngle < METRICS.before.kneeAngle);
    assert.ok(METRICS.after.torsoLean < METRICS.before.torsoLean);
    assert.ok(METRICS.after.barDriftCm < METRICS.before.barDriftCm);
  });
  it('measureSession is deterministic and rounds sensibly', () => {
    assert.deepEqual(measureSession(SESSIONS.before), measureSession(SESSIONS.before));
    assert.ok(Number.isInteger(METRICS.after.kneeAngle));
    assert.equal(METRICS.after.depthCm, Math.round(METRICS.after.depthCm * 10) / 10);
  });
  it('depthPhrase covers below, above and at parallel', () => {
    assert.equal(depthPhrase(3.24), '3.2 cm below parallel');
    assert.equal(depthPhrase(-12), '12.0 cm above parallel');
    assert.equal(depthPhrase(0), 'right at parallel');
    assert.equal(depthPhrase(0.04), 'right at parallel');
  });
});

describe('split to session mapping', () => {
  it('left layer wins the tie at 50 and the right layer takes over below it', () => {
    assert.equal(dominantSession(50), 'before');
    assert.equal(dominantSession(49.99), 'after');
    assert.equal(dominantSession(0), 'after');
    assert.equal(dominantSession(100), 'before');
    assert.equal(dominantSession('x'), 'before');
  });
  it('summary quotes the session that fills the frame', () => {
    assert.match(summarizeSplit(80), /^Week 1 in view: \d+\.\d cm above parallel, knee angle \d+°, torso lean 42°/);
    assert.match(summarizeSplit(20), /^Week 12 in view: \d+\.\d cm below parallel/);
    assert.match(describeSplit(30, 'vertical'), /upper half/);
  });
});

describe('inline scenes', () => {
  it('renderSession produces self-contained SVG for both sessions', () => {
    for (const id of ['before', 'after']) {
      const svg = renderSession(id);
      assert.ok(svg.startsWith('<svg'));
      assert.ok(svg.endsWith('</svg>'));
      assert.match(svg, /role="img" aria-label="Week/);
      assert.ok(!/NaN|undefined|https?:|<image/.test(svg));
    }
    assert.notEqual(renderSession('before'), renderSession('after'));
  });
  it('metric table has one row per measurement', () => {
    const rows = renderMetricRows();
    assert.equal((rows.match(/<tr>/g) || []).length, 4);
    assert.match(rows, /Bar drift/);
  });
  it('mountScenes fills the three hosts and survives missing ones', () => {
    const hosts = { 'scene-before': {}, 'scene-after': {}, 'metric-rows': {} };
    mountScenes({ getElementById: (id) => hosts[id] || null });
    assert.match(hosts['scene-before'].innerHTML, /<svg/);
    assert.match(hosts['scene-after'].innerHTML, /<svg/);
    assert.match(hosts['metric-rows'].innerHTML, /<tr>/);
    assert.doesNotThrow(() => mountScenes({ getElementById: () => null }));
  });
});
