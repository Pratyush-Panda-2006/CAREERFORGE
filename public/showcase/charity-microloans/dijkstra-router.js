/**
 * MICRO-IMPACT // Charity Microloans Weighted Graph Dijkstra Router
 *
 * Pure ES module implementing:
 *  - Binary Min-Priority Queue (MinPriorityQueue)
 *  - Directed & Undirected weighted graph routing engine (CharityMicroloansDijkstraRouter)
 *  - Step-by-step execution trace snapshots for visualization & debugging
 *  - Optional interactive SVG visualizer controller (auto-initialized in browser only)
 *
 * Zero external dependencies. Safe to import directly in Node.js (node:test).
 */

/**
 * Format a numeric edge weight or distance cleanly for UI display.
 * @param {number} value
 * @returns {string}
 */
export function formatCost(value) {
  if (!Number.isFinite(value)) return '∞';
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Binary Min-Heap Priority Queue with FIFO tie-breaking on equal priorities.
 * Supports O(log n) push and pop, O(1) peek.
 */
export class MinPriorityQueue {
  constructor() {
    /** @type {Array<{ item: any, priority: number, seq: number }>} */
    this._heap = [];
    this._seq = 0;
  }

  /** @returns {number} */
  get size() {
    return this._heap.length;
  }

  /** @returns {boolean} */
  isEmpty() {
    return this._heap.length === 0;
  }

  /**
   * Insert an item with a numeric priority.
   * @param {any} item
   * @param {number} priority
   */
  push(item, priority) {
    if (typeof priority !== 'number' || Number.isNaN(priority)) {
      throw new TypeError(`Priority must be a valid number, received ${priority}`);
    }
    const entry = { item, priority, seq: this._seq++ };
    this._heap.push(entry);
    this._siftUp(this._heap.length - 1);
  }

  /**
   * Remove and return the lowest-priority entry, or null when empty.
   * @returns {{ item: any, priority: number } | null}
   */
  pop() {
    if (this._heap.length === 0) return null;
    const min = this._heap[0];
    const last = this._heap.pop();
    if (this._heap.length > 0 && last) {
      this._heap[0] = last;
      this._siftDown(0);
    }
    return { item: min.item, priority: min.priority };
  }

  /**
   * Peek at the lowest-priority entry without removing it.
   * @returns {{ item: any, priority: number } | null}
   */
  peek() {
    if (this._heap.length === 0) return null;
    return { item: this._heap[0].item, priority: this._heap[0].priority };
  }

  /**
   * Return a sorted copy of the current heap entries without mutating state.
   * @returns {Array<{ item: any, priority: number }>}
   */
  toSortedArray() {
    return this._heap
      .slice()
      .sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.seq - b.seq))
      .map(({ item, priority }) => ({ item, priority }));
  }

  /** @param {number} idx */
  _compare(a, b) {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.seq - b.seq;
  }

  /** @param {number} index */
  _siftUp(index) {
    let i = index;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this._compare(this._heap[i], this._heap[parent]) < 0) {
        const tmp = this._heap[i];
        this._heap[i] = this._heap[parent];
        this._heap[parent] = tmp;
        i = parent;
      } else {
        break;
      }
    }
  }

  /** @param {number} index */
  _siftDown(index) {
    let i = index;
    const len = this._heap.length;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;

      if (left < len && this._compare(this._heap[left], this._heap[smallest]) < 0) {
        smallest = left;
      }
      if (right < len && this._compare(this._heap[right], this._heap[smallest]) < 0) {
        smallest = right;
      }
      if (smallest !== i) {
        const tmp = this._heap[i];
        this._heap[i] = this._heap[smallest];
        this._heap[smallest] = tmp;
        i = smallest;
      } else {
        break;
      }
    }
  }
}

/**
 * Validate a node identifier.
 * @param {string} id
 * @param {string} role
 * @returns {string}
 */
function normalizeNodeId(id, role = 'node') {
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new TypeError(`Invalid ${role} id: expected a non-empty string.`);
  }
  return id.trim();
}

/**
 * Validate an edge weight against Dijkstra's non-negative requirement.
 * @param {number} weight
 * @returns {number}
 */
function validateWeight(weight) {
  if (typeof weight !== 'number' || !Number.isFinite(weight)) {
    throw new RangeError(`Invalid edge weight "${weight}": expected a finite non-negative number.`);
  }
  if (weight < 0) {
    throw new RangeError(
      `Negative edge weight (${weight}) is not allowed in Dijkstra's algorithm.`
    );
  }
  return weight;
}

/**
 * Clone a Map<string, any> into a plain object for immutable snapshots.
 * @param {Map<string, any>} map
 * @returns {Record<string, any>}
 */
function mapToObject(map) {
  const obj = {};
  for (const [k, v] of map.entries()) {
    obj[k] = v;
  }
  return obj;
}

/**
 * Weighted directed/undirected graph shortest-path routing engine
 * powered by Dijkstra's algorithm with a binary min-priority queue.
 */
export class CharityMicroloansDijkstraRouter {
  /**
   * @param {{ directed?: boolean } | boolean} [options]
   */
  constructor(options = {}) {
    if (typeof options === 'boolean') {
      this.directed = options;
    } else {
      this.directed = Boolean(options?.directed);
    }
    /** @type {Map<string, { id: string, label: string, region: string, role: string, x?: number, y?: number }>} */
    this.nodes = new Map();
    /** @type {Map<string, Map<string, { weight: number, channel: string }>>} */
    this.adjacency = new Map();
  }

  /**
   * Register or update a graph vertex (lending hub / corridor relay).
   * @param {string} id
   * @param {object} [meta]
   * @returns {CharityMicroloansDijkstraRouter}
   */
  addNode(id, meta = {}) {
    const key = normalizeNodeId(id, 'node');
    const existing = this.nodes.get(key) || {
      id: key,
      label: key,
      region: 'Global Corridor',
      role: 'relay'
    };
    this.nodes.set(key, { ...existing, ...meta, id: key });
    if (!this.adjacency.has(key)) {
      this.adjacency.set(key, new Map());
    }
    return this;
  }

  /**
   * Check whether a node exists in the graph.
   * @param {string} id
   * @returns {boolean}
   */
  hasNode(id) {
    return this.nodes.has(id);
  }

  /**
   * Get metadata for a node, or null.
   * @param {string} id
   */
  getNode(id) {
    const node = this.nodes.get(id);
    return node ? { ...node } : null;
  }

  /**
   * Get all registered nodes as an array of metadata objects.
   */
  getNodes() {
    return Array.from(this.nodes.values()).map((n) => ({ ...n }));
  }

  /**
   * Remove a node and all incident edges.
   * @param {string} id
   * @returns {boolean}
   */
  removeNode(id) {
    if (!this.nodes.has(id)) return false;
    this.nodes.delete(id);
    this.adjacency.delete(id);
    for (const neighbors of this.adjacency.values()) {
      neighbors.delete(id);
    }
    return true;
  }

  /**
   * Add or update a weighted corridor edge between u and v.
   * Throws RangeError for negative, NaN, or infinite weights.
   * @param {string} u
   * @param {string} v
   * @param {number} weight
   * @param {{ channel?: string }} [meta]
   * @returns {CharityMicroloansDijkstraRouter}
   */
  addEdge(u, v, weight, meta = {}) {
    const from = normalizeNodeId(u, 'source node');
    const to = normalizeNodeId(v, 'target node');
    const validWeight = validateWeight(weight);

    if (!this.nodes.has(from)) this.addNode(from);
    if (!this.nodes.has(to)) this.addNode(to);

    const edgeData = {
      weight: validWeight,
      channel: meta.channel || 'FX Corridor'
    };

    this.adjacency.get(from).set(to, edgeData);
    if (!this.directed && from !== to) {
      this.adjacency.get(to).set(from, { ...edgeData });
    }
    return this;
  }

