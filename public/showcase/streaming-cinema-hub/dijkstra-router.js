/**
 * Streaming Cinema Hub — Weighted Graph Dijkstra Shortest-Path Router
 * Issue #7131 — NSoC '26 Level 3 Core Engine
 *
 * Provides a StreamingCinemaHubDijkstraRouter class that implements Dijkstra's
 * algorithm using a binary min-priority queue, path reconstruction, and step-by-step
 * tracing for interactive SVG visualization.
 */

// --- Binary Min-Priority Queue (internal, array-based) ---
/**
 * Binary min-heap priority queue keyed by numeric distance.
 * Each entry: { node, distance, seq } — seq ensures FIFO tie-breaking.
 * Uses underscore-prefixed properties for internal state (ES module compatible).
 */
class BinaryMinPriorityQueue {
  constructor() {
    this._heap = [];
    this._seq = 0;
  }

  push(node, distance) {
    const entry = { node, distance, seq: this._seq++ };
    this._heap.push(entry);
    this._bubbleUp(this._heap.length - 1);
    return entry;
  }

  pop() {
    if (this._heap.length === 0) return null;
    const root = this._heap[0];
    const last = this._heap.pop();
    if (this._heap.length > 0) {
      this._heap[0] = last;
      this._sinkDown(0);
    }
    return root;
  }

  _bubbleUp(idx) {
    let i = idx;
    while (i > 0) {
      const parentIdx = (i - 1) >> 1;
      const a = this._heap[i];
      const b = this._heap[parentIdx];
      if (a.distance < b.distance || (a.distance === b.distance && a.seq < b.seq)) {
        [this._heap[i], this._heap[parentIdx]] = [this._heap[parentIdx], this._heap[i]];
        i = parentIdx;
      } else {
        break;
      }
    }
  }

  _sinkDown(idx) {
    let i = idx;
    const len = this._heap.length;
    while (true) {
      let bestIdx = i;
      const leftIdx = 2 * i + 1;
      const rightIdx = 2 * i + 2;
      if (leftIdx < len) {
        const left = this._heap[leftIdx];
        if (left.distance < this._heap[bestIdx].distance ||
            (left.distance === this._heap[bestIdx].distance && left.seq < this._heap[bestIdx].seq)) {
          bestIdx = leftIdx;
        }
      }
      if (rightIdx < len) {
        const right = this._heap[rightIdx];
        if (right.distance < this._heap[bestIdx].distance ||
            (right.distance === this._heap[bestIdx].distance && right.seq < this._heap[bestIdx].seq)) {
          bestIdx = rightIdx;
        }
      }
      if (bestIdx === i) {
        break;
      }
      [this._heap[i], this._heap[bestIdx]] = [this._heap[bestIdx], this._heap[i]];
      i = bestIdx;
    }
  }

  get size() {
    return this._heap.length;
  }

  isEmpty() {
    return this._heap.length === 0;
  }
}

// --- Main Dijkstra Router Class ---
/**
 * Weighted directed/undirected graph router using Dijkstra with a binary min-priority queue.
 * Provides step-by-step tracing for interactive visualization.
 */
export class StreamingCinemaHubDijkstraRouter {
  // underscore-prefixed properties (convention for internal state)
  _undirected = false;
  _adj = new Map();    // node -> Map(neighbor -> weight)
  _nodes = new Set();

  /**
   * @param {Object} [options]
   * @param {boolean} [options.undirected=false] - When true, adds edges both ways.
   */
  constructor(options = {}) {
    this._undirected = options.undirected === true;
    this._adj = new Map();
    this._nodes = new Set();
  }

  /**
   * Register an isolated node in the graph without adding edges.
   * @param {string} node - Node ID
   * @returns {this} For chaining
   * @throws {TypeError} If node ID is not a non-empty string
   */
  addNode(node) {
    if (typeof node !== 'string' || node.trim().length === 0) {
      throw new TypeError('Node ID must be a non-empty string');
    }
    const id = node.trim();
    this._nodes.add(id);
    if (!this._adj.has(id)) {
      this._adj.set(id, new Map());
    }
    return this;
  }

