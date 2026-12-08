import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CharityMicroloansComparator,
  initCharityMicroloansComparator,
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
  LOAN,
  WEEKLY_TAKINGS,
  STALL,
  PLAN,
  IMPACT,
  flatLoanPlan,
  incomeImpact,
  basketLayout,
  money,
  dominantStall,
  renderStall,
  renderCards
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

describe('CharityMicroloansComparator', () => {
  it('setSplitPercent clamps, snaps on request and mirrors state into ARIA, readout and stats', () => {
    const s = makeStubs();
    const cmp = new CharityMicroloansComparator(s, { initial: 50 });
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
    const cmp = new CharityMicroloansComparator(s, { snap: false, onChange: (v) => seen.push(v) });
    assert.equal(cmp.setSplitPercent(26, { snap: true }), 26);
    assert.deepEqual(seen, [26]);
  });

  it('constructor sanitises options', () => {
    const cmp = new CharityMicroloansComparator({}, { initial: 'zzz', orientation: 'sideways', viewport: 'nope' });
    assert.equal(cmp.percent, 50);
    assert.equal(cmp.orientation, 'horizontal');
    assert.equal(cmp.viewport.name, 'full');
    assert.equal(new CharityMicroloansComparator({}, { initial: 400 }).percent, 100);
  });

  it('handlePointerMove reads X for horizontal and Y for vertical splits', () => {
    const s = makeStubs();
    const cmp = new CharityMicroloansComparator(s);
    assert.equal(cmp.handlePointerMove(300, 999), 25);
    assert.equal(cmp.handlePointerMove(-40, 0), 0);
    cmp.setOrientation('vertical');
    assert.equal(s.stageAttrs['data-orientation'], 'vertical');
    assert.equal(s.handleAttrs['aria-orientation'], 'vertical');
    assert.equal(cmp.handlePointerMove(0, 240), 50);
  });

  it('handlePointerMove ignores unmeasurable stages', () => {
    const empty = makeStubs({ left: 0, top: 0, width: 0, height: 0 });
    const cmp = new CharityMicroloansComparator(empty, { initial: 40 });
    assert.equal(cmp.handlePointerMove(10, 10), null);
    assert.equal(cmp.percent, 40);
    assert.equal(new CharityMicroloansComparator({}).handlePointerMove(10, 10), null);
  });

  it('keyboard controls act on the handle and swallow only handled keys', () => {
    const s = makeStubs();
    const cmp = new CharityMicroloansComparator(s, { initial: 50 });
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
    const cmp = new CharityMicroloansComparator(s);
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
    const cmp = new CharityMicroloansComparator(s);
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
    const cmp = new CharityMicroloansComparator(s);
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
    const cmp = new CharityMicroloansComparator(s);
    cmp.bindKeyboardControls();
    cmp.bindPointerControls();
    cmp.destroy();
    assert.ok(s.removed.includes('keydown'));
    assert.ok(s.removed.includes('pointerdown'));
    assert.ok(s.removed.includes('lostpointercapture'));
    assert.equal(cmp.cleanups.length, 0);
  });

  it('init helper returns null without a document or root element', () => {
    assert.equal(initCharityMicroloansComparator(null), null);
    assert.equal(initCharityMicroloansComparator({ getElementById: () => null }), null);
  });
});

describe('flatLoanPlan', () => {
  it('splits principal plus flat interest into equal weekly parts', () => {
    assert.deepEqual(flatLoanPlan({ principal: 180, weeks: 20, flatRatePct: 8 }), { principal: 180, weeks: 20, interest: 14.4, total: 194.4, weekly: 9.72 });
    assert.equal(flatLoanPlan({ principal: 100, weeks: 10, flatRatePct: 0 }).weekly, 10);
    assert.equal(flatLoanPlan({ principal: 100, weeks: 3, flatRatePct: 5 }).weekly, 35);
  });
  it('rounds to cents', () => {
    assert.equal(flatLoanPlan({ principal: 100, weeks: 3, flatRatePct: 0 }).weekly, 33.33);
  });
  it('rejects unusable input', () => {
    assert.equal(flatLoanPlan(), null);
    assert.equal(flatLoanPlan({ principal: 0, weeks: 10, flatRatePct: 5 }), null);
    assert.equal(flatLoanPlan({ principal: -5, weeks: 10, flatRatePct: 5 }), null);
    assert.equal(flatLoanPlan({ principal: 50, weeks: 0, flatRatePct: 5 }), null);
    assert.equal(flatLoanPlan({ principal: 50, weeks: 2.5, flatRatePct: 5 }), null);
    assert.equal(flatLoanPlan({ principal: 50, weeks: 4, flatRatePct: -1 }), null);
    assert.equal(flatLoanPlan({ principal: '50', weeks: 4, flatRatePct: 1 }), null);
    assert.equal(flatLoanPlan({ principal: NaN, weeks: 4, flatRatePct: 1 }), null);
  });
});