  /**
   * Update the weight of an existing edge. Throws if edge does not exist.
   * @param {string} u
   * @param {string} v
   * @param {number} weight
   * @returns {CharityMicroloansDijkstraRouter}
   */
  updateEdgeWeight(u, v, weight) {
    const validWeight = validateWeight(weight);
    const fromMap = this.adjacency.get(u);
    if (!fromMap || !fromMap.has(v)) {
      throw new Error(`Edge (${u} -> ${v}) does not exist.`);
    }
    const existing = fromMap.get(v);
    fromMap.set(v, { ...existing, weight: validWeight });
    if (!this.directed && u !== v) {
      const toMap = this.adjacency.get(v);
      if (toMap && toMap.has(u)) {
        toMap.set(u, { ...existing, weight: validWeight });
      }
    }
    return this;
  }

  /**
   * Remove an edge between u and v (and reverse if undirected).
   * @param {string} u
   * @param {string} v
   * @returns {boolean}
   */
  removeEdge(u, v) {
    const fromMap = this.adjacency.get(u);
    if (!fromMap || !fromMap.has(v)) return false;
    fromMap.delete(v);
    if (!this.directed && u !== v) {
      const toMap = this.adjacency.get(v);
      if (toMap) toMap.delete(u);
    }
    return true;
  }

  /**
   * Get an edge between u and v, or null if absent.
   * @param {string} u
   * @param {string} v
   * @returns {{ from: string, to: string, weight: number, channel: string } | null}
   */
  getEdge(u, v) {
    const entry = this.adjacency.get(u)?.get(v);
    if (!entry) return null;
    return { from: u, to: v, weight: entry.weight, channel: entry.channel };
  }

  /**
   * Return outgoing neighbors for a node.
   * @param {string} u
   * @returns {Array<{ to: string, weight: number, channel: string }>}
   */
  getNeighbors(u) {
    const neighbors = this.adjacency.get(u);
    if (!neighbors) return [];
    const list = [];
    for (const [to, data] of neighbors.entries()) {
      list.push({ to, weight: data.weight, channel: data.channel });
    }
    return list;
  }

  /**
   * Return all unique edges respecting directedness.
   * In undirected mode, each unordered pair is returned once.
   * @returns {Array<{ from: string, to: string, weight: number, channel: string }>}
   */
  getEdges() {
    const result = [];
    const seen = new Set();
    for (const [from, neighbors] of this.adjacency.entries()) {
      for (const [to, data] of neighbors.entries()) {
        if (!this.directed) {
          const key = from < to ? `${from}\0${to}` : `${to}\0${from}`;
          if (seen.has(key)) continue;
          seen.add(key);
        }
        result.push({ from, to, weight: data.weight, channel: data.channel });
      }
    }
    return result;
  }

  /**
   * Clear all vertices and edges.
   * @returns {CharityMicroloansDijkstraRouter}
   */
  clear() {
    this.nodes.clear();
    this.adjacency.clear();
    return this;
  }

  /**
   * Switch between directed and undirected mode cleanly.
   * Re-mirrors existing edges when changing to undirected.
   * @param {boolean} directed
   */
  setDirected(directed) {
    const nextDirected = Boolean(directed);
    if (this.directed === nextDirected) return this;
    const edges = this.getEdges();
    this.directed = nextDirected;
    for (const neighbors of this.adjacency.values()) {
      neighbors.clear();
    }
    for (const edge of edges) {
      this.addEdge(edge.from, edge.to, edge.weight, { channel: edge.channel });
    }
    return this;
  }

  /**
   * Reconstruct the shortest path array from a previous-node map.
   * @param {Map<string, string | null> | Record<string, string | null>} previous
   * @param {string} start
   * @param {string} end
   * @returns {string[]}
   */
  reconstructPath(previous, start, end) {
    const getPrev = (node) =>
      previous instanceof Map ? previous.get(node) ?? null : previous[node] ?? null;

    if (start === end) {
      return this.nodes.has(start) ? [start] : [];
    }

    const path = [];
    let current = end;
    const visitedGuard = new Set();

    while (current !== null && current !== undefined) {
      if (visitedGuard.has(current)) return [];
      visitedGuard.add(current);
      path.push(current);
      if (current === start) {
        path.reverse();
        return path;
      }
      current = getPrev(current);
    }
    return [];
  }

  /**
   * Compute shortest path from start to end using Dijkstra's algorithm
   * backed by a binary min-priority queue.
   * @param {string} start
   * @param {string} end
   */
  findShortestPath(start, end) {
    const distances = new Map();
    const previous = new Map();
    const settled = new Set();
    const visitedOrder = [];

    for (const id of this.nodes.keys()) {
      distances.set(id, Infinity);
      previous.set(id, null);
    }

    if (!this.nodes.has(start) || !this.nodes.has(end)) {
      return {
        start,
        end,
        distance: Infinity,
        totalWeight: Infinity,
        path: [],
        edges: [],
        hops: 0,
        reachable: false,
        found: false,
        visitedOrder,
        distances: mapToObject(distances),
        previous: mapToObject(previous),
        relaxations: 0,
        stalePops: 0,
        pqOperations: 0
      };
    }

    distances.set(start, 0);
    const pq = new MinPriorityQueue();
    pq.push(start, 0);

    let pqOperations = 1;
    let relaxations = 0;
    let stalePops = 0;

    while (!pq.isEmpty()) {
      const popped = pq.pop();
      pqOperations++;
      const { item: u, priority: currentDist } = popped;

      // Lazy deletion: skip outdated heap entries
      if (currentDist > distances.get(u) || settled.has(u)) {
        stalePops++;
        continue;
      }

      settled.add(u);
      visitedOrder.push(u);

      const neighbors = this.adjacency.get(u);
      if (!neighbors) continue;

      for (const [v, edgeData] of neighbors.entries()) {
        if (settled.has(v)) continue;
        const alt = currentDist + edgeData.weight;
        if (alt < distances.get(v)) {
          distances.set(v, alt);
          previous.set(v, u);
          pq.push(v, alt);
          pqOperations++;
          relaxations++;
        }
      }
    }

    const finalDistance = distances.get(end);
    const reachable = Number.isFinite(finalDistance);
    const path = reachable ? this.reconstructPath(previous, start, end) : [];
    const edges = [];

    for (let i = 0; i < path.length - 1; i++) {
      const from = path[i];
      const to = path[i + 1];
      const edgeData = this.adjacency.get(from)?.get(to);
      edges.push({
        from,
        to,
        weight: edgeData ? edgeData.weight : 0,
        channel: edgeData ? edgeData.channel : 'FX Corridor'
      });
    }

    return {
      start,
      end,
      distance: finalDistance,
      totalWeight: finalDistance,
      path,
      edges,
      hops: path.length > 0 ? path.length - 1 : 0,
      reachable,
      found: reachable,
      visitedOrder,
      distances: mapToObject(distances),
      previous: mapToObject(previous),
      relaxations,
      stalePops,
      pqOperations
    };
  }

  /**
   * Compute minimum-hop (unweighted BFS) path for visual comparison against
   * Dijkstra's optimal weighted route.
   * @param {string} start
   * @param {string} end
   */
  findFewestHopsPath(start, end) {
    if (!this.nodes.has(start) || !this.nodes.has(end)) {
      return { path: [], hops: 0, distance: Infinity, reachable: false };
    }
    if (start === end) {
      return { path: [start], hops: 0, distance: 0, reachable: true };
    }

    const queue = [start];
    const seen = new Set([start]);
    const prev = new Map([[start, null]]);

    while (queue.length > 0) {
      const u = queue.shift();
      if (u === end) break;
      const neighbors = this.adjacency.get(u);
      if (!neighbors) continue;
      for (const v of neighbors.keys()) {
        if (!seen.has(v)) {
          seen.add(v);
          prev.set(v, u);
          queue.push(v);
        }
      }
    }

    if (!seen.has(end)) {
      return { path: [], hops: 0, distance: Infinity, reachable: false };
    }
    const path = this.reconstructPath(prev, start, end);
    let totalWeight = 0;
    for (let i = 0; i < path.length - 1; i++) {
      totalWeight += this.adjacency.get(path[i]).get(path[i + 1]).weight;
    }
    return {
      path,
      hops: path.length - 1,
      distance: totalWeight,
      reachable: true
    };
  }

