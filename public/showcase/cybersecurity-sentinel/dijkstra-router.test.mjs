import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelDijkstraRouter } from './dijkstra-router.js';

test('CybersecuritySentinelDijkstraRouter picks lower-weight multi-hop path over direct heavy edge', () => {
  const r = new CybersecuritySentinelDijkstraRouter();
  r.addEdge('A', 'B', 10);
  r.addEdge('A', 'C', 2);
  r.addEdge('C', 'D', 3);
  r.addEdge('D', 'B', 1);
  const res = r.findShortestPath('A', 'B');
  assert.equal(res.distance, 6);
  assert.deepEqual(res.path, ['A', 'C', 'D', 'B']);
});

test('CybersecuritySentinelDijkstraRouter returns Infinity for unreachable targets and rejects negative weights', () => {
  const r = new CybersecuritySentinelDijkstraRouter();
  r.addEdge('X', 'Y', 4);
  r.ensureNode('Z');
  const unreachable = r.findShortestPath('X', 'Z');
  assert.equal(unreachable.distance, Infinity);
  assert.deepEqual(unreachable.path, []);
  assert.throws(() => r.addEdge('X', 'Z', -1), /non-negative/);
});
