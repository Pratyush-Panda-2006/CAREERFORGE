import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadDijkstraRouter } from './dijkstra-router.js';
test('SaasLaunchpadDijkstraRouter shortest path & negative guard', () => {
  const r = new SaasLaunchpadDijkstraRouter(); r.addEdge('A','B',10); r.addEdge('A','C',2); r.addEdge('C','B',1);
  assert.equal(r.findShortestPath('A','B').distance, 3);
  assert.throws(() => r.addEdge('A','B',-1));
});
