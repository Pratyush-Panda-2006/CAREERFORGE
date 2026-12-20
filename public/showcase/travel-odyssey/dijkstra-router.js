/**
 * Travel Odyssey — Dijkstra Shortest-Path Router
 * Issue #6848 / #7244 - NSoC '26 Level 3 Feature
 * 
 * Weighted directed/undirected graph shortest-path routing engine
 * implementing Dijkstra's algorithm with a binary min-priority queue,
 * path reconstruction, and interactive SVG node/edge visualization.
 */

export class MinHeap {
  /**
   * Binary min-priority queue implemented as a binary heap.
   * Stores [nodeId, distance] pairs.
   */
  constructor() {
    this.heap = [];
    this.pos = new Map(); // nodeId -> index in heap for decrease-key
  }

  /**
   * Swap two positions in the heap and update position map.
   * @param {number} i - First index
   * @param {number} j - Second index
   * @private
   */
  _swap(i, j) {
    const [nodeI, distI] = this.heap[i];
    const [nodeJ, distJ] = this.heap[j];
    this.heap[i] = [nodeJ, distJ];
    this.heap[j] = [nodeI, distI];
    this.pos.set(nodeI, j);
    this.pos.set(nodeJ, i);
  }

  /** Push a [nodeId, distance] pair onto the heap. */
  push(nodeId, distance) {
    const idx = this.heap.length;
    this.heap.push([nodeId, distance]);
    this.pos.set(nodeId, idx);
    this._bubbleUp(idx);
    return this;
  }

  /** Pop the minimum-distance node from the heap. */
  pop() {
    if (this.heap.length === 0) return null;
    const [nodeId, distance] = this.heap[0];
    if (this.heap.length === 1) {
      const removed = this.heap.pop();
      this.pos.delete(nodeId);
      return [nodeId, distance];
    }
    // Move last element to root, then bubble down
    const last = this.heap.pop();
    this.heap[0] = last;
    this.pos.set(last[0], 0);
    this._bubbleDown(0);
    this.pos.delete(nodeId);
    return [nodeId, distance];
  }

  /** Peek at the minimum element without removing it. */
  peek() {
    if (this.heap.length === 0) return null;
    return this.heap[0];
  }

  /** Check if the heap is empty. */
  isEmpty() {
    return this.heap.length === 0;
  }

  /** Update the distance of an existing node (decrease-key). */
  update(nodeId, newDistance) {
    if (!this.pos.has(nodeId)) return false;
    const idx = this.pos.get(nodeId);
    const oldDistance = this.heap[idx][1];
    if (newDistance >= oldDistance) return false;
    this.heap[idx][1] = newDistance;
    this._bubbleUp(idx);
    return true;
  }

  /** Returns the internal heap array for inspection (used by visualizer). */
  getHeapArray() {
    return this.heap;
  }

  /** Bubble up the element at index i to restore heap order. */
  _bubbleUp(i) {
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (this.heap[i][1] >= this.heap[parent][1]) break;
      this._swap(i, parent);
      i = parent;
    }
  }

  /** Bubble down the element at index i to restore heap order. */
  _bubbleDown(i) {
    const n = this.heap.length;
    while (true) {
      let smallest = i;
      const left = 2 * i + 1;
      const right = 2 * i + 2;

      if (left < n && this.heap[left][1] < this.heap[smallest][1]) smallest = left;
      if (right < n && this.heap[right][1] < this.heap[smallest][1]) smallest = right;
      if (smallest === i) break;
      this._swap(i, smallest);
      i = smallest;
    }
  }
}

/**
 * TravelOdysseyDijkstraRouter — Weighted graph shortest-path router.
 * 
 * Supports directed and undirected edges with positive integer weights.
 * Uses a binary min-priority queue (MinHeap) for optimal performance.
 * Provides step-by-step tracing for interactive visualization.
 */
export class TravelOdysseyDijkstraRouter {
  /**
   * Constructs a router with an empty directed graph.
   * Call addEdge(u, v, weight, directed=false) to add undirected edges.
   */
  constructor() {
    this.adj = new Map(); // nodeId -> Map<neighbor, weight>
    this.undirected = false;
    this.nodes = new Set();
  }

