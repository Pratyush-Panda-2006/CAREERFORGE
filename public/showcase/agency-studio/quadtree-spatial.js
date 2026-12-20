/**
 * Agency Studio — 2D Quadtree Spatial Partitioning & Nearest-Neighbor Engine
 * Isolated showcase module for Aetheria Studio (Level 3 Core Engine).
 */

/**
 * Min-heap priority queue ordered by `distSq` for best-first k-NN traversal.
 */
class DistanceMinHeap {
  constructor() {
    this.items = [];
  }

  get length() {
    return this.items.length;
  }

  push(entry) {
    this.items.push(entry);
    let idx = this.items.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.items[parent].distSq <= this.items[idx].distSq) break;
      const tmp = this.items[parent];
      this.items[parent] = this.items[idx];
      this.items[idx] = tmp;
      idx = parent;
    }
  }

  pop() {
    if (this.items.length === 0) return null;
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      let idx = 0;
      const len = this.items.length;
      while (true) {
        const left = idx * 2 + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < len && this.items[left].distSq < this.items[smallest].distSq) {
          smallest = left;
        }
        if (right < len && this.items[right].distSq < this.items[smallest].distSq) {
          smallest = right;
        }
        if (smallest === idx) break;
        const tmp = this.items[idx];
        this.items[idx] = this.items[smallest];
        this.items[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  }
}

function isValidRect(rect) {
  return (
    Boolean(rect) &&
    typeof rect === 'object' &&
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.w) &&
    Number.isFinite(rect.h) &&
    rect.w >= 0 &&
    rect.h >= 0
  );
}

function isValidPoint(point) {
  return (
    Boolean(point) &&
    typeof point === 'object' &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y)
  );
}

function emptyStats(mode, bruteForceChecks, totalNodes) {
  return {
    mode,
    nodesVisited: 0,
    nodesPruned: 0,
    nodesTested: 0,
    pointsChecked: 0,
    bruteForceChecks,
    matchedCount: 0,
    totalNodes,
    visitedBounds: [],
    prunedBounds: [],
    nearestDistances: [],
  };
}

/**
 * 2D PR-Quadtree spatial index supporting configurable leaf capacity,
 * recursive quadrant subdivision, AABB range queries, Euclidean radius queries,
 * and best-first k-nearest-neighbor queries with node-visit telemetry.
 */
export class AgencyStudioQuadtree {
  /**
   * @param {{ x: number, y: number, w: number, h: number }} [boundary]
   * @param {number} [capacity]
   * @param {{ depth?: number, maxDepth?: number }} [options]
   */
  constructor(boundary = { x: 0, y: 0, w: 760, h: 480 }, capacity = 4, options = {}) {
    if (
      !boundary ||
      typeof boundary !== 'object' ||
      !Number.isFinite(boundary.x) ||
      !Number.isFinite(boundary.y) ||
      !Number.isFinite(boundary.w) ||
      !Number.isFinite(boundary.h) ||
      boundary.w <= 0 ||
      boundary.h <= 0
    ) {
      throw new RangeError('Quadtree boundary must have finite x, y and positive w, h');
    }
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError('Quadtree capacity must be a positive integer');
    }

    this.boundary = {
      x: boundary.x,
      y: boundary.y,
      w: boundary.w,
      h: boundary.h,
    };
    this.capacity = capacity;
    this.depth = Number.isInteger(options.depth) && options.depth >= 0 ? options.depth : 0;
    this.maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth >= 1 ? options.maxDepth : 16;

