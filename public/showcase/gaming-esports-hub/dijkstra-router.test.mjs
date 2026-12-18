import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubDijkstraRouter } from './dijkstra-router.js';

test('GamingEsportsHubDijkstraRouter finds optimal weighted path over fewer hops', () => {
  const router = new GamingEsportsHubDijkstraRouter();
  router.addEdge('A', 'C', 10);
  router.addEdge('A', 'B', 2);
  router.addEdge('B', 'C', 3);

  const res = router.findShortestPath('A', 'C');
  assert.equal(res.distance, 5);
  assert.deepEqual(res.path, ['A', 'B', 'C']);
});

test('GamingEsportsHubDijkstraRouter handles unreachable nodes and negative weights', () => {
  const router = new GamingEsportsHubDijkstraRouter();
  router.addEdge('A', 'B', 4);
  router.addEdge('C', 'D', 2);

  const res = router.findShortestPath('A', 'D');
  assert.equal(res.distance, Infinity);
  assert.deepEqual(res.path, []);

  assert.throws(() => router.addEdge('A', 'D', -1), RangeError);
});