  /**
   * Add a directed edge from u to v with the given weight.
   * If directed is false (or not set), the edge is also added from v to u.
   * 
   * @param {string} u - Source node identifier
   * @param {string} v - Target node identifier
   * @param {number} weight - Positive integer weight (> 0)
   * @param {boolean} [directed=false] - Whether the edge is directed
   */
  addEdge(u, v, weight, directed = false) {
    // Validate weight
    if (typeof weight !== 'number' || !isFinite(weight) || weight <= 0) {
      console.warn(`addEdge: weight must be a finite positive number, got ${weight}`);
      return false;
    }

    // Add nodes to the set
    this.nodes.add(u);
    this.nodes.add(v);

    // Initialize adjacency lists if needed
    if (!this.adj.has(u)) {
      this.adj.set(u, new Map());
    }
    if (!this.adj.has(v)) {
      this.adj.set(v, new Map());
    }

    // Add the edge u -> v
    this.adj.get(u).set(v, weight);

    // If undirected, also add v -> u with the same weight
    if (!directed) {
      this.adj.get(v).set(u, weight);
    }

    this.undirected = directed ? true : false;
    return true;
  }

  /**
   * Find the shortest path from start to end using Dijkstra's algorithm
   * with a binary min-priority queue.
   * 
   * @param {string} start - Start node identifier
   * @param {string} end - End node identifier
   * @param {Object} [options] - Optional settings
   * @param {boolean} [options.trace=false] - Whether to generate step-by-step trace
   * @returns {Object} Result containing distance, path, and optional trace
   */
  findShortestPath(start, end, options = {}) {
    const { trace: traceEnabled = false } = options;
    const n = this.nodes.size;

    // Validate start and end nodes
    if (!this.nodes.has(start)) {
      console.warn(`findShortestPath: start node "${start}" not in graph`);
      return { distance: Infinity, path: [], trace: [] };
    }
    if (!this.nodes.has(end)) {
      console.warn(`findShortestPath: end node "${end}" not in graph`);
      return { distance: Infinity, path: [], trace: [] };
    }

    const dist = new Map();       // node -> shortest known distance from start
    const prev = new Map();       // node -> predecessor on shortest path
    const visited = new Set();    // set of visited nodes
    const heap = new MinHeap();   // binary min-priority queue

    // Initialize distances to Infinity, start to 0
    for (const node of this.nodes) {
      dist.set(node, Infinity);
    }
    dist.set(start, 0);
    heap.push(start, 0);

    const traceSteps = [];

    while (!heap.isEmpty()) {
      const [u, d] = heap.pop();

      // Skip if we've already found a better path or this node is visited
      if (visited.has(u)) continue;
      if (d > dist.get(u)) continue;

      visited.add(u);

      // Record the current state for tracing
      if (traceEnabled) {
        traceSteps.push({
          type: 'visit',
          node: u,
          distance: dist.get(u),
          frontier: this._getFrontier(visited, this.nodes, this.adj),
        });
      }

      // If we reached the target, we can stop early
      if (u === end) break;

      // Explore neighbors
      const neighbors = this.adj.get(u) || new Map();
      for (const [v, weight] of neighbors) {
        if (visited.has(v)) continue;

        const alt = dist.get(u) + weight;

        if (alt < dist.get(v)) {
          dist.set(v, alt);
          prev.set(v, u);

          // push v onto the heap if not already there; otherwise update its distance
          if (!heap.pos.has(v)) {
            heap.push(v, alt);
          } else {
            heap.update(v, alt);
          }

          // Record relaxation step for tracing
          if (traceEnabled) {
            traceSteps.push({
              type: 'relax',
              node: v,
              newDistance: alt,
              from: u,
              edgeWeight: weight,
            });
          }
        }
      }
    }

    // Reconstruct path
    const path = this._reconstructPath(prev, start, end, dist);

    // If tracing requested, return full result
    if (traceEnabled) {
      return { distance: dist.get(end), path, trace: traceSteps };
    }

    return { distance: dist.get(end), path };
  }

