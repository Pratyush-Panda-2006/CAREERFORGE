import test from 'node:test';
import assert from 'node:assert/strict';
import { AerospaceOrbiterGossipCluster } from './gossip-protocol.js';

test('AerospaceOrbiterGossipCluster converges across cluster, respects monotonic versions, and recovers partitions', () => {
  const cluster = new AerospaceOrbiterGossipCluster(10, 3);
  cluster.toggleNodePartition(9);
  cluster.injectState(0, 'leader', 'node-a', 1);
  cluster.injectState(1, 'leader', 'node-b', 2);

  for (let i = 0; i < 8; i++) cluster.stepRound();
  assert.ok(cluster.getConvergenceRatio() >= 0.89);

  cluster.toggleNodePartition(9);
  for (let i = 0; i < 5; i++) cluster.stepRound();
  assert.equal(cluster.getConvergenceRatio(), 1);
  assert.equal(cluster.nodes[9].state.get('leader').version, 2);
});
