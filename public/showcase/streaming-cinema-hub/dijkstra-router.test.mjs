import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { StreamingCinemaHubDijkstraRouter } from './dijkstra-router.js';

describe('StreamingCinemaHubDijkstraRouter', () => {
  // --- Helper: build a small weighted graph ---
  // Graph: A -> B (4), A -> C (2), C -> B (1), B -> D (3), C -> D (5)
  //        A -> D (10)
  function buildSampleGraph() {
    const g = new StreamingCinemaHubDijkstraRouter();
    g.addEdge('A', 'B', 4);
    g.addEdge('A', 'C', 2);
    g.addEdge('C', 'B', 1);
    g.addEdge('B', 'D', 3);
    g.addEdge('C', 'D', 5);
    g.addEdge('A', 'D', 10);
    return g;
  }

  // --- Helper: build a disconnected graph ---
  function buildDisconnectedGraph() {
    const g = new StreamingCinemaHubDijkstraRouter();
    g.addEdge('A', 'B', 3);
    return g;
  }

  describe('addEdge and addNode', () => {
    it('adds a directed edge with positive weight', () => {
      const g = new StreamingCinemaHubDijkstraRouter();
      g.addEdge('A', 'B', 7);
      const adj = g.getAdjacency();
      assert.ok(adj.has('A'), 'A should be in adjacency');
      assert.ok(adj.get('A').has('B'), 'B should be neighbor of A');
      assert.equal(adj.get('A').get('B'), 7, 'Weight should be 7');
    });

    it('registers isolated nodes with addNode', () => {
      const g = new StreamingCinemaHubDijkstraRouter();
      g.addNode('ISO');
      assert.ok(g.getNodes().has('ISO'), 'ISO should be in nodes');
      const result = g.findShortestPath('ISO', 'ISO');
      assert.equal(result.distance, 0);
      assert.deepEqual(result.path, ['ISO']);
    });

    it('throws RangeError for non-positive or non-finite weight', () => {
      const g = new StreamingCinemaHubDijkstraRouter();
      assert.throws(
        () => g.addEdge('A', 'B', 0),
        RangeError,
        'weight must be positive',
      );
      assert.throws(
        () => g.addEdge('A', 'B', -3),
        RangeError,
        'weight must be positive',
      );
      assert.throws(
        () => g.addEdge('A', 'B', Infinity),
        RangeError,
        'weight must be finite',
      );
      assert.throws(
        () => g.addEdge('A', 'B', NaN),
        RangeError,
        'weight must be finite',
      );
    });

    it('supports undirected graph mode', () => {
      const g = new StreamingCinemaHubDijkstraRouter({ undirected: true });
      g.addEdge('A', 'B', 4);
      const adj = g.getAdjacency();
      assert.ok(adj.get('A').has('B'), 'A->B should exist');
      assert.ok(adj.get('B').has('A'), 'B->A should exist (undirected)');
      assert.equal(adj.get('A').get('B'), 4, 'Weight should be 4');

      const reverse = g.findShortestPath('B', 'A');
      assert.equal(reverse.distance, 4);
      assert.deepEqual(reverse.path, ['B', 'A']);
    });
  });

  describe('findShortestPath', () => {
    it('finds optimal multi-hop weighted path over direct heavy edge', () => {
      const g = buildSampleGraph();
      const result = g.findShortestPath('A', 'D');
      // A->C->B->D = 2+1+3 = 6, A->D = 10, A->C->D = 2+5 = 7
      assert.equal(result.distance, 6, `Expected distance 6, got ${result.distance}`);
      assert.deepEqual(
        result.path,
        ['A', 'C', 'B', 'D'],
        `Expected [A,C,B,D], got ${JSON.stringify(result.path)}`,
      );
      assert.notEqual(result.distance, 10, 'Direct path A->D should not be chosen');
    });

    it('handles unreachable node with Infinity distance', () => {
      const g = buildDisconnectedGraph();
      const result = g.findShortestPath('A', 'C');
      assert.equal(
        result.distance,
        Infinity,
        `Expected Infinity for unreachable, got ${result.distance}`,
      );
      assert.deepEqual(
        result.path,
        [],
        'Path should be empty when unreachable',
      );
    });

    it('handles unreachable isolated node in graph', () => {
      const g = buildDisconnectedGraph();
      g.addNode('Z');
      const result = g.findShortestPath('A', 'Z');
      assert.equal(result.distance, Infinity);
      assert.deepEqual(result.path, []);
    });

    it('returns self path with distance 0 when start equals end', () => {
      const g = buildSampleGraph();
      const result = g.findShortestPath('A', 'A');
      assert.equal(result.distance, 0, 'Distance from node to itself should be 0');
      assert.deepEqual(
        result.path,
        ['A'],
        'Path should be [A] when start===end',
      );
    });

    it('guards against negative weights while keeping valid edges intact', () => {
      const g = new StreamingCinemaHubDijkstraRouter();
      g.addEdge('X', 'Y', 5);
      g.addEdge('X', 'Z', 20);
      assert.throws(() => g.addEdge('Y', 'Z', -2), RangeError);

      const result = g.findShortestPath('X', 'Z');
      assert.equal(result.distance, 20);
      assert.deepEqual(result.path, ['X', 'Z']);
    });
  });

  describe('getStepTrace', () => {
    it('produces step trace visiting nodes in priority order', () => {
      const g = buildSampleGraph();
      const trace = g.getStepTrace('A');
      assert.ok(Array.isArray(trace), 'trace should be an array');
      assert.ok(trace.length > 0, 'trace should have at least one step');

      // First settled node should be start
      assert.strictEqual(trace[0].node, 'A', 'first visited node should be start');
      assert.strictEqual(trace[0].relaxed, null);

      // Verify settlement order follows Dijkstra shortest distances: A(0), C(2), B(3), D(6)
      const settledOrder = trace
        .filter(step => step.relaxed === null)
        .map(step => step.node);
      assert.deepEqual(settledOrder, ['A', 'C', 'B', 'D']);
    });

    it('trace records final shortest distances for all reachable nodes', () => {
      const g = buildSampleGraph();
      const trace = g.getStepTrace('A');
      const last = trace[trace.length - 1];
      assert.ok(last, 'last step should exist');
      assert.equal(last.distance.get('A'), 0);
      assert.equal(last.distance.get('B'), 3);
      assert.equal(last.distance.get('C'), 2);
      assert.equal(last.distance.get('D'), 6);
    });

    it('handles isolated start node and unknown start node', () => {
      const g = new StreamingCinemaHubDijkstraRouter();
      assert.deepEqual(g.getStepTrace('missing'), []);

      g.addNode('lonely');
      const trace = g.getStepTrace('lonely');
      assert.ok(Array.isArray(trace), 'trace should be array for isolated node');
      assert.equal(trace.length, 1);
      assert.equal(trace[0].node, 'lonely');
      assert.equal(trace[0].distance.get('lonely'), 0);
    });
  });

  describe('path reconstruction', () => {
    it('reconstructs valid edges along shortest path', () => {
      const g = buildSampleGraph();
      const result = g.findShortestPath('A', 'D');
      assert.deepEqual(result.path, ['A', 'C', 'B', 'D']);

      for (let i = 1; i < result.path.length; i += 1) {
        const prev = result.path[i - 1];
        const curr = result.path[i];
        const edgeWeight = g.getAdjacency().get(prev)?.get(curr);
        assert.ok(edgeWeight !== undefined, `Edge ${prev}->${curr} should exist`);
      }
    });

    it('handles start=end path correctly', () => {
      const g = buildSampleGraph();
      const result = g.findShortestPath('B', 'B');
      assert.deepEqual(result.path, ['B']);
      assert.equal(result.distance, 0);
    });
  });
});
