import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONFETTI_SHAPES,
  EdtechAcademyConfettiCannon,
  EdtechAcademyMilestoneTracker,
  MAX_BURST,
  MILESTONE_EVENT,
  SHAPE_DRAG,
  starVertices
} from './confetti-celebration.js';

// Seeded generator so every run builds the same particles.
function seeded(seed = 11) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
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

const makeCannon = (options = {}) => new EdtechAcademyConfettiCannon({ random: seeded(), requestFrame: null, ...options });
const countCalls = (ctx, name) => ctx.calls.filter(([call]) => call === name).length;

test('fireBurst adds the requested pieces at the origin', () => {
  const cannon = makeCannon();
  assert.equal(cannon.fireBurst(120, 340, { count: 30, shape: 'circle' }), 30);
  assert.equal(cannon.particles.length, 30);
  assert.ok(cannon.particles.every((p) => p.x === 120 && p.y === 340 && p.shape === 'circle' && p.drag === SHAPE_DRAG.circle));
});

test('mixed bursts use every shape and unknown shapes fall back to mixed', () => {
  const cannon = makeCannon();
  cannon.fireBurst(0, 0, { count: 6, shape: 'triangle' });
  assert.deepEqual([...new Set(cannon.particles.map((p) => p.shape))].sort(), [...CONFETTI_SHAPES].sort());
});

test('fireBurst clamps the count, uses the palette and rejects a bad origin', () => {
  const cannon = makeCannon({ maxParticles: 10000 });
  assert.equal(cannon.fireBurst(0, 0, { count: -4 }), 1);
  assert.equal(cannon.fireBurst(0, 0, { count: 5000 }), MAX_BURST);
  assert.equal(cannon.fireBurst(0, 0, { count: 'many' }), 150);
  cannon.clearCanvas();
  cannon.fireBurst(0, 0, { count: 20, colors: ['#123456'] });
  assert.ok(cannon.particles.every((p) => p.color === '#123456'));
  assert.throws(() => cannon.fireBurst(Number.NaN, 0), TypeError);
  assert.throws(() => cannon.fireBurst(10), TypeError);
});

test('pieces leave inside the cone around the launch angle', () => {
  const cannon = makeCannon();
  cannon.fireBurst(0, 0, { count: 60, angle: -60, spread: 30 });
  for (const p of cannon.particles) {
    const degrees = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(degrees >= -75.0001 && degrees <= -44.9999, `heading ${degrees} is outside the cone`);
  }
});

test('the oldest pieces are dropped once the particle cap is hit', () => {
  const cannon = makeCannon({ maxParticles: 40 });
  cannon.fireBurst(0, 0, { count: 30, shape: 'rectangle' });
  cannon.fireBurst(0, 0, { count: 25, shape: 'star' });
  assert.equal(cannon.particles.length, 40);
  assert.equal(cannon.particles.filter((p) => p.shape === 'star').length, 25);
});

test('updatePhysics applies gravity and drag', () => {
  const cannon = makeCannon({ width: 1e6, height: 1e6 });
  cannon.fireBurst(300, 300, { count: 1, shape: 'star', angle: 0, spread: 0, speed: 900 });
  const piece = cannon.particles[0];
  const startVx = piece.vx;
  assert.equal(cannon.updatePhysics(0.02), 1);
  assert.ok(piece.vy > 0, 'gravity pulls it down');
  assert.ok(piece.vx < startVx, 'drag slows it sideways');
  assert.ok(piece.x > 300 && piece.y > 300);
});

test('a falling piece settles at the terminal speed sqrt(gravity / drag)', () => {
  const cannon = makeCannon({ width: 1e9, height: 1e9 });
  cannon.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 90, spread: 0, speed: 0 });
  const piece = cannon.particles[0];
  piece.lifetime = 1e6;
  for (let i = 0; i < 400; i += 1) cannon.updatePhysics(1 / 60);
  const terminal = Math.sqrt(cannon.gravity / SHAPE_DRAG.circle);
  assert.ok(Math.abs(piece.vy - terminal) / terminal < 0.05, `vy ${piece.vy} vs ${terminal}`);
});