    this.points = [];
    this.divided = false;
    this.nw = null;
    this.ne = null;
    this.sw = null;
    this.se = null;
    this._totalPoints = 0;
    this.lastQueryStats = null;
  }

  get size() {
    return this._totalPoints;
  }

  #contains(bounds, point) {
    return (
      point.x >= bounds.x &&
      point.x <= bounds.x + bounds.w &&
      point.y >= bounds.y &&
      point.y <= bounds.y + bounds.h
    );
  }

  #intersects(a, b) {
    return !(
      b.x > a.x + a.w ||
      b.x + b.w < a.x ||
      b.y > a.y + a.h ||
      b.y + b.h < a.y
    );
  }

  #distSqPointToRect(px, py, rect) {
    const cx = Math.max(rect.x, Math.min(px, rect.x + rect.w));
    const cy = Math.max(rect.y, Math.min(py, rect.y + rect.h));
    const dx = px - cx;
    const dy = py - cy;
    return dx * dx + dy * dy;
  }

  #circleIntersectsRect(cx, cy, r, rect) {
    return this.#distSqPointToRect(cx, cy, rect) <= r * r;
  }

  /**
   * Subdivide this quadrant into four equal sub-quadrants (NW, NE, SW, SE)
   * and redistribute existing leaf points down into the child quadrants.
   */
  subdivide() {
    if (this.divided) return;
    const { x, y, w, h } = this.boundary;
    const hw = w / 2;
    const hh = h / 2;
    const xMid = x + hw;
    const yMid = y + hh;
    const wRight = x + w - xMid;
    const hBottom = y + h - yMid;
    const childOpts = { depth: this.depth + 1, maxDepth: this.maxDepth };

    this.nw = new AgencyStudioQuadtree({ x, y, w: hw, h: hh }, this.capacity, childOpts);
    this.ne = new AgencyStudioQuadtree({ x: xMid, y, w: wRight, h: hh }, this.capacity, childOpts);
    this.sw = new AgencyStudioQuadtree({ x, y: yMid, w: hw, h: hBottom }, this.capacity, childOpts);
    this.se = new AgencyStudioQuadtree({ x: xMid, y: yMid, w: wRight, h: hBottom }, this.capacity, childOpts);
    this.divided = true;

    if (this.points.length > 0) {
      const existing = this.points;
      this.points = [];
      for (const p of existing) {
        const placed =
          this.nw.insert(p) ||
          this.ne.insert(p) ||
          this.sw.insert(p) ||
          this.se.insert(p);
        if (!placed) {
          this.points.push(p);
        }
      }
    }
  }

  /**
   * Insert a 2D point `{ x, y, ... }` into the quadtree.
   * Rejects invalid or out-of-bounds points and subdivides when capacity is exceeded.
   * @param {{ x: number, y: number }} point
   * @returns {boolean}
   */
  insert(point) {
    if (!isValidPoint(point) || !this.#contains(this.boundary, point)) {
      return false;
    }

    if (!this.divided) {
      if (this.points.length < this.capacity || this.depth >= this.maxDepth) {
        this.points.push(point);
        this._totalPoints += 1;
        return true;
      }
      this.subdivide();
    }

    const inserted =
      this.nw.insert(point) ||
      this.ne.insert(point) ||
      this.sw.insert(point) ||
      this.se.insert(point);

    if (inserted) {
      this._totalPoints += 1;
    }
    return inserted;
  }

  /**
   * Find all points inside an axis-aligned bounding rectangle `{ x, y, w, h }`.
   * Updates `this.lastQueryStats` on top-level calls.
   * @param {{ x: number, y: number, w: number, h: number }} rect
   * @param {Array} [found]
   * @param {object|null} [_stats]
   * @returns {Array}
   */
  queryRange(rect, found = [], _stats = null) {
    const isRootCall = _stats === null;
    if (isRootCall && !isValidRect(rect)) {
      this.lastQueryStats = emptyStats('range', this._totalPoints, this.getNodeCount());
      return found;
    }

    const stats = isRootCall
      ? emptyStats('range', this._totalPoints, this.getNodeCount())
      : _stats;

    stats.nodesTested += 1;
    if (!this.#intersects(this.boundary, rect)) {
      stats.nodesPruned += 1;
      stats.prunedBounds.push(this.boundary);
      if (isRootCall) {
        stats.matchedCount = found.length;
        this.lastQueryStats = stats;
      }
      return found;
    }

    stats.nodesVisited += 1;
    stats.visitedBounds.push(this.boundary);

    for (const p of this.points) {
      stats.pointsChecked += 1;
      if (this.#contains(rect, p)) {
        found.push(p);
      }
    }

    if (this.divided) {
      this.nw.queryRange(rect, found, stats);
      this.ne.queryRange(rect, found, stats);
      this.sw.queryRange(rect, found, stats);
      this.se.queryRange(rect, found, stats);
    }

    if (isRootCall) {
      stats.matchedCount = found.length;
      this.lastQueryStats = stats;
    }
    return found;
  }

  /**
   * Find all points within Euclidean distance `r` of `(cx, cy)`.
   * Prunes quadrants whose closest point to `(cx, cy)` exceeds `r`.
   * @param {number} cx
   * @param {number} cy
   * @param {number} r
   * @param {Array} [found]
   * @param {object|null} [_stats]
   * @returns {Array}
   */
  queryRadius(cx, cy, r, found = [], _stats = null) {
    const isRootCall = _stats === null;
    if (
      isRootCall &&
      (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(r) || r < 0)
    ) {
      this.lastQueryStats = emptyStats('radius', this._totalPoints, this.getNodeCount());
      return found;
    }

    const stats = isRootCall
      ? emptyStats('radius', this._totalPoints, this.getNodeCount())
      : _stats;

    stats.nodesTested += 1;
    if (!this.#circleIntersectsRect(cx, cy, r, this.boundary)) {
      stats.nodesPruned += 1;
      stats.prunedBounds.push(this.boundary);
      if (isRootCall) {
        stats.matchedCount = found.length;
        this.lastQueryStats = stats;
      }
      return found;
    }

    stats.nodesVisited += 1;
    stats.visitedBounds.push(this.boundary);

    const r2 = r * r;
    for (const p of this.points) {
      stats.pointsChecked += 1;
      const dx = p.x - cx;
      const dy = p.y - cy;
      if (dx * dx + dy * dy <= r2) {
        found.push(p);
      }
    }

    if (this.divided) {
      this.nw.queryRadius(cx, cy, r, found, stats);
      this.ne.queryRadius(cx, cy, r, found, stats);
      this.sw.queryRadius(cx, cy, r, found, stats);
      this.se.queryRadius(cx, cy, r, found, stats);
    }

    if (isRootCall) {
      stats.matchedCount = found.length;
      this.lastQueryStats = stats;
    }
    return found;
  }

  /**
   * Best-first k-nearest-neighbor search around `(x, y)` optionally bounded by `maxRadius`.
   * Returns points sorted ascending by Euclidean distance from `(x, y)`.
   * @param {number} x
   * @param {number} y
   * @param {number} [k]
   * @param {number} [maxRadius]
   * @returns {Array}
   */
  queryNearest(x, y, k = 1, maxRadius = Infinity) {
    const stats = emptyStats('nearest', this._totalPoints, this.getNodeCount());
    const count = Math.floor(k);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(count) ||
      count <= 0 ||
      (maxRadius !== Infinity && (!Number.isFinite(maxRadius) || maxRadius < 0))
    ) {
      this.lastQueryStats = stats;
      return [];
    }

    const maxDistSq = maxRadius === Infinity ? Infinity : maxRadius * maxRadius;
    const heap = new DistanceMinHeap();
    const best = [];

    const rootDistSq = this.#distSqPointToRect(x, y, this.boundary);
    stats.nodesTested += 1;
    if (this._totalPoints === 0 || rootDistSq > maxDistSq) {
      stats.nodesPruned += 1;
      stats.prunedBounds.push(this.boundary);
      this.lastQueryStats = stats;
      return [];
    }

    heap.push({ node: this, distSq: rootDistSq });

    const currentLimit = () =>
      best.length < count ? maxDistSq : Math.min(maxDistSq, best[best.length - 1].distSq);

    const recordCandidate = (point, distSq) => {
      let insertAt = best.length;
      for (let i = 0; i < best.length; i += 1) {
        if (distSq < best[i].distSq) {
          insertAt = i;
          break;
        }
      }
      if (insertAt < count) {
        best.splice(insertAt, 0, { point, distSq });
        if (best.length > count) best.pop();
      }
    };

    while (heap.length > 0) {
      const current = heap.pop();
      if (current.distSq > currentLimit()) {
        stats.nodesPruned += 1 + heap.length;
        stats.prunedBounds.push(current.node.boundary);
        while (heap.length > 0) {
          stats.prunedBounds.push(heap.pop().node.boundary);
        }
        break;
      }

      stats.nodesVisited += 1;
      stats.visitedBounds.push(current.node.boundary);

      for (const p of current.node.points) {
        stats.pointsChecked += 1;
        const dx = p.x - x;
        const dy = p.y - y;
        const d2 = dx * dx + dy * dy;
        if (d2 <= currentLimit()) {
          recordCandidate(p, d2);
        }
      }

      if (current.node.divided) {
        const limit = currentLimit();
        const children = [
          current.node.nw,
          current.node.ne,
          current.node.sw,
          current.node.se,
        ];
        for (const child of children) {
          stats.nodesTested += 1;
          const cd2 = this.#distSqPointToRect(x, y, child.boundary);
          if (child._totalPoints === 0 || cd2 > limit) {
            stats.nodesPruned += 1;
            stats.prunedBounds.push(child.boundary);
          } else {
            heap.push({ node: child, distSq: cd2 });
          }
        }
      }
    }

    const results = best.map((item) => item.point);
    stats.matchedCount = results.length;
    stats.nearestDistances = best.map((item) => Math.sqrt(item.distSq));
    this.lastQueryStats = stats;
    return results;
  }

  /**
   * Convenience wrapper returning the single closest point to `(x, y)` or `null`.
   * @param {number} x
   * @param {number} y
   * @param {number} [maxRadius]
   * @returns {object|null}
   */
  nearestNeighbor(x, y, maxRadius = Infinity) {
    return this.queryNearest(x, y, 1, maxRadius)[0] ?? null;
  }

  /**
   * Brute-force O(N) range scan for correctness verification and telemetry comparison.
   * @param {{ x: number, y: number, w: number, h: number }} rect
   * @returns {Array}
   */
  bruteForceRange(rect) {
    if (!isValidRect(rect)) return [];
    const all = this.getAllPoints();
    const out = [];
    for (const p of all) {
      if (this.#contains(rect, p)) out.push(p);
    }
    return out;
  }

  /**
   * Brute-force O(N) radius scan for correctness verification and telemetry comparison.
   * @param {number} cx
   * @param {number} cy
   * @param {number} r
   * @returns {Array}
   */
  bruteForceRadius(cx, cy, r) {
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(r) || r < 0) {
      return [];
    }
    const r2 = r * r;
    const all = this.getAllPoints();
    const out = [];
    for (const p of all) {
      const dx = p.x - cx;
      const dy = p.y - cy;
      if (dx * dx + dy * dy <= r2) out.push(p);
    }
    return out;
  }

  /**
   * Collect all points stored in this quadtree subtree.
   * @param {Array} [out]
   * @returns {Array}
   */
  getAllPoints(out = []) {
    for (const p of this.points) out.push(p);
    if (this.divided) {
      this.nw.getAllPoints(out);
      this.ne.getAllPoints(out);
      this.sw.getAllPoints(out);
      this.se.getAllPoints(out);
    }
    return out;
  }

  /**
   * Collect node metadata (`boundary`, `depth`, `pointCount`, `divided`) for visualization.
   * @param {Array} [out]
   * @returns {Array}
   */
  getAllNodes(out = []) {
    out.push({
      boundary: this.boundary,
      depth: this.depth,
      pointCount: this.points.length,
      totalPoints: this._totalPoints,
      divided: this.divided,
    });
    if (this.divided) {
      this.nw.getAllNodes(out);
      this.ne.getAllNodes(out);
      this.sw.getAllNodes(out);
      this.se.getAllNodes(out);
    }
    return out;
  }

  getNodeCount() {
    if (!this.divided) return 1;
    return (
      1 +
      this.nw.getNodeCount() +
      this.ne.getNodeCount() +
      this.sw.getNodeCount() +
      this.se.getNodeCount()
    );
  }

  getMaxDepth() {
    if (!this.divided) return this.depth;
    return Math.max(
      this.nw.getMaxDepth(),
      this.ne.getMaxDepth(),
      this.sw.getMaxDepth(),
      this.se.getMaxDepth()
    );
  }

  clear() {
    this.points = [];
    this.divided = false;
    this.nw = null;
    this.ne = null;
    this.sw = null;
    this.se = null;
    this._totalPoints = 0;
    this.lastQueryStats = null;
  }
}

