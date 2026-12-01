import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AIR_DRAG,
  AgencyStudioConfettiCannon,
  AgencyStudioMilestoneTracker,
  BURST_LIMIT,
  SHAPES,
  checklistProgress,
  starOutline,
} from './confetti-celebration.js';

// Seeded random numbers so every run builds the same particles.
function seeded(seed = 11) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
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

const make = (options = {}) => new AgencyStudioConfettiCannon({ random: seeded(), schedule: null, unschedule: null, ...options });
const countCalls = (ctx, name) => ctx.calls.filter(([call]) => call === name).length;

test('fireBurst places the requested pieces at the origin', () => {
  const cannon = make();
  assert.equal(cannon.fireBurst(240, 180, { count: 30, shape: 'circle' }), 30);
  assert.equal(cannon.particles.length, 30);
  assert.ok(cannon.particles.every((p) => p.x === 240 && p.y === 180 && p.shape === 'circle'));
  assert.ok(cannon.particles.every((p) => p.drag === AIR_DRAG.circle));
});

test('mixed bursts rotate through every shape, unknown shapes fall back to mixed', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 6, shape: 'triangle' });
  assert.deepEqual(cannon.particles.map((p) => p.shape), [...SHAPES, ...SHAPES]);
});

test('fireBurst clamps the count and rejects a bad origin', () => {
  const cannon = make({ limit: 5000 });
  assert.equal(cannon.fireBurst(0, 0, { count: -4 }), 1);
  assert.equal(cannon.fireBurst(0, 0, { count: 10000 }), BURST_LIMIT);
  assert.equal(cannon.fireBurst(0, 0, { count: 'many' }), 100);
  assert.throws(() => cannon.fireBurst(Number.NaN, 0), TypeError);
  assert.throws(() => cannon.fireBurst(10), TypeError);
});

test('every piece leaves inside the cone around the aim angle', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 60, angle: -60, spread: 30 });
  for (const p of cannon.particles) {
    const degrees = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(degrees >= -75.001 && degrees <= -44.999, `heading ${degrees} is outside the cone`);
  }
});

test('custom colours are used and the oldest pieces go first past the limit', () => {
  const cannon = make({ limit: 40 });
  cannon.fireBurst(0, 0, { count: 30, colors: ['#111111'] });
  cannon.fireBurst(0, 0, { count: 25, colors: ['#222222'] });
  assert.equal(cannon.particles.length, 40);
  assert.equal(cannon.particles.filter((p) => p.color === '#222222').length, 25);
  assert.equal(cannon.particles.filter((p) => p.color === '#111111').length, 15);
});

test('gravity pulls pieces down and drag slows a sideways throw', () => {
  const cannon = make({ width: 1e5, height: 1e5 });
  cannon.fireBurst(100, 100, { count: 1, shape: 'star', angle: 0, spread: 0, power: 800 });
  const [p] = cannon.particles;
  const startVx = p.vx;
  cannon.updatePhysics(1 / 60);
  assert.ok(p.vy > 0, 'it should start to fall');
  assert.ok(p.vx < startVx, 'drag should slow it down');
  assert.ok(p.x > 100);
});

test('a falling piece settles at gravity / drag', () => {
  const cannon = make({ width: 1e9, height: 1e9 });
  cannon.fireBurst(0, 0, { count: 1, shape: 'rectangle', spread: 0, power: 0 });
  const [p] = cannon.particles;
  p.ttl = 1e6;
  for (let i = 0; i < 240; i += 1) cannon.updatePhysics(1 / 60);
  const terminal = cannon.gravity / AIR_DRAG.rectangle;
  assert.ok(Math.abs(p.vy - terminal) / terminal < 0.01, `vy ${p.vy} should be close to ${terminal}`);
});

