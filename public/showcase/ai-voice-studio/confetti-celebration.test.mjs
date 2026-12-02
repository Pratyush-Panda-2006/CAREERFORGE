import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AiVoiceStudioConfettiCannon, AiVoiceStudioRenderBatch, DRAG, GRAVITY, MAX_STEP, SHAPES, formatDuration, starPoints
} from './confetti-celebration.js';

// Same particles on every run.
function lcg(seed = 11) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function recordingContext() {
  const calls = [];
  return new Proxy({ calls }, {
    get: (target, name) => (name in target ? target[name] : (...args) => calls.push(name)),
    set: (target, name, value) => { target[name] = value; return true; }
  });
}

const make = (options = {}) => new AiVoiceStudioConfettiCannon({ random: lcg(), ...options });

test('fireBurst adds particles at the origin and returns how many', () => {
  const cannon = make();
  assert.equal(cannon.fireBurst(320, 480, { count: 30, shape: 'circle' }), 30);
  assert.equal(cannon.particles.length, 30);
  assert.ok(cannon.particles.every((p) => p.x === 320 && p.y === 480 && p.shape === 'circle'));
});

test('mixed bursts cycle through every shape and unknown shapes fall back to mixed', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 6, shape: 'hexagon' });
  assert.deepEqual(cannon.particles.map((p) => p.shape), [...SHAPES, ...SHAPES]);
});

test('count is clamped, defaults when not a number, and the origin must be numeric', () => {
  const cannon = make({ maxParticles: 5000 });
  assert.equal(cannon.fireBurst(0, 0, { count: -4 }), 1);
  assert.equal(cannon.fireBurst(0, 0, { count: 10000 }), 400);
  assert.equal(cannon.fireBurst(0, 0, { count: 'loads' }), 120);
  assert.throws(() => cannon.fireBurst('left', 0), TypeError);
  assert.throws(() => cannon.fireBurst(0, NaN), TypeError);
});

test('every particle leaves inside the cone around the aim angle', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 80, angle: -60, spread: 30, speed: 500 });
  for (const p of cannon.particles) {
    const degrees = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(degrees >= -75.0001 && degrees <= -44.9999, `${degrees} is outside -75..-45`);
    const speed = Math.hypot(p.vx, p.vy);
    assert.ok(speed >= 500 * 0.55 - 1e-9 && speed <= 500 + 1e-9);
  }
});

test('reduced motion turns bursts into a no-op', () => {
  let reduce = true;
  const cannon = make({ reducedMotion: () => reduce });
  assert.equal(cannon.fireBurst(10, 10, { count: 50 }), 0);
  assert.equal(cannon.particles.length, 0);
  reduce = false;
  assert.equal(cannon.fireBurst(10, 10, { count: 50 }), 50);
});

test('the live particle cap drops the oldest pieces first', () => {
  const cannon = make({ maxParticles: 100 });
  cannon.fireBurst(0, 0, { count: 80, shape: 'rectangle' });
  cannon.fireBurst(0, 0, { count: 60, shape: 'star' });
  assert.equal(cannon.particles.length, 100);
  assert.equal(cannon.particles.filter((p) => p.shape === 'star').length, 60);
});

test('gravity pulls down and drag bleeds off sideways speed', () => {
  const cannon = make({ width: 1e6, height: 1e6 });
  cannon.fireBurst(1000, 1000, { count: 1, shape: 'star', angle: 0, spread: 0, speed: 800 });
  const p = cannon.particles[0];
  p.sway = 0;
  const before = p.vx;
  cannon.updatePhysics(0.02);
  assert.ok(p.vy > 0);
  assert.ok(Math.abs(p.vx - before * Math.exp(-DRAG.star * 0.02)) < 1e-9);
  assert.ok(p.x > 1000);
});

test('each shape settles at its own terminal speed, ribbons slowest', () => {
  const terminal = {};
  for (const shape of SHAPES) {
    const cannon = make({ width: 1e9, height: 1e9 });
    cannon.fireBurst(0, 0, { count: 1, shape, speed: 0 });
    const p = cannon.particles[0];
    p.life = 1e6;
    for (let i = 0; i < 400; i += 1) cannon.updatePhysics(0.02);
    terminal[shape] = p.vy;
    const expected = GRAVITY / DRAG[shape];
    assert.ok(Math.abs(p.vy - expected) / expected < 0.05, `${shape}: ${p.vy} vs about ${expected}`);
  }
  assert.ok(terminal.rectangle < terminal.star && terminal.star < terminal.circle);
});

