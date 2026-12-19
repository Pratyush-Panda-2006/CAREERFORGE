/**
 * SKYWAY-EXPRESS // Weighted Graph Dijkstra Shortest-Path & Step-by-Step Visualizer
 *
 * Implements:
 * - BinaryMinHeap priority queue with O(log n) push/pop and deterministic tie-breaking
 * - DroneDeliverySkywayDijkstraRouter supporting directed and undirected weighted graphs
 * - Non-negative finite numeric weight validation guard
 * - Optimal shortest-path distance computation, path reconstruction, and granular step trace
 * - Interactive SVG graph canvas, edge weight editor, min-heap frontier readout, and step playback
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEWBOX_WIDTH = 760;
const VIEWBOX_HEIGHT = 440;
const NODE_RADIUS = 22;

export const SKYWAY_GRAPH_PRESETS = Object.freeze({
  metro: {
    label: 'Metro Grid',
    directed: true,
    start: 'HUB',
    end: 'DROP',
    nodes: [
      { id: 'HUB', x: 85, y: 220 },
      { id: 'N1', x: 235, y: 105 },
      { id: 'N2', x: 235, y: 335 },
      { id: 'N3', x: 410, y: 95 },
      { id: 'N4', x: 410, y: 225 },
      { id: 'N5', x: 565, y: 325 },
      { id: 'DROP', x: 675, y: 215 },
    ],
    edges: [
      ['HUB', 'DROP', 20],
      ['HUB', 'N1', 3],
      ['HUB', 'N2', 5],
      ['N1', 'N3', 4],
      ['N1', 'N4', 6],
      ['N2', 'N4', 2],
      ['N2', 'N5', 9],
      ['N3', 'N4', 3],
      ['N3', 'DROP', 10],
      ['N4', 'N5', 2],
      ['N4', 'DROP', 8],
      ['N5', 'DROP', 3],
    ],
  },
  tailwind: {
    label: 'Tailwind & Zero-Cost',
    directed: true,
    start: 'PORT',
    end: 'APEX',
    nodes: [
      { id: 'PORT', x: 90, y: 220 },
      { id: 'R1', x: 250, y: 110 },
      { id: 'R2', x: 250, y: 330 },
      { id: 'R3', x: 470, y: 110 },
      { id: 'R4', x: 470, y: 330 },
      { id: 'APEX', x: 660, y: 220 },
    ],
    edges: [
      ['PORT', 'R1', 4],
      ['PORT', 'R2', 6],
      ['R1', 'R3', 5],
      ['R3', 'R1', 12],
      ['R2', 'R4', 0],
      ['R4', 'R2', 7],
      ['R1', 'R4', 4],
      ['R3', 'APEX', 3],
      ['R4', 'APEX', 2],
      ['APEX', 'PORT', 18],
    ],
  },
  isolated: {
    label: 'Blackout Sector',
    directed: true,
    start: 'BASE',
    end: 'Z9',
    nodes: [
      { id: 'BASE', x: 95, y: 220 },
      { id: 'S1', x: 245, y: 115 },
      { id: 'S2', x: 245, y: 325 },
      { id: 'RELAY', x: 420, y: 220 },
      { id: 'Z8', x: 600, y: 135 },
      { id: 'Z9', x: 635, y: 315 },
    ],
    edges: [
      ['BASE', 'S1', 2],
      ['BASE', 'S2', 5],
      ['S1', 'RELAY', 3],
      ['S2', 'RELAY', 1],
      ['Z8', 'Z9', 4],
    ],
  },
  mesh: {
    label: '8-Node Relay Mesh',
    directed: false,
    start: 'H0',
    end: 'H7',
    nodes: [
      { id: 'H0', x: 80, y: 220 },
      { id: 'H1', x: 215, y: 95 },
      { id: 'H2', x: 215, y: 345 },
      { id: 'H3', x: 380, y: 220 },
      { id: 'H4', x: 420, y: 90 },
      { id: 'H5', x: 420, y: 350 },
      { id: 'H6', x: 560, y: 220 },
      { id: 'H7', x: 680, y: 220 },
    ],
    edges: [
      ['H0', 'H1', 2.5],
      ['H0', 'H2', 1.5],
      ['H0', 'H3', 6],
      ['H1', 'H3', 2],
      ['H1', 'H4', 3.5],
      ['H2', 'H3', 1.5],
      ['H2', 'H5', 4],
      ['H3', 'H6', 3.2],
      ['H4', 'H6', 2],
      ['H5', 'H6', 1.5],
      ['H4', 'H7', 7],
      ['H6', 'H7', 2.5],
    ],
  },
});

/**
 * Binary Min-Priority Queue supporting O(log n) insertion and extraction.
 */
export class BinaryMinHeap {
  #heap;
  #compare;

  /**
   * @param {(a: any, b: any) => number} [comparator]
   */
  constructor(comparator = (a, b) => a - b) {
    if (typeof comparator !== 'function') {
      throw new TypeError('BinaryMinHeap comparator must be a function.');
    }
    this.#heap = [];
    this.#compare = comparator;
  }

  get size() {
    return this.#heap.length;
  }

  isEmpty() {
    return this.#heap.length === 0;
  }

  peek() {
    return this.#heap.length > 0 ? this.#heap[0] : undefined;
  }

  push(item) {
    this.#heap.push(item);
    this.#bubbleUp(this.#heap.length - 1);
    return this.#heap.length;
  }

  pop() {
    if (this.#heap.length === 0) return undefined;
    const min = this.#heap[0];
    const last = this.#heap.pop();
    if (this.#heap.length > 0) {
      this.#heap[0] = last;
      this.#sinkDown(0);
    }
    return min;
  }

  toArray() {
    return this.#heap.slice();
  }

  toSortedArray() {
    return this.#heap.slice().sort(this.#compare);
  }

  #bubbleUp(index) {
    let idx = index;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.#compare(this.#heap[idx], this.#heap[parent]) < 0) {
        const tmp = this.#heap[idx];
        this.#heap[idx] = this.#heap[parent];
        this.#heap[parent] = tmp;
        idx = parent;
      } else {
        break;
      }
    }
  }

  #sinkDown(index) {
    let idx = index;
    const len = this.#heap.length;
    while (true) {
      let smallest = idx;
      const left = idx * 2 + 1;
      const right = idx * 2 + 2;

      if (left < len && this.#compare(this.#heap[left], this.#heap[smallest]) < 0) {
        smallest = left;
      }
      if (right < len && this.#compare(this.#heap[right], this.#heap[smallest]) < 0) {
        smallest = right;
      }
      if (smallest === idx) break;

      const tmp = this.#heap[idx];
      this.#heap[idx] = this.#heap[smallest];
      this.#heap[smallest] = tmp;
      idx = smallest;
    }
  }
}

/**
 * Formats numeric edge weights and distances cleanly for display.
 * @param {number} value
 * @returns {string}
 */
