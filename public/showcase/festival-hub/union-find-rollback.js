/**
 * Festival Hub (Pulse Wave 2026) — Disjoint Set Union with Rollback Snapshots
 *
 * Implements an in-memory DSU (Union-Find) engine featuring:
 * - Union-by-rank (default) and union-by-size balancing heuristics
 * - Iterative find(x) WITHOUT path compression so every union is reversible in O(1)
 * - Worst-case O(log n) tree height (<= floor(log2(n))) under both strategies
 * - O(1) checkpoint snapshots and LIFO rollback restoration of parent/rank/size/components
 * - Interactive SVG forest visualizer, ancestry path tracer, and checkpoint stack UI
 *
 * Pure ES module: safe to import directly in Node.js (`node:test`) with zero DOM side effects.
 */

export const FESTIVAL_NODES = Object.freeze([
  Object.freeze({ code: 'MN-STG', name: 'Main Stage' }),
  Object.freeze({ code: 'CY-ARM', name: 'Cyber Arena' }),
  Object.freeze({ code: 'SYN-LB', name: 'Synth Lab' }),
  Object.freeze({ code: 'BS-DME', name: 'Bass Dome' }),
  Object.freeze({ code: 'LSR-N', name: 'Laser Grid N' }),
  Object.freeze({ code: 'LSR-S', name: 'Laser Grid S' }),
  Object.freeze({ code: 'FOH-A', name: 'Sound Desk A' }),
  Object.freeze({ code: 'FOH-B', name: 'Sound Desk B' }),
  Object.freeze({ code: 'PWR-1', name: 'Power Core 1' }),
  Object.freeze({ code: 'PWR-2', name: 'Power Core 2' }),
  Object.freeze({ code: 'VIP-DK', name: 'VIP Deck' }),
  Object.freeze({ code: 'DRN-PT', name: 'Drone Port' }),
  Object.freeze({ code: 'HOL-W', name: 'Holo Wall' }),
  Object.freeze({ code: 'PRK-E', name: 'East Gate' }),
  Object.freeze({ code: 'BAK-G', name: 'Backup Gen' }),
  Object.freeze({ code: 'UPL-1', name: 'Uplink Hub' }),
]);

const VALID_STRATEGIES = new Set(['rank', 'size']);
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * In-memory Disjoint Set Union (Union-Find) supporting union-by-rank/size
 * and deterministic rollback snapshots.
 */
export class FestivalHubRollbackDsu {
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
      : Array.from({ length: n }, (_, i) => {
          const preset = FESTIVAL_NODES[i];
          return preset ? preset.code : `N-${i}`;
        });

    this.parent = [];
    this.rank = [];
    this.size = [];
    this.components = n;
    this.history = [];
    this.checkpoints = [];
    this._checkpointSeq = 0;
    this._redundantUnions = 0;
    this._rollbackCount = 0;
    this._findCalls = 0;

