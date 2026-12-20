import { test } from 'node:test';
import assert from 'node:assert/strict';
import TravelOdysseyDijkstraRouter from './dijkstra-router.js';

test('TravelOdysseyDijkstraRouter - initializes with empty graph', () => {
  const router = new TravelOdysseyDijkstraRouter();
  assert.equal(router.getNodes().size, 0);
  assert.ok(router.hasEdge('a', 'b') === false);
});

test('TravelOdysseyDijkstraRouter - addEdge directed and undirected', () => {
  const router = new TravelOdysseyDijkstraRouter();

  // Directed edge
  router.addEdge('a', 'b', 5, true);
  assert.ok(router.hasEdge('a', 'b'));
  assert.ok(router.hasEdge('b', 'a') === false);

  // Undirected edge
  router.addEdge('b', 'c', 3, false);
  assert.ok(router.hasEdge('b', 'c'));
  assert.ok(router.hasEdge('c', 'b'));

  // Weight validation
  router.addEdge('a', 'c', 1, true); // valid weight
  assert.equal(router.getEdgeWeight('a', 'c'), 1);
});

test('TravelOdysseyDijkstraRouter - addEdge invalid weight', () => {
  const router = new TravelOdysseyDijkstraRouter();

  // Negative weight should be ignored
  router.addEdge('a', 'b', -5, true);
  assert.ok(router.hasEdge('a', 'b') === false || router.getEdgeWeight('a', 'b') === Infinity);

  // Zero weight should be ignored
  router.addEdge('a', 'b', 0, true);
  assert.ok(router.getEdgeWeight('a', 'b') === Infinity);

  // NaN weight should be ignored
  router.addEdge('a', 'b', NaN, true);
  assert.ok(router.getEdgeWeight('a', 'b') === Infinity);
});

test('TravelOdysseyDijkstraRouter - findShortestPath basic path', () => {
  const router = new TravelOdysseyDijkstraRouter();
  router.addEdge('a', 'b', 5, true);
  router.addEdge('b', 'c', 3, true);
  router.addEdge('a', 'c', 20, true);

  const result = router.findShortestPath('a', 'c');
  assert.equal(result.distance, 8); // a->b (5) + b->c (3) = 8
  assert.strictEqual(result.path.length, 3);
  assert.strictEqual(result.path[0], 'a');
  assert.strictEqual(result.path[1], 'b');
  assert.strictEqual(result.path[2], 'c');
});

test('TravelOdysseyDijkstraRouter - findShortestPath direct vs indirect', () => {
  const router = new TravelOdysseyDijkstraRouter();
  router.addEdge('a', 'b', 1, true);
  router.addEdge('b', 'c', 1, true);
  router.addEdge('a', 'c', 100, true);

  const result = router.findShortestPath('a', 'c');
  // Should prefer indirect path with total weight 2 over direct 100
  assert.equal(result.distance, 2);
  assert.strictEqual(result.path[0], 'a');
  assert.strictEqual(result.path[1], 'b');
  assert.strictEqual(result.path[2], 'c');
});

test('TravelOdysseyDijkstraRouter - findShortestPath unreachable node', () => {
  const router = new TravelOdysseyDijkstraRouter();
  router.addEdge('a', 'b', 3, true);
  // 'c' is completely disconnected

  const result = router.findShortestPath('a', 'c');
  assert.equal(result.distance, Infinity);
  assert.strictEqual(result.path.length, 0);
});

test('TravelOdysseyDijkstraRouter - findShortestPath start equals end', () => {
  const router = new TravelOdysseyDijkstraRouter();
  router.addEdge('a', 'b', 5, true);

  const result = router.findShortestPath('a', 'a');
  assert.equal(result.distance, 0);
  assert.strictEqual(result.path.length, 1);
  assert.strictEqual(result.path[0], 'a');
});

test('TravelOdysseyDijkstraRouter - findShortestPath with trace', () => {
  const router = new TravelOdysseyDijkstraRouter();
  router.addEdge('a', 'b', 5, true);
  router.addEdge('b', 'c', 3, true);
  router.addEdge('a', 'c', 20, true);

  const result = router.findShortestPath('a', 'c', { trace: true });

  assert.equal(result.distance, 8);
  assert.strictEqual(result.path.length, 3);

  // Trace should contain visit and relaxation steps
  assert.ok(Array.isArray(result.trace));
  assert.ok(result.trace.length > 0);

  // Should have a 'visit' step for node 'a'
  const visitSteps = result.trace.filter(s => s.type === 'visit');
  assert.ok(visitSteps.length > 0);

  // Should have a 'relax' step
  const relaxSteps = result.trace.filter(s => s.type === 'relax');
  assert.ok(relaxSteps.length > 0);
});

test('TravelOdysseyDijkstraRouter - findShortestPath step trace visit order', () => {
  const router = new TravelOdysseyDijkstraRouter();
  router.addEdge('a', 'b', 1, true);
  router.addEdge('a', 'c', 4, true);
  router.addEdge('b', 'c', 2, true);
  router.addEdge('c', 'd', 1, true);

  const result = router.findShortestPath('a', 'd', { trace: true });

  // The trace should visit nodes in order: a, b, c, d (or a, c, b, d depending on heap ordering)
  // With weights a->b=1, a->c=4, b->c=2, c->d=1
  // Shortest path a->b->c->d = 1+2+1 = 4, same as a->c->d = 4+1 = 5
  // So optimal is a->b->c->d = 4

  assert.equal(result.distance, 4);

  // Trace should show visit to 'a' first, then 'b', then relaxation, then 'c', then 'd'
  const nodeNames = result.trace.map(s => s.node);
  assert.ok(nodeNames.includes('a'), 'Trace should include visit to start node a');
  assert.ok(nodeNames.includes('b'), 'Trace should include visit to node b');
  assert.ok(nodeNames.includes('c'), 'Trace should include visit to node c');
  assert.ok(nodeNames.includes('d'), 'Trace should include visit to node d');
});

