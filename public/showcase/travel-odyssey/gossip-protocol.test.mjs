import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyGossipCluster } from './gossip-protocol.js';

test('TravelOdysseyGossipCluster enforces monotonic version wins', () => {
  const cluster = new TravelOdysseyGossipCluster({ nodeCount: 4 });
  cluster.injectState(0, 'status', 'v5-active', 5);
  cluster.injectState(0, 'status', 'v2-stale', 2);
  assert.deepEqual(cluster.nodes[0].state.get('status'), { value: 'v5-active', version: 5 });
});

test('TravelOdysseyGossipCluster converges across cluster within O(log N) rounds', () => {
  const cluster = new TravelOdysseyGossipCluster({ nodeCount: 16, fanout: 3, mode: 'push-pull' });
  cluster.injectState(0, 'route', 'SFO-TYO', 1);

  for (let r = 0; r < 12; r++) {
    cluster.stepRound();
    if (cluster.getConvergenceRatio('route') === 1) break;
  }
  assert.equal(cluster.getConvergenceRatio('route'), 1);
});

test('TravelOdysseyGossipCluster handles partition and recovers after heal', () => {
  const cluster = new TravelOdysseyGossipCluster({ nodeCount: 8, fanout: 3, mode: 'push-pull' });
  cluster.toggleNodePartition(7);
  cluster.injectState(0, 'alert', 'delay', 1);

  for (let r = 0; r < 10; r++) cluster.stepRound();
  assert.ok(cluster.getConvergenceRatio('alert') < 1);
  assert.equal(cluster.nodes[7].state.has('alert'), false);

  cluster.toggleNodePartition(7);
  for (let r = 0; r < 10; r++) cluster.stepRound();
  assert.equal(cluster.getConvergenceRatio('alert'), 1);
});
