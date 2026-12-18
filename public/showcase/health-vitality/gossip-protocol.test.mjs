import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityGossipCluster } from './gossip-protocol.js';

test('HealthVitalityGossipCluster disseminates state to full convergence', () => {
  const cluster = new HealthVitalityGossipCluster(10, 3);
  cluster.infect(0, 'SYNC_V2', 2);

  let rounds = 0;
  while (!cluster.isConverged() && rounds < 40) {
    cluster.step();
    rounds++;
  }

  assert.equal(cluster.isConverged(), true);
  assert.equal(cluster.getStats().infected, 10);
});