export function formatWeight(value) {
  if (value === Infinity) return '∞';
  if (!Number.isFinite(value)) return '—';
  const normalized = value === 0 ? 0 : value;
  if (Number.isInteger(normalized)) return String(normalized);
  return String(Number(normalized.toFixed(4)));
}

function normalizeNodeId(node) {
  if (typeof node === 'string') {
    const trimmed = node.trim();
    if (!trimmed) {
      throw new Error('Node identifier must be a non-empty string.');
    }
    return trimmed;
  }
  if (typeof node === 'number' && Number.isFinite(node)) {
    return String(node);
  }
  throw new Error('Node identifier must be a non-empty string or finite number.');
}

function validateWeight(weight) {
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
    throw new Error('DijkstraRouter requires finite non-negative numeric edge weights');
  }
  return weight === 0 ? 0 : weight;
}

function computeFrontierNodes(dist, visited) {
  const frontier = [];
  for (const [node, d] of dist.entries()) {
    if (!visited.has(node) && d < Infinity) {
      frontier.push(node);
    }
  }
  return frontier;
}

function snapshotHeap(heap) {
  return heap.toSortedArray().map((entry) => ({
    node: entry.node,
    distance: entry.d,
  }));
}

/**
 * Weighted Directed/Undirected Dijkstra Shortest-Path Router for Drone Delivery Skyway.
 */
export class DroneDeliverySkywayDijkstraRouter {
  #nextEdgeId;

  /**
   * @param {{ directed?: boolean }} [options]
   */
  constructor(options = {}) {
    this.directed = options.directed !== undefined ? Boolean(options.directed) : true;
    this.nodes = new Map();
    this.edges = [];
    this.adj = new Map();
    this.#nextEdgeId = 1;
  }

  isDirected() {
    return this.directed;
  }

  setDirected(directed) {
    this.directed = Boolean(directed);
    this.#rebuildAdjacency();
    return this;
  }

  ensureNode(node, position = null) {
    const id = normalizeNodeId(node);
    const hasCoords =
      position &&
      typeof position.x === 'number' &&
      Number.isFinite(position.x) &&
      typeof position.y === 'number' &&
      Number.isFinite(position.y);

    if (!this.nodes.has(id)) {
      this.nodes.set(id, {
        id,
        x: hasCoords ? position.x : null,
        y: hasCoords ? position.y : null,
        pinned: hasCoords,
      });
      this.adj.set(id, []);
    } else if (hasCoords) {
      const record = this.nodes.get(id);
      record.x = position.x;
      record.y = position.y;
      record.pinned = true;
    }
    return id;
  }

