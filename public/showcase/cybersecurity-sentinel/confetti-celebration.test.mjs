import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AIR_RESISTANCE,
  BURST_LIMIT,
  CybersecuritySentinelConfettiCannon,
  CybersecuritySentinelMilestoneTriggers,
  MAX_FRAME,
  SHAPES,
  starOutline,
} from './confetti-celebration.js';

// Repeatable random numbers so every run builds the same particles.
function lcg(seed = 11) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state / 2 ** 32;
  };
}

// Records every 2D context call the cannon makes.
function recorder() {
  const calls = [];
  const ctx = { calls, globalAlpha: 1, fillStyle: '' };
  for (const name of ['clearRect', 'save', 'restore', 'translate', 'rotate', 'beginPath', 'rect', 'arc', 'moveTo', 'lineTo', 'closePath', 'fill']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  return ctx;
}

const make = (options = {}) => new CybersecuritySentinelConfettiCannon({ random: lcg(), requestFrame: null, ...options });
const called = (ctx, name) => ctx.calls.filter(([fn]) => fn === name).length;

test('fireBurst adds the requested pieces at the origin with the chosen shape', () => {
  const cannon = make();
  assert.equal(cannon.fireBurst(120, 340, { count: 30, shape: 'circle' }), 30);
  assert.equal(cannon.particles.length, 30);
  assert.ok(cannon.particles.every((p) => p.x === 120 && p.y === 340 && p.shape === 'circle'));
  assert.ok(cannon.particles.every((p) => p.k === AIR_RESISTANCE.circle));
});

test('a mixed or unknown shape cycles through rectangles, circles and stars', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 6, shape: 'triangle' });
  assert.deepEqual(cannon.particles.map((p) => p.shape), [...SHAPES, ...SHAPES]);
});

test('fireBurst clamps the count and rejects a bad origin', () => {
  const cannon = make({ maxParticles: 5000 });
  assert.equal(cannon.fireBurst(0, 0, { count: -4 }), 1);
  assert.equal(cannon.fireBurst(0, 0, { count: 1e6 }), BURST_LIMIT);
  assert.equal(cannon.fireBurst(0, 0, { count: 'many' }), 100);
  assert.throws(() => cannon.fireBurst(Number.NaN, 0), TypeError);
  assert.throws(() => cannon.fireBurst(10), TypeError);
});

test('pieces leave inside the cone around the direction', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 60, direction: -45, spread: 30 });
  for (const p of cannon.particles) {
    const degrees = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(degrees >= -60 - 1e-9 && degrees <= -30 + 1e-9, `${degrees} is outside the cone`);
  }
});

test('the oldest pieces are dropped when the particle cap is hit', () => {
  const cannon = make({ maxParticles: 40 });
  cannon.fireBurst(0, 0, { count: 30, shape: 'rectangle' });
  cannon.fireBurst(0, 0, { count: 25, shape: 'star' });
  assert.equal(cannon.particles.length, 40);
  assert.equal(cannon.particles.filter((p) => p.shape === 'star').length, 25);
});

test('gravity pulls pieces down while drag slows them', () => {
  const cannon = make({ width: 1e6, height: 1e6 });
  cannon.fireBurst(100, 100, { count: 1, shape: 'star', direction: 0, spread: 0, power: 900 });
  const [p] = cannon.particles;
  const startSpeed = p.vx;
  cannon.updatePhysics(0.05);
  assert.ok(p.vy > 0, 'gravity should make it start falling');
  assert.ok(p.vx < startSpeed, 'drag should eat into the sideways speed');
  assert.ok(p.x > 100 && p.y > 100);
});

test('every shape settles at its own terminal speed, rectangles slowest', () => {
  const speeds = {};
  for (const shape of SHAPES) {
    const cannon = make({ width: 1e9, height: 1e9 });
    cannon.fireBurst(0, 0, { count: 1, shape, direction: 90, spread: 0, power: 0 });
    const [p] = cannon.particles;
    p.lifetime = 1e6;
    p.flipRate = 0;
    p.flip = Math.PI / 2; // no sideways sway, so the fall is purely vertical
    for (let i = 0; i < 240; i += 1) cannon.updatePhysics(1 / 60);
    const terminal = Math.sqrt(cannon.gravity / AIR_RESISTANCE[shape]);
    assert.ok(Math.abs(p.vy - terminal) / terminal < 0.03, `${shape}: ${p.vy} vs ${terminal}`);
    speeds[shape] = p.vy;
  }
  assert.ok(speeds.rectangle < speeds.star && speeds.star < speeds.circle);
});

