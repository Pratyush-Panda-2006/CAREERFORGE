/**
 * Renewable Microgrid (SOLIS-GRID) — Rollback Disjoint Set Union (Union-Find) Engine
 *
 * Implements an in-memory DSU supporting:
 * - Union-by-rank (default) and union-by-size balancing heuristics
 * - Iterative find(x) WITHOUT path compression (preserving O(1) rollback records)
 * - O(log n) worst-case tree height and deterministic checkpoint rollback snapshots
 * - Connected-component tracking, ancestry tracing, and full undo history auditing
 *
 * Runs both as a pure ES module in Node.js tests and as an interactive browser visualizer.
 */

export const MICROGRID_ASSETS = Object.freeze([
  Object.freeze({ code: 'SOL-A', name: 'Solar Array A' }),
  Object.freeze({ code: 'SOL-B', name: 'Solar Array B' }),
  Object.freeze({ code: 'WND-1', name: 'Wind Turbine 1' }),
  Object.freeze({ code: 'WND-2', name: 'Wind Turbine 2' }),
  Object.freeze({ code: 'BES-1', name: 'Battery Bank 1' }),
  Object.freeze({ code: 'BES-2', name: 'Battery Bank 2' }),
  Object.freeze({ code: 'SUB-N', name: 'North Substation' }),
  Object.freeze({ code: 'SUB-S', name: 'South Substation' }),
  Object.freeze({ code: 'INV-1', name: 'Smart Inverter 1' }),
  Object.freeze({ code: 'INV-2', name: 'Smart Inverter 2' }),
  Object.freeze({ code: 'EV-H1', name: 'EV Micro-Hub' }),
  Object.freeze({ code: 'LD-CR', name: 'Critical Load Bus' }),
  Object.freeze({ code: 'HYD-1', name: 'Micro-Hydro Unit' }),
  Object.freeze({ code: 'SOL-C', name: 'Rooftop Solar C' }),
  Object.freeze({ code: 'BES-3', name: 'Reserve Battery 3' }),
  Object.freeze({ code: 'TIE-1', name: 'Grid Intertie Bus' }),
]);

const VALID_STRATEGIES = new Set(['rank', 'size']);

/**
 * In-memory Disjoint Set Union (DSU) with union-by-rank/size and rollback snapshots.
 *
 * Path compression is intentionally omitted so every union is reversible in O(1)
 * via a single undo frame on the history stack. Because tree height is bounded by
 * floor(log2(n)) under both union-by-rank and union-by-size, find(x) and single-
 * step rollback operations remain predictable in O(log n) worst-case time.
 */