/* -------------------------------------------------------------------------- */
/* Interactive Canvas Controller (browser-only)                               */
/* -------------------------------------------------------------------------- */

function initQuadtreeStudioUI() {
  const canvas = document.getElementById('qt-canvas');
  if (!canvas) return;

  const LOGICAL_W = 760;
  const LOGICAL_H = 480;
  const ctx = canvas.getContext('2d');

  const el = {
    modeRect: document.getElementById('mode-rect'),
    modeRadius: document.getElementById('mode-radius'),
    modeNearest: document.getElementById('mode-nearest'),
    capacityRange: document.getElementById('qt-capacity'),
    capacityValue: document.getElementById('qt-capacity-val'),
    rectControls: document.getElementById('rect-controls'),
    radiusControls: document.getElementById('radius-controls'),
    nearestControls: document.getElementById('nearest-controls'),
    rectWidthRange: document.getElementById('rect-width'),
    rectWidthVal: document.getElementById('rect-width-val'),
    rectHeightRange: document.getElementById('rect-height'),
    rectHeightVal: document.getElementById('rect-height-val'),
    radiusRange: document.getElementById('query-radius'),
    radiusVal: document.getElementById('query-radius-val'),
    nearestKRange: document.getElementById('nearest-k'),
    nearestKVal: document.getElementById('nearest-k-val'),
    toggleGrid: document.getElementById('toggle-grid'),
    toggleVisited: document.getElementById('toggle-visited'),
    toggleLabels: document.getElementById('toggle-labels'),
    seedRandomBtn: document.getElementById('seed-random-btn'),
    seedClusterBtn: document.getElementById('seed-cluster-btn'),
    clearBtn: document.getElementById('clear-btn'),
    nodesVisited: document.getElementById('stat-nodes-visited'),
    nodesPruned: document.getElementById('stat-nodes-pruned'),
    qtChecks: document.getElementById('stat-qt-checks'),
    bfChecks: document.getElementById('stat-bf-checks'),
    savingsBadge: document.getElementById('stat-savings'),
    matchCount: document.getElementById('stat-matches'),
    treePoints: document.getElementById('stat-total-points'),
    treeNodes: document.getElementById('stat-total-nodes'),
    treeDepth: document.getElementById('stat-max-depth'),
    qtBarFill: document.getElementById('qt-bar-fill'),
    bfBarFill: document.getElementById('bf-bar-fill'),
    qtBarLabel: document.getElementById('qt-bar-label'),
    bfBarLabel: document.getElementById('bf-bar-label'),
    statusLine: document.getElementById('qt-status'),
    resultsBody: document.getElementById('qt-results-body'),
    canvasHint: document.getElementById('canvas-hud-mode'),
    gridOverlayBadge: document.getElementById('grid-overlay-badge'),
    gridOverlay: document.querySelector('.quadrant-grid-overlay'),
  };

  let qt = new AgencyStudioQuadtree({ x: 0, y: 0, w: LOGICAL_W, h: LOGICAL_H }, 4);
  let pointCounter = 0;

  const state = {
    mode: 'rect', // 'rect' | 'radius' | 'nearest'
    rect: { x: 240, y: 145, w: 200, h: 150 },
    circle: { cx: 380, cy: 240, r: 95 },
    nearest: { x: 380, y: 240, k: 5 },
    showGrid: true,
    showVisited: true,
    showLabels: false,
    dragTarget: null, // 'rect-move' | 'rect-resize' | 'circle-move' | 'circle-resize' | 'nearest-move'
    dragOffset: { x: 0, y: 0 },
    hoverCoords: null,
  };

  function setupHiDpiCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL_W * dpr;
    canvas.height = LOGICAL_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function addPoint(x, y, labelPrefix = 'PT') {
    const clampedX = Math.max(0, Math.min(LOGICAL_W, Math.round(x * 10) / 10));
    const clampedY = Math.max(0, Math.min(LOGICAL_H, Math.round(y * 10) / 10));
    pointCounter += 1;
    return qt.insert({
      x: clampedX,
      y: clampedY,
      id: `${labelPrefix}-${String(pointCounter).padStart(3, '0')}`,
    });
  }

  function seedClusteredDemo(clusters = 4, pointsPerCluster = 24) {
    const centers = [
      { x: 170, y: 130, spread: 75 },
      { x: 560, y: 145, spread: 85 },
      { x: 260, y: 365, spread: 68 },
      { x: 590, y: 350, spread: 72 },
    ];
    for (let c = 0; c < clusters; c += 1) {
      const center = centers[c % centers.length];
      for (let i = 0; i < pointsPerCluster; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.pow(Math.random(), 0.7) * center.spread;
        addPoint(
          center.x + Math.cos(angle) * radius,
          center.y + Math.sin(angle) * radius,
          'CL'
        );
      }
    }
  }

  function seedUniformRandom(count = 60) {
    for (let i = 0; i < count; i += 1) {
      addPoint(16 + Math.random() * (LOGICAL_W - 32), 16 + Math.random() * (LOGICAL_H - 32), 'RN');
    }
  }

  function runActiveQuery() {
    if (state.mode === 'rect') {
      return qt.queryRange(state.rect);
    }
    if (state.mode === 'radius') {
      return qt.queryRadius(state.circle.cx, state.circle.cy, state.circle.r);
    }
    return qt.queryNearest(state.nearest.x, state.nearest.y, state.nearest.k);
  }

  function drawQuadrantGrid(nodes) {
    if (!state.showGrid) return;
    for (const node of nodes) {
      const { x, y, w, h } = node.boundary;
      const alpha = Math.max(0.12, 0.42 - node.depth * 0.045);
      ctx.strokeStyle = `rgba(192, 132, 252, ${alpha.toFixed(3)})`;
      ctx.lineWidth = node.depth === 0 ? 1.5 : 1;
      ctx.strokeRect(x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1));

      if (state.showLabels && !node.divided && w >= 46 && h >= 28) {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.fillText(`d${node.depth}(${node.pointCount})`, x + 5, y + 13);
      }
    }
  }

  function drawVisitedOverlays(stats) {
    if (!state.showVisited || !stats) return;
    for (const b of stats.prunedBounds) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.05)';
      ctx.fillRect(b.x, b.y, b.w, b.h);
    }
    for (const b of stats.visitedBounds) {
      ctx.fillStyle = 'rgba(168, 85, 247, 0.11)';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, Math.max(0, b.w - 1), Math.max(0, b.h - 1));
    }
  }

  function drawQueryGeometry(matches) {
    if (state.mode === 'rect') {
      const { x, y, w, h } = state.rect;
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);

      // Resize grip on bottom-right corner
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(x + w - 7, y + h - 7, 14, 14);
      ctx.strokeStyle = '#030712';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + w - 7, y + h - 7, 14, 14);

      // Move indicator in center
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.stroke();
      ctx.fillStyle = '#e0f2fe';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✛', x + w / 2, y + h / 2 + 0.5);
      ctx.restore();
      return;
    }

    if (state.mode === 'radius') {
      const { cx, cy, r } = state.circle;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(168, 85, 247, 0.14)';
      ctx.fill();
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Radius line to rim resize handle
      const handleX = cx + r;
      const handleY = cy;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(handleX, handleY);
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Center move knob
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Rim resize knob
      ctx.beginPath();
      ctx.arc(handleX, handleY, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#c084fc';
      ctx.fill();
      ctx.strokeStyle = '#030712';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Nearest-neighbor target & rays
    const { x, y } = state.nearest;
    ctx.save();
    for (const m of matches) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(m.x, m.y);
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(52, 211, 153, 0.16)';
    ctx.fill();
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x - 7, y);
    ctx.lineTo(x + 7, y);
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x, y + 7);
    ctx.strokeStyle = '#ecfdf5';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function updateTelemetryUI(matches, stats) {
    const total = qt.size;
    const totalNodes = stats ? stats.totalNodes : qt.getNodeCount();
    const visited = stats ? stats.nodesVisited : 0;
    const pruned = stats ? stats.nodesPruned : 0;
    const qtPointChecks = stats ? stats.pointsChecked : 0;
    const bfChecks = total;
    const savingsPct =
      bfChecks > 0 ? Math.max(0, ((bfChecks - qtPointChecks) / bfChecks) * 100) : 0;

    el.nodesVisited.textContent = `${visited} / ${totalNodes}`;
    el.nodesPruned.textContent = `${pruned} pruned`;
    el.qtChecks.textContent = String(qtPointChecks);
    el.bfChecks.textContent = String(bfChecks);
    el.savingsBadge.textContent = bfChecks > 0 ? `${savingsPct.toFixed(1)}% saved` : '0.0% saved';
    el.matchCount.textContent = String(matches.length);
    el.treePoints.textContent = String(total);
    el.treeNodes.textContent = String(totalNodes);
    el.treeDepth.textContent = String(qt.getMaxDepth());

    const qtRatio = bfChecks > 0 ? Math.min(100, (qtPointChecks / bfChecks) * 100) : 0;
    el.qtBarFill.style.width = `${qtRatio.toFixed(1)}%`;
    el.bfBarFill.style.width = bfChecks > 0 ? '100%' : '0%';
    el.qtBarLabel.textContent = `${qtPointChecks} checks`;
    el.bfBarLabel.textContent = `${bfChecks} checks`;

    if (el.gridOverlayBadge) {
      el.gridOverlayBadge.textContent = `CAP ${qt.capacity} · DEPTH ${qt.getMaxDepth()}`;
    }

    const preview = matches.slice(0, 12);
    if (preview.length === 0) {
      el.resultsBody.innerHTML =
        '<tr><td colspan="4" class="empty-row">No points inside active spatial query region.</td></tr>';
    } else {
      el.resultsBody.innerHTML = preview
        .map((p, idx) => {
          let distText = '—';
          if (state.mode === 'radius') {
            const d = Math.hypot(p.x - state.circle.cx, p.y - state.circle.cy);
            distText = `${d.toFixed(1)} px`;
          } else if (state.mode === 'nearest') {
            const d = Math.hypot(p.x - state.nearest.x, p.y - state.nearest.y);
            distText = `${d.toFixed(1)} px`;
          } else {
            const d = Math.hypot(
              p.x - (state.rect.x + state.rect.w / 2),
              p.y - (state.rect.y + state.rect.h / 2)
            );
            distText = `${d.toFixed(1)} px`;
          }
          return `<tr><td>${idx + 1}</td><td><code>${p.id || 'PT'}</code></td><td>(${Math.round(p.x)}, ${Math.round(p.y)})</td><td>${distText}</td></tr>`;
        })
        .join('');
    }
  }

  function render() {
    ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Subtle canvas background grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.lineWidth = 1;
    for (let gx = 40; gx < LOGICAL_W; gx += 40) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, LOGICAL_H);
      ctx.stroke();
    }
    for (let gy = 40; gy < LOGICAL_H; gy += 40) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(LOGICAL_W, gy);
      ctx.stroke();
    }

    const matches = runActiveQuery();
    const matchedSet = new Set(matches);
    const stats = qt.lastQueryStats;
    const allNodes = qt.getAllNodes();
    const allPoints = qt.getAllPoints();

    drawVisitedOverlays(stats);
    drawQuadrantGrid(allNodes);
    drawQueryGeometry(matches);

    // Draw all points, highlighting matched ones
    for (const p of allPoints) {
      const hit = matchedSet.has(p);
      if (hit) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(52, 211, 153, 0.25)';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, hit ? 4.2 : 3.1, 0, Math.PI * 2);
      ctx.fillStyle = hit ? '#34d399' : '#e2e8f0';
      ctx.fill();
      ctx.strokeStyle = hit ? '#022c22' : 'rgba(168, 85, 247, 0.65)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    updateTelemetryUI(matches, stats);
  }

  function toLogicalCoords(ev) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / rect.width) * LOGICAL_W,
      y: ((ev.clientY - rect.top) / rect.height) * LOGICAL_H,
    };
  }

  function detectDragTarget(pos) {
    if (state.mode === 'rect') {
      const { x, y, w, h } = state.rect;
      if (Math.abs(pos.x - (x + w)) <= 14 && Math.abs(pos.y - (y + h)) <= 14) {
        return 'rect-resize';
      }
      if (pos.x >= x && pos.x <= x + w && pos.y >= y && pos.y <= y + h) {
        state.dragOffset = { x: pos.x - x, y: pos.y - y };
        return 'rect-move';
      }
      return null;
    }

    if (state.mode === 'radius') {
      const { cx, cy, r } = state.circle;
      if (Math.hypot(pos.x - (cx + r), pos.y - cy) <= 14) {
        return 'circle-resize';
      }
      if (Math.hypot(pos.x - cx, pos.y - cy) <= r) {
        state.dragOffset = { x: pos.x - cx, y: pos.y - cy };
        return 'circle-move';
      }
      return null;
    }

    if (Math.hypot(pos.x - state.nearest.x, pos.y - state.nearest.y) <= 22) {
      return 'nearest-move';
    }
    return null;
  }

  function syncModePanels() {
    el.modeRect.classList.toggle('is-active', state.mode === 'rect');
    el.modeRadius.classList.toggle('is-active', state.mode === 'radius');
    el.modeNearest.classList.toggle('is-active', state.mode === 'nearest');

    el.rectControls.hidden = state.mode !== 'rect';
    el.radiusControls.hidden = state.mode !== 'radius';
    el.nearestControls.hidden = state.mode !== 'nearest';

    if (el.canvasHint) {
      if (state.mode === 'rect') {
        el.canvasHint.textContent =
          'Click empty space to insert point · Drag blue box or corner handle to query';
      } else if (state.mode === 'radius') {
        el.canvasHint.textContent =
          'Click empty space to insert point · Drag circle or rim handle to adjust radius';
      } else {
        el.canvasHint.textContent =
          'Click empty space to insert point · Drag green crosshair to inspect k-NN';
      }
    }
  }

  function rebuildWithCapacity(newCapacity) {
    const existing = qt.getAllPoints();
    qt = new AgencyStudioQuadtree({ x: 0, y: 0, w: LOGICAL_W, h: LOGICAL_H }, newCapacity);
    for (const p of existing) {
      qt.insert(p);
    }
  }

  canvas.addEventListener('pointerdown', (ev) => {
    const pos = toLogicalCoords(ev);
    const target = detectDragTarget(pos);
    if (target) {
      state.dragTarget = target;
      canvas.setPointerCapture(ev.pointerId);
      canvas.classList.add('is-dragging');
      return;
    }

    const ok = addPoint(pos.x, pos.y, 'PT');
    if (ok) {
      el.statusLine.textContent = `Inserted point at (${Math.round(pos.x)}, ${Math.round(pos.y)}) — total ${qt.size} points across ${qt.getNodeCount()} nodes.`;
      render();
    }
  });

  canvas.addEventListener('pointermove', (ev) => {
    const pos = toLogicalCoords(ev);
    state.hoverCoords = pos;

    if (!state.dragTarget) {
      const hoverHit = detectDragTarget(pos);
      canvas.style.cursor = hoverHit ? (hoverHit.endsWith('resize') ? 'nwse-resize' : 'grab') : 'crosshair';
      return;
    }

    if (state.dragTarget === 'rect-move') {
      state.rect.x = Math.max(0, Math.min(LOGICAL_W - state.rect.w, pos.x - state.dragOffset.x));
      state.rect.y = Math.max(0, Math.min(LOGICAL_H - state.rect.h, pos.y - state.dragOffset.y));
    } else if (state.dragTarget === 'rect-resize') {
      state.rect.w = Math.max(24, Math.min(LOGICAL_W - state.rect.x, Math.round(pos.x - state.rect.x)));
      state.rect.h = Math.max(24, Math.min(LOGICAL_H - state.rect.y, Math.round(pos.y - state.rect.y)));
      el.rectWidthRange.value = String(state.rect.w);
      el.rectWidthVal.textContent = `${state.rect.w} px`;
      el.rectHeightRange.value = String(state.rect.h);
      el.rectHeightVal.textContent = `${state.rect.h} px`;
    } else if (state.dragTarget === 'circle-move') {
      state.circle.cx = Math.max(0, Math.min(LOGICAL_W, pos.x - state.dragOffset.x));
      state.circle.cy = Math.max(0, Math.min(LOGICAL_H, pos.y - state.dragOffset.y));
    } else if (state.dragTarget === 'circle-resize') {
      const nextR = Math.round(Math.max(16, Math.min(260, Math.hypot(pos.x - state.circle.cx, pos.y - state.circle.cy))));
      state.circle.r = nextR;
      el.radiusRange.value = String(nextR);
      el.radiusVal.textContent = `${nextR} px`;
    } else if (state.dragTarget === 'nearest-move') {
      state.nearest.x = Math.max(0, Math.min(LOGICAL_W, pos.x));
      state.nearest.y = Math.max(0, Math.min(LOGICAL_H, pos.y));
    }

    render();
  });

  const endDrag = (ev) => {
    if (!state.dragTarget) return;
    state.dragTarget = null;
    canvas.classList.remove('is-dragging');
    if (canvas.hasPointerCapture(ev.pointerId)) {
      canvas.releasePointerCapture(ev.pointerId);
    }
    el.statusLine.textContent = `Updated ${state.mode} query — Quadtree visited ${qt.lastQueryStats?.nodesVisited ?? 0} nodes vs ${qt.size} brute-force checks.`;
  };

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  el.modeRect.addEventListener('click', () => {
    state.mode = 'rect';
    syncModePanels();
    render();
  });
  el.modeRadius.addEventListener('click', () => {
    state.mode = 'radius';
    syncModePanels();
    render();
  });
  el.modeNearest.addEventListener('click', () => {
    state.mode = 'nearest';
    syncModePanels();
    render();
  });

  el.capacityRange.addEventListener('input', () => {
    const cap = Number(el.capacityRange.value);
    el.capacityValue.textContent = String(cap);
    rebuildWithCapacity(cap);
    el.statusLine.textContent = `Rebuilt Quadtree with node capacity ${cap} (${qt.getNodeCount()} total nodes, depth ${qt.getMaxDepth()}).`;
    render();
  });

  el.rectWidthRange.addEventListener('input', () => {
    state.rect.w = Number(el.rectWidthRange.value);
    state.rect.x = Math.min(state.rect.x, LOGICAL_W - state.rect.w);
    el.rectWidthVal.textContent = `${state.rect.w} px`;
    render();
  });

  el.rectHeightRange.addEventListener('input', () => {
    state.rect.h = Number(el.rectHeightRange.value);
    state.rect.y = Math.min(state.rect.y, LOGICAL_H - state.rect.h);
    el.rectHeightVal.textContent = `${state.rect.h} px`;
    render();
  });

  el.radiusRange.addEventListener('input', () => {
    state.circle.r = Number(el.radiusRange.value);
    el.radiusVal.textContent = `${state.circle.r} px`;
    render();
  });

  el.nearestKRange.addEventListener('input', () => {
    state.nearest.k = Number(el.nearestKRange.value);
    el.nearestKVal.textContent = `${state.nearest.k}`;
    render();
  });

  el.toggleGrid.addEventListener('change', () => {
    state.showGrid = el.toggleGrid.checked;
    if (el.gridOverlay) {
      el.gridOverlay.hidden = !state.showGrid;
    }
    render();
  });
  el.toggleVisited.addEventListener('change', () => {
    state.showVisited = el.toggleVisited.checked;
    render();
  });
  el.toggleLabels.addEventListener('change', () => {
    state.showLabels = el.toggleLabels.checked;
    render();
  });

  el.seedRandomBtn.addEventListener('click', () => {
    seedUniformRandom(60);
    el.statusLine.textContent = `Seeded +60 uniform points (${qt.size} total, ${qt.getNodeCount()} nodes).`;
    render();
  });

  el.seedClusterBtn.addEventListener('click', () => {
    seedClusteredDemo(4, 24);
    el.statusLine.textContent = `Seeded +96 clustered hotspot points (${qt.size} total, depth ${qt.getMaxDepth()}).`;
    render();
  });

  el.clearBtn.addEventListener('click', () => {
    qt.clear();
    pointCounter = 0;
    el.statusLine.textContent = 'Canvas cleared. Click anywhere on the spatial canvas to insert points.';
    render();
  });

  window.addEventListener('resize', () => {
    setupHiDpiCanvas();
    render();
  });

  setupHiDpiCanvas();
  seedClusteredDemo(4, 22);
  syncModePanels();
  render();
  el.statusLine.textContent = `Initialized ${qt.size} clustered agency points across ${qt.getNodeCount()} quadtree nodes (capacity ${qt.capacity}).`;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initQuadtreeStudioUI);
  } else {
    initQuadtreeStudioUI();
  }
}