test('a big frame gap is capped and bad deltas do nothing', () => {
  const capped = make({ width: 1e6, height: 1e6 });
  const exact = make({ width: 1e6, height: 1e6 });
  for (const cannon of [capped, exact]) cannon.fireBurst(0, 0, { count: 1, direction: 0, spread: 0, power: 400 });
  capped.updatePhysics(30);
  exact.updatePhysics(MAX_FRAME);
  assert.equal(capped.particles[0].x, exact.particles[0].x);
  assert.equal(capped.updatePhysics(-1), 1);
  assert.equal(capped.updatePhysics('soon'), 1);
  assert.ok(Math.abs(capped.particles[0].age - MAX_FRAME) < 1e-9, 'only MAX_FRAME seconds were simulated');
});

test('splitting a frame into smaller calls gives nearly the same path', () => {
  const once = make({ width: 1e6, height: 1e6 });
  const many = make({ width: 1e6, height: 1e6 });
  for (const cannon of [once, many]) cannon.fireBurst(0, 0, { count: 1, direction: -70, spread: 0, power: 800 });
  once.updatePhysics(0.1);
  for (let i = 0; i < 10; i += 1) many.updatePhysics(0.01);
  assert.ok(Math.abs(once.particles[0].y - many.particles[0].y) < 0.5);
});

test('pieces are removed off screen or when their lifetime ends', () => {
  const cannon = make({ width: 400, height: 300 });
  cannon.fireBurst(200, 295, { count: 4, direction: 90, spread: 0, power: 500 });
  cannon.fireBurst(200, 20, { count: 4, direction: -90, spread: 0, power: 0 });
  for (let i = 0; i < 4; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 4, 'the downward burst left the screen');
  for (let i = 0; i < 100; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 0);
});

test('draw clears once and paints one shape per piece', () => {
  const ctx = recorder();
  const cannon = make({ context: ctx });
  cannon.fireBurst(60, 60, { count: 9 });
  cannon.draw();
  assert.equal(called(ctx, 'clearRect'), 1);
  assert.equal(called(ctx, 'fill'), 9);
  assert.equal(called(ctx, 'rect'), 3);
  assert.equal(called(ctx, 'arc'), 3);
  assert.equal(called(ctx, 'closePath'), 3);
  assert.equal(called(ctx, 'save'), called(ctx, 'restore'));
});

test('the animation loop stops by itself once the last piece is gone', () => {
  const queue = [];
  const cannon = make({ context: recorder(), width: 300, height: 300, requestFrame: (fn) => queue.push(fn) });
  cannon.fireBurst(150, 150, { count: 5 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.start(), false, 'a running loop is not started twice');
  let time = 0;
  while (queue.length && time < 30000) {
    queue.shift()(time);
    time += 16;
  }
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.isRunning, false);
  assert.equal(queue.length, 0);
});

test('clearCanvas empties the list, cancels the frame and wipes the canvas', () => {
  const ctx = recorder();
  const cancelled = [];
  const cannon = make({ context: ctx, width: 640, height: 480, requestFrame: () => 7, cancelFrame: (id) => cancelled.push(id) });
  cannon.fireBurst(10, 10, { count: 12 });
  cannon.start();
  cannon.clearCanvas();
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.isRunning, false);
  assert.deepEqual(cancelled, [7]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 640, 480]);
});

test('starOutline alternates outer tips and inner notches, first tip up', () => {
  const points = starOutline(10, 4);
  assert.equal(points.length, 10);
  points.forEach(({ x, y }, i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 4 : 10)) < 1e-9));
  assert.ok(Math.abs(points[0].x) < 1e-9);
  assert.equal(points[0].y, -10);
});

test('milestone triggers fire once each, lowest first, and can be re-armed', () => {
  const triggers = new CybersecuritySentinelMilestoneTriggers([
    { id: 'zero', at: 6 },
    { id: 'first', at: 1 },
    { id: 'half', at: 3 },
  ]);
  assert.deepEqual(triggers.check(0), []);
  assert.deepEqual(triggers.check(1).map((m) => m.id), ['first']);
  assert.deepEqual(triggers.check(2), []);
  assert.deepEqual(triggers.check(6).map((m) => m.id), ['half', 'zero']);
  assert.deepEqual(triggers.check(6), []);
  assert.equal(triggers.hasFired('half'), true);
  triggers.rearm();
  assert.equal(triggers.hasFired('half'), false);
  assert.deepEqual(triggers.check(3).map((m) => m.id), ['first', 'half']);
});