  setNodePosition(node, x, y, pinned = true) {
    const id = normalizeNodeId(node);
    if (!this.nodes.has(id)) return false;
    if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) {
      return false;
    }
    const record = this.nodes.get(id);
    record.x = x;
    record.y = y;
    record.pinned = Boolean(pinned);
    return true;
  }

  getNodePosition(node) {
    const id = normalizeNodeId(node);
    const record = this.nodes.get(id);
    if (!record) return null;
    return { x: record.x, y: record.y, pinned: record.pinned };
  }

  /**
   * Adds a weighted edge (u -> v in directed mode, or u <-> v in undirected mode).
   * @param {string|number} u
   * @param {string|number} v
   * @param {number} weight
   * @param {{ replace?: boolean, bidirectional?: boolean }} [options]
   */
  addEdge(u, v, weight, options = {}) {
    const from = this.ensureNode(u);
    const to = this.ensureNode(v);
    const validWeight = validateWeight(weight);

    if (options.replace) {
      const existing = this.edges.find((edge) =>
        this.directed
          ? edge.u === from && edge.v === to
          : (edge.u === from && edge.v === to) || (edge.u === to && edge.v === from),
      );
      if (existing) {
        existing.weight = validWeight;
        this.#rebuildAdjacency();
        return this;
      }
    }

    this.edges.push({
      id: `e${this.#nextEdgeId++}`,
      u: from,
      v: to,
      weight: validWeight,
    });

    if (options.bidirectional && this.directed && from !== to) {
      this.edges.push({
        id: `e${this.#nextEdgeId++}`,
        u: to,
        v: from,
        weight: validWeight,
      });
    }

    this.#rebuildAdjacency();
    return this;
  }

  upsertEdge(u, v, weight) {
    return this.addEdge(u, v, weight, { replace: true });
  }

  /**
   * Updates an existing edge weight either by edgeId (2 args) or endpoint pair (3 args).
   */
  updateEdgeWeight(edgeIdOrU, vOrWeight, maybeWeight) {
    if (arguments.length === 2) {
      const edgeId = String(edgeIdOrU);
      const validWeight = validateWeight(vOrWeight);
      const edge = this.edges.find((item) => item.id === edgeId);
      if (!edge) return false;
      edge.weight = validWeight;
      this.#rebuildAdjacency();
      return true;
    }

    const from = normalizeNodeId(edgeIdOrU);
    const to = normalizeNodeId(vOrWeight);
    const validWeight = validateWeight(maybeWeight);
    let updated = false;
    for (const edge of this.edges) {
      const matches = this.directed
        ? edge.u === from && edge.v === to
        : (edge.u === from && edge.v === to) || (edge.u === to && edge.v === from);
      if (matches) {
        edge.weight = validWeight;
        updated = true;
      }
    }
    if (updated) this.#rebuildAdjacency();
    return updated;
  }

  removeEdge(edgeIdOrU, maybeV) {
    const before = this.edges.length;
    if (arguments.length === 1) {
      const edgeId = String(edgeIdOrU);
      this.edges = this.edges.filter((edge) => edge.id !== edgeId);
    } else {
      const from = normalizeNodeId(edgeIdOrU);
      const to = normalizeNodeId(maybeV);
      this.edges = this.edges.filter((edge) =>
        this.directed
          ? !(edge.u === from && edge.v === to)
          : !((edge.u === from && edge.v === to) || (edge.u === to && edge.v === from)),
      );
    }
    const changed = this.edges.length !== before;
    if (changed) this.#rebuildAdjacency();
    return changed;
  }

  removeNode(node) {
    const id = normalizeNodeId(node);
    if (!this.nodes.has(id)) return false;
    this.nodes.delete(id);
    this.adj.delete(id);
    this.edges = this.edges.filter((edge) => edge.u !== id && edge.v !== id);
    this.#rebuildAdjacency();
    return true;
  }

  clear() {
    this.nodes.clear();
    this.edges = [];
    this.adj.clear();
    this.#nextEdgeId = 1;
    return this;
  }

  getNodes() {
    return Array.from(this.nodes.keys());
  }

  getEdges() {
    return this.edges.map((edge) => ({ ...edge }));
  }

  #rebuildAdjacency() {
    for (const id of this.nodes.keys()) {
      this.adj.set(id, []);
    }
    for (const edge of this.edges) {
      this.adj.get(edge.u).push({
        to: edge.v,
        weight: edge.weight,
        edgeId: edge.id,
        reverse: false,
      });
      if (!this.directed && edge.u !== edge.v) {
        this.adj.get(edge.v).push({
          to: edge.u,
          weight: edge.weight,
          edgeId: edge.id,
          reverse: true,
        });
      }
    }
  }

  /**
   * Computes single-source Dijkstra distances and records both settled-node steps
   * and granular timeline frames for step-by-step visualization.
   * @param {string|number} start
   * @param {string|number|null} [target=null]
   */
  getStepTrace(start, target = null) {
    const dist = new Map();
    const prev = new Map();
    const visited = new Set();

    for (const node of this.nodes.keys()) {
      dist.set(node, Infinity);
      prev.set(node, null);
    }

    let startId = null;
    try {
      startId = normalizeNodeId(start);
    } catch {
      return { dist, prev, steps: [], timeline: [], start: null, reachableCount: 0 };
    }

    if (!this.adj.has(startId)) {
      return { dist, prev, steps: [], timeline: [], start: startId, reachableCount: 0 };
    }

    let targetId = null;
    if (target !== null && target !== undefined && target !== '') {
      try {
        targetId = normalizeNodeId(target);
      } catch {
        targetId = null;
      }
    }

    dist.set(startId, 0);
    let seq = 0;
    const pq = new BinaryMinHeap((a, b) => {
      if (a.d !== b.d) return a.d - b.d;
      const cmp = a.node.localeCompare(b.node);
      return cmp !== 0 ? cmp : a.seq - b.seq;
    });
    pq.push({ node: startId, d: 0, seq: seq++ });

    const steps = [];
    const timeline = [];

    const pushFrame = (payload) => {
      timeline.push({
        index: timeline.length,
        type: payload.type,
        active: payload.active ?? null,
        targetNode: payload.targetNode ?? null,
        activeEdge: payload.activeEdge ?? null,
        visited: Array.from(visited),
        frontier: computeFrontierNodes(dist, visited),
        distances: new Map(dist),
        predecessors: new Map(prev),
        heap: snapshotHeap(pq),
        message: payload.message,
      });
    };

    pushFrame({
      type: 'init',
      active: startId,
      message: `Initialize source "${startId}" with distance 0 and push (${startId}, 0) into min-heap.`,
    });

    while (!pq.isEmpty()) {
      const current = pq.pop();
      const recordedDist = dist.get(current.node);

      if (visited.has(current.node) || current.d > recordedDist) {
        pushFrame({
          type: 'stale',
          active: current.node,
          message: `Skip stale min-heap entry (${current.node}, d=${formatWeight(current.d)}); settled distance is ${formatWeight(recordedDist)}.`,
        });
        continue;
      }

      visited.add(current.node);
      pushFrame({
        type: 'settle',
        active: current.node,
        message: `Popped minimum vertex "${current.node}" (d=${formatWeight(current.d)}) and marked it settled.`,
      });

      const neighbors = this.adj.get(current.node) || [];
      const relaxations = [];

      for (const edge of neighbors) {
        const candidate = current.d + edge.weight;
        const oldDist = dist.get(edge.to);
        const edgeDesc = {
          u: current.node,
          v: edge.to,
          edgeId: edge.edgeId,
          weight: edge.weight,
        };

        if (!visited.has(edge.to) && candidate < oldDist) {
          dist.set(edge.to, candidate);
          prev.set(edge.to, current.node);
          pq.push({ node: edge.to, d: candidate, seq: seq++ });

          relaxations.push({
            from: current.node,
            to: edge.to,
            edgeId: edge.edgeId,
            weight: edge.weight,
            oldDist,
            newDist: candidate,
            improved: true,
          });

          pushFrame({
            type: 'relax',
            active: current.node,
            targetNode: edge.to,
            activeEdge: edgeDesc,
            message: `Relax ${current.node} → ${edge.to} (+${formatWeight(edge.weight)}): improved dist[${edge.to}] from ${formatWeight(oldDist)} to ${formatWeight(candidate)}.`,
          });
        } else {
          relaxations.push({
            from: current.node,
            to: edge.to,
            edgeId: edge.edgeId,
            weight: edge.weight,
            oldDist,
            newDist: candidate,
            improved: false,
          });

          const reason = visited.has(edge.to)
            ? `${edge.to} already settled`
            : `${formatWeight(candidate)} ≥ ${formatWeight(oldDist)}`;
          pushFrame({
            type: 'inspect',
            active: current.node,
            targetNode: edge.to,
            activeEdge: edgeDesc,
            message: `Inspect ${current.node} → ${edge.to} (+${formatWeight(edge.weight)}): keep dist[${edge.to}]=${formatWeight(oldDist)} (${reason}).`,
          });
        }
      }

      steps.push({
        stepIndex: steps.length + 1,
        active: current.node,
        distance: current.d,
        visited: Array.from(visited),
        frontier: computeFrontierNodes(dist, visited),
        relaxations,
        distances: new Map(dist),
        predecessors: new Map(prev),
        heap: snapshotHeap(pq),
      });
    }

    let completeMessage = `Dijkstra completed from "${startId}" (${visited.size} / ${this.nodes.size} vertices reachable).`;
    if (targetId && dist.has(targetId)) {
      const finalDist = dist.get(targetId);
      completeMessage =
        finalDist === Infinity
          ? `Complete: target "${targetId}" is unreachable from "${startId}" (cost = ∞).`
          : `Complete: optimal path "${startId}" → "${targetId}" found with total cost ${formatWeight(finalDist)}.`;
    }

    pushFrame({
      type: 'complete',
      active: targetId && dist.get(targetId) !== Infinity ? targetId : null,
      message: completeMessage,
    });

    return {
      dist,
      prev,
      steps,
      timeline,
      start: startId,
      reachableCount: visited.size,
    };
  }

  /**
   * Computes optimal shortest path from start to end using Dijkstra's algorithm.
   * @param {string|number} start
   * @param {string|number} end
   */
  findShortestPath(start, end) {
    let endId = null;
    try {
      endId = normalizeNodeId(end);
    } catch {
      const emptyTrace = this.getStepTrace(start);
      return {
        distance: Infinity,
        path: [],
        hops: 0,
        reachable: false,
        steps: emptyTrace.steps,
        timeline: emptyTrace.timeline,
        dist: emptyTrace.dist,
        prev: emptyTrace.prev,
      };
    }

    const trace = this.getStepTrace(start, endId);
    const { dist, prev, steps, timeline } = trace;

    if (!dist.has(endId) || dist.get(endId) === Infinity) {
      return {
        distance: Infinity,
        path: [],
        hops: 0,
        reachable: false,
        steps,
        timeline,
        dist,
        prev,
      };
    }

    const path = [];
    const seen = new Set();
    let cur = endId;
    while (cur !== null && cur !== undefined) {
      if (seen.has(cur)) break;
      seen.add(cur);
      path.push(cur);
      cur = prev.get(cur) ?? null;
    }
    path.reverse();

    return {
      distance: dist.get(endId),
      path,
      hops: Math.max(0, path.length - 1),
      reachable: true,
      steps,
      timeline,
      dist,
      prev,
    };
  }
}

