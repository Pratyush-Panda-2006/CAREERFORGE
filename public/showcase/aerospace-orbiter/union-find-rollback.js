/**
 * Aerospace Orbiter (ORBITER-X) — Rollback Disjoint Set Union (Union-Find) Engine
 *
 * Implements an in-memory DSU supporting:
 * - Union-by-rank (default) and union-by-size balancing heuristics
 * - Iterative find(x) WITHOUT path compression so every merge is reversible in O(1)
 * - O(log n) worst-case tree height and deterministic checkpoint rollback snapshots
 * - Connected-component tracking, ancestry tracing, and full undo frame auditing
 *
 * Works both as a pure ES module in Node.js (node:test) and as an interactive
 * browser visualizer for public/showcase/aerospace-orbiter/union-find-rollback.html.
 */

export const ORBITER_NODES = Object.freeze([
  Object.freeze({ code: 'CMD-0', name: 'Flight Control Core' }),
  Object.freeze({ code: 'LEO-1', name: 'LEO Relay Alpha' }),
  Object.freeze({ code: 'LEO-2', name: 'LEO Relay Bravo' }),
  Object.freeze({ code: 'LEO-3', name: 'LEO Relay Charlie' }),
  Object.freeze({ code: 'MEO-1', name: 'MEO Nav Beacon 1' }),
  Object.freeze({ code: 'MEO-2', name: 'MEO Nav Beacon 2' }),
  Object.freeze({ code: 'GEO-1', name: 'GEO Uplink Hub' }),
  Object.freeze({ code: 'GEO-2', name: 'GEO Crosslink Hub' }),
  Object.freeze({ code: 'GND-N', name: 'North Ground Dish' }),
  Object.freeze({ code: 'GND-S', name: 'South Ground Dish' }),
  Object.freeze({ code: 'DCK-A', name: 'Orbital Dock A' }),
  Object.freeze({ code: 'DSN-1', name: 'Deep-Space Node 1' }),
  Object.freeze({ code: 'LEO-4', name: 'LEO Relay Delta' }),
  Object.freeze({ code: 'DCK-B', name: 'Orbital Dock B' }),
  Object.freeze({ code: 'TLM-1', name: 'Telemetry Buffer 1' }),
  Object.freeze({ code: 'DSN-2', name: 'Deep-Space Node 2' }),
]);

const VALID_STRATEGIES = new Set(['rank', 'size']);

/**
 * In-memory Disjoint Set Union (Union-Find) with union-by-rank/size and rollback snapshots.
 *
 * Path compression is intentionally omitted so each merge records a single O(1)
 * undo frame on `this.history`. Under both union-by-rank and union-by-size,
 * every tree's height stays bounded by floor(log2(n)), ensuring `find(x)` runs
 * in O(log n) worst-case time and rolling back k merges takes O(k) time.
 */
export class AerospaceOrbiterRollbackDsu {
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
      : Array.from({ length: n }, (_, i) => `Node ${i}`);

    this.parent = [];
    this.rank = [];
    this.size = [];
    this.components = n;
    this.history = [];
    this.checkpoints = [];
    this._checkpointSeq = 0;
    this._opSeq = 0;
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
   * Resets every node into an isolated singleton component and clears history/checkpoints.
   */
  reset() {
    this.parent = Array.from({ length: this.n }, (_, i) => i);
    this.rank = new Array(this.n).fill(0);
    this.size = new Array(this.n).fill(1);
    this.components = this.n;
    this.history = [];
    this.checkpoints = [];
    this._checkpointSeq = 0;
    this._opSeq = 0;
    this._redundantUnions = 0;
    this._rollbackCount = 0;
  }

  /**
   * Finds the root leader of element `x` WITHOUT path compression.
   * Time complexity: O(log n) worst-case.
   * @param {number} x
   * @returns {number}
   */
  find(x) {
    this._assertNode(x);
    let current = x;
    while (this.parent[current] !== current) {
      current = this.parent[current];
    }
    return current;
  }

  /**
   * Traces the full parent-pointer ancestry path from `x` to its root leader.
   * Does not mutate state.
   * @param {number} x
   * @returns {{ root: number, path: number[], steps: number }}
   */
  findWithPath(x) {
    this._assertNode(x);
    const path = [x];
    let current = x;
    while (this.parent[current] !== current) {
      current = this.parent[current];
      path.push(current);
    }
    return {
      root: current,
      path,
      steps: path.length - 1,
    };
  }

  /**
   * Returns true if `a` and `b` currently belong to the same connected component.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing `a` and `b` using the configured strategy
   * (`rank` or `size`). Self-loops and redundant unions are idempotent no-ops
   * that do not push undo frames onto the history stack.
   *
   * @param {number} a
   * @param {number} b
   * @returns {object} Outcome metadata describing whether a merge occurred.
   */
  union(a, b) {
    this._assertNode(a);
    this._assertNode(b);

    const rootA = this.find(a);
    const rootB = this.find(b);

    if (rootA === rootB) {
      this._redundantUnions += 1;
      return {
        merged: false,
        reason: a === b ? 'self-loop' : 'already-connected',
        a,
        b,
        root: rootA,
        components: this.components,
        historyIndex: this.history.length,
      };
    }

