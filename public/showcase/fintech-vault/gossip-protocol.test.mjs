import test from 'node:test';
import assert from 'node:assert/strict';
import { FintechVaultGossipCluster } from './gossip-protocol.js';

test('monotonic version wins', () => {
  const cluster = new FintechVaultGossipCluster(4, 2);
  cluster.injectState(0, 'fx', '1.25', 2);
  cluster.injectState(0, 'fx', '1.10', 1);
  assert.equal(cluster.nodes[0].state.get('fx').version, 2);
  assert.equal(cluster.nodes[0].state.get('fx').value, '1.25');
});

test('full cluster convergence within O(log N) rounds', () => {
  const cluster = new FintechVaultGossipCluster(16, 3);
  cluster.injectState(0, 'ledger', 'v1', 1);
  for (let r = 0; r < 12; r++) {
    cluster.stepRound();
    if (cluster.getConvergenceRatio('ledger') === 1) break;
  }
  assert.equal(cluster.getConvergenceRatio('ledger'), 1);
});

test('partition recovery', () => {
  const cluster = new FintechVaultGossipCluster(6, 3);
  cluster.toggleNodePartition(5);
  cluster.injectState(0, 'cfg', 'ok', 1);
  for (let r = 0; r < 8; r++) cluster.stepRound();
  assert.equal(cluster.nodes[5].state.has('cfg'), false);

  cluster.toggleNodePartition(5);
  for (let r = 0; r < 8; r++) cluster.stepRound();
  assert.equal(cluster.getConvergenceRatio('cfg'), 1);
});
