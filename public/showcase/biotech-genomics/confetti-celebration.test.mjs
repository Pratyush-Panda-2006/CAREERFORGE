import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BiotechGenomicsConfettiCannon, BiotechGenomicsMilestones, MAX_BURST, SHAPES, starPoints } from './confetti-celebration.js';

// Small seeded generator so every run gets the same particles.
function seeded(seed = 7) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function fakeContext() {
  const calls = [];
  const record = (name) => (...args) => calls.push([name, ...args]);
  const ctx = { calls, globalAlpha: 1, fillStyle: '' };
  for (const name of ['clearRect', 'save', 'restore', 'translate', 'rotate', 'beginPath', 'rect', 'arc', 'moveTo', 'lineTo', 'closePath', 'fill']) {
    ctx[name] = record(name);
  }
  return ctx;
}

const cannon = (options = {}) => new BiotechGenomicsConfettiCannon({ random: seeded(), requestFrame: null, ...options });
const count = (ctx, name) => ctx.calls.filter((call) => call[0] === name).length;

test('fireBurst adds the requested number of particles at the origin', () => {
  const c = cannon();
  assert.equal(c.fireBurst(100, 200, { count: 40, shape: 'star' }), 40);
  assert.equal(c.particles.length, 40);
  assert.ok(c.particles.every((p) => p.x === 100 && p.y === 200 && p.shape === 'star'));
});

test('a mixed burst uses every shape and an unknown shape falls back to mixed', () => {
  const c = cannon();
  c.fireBurst(0, 0, { count: 9, shape: 'hexagon' });
  assert.deepEqual([...new Set(c.particles.map((p) => p.shape))].sort(), [...SHAPES].sort());
});

test('fireBurst clamps the count and rejects a missing origin', () => {
  const c = cannon({ maxParticles: 10000 });
  assert.equal(c.fireBurst(0, 0, { count: 0 }), 1);
  assert.equal(c.fireBurst(0, 0, { count: 99999 }), MAX_BURST);
  assert.equal(c.fireBurst(0, 0, { count: 'lots' }), 120);
  assert.throws(() => c.fireBurst(undefined, 10), TypeError);
});

test('particles leave inside the cone around the given angle', () => {
  const c = cannon();
  c.fireBurst(0, 0, { count: 50, angle: -90, spread: 40 });
  for (const p of c.particles) {
    const degrees = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(degrees >= -110 && degrees <= -70, `angle ${degrees} is outside the cone`);
  }
});

test('the oldest particles are dropped once the cap is reached', () => {
  const c = cannon({ maxParticles: 50 });
  c.fireBurst(0, 0, { count: 40, shape: 'circle' });
  c.fireBurst(0, 0, { count: 30, shape: 'star' });
  assert.equal(c.particles.length, 50);
  assert.equal(c.particles.filter((p) => p.shape === 'star').length, 30);
});

test('gravity pulls particles down and drag slows a fast throw', () => {
  const c = cannon({ height: 100000, width: 100000 });
  c.fireBurst(500, 500, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 1000 });
  const p = c.particles[0];
  const startVx = p.vx;
  c.updatePhysics(0.02);
  assert.ok(p.vy > 0, 'should start falling');
  assert.ok(p.vx < startVx, 'drag should slow the sideways speed');
  assert.ok(p.x > 500);
});

test('falling particles settle near the terminal speed sqrt(g / drag)', () => {
  const c = cannon({ height: 1e9, width: 1e9 });
  c.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 90, spread: 0, speed: 0 });
  const p = c.particles[0];
  p.life = 1000;
  for (let i = 0; i < 300; i += 1) c.updatePhysics(1 / 60);
  const terminal = Math.sqrt(c.gravity / p.drag);
  assert.ok(Math.abs(p.vy - terminal) / terminal < 0.05, `vy ${p.vy} vs terminal ${terminal}`);
});

test('a long frame is capped so particles do not jump', () => {
  const c = cannon({ height: 1e6, width: 1e6 });
  c.fireBurst(0, 0, { count: 1, angle: 0, spread: 0, speed: 100 });
  c.updatePhysics(5);
  assert.ok(c.particles[0].x < 10);
  assert.equal(c.updatePhysics(-1), 1);
  assert.equal(c.updatePhysics(Number.NaN), 1);
});

test('particles are removed when they fall off screen or run out of life', () => {
  const c = cannon({ width: 400, height: 300 });
  c.fireBurst(200, 290, { count: 5, angle: 90, spread: 0, speed: 600 });
  c.fireBurst(200, 10, { count: 5, angle: -90, spread: 0, speed: 0 });
  for (let i = 0; i < 10; i += 1) c.updatePhysics(0.05);
  assert.equal(c.particles.length, 5, 'the downward burst should be gone');
  for (let i = 0; i < 200; i += 1) c.updatePhysics(0.05);
  assert.equal(c.particles.length, 0);
});

test('draw paints one shape per particle', () => {
  const ctx = fakeContext();
  const c = cannon({ context: ctx });
  c.fireBurst(50, 50, { count: 6 });
  c.draw();
  assert.equal(count(ctx, 'clearRect'), 1);
  assert.equal(count(ctx, 'fill'), 6);
  assert.equal(count(ctx, 'rect'), 2);
  assert.equal(count(ctx, 'arc'), 2);
  assert.equal(count(ctx, 'closePath'), 2);
  assert.equal(count(ctx, 'save'), count(ctx, 'restore'));
});

test('clearCanvas removes every particle, stops the loop and wipes the canvas', () => {
  const ctx = fakeContext();
  const cancelled = [];
  const c = cannon({ context: ctx, width: 320, height: 240, requestFrame: () => 42, cancelFrame: (id) => cancelled.push(id) });
  c.fireBurst(10, 10, { count: 20 });
  assert.equal(c.play(), true);
  c.clearCanvas();
  assert.equal(c.particles.length, 0);
  assert.equal(c.running, false);
  assert.deepEqual(cancelled, [42]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 320, 240]);
});

test('play keeps asking for frames until the last particle is gone', () => {
  const frames = [];
  const c = cannon({ context: fakeContext(), width: 200, height: 200, requestFrame: (fn) => frames.push(fn) });
  c.fireBurst(100, 100, { count: 3 });
  assert.equal(c.play(), true);
  assert.equal(c.play(), false, 'a second play call should not start another loop');
  let now = 0;
  while (frames.length && now < 20000) {
    frames.shift()(now);
    now += 16;
  }
  assert.equal(c.particles.length, 0);
  assert.equal(c.running, false);
  assert.equal(frames.length, 0);
});

test('starPoints alternates between the outer and inner radius', () => {
  const points = starPoints(0, 0, 10, 4);
  assert.equal(points.length, 10);
  points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 4 : 10)) < 1e-9));
  assert.ok(Math.abs(points[0][0]) < 1e-9 && points[0][1] === -10, 'the first tip points up');
});

test('milestones fire once each, in order, and can be re-armed', () => {
  const milestones = new BiotechGenomicsMilestones([{ at: 20 }, { at: 10 }, { at: 30 }]);
  assert.deepEqual(milestones.update(5), []);
  assert.deepEqual(milestones.update(10).map((m) => m.at), [10]);
  assert.deepEqual(milestones.update(15), []);
  assert.deepEqual(milestones.update(30).map((m) => m.at), [20, 30]);
  assert.deepEqual(milestones.update(30), []);
  milestones.reset();
  assert.deepEqual(milestones.update(12).map((m) => m.at), [10]);
});