  /**
   * Generate a full step-by-step execution trace of Dijkstra's algorithm
   * starting from `start`, capturing heap state, distances, frontier, and edge relaxations.
   * @param {string} start
   * @param {string | null} [end]
   * @returns {Array<object>}
   */
  getStepTrace(start, end = null) {
    if (!this.nodes.has(start)) {
      throw new Error(`Start node "${start}" does not exist in graph.`);
    }

    const distances = new Map();
    const previous = new Map();
    const settled = new Set();
    const visitedOrder = [];

    for (const id of this.nodes.keys()) {
      distances.set(id, Infinity);
      previous.set(id, null);
    }
    distances.set(start, 0);

    const pq = new MinPriorityQueue();
    pq.push(start, 0);

    let relaxations = 0;
    let stalePops = 0;
    let pqOperations = 1;
    const steps = [];

    const snapshotQueue = () =>
      pq.toSortedArray().map(({ item, priority }) => ({ node: item, priority }));

    const getFrontier = () => {
      const frontier = [];
      for (const [id, d] of distances.entries()) {
        if (!settled.has(id) && Number.isFinite(d)) {
          frontier.push(id);
        }
      }
      return frontier;
    };

    const record = (entry) => {
      steps.push({
        stepIndex: steps.length,
        type: entry.type,
        current: entry.current ?? null,
        neighbor: entry.neighbor ?? null,
        edge: entry.edge ?? null,
        relaxed: Boolean(entry.relaxed),
        oldDist: entry.oldDist ?? null,
        newDist: entry.newDist ?? null,
        visited: visitedOrder.slice(),
        frontier: getFrontier(),
        queue: snapshotQueue(),
        distances: mapToObject(distances),
        previous: mapToObject(previous),
        message: entry.message,
        metrics: {
          visitedCount: settled.size,
          totalNodes: this.nodes.size,
          relaxations,
          stalePops,
          pqOperations,
          queueSize: pq.size
        }
      });
    };

    record({
      type: 'init',
      current: start,
      message: `Initialized Dijkstra from ${start} (dist=0). All other hubs set to ∞.`
    });

    while (!pq.isEmpty()) {
      const popped = pq.pop();
      pqOperations++;
      const { item: u, priority: currentDist } = popped;

      if (currentDist > distances.get(u) || settled.has(u)) {
        stalePops++;
        record({
          type: 'stale',
          current: u,
          oldDist: distances.get(u),
          newDist: currentDist,
          message: `Skipped stale heap entry (${u}, ${formatCost(currentDist)}); settled/better distance is ${formatCost(distances.get(u))}.`
        });
        continue;
      }

      settled.add(u);
      visitedOrder.push(u);

      record({
        type: 'visit',
        current: u,
        newDist: currentDist,
        message: `Popped minimum node ${u} with settled cost ${formatCost(currentDist)}.`
      });

      const neighbors = this.adjacency.get(u);
      if (!neighbors) continue;

      const sortedNeighbors = Array.from(neighbors.entries()).sort((a, b) =>
        a[0].localeCompare(b[0])
      );

      for (const [v, edgeData] of sortedNeighbors) {
        const edgeObj = {
          from: u,
          to: v,
          weight: edgeData.weight,
          channel: edgeData.channel
        };

        if (settled.has(v)) {
          record({
            type: 'skip',
            current: u,
            neighbor: v,
            edge: edgeObj,
            oldDist: distances.get(v),
            newDist: currentDist + edgeData.weight,
            message: `Checked ${u} → ${v} (+${formatCost(edgeData.weight)}): ${v} is already settled.`
          });
          continue;
        }

        const oldDist = distances.get(v);
        const alt = currentDist + edgeData.weight;

        if (alt < oldDist) {
          distances.set(v, alt);
          previous.set(v, u);
          pq.push(v, alt);
          pqOperations++;
          relaxations++;
          record({
            type: 'relax',
            current: u,
            neighbor: v,
            edge: edgeObj,
            relaxed: true,
            oldDist,
            newDist: alt,
            message: `Relaxed ${u} → ${v} (+${formatCost(edgeData.weight)}): ${formatCost(oldDist)} → ${formatCost(alt)}. Enqueued (${v}, ${formatCost(alt)}).`
          });
        } else {
          record({
            type: 'skip',
            current: u,
            neighbor: v,
            edge: edgeObj,
            oldDist,
            newDist: alt,
            message: `No improvement on ${u} → ${v}: ${formatCost(alt)} ≥ ${formatCost(oldDist)}.`
          });
        }
      }
    }

    const shortestPath =
      end && this.nodes.has(end) && Number.isFinite(distances.get(end))
        ? this.reconstructPath(previous, start, end)
        : [];

    const summary =
      end && this.nodes.has(end)
        ? Number.isFinite(distances.get(end))
          ? `Complete! Optimal corridor ${start} → ${end}: ${shortestPath.join(' → ')} (cost ${formatCost(distances.get(end))}).`
          : `Complete! Target ${end} is unreachable from ${start} (distance ∞).`
        : `Complete! Settled ${settled.size} of ${this.nodes.size} hubs from ${start} with ${relaxations} relaxations.`;

    record({
      type: 'complete',
      current: end && this.nodes.has(end) ? end : null,
      message: summary
    });

    return steps;
  }

  /**
   * Export graph structure as a serializable object.
   */
  exportGraph() {
    return {
      directed: this.directed,
      nodes: this.getNodes(),
      edges: this.getEdges()
    };
  }

  /**
   * Load a serialized graph snapshot.
   * @param {{ directed?: boolean, nodes?: Array<object>, edges?: Array<object> }} data
   */
  importGraph(data) {
    this.clear();
    this.directed = Boolean(data.directed);
    for (const node of data.nodes || []) {
      this.addNode(node.id, node);
    }
    for (const edge of data.edges || []) {
      this.addEdge(edge.from, edge.to, edge.weight, { channel: edge.channel });
    }
    return this;
  }
}

/**
 * Curated Charity Microloans routing networks for the interactive visualizer.
 */
