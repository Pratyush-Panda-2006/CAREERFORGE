import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BURST_LIMIT,
  DocsPortalConfettiCannon,
  DocsPortalMilestoneTracker,
  QUICKSTART_MILESTONES,
  SHAPES,
  starOutline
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

const makeCannon = (options = {}) => new DocsPortalConfettiCannon({ random: seeded(), requestFrame: null, ...options });
const countCalls = (ctx, name) => ctx.calls.filter(([call]) => call === name).length;

describe('DocsPortalConfettiCannon.fireBurst', () => {
  it('adds the requested number of particles at the origin', () => {
    const cannon = makeCannon();
    assert.equal(cannon.fireBurst(120, 340, { count: 30, shape: 'circle' }), 30);
    assert.equal(cannon.particles.length, 30);
    assert.ok(cannon.particles.every((p) => p.x === 120 && p.y === 340 && p.shape === 'circle'));
  });

  it('mixes every shape and treats an unknown shape as mixed', () => {
    const cannon = makeCannon();
    cannon.fireBurst(0, 0, { count: 6, shape: 'triangle' });
    assert.deepEqual([...new Set(cannon.particles.map((p) => p.shape))].sort(), [...SHAPES].sort());
  });

  it('clamps the count and rejects a bad origin', () => {
    const cannon = makeCannon({ maxParticles: 5000 });
    assert.equal(cannon.fireBurst(0, 0, { count: -4 }), 1);
    assert.equal(cannon.fireBurst(0, 0, { count: 5000 }), BURST_LIMIT);
    assert.equal(cannon.fireBurst(0, 0, { count: 'many' }), 100);
    assert.throws(() => cannon.fireBurst(Number.NaN, 0), TypeError);
    assert.throws(() => cannon.fireBurst(10), TypeError);
  });

  it('launches every piece inside the cone around the angle', () => {
    const cannon = makeCannon();
    cannon.fireBurst(0, 0, { count: 60, angle: -45, spread: 30 });
    for (const p of cannon.particles) {
      const degrees = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
      assert.ok(degrees >= -60 && degrees <= -30, `heading ${degrees} is outside the cone`);
    }
  });

  it('drops the oldest pieces once the live cap is hit', () => {
    const cannon = makeCannon({ maxParticles: 40 });
    cannon.fireBurst(0, 0, { count: 30, shape: 'rectangle' });
    cannon.fireBurst(0, 0, { count: 25, shape: 'star' });
    assert.equal(cannon.particles.length, 40);
    assert.equal(cannon.particles.filter((p) => p.shape === 'star').length, 25);
  });

  it('uses custom colours when given', () => {
    const cannon = makeCannon();
    cannon.fireBurst(0, 0, { count: 10, colors: ['#123456'] });
    assert.ok(cannon.particles.every((p) => p.color === '#123456'));
  });
});

describe('DocsPortalConfettiCannon.updatePhysics', () => {
  it('applies gravity and air drag', () => {
    const cannon = makeCannon({ width: 1e5, height: 1e5 });
    cannon.fireBurst(1000, 1000, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 900 });
    const piece = cannon.particles[0];
    const before = piece.vx;
    cannon.updatePhysics(0.02);
    assert.ok(piece.vy > 0, 'gravity should pull it down');
    assert.ok(piece.vx < before, 'drag should slow it down');
    assert.ok(piece.x > 1000);
  });

  it('settles near the terminal speed sqrt(gravity / drag)', () => {
    const cannon = makeCannon({ width: 1e9, height: 1e9 });
    cannon.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 90, spread: 0, speed: 0 });
    const piece = cannon.particles[0];
    piece.life = 1e6;
    for (let i = 0; i < 400; i += 1) cannon.updatePhysics(1 / 60);
    const terminal = Math.sqrt(cannon.gravity / piece.drag);
    assert.ok(Math.abs(piece.vy - terminal) / terminal < 0.05, `vy ${piece.vy} vs terminal ${terminal}`);
  });

  it('paper strips fall slower than circles', () => {
    const cannon = makeCannon({ width: 1e9, height: 1e9 });
    cannon.fireBurst(0, 0, { count: 1, shape: 'rectangle', angle: 90, spread: 0, speed: 0 });
    cannon.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 90, spread: 0, speed: 0 });
    cannon.particles.forEach((p) => { p.life = 1e6; });
    for (let i = 0; i < 120; i += 1) cannon.updatePhysics(1 / 60);
    const [strip, dot] = cannon.particles;
    assert.ok(strip.y < dot.y);
  });

  it('caps long frames and ignores bad deltas', () => {
    const cannon = makeCannon({ width: 1e6, height: 1e6 });
    cannon.fireBurst(0, 0, { count: 1, angle: 0, spread: 0, speed: 100 });
    cannon.updatePhysics(10);
    assert.ok(cannon.particles[0].x < 5, 'a 10 s frame should be capped');
    assert.equal(cannon.updatePhysics(0), 1);
    assert.equal(cannon.updatePhysics(-1), 1);
    assert.equal(cannon.updatePhysics('soon'), 1);
  });

  it('removes pieces that leave the screen or run out of life', () => {
    const cannon = makeCannon({ width: 400, height: 300 });
    cannon.fireBurst(200, 295, { count: 4, angle: 90, spread: 0, speed: 600 });
    cannon.fireBurst(200, 20, { count: 4, angle: -90, spread: 0, speed: 0 });
    for (let i = 0; i < 6; i += 1) cannon.updatePhysics(1 / 30);
    assert.equal(cannon.particles.length, 4, 'the burst aimed down should be gone');
    for (let i = 0; i < 300; i += 1) cannon.updatePhysics(1 / 30);
    assert.equal(cannon.particles.length, 0);
  });
});

