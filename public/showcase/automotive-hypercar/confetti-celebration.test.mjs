import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AutomotiveHypercarConfettiCannon,
  DRAG_COEFFICIENTS,
  MILESTONES,
  chargeStep,
  crossedMilestones,
  starPoints,
  terminalSpeed,
} from './confetti-celebration.js';

// Repeatable "random" numbers so every run gets the same burst.
function seeded(seed = 7) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

const cannonWith = (options = {}) => new AutomotiveHypercarConfettiCannon({ random: seeded(), width: 800, height: 600, ...options });

test('fireBurst adds the asked count and clamps silly values', () => {
  const cannon = cannonWith();
  assert.equal(cannon.fireBurst(400, 500, { count: 30 }), 30);
  assert.equal(cannon.particles.length, 30);
  assert.equal(cannon.fireBurst(400, 500, { count: 0 }), 1);
  assert.equal(cannon.fireBurst(400, 500, { count: 99999 }), 400);
  assert.equal(cannon.fireBurst(400, 500, { count: 'lots' }), 120);
  assert.throws(() => cannon.fireBurst(NaN, 10), TypeError);
});

test('mixed bursts use all three shapes and a picked shape sticks', () => {
  const cannon = cannonWith();
  cannon.fireBurst(0, 0, { count: 6 });
  assert.deepEqual(cannon.particles.map((p) => p.shape), ['rectangle', 'circle', 'star', 'rectangle', 'circle', 'star']);
  cannon.clearCanvas();
  cannon.fireBurst(0, 0, { count: 5, shape: 'star', colors: ['#ef4444'] });
  assert.ok(cannon.particles.every((p) => p.shape === 'star' && p.color === '#ef4444'));
});

test('pieces leave inside the launch cone', () => {
  const cannon = cannonWith();
  cannon.fireBurst(100, 100, { count: 80, angle: -90, spread: 60 });
  for (const p of cannon.particles) {
    const heading = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(heading >= -120 && heading <= -60, `heading ${heading}`);
  }
});

test('reduced motion fires nothing', () => {
  let reduce = true;
  const cannon = cannonWith({ reducedMotion: () => reduce });
  assert.equal(cannon.fireBurst(10, 10, { count: 50 }), 0);
  assert.equal(cannon.particles.length, 0);
  reduce = false;
  assert.equal(cannon.fireBurst(10, 10, { count: 50 }), 50);
});

test('the oldest pieces are dropped past the particle cap', () => {
  const cannon = cannonWith({ maxParticles: 100 });
  cannon.fireBurst(0, 0, { count: 80, shape: 'circle' });
  cannon.fireBurst(0, 0, { count: 80, shape: 'star' });
  assert.equal(cannon.particles.length, 100);
  assert.equal(cannon.particles.filter((p) => p.shape === 'circle').length, 20);
});

test('gravity pulls pieces down and drag gives each shape a terminal speed', () => {
  const cannon = cannonWith({ height: 1e9 });
  cannon.fireBurst(0, 0, { count: 3, speed: 0 });
  cannon.particles.forEach((p) => { p.life = 1e9; p.vx = 0; p.flip = 0; });
  // Small steps so the stored speed sits close to the true terminal speed.
  for (let i = 0; i < 4000; i += 1) cannon.updatePhysics(0.002);
  for (const p of cannon.particles) {
    assert.ok(p.vy > 0);
    assert.ok(Math.abs(p.vy - terminalSpeed(p.shape)) < 2, `${p.shape} ${p.vy}`);
  }
  // Higher drag coefficient means a slower fall.
  assert.ok(terminalSpeed('rectangle') < terminalSpeed('star'));
  assert.ok(terminalSpeed('star') < terminalSpeed('circle'));
  assert.ok(DRAG_COEFFICIENTS.rectangle > DRAG_COEFFICIENTS.circle);
});

test('a long frame is capped at 50 ms', () => {
  const cannon = cannonWith();
  cannon.fireBurst(400, 300, { count: 1, speed: 0 });
  const piece = cannon.particles[0];
  piece.vx = 0;
  piece.flip = 0;
  cannon.updatePhysics(3);
  assert.ok(Math.abs(piece.vy - (900 * 0.05) / (1 + piece.drag * 900 * 0.05 * 0.05)) < 1e-9);
  assert.equal(cannon.updatePhysics(-1), 1);
  assert.equal(cannon.updatePhysics('x'), 1);
});

test('pieces are removed when they expire or fall off screen', () => {
  const cannon = cannonWith({ height: 300 });
  cannon.fireBurst(400, 100, { count: 10, speed: 0 });
  cannon.particles[0].life = 0.01;
  cannon.particles[1].y = 400;
  assert.equal(cannon.updatePhysics(0.02), 8);
  for (let i = 0; i < 400; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 0);
});

test('draw paints every piece and clearCanvas wipes it', () => {
  const calls = [];
  const context = new Proxy({}, {
    get: (target, key) => (key in target ? target[key] : (...args) => calls.push(key)),
    set: (target, key, value) => { target[key] = value; return true; },
  });
  const cannon = cannonWith({ context });
  cannon.fireBurst(100, 100, { count: 3 });
  cannon.draw();
  assert.equal(calls[0], 'clearRect');
  assert.equal(calls.filter((name) => name === 'fill').length, 3);
  assert.deepEqual(['rect', 'arc', 'closePath'].map((name) => calls.includes(name)), [true, true, true]);
  calls.length = 0;
  cannon.clearCanvas();
  assert.deepEqual(calls, ['clearRect']);
  assert.equal(cannon.particles.length, 0);
});

test('the animation loop stops by itself and clearCanvas cancels it', () => {
  const queue = [];
  let cancelled = null;
  const cannon = cannonWith({
    requestFrame: (fn) => { queue.push(fn); return queue.length; },
    cancelFrame: (id) => { cancelled = id; },
  });
  assert.equal(cannon.play(), false);
  cannon.fireBurst(400, 300, { count: 20 });
  assert.equal(cannon.play(), true);
  assert.equal(cannon.play(), false);
  let time = 0;
  while (queue.length && time < 20000) {
    queue.shift()(time);
    time += 16;
  }
  assert.equal(cannon.running, false);
  assert.equal(cannon.particles.length, 0);

  cannon.fireBurst(400, 300, { count: 5 });
  cannon.play();
  cannon.clearCanvas();
  assert.equal(cancelled, queue.length);
  assert.equal(cannon.running, false);
});

test('starPoints alternates outer and inner corners', () => {
  const points = starPoints(0, 0, 10, 4);
  assert.equal(points.length, 10);
  assert.ok(Math.abs(points[0][0]) < 1e-9 && Math.abs(points[0][1] + 10) < 1e-9);
  points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 4 : 10)) < 1e-9));
});

test('the charging demo tapers after 80% and reports each milestone once', () => {
  const steps = [20];
  while (steps.at(-1) < 100) steps.push(chargeStep(steps.at(-1)));
  assert.deepEqual(steps, [20, 35, 50, 65, 80, 85, 90, 95, 100]);
  assert.equal(chargeStep(100), 100);
  assert.deepEqual(crossedMilestones(35, 50).map((m) => m.at), [50]);
  assert.deepEqual(crossedMilestones(50, 65), []);
  assert.deepEqual(crossedMilestones(40, 100).map((m) => m.at), [50, 80, 100]);
  assert.equal(MILESTONES.at(-1).at, 100);
});
