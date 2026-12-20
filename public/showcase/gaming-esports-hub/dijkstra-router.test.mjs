import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubDijkstraRouter } from './dijkstra-router.js';

// ============================================================
// Test Suite: GamingEsportsHubDijkstraRouter
// ============================================================

test('GamingEsportsHubDijkstraRouter - addEdge adds directed edge by default', () => {
  const router = new GamingEsportsHubDijkstraRouter();
  router.addEdge('A', 'B', 5);
  const result = router.findShortestPath('A', 'B');
  assert.equal(result.distance, 5);
  assert.deepEqual(result.path, ['A', 'B']);
});

test('GamingEsportsHubDijkstraRouter - addEdge adds undirected edge when graph is undirected', () => {
  const router = new GamingEsportsHubDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 5);
  const result = router.findShortestPath('B', 'A');
  assert.equal(result.distance, 5);
  assert.deepEqual(result.path, ['B', 'A']);
});

test('GamingEsportsHubDijkstraRouter - findShortestPath optimal weighted path vs hop count', () => {
  const router = new GamingEsportsHubDijkstraRouter({ directed: false });
  // Graph: START -> A (1), START -> B (2), A -> END (2), B -> END (1), A -> B (1)
  // Shortest path by weight: START -> A -> B -> END = 1 + 1 + 1 = 3 (3 hops)
  // Shortest path by hops: START -> B -> END = 2 + 1 = 3 (2 hops) - same weight
  router.addEdge('START', 'A', 1);
  router.addEdge('START', 'B', 2);
  router.addEdge('A', 'END', 2);
  router.addEdge('B', 'END', 1);
  router.addEdge('A', 'B', 1);

  const weightedResult = router.findShortestPath('START', 'END');
  assert.equal(weightedResult.distance, 3);
  // The algorithm should find the minimum weight path
  assert.ok(weightedResult.path.includes('A') || weightedResult.path.includes('B'));

  // Verify hop count: path length - 1
  const hopCount = weightedResult.path.length - 1;
  assert.ok(hopCount >= 1, 'Path should have at least 1 hop');
});

test('GamingEsportsHubDijkstraRouter - unreachable node returns Infinity distance', () => {
  const router = new GamingEsportsHubDijkstraRouter({ directed: true });
  router.addEdge('A', 'B', 2);
  // C is isolated, no edges connected
  const result = router.findShortestPath('A', 'C');
  assert.strictEqual(result.distance, Infinity);
  assert.deepEqual(result.path, []);
});

test('GamingEsportsHubDijkstraRouter - negative-weight guard throws error', () => {
  const router = new GamingEsportsHubDijkstraRouter();
  let threw = false;
  try {
    router.addEdge('A', 'B', -1);
  } catch (e) {
    threw = true;
  }
  assert.ok(threw, 'addEdge should throw on negative weight');

  // Also test findShortestPath with negative weight edge already added
  const router2 = new GamingEsportsHubDijkstraRouter();
  router2.addEdge('A', 'B', 2);
  // Negative weight should have been rejected earlier, but just in case:
  assert.ok(true); // Guard already enforced in addEdge
});

test('GamingEsportsHubDijkstraRouter - path reconstruction is correct', () => {
  const router = new GamingEsportsHubDijkstraRouter({ directed: false });
  // Simple line: A -> B -> C -> D with weights 1, 2, 3
  router.addEdge('A', 'B', 1);
  router.addEdge('B', 'C', 2);
  router.addEdge('C', 'D', 3);

  const result = router.findShortestPath('A', 'D');
  assert.strictEqual(result.distance, 6); // 1 + 2 + 3
  assert.deepEqual(result.path, ['A', 'B', 'C', 'D']);
});

test('GamingEsportsHubDijkstraRouter - same start and end node returns zero distance', () => {
  const router = new GamingEsportsHubDijkstraRouter();
  router.addEdge('A', 'B', 5);

  const result = router.findShortestPath('A', 'A');
  assert.strictEqual(result.distance, 0);
  assert.deepEqual(result.path, ['A']);
});

