import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DroneDeliverySkywayComparator,
  initDroneDeliverySkywayComparator,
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
  MAP,
  DEPOT,
  CLINIC,
  RIVER_X,
  HELIPAD_ZONE,
  ROUTES,
  STATS,
  polylineLength,
  countTurns,
  segmentHitsCircle,
  routeHitsZone,
  routeStats,
  savingsPercent,
  dominantRoute,
  renderMap,
  renderTickets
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

describe('DroneDeliverySkywayComparator', () => {
  it('setSplitPercent clamps, snaps on request and mirrors state into ARIA, readout and stats', () => {
    const s = makeStubs();
    const cmp = new DroneDeliverySkywayComparator(s, { initial: 50 });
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
    const cmp = new DroneDeliverySkywayComparator(s, { snap: false, onChange: (v) => seen.push(v) });
    assert.equal(cmp.setSplitPercent(26, { snap: true }), 26);
    assert.deepEqual(seen, [26]);
  });

  it('constructor sanitises options', () => {
    const cmp = new DroneDeliverySkywayComparator({}, { initial: 'zzz', orientation: 'sideways', viewport: 'nope' });
    assert.equal(cmp.percent, 50);
    assert.equal(cmp.orientation, 'horizontal');
    assert.equal(cmp.viewport.name, 'full');
    assert.equal(new DroneDeliverySkywayComparator({}, { initial: 400 }).percent, 100);
  });

  it('handlePointerMove reads X for horizontal and Y for vertical splits', () => {
    const s = makeStubs();
    const cmp = new DroneDeliverySkywayComparator(s);
    assert.equal(cmp.handlePointerMove(300, 999), 25);
    assert.equal(cmp.handlePointerMove(-40, 0), 0);
    cmp.setOrientation('vertical');
    assert.equal(s.stageAttrs['data-orientation'], 'vertical');
    assert.equal(s.handleAttrs['aria-orientation'], 'vertical');
    assert.equal(cmp.handlePointerMove(0, 240), 50);
  });

  it('handlePointerMove ignores unmeasurable stages', () => {
    const empty = makeStubs({ left: 0, top: 0, width: 0, height: 0 });
    const cmp = new DroneDeliverySkywayComparator(empty, { initial: 40 });
    assert.equal(cmp.handlePointerMove(10, 10), null);
    assert.equal(cmp.percent, 40);
    assert.equal(new DroneDeliverySkywayComparator({}).handlePointerMove(10, 10), null);
  });

  it('keyboard controls act on the handle and swallow only handled keys', () => {
    const s = makeStubs();
    const cmp = new DroneDeliverySkywayComparator(s, { initial: 50 });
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
    const cmp = new DroneDeliverySkywayComparator(s);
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
    const cmp = new DroneDeliverySkywayComparator(s);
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
    const cmp = new DroneDeliverySkywayComparator(s);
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
    const cmp = new DroneDeliverySkywayComparator(s);
    cmp.bindKeyboardControls();
    cmp.bindPointerControls();
    cmp.destroy();
    assert.ok(s.removed.includes('keydown'));
    assert.ok(s.removed.includes('pointerdown'));
    assert.ok(s.removed.includes('lostpointercapture'));
    assert.equal(cmp.cleanups.length, 0);
  });

  it('init helper returns null without a document or root element', () => {
    assert.equal(initDroneDeliverySkywayComparator(null), null);
    assert.equal(initDroneDeliverySkywayComparator({ getElementById: () => null }), null);
  });
});

describe('route geometry', () => {
  it('polylineLength adds the legs and handles tiny inputs', () => {
    assert.equal(polylineLength([[0, 0], [3, 4]]), 5);
    assert.equal(polylineLength([[0, 0], [3, 0], [3, 4]]), 7);
    assert.equal(polylineLength([[1, 1]]), 0);
    assert.equal(polylineLength([]), 0);
  });
  it('countTurns ignores straight runs and counts real corners', () => {
    assert.equal(countTurns([[0, 0], [1, 0], [2, 0]]), 0);
    assert.equal(countTurns([[0, 0], [1, 0], [1, 1]]), 1);
    assert.equal(countTurns([[0, 0], [1, 0], [1, 1], [2, 1]]), 2);
    assert.equal(countTurns([[0, 0], [1, 0], [2, 0.1]], 20), 0);
    assert.equal(countTurns([[0, 0], [1, 0], [2, 0.1]], 2), 1);
    assert.equal(countTurns([[0, 0], [1, 0], [0, 0]]), 1);
    assert.equal(countTurns([[0, 0], [1, 1]]), 0);
  });
  it('segmentHitsCircle covers hit, miss, endpoints and zero-length segments', () => {
    assert.equal(segmentHitsCircle([0, 0], [10, 0], [5, 0.5], 1), true);
    assert.equal(segmentHitsCircle([0, 0], [10, 0], [5, 3], 1), false);
    assert.equal(segmentHitsCircle([0, 0], [1, 0], [3, 0], 1), false);
    assert.equal(segmentHitsCircle([0, 0], [2.5, 0], [3, 0], 1), true);
    assert.equal(segmentHitsCircle([2, 2], [2, 2], [2, 2.5], 1), true);
    assert.equal(segmentHitsCircle([2, 2], [2, 2], [2, 4], 1), false);
  });
});

