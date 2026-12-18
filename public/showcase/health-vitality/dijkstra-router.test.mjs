import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityDijkstraRouter } from './dijkstra-router.js';

test('HealthVitalityDijkstraRouter picks lower-weight path over fewer hops', () => {
  const router = new HealthVitalityDijkstraRouter({ directed: true });
  router.addEdge('A', 'C', 10);
  router.addEdge('A', 'B', 2);
  router.addEdge('B', 'D', 3);
  router.addEdge('D', 'C', 1);

  const res = router.findShortestPath('A', 'C');
  assert.equal(res.reachable, true);
  assert.equal(res.distance, 6);
  assert.deepEqual(res.path, ['A', 'B', 'D', 'C']);
});

test('HealthVitalityDijkstraRouter returns Infinity for unreachable nodes', () => {
  const router = new HealthVitalityDijkstraRouter({ directed: true });
  router.addEdge('A', 'B', 4);
  router.addNode('Z');

  const res = router.findShortestPath('A', 'Z');
  assert.equal(res.reachable, false);
  assert.equal(res.distance, Infinity);
  assert.deepEqual(res.path, []);
});

test('HealthVitalityDijkstraRouter rejects negative edge weights', () => {
  const router = new HealthVitalityDijkstraRouter();
  assert.throws(() => router.addEdge('A', 'B', -2), /non-negative/);
});

test('HealthVitalityDijkstraRouter generates step trace with monotonic settled distances', () => {
  const router = new HealthVitalityDijkstraRouter({ directed: false });
  router.addEdge('S', 'A', 4);
  router.addEdge('S', 'B', 1);
  router.addEdge('B', 'A', 2);

  const trace = router.getStepTrace('S');
  assert.equal(trace.distances.S, 0);
  assert.equal(trace.distances.B, 1);
  assert.equal(trace.distances.A, 3);
  assert.ok(trace.steps.length === 3);
});
