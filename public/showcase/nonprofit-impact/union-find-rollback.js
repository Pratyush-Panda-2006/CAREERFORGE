/**
 * TerraInitia (Nonprofit Impact) — Disjoint Set Union (Union-Find) with Rollback Snapshots
 *
 * Models global reforestation sites and community partner coalitions as disjoint sets:
 * - Supports union-by-rank (default) and union-by-size balancing heuristics
 * - Iterative find(x) WITHOUT path compression so every merge is reversible in O(1)
 * - Worst-case tree height stays bounded by floor(log2(n)), ensuring O(log n) find/union
 *   and deterministic checkpoint rollback restoration
 *
 * Works both as a pure ES module in Node.js (`node:test`) and as an interactive SVG visualizer.
 */

export const COALITION_SITES = Object.freeze([
  Object.freeze({ code: 'AMZ-N', name: 'Amazon North' }),
  Object.freeze({ code: 'CGO-B', name: 'Congo Basin' }),
  Object.freeze({ code: 'BOR-1', name: 'Boreal Belt' }),
  Object.freeze({ code: 'IDN-P', name: 'Peatland Reserve' }),
  Object.freeze({ code: 'AND-W', name: 'Andes Watershed' }),
  Object.freeze({ code: 'MNG-E', name: 'Mangrove Estuary' }),
  Object.freeze({ code: 'KEN-R', name: 'Rift Valley' }),
  Object.freeze({ code: 'IND-G', name: 'Western Ghats' }),
  Object.freeze({ code: 'NZL-K', name: 'Kauri Sanctuary' }),
  Object.freeze({ code: 'COR-M', name: 'Coral Nursery' }),
  Object.freeze({ code: 'SAH-G', name: 'Great Green Wall' }),
  Object.freeze({ code: 'MEC-S', name: 'Mesoamerican Link' }),
  Object.freeze({ code: 'MAD-F', name: 'Madagascar Forest' }),
  Object.freeze({ code: 'SIB-T', name: 'Taiga Reserve' }),
  Object.freeze({ code: 'PAT-C', name: 'Patagonian Steppe' }),
  Object.freeze({ code: 'AUS-R', name: 'Barrier Reef Hub' }),
]);

const VALID_STRATEGIES = new Set(['rank', 'size']);
const SVG_NS = 'http://www.w3.org/2000/svg';

const COMPONENT_PALETTE = Object.freeze([
  { stroke: '#22c55e', fill: 'rgba(34, 197, 94, 0.16)', text: '#86efac' },
  { stroke: '#06b6d4', fill: 'rgba(6, 182, 212, 0.16)', text: '#67e8f9' },
  { stroke: '#14b8a6', fill: 'rgba(20, 184, 166, 0.16)', text: '#5eead4' },
  { stroke: '#f59e0b', fill: 'rgba(245, 158, 11, 0.16)', text: '#fcd34d' },
  { stroke: '#4ade80', fill: 'rgba(74, 222, 128, 0.15)', text: '#bbf7d0' },
  { stroke: '#38bdf8', fill: 'rgba(56, 189, 248, 0.15)', text: '#bae6fd' },
  { stroke: '#34d399', fill: 'rgba(52, 211, 153, 0.15)', text: '#a7f3d0' },
  { stroke: '#fbbf24', fill: 'rgba(251, 191, 36, 0.14)', text: '#fde68a' },
]);

/**
 * In-memory Disjoint Set Union (Union-Find) engine with union-by-rank/size
 * and reversible rollback checkpoints.
 *
 * Path compression is deliberately disabled so each union stores a single O(1)
 * undo frame (`parent`, `child`, `prevParentRank`, `prevParentSize`). Because
 * balanced attachment keeps tree height <= floor(log2(n)), `find(x)` and
 * `union(a, b)` run in O(log n) worst-case time while checkpoints roll back cleanly.
 */
export class NonprofitImpactRollbackDsu {
  /**
   * @param {number} [n=12] Number of isolated elements indexed `0 .. n - 1`.
   * @param {{ strategy?: 'rank' | 'size', labels?: string[] }} [options]
   */
  constructor(n = 12, options = {}) {
    if (!Number.isInteger(n) || n < 0) {
      throw new RangeError(`Node count n must be a non-negative integer, received ${n}`);
    }

    const opts = options && typeof options === 'object' ? options : {};
    const strategy = opts.strategy === undefined ? 'rank' : opts.strategy;
    if (!VALID_STRATEGIES.has(strategy)) {
      throw new RangeError(`Invalid strategy "${strategy}". Expected "rank" or "size".`);
    }

    if (opts.labels !== undefined) {
      if (!Array.isArray(opts.labels) || opts.labels.length !== n) {
        throw new RangeError(`labels must be an array of length ${n}`);
      }
    }

    this.n = n;
    this.strategy = strategy;
    this.labels = opts.labels
      ? opts.labels.map((label) => String(label))
      : Array.from({ length: n }, (_, i) => `Site ${i}`);

    this.parent = [];
    this.rank = [];
    this.size = [];
    this.components = n;
    this.history = [];
    this.checkpoints = [];
    this._checkpointSeq = 0;
    this._redundantUnions = 0;
    this._rollbackCount = 0;

    this.reset();
  }

  /**
   * Validates that `x` is a valid element index in `[0, n - 1]`.
   * @param {number} x
   */
  _assertNode(x) {
    if (!Number.isInteger(x) || x < 0 || x >= this.n) {
      throw new RangeError(
        this.n === 0
          ? `Cannot access node ${x} on an empty DSU (n = 0)`
          : `Node index ${x} is out of bounds [0, ${this.n - 1}]`
      );
    }
  }

