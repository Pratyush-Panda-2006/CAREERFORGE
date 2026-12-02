import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LISTENING_MILESTONES,
  MAX_BURST,
  PodcastAudioStreamConfettiCannon,
  PodcastAudioStreamMilestones,
  SEASON_LENGTH,
  SHAPES,
  starPoints,
} from './confetti-celebration.js';

// Seeded generator so every run builds the same particles.
function seeded(seed = 11) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// Records every drawing call so the tests can count shapes.
function recordingContext() {
  const calls = [];
  const ctx = { calls, globalAlpha: 1, fillStyle: '' };
  for (const name of ['clearRect', 'save', 'restore', 'translate', 'rotate', 'beginPath', 'rect', 'arc', 'moveTo', 'lineTo', 'closePath', 'fill']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  return ctx;
}

const make = (options = {}) => new PodcastAudioStreamConfettiCannon({ random: seeded(), requestFrame: null, ...options });
const calls = (ctx, name) => ctx.calls.filter((call) => call[0] === name).length;

test('fireBurst adds the requested pieces at the origin', () => {
  const cannon = make();
  assert.equal(cannon.fireBurst(120, 340, { count: 30, shape: 'circle' }), 30);
  assert.equal(cannon.particles.length, 30);
  assert.ok(cannon.particles.every((p) => p.x === 120 && p.y === 340 && p.shape === 'circle'));
});

test('a mixed burst uses every shape and an unknown shape falls back to mixed', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 6, shape: 'triangle' });
  assert.deepEqual([...new Set(cannon.particles.map((p) => p.shape))].sort(), [...SHAPES].sort());
});

test('fireBurst clamps the count and rejects a missing origin', () => {
  const cannon = make({ maxParticles: 10000 });
  assert.equal(cannon.fireBurst(0, 0, { count: -5 }), 1);
  assert.equal(cannon.fireBurst(0, 0, { count: 5000 }), MAX_BURST);
  assert.equal(cannon.fireBurst(0, 0, { count: 'loads' }), 120);
  assert.equal(cannon.fireBurst(0, 0, { count: true }), 120);
  assert.throws(() => cannon.fireBurst(Number.NaN, 4), TypeError);
  assert.throws(() => cannon.fireBurst(4), TypeError);
});

test('pieces leave inside the cone around the angle', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 60, angle: -60, spread: 30 });
  for (const p of cannon.particles) {
    const degrees = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(degrees >= -75 && degrees <= -45, `heading ${degrees} is outside the cone`);
  }
});

test('custom colors are used and the cap drops the oldest pieces', () => {
  const cannon = make({ maxParticles: 40 });
  cannon.fireBurst(0, 0, { count: 30, shape: 'star', colors: ['#123456'] });
  cannon.fireBurst(0, 0, { count: 25, shape: 'rectangle' });
  assert.equal(cannon.particles.length, 40);
  assert.equal(cannon.particles.filter((p) => p.shape === 'rectangle').length, 25);
  assert.ok(cannon.particles.filter((p) => p.shape === 'star').every((p) => p.color === '#123456'));
});

test('updatePhysics pulls pieces down and drag slows a sideways throw', () => {
  const cannon = make({ width: 1e6, height: 1e6 });
  cannon.fireBurst(500, 500, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 900 });
  const [p] = cannon.particles;
  const startVx = p.vx;
  assert.equal(cannon.updatePhysics(1 / 60), 1);
  assert.ok(p.vy > 0, 'gravity should start the fall');
  assert.ok(p.vx < startVx, 'drag should slow it down');
  assert.ok(p.x > 500);
});

test('a falling piece settles near its terminal speed', () => {
  const cannon = make({ width: 1e9, height: 1e9 });
  cannon.fireBurst(0, 0, { count: 1, shape: 'star', angle: 90, spread: 0, speed: 0 });
  const [p] = cannon.particles;
  p.life = 1000;
  for (let i = 0; i < 400; i += 1) cannon.updatePhysics(1 / 60);
  const terminal = Math.sqrt(cannon.gravity / p.drag);
  assert.ok(Math.abs(p.vy - terminal) / terminal < 0.05, `vy ${p.vy} vs terminal ${terminal}`);
});

