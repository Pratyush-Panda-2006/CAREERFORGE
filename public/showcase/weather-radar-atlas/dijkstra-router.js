/**
 * ATLAS-METEO (weather-radar-atlas) — Dijkstra Shortest-Path Router
 * Implements Dijkstra's algorithm with a binary min-priority queue,
 * path reconstruction, and interactive SVG node/edge visualization.
 */

// ── typed utility ──────────────────────────────────────────────────

/** Compare two numbers for min-heap; return true if a should come before b. */
const minCompare = (a, b) => a < b;

/** Simple binary min-priority queue using a sorted array. */
class MinPriorityQueue {
  /** Wrap a numeric priority with an item key. */
  constructor() {
    this._heap = []; // array of { priority: number, key: string }
  }

  /** Insert an item with the given priority. */
  enqueue(key, priority) {
    this._heap.push({ priority, key });
    this._siftUp(this._heap.length - 1);
  }

  /** Return and remove the minimum-priority item, or null if empty. */
  dequeue() {
    if (this._heap.length === 0) return null;
    const top = this._heap[0];
    const bottom = this._heap.pop();
    if (this._heap.length > 0) {
      this._heap[0] = bottom;
      this._siftDown(0);
    }
    return top.key;
  }

  /** Return the minimum-priority key without removal, or null if empty. */
  peek() {
    return this._heap.length > 0 ? this._heap[0].key : null;
  }

  /** Return whether the queue is empty. */
  get isEmpty() {
    return this._heap.length === 0;
  }

  /** Sift element at index i upward until heap property is restored. */
  _siftUp(i) {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (minCompare(this._heap[i].priority, this._heap[parent].priority)) {
        [this._heap[i], this._heap[parent]] = [this._heap[parent], this._heap[i]];
        i = parent;
      } else {
        break;
      }
    }
  }

  /** Sift element at index i downward until heap property is restored. */
  _siftDown(i) {
    const lastIdx = this._heap.length - 1;
    while (true) {
      let smallest = i;
      const left = 2 * i + 1;
      const right = 2 * i + 2;

      if (left <= lastIdx && minCompare(this._heap[left].priority, this._heap[smallest].priority)) {
        smallest = left;
      }
      if (right <= lastIdx && minCompare(this._heap[right].priority, this._heap[smallest].priority)) {
        smallest = right;
      }
      if (smallest !== i) {
        [this._heap[i], this._heap[smallest]] = [this._heap[smallest], this._heap[i]];
        i = smallest;
      } else {
        break;
      }
    }
  }
}

// ── core router class ──────────────────────────────────────────────

/**
 * Weighted directed/undirected graph shortest-path router using Dijkstra's algorithm.
 */
export class WeatherRadarAtlasDijkstraRouter {
  /**
   * Create a new router.
   * @param {Object} [options] - Construction options.
   * @param {boolean} [options.undirected=false] - Whether edges are added as undirected.
   */
  constructor(options = {}) {
    this._undirected = !!options.undirected;
    this._adj = new Map(); // node -> Map(neighbor -> weight)
    this._nodes = new Set(); // all known nodes
  }

  /**
   * Add a directed (or undirected) edge from u to v with the given weight.
   * @param {string} u - Source node identifier.
   * @param {string} v - Destination node identifier.
   * @param {number} weight - Positive edge weight.
   * @throws {Error} If weight is negative.
   */
  addEdge(u, v, weight) {
    if (typeof weight !== 'number' || !Number.isFinite(weight)) {
      throw new Error(`Invalid weight: expected finite number, got ${weight}`);
    }
    if (weight < 0) {
      throw new Error(`Negative weight not allowed: ${weight}. Dijkstra requires non-negative weights.`);
    }

    if (!this._adj.has(u)) this._adj.set(u, new Map());
    if (!this._adj.has(v)) this._adj.set(v, new Map());

    this._adj.get(u).set(v, weight);
    this._nodes.add(u);
    this._nodes.add(v);

    if (this._undirected) {
      this._adj.get(v).set(u, weight);
    }
  }

  /**
   * Compute the shortest-path distance map from a start node using Dijkstra
   * with a binary min-priority queue.
   * @param {string} start - The source node.
   * @returns {Map<string, number>} Map of node -> shortest distance from start.
   * @throws {Error} If start node is not in the graph.
   */
  _computeDistanceMap(start) {
    if (!this._nodes.has(start)) {
      throw new Error(`Start node "${start}" not found in graph.`);
    }

    const dist = new Map();
    const pq = new MinPriorityQueue();

    // Initialize: distance to start is 0, enqueue all nodes
    for (const node of this._nodes) {
      dist.set(node, Infinity);
    }
    dist.set(start, 0);
    pq.enqueue(start, 0);

    while (!pq.isEmpty) {
      const u = pq.dequeue();
      if (u === null) break;

      const uDist = dist.get(u);
      if (uDist === Infinity) break; // remaining nodes are unreachable

      const neighbors = this._adj.get(u) || new Map();
      for (const [v, weight] of neighbors) {
        if (weight < 0) {
          // Guard: should never happen due to addEdge validation, but keep for safety
          continue;
        }
        const alt = uDist + weight;
        const vDist = dist.get(v);

        if (alt < vDist) {
          dist.set(v, alt);
          pq.enqueue(v, alt);
        }
      }
    }

    return dist;
  }