  /**
   * Resets all nodes into isolated singleton components and clears undo history & checkpoints.
   * @returns {number} Restored component count (`this.n`).
   */
  reset() {
    this.parent = Array.from({ length: this.n }, (_, i) => i);
    this.rank = new Array(this.n).fill(0);
    this.size = new Array(this.n).fill(1);
    this.components = this.n;
    this.history = [];
    this.checkpoints = [];
    this._checkpointSeq = 0;
    this._redundantUnions = 0;
    this._rollbackCount = 0;
    return this.components;
  }

  /**
   * Finds the root leader representative of `x` iteratively without path compression.
   * Time complexity: O(log n) worst-case.
   * @param {number} x
   * @returns {number}
   */
  find(x) {
    this._assertNode(x);
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
    }
    return cur;
  }

  /**
   * Returns `true` if `a` and `b` currently belong to the same connected component.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing `a` and `b` using union-by-rank or union-by-size.
   * Self-loops (`a === b`) and already-connected pairs are strict idempotent no-ops:
   * they return `false` and do not push onto the undo history stack.
   *
   * Time complexity: O(log n) worst-case.
   * @param {number} a
   * @param {number} b
   * @returns {boolean} `true` if two distinct components were merged, `false` otherwise.
   */
  union(a, b) {
    this._assertNode(a);
    this._assertNode(b);

    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) {
      this._redundantUnions += 1;
      return false;
    }

    const useSize = this.strategy === 'size';
    const shouldSwap = useSize
      ? this.size[ra] < this.size[rb]
      : this.rank[ra] < this.rank[rb];

    if (shouldSwap) {
      const tmp = ra;
      ra = rb;
      rb = tmp;
    }

    const prevParentRank = this.rank[ra];
    const prevParentSize = this.size[ra];
    const childRank = this.rank[rb];
    const childSize = this.size[rb];

    this.parent[rb] = ra;
    this.size[ra] = prevParentSize + childSize;

    let rankIncremented = false;
    if (useSize) {
      // Under union-by-size with no path compression, rank tracks exact subtree height.
      const candidateRank = childRank + 1;
      if (candidateRank > prevParentRank) {
        this.rank[ra] = candidateRank;
        rankIncremented = true;
      }
    } else if (prevParentRank === childRank) {
      this.rank[ra] = prevParentRank + 1;
      rankIncremented = true;
    }

    this.history.push({
      step: this.history.length + 1,
      a,
      b,
      parent: ra,
      child: rb,
      prevParentRank,
      prevParentSize,
      childRank,
      childSize,
      newParentRank: this.rank[ra],
      newParentSize: this.size[ra],
      rankIncremented,
      strategy: this.strategy,
      componentsAfter: this.components - 1,
    });

    this.components -= 1;
    return true;
  }

  /**
   * Captures a rollback checkpoint at the current undo-stack depth.
   * Returns the integer history length so callers can pass it to `rollback(checkpoint)`.
   *
   * Time complexity: O(1) (note: computing display metadata `maxDepth` walks nodes;
   * callers on hot paths get identical O(1) undo-stack capture semantics).
   * @param {string} [label] Optional label displayed on checkpoint stack cards.
   * @returns {number}
   */
  snapshot(label) {
    this._checkpointSeq += 1;
    const historyLength = this.history.length;
    const cleanLabel =
      typeof label === 'string' && label.trim().length > 0
        ? label.trim().slice(0, 48)
        : `Checkpoint #${this._checkpointSeq}`;

    this.checkpoints.push({
      id: this._checkpointSeq,
      label: cleanLabel,
      historyLength,
      components: this.components,
      maxDepth: this.getMaxDepth(),
    });

    return historyLength;
  }

  /**
   * Reverts all union operations performed after `checkpoint`.
   * - When `checkpoint` is omitted (`undefined`), pops the most recent checkpoint from the
   *   stack (or reverts to `0` if no checkpoints exist).
   * - When `checkpoint` is an explicit non-negative integer (or a checkpoint metadata
   *   object carrying `historyLength`), reverts to that target and discards only checkpoints
   *   strictly above `target`, keeping the target checkpoint reusable.
   *
   * Each undone union restores parent/rank/size/components in O(1).
   * @param {number | { historyLength: number }} [checkpoint]
   * @returns {number} Updated connected-component count.
   */
  rollback(checkpoint) {
    let target;
    let poppedLatest = false;

    if (checkpoint === undefined) {
      if (this.checkpoints.length > 0) {
        target = this.checkpoints.pop().historyLength;
        poppedLatest = true;
      } else {
        target = 0;
      }
    } else if (checkpoint !== null && typeof checkpoint === 'object' && 'historyLength' in checkpoint) {
      target = checkpoint.historyLength;
    } else {
      target = checkpoint;
    }

    if (!Number.isInteger(target) || target < 0 || target > this.history.length) {
      throw new RangeError(
        `Invalid rollback checkpoint ${String(target)}; expected integer in [0, ${this.history.length}]`
      );
    }

    let undone = 0;
    while (this.history.length > target) {
      const op = this.history.pop();
      this.parent[op.child] = op.child;
      this.rank[op.parent] = op.prevParentRank;
      this.size[op.parent] = op.prevParentSize;
      this.components += 1;
      undone += 1;
    }

    while (
      this.checkpoints.length > 0 &&
      this.checkpoints[this.checkpoints.length - 1].historyLength > target
    ) {
      this.checkpoints.pop();
    }

    if (undone > 0 || poppedLatest) {
      this._rollbackCount += 1;
    }

    return this.components;
  }

  /**
   * Undoes exactly one union operation in O(1).
   * Removes any checkpoints strictly above the new history length.
   * @returns {object | null} The undone operation record, or `null` if history is empty.
   */
  stepBack() {
    if (this.history.length === 0) return null;
    const op = this.history.pop();
    this.parent[op.child] = op.child;
    this.rank[op.parent] = op.prevParentRank;
    this.size[op.parent] = op.prevParentSize;
    this.components += 1;
    this._rollbackCount += 1;

    while (
      this.checkpoints.length > 0 &&
      this.checkpoints[this.checkpoints.length - 1].historyLength > this.history.length
    ) {
      this.checkpoints.pop();
    }

    return { ...op };
  }

  /**
   * Returns the current number of disjoint connected components.
   * @returns {number}
   */
  getComponentCount() {
    return this.components;
  }

  /**
   * Returns the size of the component containing `x`.
   * @param {number} x
   * @returns {number}
   */
  getComponentSize(x) {
    return this.size[this.find(x)];
  }

  /**
   * Returns the stored rank (upper bound on height; exact height in `size` mode) of node `x`.
   * @param {number} x
   * @returns {number}
   */
  getRank(x) {
    this._assertNode(x);
    return this.rank[x];
  }

  /**
   * Returns the direct parent pointer of node `x` (`x` itself if `x` is a root leader).
   * @param {number} x
   * @returns {number}
   */
  getParent(x) {
    this._assertNode(x);
    return this.parent[x];
  }

  /**
   * Traces the ancestry path `[x, parent[x], ..., root]` without modifying pointers.
   * @param {number} x
   * @returns {number[]}
   */
  getPathToRoot(x) {
    this._assertNode(x);
    const path = [x];
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
      path.push(cur);
    }
    return path;
  }

  /**
   * Returns the hop distance from node `x` to its root leader.
   * @param {number} x
   * @returns {number}
   */
  getDepth(x) {
    return this.getPathToRoot(x).length - 1;
  }

  /**
   * Returns the maximum parent-pointer hop depth across all nodes in the forest.
   * Always bounded by `floor(log2(n))` for `n >= 1`.
   * @returns {number}
   */
  getMaxDepth() {
    let maxDepth = 0;
    for (let i = 0; i < this.n; i++) {
      const d = this.getDepth(i);
      if (d > maxDepth) maxDepth = d;
    }
    return maxDepth;
  }

  /**
   * Returns a defensive copy of the parent-pointer array.
   * @returns {number[]}
   */
  getParentArray() {
    return this.parent.slice();
  }

  /**
   * Returns a defensive copy of the rank array.
   * @returns {number[]}
   */
  getRankArray() {
    return this.rank.slice();
  }

  /**
   * Returns a defensive copy of the subtree-size array.
   * @returns {number[]}
   */
  getSizeArray() {
    return this.size.slice();
  }

  /**
   * Returns all connected components grouped by root leader.
   * Sorted by descending component size, then ascending root index.
   * @returns {Array<{ root: number, rank: number, size: number, members: number[] }>}
   */
  getComponents() {
    const groups = new Map();
    for (let i = 0; i < this.n; i++) {
      const root = this.find(i);
      if (!groups.has(root)) {
        groups.set(root, []);
      }
      groups.get(root).push(i);
    }

    return Array.from(groups.entries())
      .map(([root, members]) => ({
        root,
        rank: this.rank[root],
        size: this.size[root],
        members,
      }))
      .sort((a, b) => b.size - a.size || a.root - b.root);
  }

  /**
   * Returns a defensive copy of the undo history stack (oldest to newest).
   * @returns {object[]}
   */
  getHistory() {
    return this.history.map((entry) => ({ ...entry }));
  }

  /**
   * Returns a defensive copy of saved checkpoints (oldest to newest).
   * @returns {object[]}
   */
  getCheckpoints() {
    return this.checkpoints.map((cp) => ({ ...cp }));
  }

  /**
   * Returns runtime telemetry for dashboards and tests.
   */
  getStats() {
    return {
      nodeCount: this.n,
      strategy: this.strategy,
      components: this.components,
      historyLength: this.history.length,
      checkpointCount: this.checkpoints.length,
      maxDepth: this.getMaxDepth(),
      depthBound: this.n > 1 ? Math.floor(Math.log2(this.n)) : 0,
      redundantUnions: this._redundantUnions,
      rollbackCount: this._rollbackCount,
    };
  }

  /**
   * Returns a complete immutable-copy snapshot of the engine state.
   */
  getState() {
    return {
      n: this.n,
      strategy: this.strategy,
      labels: this.labels.slice(),
      parent: this.getParentArray(),
      rank: this.getRankArray(),
      size: this.getSizeArray(),
      components: this.components,
      history: this.getHistory(),
      checkpoints: this.getCheckpoints(),
      stats: this.getStats(),
    };
  }
}