test('a long frame is capped so a background tab does not fling pieces', () => {
  const a = make({ width: 1e6, height: 1e6 });
  const b = make({ width: 1e6, height: 1e6 });
  a.fireBurst(0, 0, { count: 1, speed: 300 });
  b.fireBurst(0, 0, { count: 1, speed: 300 });
  a.updatePhysics(5);
  b.updatePhysics(MAX_STEP);
  assert.deepEqual(a.particles[0], b.particles[0]);
  assert.equal(a.updatePhysics(-1), 1, 'a negative delta changes nothing');
});

test('pieces are removed when they expire or fall off screen', () => {
  const cannon = make({ width: 400, height: 300 });
  cannon.fireBurst(200, 100, { count: 20, speed: 0 });
  cannon.particles[0].y = 500;
  cannon.particles[1].age = cannon.particles[1].life;
  assert.equal(cannon.updatePhysics(0.016), 18);
  for (let i = 0; i < 1000 && cannon.particles.length; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 0);
});

test('the frame loop draws until the last piece is gone, and clearCanvas stops it', () => {
  const frames = [];
  const cancelled = [];
  const ctx = recordingContext();
  const cannon = make({
    ctx, width: 400, height: 300,
    requestFrame: (fn) => frames.push(fn),
    cancelFrame: (id) => cancelled.push(id)
  });
  cannon.fireBurst(200, 150, { count: 12 });
  cannon.fireBurst(200, 150, { count: 12 });
  assert.equal(frames.length, 1, 'a second burst reuses the running loop');
  let time = 0;
  while (frames.length) {
    time += 16;
    frames.shift()(time);
  }
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.frameId, null);
  assert.ok(ctx.calls.includes('arc') && ctx.calls.includes('rect') && ctx.calls.includes('lineTo'));

  cannon.fireBurst(10, 10, { count: 5 });
  const id = cannon.frameId;
  ctx.calls.length = 0;
  cannon.clearCanvas();
  assert.deepEqual(cancelled, [id]);
  assert.equal(cannon.particles.length, 0);
  assert.deepEqual(ctx.calls, ['clearRect']);
});

test('starPoints alternates outer and inner corners starting at the top', () => {
  const points = starPoints(10, 4);
  assert.equal(points.length, 10);
  assert.ok(Math.abs(points[0][0]) < 1e-9 && Math.abs(points[0][1] + 10) < 1e-9);
  points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 4 : 10)) < 1e-9));
});

test('the render batch hits each milestone once, in order', () => {
  const batch = new AiVoiceStudioRenderBatch([1, 2, 3, 4, 5, 6].map((n) => ({ title: `Ch ${n}`, voice: 'Aria', seconds: 60 })));
  const seen = [];
  while (!batch.finished) seen.push(batch.completeNext().milestones.map((m) => m.id));
  assert.deepEqual(seen, [['first'], [], ['half'], [], [], ['done']]);
  assert.deepEqual(batch.completeNext(), { chapter: null, milestones: [] });
  batch.reset();
  assert.equal(batch.done, 0);
  assert.deepEqual(batch.completeNext().milestones.map((m) => m.id), ['first']);
  const single = new AiVoiceStudioRenderBatch([{ title: 'Only', voice: 'Leo', seconds: 5 }]);
  assert.deepEqual(single.completeNext().milestones.map((m) => m.id), ['first', 'half', 'done']);
  assert.throws(() => new AiVoiceStudioRenderBatch([]), TypeError);
});

test('formatDuration gives list and sentence forms', () => {
  assert.equal(formatDuration(252), '4:12');
  assert.equal(formatDuration(3725), '62:05');
  assert.equal(formatDuration(3291, true), '54 min 51 s');
  assert.equal(formatDuration(3900, true), '1 h 5 min');
  assert.equal(formatDuration(600, true), '10 min');
});
