import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AerospaceOrbiterAscentTimeline,
  AerospaceOrbiterConfettiCannon,
  ASCENT_EVENTS,
  MAX_BURST,
  SHAPES,
  starVertices,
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

const make = (options = {}) => new AerospaceOrbiterConfettiCannon({ random: seeded(), requestFrame: null, ...options });
const callCount = (ctx, name) => ctx.calls.filter(([call]) => call === name).length;

test('fireBurst adds the requested pieces at the origin', () => {
  const cannon = make();
  assert.equal(cannon.fireBurst(120, 340, { count: 30, shape: 'circle' }), 30);
  assert.equal(cannon.particles.length, 30);
  assert.ok(cannon.particles.every((p) => p.x === 120 && p.y === 340 && p.shape === 'circle'));
});

test('mixed bursts use all three shapes and unknown shapes fall back to mixed', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 6, shape: 'triangle' });
  assert.deepEqual([...new Set(cannon.particles.map((p) => p.shape))].sort(), [...SHAPES].sort());
});

test('fireBurst clamps the count and refuses a missing origin', () => {
  const cannon = make({ maxParticles: 5000 });
  assert.equal(cannon.fireBurst(0, 0, { count: -4 }), 1);
  assert.equal(cannon.fireBurst(0, 0, { count: 5000 }), MAX_BURST);
  assert.equal(cannon.fireBurst(0, 0, { count: 'many' }), 120);
  assert.throws(() => cannon.fireBurst(Number.NaN, 0), TypeError);
  assert.throws(() => cannon.fireBurst(10), TypeError);
});

test('pieces leave inside the cone around the launch angle', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 60, angle: -60, spread: 30 });
  for (const p of cannon.particles) {
    const heading = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(heading >= -75 && heading <= -45, `heading ${heading} is outside the cone`);
  }
});

test('the oldest pieces go first once the particle cap is hit', () => {
  const cannon = make({ maxParticles: 40 });
  cannon.fireBurst(0, 0, { count: 30, shape: 'rectangle' });
  cannon.fireBurst(0, 0, { count: 25, shape: 'star' });
  assert.equal(cannon.particles.length, 40);
  assert.equal(cannon.particles.filter((p) => p.shape === 'star').length, 25);
});

test('gravity pulls pieces down and drag slows a fast throw', () => {
  const cannon = make({ width: 1e6, height: 1e6 });
  cannon.fireBurst(500, 500, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 1000 });
  const [p] = cannon.particles;
  const before = p.vx;
  cannon.updatePhysics(0.02);
  assert.ok(p.vy > 0, 'it should start to fall');
  assert.ok(p.vx < before, 'drag should cut the sideways speed');
  assert.ok(p.x > 500);
});

test('a falling piece settles at the terminal speed sqrt(g / drag)', () => {
  const cannon = make({ width: 1e9, height: 1e9 });
  cannon.fireBurst(0, 0, { count: 1, shape: 'star', speed: 0 });
  const [p] = cannon.particles;
  p.life = 1e4;
  for (let i = 0; i < 400; i += 1) cannon.updatePhysics(1 / 60);
  const terminal = Math.sqrt(cannon.gravity / p.drag);
  assert.ok(Math.abs(p.vy - terminal) / terminal < 0.05, `vy ${p.vy} vs terminal ${terminal}`);
});

test('a crosswind carries pieces along until they drift at the wind speed', () => {
  const cannon = make({ width: 1e9, height: 1e9, wind: 150 });
  cannon.fireBurst(0, 0, { count: 1, shape: 'circle', speed: 0 });
  const [p] = cannon.particles;
  p.life = 1e4;
  for (let i = 0; i < 400; i += 1) cannon.updatePhysics(1 / 60);
  assert.ok(p.x > 0, 'it should be blown to the right');
  assert.ok(Math.abs(p.vx - 150) < 5, `vx ${p.vx} should approach the wind speed`);
  assert.equal(cannon.setWind(-200), -200);
  assert.equal(cannon.setWind('gusty'), -200);
});