export class RenewableMicrogridRollbackDsu {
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
      throw new RangeError(`Strategy must be "rank" or "size", received "${strategy}"`);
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
      : Array.from({ length: n }, (_, i) => `Bus ${i}`);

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
   * Resets all elements into isolated singleton components and clears history/checkpoints.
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
   * Finds the root leader representative of element `x` iteratively without path compression.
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
   * Returns whether elements `a` and `b` currently belong to the same connected component.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing `a` and `b` using the configured balancing heuristic
   * (`rank` or `size`). Self-loops and already-connected pairs are strict no-ops that do
   * not append to the rollback undo stack.
   *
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
      rankIncremented,
      strategy: this.strategy,
      componentsAfter: this.components - 1,
    });

    this.components -= 1;
    return true;
  }

  /**
   * Records a rollback checkpoint at the current undo history length.
   * Returns the integer checkpoint target (`history.length`) so callers can pass it
   * directly to `rollback(checkpoint)`.
   *
   * @param {string} [label] Optional human-readable label for checkpoint stack cards.
   * @returns {number}
   */
  snapshot(label) {
    this._checkpointSeq += 1;
    const historyLength = this.history.length;
    const cleanLabel =
      typeof label === 'string' && label.trim().length > 0
        ? label.trim()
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
   * Rolls back all merges performed after `checkpoint`.
   * - If `checkpoint` is omitted (`undefined`), pops the most recent checkpoint from the
   *   stack (or reverts to `0` if the stack is empty).
   * - If `checkpoint` is an explicit non-negative integer (or a checkpoint object with
   *   `historyLength`), reverts to that target and discards only checkpoints strictly
   *   above `target` so the target itself remains reusable for subsequent rollbacks.
   *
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
    } else if (checkpoint && typeof checkpoint === 'object' && 'historyLength' in checkpoint) {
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
   * Undoes exactly one union operation (O(1)). Returns the undone record or `null` if empty.
   * @returns {object | null}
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
   * Returns the number of elements in the component containing `x`.
   * @param {number} x
   * @returns {number}
   */
  getComponentSize(x) {
    return this.size[this.find(x)];
  }

  /**
   * Returns the stored rank of node `x` (upper bound on subtree height).
   * @param {number} x
   * @returns {number}
   */
  getRank(x) {
    this._assertNode(x);
    return this.rank[x];
  }

  /**
   * Returns the parent pointer of node `x` (`x` itself for root leaders).
   * @param {number} x
   * @returns {number}
   */
  getParent(x) {
    this._assertNode(x);
    return this.parent[x];
  }

  /**
   * Returns the chain of node indices from `x` up to its root leader `[x, ..., root]`.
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
   * Returns the edge count (hop depth) from node `x` to its root leader.
   * @param {number} x
   * @returns {number}
   */
  getDepth(x) {
    return this.getPathToRoot(x).length - 1;
  }

  /**
   * Returns the maximum parent-pointer depth across all nodes in the forest.
   * @returns {number}
   */
  getMaxDepth() {
    let maxDepth = 0;
    for (let i = 0; i < this.n; i++) {
      const depth = this.getDepth(i);
      if (depth > maxDepth) maxDepth = depth;
    }
    return maxDepth;
  }

  /**
   * Returns the theoretical worst-case height upper bound `floor(log2(n))`.
   * @returns {number}
   */
  getHeightBound() {
    return this.n <= 1 ? 0 : Math.floor(Math.log2(this.n));
  }

  /**
   * Returns a shallow copy of the `parent` array.
   * @returns {number[]}
   */
  getParentArray() {
    return this.parent.slice();
  }

  /**
   * Returns a shallow copy of the `rank` array.
   * @returns {number[]}
   */
  getRankArray() {
    return this.rank.slice();
  }

  /**
   * Returns a shallow copy of the `size` array.
   * @returns {number[]}
   */
  getSizeArray() {
    return this.size.slice();
  }

  /**
   * Returns connected components grouped by their root leader.
   * @returns {Array<{ root: number, rank: number, size: number, members: number[] }>}
   */
  getComponents() {
    const groups = new Map();
    for (let i = 0; i < this.n; i++) {
      const root = this.find(i);
      let list = groups.get(root);
      if (!list) {
        list = [];
        groups.set(root, list);
      }
      list.push(i);
    }

    return Array.from(groups.entries()).map(([root, members]) => ({
      root,
      rank: this.rank[root],
      size: this.size[root],
      members,
    }));
  }

  /**
   * Returns shallow copies of all undo frames currently on the history stack.
   */
  getHistory() {
    return this.history.map((entry) => ({ ...entry }));
  }

  /**
   * Returns shallow copies of all active checkpoint descriptors on the checkpoint stack.
   */
  getCheckpoints() {
    return this.checkpoints.map((cp) => ({ ...cp }));
  }

  /**
   * Returns diagnostic metrics summarizing the DSU state and performance invariants.
   */
  getStats() {
    return {
      n: this.n,
      strategy: this.strategy,
      components: this.components,
      merges: this.history.length,
      redundantUnions: this._redundantUnions,
      rollbacks: this._rollbackCount,
      maxDepth: this.getMaxDepth(),
      heightBound: this.getHeightBound(),
      historyLength: this.history.length,
      checkpointCount: this.checkpoints.length,
    };
  }

  /**
   * Exports a pure read-only snapshot object of the current forest and stacks.
   */
  exportState() {
    return {
      n: this.n,
      strategy: this.strategy,
      components: this.components,
      parent: this.getParentArray(),
      rank: this.getRankArray(),
      size: this.getSizeArray(),
      history: this.getHistory(),
      checkpoints: this.getCheckpoints(),
      labels: this.labels.slice(),
    };
  }
}

/* ============================================================================
 * Interactive Browser UI Controller (SOLIS-GRID // Renewable Microgrid)
 * Guarded so importing this module in Node.js unit tests has no DOM side effects.
 * ========================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function assetForIndex(i) {
  if (i < MICROGRID_ASSETS.length) {
    return MICROGRID_ASSETS[i];
  }
  return { code: `BUS-${i}`, name: `Microgrid Bus ${i}` };
}

function buildLabels(count) {
  return Array.from({ length: count }, (_, i) => assetForIndex(i).code);
}

/**
 * Computes hierarchical coordinates for a forest of rooted DSU trees so every
 * component tree is cleanly laid out with root leaders on the top row and
 * directed parent-pointer arrows flowing upward from children to parents.
 */
