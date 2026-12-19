import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BinaryMinHeap,
  DroneDeliverySkywayDijkstraRouter,
  SKYWAY_GRAPH_PRESETS,
  formatWeight,
  reconstructPathFromPrev,
  mountDijkstraRouterApp,
} from './dijkstra-router.js';

function createSeededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bellmanFordOracle(nodes, edges, directed, start) {
  const dist = new Map(nodes.map((n) => [n, Infinity]));
  if (!dist.has(start)) return dist;
  dist.set(start, 0);

  const directedList = [];
  for (const e of edges) {
    directedList.push([e.u, e.v, e.weight]);
    if (!directed && e.u !== e.v) {
      directedList.push([e.v, e.u, e.weight]);
    }
  }

  for (let i = 0; i < nodes.length - 1; i += 1) {
    let changed = false;
    for (const [u, v, w] of directedList) {
      const du = dist.get(u);
      if (du !== Infinity && du + w < dist.get(v)) {
        dist.set(v, du + w);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return dist;
}

describe('BinaryMinHeap — Priority Queue Invariants', () => {
  test('extracts elements in minimum priority order and handles empty pops', () => {
    const heap = new BinaryMinHeap((a, b) => a.d - b.d);
    assert.equal(heap.isEmpty(), true);
    assert.equal(heap.peek(), undefined);
    assert.equal(heap.pop(), undefined);

    const items = [
      { node: 'D', d: 12 },
      { node: 'A', d: 3 },
      { node: 'C', d: 7 },
      { node: 'B', d: 3 },
      { node: 'E', d: 0 },
    ];
    for (const item of items) heap.push(item);

    assert.equal(heap.size, 5);
    assert.equal(heap.peek().d, 0);

    const extracted = [];
    while (!heap.isEmpty()) {
      extracted.push(heap.pop().d);
    }
    assert.deepEqual(extracted, [0, 3, 3, 7, 12]);
    assert.equal(heap.size, 0);
    assert.equal(heap.pop(), undefined);
  });

  test('maintains sorted extraction order across 500 pseudo-random pushes', () => {
    const rng = createSeededRng(202607168);
    const heap = new BinaryMinHeap((a, b) => a - b);
    const input = [];

    for (let i = 0; i < 500; i += 1) {
      const val = Math.floor(rng() * 10000);
      input.push(val);
      heap.push(val);
    }

    const out = [];
    while (!heap.isEmpty()) out.push(heap.pop());
    input.sort((a, b) => a - b);
    assert.deepEqual(out, input);
  });
});

describe('DroneDeliverySkywayDijkstraRouter — Optimal Weighted Paths & Edge Cases', () => {
  test('prefers optimal lower-weight multi-hop corridor over direct heavy hop', () => {
    const router = new DroneDeliverySkywayDijkstraRouter();
    router.addEdge('HUB', 'DROP', 20);
    router.addEdge('HUB', 'N1', 3);
    router.addEdge('HUB', 'N2', 5);
    router.addEdge('N1', 'N4', 6);
    router.addEdge('N2', 'N4', 2);
    router.addEdge('N4', 'N5', 2);
    router.addEdge('N5', 'DROP', 3);

    const res = router.findShortestPath('HUB', 'DROP');
    assert.equal(res.reachable, true);
    assert.equal(res.distance, 12);
    assert.equal(res.hops, 4);
    assert.deepEqual(res.path, ['HUB', 'N2', 'N4', 'N5', 'DROP']);
  });

  test('returns Infinity and empty path for unreachable targets and missing nodes', () => {
    const router = new DroneDeliverySkywayDijkstraRouter({ directed: true });
    router.addEdge('BASE', 'S1', 4);
    router.addEdge('S1', 'S2', 3);
    router.ensureNode('ISOLATED');
    router.addEdge('Z8', 'Z9', 2);

    const unreachable = router.findShortestPath('BASE', 'ISOLATED');
    assert.equal(unreachable.distance, Infinity);
    assert.equal(unreachable.reachable, false);
    assert.deepEqual(unreachable.path, []);
    assert.equal(unreachable.dist.get('ISOLATED'), Infinity);

    const crossComponent = router.findShortestPath('BASE', 'Z9');
    assert.equal(crossComponent.distance, Infinity);
    assert.deepEqual(crossComponent.path, []);

    const reverseDirected = router.findShortestPath('S2', 'BASE');
    assert.equal(reverseDirected.distance, Infinity);
    assert.deepEqual(reverseDirected.path, []);

    const missingStart = router.findShortestPath('GHOST', 'S1');
    assert.equal(missingStart.distance, Infinity);
    assert.deepEqual(missingStart.path, []);

    const missingEnd = router.findShortestPath('BASE', 'GHOST');
    assert.equal(missingEnd.distance, Infinity);
    assert.deepEqual(missingEnd.path, []);
  });

  test('handles start === end with cost 0 and single-vertex path', () => {
    const router = new DroneDeliverySkywayDijkstraRouter();
    router.addEdge('HUB', 'N1', 5);

    const selfPath = router.findShortestPath('HUB', 'HUB');
    assert.equal(selfPath.reachable, true);
    assert.equal(selfPath.distance, 0);
    assert.equal(selfPath.hops, 0);
    assert.deepEqual(selfPath.path, ['HUB']);
  });

  test('rejects negative weights, non-finite numbers, and invalid node identifiers', () => {
    const router = new DroneDeliverySkywayDijkstraRouter();
    router.addEdge('A', 'B', 5);

    assert.throws(() => router.addEdge('A', 'C', -1), /non-negative/i);
    assert.throws(() => router.addEdge('A', 'C', -0.001), /non-negative/i);
    assert.throws(() => router.addEdge('A', 'C', Number.NaN), /non-negative/i);
    assert.throws(() => router.addEdge('A', 'C', Infinity), /non-negative/i);
    assert.throws(() => router.addEdge('A', 'C', -Infinity), /non-negative/i);
    assert.throws(() => router.addEdge('A', 'C', '4'), /non-negative/i);
    assert.throws(() => router.updateEdgeWeight('A', 'B', -2), /non-negative/i);
    assert.throws(() => router.addEdge('', 'B', 1), /non-empty/i);
    assert.throws(() => router.addEdge('A', '   ', 1), /non-empty/i);

    // Ensure failed negative-weight update did not corrupt original weight
    assert.equal(router.findShortestPath('A', 'B').distance, 5);
  });

  test('handles zero-weight edges, zero-weight cycles, self-loops, and parallel edges safely', () => {
    const router = new DroneDeliverySkywayDijkstraRouter({ directed: true });
    router.addEdge('A', 'B', 0);
    router.addEdge('B', 'A', 0);
    router.addEdge('B', 'B', 0);
    router.addEdge('B', 'C', 10);
    router.addEdge('B', 'C', 3); // lighter parallel edge
    router.addEdge('C', 'D', 1.5);

    const res = router.findShortestPath('A', 'D');
    assert.equal(res.reachable, true);
    assert.equal(res.distance, 4.5);
    assert.deepEqual(res.path, ['A', 'B', 'C', 'D']);
  });

  test('supports directed/undirected mode toggling and edge editing operations', () => {
    const router = new DroneDeliverySkywayDijkstraRouter({ directed: true });
    router.addEdge('HUB', 'N1', 4);
    router.addEdge('N1', 'DROP', 3);

    assert.equal(router.findShortestPath('DROP', 'HUB').distance, Infinity);

    router.setDirected(false);
    const rev = router.findShortestPath('DROP', 'HUB');
    assert.equal(rev.distance, 7);
    assert.deepEqual(rev.path, ['DROP', 'N1', 'HUB']);

    assert.equal(router.updateEdgeWeight('N1', 'DROP', 10), true);
    assert.equal(router.findShortestPath('DROP', 'HUB').distance, 14);

    assert.equal(router.removeEdge('N1', 'DROP'), true);
    assert.equal(router.findShortestPath('DROP', 'HUB').distance, Infinity);
  });

  test('getStepTrace records monotonically non-decreasing settled distances and complete timeline', () => {
    const router = new DroneDeliverySkywayDijkstraRouter({ directed: true });
    const metro = SKYWAY_GRAPH_PRESETS.metro;
    for (const [u, v, w] of metro.edges) router.addEdge(u, v, w);

    const trace = router.getStepTrace('HUB', 'DROP');
    assert.equal(trace.steps.length, 7);
    assert.equal(trace.reachableCount, 7);
    assert.equal(trace.steps[0].active, 'HUB');
    assert.equal(trace.steps[0].distance, 0);

    for (let i = 1; i < trace.steps.length; i += 1) {
      assert.ok(
        trace.steps[i].distance >= trace.steps[i - 1].distance,
        'Settled vertex distances must be monotonically non-decreasing',
      );
      assert.equal(trace.steps[i].visited.length, i + 1);
    }

    assert.equal(trace.timeline[0].type, 'init');
    assert.equal(trace.timeline[trace.timeline.length - 1].type, 'complete');
    assert.deepEqual(reconstructPathFromPrev(trace.prev, 'DROP'), ['HUB', 'N2', 'N4', 'N5', 'DROP']);
  });

  test('matches Bellman-Ford oracle across 40 randomized directed and undirected graphs', () => {
    const rng = createSeededRng(716899);

    for (let trial = 0; trial < 40; trial += 1) {
      const directed = trial % 2 === 0;
      const nodeCount = 5 + Math.floor(rng() * 6);
      const nodes = Array.from({ length: nodeCount }, (_, idx) => `V${idx}`);
      const router = new DroneDeliverySkywayDijkstraRouter({ directed });

      for (const n of nodes) router.ensureNode(n);

      const edgeCount = 6 + Math.floor(rng() * 14);
      for (let e = 0; e < edgeCount; e += 1) {
        const u = nodes[Math.floor(rng() * nodeCount)];
        const v = nodes[Math.floor(rng() * nodeCount)];
        const weight = Math.floor(rng() * 15); // includes 0-weight edges
        router.addEdge(u, v, weight);
      }

      const start = nodes[0];
      const expectedDist = bellmanFordOracle(nodes, router.getEdges(), directed, start);
      const trace = router.getStepTrace(start);

      for (const target of nodes) {
        const res = router.findShortestPath(start, target);
        assert.equal(
          res.distance,
          expectedDist.get(target),
          `Trial ${trial} (${directed ? 'directed' : 'undirected'}): mismatch for ${start} -> ${target}`,
        );
        assert.equal(trace.dist.get(target), expectedDist.get(target));

        if (res.reachable) {
          assert.equal(res.path[0], start);
          assert.equal(res.path[res.path.length - 1], target);
          let edgeWeightSum = 0;
          for (let i = 0; i < res.path.length - 1; i += 1) {
            const hopFrom = res.path[i];
            const hopTo = res.path[i + 1];
            const matching = router.adj.get(hopFrom).filter((edge) => edge.to === hopTo);
            assert.ok(matching.length > 0, `Missing edge ${hopFrom} -> ${hopTo}`);
            edgeWeightSum += Math.min(...matching.map((edge) => edge.weight));
          }
          assert.equal(edgeWeightSum, res.distance);
        } else {
          assert.deepEqual(res.path, []);
        }
      }
    }
  });
});

describe('Dijkstra Visualizer DOM & SVG Integration (mountDijkstraRouterApp)', () => {
  class MockClassList {
    constructor(owner) {
      this.owner = owner;
      this.tokens = new Set();
    }
    add(...names) {
      for (const name of names) {
        if (name) this.tokens.add(name);
      }
      this.owner.attributes.class = Array.from(this.tokens).join(' ');
    }
    remove(...names) {
      for (const name of names) this.tokens.delete(name);
      this.owner.attributes.class = Array.from(this.tokens).join(' ');
    }
    toggle(name, force) {
      const shouldAdd = force !== undefined ? Boolean(force) : !this.tokens.has(name);
      if (shouldAdd) this.tokens.add(name);
      else this.tokens.delete(name);
      this.owner.attributes.class = Array.from(this.tokens).join(' ');
      return shouldAdd;
    }
    contains(name) {
      return this.tokens.has(name);
    }
  }

  class MockElement {
    constructor(tagName, namespaceURI = null) {
      this.tagName = tagName;
      this.namespaceURI = namespaceURI;
      this.id = '';
      this.value = '';
      this.textContent = '';
      this.children = [];
      this.dataset = {};
      this.attributes = {};
      this.listeners = new Map();
      this.classList = new MockClassList(this);
    }
    set className(val) {
      this.classList.tokens = new Set(String(val).split(/\s+/).filter(Boolean));
      this.attributes.class = String(val);
    }
    get className() {
      return this.attributes.class || '';
    }
    setAttribute(name, val) {
      this.attributes[name] = String(val);
      if (name === 'class') this.className = String(val);
    }
    getAttribute(name) {
      return this.attributes[name] ?? null;
    }
    appendChild(child) {
      this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      this.children = nodes;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatch(type, evt = {}) {
      for (const fn of this.listeners.get(type) || []) {
        fn(evt);
      }
    }
  }

  function createMockDocument() {
    const ids = [
      'graph-svg', 'start-node', 'end-node', 'dist-body',
      'swap-nodes-btn', 'mode-directed-btn', 'mode-undirected-btn',
      'solve-btn', 'reset-btn', 'clear-btn',
      'step-reset-btn', 'step-prev-btn', 'step-play-btn',
      'step-next-btn', 'step-end-btn', 'step-speed',
      'step-counter', 'step-narration', 'heap-frontier',
      'edge-u', 'edge-v', 'edge-w', 'add-edge-btn',
      'edge-list', 'path-status', 'trace-list',
      'table-source-tag', 'node-click-mode',
      'metric-nodes', 'metric-edges', 'metric-mode',
      'metric-cost', 'metric-hops',
    ];
    const byId = new Map(ids.map((id) => {
      const el = new MockElement('div');
      el.id = id;
      return [id, el];
    }));
    byId.get('step-speed').value = '700';
    byId.get('node-click-mode').value = 'target';

    const presets = Object.keys(SKYWAY_GRAPH_PRESETS).map((key) => {
      const btn = new MockElement('button');
      btn.dataset.preset = key;
      return btn;
    });

    const docListeners = new Map();

    return {
      byId,
      presets,
      getElementById: (id) => byId.get(id) ?? null,
      querySelectorAll: (selector) => (selector === '[data-preset]' ? presets : []),
      createElement: (tag) => new MockElement(tag),
      createElementNS: (ns, tag) => new MockElement(tag, ns),
      addEventListener: (type, fn) => {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
    };
  }

  test('mounts app, renders SVG vertices/edges, steps trace, edits weights, and toggles graph modes', () => {
    const doc = createMockDocument();
    const router = mountDijkstraRouterApp(doc);

    assert.ok(router instanceof DroneDeliverySkywayDijkstraRouter);
    assert.equal(doc.byId.get('metric-nodes').textContent, '7');
    assert.equal(doc.byId.get('metric-edges').textContent, '12');
    assert.equal(doc.byId.get('metric-mode').textContent, 'Directed');
    assert.equal(doc.byId.get('metric-cost').textContent, '12');
    assert.ok(doc.byId.get('path-status').textContent.includes('HUB → N2 → N4 → N5 → DROP'));

    const svg = doc.byId.get('graph-svg');
    const edgeLayer = svg.children[1];
    const nodeLayer = svg.children[2];
    assert.equal(edgeLayer.children.length, 12);
    assert.equal(nodeLayer.children.length, 7);

    // Final shortest-path highlights applied on SVG nodes & edges
    const hubNode = nodeLayer.children.find((g) => g.getAttribute('data-node-id') === 'HUB');
    const dropNode = nodeLayer.children.find((g) => g.getAttribute('data-node-id') === 'DROP');
    const n1Node = nodeLayer.children.find((g) => g.getAttribute('data-node-id') === 'N1');
    assert.ok(hubNode.classList.contains('is-shortest-path'));
    assert.ok(dropNode.classList.contains('is-shortest-path'));
    assert.ok(!n1Node.classList.contains('is-shortest-path'));

    // Distance table has all 7 rows with exact shortest distance for DROP
    const distRows = doc.byId.get('dist-body').children;
    assert.equal(distRows.length, 7);
    const dropRow = distRows.find((tr) => tr.children[0].textContent === 'DROP');
    assert.equal(dropRow.children[2].textContent, '12');
    assert.equal(dropRow.children[3].textContent, 'N5');

    // Step-by-step visualizer controls rewind and advance step frames cleanly
    doc.byId.get('step-reset-btn').dispatch('click');
    assert.ok(doc.byId.get('step-counter').textContent.startsWith('Step 1 /'));
    assert.ok(doc.byId.get('heap-frontier').children.length >= 1);

    doc.byId.get('step-next-btn').dispatch('click');
    assert.ok(doc.byId.get('step-counter').textContent.startsWith('Step 2 /'));

    doc.byId.get('step-end-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-cost').textContent, '12');

    // Swapping HUB <-> DROP in directed mode produces unreachable ∞; Undirected mode restores cost 12
    doc.byId.get('swap-nodes-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-cost').textContent, '∞');

    doc.byId.get('mode-undirected-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-mode').textContent, 'Undirected');
    assert.equal(doc.byId.get('metric-cost').textContent, '12');

    // Edge weight editor updates HUB -> DROP to weight 5 and rejects negative weight
    doc.byId.get('mode-directed-btn').dispatch('click');
    doc.byId.get('swap-nodes-btn').dispatch('click');
    doc.byId.get('edge-u').value = 'HUB';
    doc.byId.get('edge-v').value = 'DROP';
    doc.byId.get('edge-w').value = '5';
    doc.byId.get('add-edge-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-cost').textContent, '5');

    doc.byId.get('edge-w').value = '-3';
    doc.byId.get('add-edge-btn').dispatch('click');
    assert.ok(doc.byId.get('path-status').classList.contains('is-error'));
    assert.equal(doc.byId.get('metric-cost').textContent, '5');

    // Clicking an SVG edge loads its endpoints and weight into the editor
    const firstSvgEdge = doc.byId.get('graph-svg').children[1].children[0];
    firstSvgEdge.dispatch('click');
    assert.equal(doc.byId.get('edge-u').value, 'HUB');
    assert.equal(doc.byId.get('edge-v').value, 'DROP');
    assert.equal(doc.byId.get('edge-w').value, '5');

    // Inline edge-list Save & Del buttons update and remove corridors cleanly
    const edgeRows = doc.byId.get('edge-list').children;
    const hubDropRow = edgeRows[0];
    const rowInput = hubDropRow.children[1];
    const rowSaveBtn = hubDropRow.children[2];
    const rowDelBtn = hubDropRow.children[3];

    rowInput.value = '25';
    rowSaveBtn.dispatch('click');
    assert.equal(doc.byId.get('metric-cost').textContent, '12');

    rowInput.value = '-9';
    rowSaveBtn.dispatch('click');
    assert.ok(doc.byId.get('path-status').classList.contains('is-error'));

    const beforeEdges = Number(doc.byId.get('metric-edges').textContent);
    rowDelBtn.dispatch('click');
    assert.equal(Number(doc.byId.get('metric-edges').textContent), beforeEdges - 1);

    // Trace item click jumps directly to selected step and Prev steps back
    const traceItems = doc.byId.get('trace-list').children;
    assert.ok(traceItems.length >= 3);
    traceItems[2].dispatch('click');
    assert.ok(doc.byId.get('step-counter').textContent.startsWith('Step 3 /'));
    doc.byId.get('step-prev-btn').dispatch('click');
    assert.ok(doc.byId.get('step-counter').textContent.startsWith('Step 2 /'));

    // Play & pause toggle runs cleanly without throwing
    doc.byId.get('step-play-btn').dispatch('click');
    assert.equal(doc.byId.get('step-play-btn').textContent, '⏸ Pause');
    doc.byId.get('step-play-btn').dispatch('click');
    assert.equal(doc.byId.get('step-play-btn').textContent, '▶ Play');

    // Clicking an SVG node updates target when node-click-mode is 'target'
    const n4SvgNode = doc.byId.get('graph-svg').children[2].children.find(
      (g) => g.getAttribute('data-node-id') === 'N4',
    );
    n4SvgNode.dispatch('click');
    assert.equal(doc.byId.get('end-node').value, 'N4');
    assert.equal(doc.byId.get('metric-cost').textContent, '7');

    // Reset preset restores full Metro Grid topology
    doc.byId.get('reset-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-edges').textContent, '12');
    assert.equal(doc.byId.get('metric-cost').textContent, '12');

    // Switch to Blackout Sector preset -> verifies ∞ unreachable rendering
    const isolatedBtn = doc.presets.find((b) => b.dataset.preset === 'isolated');
    isolatedBtn.dispatch('click');
    assert.equal(doc.byId.get('metric-cost').textContent, '∞');

    // Clear resets graph cleanly to 0 nodes and 0 edges
    doc.byId.get('clear-btn').dispatch('click');
    assert.equal(doc.byId.get('metric-nodes').textContent, '0');
    assert.equal(doc.byId.get('metric-edges').textContent, '0');
    assert.equal(formatWeight(Infinity), '∞');
  });
});
