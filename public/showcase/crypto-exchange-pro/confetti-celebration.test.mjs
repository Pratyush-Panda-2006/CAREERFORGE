import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BURST_LIMIT,
  CONFETTI_SHAPES,
  CryptoExchangeProConfettiCannon,
  CryptoExchangeProVolumeMilestones,
  starPath
} from './confetti-celebration.js';
import { VIP_TIERS } from './vip-fees.js';

// Deterministic random numbers so every run builds the same particles.
function lcg(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function recordingContext() {
  const calls = [];
  const ctx = { calls, globalAlpha: 1, fillStyle: '' };
  for (const name of ['clearRect', 'save', 'restore', 'translate', 'rotate', 'beginPath', 'rect', 'arc', 'moveTo', 'lineTo', 'closePath', 'fill']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  // Remember the alpha each shape was filled with.
  ctx.fill = () => calls.push(['fill', ctx.globalAlpha]);
  return ctx;
}

const make = (options = {}) => new CryptoExchangeProConfettiCannon({ random: lcg(), requestFrame: null, ...options });
const countCalls = (ctx, name) => ctx.calls.filter(([n]) => n === name).length;

test('fireBurst adds the requested particles at the origin with the chosen shape', () => {
  const cannon = make();
  assert.equal(cannon.fireBurst(320, 480, { count: 30, shape: 'circle' }), 30);
  assert.equal(cannon.particles.length, 30);
  assert.ok(cannon.particles.every((p) => p.x === 320 && p.y === 480 && p.shape === 'circle'));
});

test('mixed and unknown shapes cycle through all three', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 6, shape: 'hexagon' });
  assert.deepEqual(cannon.particles.map((p) => p.shape), [...CONFETTI_SHAPES, ...CONFETTI_SHAPES]);
});

test('fireBurst clamps the count and needs a numeric origin', () => {
  const cannon = make({ maxParticles: 5000 });
  assert.equal(cannon.fireBurst(0, 0, { count: -4 }), 1);
  assert.equal(cannon.fireBurst(0, 0, { count: 1e6 }), BURST_LIMIT);
  assert.equal(cannon.fireBurst(0, 0, { count: 'many' }), 100);
  assert.throws(() => cannon.fireBurst(Number.NaN, 0), TypeError);
  assert.throws(() => cannon.fireBurst(10), TypeError);
});

test('particles leave inside the cone around the angle', () => {
  const cannon = make();
  cannon.fireBurst(0, 0, { count: 60, angle: -62, spread: 40 });
  for (const p of cannon.particles) {
    const deg = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(deg >= -82 && deg <= -42, `heading ${deg} is outside the cone`);
  }
});

test('the particle cap drops the oldest pieces first', () => {
  const cannon = make({ maxParticles: 40 });
  cannon.fireBurst(0, 0, { count: 30, shape: 'rectangle' });
  cannon.fireBurst(0, 0, { count: 25, shape: 'star' });
  assert.equal(cannon.particles.length, 40);
  assert.equal(cannon.particles.filter((p) => p.shape === 'star').length, 25);
});

test('gravity pulls down while drag slows a sideways throw', () => {
  const cannon = make({ width: 1e6, height: 1e6 });
  cannon.fireBurst(100, 100, { count: 1, shape: 'star', angle: 0, spread: 0, power: 1200 });
  const p = cannon.particles[0];
  const vx0 = p.vx;
  cannon.updatePhysics(0.05);
  assert.ok(p.vy > 0, 'it starts falling');
  assert.ok(p.vx < vx0, 'drag takes speed off');
  assert.ok(p.x > 100 && p.y > 100);
});

test('a falling circle settles at the terminal speed sqrt(g / k)', () => {
  const cannon = make({ width: 1e9, height: 1e9 });
  cannon.fireBurst(0, 0, { count: 1, shape: 'circle', angle: 90, spread: 0, power: 0 });
  const p = cannon.particles[0];
  p.life = 1e6;
  for (let i = 0; i < 400; i += 1) cannon.updatePhysics(1 / 60);
  const terminal = Math.sqrt(cannon.gravity / cannon.dragFor(p));
  assert.ok(Math.abs(p.vy - terminal) / terminal < 0.02, `vy ${p.vy} vs ${terminal}`);
});

test('a tumbling strip changes its drag as it flips', () => {
  const cannon = make();
  const strip = { shape: 'rectangle', tumble: 0 };
  const flat = cannon.dragFor({ ...strip, tumble: Math.PI / 2 });
  const edge = cannon.dragFor(strip);
  assert.ok(flat > edge * 3, `flat ${flat} edge ${edge}`);
  assert.equal(cannon.dragFor({ shape: 'circle', tumble: 1 }), cannon.dragFor({ shape: 'circle', tumble: 2 }));
});

