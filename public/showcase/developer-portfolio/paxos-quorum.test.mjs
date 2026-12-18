import test from 'node:test';
import assert from 'node:assert/strict';
import { DeveloperPortfolioPaxosCluster } from './paxos-quorum.js';
test('DeveloperPortfolioPaxosCluster quorum', () => {
  const c = new DeveloperPortfolioPaxosCluster(5); c.prepare('P1', 1, 'A'); assert.equal(c.proposeAccept().chosenValue, 'A');
  c.prepare('P2', 2, 'B'); assert.equal(c.proposeAccept().chosenValue, 'A');
});
