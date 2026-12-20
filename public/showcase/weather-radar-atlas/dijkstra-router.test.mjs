import test from 'node:test';
import assert from 'node:assert/strict';
import { WeatherRadarAtlasDijkstraRouter } from './dijkstra-router.js';

// ──────────────────────────────────────────────
// Graph setup helpers
// ──────────────────────────────────────────────

const createRouter = () => new WeatherRadarAtlasDijkstraRouter();

// ──────────────────────────────────────────────
// Test data: a weighted directed graph
// A → B (weight 4), A → C (weight 2),
// C → B (weight 1), B → D (weight 3),
// C → D (weight 5)
// Shortest A→D: A→C→B→D = 2+1+3 = 6 (vs A→B→D = 4+3 = 7, A→C→D = 2+5 = 7)
// ──────────────────────────────────────────────
const setupDirectedGraph = (router) => {
  router.addEdge('A', 'B', 4);
  router.addEdge('A', 'C', 2);
  router.addEdge('C', 'B', 1);
  router.addEdge('B', 'D', 3);
  router.addEdge('C', 'D', 5);
};

// ──────────────────────────────────────────────
// 1. Optimal weighted paths vs hop count
// ──────────────────────────────────────────────
test('WeatherRadarAtlasDijkstraRouter - finds shortest path by total weight, not hop count', () => {
  const router = createRouter();
  setupDirectedGraph(router);

  const result = router.findShortestPath('A', 'D');
  // A→C→B→D = 2+1+3 = 6, which is shorter than 2 hops A→B→D = 7 or A→C→D = 7
  assert.strictEqual(result.distance, 6, `Expected distance 6, got ${result.distance}`);
  assert.deepStrictEqual(result.path, ['A', 'C', 'B', 'D'], `Expected path A→C→B→D, got ${JSON.stringify(result.path)}`);
});

// ──────────────────────────────────────────────
// 2. Unreachable node Infinity handling
// ──────────────────────────────────────────────
test('WeatherRadarAtlasDijkstraRouter - returns Infinity distance for unreachable target', () => {
  const router = createRouter();
  // Only add A→B, no path to D
  router.addEdge('A', 'B', 2);

  const result = router.findShortestPath('A', 'D');
  assert.strictEqual(result.distance, Infinity, `Expected Infinity for unreachable, got ${result.distance}`);
  assert.strictEqual(result.path.length, 0, `Expected empty path for unreachable, got ${JSON.stringify(result.path)}`);
});

// ──────────────────────────────────────────────
// 3. Negative-weight guard
// ──────────────────────────────────────────────
test('WeatherRadarAtlasDijkstraRouter - throws on negative weight', () => {
  const router = createRouter();
  assert.throws(
    () => router.addEdge('A', 'B', -1),
    Error,
    'Negative weight not allowed'
  );
});

test('WeatherRadarAtlasDijkstraRouter - throws on negative weight via findShortestPath', () => {
  const router = createRouter();
  router.addEdge('A', 'B', 1);
  // Note: addEdge already guards against negative weights, but we test the guard is in place
  const ok = !(() => {
    try { router.addEdge('A', 'B', -1); return true; } catch (e) { return false; }
  })();
  assert.strictEqual(ok, true, 'Negative weight should be rejected by addEdge');
});

// ──────────────────────────────────────────────
// 4. Path reconstruction
// ──────────────────────────────────────────────
test('WeatherRadarAtlasDijkstraRouter - reconstructs correct path from start to target', () => {
  const router = createRouter();
  setupDirectedGraph(router);

  const result = router.findShortestPath('A', 'D');
  assert.deepStrictEqual(result.path, ['A', 'C', 'B', 'D']);
});

test('WeatherRadarAtlasDijkstraRouter - start and target are the same node', () => {
  const router = createRouter();
  router.addEdge('A', 'B', 3);

  const result = router.findShortestPath('A', 'A');
  assert.strictEqual(result.distance, 0, `Expected distance 0 for same-node path, got ${result.distance}`);
  assert.deepStrictEqual(result.path, ['A'], `Expected path [A], got ${JSON.stringify(result.path)}`);
});

test('WeatherRadarAtlasDijkstraRouter - path reconstruction with single intermediate node', () => {
  const router = createRouter();
  router.addEdge('A', 'B', 2);
  router.addEdge('B', 'C', 3);

  const result = router.findShortestPath('A', 'C');
  assert.strictEqual(result.distance, 5, `Expected distance 5, got ${result.distance}`);
  assert.deepStrictEqual(result.path, ['A', 'B', 'C']);
});

