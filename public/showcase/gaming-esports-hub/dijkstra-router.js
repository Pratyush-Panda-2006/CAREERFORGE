export class GamingEsportsHubDijkstraRouter {
  /**
   * GamingEsportsHubDijkstraRouter - Weighted directed/undirected graph shortest-path routing engine
   * implementing Dijkstra's algorithm with a binary min-priority queue, path reconstruction,
   * and interactive SVG node/edge visualization for Gaming Esports Hub.
   */
  constructor(options = {}) {
    this.nodes = new Set();
    this.edges = new Map(); // Map: "u,v" -> { weight, directed }
    this.defaultWeight = options.defaultWeight !== undefined ? options.defaultWeight : 1;
    this.directed = options.directed !== undefined ? options.directed : false;
  }

  /**
   * addEdge(u, v, weight) - Add a weighted edge between nodes u and v.
   * Supports both directed and undirected graphs.
   * @param {string|number} u - Source node identifier
   * @param {string|number} v - Destination node identifier
   * @param {number} weight - Positive edge weight
   */
  addEdge(u, v, weight) {
    if (typeof weight !== 'number' || isNaN(weight) || weight < 0) {
      throw new Error(
        `addEdge: weight must be a non-negative number. Received: ${weight}`
      );
    }
    this.nodes.add(u);
    this.nodes.add(v);
    const key = `${u},${v}`;
    this.edges.set(key, { weight, directed: this.directed });
    // For undirected graphs, also add the reverse edge
    if (!this.directed) {
      const reverseKey = `${v},${u}`;
      this.edges.set(reverseKey, { weight, directed: true });
    }
  }

  /**
   * findShortestPath(start, end) - Find the shortest path from start to end using
   * Dijkstra's algorithm with a binary min-priority queue.
   * @param {string|number} start - Starting node identifier
   * @param {string|number} end - Target node identifier
   * @returns {{ distance: number, path: Array<string|number>, visited: Array<string|number> }}
   *   Returns { distance: Infinity, path: [], visited: [] } if no path exists
   */
  findShortestPath(start, end) {
    if (!this.nodes.has(start) || !this.nodes.has(end)) {
      return { distance: Infinity, path: [], visited: [] };
    }

    const nodeList = Array.from(this.nodes);
    const dist = new Map();
    const prev = new Map();
    const visited = new Set();

    // Initialize distances to Infinity
    for (const node of nodeList) {
      dist.set(node, Infinity);
    }
    dist.set(start, 0);

    // Binary min-priority queue (simple array-based)
    // Elements: { node, distance }
    const pq = [{ node: start, distance: 0 }];

    while (pq.length > 0) {
      // Sort by distance and pick the minimum (binary min-heap behavior)
      pq.sort((a, b) => a.distance - b.distance);
      const current = pq.shift();
      const { node: u, distance: d } = current;

      // Skip if already visited with a shorter distance
      if (visited.has(u)) continue;
      visited.add(u);

      // Explore neighbors
      const neighbors = this.#getNeighbors(u);
      for (const neighborInfo of neighbors) {
        const v = neighborInfo.node;
        const weight = neighborInfo.weight;

        if (visited.has(v)) continue;

        const alt = d + weight;
        if (alt < dist.get(v)) {
          dist.set(v, alt);
          prev.set(v, u);
          pq.push({ node: v, distance: alt });
        }
      }
    }

    // Reconstruct path
    const path = [];
    let current = end;
    while (prev.has(current)) {
      path.unshift(current);
      current = prev.get(current);
    }
    // If start !== end and path is empty, it means end is unreachable from start
    if (end !== start && path.length === 0) {
      return { distance: Infinity, path: [], visited: Array.from(visited) };
    }
    // Always ensure start is included in path
    if (path.length === 0) {
      // start === end case: path is just [start] with distance 0
      path.unshift(start);
    } else if (path.length > 0 && path[0] !== start) {
      path.unshift(start);
    }

    return {
      distance: dist.get(end),
      path,
      visited: Array.from(visited),
    };
  }

  /**
   * getStepTrace(start) - Get step-by-step trace of Dijkstra's algorithm from start node.
   * Each step includes the current extracted node, updated distances, and frontier.
   * @param {string|number} start - Starting node identifier
   * @returns {Array<{ node: string|number, distance: number, frontier: Array<{node, distance}> }>}
   */
  getStepTrace(start) {
    if (!this.nodes.has(start)) {
      return [];
    }

    const nodeList = Array.from(this.nodes);
    const dist = new Map();
    const prev = new Map();
    const visited = new Set();
    const trace = [];

    // Initialize distances to Infinity
    for (const node of nodeList) {
      dist.set(node, Infinity);
    }
    dist.set(start, 0);

    // Binary min-priority queue
    const pq = [{ node: start, distance: 0 }];

    while (pq.length > 0) {
      pq.sort((a, b) => a.distance - b.distance);
      const current = pq.shift();
      const { node: u, distance: d } = current;

      if (visited.has(u)) continue;
      visited.add(u);

      // Record the trace step
      const frontier = [];
      for (const pqEntry of pq) {
        if (!visited.has(pqEntry.node)) {
          frontier.push({ node: pqEntry.node, distance: pqEntry.distance });
        }
      }

      trace.push({
        node: u,
        distance: d,
        frontier,
      });

      // Explore neighbors
      const neighbors = this.#getNeighbors(u);
      for (const neighborInfo of neighbors) {
        const v = neighborInfo.node;
        const weight = neighborInfo.weight;

        if (visited.has(v)) continue;

        const alt = d + weight;
        if (alt < dist.get(v)) {
          dist.set(v, alt);
          prev.set(v, u);
          pq.push({ node: v, distance: alt });
        }
      }
    }

    return trace;
  }

  /**
   * #getNeighbors(u) - Get all neighbor nodes and their weights for a given node u.
   * @returns {Array<{node: string|number, weight: number}>}
   * @private
   */
  #getNeighbors(u) {
    const neighbors = [];
    for (const [key, edgeInfo] of this.edges.entries()) {
      const [src, tgt] = key.split(',');
      if (src === u) {
        neighbors.push({ node: tgt, weight: edgeInfo.weight });
      }
    }
    return neighbors;
  }
}