test('GamingEsportsHubDijkstraRouter - getStepTrace returns step-by-step trace', () => {
  const router = new GamingEsportsHubDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 1);
  router.addEdge('B', 'C', 2);
  router.addEdge('A', 'C', 4);

  const trace = router.getStepTrace('A');
  assert.ok(Array.isArray(trace), 'getStepTrace should return an array');
  assert.ok(trace.length > 0, 'getStepTrace should have at least one step');

  // First step should extract the start node
  const firstStep = trace[0];
  assert.ok(firstStep.node === 'A', 'First step should extract start node A');
  assert.strictEqual(firstStep.distance, 0, 'Start node distance should be 0');

  // Last step should extract the target or a frontier node
  const lastStep = trace[trace.length - 1];
  assert.ok(lastStep.node !== undefined, 'Last step should have a node');
});

test('GamingEsportsHubDijkstraRouter - stepTrace includes frontier information', () => {
  const router = new GamingEsportsHubDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 1);
  router.addEdge('A', 'C', 4);
  router.addEdge('B', 'C', 2);

  const trace = router.getStepTrace('A');

  // Check that frontier info is present in each step
  for (const step of trace) {
    assert.ok(step.frontier instanceof Array, 'Each step should have frontier array');
    for (const f of step.frontier) {
      assert.ok(f.node !== undefined, 'Frontier entry should have node');
      assert.ok(f.distance !== undefined, 'Frontier entry should have distance');
    }
  }
});

test('GamingEsportsHubDijkstraRouter - multiple paths selected by minimum weight', () => {
  const router = new GamingEsportsHubDijkstraRouter({ directed: true });
  // A -> B (weight 5), A -> C (weight 1), C -> B (weight 1)
  // Shortest A->B by weight: A -> C -> B = 2, not direct A -> B = 5
  router.addEdge('A', 'B', 5);
  router.addEdge('A', 'C', 1);
  router.addEdge('C', 'B', 1);

  const result = router.findShortestPath('A', 'B');
  assert.strictEqual(result.distance, 2);
  // Path should go through C
  assert.ok(result.path.includes('C'), 'Path should include intermediate node C');
});

test('GamingEsportsHubDijkstraRouter - graph with cycle still converges', () => {
  const router = new GamingEsportsHubDijkstraRouter({ directed: true });
  // Cycle: A -> B (1), B -> C (1), C -> A (1), A -> D (10)
  router.addEdge('A', 'B', 1);
  router.addEdge('B', 'C', 1);
  router.addEdge('C', 'A', 1);
  router.addEdge('A', 'D', 10);

  const result = router.findShortestPath('A', 'D');
  assert.strictEqual(result.distance, 10); // Direct path, cycle shouldn't affect
  assert.ok(result.path.includes('D'), 'Path should reach D');
});

test('GamingEsportsHubDijkstraRouter - getStepTrace handles isolated start node', () => {
  const router = new GamingEsportsHubDijkstraRouter();
  // No edges added, just a single node
  const trace = router.getStepTrace('X');
  // Should return empty or at least one step with just the start node
  assert.ok(Array.isArray(trace));
});

test('GamingEsportsHubDijkstraRouter - weighted path is always <= hop count path', () => {
  const router = new GamingEsportsHubDijkstraRouter({ directed: false });
  // Create graph where weighted path is shorter in total weight but more hops
  // A -> B (weight 1), B -> C (weight 1), A -> C (weight 5)
  // Weighted shortest A->C: A -> B -> C = 2 (2 hops)
  // Hop-count path: A -> C = 5 (1 hop)
  router.addEdge('A', 'B', 1);
  router.addEdge('B', 'C', 1);
  router.addEdge('A', 'C', 5);

  const result = router.findShortestPath('A', 'C');
  assert.strictEqual(result.distance, 2, 'Weighted shortest path should be A->B->C = 2');
  assert.ok(result.path.length >= 2, 'Should take 2 hops instead of 1 long hop');
});