import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyDijkstraRouter } from './dijkstra-router.js';

test('TravelOdysseyDijkstraRouter prefers lower total weight over fewer hops', () => {
  const router = new TravelOdysseyDijkstraRouter({ directed: true });
  router.addEdge('SFO', 'JFK', 12);
  router.addEdge('SFO', 'LAX', 2);
  router.addEdge('LAX', 'DEN', 3);
  router.addEdge('DEN', 'JFK', 2);

  const res = router.findShortestPath('SFO', 'JFK');
  assert.equal(res.reachable, true);
  assert.equal(res.distance, 7);
  assert.deepEqual(res.path, ['SFO', 'LAX', 'DEN', 'JFK']);
});

test('TravelOdysseyDijkstraRouter returns Infinity for unreachable destination', () => {
  const router = new TravelOdysseyDijkstraRouter({ directed: true });
  router.addEdge('SFO', 'LAX', 2);
  router.addNode('TYO');

  const res = router.findShortestPath('SFO', 'TYO');
  assert.equal(res.reachable, false);
  assert.equal(res.distance, Infinity);
  assert.deepEqual(res.path, []);
});

test('TravelOdysseyDijkstraRouter guards against negative weights and records step trace', () => {
  const router = new TravelOdysseyDijkstraRouter({ directed: false });
  assert.throws(() => router.addEdge('A', 'B', -5), /non-negative/);

  router.addEdge('A', 'B', 5);
  router.addEdge('A', 'C', 1);
  router.addEdge('C', 'B', 2);

  const trace = router.getStepTrace('A');
  assert.equal(trace.distances.B, 3);
  assert.equal(trace.steps.length, 3);
});
