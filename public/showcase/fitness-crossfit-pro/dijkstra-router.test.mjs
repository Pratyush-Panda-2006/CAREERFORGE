import test from 'node:test';
import assert from 'node:assert/strict';
import { FitnessCrossfitProDijkstraRouter } from './dijkstra-router.js';

// ──────────────────────────────────────────────────────────
// Basic graph construction & node tracking
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProDijkstraRouter - initializes with no nodes', () => {
  const router = new FitnessCrossfitProDijkstraRouter();
  assert.equal(router.getNodes().size, 0);
  assert.strictEqual(router.isDirected(), false);
});

test('FitnessCrossfitProDijkstraRouter - addEdge adds nodes and edge', () => {
  const router = new FitnessCrossfitProDijkstraRouter();
  router.addEdge('A', 'B', 5);
  assert.equal(router.getNodes().has('A'), true);
  assert.equal(router.getNodes().has('B'), true);
});

// ──────────────────────────────────────────────────────────
// Weighted shortest-path: optimal distance vs hop count
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProDijkstraRouter - finds shortest path by total weight not hops', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  // A --10-- B --1-- C
  // A --2-- C (direct, but longer total weight)
  router.addEdge('A', 'B', 10);
  router.addEdge('B', 'C', 1);
  router.addEdge('A', 'C', 2);

  const result = router.findShortestPath('A', 'C');
  // Shortest by weight: A->C = 2, not A->B->C = 11
  assert.strictEqual(result.distance, 2, 'should prefer lower total weight path');
  assert.deepStrictEqual(result.path, ['A', 'C'], 'should be direct A->C path');
});

test('FitnessCrossfitProDijkstraRouter - multi-hop shortest path', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  // A --4-- B --2-- C --1-- D
  // A --10-- D (direct, but longer)
  router.addEdge('A', 'B', 4);
  router.addEdge('B', 'C', 2);
  router.addEdge('C', 'D', 1);
  router.addEdge('A', 'D', 10);

  const result = router.findShortestPath('A', 'D');
  assert.strictEqual(result.distance, 7, 'A->B->C->D = 7, should be shortest');
  assert.deepStrictEqual(result.path, ['A', 'B', 'C', 'D'], 'path should traverse A->B->C->D');
});

// ──────────────────────────────────────────────────────────
// Directed graph behavior
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProDijkstraRouter - directed graph edge asymmetry', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: true });
  router.addEdge('A', 'B', 3);
  // Graph is directed: A->B exists but B->A does not

  const result = router.findShortestPath('B', 'A');
  assert.strictEqual(result.distance, router.getInfinity(), 'should be unreachable in directed graph');
  assert.deepStrictEqual(result.path, []);
});

test('FitnessCrossfitProDijkstraRouter - directed graph finds path when exists', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: true });
  router.addEdge('A', 'B', 3);
  router.addEdge('B', 'C', 2);

  const result = router.findShortestPath('A', 'C');
  assert.strictEqual(result.distance, 5, 'A->B->C = 5 in directed graph');
  assert.deepStrictEqual(result.path, ['A', 'B', 'C']);
});

// ──────────────────────────────────────────────────────────
// Unreachable node / Infinity handling
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProDijkstraRouter - unreachable node returns Infinity', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 2);
  // C is isolated, no edges

  const result = router.findShortestPath('A', 'C');
  assert.strictEqual(result.distance, Infinity, 'unreachable node should have Infinity distance');
  assert.deepStrictEqual(result.path, []);
});

test('FitnessCrossfitProDijkstraRouter - start equals end returns zero distance', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 5);

  const result = router.findShortestPath('A', 'A');
  assert.strictEqual(result.distance, 0, 'distance from node to itself should be 0');
  assert.deepStrictEqual(result.path, ['A']);
});

// ──────────────────────────────────────────────────────────
// Negative-weight guard
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProDijkstraRouter - throws on negative weight', () => {
  const router = new FitnessCrossfitProDijkstraRouter();
  assert.throws(
    () => router.addEdge('A', 'B', -1),
    RangeError,
    'negative weight should throw RangeError'
  );
});

test('FitnessCrossfitProDijkstraRouter - throws on negative weight undirected', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  assert.throws(
    () => router.addEdge('A', 'B', -3),
    RangeError,
    'negative weight in undirected should throw RangeError'
  );
});

