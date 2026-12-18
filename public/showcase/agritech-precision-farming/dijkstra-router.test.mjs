import test from 'node:test';
import assert from 'node:assert/strict';
import { AgritechPrecisionFarmingDijkstraRouter } from './dijkstra-router.js';

test('AgritechPrecisionFarmingDijkstraRouter finds optimal weighted paths, guards negative weights, and handles unreachable nodes', () => {
  const r = new AgritechPrecisionFarmingDijkstraRouter();
  r.addEdge('A', 'B', 10);
  r.addEdge('A', 'C', 2);
  r.addEdge('C', 'B', 3);
  r.addEdge('D', 'E', 1);

  assert.deepEqual(r.findShortestPath('A', 'B'), { distance: 5, path: ['A', 'C', 'B'] });
  assert.equal(r.findShortestPath('A', 'D').distance, Infinity);
  assert.throws(() => r.addEdge('A', 'D', -1), /Negative/);
  assert.ok(r.getStepTrace('A').trace.length === 3);
});