export const PRESET_NETWORKS = {
  global: {
    id: 'global',
    name: 'Global Microloan Corridor',
    description: 'Highlights how a 4-hop low-FX corridor beats the 2-hop express wire.',
    directed: false,
    defaultSource: 'NYC',
    defaultTarget: 'KGL',
    nodes: [
      { id: 'NYC', label: 'New York', region: 'Donor Treasury', role: 'source', x: 100, y: 230 },
      { id: 'LON', label: 'London', region: 'EU Clearing', role: 'hub', x: 265, y: 110 },
      { id: 'ZRH', label: 'Zurich', region: 'FX Liquidity', role: 'hub', x: 470, y: 95 },
      { id: 'CAI', label: 'Cairo', region: 'MENA Relay', role: 'relay', x: 645, y: 165 },
      { id: 'NBO', label: 'Nairobi', region: 'M-Pesa Switch', role: 'hub', x: 560, y: 315 },
      { id: 'LAG', label: 'Lagos', region: 'West Africa Pool', role: 'relay', x: 310, y: 350 },
      { id: 'MUM', label: 'Mumbai', region: 'UPI Bridge', role: 'hub', x: 735, y: 345 },
      { id: 'KGL', label: 'Kigali', region: 'Village Co-op', role: 'target', x: 805, y: 215 }
    ],
    edges: [
      { from: 'NYC', to: 'LON', weight: 3, channel: 'ACH → FPS' },
      { from: 'NYC', to: 'LAG', weight: 15, channel: 'Direct SWIFT' },
      { from: 'NYC', to: 'NBO', weight: 21, channel: 'Express Wire' },
      { from: 'LON', to: 'ZRH', weight: 2.5, channel: 'SEPA Bridge' },
      { from: 'LON', to: 'LAG', weight: 9, channel: 'Tier-2 FX' },
      { from: 'ZRH', to: 'CAI', weight: 3.5, channel: 'Zero-Spread Pool' },
      { from: 'ZRH', to: 'NBO', weight: 11, channel: 'Partner Bank' },
      { from: 'CAI', to: 'KGL', weight: 4.5, channel: 'Regional Clearing' },
      { from: 'CAI', to: 'NBO', weight: 6, channel: 'COMESA Rail' },
      { from: 'LAG', to: 'NBO', weight: 7, channel: 'Pan-Africa Mesh' },
      { from: 'NBO', to: 'KGL', weight: 8, channel: 'Mobile Money' },
      { from: 'NBO', to: 'MUM', weight: 5.5, channel: 'Stablecoin Pool' },
      { from: 'MUM', to: 'KGL', weight: 6, channel: 'UPI Settlement' }
    ]
  },
  eastAfrica: {
    id: 'eastAfrica',
    name: 'East Africa Last-Mile Mesh',
    description: 'Directed mobile-money corridors connecting regional hubs to rural cooperatives.',
    directed: true,
    defaultSource: 'NBO',
    defaultTarget: 'JUB',
    nodes: [
      { id: 'NBO', label: 'Nairobi', region: 'Primary Hub', role: 'source', x: 120, y: 230 },
      { id: 'ADD', label: 'Addis', region: 'North Relay', role: 'relay', x: 295, y: 95 },
      { id: 'KMP', label: 'Kampala', region: 'MTN Switch', role: 'hub', x: 345, y: 245 },
      { id: 'DAR', label: 'Dar es Salaam', region: 'Coastal Pool', role: 'hub', x: 365, y: 380 },
      { id: 'KGL', label: 'Kigali', region: 'Rwanda MFI', role: 'relay', x: 565, y: 295 },
      { id: 'LUS', label: 'Lusaka', region: 'South Co-op', role: 'relay', x: 635, y: 395 },
      { id: 'JUB', label: 'Juba', region: 'Field Branch', role: 'target', x: 760, y: 145 }
    ],
    edges: [
      { from: 'NBO', to: 'ADD', weight: 4, channel: 'CBK Corridor' },
      { from: 'NBO', to: 'KMP', weight: 2, channel: 'M-Pesa Direct' },
      { from: 'NBO', to: 'DAR', weight: 6, channel: 'Airtel Money' },
      { from: 'ADD', to: 'JUB', weight: 14, channel: 'Cross-Border' },
      { from: 'KMP', to: 'ADD', weight: 1.5, channel: 'Batch Clearing' },
      { from: 'KMP', to: 'KGL', weight: 2.5, channel: 'EAC Switch' },
      { from: 'KMP', to: 'JUB', weight: 11, channel: 'High-Risk Rail' },
      { from: 'KGL', to: 'JUB', weight: 4, channel: 'Co-op Relay' },
      { from: 'DAR', to: 'KGL', weight: 3.5, channel: 'Regional Pool' },
      { from: 'DAR', to: 'LUS', weight: 5, channel: 'SADC Settlement' },
      { from: 'LUS', to: 'KGL', weight: 2, channel: 'Liquidity Sweep' }
    ]
  },
  disconnected: {
    id: 'disconnected',
    name: 'Disconnected Relief Island',
    description: 'Demonstrates ∞ (Infinity) handling when a rural co-op has no active liquidity rail.',
    directed: false,
    defaultSource: 'NYC',
    defaultTarget: 'TIM',
    nodes: [
      { id: 'NYC', label: 'New York', region: 'Donor Treasury', role: 'source', x: 115, y: 215 },
      { id: 'LIS', label: 'Lisbon', region: 'Bridge Bank', role: 'hub', x: 295, y: 120 },
      { id: 'DKR', label: 'Dakar', region: 'WAEMU Hub', role: 'hub', x: 325, y: 315 },
      { id: 'ACC', label: 'Accra', region: 'Mobile Switch', role: 'relay', x: 525, y: 245 },
      { id: 'TIM', label: 'Timbuktu', region: 'Offline Co-op', role: 'target', x: 750, y: 165 },
      { id: 'GAO', label: 'Gao', region: 'Local Mesh', role: 'relay', x: 750, y: 325 }
    ],
    edges: [
      { from: 'NYC', to: 'LIS', weight: 4, channel: 'Atlantic Wire' },
      { from: 'NYC', to: 'DKR', weight: 11, channel: 'Direct FX' },
      { from: 'LIS', to: 'DKR', weight: 3, channel: 'Euro-CFA Pool' },
      { from: 'LIS', to: 'ACC', weight: 8, channel: 'Partner Rail' },
      { from: 'DKR', to: 'ACC', weight: 2.5, channel: 'Regional Mobile' },
      { from: 'TIM', to: 'GAO', weight: 3, channel: 'Island Sub-Mesh' }
    ]
  }
};

/* ============================================================================
 * Browser SVG Visualizer Controller (skipped cleanly in Node.js test runtime)
 * ============================================================================ */

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_W = 900;
const VIEW_H = 460;
const NODE_RADIUS = 28;

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function createEl(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== '') el.textContent = text;
  return el;
}

function edgeKey(u, v, directed) {
  if (directed) return `${u}->${v}`;
  return u < v ? `${u}--${v}` : `${v}--${u}`;
}

