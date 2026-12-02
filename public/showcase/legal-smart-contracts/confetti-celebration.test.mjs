import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ContractMilestoneTracker,
  DRAG,
  LegalSmartContractsConfettiCannon,
  MAX_BURST,
  SHAPES,
  starVertices,
} from './confetti-celebration.js';

function createSeededRandom(seed = 1337) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function createRecordingContext() {
  const calls = [];
  const ctx = { calls, globalAlpha: 1, fillStyle: '' };
  for (const method of [
    'clearRect',
    'save',
    'restore',
    'translate',
    'rotate',
    'beginPath',
    'rect',
    'arc',
    'moveTo',
    'lineTo',
    'closePath',
    'fill',
  ]) {
    ctx[method] = (...args) => calls.push([method, ...args]);
  }
  return ctx;
}

const makeCannon = (options = {}) =>
  new LegalSmartContractsConfettiCannon({
    random: createSeededRandom(),
    requestFrame: null,
    ...options,
  });

const countCalls = (ctx, name) => ctx.calls.filter((entry) => entry[0] === name).length;

describe('LegalSmartContractsConfettiCannon', () => {
  it('fireBurst spawns the requested particles at the given origin', () => {
    const cannon = makeCannon();
    assert.equal(cannon.fireBurst(180, 260, { count: 24, shape: 'circle' }), 24);
    assert.equal(cannon.particles.length, 24);
    assert.ok(
      cannon.particles.every((p) => p.x === 180 && p.y === 260 && p.shape === 'circle' && p.sway === 0),
    );
  });

  it('cycles all three shapes for mixed bursts and unknown shapes', () => {
    const cannon = makeCannon();
    cannon.fireBurst(0, 0, { count: 6, shape: 'hexagon' });
    assert.deepEqual([...new Set(cannon.particles.map((p) => p.shape))].sort(), [...SHAPES].sort());
  });

  it('clamps burst counts and throws TypeError for non-finite origins', () => {
    const cannon = makeCannon({ maxParticles: 2000 });
    assert.equal(cannon.fireBurst(0, 0, { count: -10 }), 1);
    assert.equal(cannon.fireBurst(0, 0, { count: 9999 }), MAX_BURST);
    assert.equal(cannon.fireBurst(0, 0, { count: 'invalid' }), 120);
    assert.equal(cannon.fireBurst(0, 0, { count: '' }), 120);
    assert.throws(() => cannon.fireBurst(undefined, 10), TypeError);
    assert.throws(() => cannon.fireBurst(10, Number.NaN), TypeError);
  });

  it('launches particles within the specified cone angle and spread', () => {
    const cannon = makeCannon();
    cannon.fireBurst(0, 0, { count: 50, angle: -70, spread: 40 });
    for (const p of cannon.particles) {
      const heading = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
      assert.ok(heading >= -90.001 && heading <= -49.999, `heading ${heading} outside cone`);
    }
  });

  it('respects reducedMotion by skipping particle creation', () => {
    let reduced = true;
    const cannon = makeCannon({ reducedMotion: () => reduced });
    assert.equal(cannon.fireBurst(50, 50, { count: 40 }), 0);
    assert.equal(cannon.particles.length, 0);
    reduced = false;
    assert.equal(cannon.fireBurst(50, 50, { count: 40 }), 40);
  });

  it('enforces maxParticles by evicting oldest particles first', () => {
    const cannon = makeCannon({ maxParticles: 35 });
    cannon.fireBurst(0, 0, { count: 25, shape: 'rectangle' });
    cannon.fireBurst(0, 0, { count: 20, shape: 'star' });
    assert.equal(cannon.particles.length, 35);
    assert.equal(cannon.particles.filter((p) => p.shape === 'star').length, 20);
  });

  it('applies gravity and aerodynamic drag during updatePhysics', () => {
    const cannon = makeCannon({ width: 1e6, height: 1e6 });
    cannon.fireBurst(100, 100, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 600 });
    const p = cannon.particles[0];
    const initialVx = p.vx;
    cannon.updatePhysics(1 / 60);
    assert.ok(p.vy > 0, 'gravity pulls particle downward');
    assert.ok(p.vx < initialVx, 'aerodynamic drag reduces horizontal velocity');
    assert.ok(p.x > 100);
  });

  it('applies wind force horizontally', () => {
    const calm = makeCannon({ width: 1e6, height: 1e6 });
    const breezy = makeCannon({ width: 1e6, height: 1e6, wind: 250 });
    for (const cannon of [calm, breezy]) {
      cannon.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 90, spread: 0, speed: 0 });
      for (let i = 0; i < 30; i += 1) cannon.updatePhysics(1 / 60);
    }
    assert.ok(breezy.particles[0].x > calm.particles[0].x + 15);
  });

  it('converges vertical velocity near terminal gravity / drag per shape', () => {
    for (const shape of SHAPES) {
      const cannon = makeCannon({ width: 1e9, height: 1e9 });
      cannon.fireBurst(0, 0, { count: 1, shape, angle: 90, spread: 0, speed: 0 });
      const p = cannon.particles[0];
      p.life = 1000;
      for (let i = 0; i < 600; i += 1) cannon.updatePhysics(1 / 60);
      const terminal = cannon.gravity / DRAG[shape];
      assert.ok(Math.abs(p.vy - terminal) / terminal < 0.03, `${shape} vy=${p.vy} expected~${terminal}`);
    }
    assert.ok(DRAG.rectangle > DRAG.star && DRAG.star > DRAG.circle);
  });

  it('clamps oversized delta values and ignores non-positive deltas', () => {
    const cannon = makeCannon({ width: 1e6, height: 1e6 });
    cannon.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 100 });
    cannon.updatePhysics(12);
    assert.ok(cannon.particles[0].x < 6);
    assert.equal(cannon.updatePhysics(0), 1);
    assert.equal(cannon.updatePhysics(-0.5), 1);
    assert.equal(cannon.updatePhysics('nan'), 1);
  });

  it('culls out-of-bounds and expired particles', () => {
    const cannon = makeCannon({ width: 400, height: 300 });
    cannon.fireBurst(200, 295, { count: 4, shape: 'circle', angle: 90, spread: 0, speed: 700 });
    cannon.fireBurst(200, 20, { count: 4, shape: 'circle', angle: -90, spread: 0, speed: 0 });
    for (let i = 0; i < 6; i += 1) cannon.updatePhysics(0.05);
    assert.equal(cannon.particles.length, 4);
    for (let i = 0; i < 200; i += 1) cannon.updatePhysics(0.05);
    assert.equal(cannon.particles.length, 0);
  });

  it('renders rectangles, circles, and stars via the 2D canvas context', () => {
    const ctx = createRecordingContext();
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

  it('start drives the animation loop until empty and prevents duplicate loops', () => {
    const queue = [];
    const cannon = makeCannon({
      context: createRecordingContext(),
      width: 300,
      height: 300,
      requestFrame: (fn) => queue.push(fn),
    });
    cannon.fireBurst(150, 150, { count: 4 });
    assert.equal(cannon.start(), true);
    assert.equal(cannon.start(), false);
    let ts = 0;
    while (queue.length && ts < 30000) {
      queue.shift()(ts);
      ts += 16;
    }
    assert.equal(cannon.particles.length, 0);
    assert.equal(cannon.running, false);
  });

  it('clearCanvas cancels animation frame, empties particles, and clears canvas', () => {
    const ctx = createRecordingContext();
    const cancelled = [];
    const cannon = makeCannon({
      context: ctx,
      width: 640,
      height: 480,
      requestFrame: () => 42,
      cancelFrame: (id) => cancelled.push(id),
    });
    cannon.fireBurst(10, 10, { count: 12 });
    cannon.start();
    cannon.clearCanvas();
    assert.equal(cannon.particles.length, 0);
    assert.equal(cannon.running, false);
    assert.deepEqual(cancelled, [42]);
    assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 640, 480]);
  });

  it('starVertices produces alternating outer and inner vertices', () => {
    const vertices = starVertices(10, 4);
    assert.equal(vertices.length, 10);
    vertices.forEach(([x, y], index) => {
      const expected = index % 2 === 0 ? 10 : 4;
      assert.ok(Math.abs(Math.hypot(x, y) - expected) < 1e-9);
    });
    assert.ok(Math.abs(vertices[0][0]) < 1e-9 && vertices[0][1] === -10);
  });
});

describe('ContractMilestoneTracker', () => {
  it('emits crossed milestones once in ascending order and caps at target', () => {
    const tracker = new ContractMilestoneTracker({ target: 100, milestones: [75, 25, 100, 50] });
    assert.deepEqual(tracker.advance(10), []);
    assert.deepEqual(tracker.advance(15), [25]);
    assert.deepEqual(tracker.advance(10), []);
    assert.deepEqual(tracker.advance(45), [50, 75]);
    assert.deepEqual(tracker.advance(50), [100]);
    assert.equal(tracker.completed, 100);
    assert.equal(tracker.complete, true);
    assert.deepEqual(tracker.advance(10), []);
  });

  it('validates inputs and resets cleanly', () => {
    const tracker = new ContractMilestoneTracker();
    assert.throws(() => tracker.advance(0), RangeError);
    assert.throws(() => tracker.advance(-25), RangeError);
    assert.throws(() => tracker.advance('invalid'), RangeError);
    assert.throws(() => new ContractMilestoneTracker({ target: 0 }), RangeError);
    tracker.advance(50);
    tracker.reset();
    assert.equal(tracker.completed, 0);
    assert.equal(tracker.percent, 0);
    assert.deepEqual(tracker.advance(25), [25]);
  });
});