describe('incomeImpact', () => {
  const plan = flatLoanPlan({ principal: 100, weeks: 10, flatRatePct: 0 });
  it('reports uplift, what is kept and the payback time', () => {
    assert.deepEqual(incomeImpact({ before: 20, after: 50, plan }), { uplift: 30, netGain: 20, paybackWeeks: 4 });
  });
  it('a loan that does not raise takings never pays back', () => {
    assert.equal(incomeImpact({ before: 20, after: 20, plan }).paybackWeeks, null);
    assert.equal(incomeImpact({ before: 20, after: 15, plan }).netGain, -15);
  });
  it('is null without a plan or numbers', () => {
    assert.equal(incomeImpact({ before: 1, after: 2, plan: null }), null);
    assert.equal(incomeImpact({ before: 'a', after: 2, plan }), null);
  });
  it('demo numbers: Amara keeps money every week', () => {
    assert.equal(PLAN.weekly, 9.72);
    assert.equal(IMPACT.uplift, 37);
    assert.equal(IMPACT.netGain, 27.28);
    assert.equal(IMPACT.paybackWeeks, 6);
  });
});

describe('basketLayout', () => {
  it('lays baskets out row by row from the bottom', () => {
    const l = basketLayout(5, 3);
    assert.equal(l.length, 5);
    assert.equal(l[0].y, l[2].y);
    assert.ok(l[3].y < l[0].y);
    assert.ok(l[1].x > l[0].x);
    assert.equal(l[3].x, l[0].x);
  });
  it('handles zero, negative counts and custom origins', () => {
    assert.deepEqual(basketLayout(0, 3), []);
    assert.deepEqual(basketLayout(-4, 3), []);
    assert.deepEqual(basketLayout(1, 2, { x: 5, y: 9 }), [{ x: 5, y: 9 }]);
  });
  it('demo stall grows from three to nine baskets', () => {
    assert.equal(basketLayout(STALL.before.crates, STALL.before.cols).length, 3);
    assert.equal(basketLayout(STALL.after.crates, STALL.after.cols).length, 9);
  });
});

describe('wording', () => {
  it('money drops cents on whole amounts only', () => {
    assert.equal(money(34), '$34');
    assert.equal(money(9.72), '$9.72');
    assert.equal(money(27.5), '$27.50');
  });
  it('summary follows the dominant side', () => {
    assert.equal(dominantStall(50), 'before');
    assert.equal(dominantStall(49), 'after');
    assert.match(summarizeSplit(90), /^Before the loan: \$34 a week from 3 baskets/);
    assert.match(summarizeSplit(10), /^After the \$180 loan: \$71 a week, \$9\.72 repaid weekly, \$27\.28 kept/);
    assert.match(describeSplit(10, 'vertical'), /at the top/);
  });
});

describe('inline scenes', () => {
  it('one basket crate per basket plus the stall frame', () => {
    const before = renderStall('before');
    const after = renderStall('after');
    assert.equal((before.match(/<ellipse cx="-4"/g) || []).length, 3);
    assert.equal((after.match(/<ellipse cx="-4"/g) || []).length, 9);
    assert.ok(!/NaN|undefined|https?:|<image/.test(before + after));
    assert.match(after, /AMARA FRESH/);
    assert.ok(!/AMARA FRESH/.test(before));
  });
  it('cards quote the plan numbers', () => {
    const cards = renderCards();
    assert.equal((cards.match(/<article/g) || []).length, 3);
    assert.match(cards, /\$9\.72 \/ week/);
    assert.match(cards, /\$34 to \$71/);
    assert.match(cards, /in 6 weeks/);
  });
  it('mountScenes fills hosts and tolerates missing ones', () => {
    const hosts = { 'scene-before': {}, 'scene-after': {}, 'cmp-cards': {} };
    mountScenes({ getElementById: (id) => hosts[id] || null });
    assert.match(hosts['scene-after'].innerHTML, /<svg/);
    assert.match(hosts['cmp-cards'].innerHTML, /<article/);
    assert.doesNotThrow(() => mountScenes({ getElementById: () => null }));
  });
});