describe('drawing and the animation loop', () => {
  it('draws one filled shape per particle', () => {
    const ctx = recordingContext();
    const cannon = makeCannon({ context: ctx });
    cannon.fireBurst(50, 50, { count: 9 });
    cannon.draw();
    assert.equal(countCalls(ctx, 'clearRect'), 1);
    assert.equal(countCalls(ctx, 'fill'), 9);
    assert.equal(countCalls(ctx, 'rect'), 3);
    assert.equal(countCalls(ctx, 'arc'), 3);
    assert.equal(countCalls(ctx, 'closePath'), 3);
    assert.equal(countCalls(ctx, 'save'), countCalls(ctx, 'restore'));
  });

  it('clearCanvas empties everything and cancels the frame', () => {
    const ctx = recordingContext();
    const cancelled = [];
    const cannon = makeCannon({ context: ctx, width: 640, height: 480, requestFrame: () => 7, cancelFrame: (id) => cancelled.push(id) });
    cannon.fireBurst(10, 10, { count: 12 });
    assert.equal(cannon.start(), true);
    assert.equal(cannon.isRunning, true);
    cannon.clearCanvas();
    assert.equal(cannon.particles.length, 0);
    assert.equal(cannon.isRunning, false);
    assert.deepEqual(cancelled, [7]);
    assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 640, 480]);
  });

  it('keeps requesting frames until the last particle is gone', () => {
    const queue = [];
    const cannon = makeCannon({ context: recordingContext(), width: 300, height: 300, requestFrame: (fn) => queue.push(fn) });
    cannon.fireBurst(150, 150, { count: 5 });
    assert.equal(cannon.start(), true);
    assert.equal(cannon.start(), false, 'a running loop should not start twice');
    let now = 0;
    while (queue.length && now < 30000) {
      queue.shift()(now);
      now += 16;
    }
    assert.equal(cannon.particles.length, 0);
    assert.equal(cannon.isRunning, false);
  });

  it('does not start without a frame scheduler', () => {
    const cannon = makeCannon();
    cannon.fireBurst(0, 0, { count: 1 });
    assert.equal(cannon.start(), false);
  });
});

describe('helpers', () => {
  it('starOutline alternates outer and inner points starting at the top', () => {
    const points = starOutline(0, 0, 12, 5);
    assert.equal(points.length, 10);
    points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 5 : 12)) < 1e-9));
    assert.ok(Math.abs(points[0][0]) < 1e-9);
    assert.equal(points[0][1], -12);
  });

  it('milestones fire once each, in order, until reset', () => {
    const tracker = new DocsPortalMilestoneTracker(QUICKSTART_MILESTONES);
    assert.deepEqual(tracker.update(0), []);
    assert.deepEqual(tracker.update(1).map((m) => m.at), [1]);
    assert.deepEqual(tracker.update(0), []);
    assert.deepEqual(tracker.update(1), [], 'unticking and ticking again should not refire');
    assert.deepEqual(tracker.update(5).map((m) => m.at), [3, 5]);
    assert.equal(tracker.has(5), true);
    assert.equal(QUICKSTART_MILESTONES.at(-1).final, true);
    tracker.reset();
    assert.equal(tracker.has(1), false);
    assert.deepEqual(tracker.update(3).map((m) => m.at), [1, 3]);
  });
});
