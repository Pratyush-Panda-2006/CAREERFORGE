import test from 'node:test';
import assert from 'node:assert/strict';
import { SupplyChainLogisticsGossipCluster } from './gossip-protocol.js';

test('SupplyChainLogisticsGossipCluster converges monotonically and respects partitions', () => {
  const cluster = new SupplyChainLogisticsGossipCluster(8, 2);
  cluster.toggleNodePartition('node-7');
  cluster.injectState('node-0', 'cfg', 'blue', 1);
  for (let i = 0; i < 6; i += 1) cluster.stepRound();
  assert.equal(cluster.getConvergenceRatio(), 7 / 8);

  cluster.toggleNodePartition('node-7');
  for (let i = 0; i < 4; i += 1) cluster.stepRound();
  assert.equal(cluster.getConvergenceRatio(), 1);
});
