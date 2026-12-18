import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelPaxosCluster } from './paxos-quorum.js';
test('CybersecuritySentinelPaxosCluster enforces quorum safety, preemption, and prior accepted value adoption', () => {
  const c = new CybersecuritySentinelPaxosCluster(5);
  c.prepare('P1', 1, 'VAL_A');
  assert.equal(c.proposeAccept().accepted, true);
  assert.equal(c.getChosenValue(), 'VAL_A');
  c.prepare('P2', 2, 'VAL_B');
  const res2 = c.proposeAccept();
  assert.equal(res2.accepted, true);
  assert.equal(res2.chosenValue, 'VAL_A');

  const split = new CybersecuritySentinelPaxosCluster(5);
  split.toggleAcceptorOnline(0); split.toggleAcceptorOnline(1); split.toggleAcceptorOnline(2);
  split.prepare('P1', 1, 'FAIL');
  assert.equal(split.proposeAccept().accepted, false);
  assert.equal(split.getChosenValue(), null);
});
