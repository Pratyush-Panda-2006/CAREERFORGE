import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DRAG,
  MAX_BURST,
  MILESTONE_EVENT,
  SHAPES,
  SaasLaunchpadConfettiCannon,
  SaasLaunchpadMilestoneTracker,
  starPoints
} from './confetti-celebration.js';

// Small seeded generator so every run builds the same pieces.
function seeded(seed = 7) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function recorder() {
  const calls = [];
  const ctx = { calls, globalAlpha: 1, fillStyle: '' };
  for (const name of ['clearRect', 'save', 'restore', 'translate', 'rotate', 'beginPath', 'rect', 'arc', 'moveTo', 'lineTo', 'closePath', 'fill']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  return ctx;
}

const cannonWith = (options = {}) => new SaasLaunchpadConfettiCannon({ random: seeded(), requestFrame: null, ...options });
const count = (ctx, name) => ctx.calls.filter(([call]) => call === name).length;

test('fireBurst places the requested pieces at the origin', () => {
  const cannon = cannonWith();
  assert.equal(cannon.fireBurst(200, 420, { count: 24, shape: 'star' }), 24);
  assert.equal(cannon.particles.length, 24);
  assert.ok(cannon.particles.every((p) => p.x === 200 && p.y === 420 && p.shape === 'star' && p.drag === DRAG.star));
});

test('mixed bursts include every shape and an unknown shape falls back to mixed', () => {
  const cannon = cannonWith();
  cannon.fireBurst(0, 0, { count: 3, shape: 'hexagon' });
  assert.deepEqual(cannon.particles.map((p) => p.shape), SHAPES);
});

test('fireBurst clamps the count, honours colors and rejects a bad origin', () => {
  const cannon = cannonWith({ maxParticles: 10000 });
  assert.equal(cannon.fireBurst(0, 0, { count: 0 }), 1);
  assert.equal(cannon.fireBurst(0, 0, { count: 9999 }), MAX_BURST);
  assert.equal(cannon.fireBurst(0, 0, { count: 'lots' }), 120);
  cannon.clearCanvas();
  cannon.fireBurst(0, 0, { count: 15, colors: ['#0ea5e9'] });
  assert.ok(cannon.particles.every((p) => p.color === '#0ea5e9'));
  assert.throws(() => cannon.fireBurst(Number.NaN, 10), TypeError);
  assert.throws(() => cannon.fireBurst(10), TypeError);
});

test('pieces leave inside the cone around the launch angle', () => {
  const cannon = cannonWith();
  cannon.fireBurst(0, 0, { count: 80, angle: -120, spread: 40 });
  for (const p of cannon.particles) {
    const heading = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(heading >= -140.0001 && heading <= -99.9999, `heading ${heading} is outside the cone`);
  }
});

test('the particle cap drops the oldest pieces first', () => {
  const cannon = cannonWith({ maxParticles: 50 });
  cannon.fireBurst(0, 0, { count: 40, shape: 'circle' });
  cannon.fireBurst(0, 0, { count: 30, shape: 'rectangle' });
  assert.equal(cannon.particles.length, 50);
  assert.equal(cannon.particles.filter((p) => p.shape === 'rectangle').length, 30);
});

test('updatePhysics pulls pieces down and drag slows them', () => {
  const cannon = cannonWith({ width: 1e6, height: 1e6 });
  cannon.fireBurst(100, 100, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 800 });
  const piece = cannon.particles[0];
  const vx = piece.vx;
  assert.equal(cannon.updatePhysics(0.02), 1);
  assert.ok(piece.vy > 0, 'gravity pulls it down');
  assert.ok(piece.vx < vx, 'drag slows it sideways');
  assert.ok(piece.x > 100 && piece.y > 100);
});

test('a falling piece settles at the terminal speed sqrt(gravity / drag)', () => {
  const cannon = cannonWith({ width: 1e9, height: 1e9 });
  cannon.fireBurst(0, 0, { count: 1, shape: 'star', angle: 90, spread: 0, speed: 0 });
  const piece = cannon.particles[0];
  piece.life = 1e6;
  for (let i = 0; i < 400; i += 1) cannon.updatePhysics(1 / 60);
  const terminal = Math.sqrt(cannon.gravity / DRAG.star);
  assert.ok(Math.abs(piece.vy - terminal) / terminal < 0.05, `vy ${piece.vy} vs ${terminal}`);
});

test('paper strips sway sideways while other shapes fall straight', () => {
  const cannon = cannonWith({ width: 1e6, height: 1e6 });
  cannon.fireBurst(500, 0, { count: 1, shape: 'rectangle', angle: 90, spread: 0, speed: 0 });
  cannon.fireBurst(500, 0, { count: 1, shape: 'circle', angle: 90, spread: 0, speed: 0 });
  const [strip, dot] = cannon.particles;
  strip.wobble = Math.PI / 2;
  for (let i = 0; i < 5; i += 1) cannon.updatePhysics(1 / 60);
  assert.notEqual(strip.x, 500);
  assert.ok(Math.abs(dot.x - 500) < 1e-9);
});