function initVisualizer() {
  const root = document.getElementById('dijkstra-app');
  if (!root) return;

  const els = {
    svg: document.getElementById('graph-svg'),
    edgesLayer: document.getElementById('svg-edges-layer'),
    labelsLayer: document.getElementById('svg-labels-layer'),
    nodesLayer: document.getElementById('svg-nodes-layer'),
    presetSelect: document.getElementById('preset-select'),
    modeUndirected: document.getElementById('mode-undirected'),
    modeDirected: document.getElementById('mode-directed'),
    sourceSelect: document.getElementById('source-select'),
    targetSelect: document.getElementById('target-select'),
    swapBtn: document.getElementById('swap-nodes-btn'),
    toolButtons: document.querySelectorAll('[data-tool]'),
    canvasHint: document.getElementById('canvas-hint'),
    edgeFrom: document.getElementById('edge-from'),
    edgeTo: document.getElementById('edge-to'),
    edgeWeight: document.getElementById('edge-weight'),
    edgeApplyBtn: document.getElementById('edge-apply-btn'),
    edgeRemoveBtn: document.getElementById('edge-remove-btn'),
    edgeFeedback: document.getElementById('edge-feedback'),
    nodeIdInput: document.getElementById('node-id-input'),
    nodeLabelInput: document.getElementById('node-label-input'),
    nodeAddBtn: document.getElementById('node-add-btn'),
    nodeRemoveBtn: document.getElementById('node-remove-btn'),
    resetBtn: document.getElementById('step-reset-btn'),
    prevBtn: document.getElementById('step-prev-btn'),
    playBtn: document.getElementById('step-play-btn'),
    nextBtn: document.getElementById('step-next-btn'),
    endBtn: document.getElementById('step-end-btn'),
    stepSlider: document.getElementById('step-slider'),
    stepCounter: document.getElementById('step-counter'),
    speedSelect: document.getElementById('speed-select'),
    stepBadge: document.getElementById('step-badge'),
    stepMessage: document.getElementById('step-message'),
    kpiCost: document.getElementById('kpi-cost'),
    kpiCostSub: document.getElementById('kpi-cost-sub'),
    kpiHops: document.getElementById('kpi-hops'),
    kpiHopsSub: document.getElementById('kpi-hops-sub'),
    kpiSettled: document.getElementById('kpi-settled'),
    kpiSettledSub: document.getElementById('kpi-settled-sub'),
    kpiOps: document.getElementById('kpi-ops'),
    kpiOpsSub: document.getElementById('kpi-ops-sub'),
    distanceBody: document.getElementById('distance-table-body'),
    pqList: document.getElementById('pq-list'),
    traceLog: document.getElementById('trace-log'),
    pathPill: document.getElementById('path-pill')
  };

  const state = {
    router: new CharityMicroloansDijkstraRouter({ directed: false }),
    source: 'NYC',
    target: 'KGL',
    tool: 'select', // 'select' | 'source' | 'target' | 'add-node'
    trace: [],
    result: null,
    bfsComparison: null,
    stepIndex: 0,
    timerId: null,
    playing: false,
    selectedEdge: null,
    draggingNodeId: null
  };

  function showFeedback(text, isError = false) {
    els.edgeFeedback.textContent = text;
    els.edgeFeedback.classList.toggle('is-error', isError);
    els.edgeFeedback.classList.toggle('is-ok', !isError && text.length > 0);
  }

  function stopPlayback() {
    if (state.timerId !== null) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
    state.playing = false;
    els.playBtn.textContent = '▶ Play';
    els.playBtn.setAttribute('aria-pressed', 'false');
  }

  function startPlayback() {
    if (state.trace.length === 0) return;
    if (state.stepIndex >= state.trace.length - 1) {
      state.stepIndex = 0;
    }
    stopPlayback();
    state.playing = true;
    els.playBtn.textContent = '⏸ Pause';
    els.playBtn.setAttribute('aria-pressed', 'true');

    const speed = Number(els.speedSelect.value) || 1;
    const intervalMs = Math.max(180, Math.round(760 / speed));

    state.timerId = setInterval(() => {
      if (state.stepIndex < state.trace.length - 1) {
        state.stepIndex++;
        renderFrame();
      } else {
        stopPlayback();
      }
    }, intervalMs);
  }

  function populateNodeSelects() {
    const nodes = state.router.getNodes().sort((a, b) => a.id.localeCompare(b.id));
    const selects = [els.sourceSelect, els.targetSelect, els.edgeFrom, els.edgeTo];

    for (const sel of selects) {
      const prev = sel.value;
      sel.replaceChildren();
      for (const node of nodes) {
        const opt = document.createElement('option');
        opt.value = node.id;
        opt.textContent = `${node.id} — ${node.label}`;
        sel.appendChild(opt);
      }
      if (nodes.some((n) => n.id === prev)) {
        sel.value = prev;
      }
    }

    if (nodes.some((n) => n.id === state.source)) els.sourceSelect.value = state.source;
    if (nodes.some((n) => n.id === state.target)) els.targetSelect.value = state.target;

    if (state.selectedEdge) {
      if (nodes.some((n) => n.id === state.selectedEdge.from)) {
        els.edgeFrom.value = state.selectedEdge.from;
      }
      if (nodes.some((n) => n.id === state.selectedEdge.to)) {
        els.edgeTo.value = state.selectedEdge.to;
      }
    } else if (nodes.length >= 2 && els.edgeFrom.value === els.edgeTo.value) {
      els.edgeFrom.value = nodes[0].id;
      els.edgeTo.value = nodes[1].id;
    }
  }

  function ensureValidEndpoints() {
    const ids = state.router.getNodes().map((n) => n.id);
    if (ids.length === 0) return false;
    if (!state.router.hasNode(state.source)) state.source = ids[0];
    if (!state.router.hasNode(state.target)) state.target = ids[Math.min(1, ids.length - 1)];
    return true;
  }

  function recompute(jumpToEnd = true) {
    stopPlayback();
    if (!ensureValidEndpoints()) {
      state.trace = [];
      state.result = null;
      state.bfsComparison = null;
      state.stepIndex = 0;
      populateNodeSelects();
      renderFrame();
      return;
    }

    populateNodeSelects();
    state.result = state.router.findShortestPath(state.source, state.target);
    state.bfsComparison = state.router.findFewestHopsPath(state.source, state.target);
    state.trace = state.router.getStepTrace(state.source, state.target);
    state.stepIndex = jumpToEnd ? Math.max(0, state.trace.length - 1) : 0;

    els.stepSlider.max = String(Math.max(0, state.trace.length - 1));
    els.modeUndirected.classList.toggle('is-active', !state.router.directed);
    els.modeDirected.classList.toggle('is-active', state.router.directed);
    els.modeUndirected.setAttribute('aria-pressed', String(!state.router.directed));
    els.modeDirected.setAttribute('aria-pressed', String(state.router.directed));

    renderFrame();
  }

  function loadPreset(presetId) {
    const preset = PRESET_NETWORKS[presetId] || PRESET_NETWORKS.global;
    state.router.importGraph(preset);
    state.source = preset.defaultSource;
    state.target = preset.defaultTarget;
    state.selectedEdge = null;
    showFeedback(`Loaded "${preset.name}" — ${preset.description}`, false);
    recompute(true);
  }

  function getActiveShortestEdgeSet(step) {
    const set = new Set();
    if (!step) return set;

    // Show final optimal path on complete step; show tentative best path to target otherwise
    const showFinal = step.type === 'complete' && state.result?.reachable;
    if (showFinal) {
      const path = state.result.path;
      for (let i = 0; i < path.length - 1; i++) {
        set.add(edgeKey(path[i], path[i + 1], state.router.directed));
      }
    }
    return set;
  }

  function getShortestTreeEdgeSet(step) {
    const set = new Set();
    if (!step || !step.previous) return set;
    for (const [node, prev] of Object.entries(step.previous)) {
      if (prev) {
        set.add(edgeKey(prev, node, state.router.directed));
      }
    }
    return set;
  }

  function renderGraph(step) {
    els.edgesLayer.replaceChildren();
    els.labelsLayer.replaceChildren();
    els.nodesLayer.replaceChildren();

    const edges = state.router.getEdges();
    const nodes = state.router.getNodes();
    const shortestEdges = getActiveShortestEdgeSet(step);
    const treeEdges = getShortestTreeEdgeSet(step);
    const visitedSet = new Set(step?.visited || []);
    const frontierSet = new Set(step?.frontier || []);
    const shortestNodeSet = new Set(
      step?.type === 'complete' && state.result?.reachable ? state.result.path : []
    );

    const activeEdgeKey = step?.edge
      ? edgeKey(step.edge.from, step.edge.to, state.router.directed)
      : null;

    const directedPairSet = new Set(edges.map((e) => `${e.from}->${e.to}`));

    for (const edge of edges) {
      const u = state.router.nodes.get(edge.from);
      const v = state.router.nodes.get(edge.to);
      if (!u || !v) continue;

      const x1 = u.x ?? 450;
      const y1 = u.y ?? 230;
      const x2 = v.x ?? 450;
      const y2 = v.y ?? 230;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      // Offset slightly for bidirectional antiparallel directed edges
      const hasReverse = state.router.directed && directedPairSet.has(`${edge.to}->${edge.from}`);
      const nx = -uy;
      const ny = ux;
      const curveOffset = hasReverse ? 18 : 0;

      const startX = x1 + ux * NODE_RADIUS + nx * (curveOffset * 0.25);
      const startY = y1 + uy * NODE_RADIUS + ny * (curveOffset * 0.25);
      const endPad = state.router.directed ? NODE_RADIUS + 6 : NODE_RADIUS;
      const endX = x2 - ux * endPad + nx * (curveOffset * 0.25);
      const endY = y2 - uy * endPad + ny * (curveOffset * 0.25);

      const midX = (startX + endX) / 2 + nx * curveOffset;
      const midY = (startY + endY) / 2 + ny * curveOffset;

      const key = edgeKey(edge.from, edge.to, state.router.directed);
      const isShortest = shortestEdges.has(key);
      const isActive = activeEdgeKey === key;
      const isRelaxed = isActive && step?.type === 'relax';
      const isTree = !isShortest && treeEdges.has(key);
      const isSelected =
        state.selectedEdge &&
        edgeKey(state.selectedEdge.from, state.selectedEdge.to, state.router.directed) === key;

      let cls = 'graph-edge';
      if (isShortest) cls += ' is-shortest';
      else if (isRelaxed) cls += ' is-relaxed';
      else if (isActive) cls += ' is-active';
      else if (isTree) cls += ' is-tree';
      if (isSelected) cls += ' is-selected';

      const pathData = hasReverse
        ? `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`
        : `M ${startX.toFixed(1)} ${startY.toFixed(1)} L ${endX.toFixed(1)} ${endY.toFixed(1)}`;

      const markerId = state.router.directed
        ? isShortest
          ? 'url(#arrow-shortest)'
          : isRelaxed
            ? 'url(#arrow-relaxed)'
            : isActive
              ? 'url(#arrow-active)'
              : 'url(#arrow-default)'
        : '';

      const hitPath = createSvgEl('path', {
        d: pathData,
        class: 'edge-hit-area'
      });

      const edgePath = createSvgEl('path', {
        d: pathData,
        class: cls
      });
      if (markerId) edgePath.setAttribute('marker-end', markerId);

      const selectEdge = (ev) => {
        ev.stopPropagation();
        state.selectedEdge = { from: edge.from, to: edge.to };
        els.edgeFrom.value = edge.from;
        els.edgeTo.value = edge.to;
        els.edgeWeight.value = String(edge.weight);
        showFeedback(
          `Selected ${edge.from} ${state.router.directed ? '→' : '↔'} ${edge.to} (${edge.channel}, cost ${formatCost(edge.weight)}).`,
          false
        );
        renderGraph(state.trace[state.stepIndex]);
      };

      hitPath.addEventListener('click', selectEdge);
      els.edgesLayer.appendChild(edgePath);
      els.edgesLayer.appendChild(hitPath);

      // Weight badge label
      const labelText = formatCost(edge.weight);
      const pillW = Math.max(30, labelText.length * 8 + 14);
      const labelGroup = createSvgEl('g', {
        class: `edge-label-group${isShortest ? ' is-shortest' : ''}${isRelaxed ? ' is-relaxed' : ''}${isSelected ? ' is-selected' : ''}`,
        transform: `translate(${midX.toFixed(1)}, ${midY.toFixed(1)})`
      });
      labelGroup.appendChild(
        createSvgEl('rect', {
          x: -pillW / 2,
          y: -11,
          width: pillW,
          height: 22,
          rx: 11,
          class: 'edge-label-bg'
        })
      );
      const txt = createSvgEl('text', {
        x: 0,
        y: 4,
        'text-anchor': 'middle',
        class: 'edge-label-text'
      });
      txt.textContent = labelText;
      labelGroup.appendChild(txt);
      labelGroup.addEventListener('click', selectEdge);
      els.labelsLayer.appendChild(labelGroup);
    }

    for (const node of nodes) {
      const x = node.x ?? 450;
      const y = node.y ?? 230;
      const isSource = node.id === state.source;
      const isTarget = node.id === state.target;
      const isCurrent = step?.current === node.id && step?.type !== 'complete';
      const isSettled = visitedSet.has(node.id);
      const isFrontier = frontierSet.has(node.id);
      const isOnPath = shortestNodeSet.has(node.id);
      const distVal = step?.distances?.[node.id] ?? Infinity;
      const isUnreachableEnd = step?.type === 'complete' && !Number.isFinite(distVal);

      let cls = 'graph-node';
      if (isOnPath) cls += ' is-shortest';
      if (isCurrent) cls += ' is-current';
      else if (isSettled) cls += ' is-settled';
      else if (isFrontier) cls += ' is-frontier';
      if (isSource) cls += ' is-source';
      if (isTarget) cls += ' is-target';
      if (isUnreachableEnd) cls += ' is-unreachable';

      const g = createSvgEl('g', {
        class: cls,
        transform: `translate(${x.toFixed(1)}, ${y.toFixed(1)})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `Node ${node.id} (${node.label}), distance ${formatCost(distVal)}`
      });

      g.appendChild(createSvgEl('circle', { r: NODE_RADIUS + 6, class: 'node-halo' }));
      g.appendChild(createSvgEl('circle', { r: NODE_RADIUS, class: 'node-body' }));

      const codeText = createSvgEl('text', {
        y: -2,
        'text-anchor': 'middle',
        class: 'node-code'
      });
      codeText.textContent = node.id;
      g.appendChild(codeText);

      const distText = createSvgEl('text', {
        y: 14,
        'text-anchor': 'middle',
        class: 'node-dist'
      });
      distText.textContent = formatCost(distVal);
      g.appendChild(distText);

      const subLabel = createSvgEl('text', {
        y: NODE_RADIUS + 18,
        'text-anchor': 'middle',
        class: 'node-sublabel'
      });
      subLabel.textContent = node.label;
      g.appendChild(subLabel);

      if (isSource || isTarget) {
        const badgeText = isSource && isTarget ? 'S/T' : isSource ? 'S' : 'T';
        const badgeG = createSvgEl('g', {
          class: `node-role-badge ${isSource ? 'is-source' : 'is-target'}`,
          transform: `translate(${NODE_RADIUS - 4}, ${-NODE_RADIUS + 4})`
        });
        badgeG.appendChild(createSvgEl('circle', { r: 10 }));
        const bt = createSvgEl('text', { y: 3.5, 'text-anchor': 'middle' });
        bt.textContent = badgeText;
        badgeG.appendChild(bt);
        g.appendChild(badgeG);
      }

      // Click handler respects active canvas tool
      g.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (state.tool === 'source') {
          state.source = node.id;
          recompute(true);
        } else if (state.tool === 'target') {
          state.target = node.id;
          recompute(true);
        } else {
          els.edgeFrom.value = node.id;
          els.nodeIdInput.value = node.id;
          els.nodeLabelInput.value = node.label;
        }
      });

      // Drag support in Select mode
      g.addEventListener('pointerdown', (ev) => {
        if (state.tool !== 'select') return;
        state.draggingNodeId = node.id;
        g.setPointerCapture(ev.pointerId);
      });

      g.addEventListener('pointermove', (ev) => {
        if (state.draggingNodeId !== node.id) return;
        const pt = clientToSvgPoint(ev.clientX, ev.clientY);
        const clampedX = Math.max(46, Math.min(VIEW_W - 46, pt.x));
        const clampedY = Math.max(46, Math.min(VIEW_H - 46, pt.y));
        const stored = state.router.nodes.get(node.id);
        if (stored) {
          stored.x = clampedX;
          stored.y = clampedY;
          renderGraph(state.trace[state.stepIndex]);
        }
      });

      const endDrag = () => {
        state.draggingNodeId = null;
      };
      g.addEventListener('pointerup', endDrag);
      g.addEventListener('pointercancel', endDrag);

      els.nodesLayer.appendChild(g);
    }
  }

  function clientToSvgPoint(clientX, clientY) {
    const rect = els.svg.getBoundingClientRect();
    const scaleX = VIEW_W / (rect.width || VIEW_W);
    const scaleY = VIEW_H / (rect.height || VIEW_H);
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  }

  function renderKpis(step) {
    const res = state.result;
    const bfs = state.bfsComparison;
    const isComplete = step?.type === 'complete';
    const liveDist = step?.distances?.[state.target] ?? Infinity;

    if (!res) {
      els.kpiCost.textContent = '—';
      els.kpiHops.textContent = '—';
      els.kpiSettled.textContent = '0 / 0';
      els.kpiOps.textContent = '0';
      return;
    }

    const displayDist = isComplete ? res.distance : liveDist;
    els.kpiCost.textContent = formatCost(displayDist);
    els.kpiCost.classList.toggle('is-infinity', !Number.isFinite(displayDist));

    if (!Number.isFinite(displayDist)) {
      els.kpiCostSub.textContent = isComplete ? 'No active corridor to target' : 'Not yet reached';
    } else if (bfs && bfs.reachable && bfs.distance > res.distance) {
      const saved = bfs.distance - res.distance;
      els.kpiCostSub.textContent = `Saves ${formatCost(saved)} vs ${bfs.hops}-hop route`;
    } else {
      els.kpiCostSub.textContent = `Total cost (${state.source} → ${state.target})`;
    }

    els.kpiHops.textContent = res.reachable ? String(res.hops) : '∞';
    if (res.reachable && bfs?.reachable && bfs.hops < res.hops) {
      els.kpiHopsSub.textContent = `Min-hop path is ${bfs.hops} hops (cost ${formatCost(bfs.distance)})`;
    } else if (res.reachable) {
      els.kpiHopsSub.textContent = `${res.path.length} hubs on optimal path`;
    } else {
      els.kpiHopsSub.textContent = 'Target disconnected';
    }

    const metrics = step?.metrics || {
      visitedCount: 0,
      totalNodes: state.router.nodes.size,
      relaxations: 0,
      stalePops: 0,
      pqOperations: 0
    };
    els.kpiSettled.textContent = `${metrics.visitedCount} / ${metrics.totalNodes}`;
    els.kpiSettledSub.textContent = `${step?.frontier?.length || 0} frontier nodes queued`;

    els.kpiOps.textContent = String(metrics.relaxations);
    els.kpiOpsSub.textContent = `${metrics.pqOperations} heap ops • ${metrics.stalePops} stale skips`;

    // Path pill
    if (!res.reachable) {
      els.pathPill.textContent = `${state.source} ✕ ${state.target} (Unreachable — ∞)`;
      els.pathPill.classList.add('is-unreachable');
    } else {
      els.pathPill.textContent = `${res.path.join(' → ')}  (cost ${formatCost(res.distance)})`;
      els.pathPill.classList.remove('is-unreachable');
    }
  }

  function renderDistanceTable(step) {
    els.distanceBody.replaceChildren();
    if (!step) return;

    const visitedSet = new Set(step.visited);
    const frontierSet = new Set(step.frontier);
    const nodes = state.router.getNodes().sort((a, b) => {
      if (a.id === state.source) return -1;
      if (b.id === state.source) return 1;
      const da = step.distances[a.id];
      const db = step.distances[b.id];
      if (da !== db) return da - db;
      return a.id.localeCompare(b.id);
    });

    for (const node of nodes) {
      const tr = createEl('tr');
      const dist = step.distances[node.id];
      const prev = step.previous[node.id];
      const isSource = node.id === state.source;
      const isTarget = node.id === state.target;
      const isCurrent = step.current === node.id && step.type !== 'complete';
      const isSettled = visitedSet.has(node.id);
      const isFrontier = frontierSet.has(node.id);
      const isShortest =
        step.type === 'complete' && state.result?.reachable && state.result.path.includes(node.id);

      if (isCurrent) tr.classList.add('row-current');
      else if (isShortest) tr.classList.add('row-shortest');

      const tdNode = createEl('td');
      const code = createEl('span', 'node-id-pill', node.id);
      const name = createEl('span', 'node-region-text', ` ${node.label}`);
      tdNode.appendChild(code);
      tdNode.appendChild(name);

      const tdDist = createEl('td', 'mono-cell', formatCost(dist));
      if (!Number.isFinite(dist)) tdDist.classList.add('is-infinity');

      const tdPrev = createEl('td', 'mono-cell', prev ?? '—');

      const pathArr = Number.isFinite(dist)
        ? state.router.reconstructPath(step.previous, state.source, node.id)
        : [];
      const tdPath = createEl('td', 'mono-cell path-cell', pathArr.length ? pathArr.join(' → ') : '—');

      const tdStatus = createEl('td');
      let statusText = 'Unvisited';
      let statusCls = 'status-unvisited';
      if (isCurrent) {
        statusText = 'Active';
        statusCls = 'status-active';
      } else if (isSource) {
        statusText = 'Source';
        statusCls = 'status-source';
      } else if (isSettled) {
        statusText = isTarget ? 'Target ✓' : 'Settled';
        statusCls = isTarget ? 'status-shortest' : 'status-settled';
      } else if (isFrontier) {
        statusText = 'Frontier';
        statusCls = 'status-frontier';
      } else if (!Number.isFinite(dist) && step.type === 'complete') {
        statusText = 'Unreachable';
        statusCls = 'status-unreachable';
      }
      tdStatus.appendChild(createEl('span', `status-badge ${statusCls}`, statusText));

      tr.append(tdNode, tdDist, tdPrev, tdPath, tdStatus);
      els.distanceBody.appendChild(tr);
    }
  }

  function renderPriorityQueue(step) {
    els.pqList.replaceChildren();
    const queue = step?.queue || [];
    if (queue.length === 0) {
      els.pqList.appendChild(createEl('li', 'pq-empty', 'Min-heap is empty (algorithm complete).'));
      return;
    }

    queue.forEach((entry, idx) => {
      const li = createEl('li', idx === 0 ? 'pq-item is-top' : 'pq-item');
      const rank = createEl('span', 'pq-rank', idx === 0 ? 'MIN' : `#${idx + 1}`);
      const node = createEl('span', 'pq-node', entry.node);
      const isStale = entry.priority > (step.distances[entry.node] ?? Infinity);
      if (isStale) li.classList.add('is-stale');
      const prio = createEl(
        'span',
        'pq-priority',
        `${formatCost(entry.priority)}${isStale ? ' (stale)' : ''}`
      );
      li.append(rank, node, prio);
      els.pqList.appendChild(li);
    });
  }

  function renderTraceLog() {
    els.traceLog.replaceChildren();
    const startIdx = Math.max(0, state.stepIndex - 14);
    const slice = state.trace.slice(startIdx, state.stepIndex + 1);

    for (const s of slice) {
      const row = createEl('button', `trace-entry type-${s.type}`);
      row.type = 'button';
      if (s.stepIndex === state.stepIndex) row.classList.add('is-current');
      row.appendChild(createEl('span', 'trace-idx', `#${s.stepIndex}`));
      row.appendChild(createEl('span', 'trace-type', s.type.toUpperCase()));
      row.appendChild(createEl('span', 'trace-msg', s.message));
      row.addEventListener('click', () => {
        stopPlayback();
        state.stepIndex = s.stepIndex;
        renderFrame();
      });
      els.traceLog.appendChild(row);
    }

    els.traceLog.scrollTop = els.traceLog.scrollHeight;
  }

  function renderFrame() {
    const step = state.trace[state.stepIndex] || null;
    const total = Math.max(0, state.trace.length - 1);

    els.stepSlider.value = String(state.stepIndex);
    els.stepCounter.textContent = `Step ${state.stepIndex} / ${total}`;
    els.prevBtn.disabled = state.stepIndex <= 0;
    els.resetBtn.disabled = state.stepIndex <= 0;
    els.nextBtn.disabled = state.stepIndex >= total;
    els.endBtn.disabled = state.stepIndex >= total;

    if (step) {
      els.stepBadge.textContent = step.type.toUpperCase();
      els.stepBadge.className = `step-badge type-${step.type}`;
      els.stepMessage.textContent = step.message;
    } else {
      els.stepBadge.textContent = 'IDLE';
      els.stepBadge.className = 'step-badge';
      els.stepMessage.textContent = 'Add hubs and corridors to begin routing.';
    }

    renderGraph(step);
    renderKpis(step);
    renderDistanceTable(step);
    renderPriorityQueue(step);
    renderTraceLog();
  }

  // Event bindings
  els.presetSelect.addEventListener('change', (ev) => {
    loadPreset(ev.target.value);
  });

  els.modeUndirected.addEventListener('click', () => {
    state.router.setDirected(false);
    showFeedback('Switched to undirected bidirectional corridors.', false);
    recompute(true);
  });

  els.modeDirected.addEventListener('click', () => {
    state.router.setDirected(true);
    showFeedback('Switched to directed one-way settlement rails.', false);
    recompute(true);
  });

  els.sourceSelect.addEventListener('change', () => {
    state.source = els.sourceSelect.value;
    recompute(true);
  });

  els.targetSelect.addEventListener('change', () => {
    state.target = els.targetSelect.value;
    recompute(true);
  });

  els.swapBtn.addEventListener('click', () => {
    const tmp = state.source;
    state.source = state.target;
    state.target = tmp;
    recompute(true);
  });

  els.toolButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tool = btn.dataset.tool;
      els.toolButtons.forEach((b) => {
        const active = b.dataset.tool === state.tool;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      const hints = {
        select: 'Drag nodes to rearrange, or click any edge to edit its weight.',
        source: 'Click any hub on the graph to set it as the Source (S).',
        target: 'Click any hub on the graph to set it as the Target (T).',
        'add-node': 'Click empty canvas space to place a new lending hub.'
      };
      els.canvasHint.textContent = hints[state.tool] || hints.select;
      els.svg.classList.toggle('is-adding', state.tool === 'add-node');
    });
  });

  els.svg.addEventListener('click', (ev) => {
    if (state.tool !== 'add-node') return;
    const pt = clientToSvgPoint(ev.clientX, ev.clientY);
    const x = Math.max(52, Math.min(VIEW_W - 52, Math.round(pt.x)));
    const y = Math.max(52, Math.min(VIEW_H - 52, Math.round(pt.y)));
    let idx = state.router.nodes.size + 1;
    let id = `H${idx}`;
    while (state.router.hasNode(id)) {
      idx++;
      id = `H${idx}`;
    }
    state.router.addNode(id, { label: `Hub ${idx}`, region: 'Added Relay', x, y });
    showFeedback(`Added hub ${id} at (${x}, ${y}). Connect it using the Edge Editor.`, false);
    recompute(true);
  });

  els.edgeApplyBtn.addEventListener('click', () => {
    const u = els.edgeFrom.value;
    const v = els.edgeTo.value;
    const rawWeight = els.edgeWeight.value.trim();
    const weight = Number(rawWeight);

    if (!u || !v) {
      showFeedback('Select both From and To hubs.', true);
      return;
    }
    if (u === v) {
      showFeedback('Self-loop edges do not improve shortest paths; pick two distinct hubs.', true);
      return;
    }
    if (rawWeight === '') {
      showFeedback('Enter a numeric corridor weight (0 or greater).', true);
      return;
    }

    try {
      state.router.addEdge(u, v, weight, { channel: 'Custom Corridor' });
      state.selectedEdge = { from: u, to: v };
      showFeedback(
        `Saved edge ${u} ${state.router.directed ? '→' : '↔'} ${v} with weight ${formatCost(weight)}.`,
        false
      );
      recompute(true);
    } catch (err) {
      showFeedback(err.message, true);
    }
  });

  els.edgeRemoveBtn.addEventListener('click', () => {
    const u = els.edgeFrom.value;
    const v = els.edgeTo.value;
    const removed = state.router.removeEdge(u, v);
    if (removed) {
      state.selectedEdge = null;
      showFeedback(`Removed edge ${u} ${state.router.directed ? '→' : '↔'} ${v}.`, false);
      recompute(true);
    } else {
      showFeedback(`No edge exists from ${u} to ${v}.`, true);
    }
  });

  els.nodeAddBtn.addEventListener('click', () => {
    const rawId = els.nodeIdInput.value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const label = els.nodeLabelInput.value.trim() || rawId;
    if (!rawId) {
      showFeedback('Enter a short hub code (e.g. MAN, BKK, LIM).', true);
      return;
    }
    const existing = state.router.getNode(rawId);
    const angle = (state.router.nodes.size * 1.15) % (Math.PI * 2);
    const x = existing?.x ?? Math.round(450 + Math.cos(angle) * 210);
    const y = existing?.y ?? Math.round(230 + Math.sin(angle) * 145);

    state.router.addNode(rawId, { label, region: 'Custom Hub', x, y });
    els.nodeIdInput.value = '';
    els.nodeLabelInput.value = '';
    showFeedback(existing ? `Updated hub ${rawId} (${label}).` : `Added hub ${rawId} (${label}).`, false);
    recompute(true);
  });

  els.nodeRemoveBtn.addEventListener('click', () => {
    const id = els.nodeIdInput.value.trim().toUpperCase();
    if (!id) {
      showFeedback('Enter a hub code to remove.', true);
      return;
    }
    if (state.router.nodes.size <= 2) {
      showFeedback('Keep at least 2 hubs in the network.', true);
      return;
    }
    const removed = state.router.removeNode(id);
    if (removed) {
      els.nodeIdInput.value = '';
      showFeedback(`Removed hub ${id} and its incident corridors.`, false);
      recompute(true);
    } else {
      showFeedback(`Hub "${id}" was not found.`, true);
    }
  });

  els.resetBtn.addEventListener('click', () => {
    stopPlayback();
    state.stepIndex = 0;
    renderFrame();
  });

  els.prevBtn.addEventListener('click', () => {
    stopPlayback();
    if (state.stepIndex > 0) {
      state.stepIndex--;
      renderFrame();
    }
  });

  els.nextBtn.addEventListener('click', () => {
    stopPlayback();
    if (state.stepIndex < state.trace.length - 1) {
      state.stepIndex++;
      renderFrame();
    }
  });

  els.endBtn.addEventListener('click', () => {
    stopPlayback();
    state.stepIndex = Math.max(0, state.trace.length - 1);
    renderFrame();
  });

  els.playBtn.addEventListener('click', () => {
    if (state.playing) stopPlayback();
    else startPlayback();
  });

  els.stepSlider.addEventListener('input', () => {
    stopPlayback();
    state.stepIndex = Number(els.stepSlider.value);
    renderFrame();
  });

  els.speedSelect.addEventListener('change', () => {
    if (state.playing) startPlayback();
  });

  document.addEventListener('keydown', (ev) => {
    const tag = ev.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
    if (ev.code === 'Space') {
      ev.preventDefault();
      if (state.playing) stopPlayback();
      else startPlayback();
    } else if (ev.code === 'ArrowRight') {
      ev.preventDefault();
      stopPlayback();
      if (state.stepIndex < state.trace.length - 1) {
        state.stepIndex++;
        renderFrame();
      }
    } else if (ev.code === 'ArrowLeft') {
      ev.preventDefault();
      stopPlayback();
      if (state.stepIndex > 0) {
        state.stepIndex--;
        renderFrame();
      }
    }
  });

  loadPreset('global');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initVisualizer);
  } else {
    initVisualizer();
  }
}
