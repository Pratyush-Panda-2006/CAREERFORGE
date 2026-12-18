import test from 'node:test';
import assert from 'node:assert/strict';
import { CulinaryBistroPaxosCluster } from './paxos-quorum.js';
test('CulinaryBistroPaxosCluster quorum', () => {
  const c = new CulinaryBistroPaxosCluster(5); c.prepare('P1', 1, 'A'); assert.equal(c.proposeAccept().chosenValue, 'A');
  c.prepare('P2', 2, 'B'); assert.equal(c.proposeAccept().chosenValue, 'A');
});
