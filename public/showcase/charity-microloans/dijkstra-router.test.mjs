import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CharityMicroloansDijkstraRouter,
  MinPriorityQueue,
  PRESET_NETWORKS,
  formatCost
} from './dijkstra-router.js';

test('MinPriorityQueue pops entries in ascending priority with FIFO tie-breaking', () => {
  const pq = new MinPriorityQueue();
  assert.equal(pq.isEmpty(), true);
  assert.equal(pq.pop(), null);
  assert.equal(pq.peek(), null);

  pq.push('D', 10);
  pq.push('B', 2);
  pq.push('C', 5);
  pq.push('A', 2);
  pq.push('E', 0);

  assert.equal(pq.size, 5);
  assert.deepEqual(pq.peek(), { item: 'E', priority: 0 });
  assert.deepEqual(
    pq.toSortedArray().map((e) => e.item),
    ['E', 'B', 'A', 'C', 'D']
  );

  const popped = [];
  while (!pq.isEmpty()) {
    popped.push(pq.pop());
  }

  assert.deepEqual(popped, [
    { item: 'E', priority: 0 },
    { item: 'B', priority: 2 },
    { item: 'A', priority: 2 },
    { item: 'C', priority: 5 },
    { item: 'D', priority: 10 }
  ]);
  assert.equal(pq.size, 0);
});

test('MinPriorityQueue rejects NaN and non-numeric priorities', () => {
  const pq = new MinPriorityQueue();
  assert.throws(() => pq.push('X', Number.NaN), TypeError);
  assert.throws(() => pq.push('X', '3'), TypeError);
});

test('optimal weighted path beats fewer-hop expensive route', () => {
  const router = new CharityMicroloansDijkstraRouter({ directed: false });
  // 1-hop direct wire costs 30
  router.addEdge('NYC', 'KGL', 30);
  // 2-hop express costs 20
  router.addEdge('NYC', 'NBO', 12);
  router.addEdge('NBO', 'KGL', 8);
  // 4-hop low-FX corridor costs 11
  router.addEdge('NYC', 'LON', 2);
  router.addEdge('LON', 'ZRH', 3);
  router.addEdge('ZRH', 'CAI', 2.5);
  router.addEdge('CAI', 'KGL', 3.5);

  const shortest = router.findShortestPath('NYC', 'KGL');
  const minHop = router.findFewestHopsPath('NYC', 'KGL');

  assert.equal(shortest.reachable, true);
  assert.equal(shortest.found, true);
  assert.equal(shortest.distance, 11);
  assert.equal(shortest.hops, 4);
  assert.deepEqual(shortest.path, ['NYC', 'LON', 'ZRH', 'CAI', 'KGL']);
  assert.deepEqual(
    shortest.edges.map((e) => e.weight),
    [2, 3, 2.5, 3.5]
  );

  assert.equal(minHop.hops, 1);
  assert.equal(minHop.distance, 30);
  assert.ok(shortest.distance < minHop.distance);
  assert.ok(shortest.hops > minHop.hops);
});

test('unreachable node returns Infinity distance and empty path', () => {
  const router = new CharityMicroloansDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 4);
  router.addEdge('B', 'C', 2);
  // Disconnected component
  router.addEdge('X', 'Y', 1);
  // Isolated node
  router.addNode('ISO');

  const toDisconnected = router.findShortestPath('A', 'X');
  assert.equal(toDisconnected.reachable, false);
  assert.equal(toDisconnected.found, false);
  assert.equal(toDisconnected.distance, Infinity);
  assert.deepEqual(toDisconnected.path, []);
  assert.deepEqual(toDisconnected.edges, []);
  assert.equal(toDisconnected.distances.X, Infinity);
  assert.equal(toDisconnected.distances.Y, Infinity);
  assert.equal(toDisconnected.distances.ISO, Infinity);
  assert.equal(toDisconnected.distances.C, 6);

  const toMissing = router.findShortestPath('A', 'UNKNOWN');
  assert.equal(toMissing.reachable, false);
  assert.equal(toMissing.distance, Infinity);
  assert.deepEqual(toMissing.path, []);
});