function computeForestLayout(dsu) {
  const childrenByNode = Array.from({ length: dsu.n }, () => []);
  const roots = [];

  for (let i = 0; i < dsu.n; i++) {
    if (dsu.parent[i] === i) {
      roots.push(i);
    } else {
      childrenByNode[dsu.parent[i]].push(i);
    }
  }

  // Ensure deterministic sibling ordering
  for (const list of childrenByNode) {
    list.sort((a, b) => a - b);
  }
  roots.sort((a, b) => dsu.size[b] - dsu.size[a] || a - b);

  const subtreeWidth = new Map();
  function measure(node) {
    const kids = childrenByNode[node];
    if (kids.length === 0) {
      subtreeWidth.set(node, 1);
      return 1;
    }
    let total = 0;
    for (const kid of kids) {
      total += measure(kid);
    }
    subtreeWidth.set(node, Math.max(1, total));
    return Math.max(1, total);
  }

  let maxDepth = 0;
  function measureDepth(node, depth) {
    if (depth > maxDepth) maxDepth = depth;
    for (const kid of childrenByNode[node]) {
      measureDepth(kid, depth + 1);
    }
  }

  const rootWidths = roots.map((r) => {
    measureDepth(r, 0);
    return measure(r);
  });

  const cellW = 86;
  const treeGap = 26;
  const levelH = 92;
  const padX = 48;
  const padY = 54;

  const totalUnits = rootWidths.reduce((acc, w) => acc + w, 0);
  const canvasWidth = Math.max(
    680,
    padX * 2 + totalUnits * cellW + Math.max(0, roots.length - 1) * treeGap
  );
  const canvasHeight = Math.max(250, padY * 2 + (maxDepth + 1) * levelH);

  const positions = new Map();
  function assign(node, xLeft, depth) {
    const units = subtreeWidth.get(node);
    const xCenter = xLeft + (units * cellW) / 2;
    const yCenter = padY + depth * levelH;
    positions.set(node, { x: xCenter, y: yCenter, depth, isRoot: dsu.parent[node] === node });

    let cursor = xLeft;
    for (const kid of childrenByNode[node]) {
      const kidUnits = subtreeWidth.get(kid);
      assign(kid, cursor, depth + 1);
      cursor += kidUnits * cellW;
    }
  }

  let treeCursor = padX;
  for (let idx = 0; idx < roots.length; idx++) {
    const root = roots[idx];
    const widthPx = rootWidths[idx] * cellW;
    assign(root, treeCursor, 0);
    treeCursor += widthPx + treeGap;
  }

  return { positions, roots, childrenByNode, canvasWidth, canvasHeight };
}