test('a long frame is capped and a bad delta does nothing', () => {
  const cannon = makeCannon({ width: 1e6, height: 1e6, gravity: 0 });
  cannon.fireBurst(0, 0, { count: 1, angle: 0, spread: 0, speed: 100, shape: 'circle' });
  cannon.updatePhysics(10);
  assert.ok(cannon.particles[0].x <= 100 / 20, 'moved at most one capped step');
  assert.equal(cannon.updatePhysics(0), 1);
  assert.equal(cannon.updatePhysics(-1), 1);
  assert.equal(cannon.updatePhysics('soon'), 1);
});

test('pieces are removed when they leave the screen or their time is up', () => {
  const cannon = makeCannon({ width: 500, height: 400 });
  cannon.fireBurst(250, 395, { count: 4, angle: 90, spread: 0, speed: 800 });
  cannon.fireBurst(250, 20, { count: 4, angle: -90, spread: 0, speed: 0 });
  for (let i = 0; i < 10; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 4, 'the downward burst is off screen');
  for (let i = 0; i < 200; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 0);
});

test('draw paints one shape per piece and balances save and restore', () => {
  const ctx = recordingContext();
  const cannon = makeCannon({ context: ctx });
  cannon.fireBurst(60, 60, { count: 9 });
  cannon.draw();
  assert.equal(countCalls(ctx, 'clearRect'), 1);
  assert.equal(countCalls(ctx, 'fill'), 9);
  assert.equal(countCalls(ctx, 'rect'), 3);
  assert.equal(countCalls(ctx, 'arc'), 3);
  assert.equal(countCalls(ctx, 'closePath'), 3);
  assert.equal(countCalls(ctx, 'save'), countCalls(ctx, 'restore'));
});

test('clearCanvas empties the pieces, cancels the frame and wipes the canvas', () => {
  const ctx = recordingContext();
  const cancelled = [];
  const cannon = makeCannon({ context: ctx, width: 640, height: 360, requestFrame: () => 7, cancelFrame: (id) => cancelled.push(id) });
  cannon.fireBurst(5, 5, { count: 12 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.isAnimating, true);
  cannon.clearCanvas();
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.isAnimating, false);
  assert.deepEqual(cancelled, [7]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 640, 360]);
});

test('the animation loop runs until the last piece is gone, then stops', () => {
  const queue = [];
  const cannon = makeCannon({ context: recordingContext(), width: 300, height: 300, requestFrame: (fn) => queue.push(fn) });
  cannon.fireBurst(150, 150, { count: 5 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.start(), false, 'a second start does not double the loop');
  let time = 0;
  while (queue.length && time < 30000) {
    queue.shift()(time);
    time += 16;
  }
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.isAnimating, false);
  assert.equal(queue.length, 0);
});

test('starVertices alternate between the outer and inner radius', () => {
  const points = starVertices(0, 0, 12, 5);
  assert.equal(points.length, 10);
  points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 5 : 12)) < 1e-9));
  assert.ok(Math.abs(points[0][0]) < 1e-9 && points[0][1] === -12, 'first tip points up');
});

test('the milestone tracker fires each checkpoint once and dispatches an event', () => {
  const target = new EventTarget();
  const events = [];
  target.addEventListener(MILESTONE_EVENT, (event) => events.push(event.detail));
  const tracker = new EdtechAcademyMilestoneTracker([{ at: 4, title: 'Half' }, { at: 2, title: 'Start' }, { at: 8, title: 'Done' }], { total: 8, target });

  assert.deepEqual(tracker.advance(), []);
  assert.deepEqual(tracker.advance().map((m) => m.at), [2]);
  assert.equal(events.length, 1);
  assert.equal(events[0].milestone.title, 'Start');
  assert.equal(events[0].progress, 2);

  assert.deepEqual(tracker.setProgress(20).map((m) => m.at), [4, 8], 'a jump returns every checkpoint crossed');
  assert.equal(tracker.progress, 8);
  assert.equal(tracker.complete, true);
  assert.equal(events.at(-1).milestone.title, 'Done');
  assert.deepEqual(tracker.advance(), []);
  assert.equal(events.length, 2);

  tracker.reset();
  assert.equal(tracker.progress, 0);
  assert.deepEqual(tracker.setProgress(3).map((m) => m.at), [2]);
});
