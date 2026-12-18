import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadGossipCluster } from './gossip-protocol.js';
test('SaasLaunchpadGossipCluster convergence', () => {
  const c = new SaasLaunchpadGossipCluster(8, 3); c.injectState(0, 'k', 'v', 1);
  for (let i = 0; i < 6; i++) c.stepRound();
  assert.equal(c.getConvergenceRatio(), 1);
});