test('a long frame is capped and bad deltas do nothing', () => {
  const cannon = make({ width: 1e6, height: 1e6 });
  cannon.fireBurst(0, 0, { count: 1, angle: 0, spread: 0, speed: 100 });
  cannon.updatePhysics(8);
  assert.ok(cannon.particles[0].x < 6, 'an 8 s gap should move it like a 50 ms frame');
  const before = { ...cannon.particles[0] };
  assert.equal(cannon.updatePhysics(0), 1);
  assert.equal(cannon.updatePhysics(-2), 1);
  assert.equal(cannon.updatePhysics('soon'), 1);
  assert.deepEqual(cannon.particles[0], before);
});

test('pieces go away once they leave the screen or run out of life', () => {
  const cannon = make({ width: 400, height: 300 });
  cannon.fireBurst(200, 295, { count: 4, angle: 90, spread: 0, speed: 700 });
  cannon.fireBurst(200, 20, { count: 4, angle: -90, spread: 0, speed: 0 });
  for (let i = 0; i < 8; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 4, 'the downward burst should have dropped off');
  for (let i = 0; i < 200; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 0);
});

test('draw paints one shape per piece', () => {
  const ctx = recordingContext();
  const cannon = make({ context: ctx });
  cannon.fireBurst(40, 40, { count: 9 });
  cannon.draw();
  assert.equal(calls(ctx, 'clearRect'), 1);
  assert.equal(calls(ctx, 'fill'), 9);
  assert.equal(calls(ctx, 'rect'), 3);
  assert.equal(calls(ctx, 'arc'), 3);
  assert.equal(calls(ctx, 'closePath'), 3);
  assert.equal(calls(ctx, 'save'), calls(ctx, 'restore'));
});

test('clearCanvas empties the list, cancels the frame and wipes the canvas', () => {
  const ctx = recordingContext();
  const cancelled = [];
  const cannon = make({ context: ctx, width: 300, height: 200, requestFrame: () => 7, cancelFrame: (id) => cancelled.push(id) });
  cannon.fireBurst(10, 10, { count: 15 });
  assert.equal(cannon.play(), true);
  assert.equal(cannon.running, true);
  cannon.clearCanvas();
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.running, false);
  assert.deepEqual(cancelled, [7]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 300, 200]);
});

test('play keeps requesting frames until the last piece is gone', () => {
  const queue = [];
  const cannon = make({ context: recordingContext(), width: 300, height: 300, requestFrame: (fn) => queue.push(fn) });
  cannon.fireBurst(150, 150, { count: 5 });
  assert.equal(cannon.play(), true);
  assert.equal(cannon.play(), false, 'a second call must not start another loop');
  let now = 0;
  while (queue.length && now < 30000) {
    queue.shift()(now);
    now += 16;
  }
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.running, false);
  assert.equal(queue.length, 0);
  assert.equal(make({ requestFrame: null }).play(), false);
});

test('starPoints alternates outer and inner radius with the first tip up', () => {
  const points = starPoints(0, 0, 12, 5);
  assert.equal(points.length, 10);
  points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 5 : 12)) < 1e-9));
  assert.ok(Math.abs(points[0][0]) < 1e-9);
  assert.equal(points[0][1], -12);
});

test('listening milestones fire once each, in order, and re-arm on reset', () => {
  const milestones = new PodcastAudioStreamMilestones(LISTENING_MILESTONES);
  assert.equal(LISTENING_MILESTONES.at(-1).at, SEASON_LENGTH);
  assert.deepEqual(milestones.update(0), []);
  assert.deepEqual(milestones.update(1).map((m) => m.at), [1]);
  assert.deepEqual(milestones.update(3), []);
  assert.deepEqual(milestones.update(10).map((m) => m.at), [5, 10]);
  assert.deepEqual(milestones.update(10), []);
  milestones.reset();
  assert.deepEqual(milestones.update(6).map((m) => m.at), [1, 5]);
});
