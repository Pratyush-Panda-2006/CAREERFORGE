import test from 'node:test';
import assert from 'node:assert/strict';
import { DroneDeliverySkywayGossipCluster } from './gossip-protocol.js';
test('DroneDeliverySkywayGossipCluster convergence & partition recovery', () => {
  const c = new DroneDeliverySkywayGossipCluster(8, 3); c.toggleNodePartition(7); c.injectState(0, 'k', 'v', 1);
  for (let i = 0; i < 6; i++) c.stepRound();
  assert.ok(c.getConvergenceRatio() >= 0.87);
  c.toggleNodePartition(7);
  for (let i = 0; i < 4; i++) c.stepRound();
  assert.equal(c.getConvergenceRatio(), 1);
});