    this.reset();
  }

  /**
   * Validates that `x` is an integer node index within `[0, n - 1]`.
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
    this._findCalls = 0;
    return this.components;
  }

  /**
   * Switches the union heuristic (`'rank'` or `'size'`) and resets DSU state.
   * @param {'rank' | 'size'} strategy
   */
  setStrategy(strategy) {
    if (!VALID_STRATEGIES.has(strategy)) {
      throw new RangeError(`Strategy must be "rank" or "size", received "${strategy}"`);
    }
    this.strategy = strategy;
    return this.reset();
  }

  /**
   * Finds the root leader of element `x` iteratively WITHOUT path compression.
   * Preserves parent pointers so rollback can undo unions in O(1) per frame.
   *
   * @param {number} x
   * @returns {number} Root representative index.
   */
  find(x) {
    this._assertNode(x);
    this._findCalls += 1;
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
    }
    return cur;
  }

  /**
   * Finds the root leader of `x` and records the full parent-pointer ancestry path.
   * Does not compress paths or mutate DSU state.
   *
   * @param {number} x
   * @returns {{ root: number, path: number[], depth: number, steps: number }}
   */
  findWithTrace(x) {
    this._assertNode(x);
    this._findCalls += 1;
    const path = [x];
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
      path.push(cur);
    }
    const steps = path.length - 1;
    return { root: cur, path, depth: steps, steps };
  }

  /**
   * Returns whether nodes `a` and `b` currently belong to the same component.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  connected(a, b) {
    this._assertNode(a);
    this._assertNode(b);
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing `a` and `b` using the configured heuristic
   * (`'rank'` or `'size'`). Records an O(1) undo frame on `this.history` only when
   * two distinct components are merged.
   *
   * @param {number} a
   * @param {number} b
   * @returns {boolean} `true` if two distinct components merged, `false` if redundant/self-loop.
   */
  union(a, b) {
    this._assertNode(a);
    this._assertNode(b);

    const rootA = this.find(a);
    const rootB = this.find(b);

    if (rootA === rootB) {
      this._redundantUnions += 1;
      return false;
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

    const prevChildParent = this.parent[child];
    const prevParentRank = this.rank[leader];
    const prevParentSize = this.size[leader];
    const childSize = this.size[child];
    const rankDelta =
      this.strategy === 'rank' && this.rank[leader] === this.rank[child] ? 1 : 0;

    const frame = {
      step: this.history.length + 1,
      a,
      b,
      parent: leader,
      child,
      prevChildParent,
      prevParentRank,
      prevParentSize,
      rankDelta,
      sizeDelta: childSize,
      componentsBefore: this.components,
      componentsAfter: this.components - 1,
      strategy: this.strategy,
    };

    this.parent[child] = leader;
    this.size[leader] = prevParentSize + childSize;
    if (rankDelta !== 0) {
      this.rank[leader] = prevParentRank + rankDelta;
    }
    this.components -= 1;
    this.history.push(frame);

    return true;
  }

  /**
   * Captures a named rollback checkpoint at the current history depth in O(1) time.
   * Returns the integer history length token so callers can pass it directly to `rollback(cp)`.
   *
   * @param {string} [label]
   * @returns {number} Integer checkpoint token (`history.length`).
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
      strategy: this.strategy,
    });

    return historyLength;
  }

  /**
   * Rolls back DSU state to a previously saved checkpoint token or checkpoint object.
   * When called with no argument (`undefined`), restores to the most recent checkpoint;
   * if already at that checkpoint, pops it and restores to the preceding checkpoint.
   *
   * Each popped undo frame restores `parent`, `rank`, `size`, and `components` in O(1).
   *
   * @param {number | { historyLength: number }} [checkpoint]
   * @returns {number} Number of union operations reverted.
   */
  rollback(checkpoint) {
    let target;

    if (checkpoint === undefined) {
      if (this.checkpoints.length === 0) {
        return 0;
      }
      const top = this.checkpoints[this.checkpoints.length - 1];
      if (this.history.length > top.historyLength) {
        target = top.historyLength;
      } else {
        this.checkpoints.pop();
        if (this.checkpoints.length === 0) {
          return 0;
        }
        target = this.checkpoints[this.checkpoints.length - 1].historyLength;
      }
    } else if (
      checkpoint !== null &&
      typeof checkpoint === 'object' &&
      Number.isInteger(checkpoint.historyLength)
    ) {
      target = checkpoint.historyLength;
    } else {
      target = checkpoint;
    }

    if (!Number.isInteger(target) || target < 0 || target > this.history.length) {
      throw new RangeError(
        `Invalid rollback checkpoint ${String(checkpoint)}; expected integer in [0, ${this.history.length}]`
      );
    }

    let reverted = 0;
    while (this.history.length > target) {
      const frame = this.history.pop();
      this.parent[frame.child] = frame.prevChildParent;
      this.rank[frame.parent] = frame.prevParentRank;
      this.size[frame.parent] = frame.prevParentSize;
      this.components = frame.componentsBefore;
      reverted += 1;
    }

    while (
      this.checkpoints.length > 0 &&
      this.checkpoints[this.checkpoints.length - 1].historyLength > target
    ) {
      this.checkpoints.pop();
    }

    if (reverted > 0) {
      this._rollbackCount += 1;
    }

    return reverted;
  }

  /**
   * Reverts exactly the most recent union operation, returning a copy of the undone frame
   * (or `null` when history is empty).
   *
   * @returns {object | null}
   */
  undoLast() {
    if (this.history.length === 0) {
      return null;
    }
    const frame = { ...this.history[this.history.length - 1] };
    this.rollback(this.history.length - 1);
    return frame;
  }

  /**
   * Returns the number of disjoint connected components.
   * @returns {number}
   */
  getComponentCount() {
    return this.components;
  }

  /**
   * Returns the parent pointer of node `x`.
   * @param {number} x
   * @returns {number}
   */
  getParent(x) {
    this._assertNode(x);
    return this.parent[x];
  }

  /**
   * Returns the rank stored at node `x`.
   * @param {number} x
   * @returns {number}
   */
  getRank(x) {
    this._assertNode(x);
    return this.rank[x];
  }

  /**
   * Returns the subtree size stored at node `x`.
   * @param {number} x
   * @returns {number}
   */
  getSize(x) {
    this._assertNode(x);
    return this.size[x];
  }

  /**
   * Returns the total size of the component containing node `x`.
   * @param {number} x
   * @returns {number}
   */
  getComponentSize(x) {
    return this.size[this.find(x)];
  }

  /**
   * Returns all node indices belonging to the same component as `x`, sorted ascending.
   * @param {number} x
   * @returns {number[]}
   */
  getComponentMembers(x) {
    const targetRoot = this.find(x);
    const members = [];
    for (let i = 0; i < this.n; i += 1) {
      if (this._peekRoot(i) === targetRoot) {
        members.push(i);
      }
    }
    return members;
  }

  /**
   * Internal non-instrumented root lookup for diagnostics/rendering.
   * @param {number} x
   * @returns {number}
   */
  _peekRoot(x) {
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
    }
    return cur;
  }

  /**
   * Returns the edge depth of node `x` from its root leader (0 for roots).
   * @param {number} x
   * @returns {number}
   */
  getDepthOf(x) {
    this._assertNode(x);
    let depth = 0;
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
      depth += 1;
    }
    return depth;
  }

  /**
   * Returns the maximum tree depth across all elements in the forest.
   * @returns {number}
   */
  getMaxDepth() {
    let maxDepth = 0;
    for (let i = 0; i < this.n; i += 1) {
      let depth = 0;
      let cur = i;
      while (this.parent[cur] !== cur) {
        cur = this.parent[cur];
        depth += 1;
      }
      if (depth > maxDepth) {
        maxDepth = depth;
      }
    }
    return maxDepth;
  }

  /**
   * Returns the theoretical worst-case height bound `floor(log2(n))` for union-by-rank/size.
   * @returns {number}
   */
  getHeightBound() {
    return this.n <= 1 ? 0 : Math.floor(Math.log2(this.n));
  }

  /**
   * Returns summary entries for all current connected components.
   * @returns {Array<{ root: number, label: string, rank: number, size: number, members: number[] }>}
   */
  getComponents() {
    const groups = new Map();
    for (let i = 0; i < this.n; i += 1) {
      const root = this._peekRoot(i);
      if (!groups.has(root)) {
        groups.set(root, []);
      }
      groups.get(root).push(i);
    }

    return Array.from(groups.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([root, members]) => ({
        root,
        label: this.labels[root],
        rank: this.rank[root],
        size: this.size[root],
        members,
      }));
  }

  /**
   * Builds a hierarchical forest structure suitable for rendering trees and parent links.
   * @returns {Array<{ id: number, label: string, parent: number, rank: number, size: number, depth: number, height: number, isRoot: boolean, children: object[] }>}
   */
  getForest() {
    const nodes = Array.from({ length: this.n }, (_, i) => ({
      id: i,
      label: this.labels[i],
      parent: this.parent[i],
      rank: this.rank[i],
      size: this.size[i],
      depth: 0,
      height: 0,
      isRoot: this.parent[i] === i,
      children: [],
    }));

    const roots = [];
    for (let i = 0; i < this.n; i += 1) {
      if (this.parent[i] === i) {
        roots.push(nodes[i]);
      } else {
        nodes[this.parent[i]].children.push(nodes[i]);
      }
    }

    const annotate = (node, depth) => {
      node.depth = depth;
      node.children.sort((a, b) => a.id - b.id);
      let maxChildHeight = -1;
      for (const child of node.children) {
        const childHeight = annotate(child, depth + 1);
        if (childHeight > maxChildHeight) {
          maxChildHeight = childHeight;
        }
      }
      node.height = maxChildHeight + 1;
      return node.height;
    };

    roots.sort((a, b) => b.size - a.size || a.id - b.id);
    for (const root of roots) {
      annotate(root, 0);
    }

    return roots;
  }

  /** @returns {number[]} Defensive copy of `parent`. */
  getParentArray() {
    return this.parent.slice();
  }

  /** @returns {number[]} Defensive copy of `rank`. */
  getRankArray() {
    return this.rank.slice();
  }

  /** @returns {number[]} Defensive copy of `size`. */
  getSizeArray() {
    return this.size.slice();
  }

  /** @returns {object[]} Defensive copies of undo history frames. */
  getHistory() {
    return this.history.map((frame) => ({ ...frame }));
  }

  /** @returns {object[]} Defensive copies of saved checkpoint records. */
  getCheckpoints() {
    return this.checkpoints.map((cp) => ({ ...cp }));
  }

  /** @returns {object} Telemetry summary snapshot. */
  getStats() {
    return {
      n: this.n,
      strategy: this.strategy,
      components: this.components,
      historyLength: this.history.length,
      checkpointCount: this.checkpoints.length,
      redundantUnions: this._redundantUnions,
      rollbackCount: this._rollbackCount,
      findCalls: this._findCalls,
      maxDepth: this.getMaxDepth(),
      heightBound: this.getHeightBound(),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser UI Controller & SVG Forest Tree Visualizer                         */
/* -------------------------------------------------------------------------- */

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) {
    el.className = className;
  }
  if (text !== undefined) {
    el.textContent = String(text);
  }
  return el;
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function buildLabels(count) {
  return Array.from({ length: count }, (_, i) => {
    const preset = FESTIVAL_NODES[i];
    return preset ? preset.code : `N-${i}`;
  });
}

function formatNodeName(index, labels) {
  const preset = FESTIVAL_NODES[index];
  const code = labels[index] ?? `N-${index}`;
  return preset ? `[${index}] ${code} — ${preset.name}` : `[${index}] ${code}`;
}

/**
 * Computes tidy non-overlapping coordinates for each tree in the DSU forest.
 */
function layoutForest(forest, viewportWidth = 820) {
  const NODE_SLOT_X = 96;
  const LEVEL_STEP_Y = 98;
  const TREE_GAP_X = 34;
  const PADDING_X = 38;
  const PADDING_TOP = 54;
  const PADDING_BOTTOM = 46;
  const ROW_GAP_Y = 58;

  const measureSubtree = (node) => {
    if (node.children.length === 0) {
      node._leafSpan = 1;
      return 1;
    }
    let span = 0;
    for (const child of node.children) {
      span += measureSubtree(child);
    }
    node._leafSpan = Math.max(1, span);
    return node._leafSpan;
  };

  for (const root of forest) {
    measureSubtree(root);
  }

  const maxRowWidth = Math.max(viewportWidth - PADDING_X * 2, 340);
  const rows = [];
  let currentRow = [];
  let currentWidth = 0;

  for (const root of forest) {
    const treeWidth = root._leafSpan * NODE_SLOT_X;
    const needed = currentRow.length === 0 ? treeWidth : treeWidth + TREE_GAP_X;
    if (currentRow.length > 0 && currentWidth + needed > maxRowWidth) {
      rows.push({ trees: currentRow, width: currentWidth });
      currentRow = [root];
      currentWidth = treeWidth;
    } else {
      currentRow.push(root);
      currentWidth += needed;
    }
  }
  if (currentRow.length > 0) {
    rows.push({ trees: currentRow, width: currentWidth });
  }

  const positionedNodes = [];
  const edges = [];
  let maxRowActualWidth = viewportWidth;
  let cursorY = PADDING_TOP;

  const assignPositions = (node, startX, y) => {
    const totalW = node._leafSpan * NODE_SLOT_X;
    const cx = startX + totalW / 2;
    const pos = { node, x: cx, y };
    positionedNodes.push(pos);

    let childX = startX;
    for (const child of node.children) {
      const childW = child._leafSpan * NODE_SLOT_X;
      const childPos = assignPositions(child, childX, y + LEVEL_STEP_Y);
      edges.push({
        childId: child.id,
        parentId: node.id,
        fromX: childPos.x,
        fromY: childPos.y,
        toX: cx,
        toY: y,
      });
      childX += childW;
    }
    return pos;
  };

  for (const row of rows) {
    const rowWidth = row.width + PADDING_X * 2;
    if (rowWidth > maxRowActualWidth) {
      maxRowActualWidth = rowWidth;
    }
    let cursorX = Math.max(PADDING_X, (viewportWidth - row.width) / 2);
    let maxHeight = 0;

    for (const root of row.trees) {
      assignPositions(root, cursorX, cursorY);
      cursorX += root._leafSpan * NODE_SLOT_X + TREE_GAP_X;
      if (root.height > maxHeight) {
        maxHeight = root.height;
      }
    }

    cursorY += (maxHeight + 1) * LEVEL_STEP_Y + ROW_GAP_Y;
  }

  const totalHeight = Math.max(240, cursorY - ROW_GAP_Y + PADDING_BOTTOM - 26);
  const totalWidth = Math.max(viewportWidth, maxRowActualWidth);

  return { width: totalWidth, height: totalHeight, nodes: positionedNodes, edges };
}

/**
 * Mounts the interactive Festival Hub Rollback DSU visualizer onto the document.
 * @param {Document | HTMLElement} [rootDoc=document]
 * @returns {FestivalHubRollbackDsu | null}
 */
export function mountFestivalDsuUI(rootDoc = typeof document !== 'undefined' ? document : null) {
  if (!rootDoc) return null;
  const query = (sel) => rootDoc.querySelector(sel);

  const refs = {
    app: query('#dsu-app'),
    componentBadge: query('#component-count-badge'),
    componentSub: query('#component-count-sub'),
    statHistory: query('#stat-history'),
    statCheckpoints: query('#stat-checkpoints'),
    statDepth: query('#stat-depth'),
    statDepthSub: query('#stat-depth-sub'),
    statRedundant: query('#stat-redundant'),
    statusBanner: query('#status-banner'),
    nodeCountSelect: query('#node-count-select'),
    strategyRankBtn: query('#strategy-rank-btn'),
    strategySizeBtn: query('#strategy-size-btn'),
    nodeUSelect: query('#node-u-select'),
    nodeVSelect: query('#node-v-select'),
    unionBtn: query('#union-btn'),
    connectedBtn: query('#connected-btn'),
    findUBtn: query('#find-u-btn'),
    demoBtn: query('#demo-btn'),
    resetBtn: query('#reset-btn'),
    checkpointLabelInput: query('#checkpoint-label-input'),
    snapshotBtn: query('#snapshot-btn'),
    undoLastBtn: query('#undo-last-btn'),
    rollbackLatestBtn: query('#rollback-latest-btn'),
    checkpointStack: query('#checkpoint-stack'),
    forestSvg: query('#forest-svg'),
    forestViewport: query('#forest-viewport'),
    forestLegendCount: query('#forest-legend-count'),
    traceReadout: query('#trace-readout'),
    arrayTableBody: query('#array-table-body'),
    historyList: query('#history-list'),
    eventLog: query('#event-log'),
    pickUBtn: query('#pick-u-btn'),
    pickVBtn: query('#pick-v-btn'),
  };

  if (!refs.app || !refs.forestSvg) return null;

  let dsu = new FestivalHubRollbackDsu(12, {
    strategy: 'rank',
    labels: buildLabels(12),
  });
  let activeTrace = null;
  let lastMergedEdge = null;
  let pickTarget = 'u';
  let events = [];

  const setStatus = (message, tone = 'info') => {
    if (!refs.statusBanner) return;
    refs.statusBanner.textContent = message;
    refs.statusBanner.className = `status-banner status-banner--${tone}`;
  };

  const pushEvent = (kind, message) => {
    events.unshift({ kind, message });
    if (events.length > 24) {
      events.length = 24;
    }
  };

  const populateNodeSelects = () => {
    const prevU = Number.parseInt(refs.nodeUSelect.value, 10);
    const prevV = Number.parseInt(refs.nodeVSelect.value, 10);
    refs.nodeUSelect.textContent = '';
    refs.nodeVSelect.textContent = '';

    for (let i = 0; i < dsu.n; i += 1) {
      const text = formatNodeName(i, dsu.labels);
      const optU = createEl('option', '', text);
      optU.value = String(i);
      const optV = createEl('option', '', text);
      optV.value = String(i);
      refs.nodeUSelect.appendChild(optU);
      refs.nodeVSelect.appendChild(optV);
    }

    refs.nodeUSelect.value = String(Number.isInteger(prevU) && prevU < dsu.n ? prevU : 0);
    refs.nodeVSelect.value = String(
      Number.isInteger(prevV) && prevV < dsu.n ? prevV : Math.min(1, dsu.n - 1)
    );
  };

  const syncStrategyButtons = () => {
    const isRank = dsu.strategy === 'rank';
    refs.strategyRankBtn.classList.toggle('is-active', isRank);
    refs.strategyRankBtn.setAttribute('aria-pressed', String(isRank));
    refs.strategySizeBtn.classList.toggle('is-active', !isRank);
    refs.strategySizeBtn.setAttribute('aria-pressed', String(!isRank));
  };

  const syncPickButtons = () => {
    if (!refs.pickUBtn || !refs.pickVBtn) return;
    const isU = pickTarget === 'u';
    refs.pickUBtn.classList.toggle('is-active', isU);
    refs.pickUBtn.setAttribute('aria-pressed', String(isU));
    refs.pickVBtn.classList.toggle('is-active', !isU);
    refs.pickVBtn.setAttribute('aria-pressed', String(!isU));
  };

  const renderKpis = (stats) => {
    refs.componentBadge.textContent = `${stats.components} / ${stats.n}`;
    refs.componentSub.textContent =
      stats.components === 1
        ? 'Fully synchronized festival dome'
        : `${stats.components} disjoint stage clusters`;
    refs.statHistory.textContent = String(stats.historyLength);
    refs.statCheckpoints.textContent = String(stats.checkpointCount);
    refs.statDepth.textContent = `${stats.maxDepth} / ${stats.heightBound}`;
    refs.statDepthSub.textContent =
      stats.maxDepth <= stats.heightBound
        ? `Bound ⌊log₂ ${stats.n}⌋ = ${stats.heightBound} verified`
        : 'Height bound exceeded';
    if (refs.statRedundant) {
      refs.statRedundant.textContent = `${stats.redundantUnions} redundant`;
    }

    const canUndo = stats.historyLength > 0;
    refs.undoLastBtn.disabled = !canUndo;
    const topCp = dsu.checkpoints[dsu.checkpoints.length - 1];
    refs.rollbackLatestBtn.disabled =
      dsu.checkpoints.length === 0 || (dsu.checkpoints.length === 1 && topCp.historyLength === stats.historyLength);
  };

  const renderForestSvg = () => {
    const svg = refs.forestSvg;
    svg.textContent = '';

    const forest = dsu.getForest();
    const containerWidth = refs.forestViewport?.clientWidth || 780;
    const layout = layoutForest(forest, Math.max(containerWidth - 16, 460));

    svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
    svg.setAttribute('width', String(layout.width));
    svg.setAttribute('height', String(layout.height));

    const defs = createSvgEl('defs');

    const makeArrowMarker = (id, color) => {
      const marker = createSvgEl('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '7',
        markerHeight: '7',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(createSvgEl('path', { d: 'M 0 1.5 L 10 5 L 0 8.5 z', fill: color }));
      return marker;
    };

    defs.appendChild(makeArrowMarker('dsu-arrow-default', '#38bdf8'));
    defs.appendChild(makeArrowMarker('dsu-arrow-trace', '#f59e0b'));
    defs.appendChild(makeArrowMarker('dsu-arrow-merged', '#ec4899'));
    svg.appendChild(defs);

    const traceSet = new Set(activeTrace ? activeTrace.path : []);
    const traceEdgeKeys = new Set();
    if (activeTrace) {
      for (let i = 0; i < activeTrace.path.length - 1; i += 1) {
        traceEdgeKeys.add(`${activeTrace.path[i]}->${activeTrace.path[i + 1]}`);
      }
    }

    const edgeGroup = createSvgEl('g', { class: 'dsu-edges' });
    const nodeRadius = 25;

    for (const edge of layout.edges) {
      const key = `${edge.childId}->${edge.parentId}`;
      const isTraced = traceEdgeKeys.has(key);
      const isMerged =
        lastMergedEdge &&
        lastMergedEdge.child === edge.childId &&
        lastMergedEdge.parent === edge.parentId;

      const dx = edge.toX - edge.fromX;
      const dy = edge.toY - edge.fromY;
      const dist = Math.hypot(dx, dy) || 1;
      const startX = edge.fromX + (dx / dist) * (nodeRadius + 2);
      const startY = edge.fromY + (dy / dist) * (nodeRadius + 2);
      const endX = edge.toX - (dx / dist) * (nodeRadius + 6);
      const endY = edge.toY - (dy / dist) * (nodeRadius + 6);

      const midX = (startX + endX) / 2;
      const curveOffset = Math.min(18, Math.abs(dx) * 0.08);
      const ctrlY = (startY + endY) / 2 - curveOffset;

      let linkClass = 'parent-link';
      let markerEnd = 'url(#dsu-arrow-default)';
      if (isTraced) {
        linkClass += ' parent-link--trace';
        markerEnd = 'url(#dsu-arrow-trace)';
      } else if (isMerged) {
        linkClass += ' parent-link--merged';
        markerEnd = 'url(#dsu-arrow-merged)';
      }

      const path = createSvgEl('path', {
        d: `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${midX.toFixed(1)} ${ctrlY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`,
        class: linkClass,
        'marker-end': markerEnd,
      });
      edgeGroup.appendChild(path);
    }
    svg.appendChild(edgeGroup);

    const selectedU = Number.parseInt(refs.nodeUSelect.value, 10);
    const selectedV = Number.parseInt(refs.nodeVSelect.value, 10);
    const nodeGroup = createSvgEl('g', { class: 'dsu-nodes' });

    for (const item of layout.nodes) {
      const { node, x, y } = item;
      const isTraced = traceSet.has(node.id);
      const isSelected = node.id === selectedU || node.id === selectedV;

      let gClass = 'forest-node';
      if (node.isRoot) gClass += ' is-root';
      if (isTraced) gClass += ' is-traced';
      if (isSelected) gClass += ' is-selected';

      const g = createSvgEl('g', {
        class: gClass,
        transform: `translate(${x.toFixed(1)}, ${y.toFixed(1)})`,
        role: 'button',
        tabindex: '0',
        'aria-label': `${node.label} node ${node.id}, ${node.isRoot ? 'root leader' : `parent ${node.parent}`}, rank ${node.rank}, size ${node.size}`,
      });

      if (node.isRoot) {
        g.appendChild(
          createSvgEl('circle', {
            r: String(nodeRadius + 6),
            class: 'node-leader-halo',
          })
        );
        const pill = createSvgEl('rect', {
          x: '-20',
          y: '-41',
          width: '40',
          height: '13',
          rx: '6.5',
          class: 'node-root-pill',
        });
        g.appendChild(pill);
        const rootText = createSvgEl('text', {
          x: '0',
          y: '-31.5',
          'text-anchor': 'middle',
          class: 'node-root-text',
        });
        rootText.textContent = 'ROOT';
        g.appendChild(rootText);
      }

      g.appendChild(
        createSvgEl('circle', {
          r: String(nodeRadius),
          class: 'node-circle',
        })
      );

      const idText = createSvgEl('text', {
        x: '0',
        y: '-3',
        'text-anchor': 'middle',
        class: 'node-id-text',
      });
      idText.textContent = String(node.id);
      g.appendChild(idText);

      const codeText = createSvgEl('text', {
        x: '0',
        y: '11',
        'text-anchor': 'middle',
        class: 'node-code-text',
      });
      codeText.textContent = node.label;
      g.appendChild(codeText);

      const metaText = createSvgEl('text', {
        x: '0',
        y: String(nodeRadius + 14),
        'text-anchor': 'middle',
        class: 'node-meta-text',
      });
      metaText.textContent = node.isRoot
        ? dsu.strategy === 'size'
          ? `S:${node.size} · R:${node.rank}`
          : `R:${node.rank} · S:${node.size}`
        : `p:${node.parent}`;
      g.appendChild(metaText);

      const handleSelect = () => {
        if (pickTarget === 'u') {
          refs.nodeUSelect.value = String(node.id);
        } else {
          refs.nodeVSelect.value = String(node.id);
        }
        activeTrace = dsu.findWithTrace(node.id);
        const hopLabel = activeTrace.steps === 1 ? '1 hop' : `${activeTrace.steps} hops`;
        setStatus(
          `Selected ${dsu.labels[node.id]} [${node.id}] for ${pickTarget.toUpperCase()} — root leader is ${dsu.labels[activeTrace.root]} [${activeTrace.root}] (${hopLabel}).`,
          'info'
        );
        render();
      };

      g.addEventListener('click', handleSelect);
      g.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleSelect();
        }
      });

      nodeGroup.appendChild(g);
    }

    svg.appendChild(nodeGroup);

    if (refs.forestLegendCount) {
      const noun = forest.length === 1 ? 'tree' : 'trees';
      refs.forestLegendCount.textContent = `${forest.length} ${noun} · click any node to trace find(x)`;
    }

    if (refs.traceReadout) {
      if (!activeTrace) {
        refs.traceReadout.textContent = 'No active trace — click a node or press Find Leader (u).';
      } else {
        const hops = activeTrace.steps === 1 ? '1 hop' : `${activeTrace.steps} hops`;
        const chain = activeTrace.path.map((id) => `${dsu.labels[id]} [${id}]`).join(' → ');
        refs.traceReadout.textContent = `find(${activeTrace.path[0]}): ${chain} (${hops}, no path compression)`;
      }
    }
  };

  const renderCheckpoints = () => {
    const container = refs.checkpointStack;
    container.textContent = '';

    if (dsu.checkpoints.length === 0) {
      container.appendChild(
        createEl(
          'div',
          'empty-state',
          'No snapshots saved yet. Merge a few stages or capture a baseline checkpoint first.'
        )
      );
      return;
    }

    const list = dsu.checkpoints.slice().reverse();
    for (let i = 0; i < list.length; i += 1) {
      const cp = list[i];
      const delta = dsu.history.length - cp.historyLength;
      const isHead = i === 0;
      const isCurrent = delta === 0;

      const card = createEl(
        'article',
        `checkpoint-card${isHead ? ' is-head' : ''}${isCurrent ? ' is-current' : ''}`
      );

      const header = createEl('div', 'checkpoint-card__head');
      const titleWrap = createEl('div', 'checkpoint-card__title-wrap');
      titleWrap.appendChild(createEl('span', 'checkpoint-id', `CP #${cp.id}`));
      titleWrap.appendChild(createEl('strong', 'checkpoint-label', cp.label));
      header.appendChild(titleWrap);

      if (isCurrent) {
        header.appendChild(createEl('span', 'checkpoint-badge is-active', 'CURRENT'));
      } else if (isHead) {
        header.appendChild(createEl('span', 'checkpoint-badge', 'TOP'));
      }
      card.appendChild(header);

      const meta = createEl('div', 'checkpoint-card__meta');
      meta.appendChild(createEl('span', '', `Step ${cp.historyLength}`));
      meta.appendChild(createEl('span', '', `${cp.components} comp`));
      meta.appendChild(
        createEl('span', 'checkpoint-delta', delta === 0 ? '0 merges ahead' : `+${delta} to revert`)
      );
      card.appendChild(meta);

      const actions = createEl('div', 'checkpoint-card__actions');
      const restoreBtn = createEl(
        'button',
        'btn btn-sm btn-restore',
        isCurrent ? 'At Snapshot' : `Rollback (${delta})`
      );
      restoreBtn.type = 'button';
      restoreBtn.disabled = isCurrent;
      restoreBtn.addEventListener('click', () => {
        const reverted = dsu.rollback(cp.historyLength);
        activeTrace = null;
        lastMergedEdge = null;
        const label = reverted === 1 ? '1 union' : `${reverted} unions`;
        pushEvent('rollback', `Rolled back ${label} to CP #${cp.id} "${cp.label}" (step ${cp.historyLength}).`);
        setStatus(
          `Restored CP #${cp.id} "${cp.label}" — reverted ${label}; ${dsu.getComponentCount()} components active.`,
          'warning'
        );
        render();
      });
      actions.appendChild(restoreBtn);
      card.appendChild(actions);

      container.appendChild(card);
    }
  };

  const renderArraysTable = () => {
    const tbody = refs.arrayTableBody;
    if (!tbody) return;
    tbody.textContent = '';

    for (let i = 0; i < dsu.n; i += 1) {
      const isRoot = dsu.parent[i] === i;
      const tr = createEl('tr', isRoot ? 'is-root-row' : '');
      tr.appendChild(createEl('td', 'mono', String(i)));
      tr.appendChild(createEl('td', 'mono code-cell', dsu.labels[i]));

      const parentTd = createEl('td', `mono${isRoot ? ' leader-val' : ''}`, isRoot ? `${i} (self)` : String(dsu.parent[i]));
      tr.appendChild(parentTd);
      tr.appendChild(createEl('td', 'mono', String(dsu.rank[i])));
      tr.appendChild(createEl('td', 'mono', String(dsu.size[i])));
      tr.appendChild(createEl('td', 'mono', String(dsu.getDepthOf(i))));
      tbody.appendChild(tr);
    }
  };

  const renderHistory = () => {
    const container = refs.historyList;
    if (!container) return;
    container.textContent = '';

    if (dsu.history.length === 0) {
      container.appendChild(
        createEl('div', 'empty-state', 'Undo stack is empty. Distinct unions push O(1) rollback frames here.')
      );
      return;
    }

    const frames = dsu.history.slice().reverse();
    for (const frame of frames) {
      const row = createEl('div', 'history-frame');
      const top = createEl('div', 'history-frame__top');
      top.appendChild(createEl('span', 'history-step', `#${frame.step}`));
      top.appendChild(
        createEl(
          'span',
          'history-op',
          `union(${frame.a}, ${frame.b}) → p[${frame.child}] = ${frame.parent}`
        )
      );
      row.appendChild(top);

      const detail = createEl(
        'div',
        'history-frame__detail',
        `prev p[${frame.child}]: ${frame.prevChildParent} · prev R[${frame.parent}]: ${frame.prevParentRank} (+${frame.rankDelta}) · prev S[${frame.parent}]: ${frame.prevParentSize} (+${frame.sizeDelta}) · comp ${frame.componentsBefore}→${frame.componentsAfter}`
      );
      row.appendChild(detail);
      container.appendChild(row);
    }
  };

  const renderEventLog = () => {
    const container = refs.eventLog;
    if (!container) return;
    container.textContent = '';

    if (events.length === 0) {
      container.appendChild(createEl('li', 'log-entry log-entry--info', 'Engine ready.'));
      return;
    }

    for (const entry of events) {
      container.appendChild(createEl('li', `log-entry log-entry--${entry.kind}`, entry.message));
    }
  };

  const render = () => {
    const stats = dsu.getStats();
    syncStrategyButtons();
    syncPickButtons();
    renderKpis(stats);
    renderForestSvg();
    renderCheckpoints();
    renderArraysTable();
    renderHistory();
    renderEventLog();
  };

  const loadDemoScenario = () => {
    const count = dsu.n;
    const strategy = dsu.strategy;
    dsu = new FestivalHubRollbackDsu(count, { strategy, labels: buildLabels(count) });
    events = [];
    activeTrace = null;
    lastMergedEdge = null;

    dsu.snapshot('Baseline Stages');
    if (count > 1) dsu.union(0, 1);
    if (count > 3) dsu.union(2, 3);
    if (count > 5) dsu.union(4, 5);
    dsu.snapshot('Stage Pairs');

    if (count > 3) dsu.union(0, 2);
    if (count > 6) dsu.union(6, 4);
    dsu.snapshot('Dome Audio Lock');

    if (count > 7) dsu.union(1, 7);
    if (count > 9) dsu.union(8, 9);
    if (count > 10) dsu.union(9, 10);

    pushEvent(
      'info',
      `Loaded demo: ${dsu.history.length} unions, ${dsu.checkpoints.length} checkpoints (${strategy} mode).`
    );
    setStatus(
      `Loaded Pulse Wave demo (${dsu.getComponentCount()} components, ${dsu.checkpoints.length} checkpoints ready for rollback).`,
      'success'
    );
    render();
  };

  /* ---- Wire Controls ---- */
  refs.unionBtn.addEventListener('click', () => {
    const u = Number.parseInt(refs.nodeUSelect.value, 10);
    const v = Number.parseInt(refs.nodeVSelect.value, 10);
    const merged = dsu.union(u, v);

    if (merged) {
      const frame = dsu.history[dsu.history.length - 1];
      lastMergedEdge = { child: frame.child, parent: frame.parent };
      activeTrace = dsu.findWithTrace(u);
      const msg = `Merged ${dsu.labels[u]} [${u}] & ${dsu.labels[v]} [${v}] → ${dsu.labels[frame.child]} attached under leader ${dsu.labels[frame.parent]} [${frame.parent}].`;
      pushEvent('union', msg);
      setStatus(`${msg} (${dsu.getComponentCount()} components left.)`, 'success');
    } else {
      lastMergedEdge = null;
      activeTrace = dsu.findWithTrace(u);
      const reason = u === v ? 'self-loop' : 'already in same component';
      const msg = `No-op union(${u}, ${v}): ${reason} (leader ${dsu.labels[activeTrace.root]} [${activeTrace.root}]). Undo stack unchanged.`;
      pushEvent('noop', msg);
      setStatus(msg, 'warning');
    }
    render();
  });

  refs.connectedBtn.addEventListener('click', () => {
    const u = Number.parseInt(refs.nodeUSelect.value, 10);
    const v = Number.parseInt(refs.nodeVSelect.value, 10);
    const same = dsu.connected(u, v);
    const rootU = dsu.findWithTrace(u);
    activeTrace = rootU;
    const msg = same
      ? `CONNECTED: ${dsu.labels[u]} [${u}] and ${dsu.labels[v]} [${v}] share leader ${dsu.labels[rootU.root]} [${rootU.root}].`
      : `DISJOINT: ${dsu.labels[u]} [${u}] and ${dsu.labels[v]} [${v}] belong to separate clusters.`;
    pushEvent('info', msg);
    setStatus(msg, same ? 'success' : 'info');
    render();
  });

  refs.findUBtn.addEventListener('click', () => {
    const u = Number.parseInt(refs.nodeUSelect.value, 10);
    activeTrace = dsu.findWithTrace(u);
    const hops = activeTrace.steps === 1 ? '1 hop' : `${activeTrace.steps} hops`;
    const msg = `find(${u}) → leader ${dsu.labels[activeTrace.root]} [${activeTrace.root}] via ${hops} (path intact, uncompressed).`;
    pushEvent('info', msg);
    setStatus(msg, 'info');
    render();
  });

  refs.snapshotBtn.addEventListener('click', () => {
    const customLabel = refs.checkpointLabelInput?.value || '';
    const token = dsu.snapshot(customLabel);
    const saved = dsu.checkpoints[dsu.checkpoints.length - 1];
    if (refs.checkpointLabelInput) {
      refs.checkpointLabelInput.value = '';
    }
    const msg = `Saved CP #${saved.id} "${saved.label}" at step ${token} (${saved.components} components).`;
    pushEvent('snapshot', msg);
    setStatus(msg, 'info');
    render();
  });

  refs.undoLastBtn.addEventListener('click', () => {
    const undone = dsu.undoLast();
    activeTrace = null;
    lastMergedEdge = null;
    if (!undone) {
      setStatus('Undo stack is already empty.', 'warning');
      return;
    }
    const msg = `Undid step #${undone.step}: union(${undone.a}, ${undone.b}) reversed in O(1); ${dsu.getComponentCount()} components active.`;
    pushEvent('rollback', msg);
    setStatus(msg, 'warning');
    render();
  });

  refs.rollbackLatestBtn.addEventListener('click', () => {
    if (dsu.checkpoints.length === 0) return;
    const prevTop = dsu.checkpoints[dsu.checkpoints.length - 1];
    const reverted = dsu.rollback();
    activeTrace = null;
    lastMergedEdge = null;
    const newTop = dsu.checkpoints[dsu.checkpoints.length - 1];
    const targetName = newTop ? `CP #${newTop.id} "${newTop.label}"` : `CP #${prevTop.id}`;
    const label = reverted === 1 ? '1 union' : `${reverted} unions`;
    const msg = `Rolled back ${label} to ${targetName} (${dsu.getComponentCount()} components active).`;
    pushEvent('rollback', msg);
    setStatus(msg, 'warning');
    render();
  });

  refs.demoBtn.addEventListener('click', loadDemoScenario);

  refs.resetBtn.addEventListener('click', () => {
    dsu.reset();
    activeTrace = null;
    lastMergedEdge = null;
    events = [];
    pushEvent('info', `Reset ${dsu.n} isolated stage nodes (${dsu.strategy} strategy).`);
    setStatus(`Reset complete — ${dsu.n} isolated singleton components.`, 'info');
    render();
  });

  refs.nodeCountSelect.addEventListener('change', () => {
    const nextN = Number.parseInt(refs.nodeCountSelect.value, 10);
    dsu = new FestivalHubRollbackDsu(nextN, {
      strategy: dsu.strategy,
      labels: buildLabels(nextN),
    });
    activeTrace = null;
    lastMergedEdge = null;
    events = [];
    populateNodeSelects();
    pushEvent('info', `Resized forest to ${nextN} nodes (${dsu.strategy} strategy).`);
    setStatus(`Initialized ${nextN} isolated nodes. Height bound ⌊log₂ ${nextN}⌋ = ${dsu.getHeightBound()}.`, 'info');
    render();
  });

  refs.strategyRankBtn.addEventListener('click', () => {
    if (dsu.strategy === 'rank') return;
    dsu.setStrategy('rank');
    activeTrace = null;
    lastMergedEdge = null;
    pushEvent('info', 'Switched heuristic to union-by-rank and reset forest.');
    setStatus('Strategy set to union-by-rank. Forest reset to isolated singletons.', 'info');
    render();
  });

  refs.strategySizeBtn.addEventListener('click', () => {
    if (dsu.strategy === 'size') return;
    dsu.setStrategy('size');
    activeTrace = null;
    lastMergedEdge = null;
    pushEvent('info', 'Switched heuristic to union-by-size and reset forest.');
    setStatus('Strategy set to union-by-size. Forest reset to isolated singletons.', 'info');
    render();
  });

  if (refs.pickUBtn && refs.pickVBtn) {
    refs.pickUBtn.addEventListener('click', () => {
      pickTarget = 'u';
      syncPickButtons();
    });
    refs.pickVBtn.addEventListener('click', () => {
      pickTarget = 'v';
      syncPickButtons();
    });
  }

  refs.nodeUSelect.addEventListener('change', () => renderForestSvg());
  refs.nodeVSelect.addEventListener('change', () => renderForestSvg());

  populateNodeSelects();
  pushEvent('info', `Initialized ${dsu.n} Pulse Wave stage nodes (union-by-rank, no path compression).`);
  render();

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => renderForestSvg());
  }

  return dsu;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountFestivalDsuUI());
  } else {
    mountFestivalDsuUI();
  }
}
