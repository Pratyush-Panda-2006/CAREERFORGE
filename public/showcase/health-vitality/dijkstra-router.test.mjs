import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityDijkstraRouter } from './dijkstra-router.js';

test('HealthVitalityDijkstraRouter finds optimal weighted path over longer hop count', () => {
  const r = new HealthVitalityDijkstraRouter();
  // A->B direct weight 10, but A->C->B via 2+1 = 3 (fewer hops but also lower weight)
  // Actually let's make the 2-hop path strictly better weight-wise
  r.addEdge('A', 'B', 10);
  r.addEdge('A', 'C', 2);
  r.addEdge('C', 'B', 1);
  const res = r.findShortestPath('A', 'B');
  // Shortest distance is 3 (A->C->B), not 10 (A->B)
  assert.equal(res.distance, 3);
  // Path reconstruction should be ['A', 'C', 'B']
  assert.deepEqual(res.path, ['A', 'C', 'B']);
});

test('HealthVitalityDijkstraRouter returns Infinity for unreachable targets', () => {
  const r = new HealthVitalityDijkstraRouter();
  r.addEdge('X', 'Y', 4);
  // Node Z was ensured but no edges connect to it
  r.ensureNode('Z');
  const unreachable = r.findShortestPath('X', 'Z');
  assert.equal(unreachable.distance, Infinity);
  assert.deepEqual(unreachable.path, []);
});

test('HealthVitalityDijkstraRouter rejects negative weights', () => {
  const r = new HealthVitalityDijkstraRouter();
  assert.throws(
    () => r.addEdge('X', 'Z', -1),
    /non-negative/
  );
});

test('HealthVitalityDijkstraRouter finds shortest path with multiple routes', () => {
  const r = new HealthVitalityDijkstraRouter();
  // Routes from A to E:
  // A->B->E: 4+2 = 6 (2 hops)
  // A->C->D->E: 1+3+1 = 5 (3 hops, but shorter weight)
  // A->C->E: 1+10 = 11 (2 hops, longer weight)
  r.addEdge('A', 'B', 4);
  r.addEdge('B', 'E', 2);
  r.addEdge('A', 'C', 1);
  r.addEdge('C', 'D', 3);
  r.addEdge('D', 'E', 1);
  r.addEdge('C', 'E', 10);

  const res = r.findShortestPath('A', 'E');
  assert.equal(res.distance, 5);
  assert.deepEqual(res.path, ['A', 'C', 'D', 'E']);
});

test('HealthVitalityDijkstraRouter getStepTrace provides step-by-step frontier expansion', () => {
  const r = new HealthVitalityDijkstraRouter();
  r.addEdge('A', 'B', 3);
  r.addEdge('A', 'C', 1);
  r.addEdge('C', 'B', 1);
  const trace = r.getStepTrace('A');

  // Should have steps tracing the algorithm
  assert.ok(trace.steps.length > 0, 'Step trace should have at least one step');
  // First step should start at the source node
  assert.equal(trace.steps[0].active, 'A');
  assert.equal(trace.steps[0].distance, 0);

  // Last step should visit all reachable nodes
  const lastStep = trace.steps[trace.steps.length - 1];
  // visited is stored as Array.from(visited) -> an array
  const visited = lastStep.visited;
  assert.ok(visited.includes('A'), 'A should be visited');
  assert.ok(visited.includes('B'), 'B should be visited');
  assert.ok(visited.includes('C'), 'C should be visited');
});

test('HealthVitalityDijkstraRouter path reconstruction round-trip', () => {
  const r = new HealthVitalityDijkstraRouter();
  r.addEdge('A', 'B', 2);
  r.addEdge('B', 'C', 3);
  r.addEdge('A', 'C', 10);
  const sp = r.findShortestPath('A', 'C');

  // Path should be ['A', 'B', 'C'] with distance 5
  assert.equal(sp.distance, 5);
  assert.deepEqual(sp.path, ['A', 'B', 'C']);
});

test('HealthVitalityDijkstraRouter handles single node graph', () => {
  const r = new HealthVitalityDijkstraRouter();
  r.addEdge('A', 'A', 0); // self-loop with weight 0
  const sp = r.findShortestPath('A', 'A');
  assert.equal(sp.distance, 0);
  assert.deepEqual(sp.path, ['A']);
});

test('HealthVitalityDijkstraRouter getStepTrace with nonexistent start returns empty steps', () => {
  const r = new HealthVitalityDijkstraRouter();
  // Start node not in graph at all
  const trace = r.getStepTrace('Q');
  assert.ok(trace.steps.length === 0, 'getStepTrace from nonexistent node should have no steps');
  // dist Map is empty when no nodes have been added, so get returns undefined
  assert.ok(trace.dist.get('Q') === undefined, 'getStepTrace from nonexistent node returns undefined distance');
});

test('HealthVitalityDijkstraRouter getStepTrace with isolated start node (no outgoing edges)', () => {
  const r = new HealthVitalityDijkstraRouter();
  r.ensureNode('X');
  // Node X exists but has no outgoing edges
  const trace = r.getStepTrace('X');
  // Algorithm still visits the start node as step 1
  assert.equal(trace.steps.length, 1, 'getStepTrace from isolated node should have one step (the start)');
  assert.equal(trace.steps[0].active, 'X');
  assert.equal(trace.steps[0].distance, 0);
  assert.equal(trace.dist.get('X'), 0);
  // Node Y was never added to the adjacency map, so it has no entry in dist
  assert.ok(trace.dist.get('Y') === undefined, 'Node Y not in graph has undefined distance');
});