function mountMicrogridDsuApp() {
  const forestEl = document.getElementById('forest-view');
  if (!forestEl) return;

  const uEl = document.getElementById('node-u');
  const vEl = document.getElementById('node-v');
  const compEl = document.getElementById('comp-count');
  const strategyPillEl = document.getElementById('strategy-pill');
  const strategySelectEl = document.getElementById('strategy-select');
  const gridSizeSelectEl = document.getElementById('grid-size-select');
  const checkpointLabelEl = document.getElementById('checkpoint-label');
  const statusBannerEl = document.getElementById('status-banner');
  const activePathLabelEl = document.getElementById('active-path-label');
  const svgEl = document.getElementById('forest-svg');
  const arrayInspectorEl = document.getElementById('array-inspector');
  const checkpointStackEl = document.getElementById('checkpoint-stack');
  const checkpointCountPillEl = document.getElementById('checkpoint-count-pill');
  const undoLogEl = document.getElementById('undo-log');
  const undoCountPillEl = document.getElementById('undo-count-pill');
  const componentSummaryEl = document.getElementById('component-summary');
  const eventFeedEl = document.getElementById('event-feed');

  const statNodesEl = document.getElementById('stat-nodes');
  const statComponentsEl = document.getElementById('stat-components');
  const statMergesEl = document.getElementById('stat-merges');
  const statMaxDepthEl = document.getElementById('stat-max-depth');
  const statHeightBoundEl = document.getElementById('stat-height-bound');
  const statHistoryLenEl = document.getElementById('stat-history-len');
  const statCheckpointCountEl = document.getElementById('stat-checkpoint-count');

  const btnUnion = document.getElementById('btn-union');
  const btnFind = document.getElementById('btn-find');
  const btnConnected = document.getElementById('btn-connected');
  const btnSnap = document.getElementById('btn-snap');
  const btnRollback = document.getElementById('btn-rollback');
  const btnStepBack = document.getElementById('btn-step-back');
  const btnReset = document.getElementById('btn-reset');
  const btnDemo = document.getElementById('btn-demo');
  const btnStress = document.getElementById('btn-stress');

  let dsu = new RenewableMicrogridRollbackDsu(12, {
    strategy: 'rank',
    labels: buildLabels(12),
  });
  let highlightedNodes = new Set();
  let highlightedEdges = new Set();
  let lastClickTarget = 'u';
  let eventLog = [];

  function setStatus(message, tone = 'info') {
    if (!statusBannerEl) return;
    statusBannerEl.textContent = message;
    statusBannerEl.className = `status-banner status-banner--${tone}`;
  }

  function pushEvent(kind, message) {
    eventLog.unshift({ kind, message, seq: eventLog.length + 1 });
    if (eventLog.length > 24) {
      eventLog.length = 24;
    }
  }

  function clearHighlight() {
    highlightedNodes = new Set();
    highlightedEdges = new Set();
    if (activePathLabelEl) {
      activePathLabelEl.textContent = 'Select a node or click find(u) to trace parent pointers (no path compression).';
    }
  }

  function populateNodeSelectors() {
    const prevU = Math.min(Number(uEl?.value ?? 0), dsu.n - 1);
    const prevV = Math.min(Number(vEl?.value ?? 1), dsu.n - 1);
    const makeOptions = (selectedIdx) =>
      Array.from({ length: dsu.n }, (_, i) => {
        const asset = assetForIndex(i);
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `${i} · ${asset.code} (${asset.name})`;
        if (i === selectedIdx) opt.selected = true;
        return opt;
      });

    if (uEl) uEl.replaceChildren(...makeOptions(Math.max(0, prevU)));
    if (vEl) vEl.replaceChildren(...makeOptions(Math.max(0, prevV)));
  }

  function traceFindPath(nodeIdx) {
    const path = dsu.getPathToRoot(nodeIdx);
    highlightedNodes = new Set(path);
    highlightedEdges = new Set();
    for (let i = 0; i < path.length - 1; i++) {
      highlightedEdges.add(`${path[i]}->${path[i + 1]}`);
    }
    const formatted = path.map((id) => `${id} (${dsu.labels[id]})`).join(' → ');
    const root = path[path.length - 1];
    if (activePathLabelEl) {
      activePathLabelEl.textContent = `find(${nodeIdx}): ${formatted} · leader=${root}, depth=${path.length - 1}, size=${dsu.size[root]}`;
    }
    return { path, root };
  }

  function selectNodeFromVisualizer(nodeIdx) {
    if (lastClickTarget === 'u' && uEl) {
      uEl.value = String(nodeIdx);
      lastClickTarget = 'v';
      setStatus(`Selected node u = ${nodeIdx} (${dsu.labels[nodeIdx]}). Click another node for v.`, 'info');
    } else if (vEl) {
      vEl.value = String(nodeIdx);
      lastClickTarget = 'u';
      setStatus(`Selected node v = ${nodeIdx} (${dsu.labels[nodeIdx]}). Click union(u, v) to tie feeders.`, 'info');
    }
    traceFindPath(nodeIdx);
    render();
  }

  function renderForestSvg() {
    if (!svgEl) return;
    const { positions, canvasWidth, canvasHeight } = computeForestLayout(dsu);
    svgEl.setAttribute('viewBox', `0 0 ${canvasWidth} ${canvasHeight}`);
    svgEl.setAttribute('width', String(canvasWidth));
    svgEl.setAttribute('height', String(canvasHeight));

    const defs = createSvgElement('defs');
    const createMarker = (id, color) => {
      const marker = createSvgElement('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '7',
        markerHeight: '7',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(createSvgElement('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: color }));
      return marker;
    };
    defs.appendChild(createMarker('arrow-parent', '#38bdf8'));
    defs.appendChild(createMarker('arrow-active', '#84cc16'));

    const edgeLayer = createSvgElement('g', { class: 'edge-layer' });
    const nodeLayer = createSvgElement('g', { class: 'node-layer' });
    const nodeRadius = 25;

    // Draw directed parent-pointer links: child -> parent
    for (let i = 0; i < dsu.n; i++) {
      const p = dsu.parent[i];
      if (p === i) continue;
      const from = positions.get(i);
      const to = positions.get(p);
      if (!from || !to) continue;

      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      const x1 = from.x + ux * (nodeRadius + 2);
      const y1 = from.y + uy * (nodeRadius + 2);
      const x2 = to.x - ux * (nodeRadius + 6);
      const y2 = to.y - uy * (nodeRadius + 6);

      const isActive = highlightedEdges.has(`${i}->${p}`);
      const line = createSvgElement('line', {
        x1: x1.toFixed(1),
        y1: y1.toFixed(1),
        x2: x2.toFixed(1),
        y2: y2.toFixed(1),
        class: isActive ? 'parent-link parent-link--active' : 'parent-link',
        'marker-end': isActive ? 'url(#arrow-active)' : 'url(#arrow-parent)',
      });
      const title = createSvgElement('title');
      title.textContent = `parent[${i}] = ${p} (${dsu.labels[i]} → ${dsu.labels[p]})`;
      line.appendChild(title);
      edgeLayer.appendChild(line);
    }

    // Draw vertices
    for (let i = 0; i < dsu.n; i++) {
      const pos = positions.get(i);
      if (!pos) continue;
      const isRoot = pos.isRoot;
      const isHighlighted = highlightedNodes.has(i);

      const group = createSvgElement('g', {
        class: [
          'tree-node',
          isRoot ? 'tree-node--root' : 'tree-node--child',
          isHighlighted ? 'tree-node--active' : '',
        ]
          .filter(Boolean)
          .join(' '),
        transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
        role: 'button',
        tabindex: '0',
        'aria-label': `Node ${i} ${dsu.labels[i]}, parent ${dsu.parent[i]}, rank ${dsu.rank[i]}, size ${dsu.size[i]}`,
      });

      const title = createSvgElement('title');
      title.textContent = `${assetForIndex(i).name} (id=${i}) | parent=${dsu.parent[i]} | rank=${dsu.rank[i]} | size=${dsu.size[i]}`;
      group.appendChild(title);

      if (isRoot) {
        group.appendChild(
          createSvgElement('circle', {
            r: String(nodeRadius + 6),
            class: 'leader-halo',
          })
        );
      }

      group.appendChild(
        createSvgElement('circle', {
          r: String(nodeRadius),
          class: isRoot ? 'node-circle node-circle--root' : 'node-circle',
        })
      );

      const idText = createSvgElement('text', {
        y: '-4',
        'text-anchor': 'middle',
        class: 'node-label-id',
      });
      idText.textContent = `${i}`;
      group.appendChild(idText);

      const codeText = createSvgElement('text', {
        y: '11',
        'text-anchor': 'middle',
        class: 'node-label-code',
      });
      codeText.textContent = dsu.labels[i];
      group.appendChild(codeText);

      const metaText = createSvgElement('text', {
        y: String(nodeRadius + 16),
        'text-anchor': 'middle',
        class: isRoot ? 'node-meta node-meta--root' : 'node-meta',
      });
      metaText.textContent = isRoot
        ? `ROOT · r:${dsu.rank[i]} s:${dsu.size[i]}`
        : `p:${dsu.parent[i]} · r:${dsu.rank[i]}`;
      group.appendChild(metaText);

      group.addEventListener('click', () => selectNodeFromVisualizer(i));
      group.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          selectNodeFromVisualizer(i);
        }
      });

      nodeLayer.appendChild(group);
    }

    svgEl.replaceChildren(defs, edgeLayer, nodeLayer);
  }

  function renderNodeCards() {
    const cards = Array.from({ length: dsu.n }, (_, i) => {
      const root = dsu.find(i);
      const isRoot = root === i;
      const isHighlighted = highlightedNodes.has(i);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = [
        'node-card',
        isRoot ? 'leader-node' : '',
        isHighlighted ? 'node-card--active' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const top = document.createElement('div');
      top.className = 'node-card__top';
      const title = document.createElement('span');
      title.className = 'node-card__id';
      title.textContent = `#${i} ${dsu.labels[i]}`;
      const pill = document.createElement('span');
      pill.className = isRoot ? 'role-pill role-pill--root' : 'role-pill';
      pill.textContent = isRoot ? 'LEADER' : `→ ${dsu.parent[i]}`;
      top.append(title, pill);

      const meta = document.createElement('div');
      meta.className = 'node-card__meta';
      meta.textContent = `parent:${dsu.parent[i]} · root:${root} · r:${dsu.rank[i]} · s:${dsu.size[i]}`;

      card.append(top, meta);
      card.addEventListener('click', () => selectNodeFromVisualizer(i));
      return card;
    });
    forestEl.replaceChildren(...cards);
  }

  function renderArrayInspector() {
    if (!arrayInspectorEl) return;
    const rows = [
      { name: 'node', values: Array.from({ length: dsu.n }, (_, i) => i), kind: 'index' },
      { name: 'parent[]', values: dsu.parent, kind: 'parent' },
      { name: 'rank[]', values: dsu.rank, kind: 'rank' },
      { name: 'size[]', values: dsu.size, kind: 'size' },
    ];

    const table = document.createElement('table');
    table.className = 'array-table';
    const tbody = document.createElement('tbody');

    for (const row of rows) {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      th.scope = 'row';
      th.textContent = row.name;
      tr.appendChild(th);

      row.values.forEach((val, idx) => {
        const td = document.createElement('td');
        td.textContent = String(val);
        if (dsu.parent[idx] === idx) {
          td.classList.add('array-cell--root');
        }
        if (highlightedNodes.has(idx)) {
          td.classList.add('array-cell--active');
        }
        if (row.kind === 'index') {
          td.title = assetForIndex(idx).name;
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    arrayInspectorEl.replaceChildren(table);
  }

  function renderCheckpointStack() {
    if (!checkpointStackEl) return;
    const cps = dsu.getCheckpoints().reverse();
    if (checkpointCountPillEl) {
      checkpointCountPillEl.textContent = `${cps.length} saved`;
    }

    if (cps.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No rollback checkpoints on stack. Click "Snapshot" to save the current grid topology.';
      checkpointStackEl.replaceChildren(empty);
      return;
    }

    const cards = cps.map((cp, idx) => {
      const deltaOps = dsu.history.length - cp.historyLength;
      const card = document.createElement('article');
      card.className = idx === 0 ? 'checkpoint-card checkpoint-card--top' : 'checkpoint-card';

      const head = document.createElement('div');
      head.className = 'checkpoint-card__head';
      const title = document.createElement('strong');
      title.textContent = cp.label;
      const badge = document.createElement('span');
      badge.className = idx === 0 ? 'cp-tag cp-tag--top' : 'cp-tag';
      badge.textContent = idx === 0 ? `TOP · h=${cp.historyLength}` : `h=${cp.historyLength}`;
      head.append(title, badge);

      const details = document.createElement('div');
      details.className = 'checkpoint-card__details';
      details.textContent = `${cp.components} components · max depth ${cp.maxDepth} · ${deltaOps === 0 ? 'at current state' : `undo ${deltaOps} merge${deltaOps === 1 ? '' : 's'}`}`;

      const actions = document.createElement('div');
      actions.className = 'checkpoint-card__actions';
      const rbBtn = document.createElement('button');
      rbBtn.type = 'button';
      rbBtn.className = 'btn btn--amber btn--xs';
      rbBtn.textContent = 'Rollback Here';
      rbBtn.addEventListener('click', () => {
        const before = dsu.history.length;
        const comps = dsu.rollback(cp.historyLength);
        const undone = before - dsu.history.length;
        clearHighlight();
        pushEvent('rollback', `Rolled back to "${cp.label}" (h=${cp.historyLength}), undid ${undone} merge(s) → ${comps} components`);
        setStatus(`Restored "${cp.label}" (h=${cp.historyLength}). Undid ${undone} merge(s).`, 'amber');
        render();
      });
      actions.appendChild(rbBtn);

      card.append(head, details, actions);
      return card;
    });

    checkpointStackEl.replaceChildren(...cards);
  }

  function renderUndoLog() {
    if (!undoLogEl) return;
    const ops = dsu.getHistory().reverse();
    if (undoCountPillEl) {
      undoCountPillEl.textContent = `${ops.length} frame${ops.length === 1 ? '' : 's'}`;
    }

    if (ops.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Undo stack is empty. Every valid union(a, b) pushes one O(1) reversible frame.';
      undoLogEl.replaceChildren(empty);
      return;
    }

    const items = ops.map((op) => {
      const li = document.createElement('li');
      li.className = 'undo-item';

      const main = document.createElement('span');
      main.className = 'undo-item__main';
      main.textContent = `#${op.step} union(${op.a}, ${op.b}): attach ${op.child} → ${op.parent}`;

      const meta = document.createElement('span');
      meta.className = 'undo-item__meta';
      meta.textContent = `prevR:${op.prevParentRank} prevS:${op.prevParentSize}${op.rankIncremented ? ' · rank+1' : ''}`;

      li.append(main, meta);
      return li;
    });
    undoLogEl.replaceChildren(...items);
  }

  function renderComponentSummary() {
    if (!componentSummaryEl) return;
    const comps = dsu.getComponents().sort((a, b) => b.size - a.size || a.root - b.root);
    const chips = comps.map((c) => {
      const chip = document.createElement('div');
      chip.className = c.size > 1 ? 'component-chip component-chip--merged' : 'component-chip';
      const head = document.createElement('span');
      head.className = 'component-chip__root';
      head.textContent = `Leader ${c.root} (${dsu.labels[c.root]})`;
      const body = document.createElement('span');
      body.className = 'component-chip__members';
      body.textContent = `{ ${c.members.join(', ')} } · size ${c.size}`;
      chip.append(head, body);
      return chip;
    });
    componentSummaryEl.replaceChildren(...chips);
  }

  function renderEventFeed() {
    if (!eventFeedEl) return;
    if (eventLog.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Grid initialized with isolated microgrid buses.';
      eventFeedEl.replaceChildren(empty);
      return;
    }

    const nodes = eventLog.map((ev) => {
      const li = document.createElement('li');
      li.className = `event-item event-item--${ev.kind}`;
      li.textContent = ev.message;
      return li;
    });
    eventFeedEl.replaceChildren(...nodes);
  }

  function render() {
    const stats = dsu.getStats();
    if (compEl) compEl.textContent = String(stats.components);
    if (strategyPillEl) {
      strategyPillEl.textContent = stats.strategy === 'rank' ? 'Union by Rank' : 'Union by Size';
    }
    if (statNodesEl) statNodesEl.textContent = String(stats.n);
    if (statComponentsEl) statComponentsEl.textContent = String(stats.components);
    if (statMergesEl) statMergesEl.textContent = String(stats.merges);
    if (statMaxDepthEl) statMaxDepthEl.textContent = String(stats.maxDepth);
    if (statHeightBoundEl) statHeightBoundEl.textContent = `≤ ${stats.heightBound}`;
    if (statHistoryLenEl) statHistoryLenEl.textContent = String(stats.historyLength);
    if (statCheckpointCountEl) statCheckpointCountEl.textContent = String(stats.checkpointCount);

    renderForestSvg();
    renderNodeCards();
    renderArrayInspector();
    renderCheckpointStack();
    renderUndoLog();
    renderComponentSummary();
    renderEventFeed();
  }

  function rebuildDsu(newSize, newStrategy) {
    dsu = new RenewableMicrogridRollbackDsu(newSize, {
      strategy: newStrategy,
      labels: buildLabels(newSize),
    });
    eventLog = [];
    clearHighlight();
    populateNodeSelectors();
    pushEvent('info', `Initialized ${newSize}-bus microgrid using union-by-${newStrategy}.`);
    setStatus(`Initialized ${newSize} isolated buses (union-by-${newStrategy}).`, 'info');
    render();
  }

  function runDemoScenario() {
    const n = dsu.n;
    const strategy = dsu.strategy;
    dsu = new RenewableMicrogridRollbackDsu(n, { strategy, labels: buildLabels(n) });
    eventLog = [];
    clearHighlight();

    dsu.snapshot('Baseline Isolated');
    dsu.union(0, 1);
    if (n > 3) dsu.union(2, 3);
    if (n > 5) dsu.union(4, 5);
    dsu.snapshot('Local Clusters');

    if (n > 4) dsu.union(0, 2);
    if (n > 6) dsu.union(6, 4);
    dsu.snapshot('Regional Feeder Tie');

    if (n > 7) dsu.union(1, 7);
    if (n > 8) dsu.union(3, 8);
    if (n > 9) dsu.union(8, 9);

    pushEvent('info', `Loaded demo scenario: ${dsu.history.length} merges, ${dsu.checkpoints.length} checkpoints ready for rollback.`);
    setStatus(`Loaded microgrid demo (${dsu.getComponentCount()} components, ${dsu.checkpoints.length} snapshots). Click Rollback!`, 'success');
    render();
  }

  function runBalancedHeightDemo() {
    const n = dsu.n;
    dsu.reset();
    clearHighlight();
    dsu.snapshot('Pre-Tournament');

    // Bottom-up binary pairing maximizes tree depth under union-by-rank/size
    for (let step = 1; step < n; step *= 2) {
      for (let i = 0; i + step < n; i += step * 2) {
        dsu.union(i, i + step);
      }
      dsu.snapshot(`Round step=${step}`);
    }

    const stats = dsu.getStats();
    pushEvent('info', `Worst-case pairing complete: maxDepth=${stats.maxDepth}, theoretical bound floor(log2(${n}))=${stats.heightBound}.`);
    setStatus(`Worst-case balanced merge: maxDepth = ${stats.maxDepth} ≤ floor(log2(${n})) = ${stats.heightBound}.`, 'success');
    traceFindPath(n - 1);
    render();
  }

  btnUnion?.addEventListener('click', () => {
    const u = Number(uEl.value);
    const v = Number(vEl.value);
    const merged = dsu.union(u, v);
    if (merged) {
      const root = dsu.find(u);
      traceFindPath(u);
      pushEvent('merge', `union(${u}, ${v}) merged → leader ${root} (${dsu.labels[root]}), components=${dsu.getComponentCount()}`);
      setStatus(`Merged bus ${u} (${dsu.labels[u]}) and bus ${v} (${dsu.labels[v]}) into leader ${root}.`, 'success');
    } else {
      const reason = u === v ? 'self-loop ignored' : 'already in same component';
      traceFindPath(u);
      pushEvent('noop', `union(${u}, ${v}) no-op (${reason}) — undo stack unchanged.`);
      setStatus(`No-op: union(${u}, ${v}) ${reason}. History stack unchanged.`, 'muted');
    }
    render();
  });

  btnFind?.addEventListener('click', () => {
    const u = Number(uEl.value);
    const { path, root } = traceFindPath(u);
    pushEvent('query', `find(${u}) → root ${root} (${dsu.labels[root]}) via ${path.length - 1} hop(s)`);
    setStatus(`find(${u}) leader is ${root} (${dsu.labels[root]}) — ${path.length - 1} pointer hop(s), no compression.`, 'info');
    render();
  });

  btnConnected?.addEventListener('click', () => {
    const u = Number(uEl.value);
    const v = Number(vEl.value);
    const same = dsu.connected(u, v);
    const ru = dsu.find(u);
    const rv = dsu.find(v);
    highlightedNodes = new Set([...dsu.getPathToRoot(u), ...dsu.getPathToRoot(v)]);
    highlightedEdges = new Set();
    for (const p of [dsu.getPathToRoot(u), dsu.getPathToRoot(v)]) {
      for (let i = 0; i < p.length - 1; i++) {
        highlightedEdges.add(`${p[i]}->${p[i + 1]}`);
      }
    }
    pushEvent('query', `connected(${u}, ${v}) → ${same} (roots ${ru}, ${rv})`);
    setStatus(
      same
        ? `connected(${u}, ${v}) = true · shared leader ${ru} (${dsu.labels[ru]}).`
        : `connected(${u}, ${v}) = false · islands ${ru} (${dsu.labels[ru]}) & ${rv} (${dsu.labels[rv]}).`,
      same ? 'success' : 'amber'
    );
    render();
  });

  btnSnap?.addEventListener('click', () => {
    const label = checkpointLabelEl ? checkpointLabelEl.value : '';
    const cp = dsu.snapshot(label);
    const saved = dsu.checkpoints[dsu.checkpoints.length - 1];
    if (checkpointLabelEl) checkpointLabelEl.value = '';
    pushEvent('snapshot', `Saved "${saved.label}" at history=${cp} (${dsu.getComponentCount()} components)`);
    setStatus(`Saved "${saved.label}" at history length ${cp}.`, 'amber');
    render();
  });

  btnRollback?.addEventListener('click', () => {
    const hadCp = dsu.checkpoints.length > 0;
    const label = hadCp ? dsu.checkpoints[dsu.checkpoints.length - 1].label : 'Initial State (0)';
    const before = dsu.history.length;
    const comps = dsu.rollback();
    const undone = before - dsu.history.length;
    clearHighlight();
    pushEvent('rollback', `Rollback → "${label}": undid ${undone} merge(s), components=${comps}`);
    setStatus(`Rolled back to "${label}" (undid ${undone} merge(s)).`, 'amber');
    render();
  });

  btnStepBack?.addEventListener('click', () => {
    const undone = dsu.stepBack();
    clearHighlight();
    if (undone) {
      pushEvent('rollback', `stepBack() detached ${undone.child} from ${undone.parent} (union ${undone.a},${undone.b})`);
      setStatus(`Undid merge #${undone.step}: detached bus ${undone.child} from leader ${undone.parent}.`, 'amber');
    } else {
      setStatus('Undo stack is already empty.', 'muted');
    }
    render();
  });

  btnReset?.addEventListener('click', () => {
    dsu.reset();
    clearHighlight();
    pushEvent('info', `Reset grid to ${dsu.n} isolated buses.`);
    setStatus(`Reset all ${dsu.n} buses to isolated singleton components.`, 'info');
    render();
  });

  btnDemo?.addEventListener('click', runDemoScenario);
  btnStress?.addEventListener('click', runBalancedHeightDemo);

  strategySelectEl?.addEventListener('change', () => {
    rebuildDsu(dsu.n, strategySelectEl.value);
  });

  gridSizeSelectEl?.addEventListener('change', () => {
    rebuildDsu(Number(gridSizeSelectEl.value), dsu.strategy);
  });

  populateNodeSelectors();
  runDemoScenario();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountMicrogridDsuApp);
  } else {
    mountMicrogridDsuApp();
  }
}