/**
 * Reconstructs path string from start to a given node using a predecessor map.
 */
export function reconstructPathFromPrev(prev, target) {
  if (!prev || !prev.has(target)) return [];
  const path = [];
  const seen = new Set();
  let cur = target;
  while (cur !== null && cur !== undefined) {
    if (seen.has(cur)) break;
    seen.add(cur);
    path.push(cur);
    cur = prev.get(cur) ?? null;
  }
  path.reverse();
  return path;
}

function createSvgElement(doc, tag) {
  return typeof doc.createElementNS === 'function'
    ? doc.createElementNS(SVG_NS, tag)
    : doc.createElement(tag);
}

function setAttributes(el, attrs) {
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
}

function computeLayoutPositions(router) {
  const nodes = router.getNodes();
  const positions = new Map();
  const unpinned = [];

  for (const id of nodes) {
    const pos = router.getNodePosition(id);
    if (pos && pos.pinned && pos.x !== null && pos.y !== null) {
      positions.set(id, { x: pos.x, y: pos.y });
    } else {
      unpinned.push(id);
    }
  }

  if (unpinned.length > 0) {
    const cx = VIEWBOX_WIDTH / 2;
    const cy = VIEWBOX_HEIGHT / 2;
    const rx = 250;
    const ry = 148;
    const total = unpinned.length;

    unpinned.forEach((id, idx) => {
      const angle = (idx / Math.max(total, 1)) * Math.PI * 2 - Math.PI / 2;
      const x = Math.round(cx + Math.cos(angle) * rx);
      const y = Math.round(cy + Math.sin(angle) * ry);
      router.setNodePosition(id, x, y, false);
      positions.set(id, { x, y });
    });
  }

  return positions;
}

function buildCurveGeometry(p1, p2, offsetIndex, totalParallel, isSelfLoop) {
  if (isSelfLoop) {
    const loopR = 26 + offsetIndex * 10;
    const startX = p1.x - 10;
    const startY = p1.y - NODE_RADIUS + 2;
    const endX = p1.x + 12;
    const endY = p1.y - NODE_RADIUS + 1;
    const cp1x = p1.x - loopR * 1.4;
    const cp1y = p1.y - NODE_RADIUS - loopR * 1.9;
    const cp2x = p1.x + loopR * 1.4;
    const cp2y = p1.y - NODE_RADIUS - loopR * 1.9;
    const d = `M ${startX} ${startY} C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${endX} ${endY}`;
    return {
      d,
      labelX: p1.x,
      labelY: p1.y - NODE_RADIUS - loopR * 1.42,
    };
  }

  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const spread = totalParallel > 1 ? (offsetIndex - (totalParallel - 1) / 2) * 34 : 0;
  const midX = (p1.x + p2.x) / 2 + nx * spread;
  const midY = (p1.y + p2.y) / 2 + ny * spread;

  const sDx = midX - p1.x;
  const sDy = midY - p1.y;
  const sLen = Math.hypot(sDx, sDy) || 1;
  const startX = p1.x + (sDx / sLen) * NODE_RADIUS;
  const startY = p1.y + (sDy / sLen) * NODE_RADIUS;

  const eDx = p2.x - midX;
  const eDy = p2.y - midY;
  const eLen = Math.hypot(eDx, eDy) || 1;
  const endPad = NODE_RADIUS + 5;
  const endX = p2.x - (eDx / eLen) * endPad;
  const endY = p2.y - (eDy / eLen) * endPad;

  const d =
    Math.abs(spread) < 0.5
      ? `M ${startX.toFixed(1)} ${startY.toFixed(1)} L ${endX.toFixed(1)} ${endY.toFixed(1)}`
      : `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`;

  const labelX = 0.25 * startX + 0.5 * midX + 0.25 * endX;
  const labelY = 0.25 * startY + 0.5 * midY + 0.25 * endY;

  return { d, labelX, labelY };
}

/**
 * Mounts the interactive Dijkstra router UI onto the provided Document object.
 * Uses pure DOM/SVG node construction APIs for safe rendering and unit-testability.
 * @param {Document} [doc=document]
 * @returns {DroneDeliverySkywayDijkstraRouter|null}
 */