test('wind pushes particles sideways', () => {
  const calm = make({ width: 1e6, height: 1e6 });
  const windy = make({ width: 1e6, height: 1e6, wind: 300 });
  for (const c of [calm, windy]) c.fireBurst(500, 500, { count: 1, angle: -90, spread: 0, power: 400 });
  for (let i = 0; i < 30; i += 1) {
    calm.updatePhysics(1 / 60);
    windy.updatePhysics(1 / 60);
  }
  assert.ok(windy.particles[0].x > calm.particles[0].x + 20);
});

test('a huge or broken delta is capped or ignored', () => {
  const cannon = make({ width: 1e6, height: 1e6 });
  cannon.fireBurst(0, 0, { count: 1, angle: 0, spread: 0, power: 100 });
  cannon.updatePhysics(30);
  assert.ok(cannon.particles[0].x <= 10, 'only 0.1 s was simulated');
  const before = { ...cannon.particles[0] };
  assert.equal(cannon.updatePhysics(-1), 1);
  assert.equal(cannon.updatePhysics('soon'), 1);
  assert.deepEqual(cannon.particles[0], before);
});

test('particles are removed off screen or when their life runs out', () => {
  const cannon = make({ width: 400, height: 300 });
  cannon.fireBurst(200, 280, { count: 4, angle: 90, spread: 0, power: 800 });
  cannon.fireBurst(200, 20, { count: 4, angle: -90, spread: 0, power: 0 });
  for (let i = 0; i < 6; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 4, 'the downward burst has left the screen');
  for (let i = 0; i < 120; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 0);
});

test('draw paints one shape per particle and fades near the end', () => {
  const ctx = recordingContext();
  const cannon = make({ context: ctx });
  cannon.fireBurst(60, 60, { count: 9 });
  cannon.particles[0].life = 0.25;
  cannon.draw();
  assert.equal(countCalls(ctx, 'clearRect'), 1);
  assert.equal(countCalls(ctx, 'fill'), 9);
  assert.equal(countCalls(ctx, 'rect'), 3);
  assert.equal(countCalls(ctx, 'arc'), 3);
  assert.equal(countCalls(ctx, 'closePath'), 3);
  assert.equal(countCalls(ctx, 'save'), countCalls(ctx, 'restore'));
  const alphas = ctx.calls.filter(([n]) => n === 'fill').map(([, alpha]) => alpha);
  assert.equal(alphas[0], 0.5, 'a quarter second left of a half second fade');
  assert.ok(alphas.slice(1).every((a) => a === 1));
});

test('clearCanvas stops the loop, drops particles and wipes the canvas', () => {
  const ctx = recordingContext();
  const cancelled = [];
  const cannon = make({ context: ctx, width: 640, height: 360, requestFrame: () => 7, cancelFrame: (id) => cancelled.push(id) });
  cannon.fireBurst(10, 10, { count: 12 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.active, true);
  cannon.clearCanvas();
  assert.equal(cannon.active, false);
  assert.equal(cannon.particles.length, 0);
  assert.deepEqual(cancelled, [7]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 640, 360]);
});

test('start runs frames until the last particle is gone', () => {
  const queue = [];
  const cannon = make({ context: recordingContext(), width: 300, height: 300, requestFrame: (fn) => queue.push(fn) });
  cannon.fireBurst(150, 150, { count: 5 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.start(), false, 'no second loop while one is running');
  let t = 0;
  while (queue.length && t < 30000) {
    queue.shift()(t);
    t += 16;
  }
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.active, false);
});

test('starPath alternates outer and inner points with the first tip up', () => {
  const points = starPath(10, 4);
  assert.equal(points.length, 10);
  points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 4 : 10)) < 1e-9));
  assert.ok(Math.abs(points[0][0]) < 1e-9 && Math.abs(points[0][1] + 10) < 1e-9);
});

test('volume milestones follow the fee table and report each tier once', () => {
  const m = new CryptoExchangeProVolumeMilestones();
  assert.deepEqual(m.tiers.map((t) => t.level), VIP_TIERS.filter((t) => t.minVolume > 0).map((t) => t.level));
  assert.equal(m.target, 1_000_000);
  assert.deepEqual(m.addVolume(60_000), []);
  assert.deepEqual(m.addVolume(40_000).map((t) => t.level), [2]);
  assert.deepEqual(m.addVolume(450_000).map((t) => t.level), [3, 4], 'one big fill can cross two tiers');
  assert.equal(m.next.level, 5);
  assert.deepEqual(m.addVolume(1).map((t) => t.level), []);
  assert.deepEqual(m.addVolume(500_000).map((t) => t.level), [5]);
  assert.equal(m.next, null);
  assert.throws(() => m.addVolume(0), RangeError);
  assert.throws(() => m.addVolume(Number.NaN), RangeError);
  m.reset();
  assert.equal(m.volume, 0);
  assert.equal(m.reached.length, 0);
});
