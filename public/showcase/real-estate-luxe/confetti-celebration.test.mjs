import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RealEstateLuxeConfettiCannon,
  RealEstateLuxeClosingTimeline,
  CLOSING_MILESTONES,
  MAX_BURST,
  SHAPES,
  starPoints
} from './confetti-celebration.js';

// Small seeded generator so every run gets the same particles.
function seeded(seed = 11) {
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

const cannon = (options = {}) => new RealEstateLuxeConfettiCannon({ random: seeded(), requestFrame: null, ...options });
const count = (ctx, name) => ctx.calls.filter((call) => call[0] === name).length;

test('fireBurst adds the requested number of particles at the origin', () => {
  const c = cannon();
  assert.equal(c.fireBurst(120, 240, { count: 30, shape: 'star' }), 30);
  assert.equal(c.particles.length, 30);
  assert.ok(c.particles.every((p) => p.x === 120 && p.y === 240 && p.shape === 'star'));
});

test('a mixed burst uses every shape and an unknown shape falls back to mixed', () => {
  const c = cannon();
  c.fireBurst(0, 0, { count: 6, shape: 'triangle' });
  assert.deepEqual([...new Set(c.particles.map((p) => p.shape))].sort(), [...SHAPES].sort());
});

test('fireBurst clamps the count and rejects a missing origin', () => {
  const c = cannon({ maxParticles: 10000 });
  assert.equal(c.fireBurst(0, 0, { count: -5 }), 1);
  assert.equal(c.fireBurst(0, 0, { count: 50000 }), MAX_BURST);
  assert.equal(c.fireBurst(0, 0, { count: 'many' }), 120);
  assert.throws(() => c.fireBurst(Number.NaN, 10), TypeError);
  assert.throws(() => c.fireBurst(10), TypeError);
});

test('particles leave inside the cone around the given angle', () => {
  const c = cannon();
  c.fireBurst(0, 0, { count: 60, angle: -60, spread: 30 });
  for (const p of c.particles) {
    const degrees = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(degrees >= -75 && degrees <= -45, `angle ${degrees} is outside the cone`);
  }
});

test('the oldest particles are dropped once the cap is reached', () => {
  const c = cannon({ maxParticles: 40 });
  c.fireBurst(0, 0, { count: 30, shape: 'circle' });
  c.fireBurst(0, 0, { count: 25, shape: 'rectangle' });
  assert.equal(c.particles.length, 40);
  assert.equal(c.particles.filter((p) => p.shape === 'rectangle').length, 25);
});

test('updatePhysics: gravity pulls down and drag slows a fast throw', () => {
  const c = cannon({ width: 1e6, height: 1e6 });
  c.fireBurst(500, 500, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 900 });
  const p = c.particles[0];
  const startVx = p.vx;
  c.updatePhysics(0.02);
  assert.ok(p.vy > 0, 'should start falling');
  assert.ok(p.vx < startVx, 'drag should slow the sideways speed');
  assert.ok(p.x > 500);
});

test('updatePhysics: falling pieces settle near the terminal speed sqrt(g / drag)', () => {
  const c = cannon({ width: 1e9, height: 1e9 });
  c.fireBurst(0, 0, { count: 1, shape: 'star', angle: 90, spread: 0, speed: 0 });
  const p = c.particles[0];
  p.life = 1000;
  for (let i = 0; i < 300; i += 1) c.updatePhysics(1 / 60);
  const terminal = Math.sqrt(c.gravity / p.drag);
  assert.ok(Math.abs(p.vy - terminal) / terminal < 0.05, `vy ${p.vy} vs terminal ${terminal}`);
});

test('updatePhysics caps long frames and ignores bad deltas', () => {
  const c = cannon({ width: 1e6, height: 1e6 });
  c.fireBurst(0, 0, { count: 1, angle: 0, spread: 0, speed: 100 });
  c.updatePhysics(10);
  assert.ok(c.particles[0].x < 10);
  assert.equal(c.updatePhysics(0), 1);
  assert.equal(c.updatePhysics(-1), 1);
  assert.equal(c.updatePhysics('soon'), 1);
});

test('particles are removed when they fall off screen or run out of life', () => {
  const c = cannon({ width: 400, height: 300 });
  c.fireBurst(200, 290, { count: 4, angle: 90, spread: 0, speed: 600 });
  c.fireBurst(200, 10, { count: 4, angle: -90, spread: 0, speed: 0 });
  for (let i = 0; i < 10; i += 1) c.updatePhysics(0.05);
  assert.equal(c.particles.length, 4, 'the downward burst should be gone');
  for (let i = 0; i < 200; i += 1) c.updatePhysics(0.05);
  assert.equal(c.particles.length, 0);
});

test('draw paints one shape per particle', () => {
  const ctx = fakeContext();
  const c = cannon({ context: ctx });
  c.fireBurst(50, 50, { count: 9 });
  c.draw();
  assert.equal(count(ctx, 'clearRect'), 1);
  assert.equal(count(ctx, 'fill'), 9);
  assert.equal(count(ctx, 'rect'), 3);
  assert.equal(count(ctx, 'arc'), 3);
  assert.equal(count(ctx, 'closePath'), 3);
  assert.equal(count(ctx, 'save'), count(ctx, 'restore'));
});

test('clearCanvas removes every particle, stops the loop and wipes the canvas', () => {
  const ctx = fakeContext();
  const cancelled = [];
  const c = cannon({ context: ctx, width: 360, height: 640, requestFrame: () => 7, cancelFrame: (id) => cancelled.push(id) });
  c.fireBurst(10, 10, { count: 15 });
  assert.equal(c.play(), true);
  c.clearCanvas();
  assert.equal(c.particles.length, 0);
  assert.equal(c.running, false);
  assert.deepEqual(cancelled, [7]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 360, 640]);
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

test('closing timeline advances in order, ends on the finale and can be reset', () => {
  const timeline = new RealEstateLuxeClosingTimeline();
  assert.deepEqual(timeline.states(), ['next', 'pending', 'pending', 'pending', 'pending']);
  assert.equal(timeline.advance().id, 'offer');
  assert.equal(timeline.next.id, 'inspection');
  for (let i = 0; i < 3; i += 1) timeline.advance();
  const last = timeline.advance();
  assert.equal(last.id, 'keys');
  assert.equal(last.finale, true);
  assert.equal(timeline.isDone, true);
  assert.equal(timeline.advance(), null);
  assert.deepEqual(timeline.states(), ['done', 'done', 'done', 'done', 'done']);
  timeline.reset();
  assert.equal(timeline.next.id, CLOSING_MILESTONES[0].id);
  assert.throws(() => new RealEstateLuxeClosingTimeline([]), TypeError);
});