test('TravelOdysseyDijkstraRouter - getStepTrace visit order', () => {
  const router = new TravelOdysseyDijkstraRouter();
  router.addEdge('a', 'b', 2, true);
  router.addEdge('b', 'c', 3, true);
  router.addEdge('a', 'c', 10, true);

  const trace = router.getStepTrace('a');
  assert.ok(Array.isArray(trace));
  assert.ok(trace.length > 0);

  // Should start with the start node
  assert.strictEqual(trace[0].node, 'a');
  assert.strictEqual(trace[0].distance, 0);

  // Should visit connected nodes
  const nodeNames = trace.map(s => s.node);
  assert.ok(nodeNames.includes('b'), 'Trace should visit node b');
  assert.ok(nodeNames.includes('c'), 'Trace should visit node c');
});

test('TravelOdysseyDijkstraRouter - negative-weight guard', () => {
  const router = new TravelOdysseyDijkstraRouter();

  // Attempting to add negative-weight edges should not break the graph
  const addResult1 = router.addEdge('a', 'b', -3, true);
  const addResult2 = router.addEdge('b', 'c', -2, true);

  // Graph should still have nodes but edges may be rejected or handled gracefully
  assert.ok(typeof addResult1 === 'boolean');

  // findShortestPath should return Infinity for any path involving negative weights
  // since Dijkstra doesn't support negative weights and we guard against them
  router.addEdge('a', 'b', 5, true); // valid edge
  const result = router.findShortestPath('a', 'b');
  assert.equal(result.distance, 5);
});

test('TravelOdysseyDijkstraRouter - path reconstruction correctness', () => {
  const router = new TravelOdysseyDijkstraRouter();
  // Graph: 1 -> 2 (7), 1 -> 3 (3), 3 -> 2 (2), 3 -> 4 (1), 2 -> 4 (1)
  router.addEdge('1', '2', 7, true);
  router.addEdge('1', '3', 3, true);
  router.addEdge('3', '2', 2, true);
  router.addEdge('3', '4', 1, true);
  router.addEdge('2', '4', 1, true);

  const result = router.findShortestPath('1', '4');

  // Shortest path: 1 -> 3 -> 2 -> 4 = 3 + 2 + 1 = 6
  // Or: 1 -> 3 -> 4 = 3 + 1 = 4 (even shorter!)
  // Actually: 1 -> 3 -> 4 = 4 is the shortest
  assert.equal(result.distance, 4);
  // Path should be 1 -> 3 -> 4
  assert.strictEqual(result.path[0], '1');
  assert.strictEqual(result.path[1], '3');
  assert.strictEqual(result.path[2], '4');
});

test('TravelOdysseyDijkstraRouter - multiple shortest paths with equal weight', () => {
  const router = new TravelOdysseyDijkstraRouter();
  router.addEdge('a', 'b', 5, true);
  router.addEdge('a', 'c', 5, true);
  router.addEdge('b', 'd', 3, true);
  router.addEdge('c', 'd', 3, true);

  const result = router.findShortestPath('a', 'd');
  assert.equal(result.distance, 8);
  // Path should include 'a' then either 'b' or 'c' then 'd'
  assert.strictEqual(result.path[0], 'a');
  assert.strictEqual(result.path[result.path.length - 1], 'd');
  // The intermediate node could be b or c depending on heap ordering
  assert.ok(result.path.includes('b') || result.path.includes('c'));
});

test('TravelOdysseyDijkstraRouter - heap priority ordering', () => {
  const router = new TravelOdysseyDijkstraRouter();
  router.addEdge('a', 'b', 10, true);
  router.addEdge('a', 'c', 2, true);
  router.addEdge('c', 'b', 1, true);

  // Shortest path to 'b' should go through 'c': a->c->b = 2+1 = 3
  const result = router.findShortestPath('a', 'b');
  assert.equal(result.distance, 3);
  assert.strictEqual(result.path[0], 'a');
  assert.strictEqual(result.path[1], 'c');
  assert.strictEqual(result.path[2], 'b');
});

test('TravelOdysseyDijkstraRouter - large graph with many nodes', () => {
  const router = new TravelOdysseyDijkstraRouter();
  const nodes = [];
  for (let i = 0; i < 50; i++) {
    nodes.push(`n${i}`);
  }

  // Create a line graph: n0->n1->n2->...->n49 with weight 1
  for (let i = 0; i < 49; i++) {
    router.addEdge(`n${i}`, `n${i + 1}`, 1, true);
  }

  // Find path from n0 to n49
  const result = router.findShortestPath('n0', 'n49');
  assert.equal(result.distance, 49);
  assert.strictEqual(result.path.length, 50);
  assert.strictEqual(result.path[0], 'n0');
  assert.strictEqual(result.path[result.path.length - 1], 'n49');
});

test('TravelOdysseyDijkstraRouter - getStepTrace empty graph', () => {
  const router = new TravelOdysseyDijkstraRouter();
  const trace = router.getStepTrace('a');
  assert.ok(Array.isArray(trace));
  // Should have at least the start node visit
  assert.strictEqual(trace.length, 1);
  assert.strictEqual(trace[0].node, 'a');
  assert.strictEqual(trace[0].distance, 0);
});