import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DRAG, FintechVaultConfettiCannon, FintechVaultGoalTracker, MAX_BURST, SHAPES, starVertices } from './confetti-celebration.js';

// Seeded generator so every run builds the same particles.
function seeded(seed = 42) {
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

const makeCannon = (options = {}) => new FintechVaultConfettiCannon({ random: seeded(), requestFrame: null, ...options });
const countCalls = (ctx, name) => ctx.calls.filter((call) => call[0] === name).length;

describe('FintechVaultConfettiCannon', () => {
  it('fireBurst adds the requested particles at the origin', () => {
    const cannon = makeCannon();
    assert.equal(cannon.fireBurst(120, 340, { count: 30, shape: 'circle' }), 30);
    assert.equal(cannon.particles.length, 30);
    assert.ok(cannon.particles.every((p) => p.x === 120 && p.y === 340 && p.shape === 'circle' && p.sway === 0));
  });

  it('a mixed burst uses all three shapes, and an unknown shape falls back to mixed', () => {
    const cannon = makeCannon();
    cannon.fireBurst(0, 0, { count: 6, shape: 'triangle' });
    assert.deepEqual([...new Set(cannon.particles.map((p) => p.shape))].sort(), [...SHAPES].sort());
  });

  it('clamps the count and rejects a missing origin', () => {
    const cannon = makeCannon({ maxParticles: 5000 });
    assert.equal(cannon.fireBurst(0, 0, { count: -4 }), 1);
    assert.equal(cannon.fireBurst(0, 0, { count: 10000 }), MAX_BURST);
    assert.equal(cannon.fireBurst(0, 0, { count: 'many' }), 120);
    assert.equal(cannon.fireBurst(0, 0, { count: '' }), 120);
    assert.throws(() => cannon.fireBurst(null, 5), TypeError);
    assert.throws(() => cannon.fireBurst(5, Number.NaN), TypeError);
  });

  it('launches every particle inside the cone around the angle', () => {
    const cannon = makeCannon();
    cannon.fireBurst(0, 0, { count: 60, angle: -60, spread: 30 });
    for (const p of cannon.particles) {
      const degrees = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
      assert.ok(degrees >= -75.001 && degrees <= -44.999, `heading ${degrees} is outside the cone`);
    }
  });

  it('does nothing under reduced motion', () => {
    let reduced = true;
    const cannon = makeCannon({ reducedMotion: () => reduced });
    assert.equal(cannon.fireBurst(10, 10, { count: 50 }), 0);
    assert.equal(cannon.particles.length, 0);
    reduced = false;
    assert.equal(cannon.fireBurst(10, 10, { count: 50 }), 50);
  });

  it('drops the oldest particles once the cap is hit', () => {
    const cannon = makeCannon({ maxParticles: 40 });
    cannon.fireBurst(0, 0, { count: 30, shape: 'rectangle' });
    cannon.fireBurst(0, 0, { count: 25, shape: 'star' });
    assert.equal(cannon.particles.length, 40);
    assert.equal(cannon.particles.filter((p) => p.shape === 'star').length, 25);
  });

  it('gravity pulls pieces down and drag slows a sideways throw', () => {
    const cannon = makeCannon({ width: 1e6, height: 1e6 });
    cannon.fireBurst(100, 100, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 800 });
    const p = cannon.particles[0];
    const startVx = p.vx;
    cannon.updatePhysics(1 / 60);
    assert.ok(p.vy > 0, 'should start falling');
    assert.ok(p.vx < startVx, 'drag should slow the throw');
    assert.ok(p.x > 100);
  });

  it('wind pushes pieces sideways', () => {
    const still = makeCannon({ width: 1e6, height: 1e6 });
    const windy = makeCannon({ width: 1e6, height: 1e6, wind: 300 });
    for (const cannon of [still, windy]) {
      cannon.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 90, spread: 0, speed: 0 });
      for (let i = 0; i < 30; i += 1) cannon.updatePhysics(1 / 60);
    }
    assert.ok(windy.particles[0].x > still.particles[0].x + 20);
  });

  it('falling speed settles close to gravity / drag for each shape', () => {
    for (const shape of SHAPES) {
      const cannon = makeCannon({ width: 1e9, height: 1e9 });
      cannon.fireBurst(0, 0, { count: 1, shape, angle: 90, spread: 0, speed: 0 });
      const p = cannon.particles[0];
      p.life = 1000;
      for (let i = 0; i < 600; i += 1) cannon.updatePhysics(1 / 60);
      const terminal = cannon.gravity / DRAG[shape];
      assert.ok(Math.abs(p.vy - terminal) / terminal < 0.03, `${shape}: vy ${p.vy} vs ${terminal}`);
    }
    assert.ok(DRAG.rectangle > DRAG.star && DRAG.star > DRAG.circle, 'paper should fall slowest');
  });

  it('caps long frames and ignores bad deltas', () => {
    const cannon = makeCannon({ width: 1e6, height: 1e6 });
    cannon.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 100 });
    cannon.updatePhysics(10);
    assert.ok(cannon.particles[0].x < 6, 'a 10 s frame should move like a 50 ms one');
    assert.equal(cannon.updatePhysics(0), 1);
    assert.equal(cannon.updatePhysics(-1), 1);
    assert.equal(cannon.updatePhysics('soon'), 1);
  });

  it('removes pieces that leave the screen or run out of life', () => {
    const cannon = makeCannon({ width: 400, height: 300 });
    cannon.fireBurst(200, 295, { count: 4, shape: 'circle', angle: 90, spread: 0, speed: 700 });
    cannon.fireBurst(200, 20, { count: 4, shape: 'circle', angle: -90, spread: 0, speed: 0 });
    for (let i = 0; i < 6; i += 1) cannon.updatePhysics(0.05);
    assert.equal(cannon.particles.length, 4, 'the downward burst should be off screen');
    for (let i = 0; i < 200; i += 1) cannon.updatePhysics(0.05);
    assert.equal(cannon.particles.length, 0);
  });

  it('draw paints one filled shape per particle', () => {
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

  it('start runs frames until the last piece is gone and refuses a second loop', () => {
    const frames = [];
    const cannon = makeCannon({ context: recordingContext(), width: 300, height: 300, requestFrame: (fn) => frames.push(fn) });
    cannon.fireBurst(150, 150, { count: 4 });
    assert.equal(cannon.start(), true);
    assert.equal(cannon.start(), false);
    let now = 0;
    while (frames.length && now < 30000) {
      frames.shift()(now);
      now += 16;
    }
    assert.equal(cannon.particles.length, 0);
    assert.equal(cannon.running, false);
  });

  it('clearCanvas empties the list, cancels the frame and wipes the canvas', () => {
    const ctx = recordingContext();
    const cancelled = [];
    const cannon = makeCannon({ context: ctx, width: 640, height: 480, requestFrame: () => 7, cancelFrame: (id) => cancelled.push(id) });
    cannon.fireBurst(10, 10, { count: 15 });
    cannon.start();
    cannon.clearCanvas();
    assert.equal(cannon.particles.length, 0);
    assert.equal(cannon.running, false);
    assert.deepEqual(cancelled, [7]);
    assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 640, 480]);
  });

  it('starVertices alternates between the outer and inner radius', () => {
    const points = starVertices(12, 5);
    assert.equal(points.length, 10);
    points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 5 : 12)) < 1e-9));
    assert.ok(Math.abs(points[0][0]) < 1e-9 && points[0][1] === -12, 'first tip points up');
  });
});

describe('FintechVaultGoalTracker', () => {
  it('reports each milestone once, lowest first, and caps at the target', () => {
    const goal = new FintechVaultGoalTracker({ target: 1000, milestones: [75, 25, 100, 50] });
    assert.deepEqual(goal.deposit(100), []);
    assert.deepEqual(goal.deposit(150), [25]);
    assert.deepEqual(goal.deposit(100), []);
    assert.deepEqual(goal.deposit(500), [50, 75]);
    assert.deepEqual(goal.deposit(900), [100]);
    assert.equal(goal.saved, 1000);
    assert.equal(goal.complete, true);
    assert.deepEqual(goal.deposit(10), []);
  });

  it('rejects bad deposits and can start over', () => {
    const goal = new FintechVaultGoalTracker();
    assert.throws(() => goal.deposit(0), RangeError);
    assert.throws(() => goal.deposit(-50), RangeError);
    assert.throws(() => goal.deposit('lots'), RangeError);
    assert.throws(() => new FintechVaultGoalTracker({ target: 0 }), RangeError);
    goal.deposit(600);
    goal.reset();
    assert.equal(goal.saved, 0);
    assert.equal(goal.percent, 0);
    assert.deepEqual(goal.deposit(300), [25]);
  });
});