  /**
   * Reconstruct the shortest path from the predecessor map.
   * 
   * @param {Map} prev - Predecessor map from findShortestPath
   * @param {string} start - Start node
   * @param {string} end - End node
   * @param {Map} dist - Distance map from findShortestPath
   * @returns {Array<string>} Array of node IDs forming the path, or empty if unreachable
   * @private
   */
  _reconstructPath(prev, start, end, dist) {
    const path = [];
    let current = end;

    // If end is unreachable (distance is Infinity and start !== end)
    if (dist.get(end) === Infinity && start !== end) {
      return path; // empty path
    }

    while (current !== null && current !== undefined) {
      path.unshift(current);
      if (current === start) break;
      current = prev.get(current);
      if (current === undefined) break;
    }

    // Validate that the path starts from the start node
    if (path[0] !== start) {
      return []; // unreachable or no path
    }

    return path;
  }

  /**
   * Get the current frontier nodes (visited neighbors not yet visited).
   * Used for visualization tracing.
   * 
   * @param {Set} visited - Set of visited nodes
   * @param {Set} allNodes - All nodes in the graph
   * @param {Map} adj - Adjacency map
   * @returns {Set} Frontier nodes
   * @private
   */
  _getFrontier(visited, allNodes, adj) {
    const frontier = new Set();

    for (const node of allNodes) {
      if (visited.has(node)) continue;

      const neighbors = adj.get(node);
      if (neighbors) {
        let hasUnvisitedNeighbor = false;
        for (const v of neighbors.keys()) {
          if (!visited.has(v)) {
            hasUnvisitedNeighbor = true;
            break;
          }
        }
        if (hasUnvisitedNeighbor) {
          frontier.add(node);
        }
      }
    }
    return frontier;
  }

  /**
   * Get the step-by-step trace from start node exploration.
   * This is a convenience method that returns the visit order from
   * Dijkstra's algorithm starting at 'start'.
   * 
   * @param {string} start - Start node identifier
   * @returns {Array} Step trace array
   */
  getStepTrace(start) {
    const dist = new Map();
    const visited = new Set();
    const heap = new MinHeap();

    for (const node of this.nodes) {
      dist.set(node, Infinity);
    }
    dist.set(start, 0);
    heap.push(start, 0);
    const traceSteps = [];

    while (!heap.isEmpty()) {
      const [u, d] = heap.pop();
      if (visited.has(u)) continue;
      visited.add(u);
      traceSteps.push({ type: 'visit', node: u, distance: dist.get(u) });

      const neighbors = this.adj.get(u) || new Map();
      for (const [v, weight] of neighbors) {
        if (visited.has(v)) continue;
        const alt = dist.get(u) + weight;
        if (alt < dist.get(v)) {
          dist.set(v, alt);
          // Push v onto heap if not already there; otherwise update
          if (!heap.pos.has(v)) {
            heap.push(v, alt);
          } else {
            heap.update(v, alt);
          }
        }
      }
    }

    return traceSteps;
  }

  /**
   * Get all nodes in the graph.
   * @returns {Set} Set of node identifiers
   */
  getNodes() {
    return new Set(this.nodes);
  }

  /**
   * Check if the graph has an edge from u to v.
   * @param {string} u - Source node
   * @param {string} v - Target node
   * @returns {boolean}
   */
  hasEdge(u, v) {
    if (!this.adj.has(u)) return false;
    return this.adj.get(u).has(v);
  }

  /**
   * Get the weight of the edge from u to v, or Infinity if no edge exists.
   * @param {string} u - Source node
   * @param {string} v - Target node
   * @returns {number}
   */
  getEdgeWeight(u, v) {
    if (!this.adj.has(u)) return Infinity;
    return this.adj.get(u).get(v) || Infinity;
  }

  /**
   * Toggle the graph as directed or undirected.
   * Existing edges are re-interpreted.
   * @param {boolean} directed - true for directed, false for undirected
   */
  setDirected(directed) {
    this.undirected = !directed;
    // Rebuild adjacency: for undirected, ensure mutual edges exist
    if (!directed) {
      // Ensure all existing edges are bidirectional
      for (const [u, neighbors] of this.adj) {
        for (const [v, weight] of neighbors) {
          if (!this.adj.has(v) || !this.adj.get(v).has(u)) {
            this.adj.get(v).set(u, weight);
          }
        }
      }
    } else {
      // In directed mode, keep only explicitly added directions.
      // Users are responsible for managing edge directions via addEdge(u, v, weight, true).
    }
  }
}

/**
 * Default export for easy usage: new TravelOdysseyDijkstraRouter()
 */
export default TravelOdysseyDijkstraRouter;