    let leader = rootA;
    let child = rootB;

    if (this.strategy === 'size') {
      if (this.size[rootA] < this.size[rootB]) {
        leader = rootB;
        child = rootA;
      }
    } else if (this.rank[rootA] < this.rank[rootB]) {
      leader = rootB;
      child = rootA;
    }

    const prevParent = this.parent[child];
    const prevRank = this.rank[leader];
    const prevSize = this.size[leader];
    const prevComponents = this.components;

    this.parent[child] = leader;
    this.size[leader] = prevSize + this.size[child];

    if (this.strategy === 'size') {
      // Without path compression, rank tracks the exact subtree height.
      const candidateRank = this.rank[child] + 1;
      if (candidateRank > prevRank) {
        this.rank[leader] = candidateRank;
      }
    } else if (this.rank[leader] === this.rank[child]) {
      this.rank[leader] = prevRank + 1;
    }

    this.components -= 1;
    this._opSeq += 1;

    const frame = {
      seq: this._opSeq,
      a,
      b,
      leader,
      child,
      prevParent,
      prevRank,
      prevSize,
      prevComponents,
      strategy: this.strategy,
      timestamp: Date.now(),
    };
    this.history.push(frame);

    return {
      merged: true,
      a,
      b,
      leader,
      child,
      rankUpdated: this.rank[leader] !== prevRank,
      newRank: this.rank[leader],
      newSize: this.size[leader],
      components: this.components,
      historyIndex: this.history.length,
      frame: { ...frame },
    };
  }

  /**
   * Captures a lightweight O(1) rollback checkpoint at the current history index.
   * @param {string} [label]
   * @returns {Readonly<{ id: string, label: string, historyIndex: number, components: number, createdAt: number }>}
   */
  snapshot(label) {
    this._checkpointSeq += 1;
    const id = `CP-${String(this._checkpointSeq).padStart(3, '0')}`;
    const cleanLabel =
      typeof label === 'string' && label.trim().length > 0
        ? label.trim()
        : `Checkpoint ${this._checkpointSeq}`;

    const checkpoint = Object.freeze({
      id,
      label: cleanLabel,
      historyIndex: this.history.length,
      components: this.components,
      createdAt: Date.now(),
    });

    this.checkpoints.push(checkpoint);
    return checkpoint;
  }

  /**
   * Resolves a rollback argument into a target history index.
   * Accepts:
   * - `undefined` / `null`: pops the top checkpoint from the stack
   * - checkpoint object `{ historyIndex, id? }` returned by `snapshot()`
   * - integer history index in `[0, this.history.length]`
   * - checkpoint id string (e.g. `"CP-001"`)
   *
   * @param {object | number | string | undefined | null} checkpoint
   * @returns {{ targetIndex: number, matchedCheckpoint: object | null, reason?: string }}
   */
  _resolveRollbackTarget(checkpoint) {
    if (checkpoint === undefined || checkpoint === null) {
      if (this.checkpoints.length === 0) {
        return { targetIndex: this.history.length, matchedCheckpoint: null, reason: 'no-checkpoint' };
      }
      const latest = this.checkpoints[this.checkpoints.length - 1];
      return { targetIndex: latest.historyIndex, matchedCheckpoint: latest };
    }

    if (typeof checkpoint === 'number') {
      if (!Number.isInteger(checkpoint) || checkpoint < 0 || checkpoint > this.history.length) {
        throw new RangeError(
          `Rollback history index ${checkpoint} is out of bounds [0, ${this.history.length}]`
        );
      }
      return { targetIndex: checkpoint, matchedCheckpoint: null };
    }

    if (typeof checkpoint === 'string') {
      const idx = this.checkpoints.findIndex((cp) => cp.id === checkpoint);
      if (idx === -1) {
        throw new RangeError(`Checkpoint "${checkpoint}" not found on stack`);
      }
      return {
        targetIndex: this.checkpoints[idx].historyIndex,
        matchedCheckpoint: this.checkpoints[idx],
      };
    }

    if (typeof checkpoint === 'object' && Number.isInteger(checkpoint.historyIndex)) {
      const idx = checkpoint.historyIndex;
      if (idx < 0 || idx > this.history.length) {
        throw new RangeError(
          `Checkpoint historyIndex ${idx} is out of bounds [0, ${this.history.length}]`
        );
      }
      return { targetIndex: idx, matchedCheckpoint: checkpoint };
    }

    throw new TypeError(
      'rollback(checkpoint) expects a snapshot object, history index integer, checkpoint id, or no argument'
    );
  }