test('negative-weight guard throws RangeError while allowing zero-weight edges', () => {
  const router = new CharityMicroloansDijkstraRouter({ directed: true });

  assert.throws(() => router.addEdge('A', 'B', -1), RangeError);
  assert.throws(() => router.addEdge('A', 'B', -0.001), RangeError);
  assert.throws(() => router.addEdge('A', 'B', Number.NaN), RangeError);
  assert.throws(() => router.addEdge('A', 'B', Infinity), RangeError);
  assert.throws(() => router.addEdge('A', 'B', -Infinity), RangeError);
  assert.throws(() => router.addEdge('A', 'B', '5'), RangeError);

  // Zero weight is valid in Dijkstra
  router.addEdge('A', 'B', 0);
  router.addEdge('B', 'C', 4);
  assert.throws(() => router.updateEdgeWeight('A', 'B', -2), RangeError);

  const res = router.findShortestPath('A', 'C');
  assert.equal(res.distance, 4);
  assert.deepEqual(res.path, ['A', 'B', 'C']);
});

test('path reconstruction handles start === end, multi-hop paths, and cycles safely', () => {
  const router = new CharityMicroloansDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 2);
  router.addEdge('B', 'C', 3);
  router.addEdge('C', 'A', 4);

  const same = router.findShortestPath('A', 'A');
  assert.equal(same.reachable, true);
  assert.equal(same.distance, 0);
  assert.equal(same.hops, 0);
  assert.deepEqual(same.path, ['A']);
  assert.deepEqual(same.edges, []);

  // Synthetic cycle in previous map must terminate with []
  const cyclicPrev = { A: 'B', B: 'C', C: 'A' };
  assert.deepEqual(router.reconstructPath(cyclicPrev, 'S', 'A'), []);

  // Valid reconstruction from result.previous
  const res = router.findShortestPath('A', 'C');
  assert.deepEqual(router.reconstructPath(res.previous, 'A', 'C'), ['A', 'C']);
  assert.equal(res.distance, 4);
});

test('directed graphs respect edge orientation and handle unreachable reverse paths', () => {
  const router = new CharityMicroloansDijkstraRouter({ directed: true });
  router.addEdge('A', 'B', 3);
  router.addEdge('B', 'C', 4);
  router.addEdge('C', 'D', 2);

  const forward = router.findShortestPath('A', 'D');
  assert.equal(forward.reachable, true);
  assert.equal(forward.distance, 9);
  assert.deepEqual(forward.path, ['A', 'B', 'C', 'D']);

  const reverse = router.findShortestPath('D', 'A');
  assert.equal(reverse.reachable, false);
  assert.equal(reverse.distance, Infinity);
  assert.deepEqual(reverse.path, []);
});

test('stale heap entries are skipped via lazy deletion when a shorter path is found later', () => {
  const router = new CharityMicroloansDijkstraRouter({ directed: true });
  // Push (C, 10) first, then discover A->B->C with cost 3
  router.addEdge('A', 'C', 10);
  router.addEdge('A', 'B', 1);
  router.addEdge('B', 'C', 2);

  const res = router.findShortestPath('A', 'C');
  assert.equal(res.distance, 3);
  assert.deepEqual(res.path, ['A', 'B', 'C']);
  assert.ok(res.stalePops >= 1, `Expected stalePops >= 1, got ${res.stalePops}`);

  const trace = router.getStepTrace('A', 'C');
  assert.ok(trace.some((step) => step.type === 'stale'));
});

test('updating or removing edge weights dynamically reroutes shortest path', () => {
  const router = new CharityMicroloansDijkstraRouter({ directed: false });
  router.addEdge('S', 'A', 2);
  router.addEdge('A', 'T', 2);
  router.addEdge('S', 'B', 4);
  router.addEdge('B', 'T', 4);

  assert.deepEqual(router.findShortestPath('S', 'T').path, ['S', 'A', 'T']);
  assert.equal(router.findShortestPath('S', 'T').distance, 4);

  // Spike fee on A->T
  router.updateEdgeWeight('A', 'T', 20);
  const rerouted = router.findShortestPath('S', 'T');
  assert.deepEqual(rerouted.path, ['S', 'B', 'T']);
  assert.equal(rerouted.distance, 8);

  // Remove edge B->T, forcing back to A->T (cost 22)
  assert.equal(router.removeEdge('B', 'T'), true);
  assert.equal(router.removeEdge('B', 'T'), false);
  const fallback = router.findShortestPath('S', 'T');
  assert.deepEqual(fallback.path, ['S', 'A', 'T']);
  assert.equal(fallback.distance, 22);
});

