import test from 'node:test';
import assert from 'node:assert/strict';
import { FestivalHubDijkstraRouter } from './dijkstra-router.js';
test('FestivalHubDijkstraRouter shortest path & negative guard', () => {
  const r = new FestivalHubDijkstraRouter(); r.addEdge('A','B',10); r.addEdge('A','C',2); r.addEdge('C','B',1);
  assert.equal(r.findShortestPath('A','B').distance, 3);
  assert.throws(() => r.addEdge('A','B',-1));
});