test('long or broken frame times do not throw pieces across the screen', () => {
  const cannon = make({ width: 1e6, height: 1e6 });
  cannon.fireBurst(0, 0, { count: 1, angle: 0, spread: 0, speed: 100 });
  cannon.updatePhysics(8);
  assert.ok(cannon.particles[0].x < 6, 'a long frame is capped at 1/20 s');
  assert.equal(cannon.updatePhysics(-1), 1);
  assert.equal(cannon.updatePhysics(Number.NaN), 1);
});

test('pieces are removed when they fall off screen or burn out', () => {
  const cannon = make({ width: 400, height: 300 });
  cannon.fireBurst(200, 295, { count: 4, angle: 90, spread: 0, speed: 700 });
  cannon.fireBurst(200, 10, { count: 4, angle: -90, spread: 0, speed: 0 });
  for (let i = 0; i < 8; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 4, 'the downward burst should be off screen already');
  for (let i = 0; i < 200; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 0);
});

test('draw paints one shape per piece with balanced save and restore', () => {
  const ctx = recordingContext();
  const cannon = make({ context: ctx });
  cannon.fireBurst(60, 60, { count: 9 });
  assert.equal(cannon.draw(), 9);
  assert.equal(callCount(ctx, 'clearRect'), 1);
  assert.equal(callCount(ctx, 'fill'), 9);
  assert.equal(callCount(ctx, 'rect'), 3);
  assert.equal(callCount(ctx, 'arc'), 3);
  assert.equal(callCount(ctx, 'closePath'), 3);
  assert.equal(callCount(ctx, 'save'), callCount(ctx, 'restore'));
  assert.equal(make().draw(), 0, 'no context means nothing to draw');
});

test('clearCanvas drops every piece, cancels the frame and wipes the canvas', () => {
  const ctx = recordingContext();
  const cancelled = [];
  const cannon = make({ context: ctx, width: 360, height: 640, requestFrame: () => 7, cancelFrame: (id) => cancelled.push(id) });
  cannon.fireBurst(10, 10, { count: 15 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.running, true);
  cannon.clearCanvas();
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.running, false);
  assert.deepEqual(cancelled, [7]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 360, 640]);
});

test('start keeps requesting frames until the last piece is gone', () => {
  const queue = [];
  const cannon = make({ context: recordingContext(), width: 300, height: 300, requestFrame: (fn) => queue.push(fn) });
  cannon.fireBurst(150, 150, { count: 5 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.start(), false, 'a second call must not start a second loop');
  let now = 0;
  while (queue.length && now < 30000) {
    queue.shift()(now);
    now += 16;
  }
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.running, false);
  assert.equal(queue.length, 0);
});

test('starVertices alternates the outer and inner radius from the top', () => {
  const points = starVertices(0, 0, 12, 5);
  assert.equal(points.length, 10);
  points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 5 : 12)) < 1e-9));
  assert.ok(Math.abs(points[0][0]) < 1e-9 && points[0][1] === -12);
});

test('the ascent timeline steps through each event once and can be reset', () => {
  const timeline = new AerospaceOrbiterAscentTimeline(ASCENT_EVENTS);
  assert.equal(timeline.current, null);
  assert.equal(timeline.progress, 0);
  assert.equal(timeline.advance().id, 'liftoff');
  assert.equal(timeline.isReached(0), true);
  assert.equal(timeline.isReached(1), false);
  const seen = ['liftoff'];
  while (!timeline.done) seen.push(timeline.advance().id);
  assert.deepEqual(seen, ASCENT_EVENTS.map((event) => event.id));
  assert.equal(timeline.current.final, true);
  assert.equal(timeline.progress, 1);
  assert.equal(timeline.advance(), null);
  timeline.reset();
  assert.equal(timeline.current, null);
  assert.throws(() => new AerospaceOrbiterAscentTimeline([]), TypeError);
});

test('altitude only goes up and the bursts sit on the big events', () => {
  const altitudes = ASCENT_EVENTS.map((event) => event.altitudeKm);
  assert.deepEqual([...altitudes].sort((a, b) => a - b), altitudes);
  assert.deepEqual(ASCENT_EVENTS.filter((event) => event.burst).map((event) => event.id), ['liftoff', 'staging', 'orbit']);
  assert.equal(ASCENT_EVENTS.filter((event) => event.final).length, 1);
});