  /**
   * Unwinds all merges recorded after the target checkpoint, restoring exact
   * `parent`, `rank`, `size`, and `components` state in O(k) time for k undone merges.
   *
   * @param {object | number | string | undefined | null} checkpoint
   * @returns {object} Summary of the rollback operation.
   */
  rollback(checkpoint) {
    const { targetIndex, matchedCheckpoint, reason } = this._resolveRollbackTarget(checkpoint);
    if (reason === 'no-checkpoint') {
      return {
        rolledBack: false,
        reason,
        undoneCount: 0,
        targetIndex,
        components: this.components,
        checkpoint: null,
      };
    }

    let undoneCount = 0;
    while (this.history.length > targetIndex) {
      const frame = this.history.pop();
      this.parent[frame.child] = frame.prevParent;
      this.rank[frame.leader] = frame.prevRank;
      this.size[frame.leader] = frame.prevSize;
      this.components = frame.prevComponents;
      undoneCount += 1;
    }

    // Drop checkpoints above the restored point, and drop the targeted checkpoint
    // itself when rolling back explicitly by id/implicit top pop.
    if (matchedCheckpoint) {
      const matchPos = this.checkpoints.findIndex((cp) => cp.id === matchedCheckpoint.id);
      if (matchPos !== -1) {
        this.checkpoints.splice(matchPos);
      } else {
        this.checkpoints = this.checkpoints.filter((cp) => cp.historyIndex <= targetIndex);
      }
    } else {
      this.checkpoints = this.checkpoints.filter((cp) => cp.historyIndex <= targetIndex);
    }

    this._rollbackCount += 1;

    return {
      rolledBack: true,
      undoneCount,
      targetIndex,
      components: this.components,
      checkpoint: matchedCheckpoint ? { ...matchedCheckpoint } : null,
    };
  }

