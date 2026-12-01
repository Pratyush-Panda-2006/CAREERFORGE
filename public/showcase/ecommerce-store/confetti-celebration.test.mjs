import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONFETTI_SHAPES,
  DEMO_PRODUCTS,
  EcommerceStoreConfettiCannon,
  EcommerceStoreRewardCart,
  MAX_BURST,
  ORDER_EVENT,
  SHAPE_DRAG,
  SPEND_TIERS,
  TIER_EVENT,
  formatMoney,
  orderTotals,
  starVertices,
  tierFor
} from './confetti-celebration.js';

// Seeded generator so every run builds the same particles.
function seeded(seed = 7) {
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

const makeCannon = (options = {}) => new EcommerceStoreConfettiCannon({ random: seeded(), requestFrame: null, ...options });
const countCalls = (ctx, name) => ctx.calls.filter(([call]) => call === name).length;
const product = (id) => DEMO_PRODUCTS.find((item) => item.id === id);

test('fireBurst adds the requested pieces at the origin', () => {
  const cannon = makeCannon();
  assert.equal(cannon.fireBurst(200, 420, { count: 24, shape: 'star' }), 24);
  assert.equal(cannon.particles.length, 24);
  assert.ok(cannon.particles.every((p) => p.x === 200 && p.y === 420 && p.shape === 'star' && p.drag === SHAPE_DRAG.star));
});

test('mixed bursts use every shape and unknown shapes fall back to mixed', () => {
  const cannon = makeCannon();
  cannon.fireBurst(0, 0, { count: 6, shape: 'hexagon' });
  assert.deepEqual([...new Set(cannon.particles.map((p) => p.shape))].sort(), [...CONFETTI_SHAPES].sort());
});

test('fireBurst clamps the count, uses the palette and rejects a bad origin', () => {
  const cannon = makeCannon({ maxParticles: 10000 });
  assert.equal(cannon.fireBurst(0, 0, { count: -3 }), 1);
  assert.equal(cannon.fireBurst(0, 0, { count: 9000 }), MAX_BURST);
  assert.equal(cannon.fireBurst(0, 0, { count: 'lots' }), 140);
  cannon.clearCanvas();
  cannon.fireBurst(0, 0, { count: 15, colors: ['#f59e0b'] });
  assert.ok(cannon.particles.every((p) => p.color === '#f59e0b'));
  assert.throws(() => cannon.fireBurst(Number.NaN, 0), TypeError);
  assert.throws(() => cannon.fireBurst(10), TypeError);
});

test('pieces leave inside the cone around the launch angle', () => {
  const cannon = makeCannon();
  cannon.fireBurst(0, 0, { count: 60, angle: -120, spread: 40 });
  for (const p of cannon.particles) {
    const degrees = (Math.atan2(p.vy, p.vx) * 180) / Math.PI;
    assert.ok(degrees >= -140.0001 && degrees <= -99.9999, `heading ${degrees} is outside the cone`);
  }
});

test('the oldest pieces are dropped once the particle cap is hit', () => {
  const cannon = makeCannon({ maxParticles: 50 });
  cannon.fireBurst(0, 0, { count: 35, shape: 'circle' });
  cannon.fireBurst(0, 0, { count: 30, shape: 'rectangle' });
  assert.equal(cannon.particles.length, 50);
  assert.equal(cannon.particles.filter((p) => p.shape === 'rectangle').length, 30);
});

test('updatePhysics applies gravity and drag', () => {
  const cannon = makeCannon({ width: 1e6, height: 1e6 });
  cannon.fireBurst(400, 400, { count: 1, shape: 'circle', angle: 0, spread: 0, speed: 800 });
  const piece = cannon.particles[0];
  const startVx = piece.vx;
  assert.equal(cannon.updatePhysics(0.02), 1);
  assert.ok(piece.vy > 0, 'gravity pulls it down');
  assert.ok(piece.vx < startVx, 'drag slows it sideways');
  assert.ok(piece.x > 400 && piece.y > 400);
});

test('a falling piece settles at the terminal speed sqrt(gravity / drag)', () => {
  const cannon = makeCannon({ width: 1e9, height: 1e9 });
  cannon.fireBurst(0, 0, { count: 1, shape: 'star', angle: 90, spread: 0, speed: 0 });
  const piece = cannon.particles[0];
  piece.lifetime = 1e6;
  for (let i = 0; i < 400; i += 1) cannon.updatePhysics(1 / 60);
  const terminal = Math.sqrt(cannon.gravity / SHAPE_DRAG.star);
  assert.ok(Math.abs(piece.vy - terminal) / terminal < 0.05, `vy ${piece.vy} vs ${terminal}`);
});

test('a long frame is capped and a bad delta does nothing', () => {
  const cannon = makeCannon({ width: 1e6, height: 1e6, gravity: 0 });
  cannon.fireBurst(0, 0, { count: 1, angle: 0, spread: 0, speed: 100, shape: 'circle' });
  cannon.updatePhysics(5);
  assert.ok(cannon.particles[0].x <= 100 / 20, 'moved at most one capped step');
  assert.equal(cannon.updatePhysics(0), 1);
  assert.equal(cannon.updatePhysics(-1), 1);
  assert.equal(cannon.updatePhysics('later'), 1);
});

test('pieces are removed when they leave the screen or their time is up', () => {
  const cannon = makeCannon({ width: 500, height: 400 });
  cannon.fireBurst(250, 395, { count: 4, angle: 90, spread: 0, speed: 800 });
  cannon.fireBurst(250, 20, { count: 4, angle: -90, spread: 0, speed: 0 });
  for (let i = 0; i < 10; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 4, 'the downward burst is off screen');
  for (let i = 0; i < 200; i += 1) cannon.updatePhysics(0.05);
  assert.equal(cannon.particles.length, 0);
});

test('draw paints one shape per piece and balances save and restore', () => {
  const ctx = recordingContext();
  const cannon = makeCannon({ context: ctx });
  cannon.fireBurst(80, 80, { count: 12 });
  cannon.draw();
  assert.equal(countCalls(ctx, 'clearRect'), 1);
  assert.equal(countCalls(ctx, 'fill'), 12);
  assert.equal(countCalls(ctx, 'rect'), 4);
  assert.equal(countCalls(ctx, 'arc'), 4);
  assert.equal(countCalls(ctx, 'closePath'), 4);
  assert.equal(countCalls(ctx, 'save'), countCalls(ctx, 'restore'));
});

test('clearCanvas empties the pieces, cancels the frame and wipes the canvas', () => {
  const ctx = recordingContext();
  const cancelled = [];
  const cannon = makeCannon({ context: ctx, width: 1024, height: 768, requestFrame: () => 3, cancelFrame: (id) => cancelled.push(id) });
  cannon.fireBurst(5, 5, { count: 10 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.isAnimating, true);
  cannon.clearCanvas();
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.isAnimating, false);
  assert.deepEqual(cancelled, [3]);
  assert.deepEqual(ctx.calls.at(-1), ['clearRect', 0, 0, 1024, 768]);
});

test('the animation loop runs until the last piece is gone, then stops', () => {
  const queue = [];
  const cannon = makeCannon({ context: recordingContext(), width: 300, height: 300, requestFrame: (fn) => queue.push(fn) });
  cannon.fireBurst(150, 150, { count: 6 });
  assert.equal(cannon.start(), true);
  assert.equal(cannon.start(), false, 'a second start does not double the loop');
  let time = 0;
  while (queue.length && time < 30000) {
    queue.shift()(time);
    time += 16;
  }
  assert.equal(cannon.particles.length, 0);
  assert.equal(cannon.isAnimating, false);
  assert.equal(queue.length, 0);
});

test('starVertices alternate between the outer and inner radius', () => {
  const points = starVertices(0, 0, 10, 4);
  assert.equal(points.length, 10);
  points.forEach(([x, y], i) => assert.ok(Math.abs(Math.hypot(x, y) - (i % 2 ? 4 : 10)) < 1e-9));
  assert.ok(Math.abs(points[0][0]) < 1e-9 && points[0][1] === -10, 'first tip points up');
});

test('tierFor and orderTotals follow the store spend tiers', () => {
  assert.equal(tierFor(199.99), null);
  assert.equal(tierFor(200).id, 'builder');
  assert.equal(tierFor(999).id, 'studio');
  assert.equal(tierFor(1500).id, 'enterprise');
  assert.deepEqual(orderTotals(149), { subtotal: 149, tier: null, discount: 0, total: 149 });
  const studio = orderTotals(597);
  assert.equal(studio.tier.id, 'studio');
  assert.equal(studio.discount, 59.7);
  assert.equal(studio.total, 537.3);
  assert.equal(orderTotals(1047).discount, 157.05);
  assert.equal(formatMoney(1047), '$1,047.00');
});

test('the reward cart unlocks each tier once and dispatches an event', () => {
  const target = new EventTarget();
  const events = [];
  target.addEventListener(TIER_EVENT, (event) => events.push(event.detail));
  const cart = new EcommerceStoreRewardCart({ target });

  assert.deepEqual(cart.addItem(product('p4')), [], '$149 is below every tier');
  assert.deepEqual(cart.addItem(product('p7')).map((tier) => tier.id), ['builder']);
  assert.equal(cart.subtotal, 328);
  assert.equal(events.length, 1);
  assert.equal(events[0].tier.id, 'builder');
  assert.equal(events[0].subtotal, 328);

  assert.deepEqual(cart.addItem(product('p3')).map((tier) => tier.id), ['studio', 'enterprise'], 'a big jump returns every tier crossed');
  assert.equal(events.at(-1).tier.id, 'enterprise');
  assert.deepEqual(cart.addItem(product('p4')), []);
  assert.equal(events.length, 2);
  assert.equal(cart.itemCount, 4);
  assert.equal(cart.lines.get('p4').qty, 2);
});

test('emptying the cart locks the tiers again', () => {
  const cart = new EcommerceStoreRewardCart();
  cart.addItem(product('p1'));
  assert.equal(cart.unlocked.has('builder'), true);
  cart.empty();
  assert.equal(cart.subtotal, 0);
  assert.equal(cart.unlocked.size, 0);
  assert.deepEqual(cart.addItem(product('p1')).map((tier) => tier.id), ['builder']);
});

test('placeOrder returns the summary, empties the cart and dispatches an event', () => {
  const target = new EventTarget();
  const orders = [];
  target.addEventListener(ORDER_EVENT, (event) => orders.push(event.detail));
  const cart = new EcommerceStoreRewardCart({ target });
  assert.equal(cart.placeOrder(), null, 'an empty cart cannot be ordered');

  cart.addItem(product('p2'));
  cart.addItem(product('p1'));
  cart.addItem(product('p7'));
  const order = cart.placeOrder();
  assert.equal(order.items, 3);
  assert.equal(order.subtotal, 627);
  assert.equal(order.tier.id, 'studio');
  assert.equal(order.discount, 62.7);
  assert.equal(order.total, 564.3);
  assert.equal(order.lines.length, 3);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].total, 564.3);
  assert.equal(cart.itemCount, 0);
  assert.equal(cart.unlocked.size, 0);
});

test('addItem keeps cents exact and rejects a product without a price', () => {
  const cart = new EcommerceStoreRewardCart();
  cart.addItem({ id: 'a', name: 'Cable', price: 0.1 });
  cart.addItem({ id: 'b', name: 'Clip', price: 0.2 });
  assert.equal(cart.subtotal, 0.3);
  assert.throws(() => cart.addItem({ id: 'x' }), TypeError);
  assert.throws(() => cart.addItem({ name: 'No id', price: 5 }), TypeError);
  assert.throws(() => cart.addItem({ id: 'y', price: -2 }), TypeError);
  assert.equal(SPEND_TIERS.length, 3);
});
