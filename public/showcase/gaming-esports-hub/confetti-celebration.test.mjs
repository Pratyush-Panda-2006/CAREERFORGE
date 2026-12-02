import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GamingEsportsHubConfettiCannon, GamingEsportsHubSeriesTracker, MAX_BURST, SHAPES, starPoints } from './confetti-celebration.js';

// Seeded generator so every run builds the same particles.
function seeded(seed = 11) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// Records every drawing call made on it.
function fakeContext() {
  const calls = [];
  const ctx = { calls, globalAlpha: 1, fillStyle: '' };
  for (const name of ['clearRect', 'save', 'restore', 'translate', 'rotate', 'beginPath', 'rect', 'arc', 'moveTo', 'lineTo', 'closePath', 'fill']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  return ctx;
}

const cannon = (options = {}) => new GamingEsportsHubConfettiCannon({ random: seeded(), requestFrame: null, ...options });
const calls = (ctx, name) => ctx.calls.filter((call) => call[0] === name).length;

test('fireBurst adds the requested pieces at the origin', () => {
  const c = cannon();
  assert.equal(c.fireBurst(120, 240, { count: 30, shape: 'circle' }), 30);
  assert.equal(c.particles.length, 30);
  assert.ok(c.particles.every((p) => p.x === 120 && p.y === 240 && p.shape === 'circle'));
});

test('mixed bursts use every shape and an unknown shape falls back to mixed', () => {
  const c = cannon();
  c.fireBurst(0, 0, { count: 6, shape: 'triangle' });
  assert.deepEqual([...new Set(c.particles.map((p) => p.shape))].sort(), [...SHAPES].sort());
});

test('fireBurst clamps the count, uses the default for junk and rejects a bad origin', () => {
  const c = cannon({ maxParticles: 5000 });
  assert.equal(c.fireBurst(0, 0, { count: -4 }), 1);
  assert.equal(c.fireBurst(0, 0, { count: 5000 }), MAX_BURST);
  assert.equal(c.fireBurst(0, 0, { count: 'loads' }), 120);
  assert.throws(() => c.fireBurst(Number.NaN, 0), TypeError);
  assert.throws(() => c.fireBurst(0), TypeError);
});

test('pieces leave inside the cone around the aim angle', () => {
  const c = cannon();
  c.fireBurst(0, 0, { count: 60, angle: -60, spread: 30 });
  for (const p of c.particles) {
    const degrees = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(degrees >= -75 && degrees <= -45, `heading ${degrees} is outside the cone`);
  }
});

test('custom colours are used when given', () => {
  const c = cannon();
  c.fireBurst(0, 0, { count: 20, colors: ['#123456'] });
  assert.ok(c.particles.every((p) => p.color === '#123456'));
});

test('the oldest pieces are dropped once the cap is hit', () => {
  const c = cannon({ maxParticles: 40 });
  c.fireBurst(0, 0, { count: 30, shape: 'rectangle' });
  c.fireBurst(0, 0, { count: 25, shape: 'star' });
  assert.equal(c.particles.length, 40);
  assert.equal(c.particles.filter((p) => p.shape === 'star').length, 25);
});

test('gravity pulls pieces down and drag slows a fast throw', () => {
  const c = cannon({ width: 1e5, height: 1e5 });
  c.fireBurst(500, 500, { count: 1, shape: 'star', angle: 0, spread: 0, speed: 900 });
  const p = c.particles[0];
  const startVx = p.vx;
  c.updatePhysics(0.02);
  assert.ok(p.vy > 0, 'should start to fall');
  assert.ok(p.vx < startVx, 'drag should take some sideways speed off');
  assert.ok(p.x > 500);
});

test('a falling piece settles at the terminal speed sqrt(g / drag)', () => {
  const c = cannon({ width: 1e9, height: 1e9 });
  c.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 90, spread: 0, speed: 0 });
  const p = c.particles[0];
  p.life = 1000;
  for (let i = 0; i < 300; i += 1) c.updatePhysics(1 / 60);
  const terminal = Math.sqrt(c.gravity / p.drag);
  assert.ok(Math.abs(p.vy - terminal) / terminal < 0.05, `vy ${p.vy} vs terminal ${terminal}`);
});

test('a long frame is capped and a bad delta changes nothing', () => {
  const c = cannon({ width: 1e6, height: 1e6 });
  c.fireBurst(0, 0, { count: 1, angle: 0, spread: 0, speed: 100 });
  c.updatePhysics(10);
  assert.ok(c.particles[0].x < 10);
  const { x } = c.particles[0];
  assert.equal(c.updatePhysics(0), 1);
  assert.equal(c.updatePhysics(-1), 1);
  assert.equal(c.updatePhysics('soon'), 1);
  assert.equal(c.particles[0].x, x);
});