  /**
   * Rolls back at most `steps` individual union operations from the history stack.
   * @param {number} [steps=1]
   * @returns {object}
   */
  rollbackSteps(steps = 1) {
    if (!Number.isInteger(steps) || steps < 0) {
      throw new RangeError(`steps must be a non-negative integer, received ${steps}`);
    }
    const targetIndex = Math.max(0, this.history.length - steps);
    return this.rollback(targetIndex);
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
   * Computes the exact height of the tree rooted at `find(x)`.
   * @param {number} x
   * @returns {number}
   */
  getTreeHeight(x) {
    const root = this.find(x);
    let maxDepth = 0;
    for (let i = 0; i < this.n; i += 1) {
      if (this.find(i) !== root) continue;
      const { steps } = this.findWithPath(i);
      if (steps > maxDepth) maxDepth = steps;
    }
    return maxDepth;
  }

  /**
   * Computes the maximum tree height across the entire forest.
   * Under union-by-rank or union-by-size this is guaranteed <= floor(log2(n)).
   * @returns {number}
   */
  getMaxHeight() {
    let maxDepth = 0;
    for (let i = 0; i < this.n; i += 1) {
      const { steps } = this.findWithPath(i);
      if (steps > maxDepth) maxDepth = steps;
    }
    return maxDepth;
  }

  /**
   * Returns all connected components sorted by descending size then root index.
   * @returns {Array<{ root: number, rootLabel: string, rank: number, size: number, members: number[] }>}
   */
  getComponents() {
    const groups = new Map();
    for (let i = 0; i < this.n; i += 1) {
      const root = this.find(i);
      if (!groups.has(root)) {
        groups.set(root, []);
      }
      groups.get(root).push(i);
    }

    return Array.from(groups.entries())
      .map(([root, members]) => ({
        root,
        rootLabel: this.labels[root],
        rank: this.rank[root],
        size: this.size[root],
        members,
      }))
      .sort((a, b) => b.size - a.size || a.root - b.root);
  }

  /**
   * Builds a hierarchical tree array suitable for visualizing the parent-pointer forest.
   * @returns {Array<object>}
   */
  getForest() {
    const childrenMap = Array.from({ length: this.n }, () => []);
    const roots = [];

    for (let i = 0; i < this.n; i += 1) {
      if (this.parent[i] === i) {
        roots.push(i);
      } else {
        childrenMap[this.parent[i]].push(i);
      }
    }

    const buildNode = (id, depth) => {
      const childNodes = childrenMap[id].map((cid) => buildNode(cid, depth + 1));
      const height =
        childNodes.length === 0 ? 0 : 1 + Math.max(...childNodes.map((child) => child.height));
      return {
        id,
        label: this.labels[id],
        parent: this.parent[id],
        rank: this.rank[id],
        size: this.size[id],
        depth,
        height,
        isRoot: this.parent[id] === id,
        children: childNodes,
      };
    };

    return roots
      .map((rootId) => buildNode(rootId, 0))
      .sort((a, b) => b.size - a.size || a.id - b.id);
  }

  /**
   * Returns shallow copies of active rollback checkpoints.
   * @returns {Array<object>}
   */
  getCheckpoints() {
    return this.checkpoints.map((cp) => ({ ...cp }));
  }

  /**
   * Returns shallow copies of recorded undo history frames.
   * @returns {Array<object>}
   */
  getHistory() {
    return this.history.map((frame) => ({ ...frame }));
  }

  /**
   * Returns live telemetry metrics for the DSU forest.
   */
  getStats() {
    let totalDepth = 0;
    let maxHeight = 0;
    for (let i = 0; i < this.n; i += 1) {
      const { steps } = this.findWithPath(i);
      totalDepth += steps;
      if (steps > maxHeight) maxHeight = steps;
    }

    return {
      n: this.n,
      strategy: this.strategy,
      components: this.components,
      merges: this.history.length,
      checkpoints: this.checkpoints.length,
      maxHeight,
      theoreticalBound: this.n > 1 ? Math.floor(Math.log2(this.n)) : 0,
      avgDepth: this.n > 0 ? Number((totalDepth / this.n).toFixed(2)) : 0,
      redundantUnions: this._redundantUnions,
      rollbacks: this._rollbackCount,
    };
  }

  /**
   * Returns a plain copy of the core DSU arrays and component count.
   */
  getState() {
    return {
      n: this.n,
      strategy: this.strategy,
      parent: [...this.parent],
      rank: [...this.rank],
      size: [...this.size],
      components: this.components,
      historyLength: this.history.length,
    };
  }
}

/* ==========================================================================
 * Browser UI Controller (guarded so Node.js imports stay pure)
 * ========================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function formatTime(ts) {
  const date = new Date(ts);
  return date.toTimeString().slice(0, 8);
}

function computeTreeLayouts(forest) {
  const LEAF_SLOT = 92;
  const LEVEL_GAP = 92;
  const TREE_GAP = 34;
  const PAD_X = 48;
  const PAD_Y = 58;

  const measureWidth = (node) => {
    if (node.children.length === 0) {
      node._width = LEAF_SLOT;
      return LEAF_SLOT;
    }
    const total = node.children.reduce((sum, child) => sum + measureWidth(child), 0);
    node._width = Math.max(LEAF_SLOT, total);
    return node._width;
  };

  const positions = new Map();
  const edges = [];
  let maxDepth = 0;

  const assign = (node, startX) => {
    const centerX = startX + node._width / 2;
    const centerY = PAD_Y + node.depth * LEVEL_GAP;
    if (node.depth > maxDepth) maxDepth = node.depth;
    positions.set(node.id, { ...node, x: centerX, y: centerY });

    let cursor = startX;
    for (const child of node.children) {
      assign(child, cursor);
      edges.push({ from: child.id, to: node.id });
      cursor += child._width;
    }
  };

  let offsetX = PAD_X;
  for (const root of forest) {
    measureWidth(root);
    assign(root, offsetX);
    offsetX += root._width + TREE_GAP;
  }

  return {
    positions,
    edges,
    width: Math.max(760, offsetX - TREE_GAP + PAD_X),
    height: Math.max(300, PAD_Y + maxDepth * LEVEL_GAP + 82),
  };
}

function mountVisualizer() {
  const app = document.getElementById('dsu-app');
  if (!app) return;

  const elements = {
    nodeCountSelect: document.getElementById('node-count-select'),
    strategyRankBtn: document.getElementById('strategy-rank-btn'),
    strategySizeBtn: document.getElementById('strategy-size-btn'),
    nodeUSelect: document.getElementById('node-u-select'),
    nodeVSelect: document.getElementById('node-v-select'),
    traceSelect: document.getElementById('trace-node-select'),
    unionBtn: document.getElementById('union-btn'),
    connectedBtn: document.getElementById('connected-btn'),
    traceBtn: document.getElementById('trace-btn'),
    checkpointInput: document.getElementById('checkpoint-label-input'),
    snapshotBtn: document.getElementById('snapshot-btn'),
    rollbackBtn: document.getElementById('rollback-btn'),
    undoStepBtn: document.getElementById('undo-step-btn'),
    resetBtn: document.getElementById('reset-btn'),
    presetRingBtn: document.getElementById('preset-ring-btn'),
    presetCascadeBtn: document.getElementById('preset-cascade-btn'),
    presetBalancedBtn: document.getElementById('preset-balanced-btn'),
    statusBanner: document.getElementById('status-banner'),
    componentBadge: document.getElementById('component-count-badge'),
    metricComponents: document.getElementById('metric-components'),
    metricHeight: document.getElementById('metric-height'),
    metricBound: document.getElementById('metric-bound'),
    metricMerges: document.getElementById('metric-merges'),
    metricCheckpoints: document.getElementById('metric-checkpoints'),
    metricRedundant: document.getElementById('metric-redundant'),
    forestContainer: document.getElementById('forest-visualizer'),
    selectionHint: document.getElementById('selection-hint'),
    checkpointStack: document.getElementById('checkpoint-stack'),
    historyLog: document.getElementById('history-log'),
    arrayBody: document.getElementById('state-array-body'),
    componentSummary: document.getElementById('component-summary'),
  };

  let currentCount = Number(elements.nodeCountSelect?.value) || 12;
  let currentStrategy = 'rank';
  let dsu = createDsu(currentCount, currentStrategy);
  let highlightedEdge = null;
  let tracedPath = new Set();
  let tracedEdges = new Set();
  let selectedSlot = 'u';

  function createDsu(n, strategy) {
    const labels = ORBITER_NODES.slice(0, n).map((item) => item.code);
    return new AerospaceOrbiterRollbackDsu(n, { strategy, labels });
  }

  function clearHighlights() {
    highlightedEdge = null;
    tracedPath = new Set();
    tracedEdges = new Set();
  }

  function setStatus(message, tone = 'info') {
    if (!elements.statusBanner) return;
    elements.statusBanner.textContent = message;
    elements.statusBanner.dataset.tone = tone;
  }

  function populateNodeSelectors() {
    const selects = [elements.nodeUSelect, elements.nodeVSelect, elements.traceSelect];
    const previousValues = selects.map((el) => (el ? Number(el.value) : 0));

    selects.forEach((select, idx) => {
      if (!select) return;
      select.replaceChildren();
      for (let i = 0; i < dsu.n; i += 1) {
        const option = document.createElement('option');
        option.value = String(i);
        const meta = ORBITER_NODES[i];
        option.textContent = meta ? `${i}: ${meta.code} — ${meta.name}` : `${i}: Node ${i}`;
        select.appendChild(option);
      }
      const fallback = idx === 1 ? Math.min(1, dsu.n - 1) : 0;
      const target =
        Number.isInteger(previousValues[idx]) && previousValues[idx] < dsu.n
          ? previousValues[idx]
          : fallback;
      select.value = String(target);
    });
  }

  function seedInitialTopology() {
    dsu.union(0, 1);
    dsu.union(1, 2);
    dsu.snapshot('Orbital Ring Baseline');
    dsu.union(4, 5);
    dsu.union(6, 7);
    highlightedEdge = { from: 7, to: 6 };
    setStatus(
      'Initialized 12 orbital nodes with baseline checkpoint CP-001. Select nodes or run union(u, v) to inspect merges and rollbacks.',
      'info'
    );
  }

  function handleNodeClick(nodeId) {
    if (selectedSlot === 'u' && elements.nodeUSelect) {
      elements.nodeUSelect.value = String(nodeId);
      if (elements.traceSelect) elements.traceSelect.value = String(nodeId);
      selectedSlot = 'v';
      if (elements.selectionHint) {
        elements.selectionHint.textContent = `Selected U = ${nodeId} (${dsu.labels[nodeId]}). Click another node for V.`;
      }
    } else if (elements.nodeVSelect) {
      elements.nodeVSelect.value = String(nodeId);
      selectedSlot = 'u';
      if (elements.selectionHint) {
        elements.selectionHint.textContent = `Selected V = ${nodeId} (${dsu.labels[nodeId]}). Ready to execute union(u, v).`;
      }
    }
    renderForest();
  }

  function renderMetrics() {
    const stats = dsu.getStats();
    if (elements.componentBadge) {
      elements.componentBadge.textContent = `${stats.components} Component${stats.components === 1 ? '' : 's'}`;
    }
    if (elements.metricComponents) elements.metricComponents.textContent = String(stats.components);
    if (elements.metricHeight) elements.metricHeight.textContent = String(stats.maxHeight);
    if (elements.metricBound) {
      elements.metricBound.textContent = `Bound ⌊log₂(${stats.n})⌋ = ${stats.theoreticalBound}`;
    }
    if (elements.metricMerges) elements.metricMerges.textContent = String(stats.merges);
    if (elements.metricCheckpoints) {
      elements.metricCheckpoints.textContent = String(stats.checkpoints);
    }
    if (elements.metricRedundant) {
      elements.metricRedundant.textContent = String(stats.redundantUnions);
    }

    if (elements.rollbackBtn) {
      elements.rollbackBtn.disabled = stats.checkpoints === 0;
    }
    if (elements.undoStepBtn) {
      elements.undoStepBtn.disabled = stats.merges === 0;
    }

    if (elements.strategyRankBtn && elements.strategySizeBtn) {
      elements.strategyRankBtn.classList.toggle('is-active', currentStrategy === 'rank');
      elements.strategyRankBtn.setAttribute('aria-pressed', String(currentStrategy === 'rank'));
      elements.strategySizeBtn.classList.toggle('is-active', currentStrategy === 'size');
      elements.strategySizeBtn.setAttribute('aria-pressed', String(currentStrategy === 'size'));
    }
  }

  function renderForest() {
    const container = elements.forestContainer;
    if (!container) return;
    container.replaceChildren();

    const forest = dsu.getForest();
    const layout = computeTreeLayouts(forest);
    const uVal = Number(elements.nodeUSelect?.value);
    const vVal = Number(elements.nodeVSelect?.value);

    const svg = createSvgElement('svg', {
      viewBox: `0 0 ${layout.width} ${layout.height}`,
      width: layout.width,
      height: layout.height,
      class: 'forest-svg',
      role: 'img',
      'aria-label': `Disjoint set union forest with ${dsu.getComponentCount()} connected components`,
    });

    const defs = createSvgElement('defs');
    const createMarker = (id, color) => {
      const marker = createSvgElement('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '6',
        markerHeight: '6',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(createSvgElement('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: color }));
      return marker;
    };

    defs.appendChild(createMarker('arrow-default', '#38bdf8'));
    defs.appendChild(createMarker('arrow-active', '#34d399'));
    defs.appendChild(createMarker('arrow-trace', '#f59e0b'));
    svg.appendChild(defs);

    const edgeLayer = createSvgElement('g', { class: 'edge-layer' });
    const nodeLayer = createSvgElement('g', { class: 'node-layer' });

    for (const edge of layout.edges) {
      const child = layout.positions.get(edge.from);
      const parent = layout.positions.get(edge.to);
      if (!child || !parent) continue;

      const dx = parent.x - child.x;
      const dy = parent.y - child.y;
      const dist = Math.hypot(dx, dy) || 1;
      const startRadius = 24;
      const endRadius = parent.isRoot ? 30 : 25;

      const x1 = child.x + (dx / dist) * startRadius;
      const y1 = child.y + (dy / dist) * startRadius;
      const x2 = parent.x - (dx / dist) * endRadius;
      const y2 = parent.y - (dy / dist) * endRadius;

      const key = `${edge.from}->${edge.to}`;
      const isTraced = tracedEdges.has(key);
      const isHighlighted =
        highlightedEdge &&
        highlightedEdge.from === edge.from &&
        highlightedEdge.to === edge.to;

      const classes = ['parent-link'];
      let markerId = 'arrow-default';
      if (isTraced) {
        classes.push('is-traced');
        markerId = 'arrow-trace';
      } else if (isHighlighted) {
        classes.push('is-highlighted');
        markerId = 'arrow-active';
      }

      const line = createSvgElement('line', {
        x1: x1.toFixed(1),
        y1: y1.toFixed(1),
        x2: x2.toFixed(1),
        y2: y2.toFixed(1),
        class: classes.join(' '),
        'marker-end': `url(#${markerId})`,
      });
      edgeLayer.appendChild(line);
    }

    for (const node of layout.positions.values()) {
      const isU = node.id === uVal;
      const isV = node.id === vVal;
      const isTraced = tracedPath.has(node.id);

      const classes = ['dsu-node'];
      if (node.isRoot) classes.push('is-root');
      if (isTraced) classes.push('is-traced');
      if (isU) classes.push('is-selected-u');
      if (isV) classes.push('is-selected-v');

      const group = createSvgElement('g', {
        class: classes.join(' '),
        transform: `translate(${node.x.toFixed(1)}, ${node.y.toFixed(1)})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `Node ${node.id} ${node.label}, ${
          node.isRoot ? 'root leader' : `parent ${node.parent}`
        }, rank ${node.rank}, size ${node.size}`,
      });

      if (node.isRoot) {
        group.appendChild(createSvgElement('circle', { r: '31', class: 'root-halo' }));
        const badgeBg = createSvgElement('rect', {
          x: '-23',
          y: '-42',
          width: '46',
          height: '15',
          rx: '7.5',
          class: 'root-crown-bg',
        });
        const badgeText = createSvgElement('text', {
          x: '0',
          y: '-31.5',
          class: 'root-crown-label',
        });
        badgeText.textContent = 'LEADER';
        group.appendChild(badgeBg);
        group.appendChild(badgeText);
      }

      group.appendChild(
        createSvgElement('circle', {
          r: node.isRoot ? '24' : '22',
          class: 'node-circle',
        })
      );

      const idText = createSvgElement('text', { x: '0', y: '-3', class: 'node-id' });
      idText.textContent = String(node.id);
      group.appendChild(idText);

      const codeText = createSvgElement('text', { x: '0', y: '10', class: 'node-code' });
      codeText.textContent = node.label;
      group.appendChild(codeText);

      const metaText = createSvgElement('text', { x: '0', y: '37', class: 'node-meta' });
      metaText.textContent = node.isRoot ? `r:${node.rank} s:${node.size}` : `p:${node.parent}`;
      group.appendChild(metaText);

      group.addEventListener('click', () => handleNodeClick(node.id));
      group.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleNodeClick(node.id);
        }
      });

      nodeLayer.appendChild(group);
    }

    svg.appendChild(edgeLayer);
    svg.appendChild(nodeLayer);
    container.appendChild(svg);
  }

  function renderCheckpoints() {
    const host = elements.checkpointStack;
    if (!host) return;
    host.replaceChildren();

    const checkpoints = dsu.getCheckpoints().slice().reverse();
    if (checkpoints.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = 'No checkpoints captured yet. Create a snapshot to enable instant rollback.';
      host.appendChild(empty);
      return;
    }

    checkpoints.forEach((cp, index) => {
      const card = document.createElement('article');
      card.className = index === 0 ? 'checkpoint-card is-top' : 'checkpoint-card';

      const header = document.createElement('div');
      header.className = 'checkpoint-card-header';

      const titleWrap = document.createElement('div');
      const idSpan = document.createElement('span');
      idSpan.className = 'checkpoint-id';
      idSpan.textContent = cp.id;
      titleWrap.appendChild(idSpan);

      if (index === 0) {
        const topTag = document.createElement('span');
        topTag.className = 'checkpoint-top-tag';
        topTag.textContent = 'STACK TOP';
        titleWrap.appendChild(topTag);
      }

      const timeSpan = document.createElement('span');
      timeSpan.className = 'checkpoint-time';
      timeSpan.textContent = formatTime(cp.createdAt);
      header.appendChild(titleWrap);
      header.appendChild(timeSpan);

      const labelEl = document.createElement('div');
      labelEl.className = 'checkpoint-label';
      labelEl.textContent = cp.label;

      const meta = document.createElement('div');
      meta.className = 'checkpoint-meta';
      const delta = dsu.history.length - cp.historyIndex;
      meta.textContent = `idx:${cp.historyIndex} · ${cp.components} comp · +${delta} merge${delta === 1 ? '' : 's'} ahead`;

      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'btn btn-sm btn-outline';
      restoreBtn.textContent = `Rollback to ${cp.id}`;
      restoreBtn.addEventListener('click', () => {
        const result = dsu.rollback(cp.id);
        clearHighlights();
        setStatus(
          `Rolled back to ${cp.id} ("${cp.label}") — undid ${result.undoneCount} merge${result.undoneCount === 1 ? '' : 's'}, restored ${result.components} components.`,
          'warn'
        );
        renderAll();
      });

      card.appendChild(header);
      card.appendChild(labelEl);
      card.appendChild(meta);
      card.appendChild(restoreBtn);
      host.appendChild(card);
    });
  }

  function renderHistory() {
    const host = elements.historyLog;
    if (!host) return;
    host.replaceChildren();

    const frames = dsu.getHistory().slice().reverse();
    if (frames.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = 'Undo stack is empty. Self-loops and redundant unions push no frames.';
      host.appendChild(empty);
      return;
    }

    frames.forEach((frame) => {
      const row = document.createElement('div');
      row.className = 'history-item';

      const main = document.createElement('div');
      main.className = 'history-main';
      main.textContent = `#${frame.seq}  union(${frame.a}, ${frame.b})  →  parent[${frame.child}] = ${frame.leader}`;

      const sub = document.createElement('div');
      sub.className = 'history-sub';
      sub.textContent = `undo: prevParent=${frame.prevParent}, prevRank=${frame.prevRank}, prevSize=${frame.prevSize}, prevComp=${frame.prevComponents}`;

      row.appendChild(main);
      row.appendChild(sub);
      host.appendChild(row);
    });
  }

  function renderArrays() {
    const body = elements.arrayBody;
    if (!body) return;
    body.replaceChildren();

    for (let i = 0; i < dsu.n; i += 1) {
      const isRoot = dsu.parent[i] === i;
      const tr = document.createElement('tr');
      if (isRoot) tr.className = 'is-root-row';
      if (tracedPath.has(i)) tr.classList.add('is-traced-row');

      const cells = [
        String(i),
        dsu.labels[i],
        String(dsu.parent[i]),
        String(dsu.rank[i]),
        String(dsu.size[i]),
        isRoot ? 'LEADER' : `→ ${dsu.find(i)}`,
      ];

      cells.forEach((val, colIdx) => {
        const td = document.createElement('td');
        td.textContent = val;
        if (colIdx === 5) {
          td.className = isRoot ? 'role-leader' : 'role-member';
        }
        tr.appendChild(td);
      });

      body.appendChild(tr);
    }
  }

  function renderComponentSummary() {
    const host = elements.componentSummary;
    if (!host) return;
    host.replaceChildren();

    for (const comp of dsu.getComponents()) {
      const pill = document.createElement('span');
      pill.className = 'component-pill';
      const memberLabels = comp.members.map((m) => `${m}(${dsu.labels[m]})`).join(', ');
      pill.textContent = `[Leader ${comp.root}] { ${memberLabels} }`;
      host.appendChild(pill);
    }
  }

  function renderAll() {
    renderMetrics();
    renderForest();
    renderCheckpoints();
    renderHistory();
    renderArrays();
    renderComponentSummary();
  }

  function switchStrategy(strategy) {
    if (strategy === currentStrategy) return;
    currentStrategy = strategy;
    dsu = createDsu(currentCount, currentStrategy);
    clearHighlights();
    populateNodeSelectors();
    setStatus(
      `Switched balancing heuristic to union-by-${currentStrategy} and reset constellation (${currentCount} isolated nodes).`,
      'info'
    );
    renderAll();
  }

  // Event bindings
  elements.strategyRankBtn?.addEventListener('click', () => switchStrategy('rank'));
  elements.strategySizeBtn?.addEventListener('click', () => switchStrategy('size'));

  elements.nodeCountSelect?.addEventListener('change', () => {
    currentCount = Number(elements.nodeCountSelect.value);
    dsu = createDsu(currentCount, currentStrategy);
    clearHighlights();
    populateNodeSelectors();
    setStatus(`Initialized fresh constellation with ${currentCount} singleton orbital nodes.`, 'info');
    renderAll();
  });

  elements.nodeUSelect?.addEventListener('change', renderForest);
  elements.nodeVSelect?.addEventListener('change', renderForest);

  elements.unionBtn?.addEventListener('click', () => {
    const u = Number(elements.nodeUSelect?.value);
    const v = Number(elements.nodeVSelect?.value);
    const result = dsu.union(u, v);
    tracedPath = new Set();
    tracedEdges = new Set();

    if (result.merged) {
      highlightedEdge = { from: result.child, to: result.leader };
      setStatus(
        `Merged ${u} (${dsu.labels[u]}) and ${v} (${dsu.labels[v]}): parent[${result.child}] → ${result.leader} (rank=${result.newRank}, size=${result.newSize}, components=${result.components}).`,
        'success'
      );
    } else {
      highlightedEdge = null;
      const reasonText =
        result.reason === 'self-loop'
          ? `Self-loop union(${u}, ${v}) ignored`
          : `Redundant union(${u}, ${v}) ignored — already in leader ${result.root}'s component`;
      setStatus(`${reasonText}. No undo frame pushed (idempotent).`, 'neutral');
    }
    renderAll();
  });

  elements.connectedBtn?.addEventListener('click', () => {
    const u = Number(elements.nodeUSelect?.value);
    const v = Number(elements.nodeVSelect?.value);
    const pathU = dsu.findWithPath(u);
    const pathV = dsu.findWithPath(v);
    const same = pathU.root === pathV.root;

    tracedPath = new Set([...pathU.path, ...pathV.path]);
    tracedEdges = new Set();
    for (const p of [pathU.path, pathV.path]) {
      for (let i = 0; i < p.length - 1; i += 1) {
        tracedEdges.add(`${p[i]}->${p[i + 1]}`);
      }
    }

    setStatus(
      same
        ? `CONNECTED: ${u} (${dsu.labels[u]}) and ${v} (${dsu.labels[v]}) share leader ${pathU.root} (${dsu.labels[pathU.root]}).`
        : `DISJOINT: ${u} → leader ${pathU.root}, ${v} → leader ${pathV.root}.`,
      same ? 'success' : 'warn'
    );
    renderAll();
  });

  elements.traceBtn?.addEventListener('click', () => {
    const x = Number(elements.traceSelect?.value);
    const trace = dsu.findWithPath(x);
    tracedPath = new Set(trace.path);
    tracedEdges = new Set();
    for (let i = 0; i < trace.path.length - 1; i += 1) {
      tracedEdges.add(`${trace.path[i]}->${trace.path[i + 1]}`);
    }
    highlightedEdge = null;
    const pathText = trace.path.map((id) => `${id}(${dsu.labels[id]})`).join(' → ');
    setStatus(
      `find(${x}) = ${trace.root} in ${trace.steps} hop${trace.steps === 1 ? '' : 's'} (no path compression): ${pathText}`,
      'info'
    );
    renderAll();
  });

  elements.snapshotBtn?.addEventListener('click', () => {
    const label = elements.checkpointInput?.value || '';
    const cp = dsu.snapshot(label);
    if (elements.checkpointInput) elements.checkpointInput.value = '';
    setStatus(
      `Captured ${cp.id} ("${cp.label}") at history index ${cp.historyIndex} with ${cp.components} components.`,
      'info'
    );
    renderAll();
  });

  elements.rollbackBtn?.addEventListener('click', () => {
    const result = dsu.rollback();
    clearHighlights();
    if (!result.rolledBack) {
      setStatus('No checkpoints available on stack to roll back to.', 'neutral');
    } else {
      setStatus(
        `Rolled back to ${result.checkpoint.id} ("${result.checkpoint.label}") — undid ${result.undoneCount} merge${result.undoneCount === 1 ? '' : 's'}.`,
        'warn'
      );
    }
    renderAll();
  });

  elements.undoStepBtn?.addEventListener('click', () => {
    const result = dsu.rollbackSteps(1);
    clearHighlights();
    setStatus(
      result.undoneCount > 0
        ? `Undid 1 merge frame — ${result.components} components active.`
        : 'History stack is already empty.',
      'warn'
    );
    renderAll();
  });

  elements.resetBtn?.addEventListener('click', () => {
    dsu.reset();
    clearHighlights();
    setStatus(`Reset constellation to ${dsu.n} isolated singleton components.`, 'info');
    renderAll();
  });

  elements.presetRingBtn?.addEventListener('click', () => {
    dsu.reset();
    clearHighlights();
    dsu.snapshot('Before Ring Formation');
    const ringCount = Math.min(6, dsu.n);
    for (let i = 0; i < ringCount - 1; i += 1) {
      dsu.union(i, i + 1);
    }
    dsu.snapshot('LEO Ring Linked');
    if (dsu.n >= 8) {
      dsu.union(6, 7);
    }
    setStatus(
      'Loaded LEO Constellation Ring preset with 2 checkpoints. Try rolling back to test multi-step restoration.',
      'success'
    );
    renderAll();
  });

  elements.presetBalancedBtn?.addEventListener('click', () => {
    dsu.reset();
    clearHighlights();
    for (let i = 0; i + 1 < dsu.n; i += 2) {
      dsu.union(i, i + 1);
    }
    dsu.snapshot('Pairwise Clusters');
    for (let i = 0; i + 2 < dsu.n; i += 4) {
      dsu.union(i, i + 2);
    }
    dsu.snapshot('Quad Clusters');
    if (dsu.n >= 8) {
      dsu.union(0, 4);
    }
    const stats = dsu.getStats();
    setStatus(
      `Loaded Balanced Binary Merge preset — max height ${stats.maxHeight} <= bound ⌊log₂(${stats.n})⌋ = ${stats.theoreticalBound}.`,
      'success'
    );
    renderAll();
  });

  elements.presetCascadeBtn?.addEventListener('click', () => {
    dsu.reset();
    clearHighlights();
    dsu.snapshot('Isolated Start');
    for (let i = 0; i < dsu.n - 1; i += 1) {
      dsu.union(i, i + 1);
    }
    // Redundant closing edge to demonstrate idempotency
    dsu.union(0, dsu.n - 1);
    const stats = dsu.getStats();
    setStatus(
      `Loaded Full Chain + Closing Cycle preset — redundant cycle ignored; max height stayed ${stats.maxHeight} (bound ${stats.theoreticalBound}).`,
      'info'
    );
    renderAll();
  });

  populateNodeSelectors();
  seedInitialTopology();
  renderAll();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountVisualizer);
  } else {
    mountVisualizer();
  }
}