  /**
   * Add a directed edge u -> v with the given positive weight.
   * @param {string} u - Source node ID
   * @param {string} v - Destination node ID
   * @param {number} weight - Positive numeric weight (> 0)
   * @returns {this} For chaining
   * @throws {RangeError} If weight is not a positive finite number
   */
  addEdge(u, v, weight) {
    if (typeof u !== 'string' || u.trim().length === 0 || typeof v !== 'string' || v.trim().length === 0) {
      throw new TypeError('Source and destination node IDs must be non-empty strings');
    }
    if (
      typeof weight !== 'number' ||
      !Number.isFinite(weight) ||
      weight <= 0
    ) {
      throw new RangeError(
        `Edge weight must be a positive finite number; got ${weight}`
      );
    }

    const from = u.trim();
    const to = v.trim();

    if (!this._adj.has(from)) this._adj.set(from, new Map());
    if (!this._adj.has(to)) this._adj.set(to, new Map());
    this._adj.get(from).set(to, weight);

    this._nodes.add(from);
    this._nodes.add(to);

    if (this._undirected) {
      this._adj.get(to).set(from, weight);
    }

    return this;
  }

  /**
   * Find the shortest path from start to end using Dijkstra's algorithm
   * backed by a binary min-priority queue.
   * @param {string} start - Start node ID
   * @param {string} end - End node ID
   * @returns {{ path: string[], distance: number }} - Path as array of node IDs
   *  and total distance (Infinity if unreachable)
   * @throws {Error} If start node is not in the graph
   */
  findShortestPath(start, end) {
    if (!this._nodes.has(start)) {
      throw new Error(`Start node "${start}" is not in the graph.`);
    }
    if (!this._nodes.has(end)) {
      return { path: [], distance: Infinity };
    }

    const dist = new Map();
    const prev = new Map();
    const visited = new Set();
    const pq = new BinaryMinPriorityQueue();

    for (const node of this._nodes) {
      dist.set(node, Infinity);
    }
    dist.set(start, 0);
    pq.push(start, 0);

    while (!pq.isEmpty()) {
      const entry = pq.pop();
      if (!entry) break;
      const { node, distance } = entry;

      if (visited.has(node) || distance > dist.get(node)) continue;
      visited.add(node);

      if (node === end) break;

      const neighbors = this._adj.get(node) || new Map();
      for (const [next, weight] of neighbors) {
        if (visited.has(next)) continue;
        const alt = distance + weight;
        if (alt < dist.get(next)) {
          dist.set(next, alt);
          prev.set(next, node);
          pq.push(next, alt);
        }
      }
    }

    // Reconstruct path
    const resultPath = [];
    if (dist.get(end) === Infinity) {
      return { path: [], distance: Infinity };
    }

    let cur = end;
    while (cur !== undefined) {
      resultPath.unshift(cur);
      if (cur === start) break;
      cur = prev.get(cur);
    }

    return { path: resultPath, distance: dist.get(end) };
  }

  /**
   * Get a step-by-step trace for visualization from start node.
   * @param {string} start - Start node ID
   * @returns {Array<{node: string, distance: Map, relaxed: {from: string, to: string, weight: number} | null}>} Step trace array
   */
  getStepTrace(start) {
    if (!this._nodes.has(start)) {
      return [];
    }

    const dist = new Map();
    const visited = new Set();
    const trace = [];

    const pq = new BinaryMinPriorityQueue();
    dist.set(start, 0);
    pq.push(start, 0);

    while (!pq.isEmpty()) {
      const entry = pq.pop();
      if (!entry) break;
      const { node, distance } = entry;

      if (visited.has(node) || distance > (dist.get(node) ?? Infinity)) continue;
      visited.add(node);

      // Record node settlement step
      trace.push({
        node,
        distance: new Map(dist),
        relaxed: null,
      });

      const neighbors = this._adj.get(node) || new Map();
      for (const [next, weight] of neighbors) {
        if (visited.has(next)) continue;

        const alt = distance + weight;
        const oldDist = dist.get(next);

        if (oldDist === undefined || alt < oldDist) {
          dist.set(next, alt);
          pq.push(next, alt);

          // Record edge relaxation step
          trace.push({
            node: next,
            distance: new Map(dist),
            relaxed: { from: node, to: next, weight },
          });
        }
      }
    }

    return trace;
  }

  /**
   * Get all nodes in the graph.
   * @returns {Set<string>}
   */
  getNodes() {
    return new Set(this._nodes);
  }

  /**
   * Get the adjacency map: node -> Map(neighbor -> weight).
   * @returns {Map<string, Map<string, number>>}
   */
  getAdjacency() {
    return this._adj;
  }
}