test('a long frame is capped and a bad delta changes nothing', () => {
  const cannon = cannonWith({ width: 1e6, height: 1e6, gravity: 0 });
  cannon.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 100 });
  cannon.updatePhysics(5);
  assert.ok(cannon.particles[0].x <= 100 / 20, 'moved at most one capped step');
  const x = cannon.particles[0].x;
  assert.equal(cannon.updatePhysics(0), 1);
  assert.equal(cannon.updatePhysics(-2), 1);
  assert.equal(cannon.updatePhysics('later'), 1);
  assert.equal(cannon.particles[0].x, x);
});

test('pieces are removed when they leave the screen or their life runs out', () => {
  const cannon = cannonWith({ width: 600, height: 400 });
  cannon.fireBurst(300, 395, { count: 5, angle: 90, spread: 0, speed: 900 });
  cannon.fireBurst(300, 30, { count: 5, angle: -90, spread: 0, speed: 0 });
  for (let i = 0; i < 8; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 5, 'the downward burst has left the screen');
  for (let i = 0; i < 200; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 0);
});

test('draw paints one shape per piece and pairs save with restore', () => {
  const ctx = recorder();
  const cannon = cannonWith({ context: ctx });
  cannon.fireBurst(50, 50, { count: 12 });
  cannon.draw();
  assert.equal(count(ctx, 'clearRect'), 1);
  assert.equal(count(ctx, 'fill'), 12);
  assert.equal(count(ctx, 'rect'), 4);
  assert.equal(count(ctx, 'arc'), 4);
  assert.equal(count(ctx, 'closePath'), 4);
  assert.equal(count(ctx, 'save'), count(ctx, 'restore'));
});

test('clearCanvas removes the pieces, cancels the frame and wipes the canvas', () => {
  const ctx = recorder();
  const cancelled = [];
  const cannon = cannonWith({ context: ctx, width: 1024, height: 768, requestFrame: () => 42, cancelFrame: (id) => cancelled.push(id) });
  cannon.fireBurst(10, 10, { count: 8 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.running, true);
  cannon.clearCanvas();
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.running, false);
  assert.deepEqual(cancelled, [42]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 1024, 768]);
});

test('the frame loop keeps going until the last piece is gone', () => {
  const queue = [];
  const cannon = cannonWith({ context: recorder(), width: 320, height: 320, requestFrame: (fn) => queue.push(fn) });
  cannon.fireBurst(160, 160, { count: 6 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.start(), false, 'a second start does not double the loop');
  let time = 0;
  while (queue.length && time < 30000) {
    queue.shift()(time);
    time += 16;
  }
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.running, false);
  assert.equal(queue.length, 0);
});

test('starPoints alternate between the outer and inner radius', () => {
  const points = starPoints(0, 0, 10, 4);
  assert.equal(points.length, 10);
  points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 4 : 10)) < 1e-9));
  assert.ok(Math.abs(points[0][0]) < 1e-9 && points[0][1] === -10, 'the first tip points up');
});

test('the milestone tracker fires once per crossing and re-arms when a task is unticked', () => {
  const target = new EventTarget();
  const events = [];
  target.addEventListener(MILESTONE_EVENT, (event) => events.push(event.detail));
  const tracker = new SaasLaunchpadMilestoneTracker([{ at: 3, title: 'Half' }, { at: 1, title: 'First' }, { at: 5, title: 'Live' }], { total: 5, target });

  assert.deepEqual(tracker.update(1).map((m) => m.title), ['First']);
  assert.equal(events.length, 1);
  assert.equal(events[0].done, 1);
  assert.deepEqual(tracker.update(2), []);

  assert.deepEqual(tracker.update(9).map((m) => m.at), [3, 5], 'a jump returns every milestone crossed');
  assert.equal(tracker.done, 5);
  assert.equal(tracker.complete, true);
  assert.equal(events.at(-1).milestone.title, 'Live');
  assert.equal(events.length, 2);

  assert.deepEqual(tracker.update(4), []);
  assert.equal(tracker.reached.has(5), false, 'unticking a task re-arms the last milestone');
  assert.deepEqual(tracker.update(5).map((m) => m.title), ['Live']);
  assert.equal(events.length, 3);

  tracker.reset();
  assert.equal(tracker.done, 0);
  assert.equal(tracker.reached.size, 0);
  assert.deepEqual(tracker.update(3, { notify: false }).map((m) => m.at), [1, 3]);
  assert.equal(events.length, 3, 'a quiet update does not dispatch');
});