describe('demo routes', () => {
  it('both routes join the depot to the clinic', () => {
    for (const r of Object.values(ROUTES)) {
      assert.deepEqual(r.points[0], [...DEPOT]);
      assert.deepEqual(r.points[r.points.length - 1], [...CLINIC]);
    }
  });
  it('the air corridor keeps out of the helipad zone', () => {
    assert.equal(routeHitsZone(ROUTES.air.points), false);
    assert.equal(routeHitsZone([[6, 4.8], [10, 4.8]]), true);
    assert.equal(routeHitsZone([]), false);
  });
  it('the road route crosses the river only at the bridge row', () => {
    const pts = ROUTES.road.points;
    const crossings = [];
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      if ((a[0] < RIVER_X) !== (b[0] < RIVER_X)) crossings.push(a[1]);
    }
    assert.deepEqual(crossings, [5.8]);
  });
  it('air is shorter and faster than the van', () => {
    assert.ok(STATS.air.km < STATS.road.km);
    assert.ok(STATS.air.minutes < STATS.road.minutes);
    assert.equal(STATS.air.turns, 1);
    assert.equal(STATS.road.turns, 7);
    assert.deepEqual(routeStats(ROUTES.air), routeStats(ROUTES.air));
  });
  it('routeStats applies speed, turn penalty and fixed time', () => {
    const r = { speedKmh: 60, turnPenaltyMin: 1, fixedMin: 3, points: [[0, 0], [30, 0], [30, 30]] };
    assert.deepEqual(routeStats(r), { km: 60, turns: 1, minutes: 64 });
  });
});

describe('savingsPercent', () => {
  it('rounds and guards against bad baselines', () => {
    assert.equal(savingsPercent(46, 13), 72);
    assert.equal(savingsPercent(10, 10), 0);
    assert.equal(savingsPercent(10, 12), -20);
    assert.equal(savingsPercent(0, 5), 0);
    assert.equal(savingsPercent(-3, 5), 0);
    assert.equal(savingsPercent(NaN, 5), 0);
  });
});

describe('wording', () => {
  it('summary follows the dominant map', () => {
    assert.equal(dominantRoute(50), 'road');
    assert.equal(dominantRoute(49.9), 'air');
    assert.match(summarizeSplit(75), /^Road van: 17\.1 km, about \d+ min, 7 turns/);
    assert.match(summarizeSplit(25), /^Air corridor: 10\.9 km, about \d+ min, \d+% faster/);
    assert.match(describeSplit(40, 'vertical'), /top part/);
  });
});

describe('inline scenes', () => {
  it('both maps are self-contained SVG with the two pins', () => {
    const road = renderMap('road');
    const air = renderMap('air');
    for (const svg of [road, air]) {
      assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
      assert.match(svg, />Depot</);
      assert.match(svg, />Clinic</);
      assert.ok(!/NaN|undefined|https?:|<image/.test(svg));
    }
    assert.match(air, /No-fly/);
    assert.ok(!/No-fly/.test(road));
    assert.equal((air.match(/<polyline/g) || []).length, 1);
  });
  it('tickets show both routes', () => {
    const t = renderTickets();
    assert.equal((t.match(/<article/g) || []).length, 2);
    assert.match(t, /Road van/);
    assert.match(t, /Air corridor/);
    assert.match(t, /17\.1 km/);
  });
  it('mountScenes fills hosts and tolerates missing ones', () => {
    const hosts = { 'scene-before': {}, 'scene-after': {}, 'cmp-tickets': {} };
    mountScenes({ getElementById: (id) => hosts[id] || null });
    assert.match(hosts['scene-before'].innerHTML, /<svg/);
    assert.match(hosts['cmp-tickets'].innerHTML, /<article/);
    assert.doesNotThrow(() => mountScenes({ getElementById: () => null }));
  });
});