test('WeatherRadarAtlasDijkstraRouter - getStepTrace produces correct steps', () => {
  const router = createRouter();
  setupDirectedGraph(router);

  const trace = router.getStepTrace('A');

  // Trace should have steps
  assert.ok(trace.length > 0, 'Trace should have at least one step');

  // First step should start at source
  const first = trace[0];
  assert.strictEqual(first.current, 'A', 'First step current should be start node A');

  // Last step should be finished
  const last = trace[trace.length - 1];
  assert.strictEqual(last.finished, true, 'Last step should be finished');

  // All steps should have required fields
  for (let i = 0; i < trace.length; i += 1) {
    const step = trace[i];
    assert.ok(step.visited instanceof Set, `Step ${i} visited should be a Set`);
    assert.ok(step.frontier instanceof Set, `Step ${i} frontier should be a Set`);
    assert.ok(step.distances instanceof Map, `Step ${i} distances should be a Map`);
    assert.ok(step.current === null || typeof step.current === 'string', `Step ${i} current should be string or null`);
    assert.ok(typeof step.finished === 'boolean', `Step ${i} finished should be boolean`);
  }
});

test('WeatherRadarAtlasDijkstraRouter - step trace visits nodes in weighted-optimal order', () => {
  const router = createRouter();
  setupDirectedGraph(router);

  const trace = router.getStepTrace('A');

  // Extract the order nodes are first visited (dequeued finalized)
  const visitedOrder = [];
  for (const step of trace) {
    if (step.current && !visitedOrder.includes(step.current)) {
      visitedOrder.push(step.current);
    }
  }

  // A should be first, then C (weight 2) before B (weight 4), then B before D
  assert.strictEqual(visitedOrder[0], 'A', 'First visited should be start node A');
  // C should be visited before B because A→C has weight 2 < A→B weight 4
  const cIdx = visitedOrder.indexOf('C');
  const bIdx = visitedOrder.indexOf('B');
  assert.ok(cIdx < bIdx, `C (via weight 2) should be visited before B (via weight 4); order: ${JSON.stringify(visitedOrder)}`);
});

// ──────────────────────────────────────────────
// 5. Undirected graph support
// ──────────────────────────────────────────────
test('WeatherRadarAtlasDijkstraRouter - undirected graph adds edges both ways', () => {
  const router = new WeatherRadarAtlasDijkstraRouter({ undirected: true });
  router.addEdge('X', 'Y', 7);

  const result = router.findShortestPath('X', 'Y');
  assert.strictEqual(result.distance, 7);
  assert.deepStrictEqual(result.path, ['X', 'Y']);
});

test('WeatherRadarAtlasDijkstraRouter - undirected graph shortest path', () => {
  const router = new WeatherRadarAtlasDijkstraRouter({ undirected: true });
  router.addEdge('P', 'Q', 4);
  router.addEdge('Q', 'R', 2);
  router.addEdge('P', 'R', 10); // longer direct path

  const result = router.findShortestPath('P', 'R');
  assert.strictEqual(result.distance, 6, `Expected distance 6 (P→Q→R), got ${result.distance}`);
  assert.deepStrictEqual(result.path, ['P', 'Q', 'R']);
});

// ──────────────────────────────────────────────
// 6. Node with no outgoing edges
// ──────────────────────────────────────────────
test('WeatherRadarAtlasDijkstraRouter - handles sink node (no outgoing edges)', () => {
  const router = createRouter();
  router.addEdge('A', 'B', 2);
  router.addEdge('B', 'C', 3);

  const result = router.findShortestPath('A', 'C');
  assert.strictEqual(result.distance, 5);
  assert.deepStrictEqual(result.path, ['A', 'B', 'C']);
});

// ──────────────────────────────────────────────
// 7. Multiple shortest paths (tie-breaking)
// ──────────────────────────────────────────────
test('WeatherRadarAtlasDijkstraRouter - returns one of multiple equal-weight shortest paths', () => {
  const router = createRouter();
  router.addEdge('A', 'B', 3);
  router.addEdge('A', 'C', 3);
  router.addEdge('B', 'D', 2);
  router.addEdge('C', 'D', 2);

  const result = router.findShortestPath('A', 'D');
  assert.strictEqual(result.distance, 5);
  // Path should be valid (either A→B→D or A→C→D)
  assert.ok(result.path.length >= 2, 'Path should have at least 2 nodes');
  const validPaths = ['A,B,D', 'A,C,D'];
  const pathStr = result.path.join(',');
  assert.ok(validPaths.includes(pathStr), `Path ${pathStr} should be one of the valid shortest paths`);
});