  /**
   * Reconstruct the shortest-path tree from start to all reachable nodes.
   * @param {string} start - The source node.
   * @param {Map<string, number>} dist - Distance map from _computeDistanceMap.
   * @returns {Map<string, string>} Map of node -> previous node on shortest path from start.
   */
  _reconstructPathTree(start, dist) {
    const prev = new Map();

    // Walk through edges to find predecessors that satisfy the distance relationship
    for (const u of this._nodes) {
      const neighbors = this._adj.get(u) || new Map();
      for (const [v, weight] of neighbors) {
        const uDist = dist.get(u);
        const vDist = dist.get(v);
        if (uDist !== Infinity && vDist !== Infinity && uDist + weight === vDist) {
          // Ensure we keep the first (or any valid) predecessor
          if (!prev.has(v)) {
            prev.set(v, u);
          }
        }
      }
    }

    return prev;
  }

  /**
   * Reconstruct the path from start to a target node using the predecessor map.
   * @param {string} start - The source node.
   * @param {string} target - The destination node.
   * @param {Map<string, string>} prev - Predecessor map from _reconstructPathTree.
   * @returns {Array<string>} Array of node IDs from start to target, or empty array if unreachable.
   */
  _reconstructPath(start, target, prev) {
    if (!prev.has(target)) {
      return []; // unreachable
    }

    const path = [];
    let node = target;
    while (node !== start) {
      path.unshift(node);
      node = prev.get(node);
      if (node === undefined) {
        return []; // broken path
      }
    }
    path.unshift(start);
    return path;
  }

  /**
   * Find the shortest path from start to end node.
   * @param {string} start - The source node identifier.
   * @param {string} end - The target node identifier.
   * @returns {{ distance: number, path: Array<string> }} Object with total distance and path array.
   * @throws {Error} If start or end node is not in the graph.
   */
  findShortestPath(start, end) {
    // Handle start === end case: distance is 0, path is just [start]
    if (start === end) {
      if (!this._nodes.has(start)) {
        throw new Error(`Start node "${start}" not found in graph.`);
      }
      return { distance: 0, path: [start] };
    }

    const dist = this._computeDistanceMap(start);
    const prev = this._reconstructPathTree(start, dist);
    const path = this._reconstructPath(start, end, prev);
    const distance = dist.get(end);

    return {
      distance: isFinite(distance) ? distance : Infinity,
      path,
    };
  }

  /**
   * Get a step-by-step execution trace of Dijkstra's algorithm from the start node.
   * Each step records the current frontier, visited nodes, and tentative distances,
   * enabling step-by-step visual rendering.
   * @param {string} start - The source node to start from.
   * @returns {Array<Object>} Array of step objects, each containing:
   *   - `visited`: Set of node IDs already finalized (distance settled)
   *   - `frontier`: Set of node IDs in the priority queue (tentative)
   *   - `distances`: Map of node ID -> tentative distance from start
   *   - `current`: The node currently being processed (or null if complete)
   *   - `finished`: Whether the algorithm has completed
   */
  getStepTrace(start) {
    if (!this._nodes.has(start)) {
      throw new Error(`Start node "${start}" not found in graph.`);
    }

    const dist = new Map();
    const visited = new Set();
    const prev = new Map();
    const trace = [];

    const pq = new MinPriorityQueue();
    dist.set(start, 0);
    pq.enqueue(start, 0);

    // Collect all node IDs for distances init
    for (const node of this._nodes) {
      dist.set(node, Infinity);
    }
    dist.set(start, 0);

    // Helper to snapshot current state
    const snapshot = () => {
      const frontierSet = new Set();
      for (const node of this._nodes) {
        if (!visited.has(node) && dist.get(node) < Infinity) {
          frontierSet.add(node);
        }
      }
      // current is the node being processed in this step;
      // for the initial snapshot before any dequeue, it's the start node
      const current = visited.has(start) && trace.length === 0 ? null : start;
      return {
        visited: new Set(visited),
        frontier: frontierSet,
        distances: new Map(dist),
        current,
        finished: visited.size >= this._nodes.size || pq.isEmpty,
      };
    };

    // Initial snapshot (before any dequeue)
    trace.push(snapshot());

    while (!pq.isEmpty) {
      const u = pq.dequeue();
      if (u === null) break;

      // Record the node being processed BEFORE marking it visited.
      // This ensures stepCurrent reflects the node being dequeued/finalized.
      const stepCurrent = u;

      // Mark visited when we dequeue (distance is finalized)
      if (!visited.has(u)) {
        visited.add(u);
      }

      // Explore neighbors
      const neighbors = this._adj.get(u) || new Map();
      for (const [v, weight] of neighbors) {
        if (weight < 0) continue; // safety guard

        const alt = dist.get(u) + weight;
        const vDist = dist.get(v);

        if (alt < vDist) {
          dist.set(v, alt);
          prev.set(v, u);
          pq.enqueue(v, alt);
        }
      }

      // Snapshot after processing this node's edges
      trace.push({
        visited: new Set(visited),
        frontier: this._computeFrontier(dist, visited),
        distances: new Map(dist),
        current: stepCurrent,
        finished: false,
      });
    }

    // Final finished state (after queue is exhausted)
    trace.push({
      visited: new Set(visited),
      frontier: new Set(),
      distances: new Map(dist),
      current: null,
      finished: true,
    });

    return trace;
  }

  /** Compute the frontier set from distances and visited set. */
  _computeFrontier(dist, visited) {
    const front = new Set();
    for (const node of this._nodes) {
      if (!visited.has(node) && dist.get(node) < Infinity) {
        front.add(node);
      }
    }
    return front;
  }

  /** Compute the frontier set from distances and visited set. */
  _computeFrontier(dist, visited) {
    const front = new Set();
    for (const node of this._nodes) {
      if (!visited.has(node) && dist.get(node) < Infinity) {
        front.add(node);
      }
    }
    return front;
  }

  /** Get all known nodes. */
  getNodes() {
    return Array.from(this._nodes);
  }

  /** Get whether the graph is treated as undirected. */
  getUndirected() {
    return this._undirected;
  }
}