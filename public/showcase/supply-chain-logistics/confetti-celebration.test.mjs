import test from 'node:test';
import assert from 'node:assert/strict';
import { SupplyChainLogisticsConfettiCannon } from './confetti-celebration.js';

test('SupplyChainLogisticsConfettiCannon - fireBurst spawns designated particles', () => {
  const cannon = new SupplyChainLogisticsConfettiCannon();
  assert.equal(cannon.getParticleCount(), 0);

  cannon.fireBurst(100, 100, { count: 30, shape: 'rectangle' });
  assert.equal(cannon.getParticleCount(), 30);
});

test('SupplyChainLogisticsConfettiCannon - updatePhysics moves particles and evicts faded elements', () => {
  const cannon = new SupplyChainLogisticsConfettiCannon();
  cannon.fireBurst(50, 50, { count: 5 });

  for (let i = 0; i < 100; i++) {
    cannon.updatePhysics(1);
  }
  assert.equal(cannon.getParticleCount(), 0);
});

test('SupplyChainLogisticsConfettiCannon - clearCanvas resets all active particles', () => {
  const cannon = new SupplyChainLogisticsConfettiCannon();
  cannon.fireBurst(100, 100, { count: 40 });
  assert.equal(cannon.getParticleCount(), 40);

  cannon.clearCanvas();
  assert.equal(cannon.getParticleCount(), 0);
});