export function mountDijkstraRouterApp(doc = document) {
  const svg = doc.getElementById('graph-svg');
  const startSel = doc.getElementById('start-node');
  const endSel = doc.getElementById('end-node');
  const distBody = doc.getElementById('dist-body');
  if (!svg || !startSel || !endSel || !distBody) return null;

  const swapBtn = doc.getElementById('swap-nodes-btn');
  const directedBtn = doc.getElementById('mode-directed-btn');
  const undirectedBtn = doc.getElementById('mode-undirected-btn');
  const solveBtn = doc.getElementById('solve-btn');
  const resetBtn = doc.getElementById('reset-btn');
  const clearBtn = doc.getElementById('clear-btn');

  const stepResetBtn = doc.getElementById('step-reset-btn');
  const stepPrevBtn = doc.getElementById('step-prev-btn');
  const stepPlayBtn = doc.getElementById('step-play-btn');
  const stepNextBtn = doc.getElementById('step-next-btn');
  const stepEndBtn = doc.getElementById('step-end-btn');
  const stepSpeedSel = doc.getElementById('step-speed');
  const stepCounterEl = doc.getElementById('step-counter');
  const stepNarrationEl = doc.getElementById('step-narration');
  const heapFrontierEl = doc.getElementById('heap-frontier');

  const edgeUInput = doc.getElementById('edge-u');
  const edgeVInput = doc.getElementById('edge-v');
  const edgeWInput = doc.getElementById('edge-w');
  const addEdgeBtn = doc.getElementById('add-edge-btn');
  const edgeListEl = doc.getElementById('edge-list');
  const statusEl = doc.getElementById('path-status');
  const traceListEl = doc.getElementById('trace-list');
  const tableSourceTag = doc.getElementById('table-source-tag');
  const nodeClickModeSel = doc.getElementById('node-click-mode');

  const metricNodesEl = doc.getElementById('metric-nodes');
  const metricEdgesEl = doc.getElementById('metric-edges');
  const metricModeEl = doc.getElementById('metric-mode');
  const metricCostEl = doc.getElementById('metric-cost');
  const metricHopsEl = doc.getElementById('metric-hops');
  const presetButtons = Array.from(doc.querySelectorAll('[data-preset]') || []);

  const router = new DroneDeliverySkywayDijkstraRouter({ directed: true });

  let currentPresetKey = 'metro';
  let selectedEdgeId = null;
  let currentResult = null;
  let currentFrameIndex = 0;
  let playTimer = null;
  let dragState = null;

  const setStatus = (message, tone = 'ok') => {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.classList.remove('is-error', 'is-warning');
    if (tone === 'error') statusEl.classList.add('is-error');
    if (tone === 'warning') statusEl.classList.add('is-warning');
  };

  const stopPlayback = () => {
    if (playTimer !== null) {
      clearInterval(playTimer);
      playTimer = null;
    }
    if (stepPlayBtn) {
      stepPlayBtn.textContent = '▶ Play';
    }
  };

  const syncPresetButtons = (presetKey) => {
    for (const btn of presetButtons) {
      const isMatch = btn.dataset?.preset === presetKey;
      btn.classList.toggle('is-active', isMatch);
    }
  };

  const syncModeButtons = () => {
    const isDir = router.isDirected();
    if (directedBtn) {
      directedBtn.classList.toggle('is-active', isDir);
      directedBtn.setAttribute('aria-pressed', String(isDir));
    }
    if (undirectedBtn) {
      undirectedBtn.classList.toggle('is-active', !isDir);
      undirectedBtn.setAttribute('aria-pressed', String(!isDir));
    }
    if (metricModeEl) {
      metricModeEl.textContent = isDir ? 'Directed' : 'Undirected';
    }
  };

  const syncSelectors = (preferredStart = null, preferredEnd = null) => {
    const nodes = router.getNodes();
    const prevStart = preferredStart ?? startSel.value;
    const prevEnd = preferredEnd ?? endSel.value;

    const fillSelect = (selectEl, selectedVal) => {
      const options = nodes.map((node) => {
        const opt = doc.createElement('option');
        opt.value = node;
        opt.textContent = node;
        return opt;
      });
      if (typeof selectEl.replaceChildren === 'function') {
        selectEl.replaceChildren(...options);
      } else {
        selectEl.children = options;
      }
      if (nodes.length === 0) {
        selectEl.value = '';
      } else if (nodes.includes(selectedVal)) {
        selectEl.value = selectedVal;
      }
    };

    fillSelect(startSel, prevStart);
    fillSelect(endSel, prevEnd);

    if (nodes.length > 0 && !nodes.includes(startSel.value)) {
      startSel.value = nodes[0];
    }
    if (nodes.length > 0 && !nodes.includes(endSel.value)) {
      endSel.value = nodes[nodes.length - 1];
    }
  };

  const getPathEdgeMatcher = (result) => {
    const edgeKeys = new Set();
    if (!result || !result.reachable || result.path.length < 2) {
      return () => false;
    }
    for (let i = 0; i < result.path.length - 1; i += 1) {
      edgeKeys.add(`${result.path[i]}->${result.path[i + 1]}`);
    }
    return (edge) => {
      if (edgeKeys.has(`${edge.u}->${edge.v}`)) return true;
      if (!router.isDirected() && edgeKeys.has(`${edge.v}->${edge.u}`)) return true;
      return false;
    };
  };

  const computeAndRender = (jumpToEnd = true, customStatus = null) => {
    stopPlayback();
    const nodes = router.getNodes();
    const start = startSel.value || nodes[0] || '';
    const end = endSel.value || nodes[nodes.length - 1] || '';

    if (nodes.length === 0 || !start) {
      currentResult = null;
      currentFrameIndex = 0;
      if (customStatus) {
        setStatus(customStatus, 'ok');
      } else {
        setStatus('Graph is empty. Add an edge or choose a preset to begin.', 'warning');
      }
      renderFrame();
      return;
    }

    currentResult = router.findShortestPath(start, end);
    const totalFrames = currentResult.timeline.length;
    currentFrameIndex = jumpToEnd ? Math.max(0, totalFrames - 1) : 0;

    if (customStatus) {
      setStatus(customStatus, currentResult.reachable ? 'ok' : 'warning');
    } else if (!currentResult.reachable) {
      setStatus(`No reachable corridor from "${start}" to "${end}" (cost = ∞).`, 'warning');
    } else {
      setStatus(
        `Optimal route ${currentResult.path.join(' → ')} | Cost: ${formatWeight(currentResult.distance)} (${currentResult.hops} hop${currentResult.hops === 1 ? '' : 's'}).`,
        'ok',
      );
    }

    renderFrame();
  };

  const renderSvgGraph = (frame, showFinalPath, isPathEdge) => {
    const nodes = router.getNodes();
    const edges = router.getEdges();
    const positions = computeLayoutPositions(router);
    const start = startSel.value;
    const end = endSel.value;

    const visitedSet = new Set(frame?.visited || []);
    const frontierSet = new Set(frame?.frontier || []);
    const pathNodes = showFinalPath && currentResult?.reachable ? new Set(currentResult.path) : new Set();

    const defs = createSvgElement(doc, 'defs');
    const createMarker = (id, fill) => {
      const marker = createSvgElement(doc, 'marker');
      setAttributes(marker, {
        id,
        viewBox: '0 0 10 10',
        refX: '8.5',
        refY: '5',
        markerWidth: '7',
        markerHeight: '7',
        orient: 'auto-start-reverse',
      });
      const path = createSvgElement(doc, 'path');
      setAttributes(path, { d: 'M 0 1.5 L 9 5 L 0 8.5 z', fill });
      marker.appendChild(path);
      return marker;
    };

    defs.appendChild(createMarker('arrow-default', '#94a3b8'));
    defs.appendChild(createMarker('arrow-relax', '#f59e0b'));
    defs.appendChild(createMarker('arrow-path', '#10b981'));

    const edgeLayer = createSvgElement(doc, 'g');
    edgeLayer.id = 'svg-edges';
    const nodeLayer = createSvgElement(doc, 'g');
    nodeLayer.id = 'svg-nodes';

    // Group edges by unordered endpoint pair so opposing/parallel edges curve neatly apart
    const pairBuckets = new Map();
    for (const edge of edges) {
      const pairKey = edge.u <= edge.v ? `${edge.u}::${edge.v}` : `${edge.v}::${edge.u}`;
      if (!pairBuckets.has(pairKey)) pairBuckets.set(pairKey, []);
      pairBuckets.get(pairKey).push(edge);
    }

    for (const groupEdges of pairBuckets.values()) {
      groupEdges.forEach((edge, idx) => {
        const p1 = positions.get(edge.u);
        const p2 = positions.get(edge.v);
        if (!p1 || !p2) return;

        const isSelfLoop = edge.u === edge.v;
        // Flip curve sign if edge is ordered v -> u relative to canonical pairKey so opposite edges separate symmetrically
        const canonicalOrder = edge.u <= edge.v;
        const effectiveIndex = canonicalOrder ? idx : groupEdges.length - 1 - idx;
        const geom = buildCurveGeometry(p1, p2, effectiveIndex, groupEdges.length, isSelfLoop);

        const isShortest = showFinalPath && isPathEdge(edge);
        const isRelaxing =
          frame?.activeEdge &&
          (frame.activeEdge.edgeId === edge.id ||
            (!router.isDirected() &&
              ((frame.activeEdge.u === edge.u && frame.activeEdge.v === edge.v) ||
                (frame.activeEdge.u === edge.v && frame.activeEdge.v === edge.u))));

        const edgeGroup = createSvgElement(doc, 'g');
        edgeGroup.classList.add('edge-group');
        if (edge.id === selectedEdgeId) edgeGroup.classList.add('is-selected');
        if (isRelaxing) edgeGroup.classList.add('is-relaxing');
        if (isShortest) edgeGroup.classList.add('is-shortest-path');
        edgeGroup.setAttribute('data-edge-id', edge.id);

        const hitPath = createSvgElement(doc, 'path');
        hitPath.classList.add('edge-hit');
        setAttributes(hitPath, { d: geom.d });

        const visPath = createSvgElement(doc, 'path');
        visPath.classList.add('edge-path');
        const attrs = { d: geom.d };
        if (router.isDirected()) {
          attrs['marker-end'] = isShortest
            ? 'url(#arrow-path)'
            : isRelaxing
              ? 'url(#arrow-relax)'
              : 'url(#arrow-default)';
        }
        setAttributes(visPath, attrs);

        const labelStr = formatWeight(edge.weight);
        const pillW = Math.max(24, labelStr.length * 7.5 + 12);
        const pillRect = createSvgElement(doc, 'rect');
        pillRect.classList.add('edge-weight-pill');
        setAttributes(pillRect, {
          x: (geom.labelX - pillW / 2).toFixed(1),
          y: (geom.labelY - 10).toFixed(1),
          width: pillW.toFixed(1),
          height: '20',
          rx: '6',
        });

        const weightText = createSvgElement(doc, 'text');
        weightText.classList.add('edge-weight-text');
        setAttributes(weightText, {
          x: geom.labelX.toFixed(1),
          y: geom.labelY.toFixed(1),
        });
        weightText.textContent = labelStr;

        edgeGroup.addEventListener('click', () => {
          selectedEdgeId = edge.id;
          if (edgeUInput) edgeUInput.value = edge.u;
          if (edgeVInput) edgeVInput.value = edge.v;
          if (edgeWInput) {
            edgeWInput.value = String(edge.weight);
            if (typeof edgeWInput.focus === 'function') edgeWInput.focus();
          }
          renderFrame();
        });

        edgeGroup.appendChild(hitPath);
        edgeGroup.appendChild(visPath);
        edgeGroup.appendChild(pillRect);
        edgeGroup.appendChild(weightText);
        edgeLayer.appendChild(edgeGroup);
      });
    }

    for (const id of nodes) {
      const p = positions.get(id);
      if (!p) continue;

      const nodeGroup = createSvgElement(doc, 'g');
      nodeGroup.classList.add('vertex-group');
      if (id === start) nodeGroup.classList.add('is-source');
      if (id === end) nodeGroup.classList.add('is-target');
      if (visitedSet.has(id)) nodeGroup.classList.add('is-visited');
      if (frontierSet.has(id)) nodeGroup.classList.add('is-frontier');
      if (frame?.active === id) nodeGroup.classList.add('is-active');
      if (pathNodes.has(id)) nodeGroup.classList.add('is-shortest-path');
      nodeGroup.setAttribute('data-node-id', id);

      const halo = createSvgElement(doc, 'circle');
      halo.classList.add('vertex-halo');
      setAttributes(halo, { cx: p.x, cy: p.y, r: NODE_RADIUS + 6 });

      const circle = createSvgElement(doc, 'circle');
      circle.classList.add('vertex-circle');
      setAttributes(circle, { cx: p.x, cy: p.y, r: NODE_RADIUS });

      const label = createSvgElement(doc, 'text');
      label.classList.add('vertex-label');
      setAttributes(label, { x: p.x, y: p.y });
      label.textContent = id;

      const dVal = frame?.distances?.get(id) ?? Infinity;
      const distStr = `d=${formatWeight(dVal)}`;
      const distPillW = Math.max(36, distStr.length * 6.5 + 10);
      const distY = p.y + NODE_RADIUS + 14;

      const distPill = createSvgElement(doc, 'rect');
      distPill.classList.add('vertex-dist-pill');
      setAttributes(distPill, {
        x: (p.x - distPillW / 2).toFixed(1),
        y: (distY - 9).toFixed(1),
        width: distPillW.toFixed(1),
        height: '18',
        rx: '5',
      });

      const distText = createSvgElement(doc, 'text');
      distText.classList.add('vertex-dist-text');
      setAttributes(distText, { x: p.x, y: distY });
      distText.textContent = distStr;

      nodeGroup.appendChild(halo);
      nodeGroup.appendChild(circle);
      nodeGroup.appendChild(label);
      nodeGroup.appendChild(distPill);
      nodeGroup.appendChild(distText);

      if (id === start || id === end) {
        const roleTag = createSvgElement(doc, 'text');
        roleTag.classList.add(
          'vertex-role-badge',
          id === start ? 'vertex-role-badge--src' : 'vertex-role-badge--dst',
        );
        setAttributes(roleTag, { x: p.x, y: p.y - NODE_RADIUS - 8 });
        roleTag.textContent = id === start && id === end ? 'SRC/DST' : id === start ? 'SRC' : 'DST';
        nodeGroup.appendChild(roleTag);
      }

      nodeGroup.addEventListener('pointerdown', (evt) => {
        dragState = {
          nodeId: id,
          startClientX: evt.clientX ?? 0,
          startClientY: evt.clientY ?? 0,
          moved: false,
        };
      });

      nodeGroup.addEventListener('click', () => {
        if (dragState && dragState.moved) return;
        const clickMode = nodeClickModeSel?.value || 'target';
        if (clickMode === 'source') {
          startSel.value = id;
          computeAndRender(true);
        } else if (clickMode === 'target') {
          endSel.value = id;
          computeAndRender(true);
        } else {
          const d = frame?.distances?.get(id) ?? Infinity;
          const prevNode = frame?.predecessors?.get(id) ?? '—';
          setStatus(`Inspected waypoint "${id}": distance=${formatWeight(d)}, predecessor=${prevNode}.`, 'ok');
        }
      });

      nodeLayer.appendChild(nodeGroup);
    }

    if (typeof svg.replaceChildren === 'function') {
      svg.replaceChildren(defs, edgeLayer, nodeLayer);
    } else {
      svg.children = [defs, edgeLayer, nodeLayer];
    }
  };

  const renderDistanceTable = (frame, showFinalPath) => {
    const nodes = router.getNodes();
    const start = startSel.value;
    const end = endSel.value;
    if (tableSourceTag) tableSourceTag.textContent = start || '—';

    const visitedSet = new Set(frame?.visited || []);
    const frontierSet = new Set(frame?.frontier || []);
    const pathNodes = showFinalPath && currentResult?.reachable ? new Set(currentResult.path) : new Set();

    const rows = nodes.map((node) => {
      const tr = doc.createElement('tr');
      const d = frame?.distances?.get(node) ?? Infinity;
      const p = frame?.predecessors?.get(node) ?? null;

      let stateLabel = 'Unvisited';
      let pillClass = '';

      if (pathNodes.has(node)) {
        stateLabel = node === start ? 'Source' : node === end ? 'Target Path' : 'Path';
        pillClass = 'is-path';
        tr.classList.add('is-shortest-path');
      } else if (frame?.active === node) {
        stateLabel = 'Active';
        pillClass = 'is-active';
        tr.classList.add('is-active');
      } else if (visitedSet.has(node)) {
        stateLabel = node === start ? 'Source' : 'Settled';
        pillClass = 'is-visited';
      } else if (frontierSet.has(node)) {
        stateLabel = 'Frontier';
        pillClass = 'is-frontier';
      } else if (showFinalPath && d === Infinity) {
        stateLabel = 'Unreachable';
        pillClass = 'is-unreachable';
      }

      if (node === end) {
        tr.classList.add('is-target-row');
      }

      const tdNode = doc.createElement('td');
      tdNode.textContent = node;

      const tdState = doc.createElement('td');
      const pill = doc.createElement('span');
      pill.classList.add('state-pill');
      if (pillClass) pill.classList.add(pillClass);
      pill.textContent = stateLabel;
      tdState.appendChild(pill);

      const tdDist = doc.createElement('td');
      tdDist.textContent = formatWeight(d);

      const tdPrev = doc.createElement('td');
      tdPrev.textContent = p ?? '—';

      const tdPath = doc.createElement('td');
      if (d === Infinity || !frame?.predecessors) {
        tdPath.textContent = '—';
      } else {
        const reconstructed = reconstructPathFromPrev(frame.predecessors, node);
        tdPath.textContent = reconstructed.length > 0 ? reconstructed.join(' → ') : '—';
      }

      tr.appendChild(tdNode);
      tr.appendChild(tdState);
      tr.appendChild(tdDist);
      tr.appendChild(tdPrev);
      tr.appendChild(tdPath);
      return tr;
    });

    if (typeof distBody.replaceChildren === 'function') {
      distBody.replaceChildren(...rows);
    } else {
      distBody.children = rows;
    }
  };

  const renderEdgeEditorList = (showFinalPath, isPathEdge) => {
    if (!edgeListEl) return;
    const edges = router.getEdges();
    const arrow = router.isDirected() ? '→' : '↔';

    if (edges.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'heap-empty';
      empty.textContent = 'No skyway corridors defined.';
      if (typeof edgeListEl.replaceChildren === 'function') {
        edgeListEl.replaceChildren(empty);
      } else {
        edgeListEl.children = [empty];
      }
      return;
    }

    const rows = edges.map((edge) => {
      const row = doc.createElement('div');
      row.className = 'edge-row';
      if (edge.id === selectedEdgeId) row.classList.add('is-selected');
      if (showFinalPath && isPathEdge(edge)) row.classList.add('is-shortest-path');

      const label = doc.createElement('span');
      label.className = 'edge-row__label';
      label.textContent = `${edge.u} ${arrow} ${edge.v}`;

      const weightInput = doc.createElement('input');
      weightInput.className = 'edge-row__input';
      weightInput.type = 'number';
      weightInput.min = '0';
      weightInput.step = 'any';
      weightInput.value = String(edge.weight);
      weightInput.setAttribute('aria-label', `Weight for ${edge.u} ${arrow} ${edge.v}`);

      const saveBtn = doc.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn-secondary';
      saveBtn.textContent = 'Save';
      saveBtn.addEventListener('click', () => {
        const raw = weightInput.value.trim();
        const nextW = raw === '' ? NaN : Number(raw);
        try {
          router.updateEdgeWeight(edge.id, nextW);
          selectedEdgeId = edge.id;
          computeAndRender(true, `Updated corridor ${edge.u} ${arrow} ${edge.v} weight to ${formatWeight(nextW)}.`);
        } catch (err) {
          setStatus(err.message, 'error');
        }
      });

      const delBtn = doc.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-rose';
      delBtn.textContent = 'Del';
      delBtn.addEventListener('click', () => {
        router.removeEdge(edge.id);
        if (selectedEdgeId === edge.id) selectedEdgeId = null;
        syncSelectors();
        computeAndRender(true, `Removed corridor ${edge.u} ${arrow} ${edge.v}.`);
      });

      row.appendChild(label);
      row.appendChild(weightInput);
      row.appendChild(saveBtn);
      row.appendChild(delBtn);
      return row;
    });

    if (typeof edgeListEl.replaceChildren === 'function') {
      edgeListEl.replaceChildren(...rows);
    } else {
      edgeListEl.children = rows;
    }
  };

  const renderHeapAndTrace = (frame, timeline) => {
    if (stepCounterEl) {
      const total = timeline.length;
      const displayStep = total === 0 ? 0 : currentFrameIndex + 1;
      stepCounterEl.textContent = `Step ${displayStep} / ${total}`;
    }

    if (stepNarrationEl) {
      stepNarrationEl.textContent = frame?.message || 'No trace frames available.';
    }

    if (heapFrontierEl) {
      const items = frame?.heap || [];
      if (items.length === 0) {
        const empty = doc.createElement('span');
        empty.className = 'heap-empty';
        empty.textContent = 'Priority queue empty';
        if (typeof heapFrontierEl.replaceChildren === 'function') {
          heapFrontierEl.replaceChildren(empty);
        } else {
          heapFrontierEl.children = [empty];
        }
      } else {
        const chips = items.map((entry, idx) => {
          const chip = doc.createElement('span');
          chip.className = 'heap-chip';
          if (idx === 0) chip.classList.add('is-head');
          chip.textContent = `(${entry.node}, d=${formatWeight(entry.distance)})`;
          return chip;
        });
        if (typeof heapFrontierEl.replaceChildren === 'function') {
          heapFrontierEl.replaceChildren(...chips);
        } else {
          heapFrontierEl.children = chips;
        }
      }
    }

    if (traceListEl) {
      const items = timeline.map((entry, idx) => {
        const li = doc.createElement('li');
        li.className = 'trace-item';
        if (idx === currentFrameIndex) li.classList.add('is-current');

        const tag = doc.createElement('span');
        tag.className = `trace-tag trace-tag--${entry.type}`;
        tag.textContent = entry.type;

        const text = doc.createElement('span');
        text.className = 'trace-text';
        text.textContent = entry.message;

        li.addEventListener('click', () => {
          stopPlayback();
          currentFrameIndex = idx;
          renderFrame();
        });

        li.appendChild(tag);
        li.appendChild(text);
        return li;
      });

      if (typeof traceListEl.replaceChildren === 'function') {
        traceListEl.replaceChildren(...items);
      } else {
        traceListEl.children = items;
      }
    }

    if (stepResetBtn) stepResetBtn.disabled = timeline.length === 0 || currentFrameIndex === 0;
    if (stepPrevBtn) stepPrevBtn.disabled = timeline.length === 0 || currentFrameIndex === 0;
    if (stepNextBtn) stepNextBtn.disabled = timeline.length === 0 || currentFrameIndex >= timeline.length - 1;
    if (stepEndBtn) stepEndBtn.disabled = timeline.length === 0 || currentFrameIndex >= timeline.length - 1;
    if (stepPlayBtn) stepPlayBtn.disabled = timeline.length <= 1;
  };

  const renderMetrics = (frame) => {
    const nodesCount = router.getNodes().length;
    const edgesCount = router.getEdges().length;
    if (metricNodesEl) metricNodesEl.textContent = String(nodesCount);
    if (metricEdgesEl) metricEdgesEl.textContent = String(edgesCount);
    syncModeButtons();

    if (metricCostEl) {
      metricCostEl.textContent = currentResult ? formatWeight(currentResult.distance) : '∞';
    }
    if (metricHopsEl) {
      const settledCount = frame ? frame.visited.length : 0;
      const hopsText = currentResult?.reachable ? `${currentResult.hops} hops` : 'Unreachable';
      metricHopsEl.textContent = `${hopsText} · ${settledCount}/${nodesCount}`;
    }
  };

  const renderFrame = () => {
    const timeline = currentResult?.timeline || [];
    const clampedIndex = Math.max(0, Math.min(currentFrameIndex, Math.max(0, timeline.length - 1)));
    currentFrameIndex = clampedIndex;
    const frame = timeline[clampedIndex] || null;
    const showFinalPath = timeline.length > 0 && clampedIndex === timeline.length - 1;
    const isPathEdge = getPathEdgeMatcher(currentResult);

    renderMetrics(frame);
    renderSvgGraph(frame, showFinalPath, isPathEdge);
    renderDistanceTable(frame, showFinalPath);
    renderEdgeEditorList(showFinalPath, isPathEdge);
    renderHeapAndTrace(frame, timeline);
  };

  const loadPreset = (presetKey) => {
    const preset = SKYWAY_GRAPH_PRESETS[presetKey];
    if (!preset) return;
    stopPlayback();
    currentPresetKey = presetKey;
    selectedEdgeId = null;

    router.clear();
    router.setDirected(preset.directed);
    for (const node of preset.nodes) {
      router.ensureNode(node.id, { x: node.x, y: node.y });
    }
    for (const [u, v, w] of preset.edges) {
      router.addEdge(u, v, w);
    }

    syncPresetButtons(presetKey);
    syncSelectors(preset.start, preset.end);
    computeAndRender(true);
  };

  addEdgeBtn?.addEventListener('click', () => {
    const u = edgeUInput?.value.trim() || '';
    const v = edgeVInput?.value.trim() || '';
    const rawW = edgeWInput?.value.trim() ?? '';
    const weight = rawW === '' ? NaN : Number(rawW);

    try {
      router.upsertEdge(u, v, weight);
      syncSelectors(startSel.value || u, endSel.value || v);
      computeAndRender(true, `Saved corridor ${u} ${router.isDirected() ? '→' : '↔'} ${v} (weight ${formatWeight(weight)}).`);
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  solveBtn?.addEventListener('click', () => computeAndRender(true));

  swapBtn?.addEventListener('click', () => {
    const oldStart = startSel.value;
    startSel.value = endSel.value;
    endSel.value = oldStart;
    computeAndRender(true);
  });

  startSel.addEventListener('change', () => computeAndRender(true));
  endSel.addEventListener('change', () => computeAndRender(true));

  directedBtn?.addEventListener('click', () => {
    if (router.isDirected()) return;
    router.setDirected(true);
    computeAndRender(true);
  });

  undirectedBtn?.addEventListener('click', () => {
    if (!router.isDirected()) return;
    router.setDirected(false);
    computeAndRender(true);
  });

  resetBtn?.addEventListener('click', () => loadPreset(currentPresetKey));

  clearBtn?.addEventListener('click', () => {
    stopPlayback();
    selectedEdgeId = null;
    router.clear();
    syncSelectors();
    computeAndRender(true);
  });

  stepResetBtn?.addEventListener('click', () => {
    stopPlayback();
    currentFrameIndex = 0;
    renderFrame();
  });

  stepPrevBtn?.addEventListener('click', () => {
    stopPlayback();
    if (currentFrameIndex > 0) {
      currentFrameIndex -= 1;
      renderFrame();
    }
  });

  stepNextBtn?.addEventListener('click', () => {
    stopPlayback();
    const total = currentResult?.timeline?.length || 0;
    if (currentFrameIndex < total - 1) {
      currentFrameIndex += 1;
      renderFrame();
    }
  });

  stepEndBtn?.addEventListener('click', () => {
    stopPlayback();
    const total = currentResult?.timeline?.length || 0;
    if (total > 0) {
      currentFrameIndex = total - 1;
      renderFrame();
    }
  });

  stepPlayBtn?.addEventListener('click', () => {
    const timeline = currentResult?.timeline || [];
    if (timeline.length <= 1) return;

    if (playTimer !== null) {
      stopPlayback();
      return;
    }

    if (currentFrameIndex >= timeline.length - 1) {
      currentFrameIndex = 0;
      renderFrame();
    }

    stepPlayBtn.textContent = '⏸ Pause';
    const intervalMs = Number(stepSpeedSel?.value || 700);
    playTimer = setInterval(() => {
      const total = currentResult?.timeline?.length || 0;
      if (currentFrameIndex < total - 1) {
        currentFrameIndex += 1;
        renderFrame();
      } else {
        stopPlayback();
      }
    }, intervalMs);
  });

  for (const btn of presetButtons) {
    btn.addEventListener('click', () => {
      loadPreset(btn.dataset.preset);
    });
  }

  // Smooth pointer dragging inside SVG viewBox without external DOM dependencies
  svg.addEventListener?.('pointermove', (evt) => {
    if (!dragState) return;
    const dx = (evt.clientX ?? 0) - dragState.startClientX;
    const dy = (evt.clientY ?? 0) - dragState.startClientY;
    if (!dragState.moved && Math.hypot(dx, dy) > 4) {
      dragState.moved = true;
    }
    if (!dragState.moved) return;

    if (typeof svg.getBoundingClientRect === 'function') {
      const rect = svg.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const rawX = ((evt.clientX - rect.left) / rect.width) * VIEWBOX_WIDTH;
        const rawY = ((evt.clientY - rect.top) / rect.height) * VIEWBOX_HEIGHT;
        const clampedX = Math.max(36, Math.min(VIEWBOX_WIDTH - 36, Math.round(rawX)));
        const clampedY = Math.max(36, Math.min(VIEWBOX_HEIGHT - 42, Math.round(rawY)));
        router.setNodePosition(dragState.nodeId, clampedX, clampedY);
        renderFrame();
      }
    }
  });

  if (typeof doc.addEventListener === 'function') {
    doc.addEventListener('pointerup', () => {
      if (dragState) {
        const wasMoved = dragState.moved;
        if (!wasMoved) {
          dragState = null;
        } else {
          setTimeout(() => {
            dragState = null;
          }, 0);
        }
      }
    });
  }

  loadPreset('metro');
  return router;
}

if (typeof document !== 'undefined') {
  mountDijkstraRouterApp(document);
}
