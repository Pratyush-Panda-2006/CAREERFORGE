import test from 'node:test';
import assert from 'node:assert/strict';
import { AgritechPrecisionFarmingPaxosCluster } from './paxos-quorum.js';

test('AgritechPrecisionFarmingPaxosCluster achieves majority consensus and adopts previously accepted value on higher ballot', () => {
  const px = new AgritechPrecisionFarmingPaxosCluster(5);
  assert.equal(px.prepare('p1', 1, 'val-A'), true);
  assert.equal(px.proposeAccept(), true);
  assert.equal(px.getChosenValue(), 'val-A');

  assert.equal(px.prepare('p2', 2, 'val-B'), true);
  assert.equal(px.proposeAccept(), true);
  assert.equal(px.getChosenValue(), 'val-A');
});
