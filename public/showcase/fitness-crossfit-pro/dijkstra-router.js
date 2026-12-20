/**
 * FitnessCrossfitPro Dijkstra Shortest-Path Router
 * Weighted directed/undirected graph with binary min-priority queue,
 * path reconstruction, and interactive SVG visualization.
 */

// ---- Binary Min-Priority Queue ----

/**
 * Min-heap based priority queue where lower numeric values have higher precedence.
 * Stores entries as [priority, uniqueSequence, value] tuples for stable ordering.
 */
class FitnessCrossfitProMinPQ {
  constructor() {
    this._heap = []; // Array of [priority, sequence, value]
    this._sequence = 0; // Monotonic tiebreaker
  }

  /**
   * Returns whether the priority queue is empty.
   * @returns {boolean}
   */
  get isEmpty() {
    return this._heap.length === 0;
  }

  /**
   * Returns the number of items in the priority queue.
   * @returns {number}
   */
  get size() {
    return this._heap.length;
  }

  /**
   * Enqueue a value with the given priority.
   * Lower priority number = higher precedence.
   * @param {number} priority
   * @param {*} value
   * @returns {boolean} true if enqueued
   */
  enqueue(priority, value) {
    const sequence = this._sequence++;
    this._heap.push([priority, sequence, value]);
    this._bubbleUp(this._heap.length - 1);
    return true;
  }

  /**
   * Return the highest-priority value without removing it.
   * @returns {Object|null} { priority, value } or null if empty
   */
  peek() {
    if (this.isEmpty) return null;
    const [priority, , value] = this._heap[0];
    return { priority, value };
  }

  /**
   * Remove and return the highest-priority value.
   * @returns {Object|null} { priority, value } or null if empty
   */
  dequeue() {
    if (this.isEmpty) return null;

    const [priority, , value] = this._heap[0];
    const last = this._heap.pop();

    if (!this.isEmpty) {
      this._heap[0] = last;
      this._bubbleDown(0);
    }

    return { priority, value };
  }

  // ---- Internal binary heap helpers (min-heap) ----

  _bubbleUp(index) {
    const heap = this._heap;
    const element = heap[index];

    while (index > 0) {
      const parentIndex = Math.floor((index - 1) / 2);
      const parent = heap[parentIndex];

      // Min-heap: lower priority number wins; tiebreak by lower sequence
      const shouldSwap =
        element[0] < parent[0] || (element[0] === parent[0] && element[1] < parent[1]);

      if (shouldSwap) {
        heap[index] = parent;
        index = parentIndex;
      } else {
        break;
      }
    }
    heap[index] = element;
  }

  _bubbleDown(index) {
    const heap = this._heap;
    const length = heap.length;

    while (true) {
      let smallest = index;
      const leftChildIndex = 2 * index + 1;
      const rightChildIndex = 2 * index + 2;

      if (leftChildIndex < length) {
        const left = heap[leftChildIndex];
        const leftHasHigherPriority =
          left[0] < heap[smallest][0] ||
          (left[0] === heap[smallest][0] && left[1] < heap[smallest][1]);
        if (leftHasHigherPriority) {
          smallest = leftChildIndex;
        }
      }

      if (rightChildIndex < length) {
        const right = heap[rightChildIndex];
        const rightHasHigherPriority =
          right[0] < heap[smallest][0] ||
          (right[0] === heap[smallest][0] && right[1] < heap[smallest][1]);
        if (rightHasHigherPriority) {
          smallest = rightChildIndex;
        }
      }

      if (smallest !== index) {
        [heap[index], heap[smallest]] = [heap[smallest], heap[index]];
        index = smallest;
      } else {
        break;
      }
    }
  }
}

// ---- Dijkstra Router Module ----

/**
 * FitnessCrossfitProDijkstraRouter - Weighted graph shortest-path engine
 * with binary min-priority queue, path reconstruction, and step tracing.
 */
export class FitnessCrossfitProDijkstraRouter {
  /**
   * Creates a new Dijkstra router.
   * @param {Object} [options] - Configuration options
   * @param {boolean} [options.directed=false] - Whether the graph is directed
   * @param {number} [options.infinity=Infinity] - Value to represent unreachable nodes
   */
  constructor({ directed = false, infinity = Infinity } = {}) {
    this._directed = directed;
    this._infinity = infinity;
    this._adj = new Map(); // node -> Map(neighbor -> weight)
    this._nodes = new Set(); // all known nodes
  }

