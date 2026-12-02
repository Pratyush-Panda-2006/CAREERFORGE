import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRAG, MAX_BURST, SHAPES, TravelOdysseyConfettiCannon, TravelOdysseyTripMilestones, starPath } from './confetti-celebration.js';

// Seeded generator so each run produces the same particles.
function seeded(seed = 11) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function recordingContext() {
  const calls = [];
  const ctx = { calls, globalAlpha: 1, fillStyle: '' };
  for (const name of ['clearRect', 'save', 'restore', 'translate', 'rotate', 'beginPath', 'rect', 'arc', 'moveTo', 'lineTo', 'closePath', 'fill']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  return ctx;
}

const make = (options = {}) => new TravelOdysseyConfettiCannon({ random: seeded(), requestFrame: null, ...options });
const countCalls = (ctx, name) => ctx.calls.filter(([call]) => call === name).length;

test('fireBurst puts the requested particles at the origin', () => {
  const cannon = make();
  assert.equal(cannon.fireBurst(120, 340, { count: 25, shape: 'circle' }), 25);
  assert.equal(cannon.particles.length, 25);
  assert.ok(cannon.particles.every((p) => p.x === 120 && p.y === 340 && p.shape === 'circle' && p.drag === DRAG.circle));
});

test('mixed bursts use all three shapes and unknown shapes fall back to mixed', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 6, shape: 'triangle' });
  assert.deepEqual([...new Set(cannon.particles.map((p) => p.shape))].sort(), [...SHAPES].sort());
});

test('fireBurst clamps the count and refuses a bad origin', () => {
  const cannon = make({ maxParticles: 5000 });
  assert.equal(cannon.fireBurst(0, 0, { count: -3 }), 1);
  assert.equal(cannon.fireBurst(0, 0, { count: 5000 }), MAX_BURST);
  assert.equal(cannon.fireBurst(0, 0, { count: 'heaps' }), 100);
  assert.equal(cannon.fireBurst(0, 0, { count: true }), 100);
  assert.throws(() => cannon.fireBurst(Number.NaN, 0), TypeError);
  assert.throws(() => cannon.fireBurst(10), TypeError);
});

test('every particle leaves inside the cone around the angle', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 60, angle: -60, spread: 30 });
  for (const p of cannon.particles) {
    const deg = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(deg >= -75 && deg <= -45, `heading ${deg} is outside the cone`);
  }
});

test('the oldest particles go first once the cap is hit', () => {
  const cannon = make({ maxParticles: 40 });
  cannon.fireBurst(0, 0, { count: 30, shape: 'rectangle' });
  cannon.fireBurst(0, 0, { count: 25, shape: 'star' });
  assert.equal(cannon.particles.length, 40);
  assert.equal(cannon.particles.filter((p) => p.shape === 'star').length, 25);
});

test('gravity bends the path down and drag slows a sideways throw', () => {
  const cannon = make({ width: 1e5, height: 1e5 });
  cannon.fireBurst(100, 100, { count: 1, shape: 'star', angle: 0, spread: 0, power: 800 });
  const p = cannon.particles[0];
  const vx = p.vx;
  cannon.updatePhysics(0.03);
  assert.ok(p.vy > 0, 'it should start to fall');
  assert.ok(p.vx < vx, 'drag should take speed off');
  assert.ok(p.x > 100);
});

test('a falling piece settles at gravity / drag and paper falls slowest', () => {
  const terminal = {};
  for (const shape of ['rectangle', 'circle']) {
    const cannon = make({ width: 1e9, height: 1e9 });
    cannon.fireBurst(0, 0, { count: 1, shape, angle: 90, spread: 0, power: 0 });
    const p = cannon.particles[0];
    p.life = 1e6;
    for (let i = 0; i < 400; i += 1) cannon.updatePhysics(1 / 60);
    terminal[shape] = p.vy;
    const expected = cannon.gravity / DRAG[shape];
    assert.ok(Math.abs(p.vy - expected) / expected < 0.01, `${shape}: ${p.vy} vs ${expected}`);
  }
  assert.ok(terminal.rectangle < terminal.circle);
});

