import test from 'node:test';
import assert from 'node:assert/strict';
import { DocsPortalPaxosCluster } from './paxos-quorum.js';
test('DocsPortalPaxosCluster quorum', () => {
  const c = new DocsPortalPaxosCluster(5); c.prepare('P1', 1, 'A'); assert.equal(c.proposeAccept().chosenValue, 'A');
  c.prepare('P2', 2, 'B'); assert.equal(c.proposeAccept().chosenValue, 'A');
});