  /**
   * Add a weighted edge from node u to node v.
   * For undirected graphs, also adds v -> u with the same weight.
   * @param {string} u - Source node identifier
   * @param {string} v - Destination node identifier
   * @param {number} weight - Edge weight (must be non-negative)
   * @returns {this} This instance for chaining
   * @throws {RangeError} If weight is negative
   */
  addEdge(u, v, weight) {
    if (weight < 0) {
      throw new RangeError('Negative edge weight is not supported in Dijkstra\'s algorithm. Use absolute values or consider Bellman-Ford.');
    }

    if (!this._adj.has(u)) this._adj.set(u, new Map());
    this._adj.get(u).set(v, weight);

    this._nodes.add(u);
    this._nodes.add(v);

    if (!this._directed) {
      if (!this._adj.has(v)) this._adj.set(v, new Map());
      this._adj.get(v).set(u, weight);
    }

    return this;
  }

  /**
   * Find the shortest path from start to end using Dijkstra's algorithm.
   * @param {string} start - Starting node identifier
   * @param {string} end - Target node identifier
   * @returns {Object} Result object with:
   *   - distance: number (total shortest distance, or Infinity if unreachable)
   *   - path: Array<string> (sequence of node IDs from start to end, or empty if unreachable)
   *   - visited: Array<string> (order of visited nodes during execution)
   *   - stepTrace: Array<Array<string>> (state snapshots at each PQ step)
   */
  findShortestPath(start, end) {
    if (!this._nodes.has(start) || !this._nodes.has(end)) {
      return {
        distance: this._infinity,
        path: [],
        visited: [],
        stepTrace: [],
      };
    }

    const distances = new Map(); // node -> shortest known distance
    const previous = new Map(); // node -> previous node on shortest path
    const visited = []; // order of node visits
    const stepTrace = []; // snapshots after each PQ dequeue

    // Initialize distances to infinity
    for (const node of this._nodes) {
      distances.set(node, this._infinity);
    }
    distances.set(start, 0);

    const pq = new FitnessCrossfitProMinPQ();
    pq.enqueue(0, start);

    // Track which nodes have been finalized
    const finalized = new Set();

    while (!pq.isEmpty) {
      const { priority, value: current } = pq.dequeue();

      // Skip if we've already finalized this node with a better distance
      if (finalized.has(current)) continue;
      if (distances.get(current) < priority) continue; // stale entry

      visited.push(current);
      finalized.add(current);

      // Snapshot current state for step tracing
      stepTrace.push(new Map(distances));

      if (current === end) break; // reached target

      const neighbors = this._adj.get(current) || new Map();

      for (const [neighbor, weight] of neighbors) {
        if (finalized.has(neighbor)) continue;

        const alt = distances.get(current) + weight;
        if (alt < distances.get(neighbor)) {
          distances.set(neighbor, alt);
          previous.set(neighbor, current);
          pq.enqueue(alt, neighbor);
        }
      }
    }

    // Reconstruct path
    const path = [];
    let node = end;
    while (node !== undefined) {
      path.unshift(node);
      if (node === start) break;
      node = previous.get(node);
    }

    // If the end node was never reached from start
    const distance = distances.get(end);
    if (distance === this._infinity || (path.length > 0 && path[0] !== start)) {
      return {
        distance: this._infinity,
        path: [],
        visited: visited.filter(n => n === start || n === end ? n : []),
        stepTrace: [],
      };
    }

    return {
      distance,
      path,
      visited,
      stepTrace,
    };
  }

  /**
   * Get the step-by-step trace from a previous findShortestPath call.
   * @param {string} start - The start node used in the original search
   * @returns {Array<Object>} Array of step objects { distanceMap: Map, visited: Array<string>, pqSize: number }
   *   OR returns the stepTrace from the most recent findShortestPath call.
   *   This method exists for API completeness; actual trace data comes from findShortestPath.
   *   @deprecated Use findShortestPath which returns stepTrace directly.
   */
  getStepTrace(start) {
    // This is primarily for API completeness; findShortestPath returns stepTrace natively.
    // If you need retroactive tracing, store the result from findShortestPath.
    return [];
  }

  /**
   * Get all known nodes.
   * @returns {Set<string>}
   */
  getNodes() {
    return new Set(this._nodes);
  }

  /**
   * Get whether the graph is directed.
   * @returns {boolean}
   */
  isDirected() {
    return this._directed;
  }

  /**
   * Get the infinity value used for unreachable nodes.
   * @returns {number}
   */
  getInfinity() {
    return this._infinity;
  }
}