test('pieces are removed once off screen or out of life', () => {
  const c = cannon({ width: 400, height: 300 });
  c.fireBurst(200, 295, { count: 4, angle: 90, spread: 0, speed: 600 });
  c.fireBurst(200, 10, { count: 4, angle: -90, spread: 0, speed: 0 });
  for (let i = 0; i < 10; i += 1) c.updatePhysics(0.05);
  assert.equal(c.particles.length, 4, 'the downward burst should have left the screen');
  for (let i = 0; i < 200; i += 1) c.updatePhysics(0.05);
  assert.equal(c.particles.length, 0);
});

test('draw paints one shape per piece and balances save and restore', () => {
  const ctx = fakeContext();
  const c = cannon({ context: ctx });
  c.fireBurst(50, 50, { count: 9 });
  c.draw();
  assert.equal(calls(ctx, 'clearRect'), 1);
  assert.equal(calls(ctx, 'fill'), 9);
  assert.equal(calls(ctx, 'rect'), 3);
  assert.equal(calls(ctx, 'arc'), 3);
  assert.equal(calls(ctx, 'closePath'), 3);
  assert.equal(calls(ctx, 'save'), calls(ctx, 'restore'));
});

test('clearCanvas empties the list, cancels the frame and wipes the canvas', () => {
  const ctx = fakeContext();
  const cancelled = [];
  const c = cannon({ context: ctx, width: 640, height: 360, requestFrame: () => 7, cancelFrame: (id) => cancelled.push(id) });
  c.fireBurst(10, 10, { count: 15 });
  assert.equal(c.play(), true);
  c.clearCanvas();
  assert.equal(c.particles.length, 0);
  assert.equal(c.running, false);
  assert.deepEqual(cancelled, [7]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 640, 360]);
});

test('play keeps requesting frames until the last piece is gone', () => {
  const queue = [];
  const c = cannon({ context: fakeContext(), width: 200, height: 200, requestFrame: (fn) => queue.push(fn) });
  c.fireBurst(100, 100, { count: 3 });
  assert.equal(c.play(), true);
  assert.equal(c.play(), false, 'a second play should not start another loop');
  let now = 0;
  while (queue.length && now < 20000) {
    queue.shift()(now);
    now += 16;
  }
  assert.equal(c.particles.length, 0);
  assert.equal(c.running, false);
  assert.equal(queue.length, 0);
});

test('starPoints alternates outer and inner radius with the first tip up', () => {
  const points = starPoints(0, 0, 12, 5);
  assert.equal(points.length, 10);
  points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 5 : 12)) < 1e-9));
  assert.ok(Math.abs(points[0][0]) < 1e-9 && points[0][1] === -12);
});

test('series tracker fires first map, match point and series once each', () => {
  const series = new GamingEsportsHubSeriesTracker({ bestOf: 5 });
  assert.equal(series.winsNeeded, 3);
  assert.deepEqual(series.recordMap('home'), ['first-map']);
  assert.deepEqual(series.recordMap('away'), []);
  assert.deepEqual(series.recordMap('home'), ['match-point']);
  assert.deepEqual(series.recordMap('away'), []);
  assert.deepEqual(series.recordMap('home'), ['series']);
  assert.equal(series.winner, 'home');
  assert.deepEqual(series.score, { home: 3, away: 2 });
  assert.deepEqual(series.recordMap('home'), [], 'maps after the series is over are ignored');
  assert.equal(series.maps.length, 5);
});

test('a clean sweep and a forced decider get their own moments', () => {
  const sweep = new GamingEsportsHubSeriesTracker({ bestOf: 3 });
  assert.deepEqual(sweep.recordMap('home'), ['first-map', 'match-point']);
  assert.deepEqual(sweep.recordMap('home'), ['sweep']);

  const comeback = new GamingEsportsHubSeriesTracker({ bestOf: 5 });
  comeback.recordMap('away');
  comeback.recordMap('away');
  comeback.recordMap('home');
  assert.deepEqual(comeback.recordMap('home'), ['match-point', 'decider']);
});

test('losing the series fires nothing, and reset starts over', () => {
  const series = new GamingEsportsHubSeriesTracker({ bestOf: 3 });
  series.recordMap('away');
  series.recordMap('away');
  assert.equal(series.winner, 'away');
  assert.deepEqual(series.recordMap('home'), []);
  series.reset();
  assert.equal(series.winner, null);
  assert.deepEqual(series.recordMap('home'), ['first-map', 'match-point']);
});

test('series tracker rejects even formats and unknown sides', () => {
  assert.throws(() => new GamingEsportsHubSeriesTracker({ bestOf: 4 }), RangeError);
  assert.throws(() => new GamingEsportsHubSeriesTracker({ bestOf: 0 }), RangeError);
  assert.throws(() => new GamingEsportsHubSeriesTracker().recordMap('draw'), TypeError);
});