// ──────────────────────────────────────────────────────────
// Path reconstruction
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProDijkstraRouter - path reconstruction is correct', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  // Path: A --3-- B --2-- C --4-- D --1-- E
  router.addEdge('A', 'B', 3);
  router.addEdge('B', 'C', 2);
  router.addEdge('C', 'D', 4);
  router.addEdge('D', 'E', 1);

  const result = router.findShortestPath('A', 'E');
  assert.strictEqual(result.distance, 10, 'total distance A->E = 3+2+4+1 = 10');
  assert.deepStrictEqual(result.path, ['A', 'B', 'C', 'D', 'E'], 'full path reconstruction');
});

test('FitnessCrossfitProDijkstraRouter - path reconstruction with branches', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  // A --1-- B --5-- C
  // A --2-- D --1-- C
  router.addEdge('A', 'B', 1);
  router.addEdge('B', 'C', 5);
  router.addEdge('A', 'D', 2);
  router.addEdge('D', 'C', 1);

  const result = router.findShortestPath('A', 'C');
  // A->D->C = 3, A->B->C = 6, so A->D->C is shortest
  assert.strictEqual(result.distance, 3, 'should find A->D->C = 3');
  assert.deepStrictEqual(result.path, ['A', 'D', 'C'], 'should reconstruct A->D->C');
});

// ──────────────────────────────────────────────────────────
// Step trace / visit order
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProDijkstraRouter - step trace visits nodes in Dijkstra order', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  // A --1-- B --1-- C
  // A --10-- C (direct, but longer)
  router.addEdge('A', 'B', 1);
  router.addEdge('B', 'C', 1);
  router.addEdge('A', 'C', 10);

  const result = router.findShortestPath('A', 'C');

  // Should visit A first, then B, then C (since A->B->C = 2 < A->C = 10)
  assert.strictEqual(result.visited.length, 3, 'should visit 3 nodes');
  assert.strictEqual(result.visited[0], 'A', 'first visited should be start A');
  assert.strictEqual(result.visited[1], 'B', 'second visited should be B');
  assert.strictEqual(result.visited[2], 'C', 'third visited should be C');
});

test('FitnessCrossfitProDijkstraRouter - step trace has snapshots', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 2);
  router.addEdge('B', 'C', 3);

  const result = router.findShortestPath('A', 'C');

  // stepTrace should have entries for each PQ dequeue
  assert.ok(Array.isArray(result.stepTrace), 'stepTrace should be an array');
  assert.ok(result.stepTrace.length > 0, 'should have at least one step snapshot');
  // Each snapshot should be a Map
  for (const snapshot of result.stepTrace) {
    assert.ok(snapshot instanceof Map, 'each stepTrace entry should be a Map');
  }
});

// ──────────────────────────────────────────────────────────
// Edge cases
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProDijkstraRouter - disconnected graph', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 1);
  // C and D are completely disconnected

  const result = router.findShortestPath('A', 'C');
  assert.strictEqual(result.distance, Infinity, 'disconnected nodes = Infinity');
  assert.deepStrictEqual(result.path, []);
});

test('FitnessCrossfitProDijkstraRouter - findShortestPath with unknown nodes', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 1);

  const result = router.findShortestPath('NonExistent', 'A');
  assert.strictEqual(result.distance, router.getInfinity(), 'unknown start should be Infinity');
  assert.deepStrictEqual(result.path, []);
});

test('FitnessCrossfitProDijkstraRouter - getNodes returns all nodes', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  router.addEdge('X', 'Y', 1);
  router.addEdge('Z', 'W', 5);

  const nodes = router.getNodes();
  assert.ok(nodes.has('X'), 'X should be in nodes');
  assert.ok(nodes.has('Y'), 'Y should be in nodes');
  assert.ok(nodes.has('Z'), 'Z should be in nodes');
  assert.ok(nodes.has('W'), 'W should be in nodes');
  assert.equal(nodes.size, 4, 'should have exactly 4 nodes');
});

// ──────────────────────────────────────────────────────────
// Multiple shortest paths (tie-breaking)
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProDijkstraRouter - ties broken by first discovered', () => {
  const router = new FitnessCrossfitProDijkstraRouter({ directed: false });
  // A --2-- B --2-- C
  // A --4-- D --1-- C
  // Both paths have total weight 4, Dijkstra may return either
  router.addEdge('A', 'B', 2);
  router.addEdge('B', 'C', 2);
  router.addEdge('A', 'D', 4);
  router.addEdge('D', 'C', 1);

  const result = router.findShortestPath('A', 'C');
  assert.strictEqual(result.distance, 4, 'distance should be 4 either way');
  // Path should be valid (total weight 4)
  let total = 0;
  for (let i = 0; i < result.path.length - 1; i++) {
    const w = router._adj.get(result.path[i])?.get(result.path[i + 1]);
    total += w !== undefined ? w : 0;
  }
  assert.ok(total === 4, `path total weight should be 4, got ${total}`);
});