test('a long frame is cut short and bad deltas do nothing', () => {
  const cannon = make({ width: 1e6, height: 1e6 });
  cannon.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 0, spread: 0, power: 100 });
  cannon.updatePhysics(3);
  assert.ok(cannon.particles[0].x < 6, 'a 3 second frame should move it like a 1/20 s step');
  const before = { ...cannon.particles[0] };
  assert.equal(cannon.updatePhysics(0), 1);
  assert.equal(cannon.updatePhysics(-2), 1);
  assert.equal(cannon.updatePhysics('soon'), 1);
  assert.deepEqual(cannon.particles[0], before);
});

test('pieces are dropped when they leave the screen or run out of time', () => {
  const cannon = make({ width: 400, height: 300 });
  cannon.fireBurst(200, 295, { count: 4, angle: 90, spread: 0, power: 700 });
  cannon.fireBurst(200, 20, { count: 4, angle: -90, spread: 0, power: 0 });
  for (let i = 0; i < 6; i += 1) cannon.updatePhysics(1 / 20);
  assert.equal(cannon.particles.length, 4, 'the burst fired downwards should be gone');
  for (let i = 0; i < 120; i += 1) cannon.updatePhysics(1 / 20);
  assert.equal(cannon.particles.length, 0);
});

test('draw paints one shape per piece and balances save and restore', () => {
  const ctx = recordingContext();
  const cannon = make({ context: ctx });
  cannon.fireBurst(50, 50, { count: 9 });
  cannon.draw();
  assert.equal(countCalls(ctx, 'clearRect'), 1);
  assert.equal(countCalls(ctx, 'fill'), 9);
  assert.equal(countCalls(ctx, 'rect'), 3);
  assert.equal(countCalls(ctx, 'arc'), 3);
  assert.equal(countCalls(ctx, 'closePath'), 3);
  assert.equal(countCalls(ctx, 'save'), countCalls(ctx, 'restore'));
});

test('clearCanvas empties the scene, cancels the frame and wipes the canvas', () => {
  const ctx = recordingContext();
  const cancelled = [];
  const cannon = make({ context: ctx, width: 640, height: 360, schedule: () => 7, unschedule: (id) => cancelled.push(id) });
  cannon.fireBurst(10, 10, { count: 12 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.active, true);
  cannon.clearCanvas();
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.active, false);
  assert.deepEqual(cancelled, [7]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 640, 360]);
});

test('start keeps requesting frames until the last piece is gone', () => {
  const queue = [];
  const cannon = make({ context: recordingContext(), width: 300, height: 300, schedule: (fn) => queue.push(fn) });
  cannon.fireBurst(150, 150, { count: 4 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.start(), false, 'a second start must not run a second loop');
  let now = 0;
  while (queue.length > 0 && now < 30000) {
    queue.shift()(now);
    now += 16;
  }
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.active, false);
  assert.equal(queue.length, 0);
});

test('starOutline alternates outer and inner points and starts at the top', () => {
  const points = starOutline(10, 0.4);
  assert.equal(points.length, 10);
  points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 4 : 10)) < 1e-9));
  assert.ok(Math.abs(points[0][0]) < 1e-9);
  assert.equal(points[0][1], -10);
});

test('milestones fire once on the way up and re-arm when progress drops', () => {
  const tracker = new AgencyStudioMilestoneTracker([{ at: 100 }, { at: 50 }]);
  assert.deepEqual(tracker.update(33), []);
  assert.deepEqual(tracker.update(50).map((m) => m.at), [50]);
  assert.deepEqual(tracker.update(67), []);
  assert.deepEqual(tracker.update(17), []);
  assert.deepEqual(tracker.update(100).map((m) => m.at), [50, 100]);
  assert.deepEqual(tracker.update(100), []);
  tracker.reset();
  assert.deepEqual(tracker.update(100).map((m) => m.at), [50, 100]);
});

test('checklistProgress turns ticked tasks into a whole percentage', () => {
  assert.equal(checklistProgress(0, 6), 0);
  assert.equal(checklistProgress(3, 6), 50);
  assert.equal(checklistProgress(4, 6), 67);
  assert.equal(checklistProgress(9, 6), 100);
  assert.equal(checklistProgress(2, 0), 0);
});