/* ============================================================================
 * Interactive Browser Visualizer Controller
 * Guarded so Node.js unit tests can import `NonprofitImpactRollbackDsu` cleanly.
 * ========================================================================== */

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function createHtmlElement(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function formatSiteShort(index) {
  const site = COALITION_SITES[index];
  return site ? `${index} · ${site.code}` : `Node ${index}`;
}

function formatSiteLabel(index) {
  const site = COALITION_SITES[index];
  return site ? `${index} — ${site.code} (${site.name})` : `Node ${index}`;
}

function computeForestLayout(dsu) {
  const n = dsu.n;
  const children = Array.from({ length: n }, () => []);
  const roots = [];

  for (let i = 0; i < n; i++) {
    const p = dsu.parent[i];
    if (p === i) {
      roots.push(i);
    } else {
      children[p].push(i);
    }
  }

  roots.sort((a, b) => dsu.size[b] - dsu.size[a] || a - b);
  for (let i = 0; i < n; i++) {
    children[i].sort((a, b) => dsu.size[b] - dsu.size[a] || a - b);
  }

  const slotWidth = 96;
  const levelHeight = 104;
  const padX = 48;
  const padTop = 64;
  const padBottom = 62;
  const treeGap = 32;

  const spanCache = new Array(n).fill(1);
  const measureSpan = (node) => {
    const kids = children[node];
    if (kids.length === 0) {
      spanCache[node] = 1;
      return 1;
    }
    let total = 0;
    for (const child of kids) {
      total += measureSpan(child);
    }
    spanCache[node] = Math.max(1, total);
    return spanCache[node];
  };

  for (const root of roots) {
    measureSpan(root);
  }

  const positions = new Map();
  let maxDepth = 0;

  const placeSubtree = (node, startX, depth, rootId) => {
    if (depth > maxDepth) maxDepth = depth;
    const myWidth = spanCache[node] * slotWidth;
    const x = startX + myWidth / 2;
    const y = padTop + depth * levelHeight;
    positions.set(node, {
      id: node,
      x,
      y,
      depth,
      root: rootId,
      isRoot: dsu.parent[node] === node,
      rank: dsu.rank[node],
      size: dsu.size[node],
    });

    let cursorX = startX;
    for (const child of children[node]) {
      const childWidth = spanCache[child] * slotWidth;
      placeSubtree(child, cursorX, depth + 1, rootId);
      cursorX += childWidth;
    }
  };

  let cursorX = padX;
  const rootColorIndex = new Map();
  roots.forEach((root, idx) => {
    rootColorIndex.set(root, idx % COMPONENT_PALETTE.length);
    const treeWidth = spanCache[root] * slotWidth;
    placeSubtree(root, cursorX, 0, root);
    cursorX += treeWidth + treeGap;
  });

  const width = Math.max(760, cursorX - treeGap + padX);
  const height = Math.max(250, padTop + maxDepth * levelHeight + padBottom);

  const edges = [];
  for (let i = 0; i < n; i++) {
    const p = dsu.parent[i];
    if (p !== i) {
      edges.push({
        child: i,
        parent: p,
        from: positions.get(i),
        to: positions.get(p),
        root: positions.get(i).root,
      });
    }
  }

  return { width, height, positions, edges, roots, rootColorIndex };
}

function initVisualizer() {
  const els = {
    componentCountValue: document.getElementById('component-count-value'),
    metricMaxDepth: document.getElementById('metric-max-depth'),
    metricDepthBound: document.getElementById('metric-depth-bound'),
    metricHistoryDepth: document.getElementById('metric-history-depth'),
    metricCheckpointCount: document.getElementById('metric-checkpoint-count'),
    metricRedundantCount: document.getElementById('metric-redundant-count'),
    metricRollbackCount: document.getElementById('metric-rollback-count'),
    metricStrategy: document.getElementById('metric-strategy'),
    strategySelect: document.getElementById('strategy-select'),
    nodeCountSelect: document.getElementById('node-count-select'),
    unionForm: document.getElementById('union-form'),
    nodeUSelect: document.getElementById('node-u-select'),
    nodeVSelect: document.getElementById('node-v-select'),
    btnFind: document.getElementById('btn-find'),
    btnCheckConnected: document.getElementById('btn-check-connected'),
    checkpointLabelInput: document.getElementById('checkpoint-label-input'),
    btnSnapshot: document.getElementById('btn-snapshot'),
    btnRollbackLatest: document.getElementById('btn-rollback-latest'),
    btnStepBack: document.getElementById('btn-step-back'),
    btnReset: document.getElementById('btn-reset'),
    statusBanner: document.getElementById('status-banner'),
    forestSvg: document.getElementById('forest-svg'),
    checkpointStack: document.getElementById('checkpoint-stack'),
    historyLog: document.getElementById('history-log'),
    stateTableBody: document.getElementById('state-table-body'),
    componentGroups: document.getElementById('component-groups'),
  };

  if (!els.forestSvg || !els.unionForm) {
    return;
  }

  let dsu = new NonprofitImpactRollbackDsu(12, {
    strategy: 'rank',
    labels: COALITION_SITES.slice(0, 12).map((s) => s.code),
  });
  let tracedPath = [];
  let tracedEdgeSet = new Set();
  let lastUnionEdge = null;
  let lastMessage = {
    tone: 'neutral',
    text: 'Ready. Select two reforestation sites and click Union (u, v), or load a coalition scenario.',
  };

  const setStatus = (text, tone = 'neutral') => {
    lastMessage = { text, tone };
    els.statusBanner.textContent = text;
    els.statusBanner.dataset.tone = tone;
  };

  const clearTrace = () => {
    tracedPath = [];
    tracedEdgeSet = new Set();
  };

  const setTraceForNode = (nodeId) => {
    const path = dsu.getPathToRoot(nodeId);
    tracedPath = path;
    tracedEdgeSet = new Set();
    for (let i = 0; i < path.length - 1; i++) {
      tracedEdgeSet.add(`${path[i]}->${path[i + 1]}`);
    }
    return path;
  };

  const populateNodeSelects = () => {
    const prevU = Number.parseInt(els.nodeUSelect.value, 10);
    const prevV = Number.parseInt(els.nodeVSelect.value, 10);
    els.nodeUSelect.replaceChildren();
    els.nodeVSelect.replaceChildren();

    for (let i = 0; i < dsu.n; i++) {
      const label = formatSiteLabel(i);
      const optU = createHtmlElement('option', '', label);
      optU.value = String(i);
      const optV = createHtmlElement('option', '', label);
      optV.value = String(i);
      els.nodeUSelect.appendChild(optU);
      els.nodeVSelect.appendChild(optV);
    }

    const safeU = Number.isInteger(prevU) && prevU >= 0 && prevU < dsu.n ? prevU : 0;
    const safeV = Number.isInteger(prevV) && prevV >= 0 && prevV < dsu.n ? prevV : Math.min(1, dsu.n - 1);
    els.nodeUSelect.value = String(safeU);
    els.nodeVSelect.value = String(safeV);
  };

  const renderForest = () => {
    const svg = els.forestSvg;
    const layout = computeForestLayout(dsu);
    svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
    svg.setAttribute('width', String(layout.width));
    svg.setAttribute('height', String(layout.height));
    svg.replaceChildren();

    const defs = createSvgElement('defs');
    const markerSpecs = [
      { id: 'arrow-default', color: '#4ade80' },
      { id: 'arrow-trace', color: '#06b6d4' },
      { id: 'arrow-latest', color: '#f59e0b' },
    ];
    for (const spec of markerSpecs) {
      const marker = createSvgElement('marker', {
        id: spec.id,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '6.5',
        markerHeight: '6.5',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(
        createSvgElement('path', {
          d: 'M 0 1.5 L 10 5 L 0 8.5 z',
          fill: spec.color,
        })
      );
      defs.appendChild(marker);
    }
    svg.appendChild(defs);

    const edgeLayer = createSvgElement('g', { class: 'edge-layer' });
    const nodeRadius = 26;

    for (const edge of layout.edges) {
      const edgeKey = `${edge.child}->${edge.parent}`;
      const isTraced = tracedEdgeSet.has(edgeKey);
      const isLatest = lastUnionEdge === edgeKey;

      const dx = edge.to.x - edge.from.x;
      const dy = edge.to.y - edge.from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      // Start at child edge, terminate cleanly at parent circle boundary
      const x1 = edge.from.x + ux * (nodeRadius + 2);
      const y1 = edge.from.y + uy * (nodeRadius + 2);
      const x2 = edge.to.x - ux * (nodeRadius + 8);
      const y2 = edge.to.y - uy * (nodeRadius + 8);

      const palette = COMPONENT_PALETTE[layout.rootColorIndex.get(edge.root) ?? 0];
      const classes = ['parent-link'];
      let markerId = 'arrow-default';
      let stroke = palette.stroke;

      if (isTraced) {
        classes.push('parent-link--traced');
        markerId = 'arrow-trace';
        stroke = '#06b6d4';
      } else if (isLatest) {
        classes.push('parent-link--latest');
        markerId = 'arrow-latest';
        stroke = '#f59e0b';
      }

      const midY = (y1 + y2) / 2;
      const d =
        Math.abs(dx) < 8
          ? `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`
          : `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;

      const pathEl = createSvgElement('path', {
        d,
        class: classes.join(' '),
        stroke,
        'marker-end': `url(#${markerId})`,
      });
      edgeLayer.appendChild(pathEl);
    }
    svg.appendChild(edgeLayer);

    const tracedSet = new Set(tracedPath);
    const nodeLayer = createSvgElement('g', { class: 'node-layer' });

    for (let i = 0; i < dsu.n; i++) {
      const pos = layout.positions.get(i);
      const palette = COMPONENT_PALETTE[layout.rootColorIndex.get(pos.root) ?? 0];
      const isTraced = tracedSet.has(i);
      const isLatestChild = lastUnionEdge !== null && lastUnionEdge.startsWith(`${i}->`);
      const site = COALITION_SITES[i];
      const nodeClasses = ['forest-node'];
      if (pos.isRoot) nodeClasses.push('forest-node--root');
      if (isTraced) nodeClasses.push('forest-node--traced');
      if (isLatestChild) nodeClasses.push('forest-node--latest');

      const g = createSvgElement('g', {
        class: nodeClasses.join(' '),
        transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
        role: 'button',
        tabindex: '0',
        'aria-label': `${formatSiteLabel(i)}, ${pos.isRoot ? 'root leader' : `parent ${dsu.parent[i]}`}, rank ${pos.rank}, size ${pos.size}`,
      });

      if (pos.isRoot) {
        g.appendChild(
          createSvgElement('circle', {
            r: String(nodeRadius + 7),
            class: 'root-halo',
            stroke: palette.stroke,
          })
        );

        const badgeG = createSvgElement('g', {
          transform: `translate(0, ${-(nodeRadius + 15)})`,
        });
        badgeG.appendChild(
          createSvgElement('rect', {
            x: '-20',
            y: '-9',
            width: '40',
            height: '15',
            rx: '7.5',
            class: 'root-pill',
          })
        );
        const badgeText = createSvgElement('text', {
          class: 'root-pill-text',
          'text-anchor': 'middle',
          y: '2',
        });
        badgeText.textContent = 'ROOT';
        badgeG.appendChild(badgeText);
        g.appendChild(badgeG);
      }

      const circle = createSvgElement('circle', {
        r: String(nodeRadius),
        class: 'node-circle',
        fill: pos.isRoot ? 'rgba(10, 44, 24, 0.96)' : 'rgba(6, 24, 14, 0.94)',
        stroke: isTraced ? '#06b6d4' : isLatestChild ? '#f59e0b' : palette.stroke,
      });
      g.appendChild(circle);

      const idText = createSvgElement('text', {
        class: 'node-id',
        'text-anchor': 'middle',
        y: '-3',
      });
      idText.textContent = String(i);
      g.appendChild(idText);

      const codeText = createSvgElement('text', {
        class: 'node-code',
        'text-anchor': 'middle',
        y: '11',
        fill: palette.text,
      });
      codeText.textContent = site ? site.code : `N${i}`;
      g.appendChild(codeText);

      // Rank / size pill below node
      const metaG = createSvgElement('g', {
        transform: `translate(0, ${nodeRadius + 14})`,
      });
      metaG.appendChild(
        createSvgElement('rect', {
          x: '-30',
          y: '-8',
          width: '60',
          height: '16',
          rx: '8',
          class: 'meta-pill',
        })
      );
      const metaText = createSvgElement('text', {
        class: 'meta-pill-text',
        'text-anchor': 'middle',
        y: '3.5',
      });
      metaText.textContent = `r:${pos.rank} s:${pos.size}`;
      metaG.appendChild(metaText);
      g.appendChild(metaG);

      const handleNodeActivate = (shiftKey) => {
        if (shiftKey) {
          els.nodeVSelect.value = String(i);
          setStatus(`Selected ${formatSiteShort(i)} as target v. Click Union (u, v) to link.`, 'neutral');
        } else {
          els.nodeUSelect.value = String(i);
          const path = setTraceForNode(i);
          const root = path[path.length - 1];
          setStatus(
            `find(${i}) → root ${formatSiteShort(root)} via path [${path.join(' → ')}] (${path.length - 1} hop${path.length - 1 === 1 ? '' : 's'}, no path compression).`,
            'info'
          );
        }
        renderAll();
      };

      g.addEventListener('click', (event) => handleNodeActivate(event.shiftKey));
      g.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleNodeActivate(event.shiftKey);
        }
      });

      nodeLayer.appendChild(g);
    }

    svg.appendChild(nodeLayer);
  };

  const renderCheckpoints = () => {
    const container = els.checkpointStack;
    container.replaceChildren();
    const list = dsu.getCheckpoints();

    if (list.length === 0) {
      const empty = createHtmlElement('div', 'empty-state');
      empty.appendChild(createHtmlElement('p', 'empty-title', 'No checkpoints saved yet'));
      empty.appendChild(
        createHtmlElement(
          'p',
          'empty-copy',
          'Create a snapshot before testing tentative grant mergers so you can roll back cleanly.'
        )
      );
      container.appendChild(empty);
      return;
    }

    for (let idx = list.length - 1; idx >= 0; idx--) {
      const cp = list[idx];
      const isTop = idx === list.length - 1;
      const card = createHtmlElement('article', `checkpoint-card${isTop ? ' checkpoint-card--top' : ''}`);

      const header = createHtmlElement('div', 'checkpoint-card-head');
      const titleWrap = createHtmlElement('div', 'checkpoint-title-wrap');
      titleWrap.appendChild(createHtmlElement('span', 'checkpoint-label', cp.label));
      if (isTop) {
        titleWrap.appendChild(createHtmlElement('span', 'checkpoint-badge-top', 'TOP'));
      }
      header.appendChild(titleWrap);
      header.appendChild(createHtmlElement('span', 'checkpoint-depth', `@ op #${cp.historyLength}`));
      card.appendChild(header);

      const meta = createHtmlElement('div', 'checkpoint-meta');
      meta.appendChild(createHtmlElement('span', '', `${cp.components} coalitions`));
      meta.appendChild(createHtmlElement('span', '', `max depth ${cp.maxDepth}`));
      const opsAbove = dsu.history.length - cp.historyLength;
      meta.appendChild(
        createHtmlElement('span', opsAbove > 0 ? 'checkpoint-delta' : '', opsAbove > 0 ? `${opsAbove} undoable` : 'at head')
      );
      card.appendChild(meta);

      const btn = createHtmlElement('button', 'btn btn-rollback-card', opsAbove > 0 ? `Rollback (${opsAbove} op${opsAbove === 1 ? '' : 's'})` : 'Restore checkpoint');
      btn.type = 'button';
      btn.addEventListener('click', () => {
        const prevOps = dsu.history.length;
        const comps = dsu.rollback(cp.historyLength);
        const undone = prevOps - dsu.history.length;
        clearTrace();
        const latest = dsu.history[dsu.history.length - 1];
        lastUnionEdge = latest ? `${latest.child}->${latest.parent}` : null;
        setStatus(
          `Rolled back ${undone} merge${undone === 1 ? '' : 's'} to "${cp.label}" (op #${cp.historyLength}). Active coalitions: ${comps}.`,
          'warn'
        );
        renderAll();
      });
      card.appendChild(btn);

      container.appendChild(card);
    }
  };

  const renderHistory = () => {
    const log = els.historyLog;
    log.replaceChildren();
    const entries = dsu.getHistory();

    if (entries.length === 0) {
      const empty = createHtmlElement('li', 'history-empty', 'Undo stack is empty — no active merges recorded.');
      log.appendChild(empty);
      return;
    }

    for (let i = entries.length - 1; i >= 0; i--) {
      const op = entries[i];
      const item = createHtmlElement('li', `history-item${i === entries.length - 1 ? ' history-item--latest' : ''}`);
      const top = createHtmlElement('div', 'history-item-head');
      top.appendChild(createHtmlElement('span', 'history-step', `#${op.step}`));
      top.appendChild(createHtmlElement('span', 'history-call', `union(${op.a}, ${op.b})`));
      top.appendChild(createHtmlElement('span', 'history-attach', `${op.child} → ${op.parent}`));
      item.appendChild(top);

      const rankNote = op.rankIncremented
        ? `rank[${op.parent}]: ${op.prevParentRank}→${op.newParentRank}`
        : `rank[${op.parent}]: ${op.prevParentRank}`;
      const sizeNote = `size[${op.parent}]: ${op.prevParentSize}→${op.newParentSize}`;
      item.appendChild(createHtmlElement('div', 'history-item-meta', `${rankNote} · ${sizeNote} · ${op.componentsAfter} sets`));
      log.appendChild(item);
    }
  };

  const renderStateTable = () => {
    const tbody = els.stateTableBody;
    tbody.replaceChildren();
    const tracedSet = new Set(tracedPath);

    for (let i = 0; i < dsu.n; i++) {
      const root = dsu.find(i);
      const isRoot = dsu.parent[i] === i;
      const depth = dsu.getDepth(i);
      const site = COALITION_SITES[i];
      const row = createHtmlElement(
        'tr',
        [isRoot ? 'row-root' : '', tracedSet.has(i) ? 'row-traced' : ''].filter(Boolean).join(' ')
      );

      row.appendChild(createHtmlElement('td', 'mono', String(i)));
      row.appendChild(createHtmlElement('td', '', site ? `${site.code} · ${site.name}` : `Site ${i}`));
      row.appendChild(createHtmlElement('td', 'mono', isRoot ? `${i} (root)` : String(dsu.parent[i])));
      row.appendChild(createHtmlElement('td', 'mono', String(dsu.rank[i])));
      row.appendChild(createHtmlElement('td', 'mono', String(dsu.size[i])));
      row.appendChild(createHtmlElement('td', 'mono', String(depth)));
      row.appendChild(createHtmlElement('td', 'mono', String(root)));
      tbody.appendChild(row);
    }
  };

  const renderComponentGroups = () => {
    const wrap = els.componentGroups;
    wrap.replaceChildren();
    const groups = dsu.getComponents();

    groups.forEach((group, idx) => {
      const palette = COMPONENT_PALETTE[idx % COMPONENT_PALETTE.length];
      const chip = createHtmlElement('div', 'component-chip');
      chip.style.borderColor = palette.stroke;
      chip.style.background = palette.fill;

      const leader = createHtmlElement('span', 'component-chip-leader', `Root ${group.root}`);
      leader.style.color = palette.text;
      chip.appendChild(leader);

      const members = group.members.map((m) => (COALITION_SITES[m] ? `${m}:${COALITION_SITES[m].code}` : String(m))).join(', ');
      chip.appendChild(createHtmlElement('span', 'component-chip-members', `{ ${members} }`));
      chip.appendChild(createHtmlElement('span', 'component-chip-meta', `r=${group.rank} · s=${group.size}`));
      wrap.appendChild(chip);
    });
  };

  const renderMetrics = () => {
    const stats = dsu.getStats();
    els.componentCountValue.textContent = String(stats.components);
    els.metricMaxDepth.textContent = String(stats.maxDepth);
    els.metricDepthBound.textContent = `bound ≤ ${stats.depthBound}`;
    els.metricHistoryDepth.textContent = String(stats.historyLength);
    els.metricCheckpointCount.textContent = String(stats.checkpointCount);
    els.metricRedundantCount.textContent = String(stats.redundantUnions);
    els.metricRollbackCount.textContent = String(stats.rollbackCount);
    els.metricStrategy.textContent = stats.strategy === 'rank' ? 'Union by Rank' : 'Union by Size';

    els.btnRollbackLatest.disabled = stats.checkpointCount === 0 && stats.historyLength === 0;
    els.btnStepBack.disabled = stats.historyLength === 0;
  };

  const renderAll = () => {
    renderMetrics();
    renderForest();
    renderCheckpoints();
    renderHistory();
    renderStateTable();
    renderComponentGroups();
    els.statusBanner.textContent = lastMessage.text;
    els.statusBanner.dataset.tone = lastMessage.tone;
  };

  const rebuildDsu = (size, strategy, announce) => {
    dsu = new NonprofitImpactRollbackDsu(size, {
      strategy,
      labels: COALITION_SITES.slice(0, size).map((s) => s.code),
    });
    clearTrace();
    lastUnionEdge = null;
    populateNodeSelects();
    setStatus(announce, 'neutral');
    renderAll();
  };

  const loadScenario = (preset) => {
    const size = Math.max(8, Number.parseInt(els.nodeCountSelect.value, 10) || 12);
    const strategy = els.strategySelect.value === 'size' ? 'size' : 'rank';
    dsu = new NonprofitImpactRollbackDsu(size, {
      strategy,
      labels: COALITION_SITES.slice(0, size).map((s) => s.code),
    });
    clearTrace();
    lastUnionEdge = null;

    if (preset === 'corridors') {
      dsu.union(0, 1);
      dsu.union(2, 3);
      dsu.union(4, 5);
      dsu.snapshot('Baseline Corridors');
      dsu.union(0, 2);
      dsu.union(6, 7);
      dsu.snapshot('Phase 2 Grants');
      dsu.union(4, 6);
      dsu.union(0, 4);
      const last = dsu.history[dsu.history.length - 1];
      lastUnionEdge = last ? `${last.child}->${last.parent}` : null;
      setTraceForNode(7);
      setStatus(
        'Loaded Coalition Scenario with 2 saved checkpoints. Try rolling back to "Baseline Corridors" or "Phase 2 Grants".',
        'info'
      );
    } else if (preset === 'balanced') {
      // Exact binomial-tree doubling: produces worst-case height floor(log2(8)) = 3
      dsu.union(0, 1);
      dsu.union(2, 3);
      dsu.union(4, 5);
      dsu.union(6, 7);
      dsu.snapshot('Height-1 Pairs');
      dsu.union(0, 2);
      dsu.union(4, 6);
      dsu.snapshot('Height-2 Quads');
      dsu.union(0, 4);
      const last = dsu.history[dsu.history.length - 1];
      lastUnionEdge = last ? `${last.child}->${last.parent}` : null;
      setTraceForNode(7);
      setStatus(
        `Built balanced tree over nodes 0..7. Deepest path is [${tracedPath.join(' → ')}] (depth ${dsu.getDepth(7)} ≤ ⌊log₂(${dsu.n})⌋ = ${dsu.getStats().depthBound}).`,
        'ok'
      );
    } else if (preset === 'divergent') {
      dsu.union(0, 1);
      dsu.union(2, 3);
      const cp = dsu.snapshot('Branch Point');
      dsu.union(1, 3);
      dsu.union(4, 5);
      dsu.rollback(cp);
      dsu.union(1, 5);
      dsu.union(3, 6);
      const last = dsu.history[dsu.history.length - 1];
      lastUnionEdge = last ? `${last.child}->${last.parent}` : null;
      setStatus(
        'Reused "Branch Point" checkpoint after reverting (1,3)/(4,5) and merging an alternate grant path (1,5) & (3,6).',
        'warn'
      );
    }

    populateNodeSelects();
    renderAll();
  };

  els.unionForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const u = Number.parseInt(els.nodeUSelect.value, 10);
    const v = Number.parseInt(els.nodeVSelect.value, 10);
    clearTrace();

    const merged = dsu.union(u, v);
    if (!merged) {
      const root = dsu.find(u);
      lastUnionEdge = null;
      setTraceForNode(u);
      setStatus(
        u === v
          ? `Self-loop union(${u}, ${v}) ignored — idempotent no-op, undo stack unchanged.`
          : `Redundant union(${u}, ${v}) ignored — both already belong to root ${formatSiteShort(root)}.`,
        'warn'
      );
    } else {
      const op = dsu.history[dsu.history.length - 1];
      lastUnionEdge = `${op.child}->${op.parent}`;
      setStatus(
        `Merged union(${u}, ${v}): attached root ${op.child} → ${op.parent} (${dsu.strategy} heuristic). Coalitions remaining: ${dsu.getComponentCount()}.`,
        'ok'
      );
    }
    renderAll();
  });

  els.btnFind.addEventListener('click', () => {
    const u = Number.parseInt(els.nodeUSelect.value, 10);
    const path = setTraceForNode(u);
    const root = path[path.length - 1];
    setStatus(
      `find(${u}) → root ${formatSiteShort(root)} via [${path.join(' → ')}] (${path.length - 1} hop${path.length - 1 === 1 ? '' : 's'}, parent pointers preserved).`,
      'info'
    );
    renderAll();
  });

  els.btnCheckConnected.addEventListener('click', () => {
    const u = Number.parseInt(els.nodeUSelect.value, 10);
    const v = Number.parseInt(els.nodeVSelect.value, 10);
    const isConnected = dsu.connected(u, v);
    const pathU = setTraceForNode(u);
    const rootV = dsu.find(v);
    setStatus(
      isConnected
        ? `connected(${u}, ${v}) = true — shared root leader ${formatSiteShort(pathU[pathU.length - 1])}.`
        : `connected(${u}, ${v}) = false — separate roots (${pathU[pathU.length - 1]} vs ${rootV}).`,
      isConnected ? 'ok' : 'neutral'
    );
    renderAll();
  });

  els.btnSnapshot.addEventListener('click', () => {
    const raw = els.checkpointLabelInput.value;
    const target = dsu.snapshot(raw);
    const saved = dsu.checkpoints[dsu.checkpoints.length - 1];
    els.checkpointLabelInput.value = '';
    setStatus(
      `Saved "${saved.label}" at op #${target} (${saved.components} coalitions, max depth ${saved.maxDepth}).`,
      'ok'
    );
    renderAll();
  });

  els.btnRollbackLatest.addEventListener('click', () => {
    const hasCheckpoints = dsu.checkpoints.length > 0;
    const label = hasCheckpoints ? dsu.checkpoints[dsu.checkpoints.length - 1].label : 'initial state (op #0)';
    const before = dsu.history.length;
    const comps = dsu.rollback();
    const undone = before - dsu.history.length;
    clearTrace();
    const latest = dsu.history[dsu.history.length - 1];
    lastUnionEdge = latest ? `${latest.child}->${latest.parent}` : null;
    setStatus(
      `Rolled back ${undone} op${undone === 1 ? '' : 's'} to ${label}. Coalitions restored: ${comps}.`,
      'warn'
    );
    renderAll();
  });

  els.btnStepBack.addEventListener('click', () => {
    const undone = dsu.stepBack();
    clearTrace();
    const latest = dsu.history[dsu.history.length - 1];
    lastUnionEdge = latest ? `${latest.child}->${latest.parent}` : null;
    if (undone) {
      setStatus(
        `Stepped back op #${undone.step} union(${undone.a}, ${undone.b}) — detached ${undone.child} from ${undone.parent}. Coalitions: ${dsu.getComponentCount()}.`,
        'warn'
      );
    } else {
      setStatus('Undo history is already empty.', 'neutral');
    }
    renderAll();
  });

  els.btnReset.addEventListener('click', () => {
    dsu.reset();
    clearTrace();
    lastUnionEdge = null;
    setStatus(`Reset forest to ${dsu.n} isolated coalition sites. History and checkpoints cleared.`, 'neutral');
    renderAll();
  });

  els.strategySelect.addEventListener('change', () => {
    const strategy = els.strategySelect.value === 'size' ? 'size' : 'rank';
    rebuildDsu(dsu.n, strategy, `Switched balancing heuristic to union-by-${strategy}. Forest reset to ${dsu.n} singletons.`);
  });

  els.nodeCountSelect.addEventListener('change', () => {
    const size = Number.parseInt(els.nodeCountSelect.value, 10) || 12;
    rebuildDsu(size, dsu.strategy, `Initialized ${size} isolated reforestation sites using union-by-${dsu.strategy}.`);
  });

  document.querySelectorAll('[data-preset]').forEach((button) => {
    button.addEventListener('click', () => loadScenario(button.dataset.preset));
  });

  // Boot with an illustrative coalition scenario and two checkpoints so the forest is immediately engaging
  loadScenario('corridors');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initVisualizer);
  } else {
    initVisualizer();
  }
}