test('a long frame is capped and bad deltas do nothing', () => {
  const cannon = make({ width: 1e6, height: 1e6 });
  cannon.fireBurst(0, 0, { count: 1, angle: 0, spread: 0, power: 100 });
  cannon.updatePhysics(10);
  assert.ok(cannon.particles[0].x <= 5);
  assert.equal(cannon.updatePhysics(0), 1);
  assert.equal(cannon.updatePhysics(-2), 1);
  assert.equal(cannon.updatePhysics('soon'), 1);
});

test('particles are dropped off screen or when their life runs out', () => {
  const cannon = make({ width: 300, height: 200 });
  cannon.fireBurst(150, 190, { count: 4, angle: 90, spread: 0, power: 700 });
  cannon.fireBurst(150, 10, { count: 4, angle: -90, spread: 0, power: 0 });
  for (let i = 0; i < 6; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 4, 'the downward burst should be gone');
  for (let i = 0; i < 200; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 0);
});

test('draw paints one shape per particle', () => {
  const ctx = recordingContext();
  const cannon = make({ context: ctx });
  cannon.fireBurst(40, 40, { count: 9 });
  cannon.draw();
  assert.equal(countCalls(ctx, 'clearRect'), 1);
  assert.equal(countCalls(ctx, 'fill'), 9);
  assert.equal(countCalls(ctx, 'rect'), 3);
  assert.equal(countCalls(ctx, 'arc'), 3);
  assert.equal(countCalls(ctx, 'closePath'), 3);
  assert.equal(countCalls(ctx, 'save'), countCalls(ctx, 'restore'));
});

test('clearCanvas empties the particles, cancels the frame and wipes the canvas', () => {
  const ctx = recordingContext();
  const cancelled = [];
  const cannon = make({ context: ctx, width: 360, height: 640, requestFrame: () => 7, cancelFrame: (id) => cancelled.push(id) });
  cannon.fireBurst(10, 10, { count: 12 });
  assert.equal(cannon.play(), true);
  assert.equal(cannon.running, true);
  cannon.clearCanvas();
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.running, false);
  assert.deepEqual(cancelled, [7]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 360, 640]);
});

test('play runs frames until the last particle is gone and then stops', () => {
  const queue = [];
  const cannon = make({ context: recordingContext(), width: 300, height: 300, requestFrame: (fn) => { queue.push(fn); return queue.length; } });
  cannon.fireBurst(150, 150, { count: 4 });
  assert.equal(cannon.play(), true);
  assert.equal(cannon.play(), false, 'no second loop while one runs');
  let time = 0;
  while (queue.length && time < 30000) {
    queue.shift()(time);
    time += 16;
  }
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.running, false);
});

test('starPath alternates outer and inner corners with the first tip up', () => {
  const corners = starPath(10, 4);
  assert.equal(corners.length, 10);
  corners.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 4 : 10)) < 1e-9));
  assert.ok(Math.abs(corners[0][0]) < 1e-9 && Math.abs(corners[0][1] + 10) < 1e-9);
});

test('trip milestones report ticks and finishing the list once', () => {
  const tracker = new TravelOdysseyTripMilestones([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  assert.deepEqual(tracker.toggle('a', true), { count: 1, total: 3, ticked: true, complete: false });
  assert.equal(tracker.toggle('a', true).ticked, false, 'ticking twice is not a new tick');
  tracker.toggle('b', true);
  assert.equal(tracker.toggle('c', true).complete, true);
  assert.deepEqual(tracker.toggle('b', false), { count: 2, total: 3, ticked: false, complete: false });
  assert.equal(tracker.toggle('b', true).complete, true, 'finishing again celebrates again');
  tracker.reset();
  assert.equal(tracker.toggle('c', true).count, 1);
  assert.throws(() => tracker.toggle('zzz', true), RangeError);
});