test('getStepTrace emits ordered immutable snapshots matching final shortest distances', () => {
  const router = new CharityMicroloansDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 2);
  router.addEdge('A', 'C', 6);
  router.addEdge('B', 'C', 1);
  router.addEdge('C', 'D', 3);

  const trace = router.getStepTrace('A', 'D');
  assert.ok(Array.isArray(trace));
  assert.ok(trace.length >= 4);
  assert.equal(trace[0].type, 'init');
  assert.equal(trace[0].distances.A, 0);
  assert.equal(trace[0].distances.D, Infinity);

  const last = trace[trace.length - 1];
  assert.equal(last.type, 'complete');
  assert.equal(last.distances.A, 0);
  assert.equal(last.distances.B, 2);
  assert.equal(last.distances.C, 3);
  assert.equal(last.distances.D, 6);

  // Snapshots must be immutable copies
  trace[0].distances.B = 999;
  assert.equal(last.distances.B, 2);

  // Invalid start node throws
  assert.throws(() => router.getStepTrace('NO_SUCH_NODE'), Error);
});

test('preset networks validate weighted optimization and unreachable relief island', () => {
  const globalRouter = new CharityMicroloansDijkstraRouter().importGraph(PRESET_NETWORKS.global);
  const globalRes = globalRouter.findShortestPath('NYC', 'KGL');
  const globalBfs = globalRouter.findFewestHopsPath('NYC', 'KGL');

  assert.equal(globalRes.reachable, true);
  assert.deepEqual(globalRes.path, ['NYC', 'LON', 'ZRH', 'CAI', 'KGL']);
  assert.equal(globalRes.distance, 13.5);
  assert.ok(globalRes.distance < globalBfs.distance);
  assert.ok(globalRes.hops > globalBfs.hops);

  const islandRouter = new CharityMicroloansDijkstraRouter().importGraph(
    PRESET_NETWORKS.disconnected
  );
  const islandRes = islandRouter.findShortestPath('NYC', 'TIM');
  assert.equal(islandRes.reachable, false);
  assert.equal(islandRes.distance, Infinity);
  assert.deepEqual(islandRes.path, []);

  // East Africa directed mesh round-trip export/import
  const eaRouter = new CharityMicroloansDijkstraRouter().importGraph(PRESET_NETWORKS.eastAfrica);
  const eaRes = eaRouter.findShortestPath('NBO', 'JUB');
  assert.equal(eaRes.reachable, true);
  assert.deepEqual(eaRes.path, ['NBO', 'KMP', 'KGL', 'JUB']);
  assert.equal(eaRes.distance, 8.5);

  const snapshot = eaRouter.exportGraph();
  assert.equal(snapshot.directed, true);
  assert.equal(snapshot.nodes.length, PRESET_NETWORKS.eastAfrica.nodes.length);
  assert.equal(snapshot.edges.length, PRESET_NETWORKS.eastAfrica.edges.length);
});

test('node removal cleans incident edges and formatCost handles Infinity/decimals', () => {
  const router = new CharityMicroloansDijkstraRouter({ directed: false });
  router.addEdge('A', 'B', 1);
  router.addEdge('B', 'C', 2);

  assert.equal(router.removeNode('B'), true);
  assert.equal(router.removeNode('B'), false);
  assert.equal(router.getEdges().length, 0);
  assert.equal(router.findShortestPath('A', 'C').distance, Infinity);

  assert.equal(formatCost(Infinity), '∞');
  assert.equal(formatCost(0), '0');
  assert.equal(formatCost(13.5), '13.5');
  assert.equal(formatCost(4.25), '4.25');
});
