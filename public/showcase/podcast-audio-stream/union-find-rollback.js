/**
 * Podcast Audio Stream (Waveform) — Rollback Disjoint Set Union (DSU) Engine
 *
 * Implements an in-memory Disjoint Set Union (Union-Find) engine tailored for
 * live podcast audio stream routing clusters with:
 * - Union-by-rank (default) and union-by-size balancing heuristics
 * - Iterative find(x) WITHOUT path compression (keeping every union O(1)-reversible)
 * - O(log n) worst-case tree height and deterministic checkpoint rollback snapshots
 * - Connected-component tracking, ancestry path tracing, and undo history inspection
 *
 * Safe to import as a pure ES module in Node.js (`node:test`) as well as in the browser.
 */

export const PODCAST_STREAM_NODES = Object.freeze([
  Object.freeze({ code: 'HST-1', name: 'Host Mic Bus' }),
  Object.freeze({ code: 'COH-1', name: 'Co-Host Feed' }),
  Object.freeze({ code: 'GST-1', name: 'Guest Bridge' }),
  Object.freeze({ code: 'MST-B', name: 'Master Mix Bus' }),
  Object.freeze({ code: 'CDN-E', name: 'CDN Relay East' }),
  Object.freeze({ code: 'CDN-W', name: 'CDN Relay West' }),
  Object.freeze({ code: 'EDG-1', name: 'Listener Edge 1' }),
  Object.freeze({ code: 'HLS-P', name: 'HLS Packager' }),
  Object.freeze({ code: 'AD-PD', name: 'Dynamic Ad Pod' }),
  Object.freeze({ code: 'TRN-L', name: 'Live Transcript' }),
  Object.freeze({ code: 'CHP-I', name: 'Chapter Index' }),
  Object.freeze({ code: 'LIM-N', name: 'Loudness Limiter' }),
  Object.freeze({ code: 'SPX-M', name: 'Spatial Mixer' }),
  Object.freeze({ code: 'ARC-V', name: 'Archive Vault' }),
  Object.freeze({ code: 'MOB-S', name: 'Mobile Stream' }),
  Object.freeze({ code: 'RSS-G', name: 'RSS Gateway' }),
]);

const VALID_STRATEGIES = new Set(['rank', 'size']);
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * In-memory Disjoint Set Union (Union-Find) supporting union-by-rank/size
 * and exact O(1)-per-merge / O(log n) height-bounded rollback snapshots.
 *
 * Path compression is intentionally omitted so each merge pushes a single
 * fixed-size undo frame onto the history stack without losing prior parent pointers.
 */
export class PodcastAudioStreamRollbackDsu {
  /**
   * @param {number} [n=12] Number of isolated stream nodes indexed `0 .. n - 1`.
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
      : Array.from({ length: n }, (_, i) => `Stream ${i}`);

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
   * Validates that `x` is an integer index in `[0, n - 1]`.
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
   * Resets all nodes into isolated singleton components and clears history and checkpoints.
   * @returns {number}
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
   * Finds the root leader of element `x` iteratively without path compression.
   * Worst-case time complexity: O(log n).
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
   * Returns whether nodes `a` and `b` share the same root leader.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing `a` and `b` using union-by-rank (default)
   * or union-by-size. Self-loops and already-connected pairs are strict no-ops
   * that do not modify the undo history stack.
   *
   * @param {number} a
   * @param {number} b
   * @returns {boolean} `true` if two distinct components merged, `false` otherwise.
   */
  union(a, b) {
    this._assertNode(a);
    this._assertNode(b);

    let rootA = this.find(a);
    let rootB = this.find(b);
    if (rootA === rootB) {
      this._redundantUnions += 1;
      return false;
    }

    const useSize = this.strategy === 'size';
    const shouldSwap = useSize
      ? this.size[rootA] < this.size[rootB]
      : this.rank[rootA] < this.rank[rootB];

    if (shouldSwap) {
      const tmp = rootA;
      rootA = rootB;
      rootB = tmp;
    }

    const prevParentRank = this.rank[rootA];
    const prevParentSize = this.size[rootA];
    const childRank = this.rank[rootB];
    const childSize = this.size[rootB];

    this.parent[rootB] = rootA;
    this.size[rootA] = prevParentSize + childSize;

    let rankIncremented = false;
    if (useSize) {
      const candidateHeight = childRank + 1;
      if (candidateHeight > prevParentRank) {
        this.rank[rootA] = candidateHeight;
        rankIncremented = true;
      }
    } else if (prevParentRank === childRank) {
      this.rank[rootA] = prevParentRank + 1;
      rankIncremented = true;
    }

    this.history.push({
      step: this.history.length + 1,
      a,
      b,
      parent: rootA,
      child: rootB,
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
   * Captures a rollback checkpoint at the current history depth.
   * Returns the integer `historyLength` token accepted directly by `rollback(checkpoint)`.
   *
   * @param {string} [label] Optional label displayed on checkpoint stack cards.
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
   * Reverts all merges executed after `checkpoint`.
   * - If `checkpoint` is omitted (`undefined`), pops the top checkpoint (LIFO) or reverts
   *   to `0` when no checkpoints exist.
   * - If `checkpoint` is a non-negative integer (or an object exposing `historyLength`),
   *   reverts to that target and trims only checkpoints strictly above `target`, keeping
   *   checkpoints at `<= target` reusable for repeated rollbacks.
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
      const frame = this.history.pop();
      this.parent[frame.child] = frame.child;
      this.rank[frame.parent] = frame.prevParentRank;
      this.size[frame.parent] = frame.prevParentSize;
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
   * Undoes exactly one merge operation in O(1).
   * Returns a shallow copy of the undone frame, or `null` if history is empty.
   * @returns {object | null}
   */
  stepBack() {
    if (this.history.length === 0) return null;

    const frame = this.history.pop();
    this.parent[frame.child] = frame.child;
    this.rank[frame.parent] = frame.prevParentRank;
    this.size[frame.parent] = frame.prevParentSize;
    this.components += 1;
    this._rollbackCount += 1;

    while (
      this.checkpoints.length > 0 &&
      this.checkpoints[this.checkpoints.length - 1].historyLength > this.history.length
    ) {
      this.checkpoints.pop();
    }

    return { ...frame };
  }

  /**
   * Returns the current count of disjoint connected components.
   * @returns {number}
   */
  getComponentCount() {
    return this.components;
  }

  /**
   * Returns the element count of the component containing `x`.
   * @param {number} x
   * @returns {number}
   */
  getComponentSize(x) {
    return this.size[this.find(x)];
  }

  /**
   * Returns the stored rank (subtree height upper bound) of node `x`.
   * @param {number} x
   * @returns {number}
   */
  getRank(x) {
    this._assertNode(x);
    return this.rank[x];
  }

  /**
   * Returns the parent pointer of node `x` (`x` itself when `x` is a root leader).
   * @param {number} x
   * @returns {number}
   */
  getParent(x) {
    this._assertNode(x);
    return this.parent[x];
  }

  /**
   * Returns the full parent-pointer chain from `x` to its root leader: `[x, ..., root]`.
   * @param {number} x
   * @returns {number[]}
   */
  getPathToRoot(x) {
    this._assertNode(x);
    const path = [x];
    let current = x;
    while (this.parent[current] !== current) {
      current = this.parent[current];
      path.push(current);
    }
    return path;
  }

  /**
   * Returns the hop depth from node `x` to its root leader.
   * @param {number} x
   * @returns {number}
   */
  getDepth(x) {
    return this.getPathToRoot(x).length - 1;
  }

  /**
   * Returns the maximum tree depth across all components in the forest.
   * @returns {number}
   */
  getMaxDepth() {
    let maxDepth = 0;
    for (let i = 0; i < this.n; i += 1) {
      const depth = this.getDepth(i);
      if (depth > maxDepth) maxDepth = depth;
    }
    return maxDepth;
  }

  /**
   * Returns the theoretical height upper bound `floor(log2(n))` guaranteed by
   * union-by-rank and union-by-size.
   * @returns {number}
   */
  getHeightBound() {
    return this.n <= 1 ? 0 : Math.floor(Math.log2(this.n));
  }

  /**
   * Returns a defensive copy of the parent array.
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
   * Returns a defensive copy of the size array.
   * @returns {number[]}
   */
  getSizeArray() {
    return this.size.slice();
  }

  /**
   * Returns grouped component summaries sorted by root leader index.
   * @returns {Array<{ root: number, rank: number, size: number, members: number[] }>}
   */
  getComponents() {
    const groups = new Map();
    for (let i = 0; i < this.n; i += 1) {
      const root = this.find(i);
      if (!groups.has(root)) {
        groups.set(root, {
          root,
          rank: this.rank[root],
          size: this.size[root],
          members: [],
        });
      }
      groups.get(root).members.push(i);
    }
    return Array.from(groups.values()).sort((a, b) => a.root - b.root);
  }

  /**
   * Returns defensive copies of all active merge undo frames.
   * @returns {Array<object>}
   */
  getHistory() {
    return this.history.map((frame) => ({ ...frame }));
  }

  /**
   * Returns defensive copies of all active checkpoints (oldest to newest).
   * @returns {Array<object>}
   */
  getCheckpoints() {
    return this.checkpoints.map((cp) => ({ ...cp }));
  }

  /**
   * Returns summary telemetry metrics for the DSU state.
   */
  getStats() {
    return {
      n: this.n,
      strategy: this.strategy,
      components: this.components,
      merges: this.history.length,
      redundantUnions: this._redundantUnions,
      rollbackCount: this._rollbackCount,
      maxDepth: this.getMaxDepth(),
      heightBound: this.getHeightBound(),
      checkpointCount: this.checkpoints.length,
    };
  }

  /**
   * Exports a defensive snapshot object suitable for assertions and diffing.
   */
  exportState() {
    return {
      parent: this.getParentArray(),
      rank: this.getRankArray(),
      size: this.getSizeArray(),
      components: this.components,
      historyLength: this.history.length,
      maxDepth: this.getMaxDepth(),
      strategy: this.strategy,
    };
  }
}

/**
 * Computes non-overlapping 2D tree layout coordinates for every node in the DSU forest.
 * Each component subtree claims horizontal width proportional to its leaf count.
 *
 * @param {PodcastAudioStreamRollbackDsu} dsu
 * @returns {{ width: number, height: number, nodes: Array<object>, edges: Array<object> }}
 */
export function computeForestLayout(dsu) {
  const n = dsu.n;
  if (n === 0) {
    return { width: 480, height: 220, nodes: [], edges: [] };
  }

  const children = Array.from({ length: n }, () => []);
  const roots = [];

  for (let i = 0; i < n; i += 1) {
    const p = dsu.parent[i];
    if (p === i) {
      roots.push(i);
    } else {
      children[p].push(i);
    }
  }

  const subtreeWidth = new Array(n).fill(1);
  const measure = (node) => {
    const kids = children[node];
    if (kids.length === 0) {
      subtreeWidth[node] = 1;
      return 1;
    }
    let total = 0;
    for (const kid of kids) {
      total += measure(kid);
    }
    subtreeWidth[node] = total;
    return total;
  };

  for (const root of roots) {
    measure(root);
  }

  const leafSpacing = 84;
  const groupGap = 24;
  const levelSpacing = 104;
  const padX = 48;
  const padTop = 64;
  const padBottom = 64;

  const positions = new Array(n);
  let maxDepth = 0;
  let cursorX = padX;

  const place = (node, depth, startX) => {
    if (depth > maxDepth) maxDepth = depth;
    const spanPx = subtreeWidth[node] * leafSpacing;
    const centerX = startX + spanPx / 2;
    const centerY = padTop + depth * levelSpacing;
    positions[node] = { x: centerX, y: centerY, depth };

    let childX = startX;
    for (const kid of children[node]) {
      place(kid, depth + 1, childX);
      childX += subtreeWidth[kid] * leafSpacing;
    }
  };

  for (let i = 0; i < roots.length; i += 1) {
    const root = roots[i];
    place(root, 0, cursorX);
    cursorX += subtreeWidth[root] * leafSpacing;
    if (i < roots.length - 1) cursorX += groupGap;
  }

  const contentWidth = cursorX + padX;
  const width = Math.max(760, contentWidth);
  const shiftX = (width - contentWidth) / 2;
  const height = Math.max(250, padTop + maxDepth * levelSpacing + padBottom);

  const nodes = [];
  const edges = [];

  for (let i = 0; i < n; i += 1) {
    const pos = positions[i];
    const isRoot = dsu.parent[i] === i;
    nodes.push({
      id: i,
      x: pos.x + shiftX,
      y: pos.y,
      depth: pos.depth,
      isRoot,
      parent: dsu.parent[i],
      rank: dsu.rank[i],
      size: dsu.size[i],
      root: dsu.find(i),
    });

    if (!isRoot) {
      const parentPos = positions[dsu.parent[i]];
      edges.push({
        child: i,
        parent: dsu.parent[i],
        x1: pos.x + shiftX,
        y1: pos.y,
        x2: parentPos.x + shiftX,
        y2: parentPos.y,
      });
    }
  }

  return { width, height, nodes, edges };
}

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function createDomElement(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function formatNodeTag(id) {
  const meta = PODCAST_STREAM_NODES[id];
  return meta ? `${id} · ${meta.code}` : `Node ${id}`;
}

function formatNodeFull(id) {
  const meta = PODCAST_STREAM_NODES[id];
  return meta ? `${id} · ${meta.code} (${meta.name})` : `Stream ${id}`;
}

/**
 * Boots the interactive browser visualizer for Podcast Audio Stream Rollback DSU.
 * Uses exclusively `textContent` and DOM element builders (no unsafe HTML injection).
 */
export function initPodcastDsuApp() {
  const svg = document.getElementById('forest-svg');
  if (!svg) return null;

  const els = {
    strategyPill: document.getElementById('strategy-pill'),
    compCount: document.getElementById('comp-count'),
    statNodes: document.getElementById('stat-nodes'),
    statComponents: document.getElementById('stat-components'),
    statMerges: document.getElementById('stat-merges'),
    statMaxDepth: document.getElementById('stat-max-depth'),
    statHeightBound: document.getElementById('stat-height-bound'),
    statHistoryLen: document.getElementById('stat-history-len'),
    statCheckpointCount: document.getElementById('stat-checkpoint-count'),
    nodeU: document.getElementById('node-u'),
    nodeV: document.getElementById('node-v'),
    strategySelect: document.getElementById('strategy-select'),
    streamSizeSelect: document.getElementById('stream-size-select'),
    checkpointLabel: document.getElementById('checkpoint-label'),
    btnUnion: document.getElementById('btn-union'),
    btnFind: document.getElementById('btn-find'),
    btnConnected: document.getElementById('btn-connected'),
    btnDemo: document.getElementById('btn-demo'),
    btnStress: document.getElementById('btn-stress'),
    btnSnap: document.getElementById('btn-snap'),
    btnRollback: document.getElementById('btn-rollback'),
    btnStepBack: document.getElementById('btn-step-back'),
    btnReset: document.getElementById('btn-reset'),
    statusBanner: document.getElementById('status-banner'),
    activePathLabel: document.getElementById('active-path-label'),
    componentsList: document.getElementById('components-list'),
    checkpointsStack: document.getElementById('checkpoints-stack'),
    historyList: document.getElementById('history-list'),
    arrayInspectorBody: document.getElementById('array-inspector-body'),
  };

  let dsu = buildDsu(
    Number.parseInt(els.streamSizeSelect.value, 10) || 12,
    els.strategySelect.value === 'size' ? 'size' : 'rank'
  );
  let activePathNodes = new Set();
  let activePathEdges = new Set();
  let nextClickTarget = 'u';

  function buildDsu(n, strategy) {
    const labels = Array.from({ length: n }, (_, i) => {
      const meta = PODCAST_STREAM_NODES[i];
      return meta ? meta.code : `S-${i}`;
    });
    return new PodcastAudioStreamRollbackDsu(n, { strategy, labels });
  }

  function populateNodeSelectors() {
    const prevU = Number.parseInt(els.nodeU.value, 10);
    const prevV = Number.parseInt(els.nodeV.value, 10);

    els.nodeU.replaceChildren();
    els.nodeV.replaceChildren();

    for (let i = 0; i < dsu.n; i += 1) {
      const label = formatNodeFull(i);
      const optU = createDomElement('option', '', label);
      optU.value = String(i);
      els.nodeU.appendChild(optU);

      const optV = createDomElement('option', '', label);
      optV.value = String(i);
      els.nodeV.appendChild(optV);
    }

    els.nodeU.value = String(Number.isInteger(prevU) && prevU >= 0 && prevU < dsu.n ? prevU : 0);
    const fallbackV = dsu.n > 1 ? 1 : 0;
    els.nodeV.value = String(
      Number.isInteger(prevV) && prevV >= 0 && prevV < dsu.n ? prevV : fallbackV
    );
  }

  function setStatus(message, tone = 'info') {
    els.statusBanner.textContent = message;
    els.statusBanner.className = `status-banner status-banner--${tone}`;
  }

  function clearActivePath() {
    activePathNodes = new Set();
    activePathEdges = new Set();
    els.activePathLabel.textContent =
      'Click any node to select u / v and trace its parent-pointer link chain up to the root leader.';
  }

  function highlightPathFor(nodes) {
    activePathNodes = new Set();
    activePathEdges = new Set();
    const summaries = [];

    for (const nodeId of nodes) {
      const path = dsu.getPathToRoot(nodeId);
      for (let i = 0; i < path.length; i += 1) {
        activePathNodes.add(path[i]);
        if (i < path.length - 1) {
          activePathEdges.add(`${path[i]}->${path[i + 1]}`);
        }
      }
      const formatted = path.map((id) => formatNodeTag(id)).join(' → ');
      summaries.push(`find(${nodeId}): ${formatted} (${path.length - 1} hop${path.length - 1 === 1 ? '' : 's'})`);
    }

    els.activePathLabel.textContent = summaries.join('   |   ');
  }

  function getSelectedPair() {
    const u = Number.parseInt(els.nodeU.value, 10);
    const v = Number.parseInt(els.nodeV.value, 10);
    return { u, v };
  }

  function renderTelemetry() {
    const stats = dsu.getStats();
    const strategyLabel = stats.strategy === 'size' ? 'Union by Size' : 'Union by Rank';
    els.strategyPill.textContent = strategyLabel;
    els.compCount.textContent = String(stats.components);
    els.statNodes.textContent = String(stats.n);
    els.statComponents.textContent = String(stats.components);
    els.statMerges.textContent = String(stats.merges);
    els.statMaxDepth.textContent = String(stats.maxDepth);
    els.statHeightBound.textContent = `≤ ${stats.heightBound}`;
    els.statHistoryLen.textContent = String(stats.merges);
    els.statCheckpointCount.textContent = String(stats.checkpointCount);

    els.btnRollback.disabled = stats.merges === 0 && stats.checkpointCount === 0;
    els.btnStepBack.disabled = stats.merges === 0;
  }

  function renderForestSvg() {
    const layout = computeForestLayout(dsu);
    svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
    svg.replaceChildren();

    const defs = createSvgElement('defs');

    const defaultMarker = createSvgElement('marker', {
      id: 'arrow-pointer',
      viewBox: '0 0 10 10',
      refX: '9',
      refY: '5',
      markerWidth: '7',
      markerHeight: '7',
      orient: 'auto-start-reverse',
    });
    defaultMarker.appendChild(createSvgElement('path', { d: 'M 0 1 L 10 5 L 0 9 z', class: 'arrow-head' }));
    defs.appendChild(defaultMarker);

    const activeMarker = createSvgElement('marker', {
      id: 'arrow-active',
      viewBox: '0 0 10 10',
      refX: '9',
      refY: '5',
      markerWidth: '8',
      markerHeight: '8',
      orient: 'auto-start-reverse',
    });
    activeMarker.appendChild(
      createSvgElement('path', { d: 'M 0 1 L 10 5 L 0 9 z', class: 'arrow-head arrow-head--active' })
    );
    defs.appendChild(activeMarker);

    svg.appendChild(defs);

    const edgesLayer = createSvgElement('g', { class: 'forest-edges' });
    const nodesLayer = createSvgElement('g', { class: 'forest-nodes' });
    const nodeRadius = 26;

    for (const edge of layout.edges) {
      const dx = edge.x2 - edge.x1;
      const dy = edge.y2 - edge.y1;
      const dist = Math.hypot(dx, dy) || 1;
      const startX = edge.x1 + (dx / dist) * (nodeRadius + 2);
      const startY = edge.y1 + (dy / dist) * (nodeRadius + 2);
      const endX = edge.x2 - (dx / dist) * (nodeRadius + 8);
      const endY = edge.y2 - (dy / dist) * (nodeRadius + 8);

      const midX = (startX + endX) / 2;
      const midY = (startY + endY) / 2 - Math.min(18, Math.abs(dx) * 0.12);
      const isHighlighted = activePathEdges.has(`${edge.child}->${edge.parent}`);

      const pathEl = createSvgElement('path', {
        d: `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`,
        class: isHighlighted ? 'edge edge--pointer edge--active' : 'edge edge--pointer',
        'marker-end': isHighlighted ? 'url(#arrow-active)' : 'url(#arrow-pointer)',
      });
      edgesLayer.appendChild(pathEl);
    }

    const { u, v } = getSelectedPair();

    for (const node of layout.nodes) {
      const classes = ['tree-node'];
      classes.push(node.isRoot ? 'tree-node--root' : 'tree-node--member');
      if (node.id === u) classes.push('tree-node--sel-u');
      if (node.id === v) classes.push('tree-node--sel-v');
      if (activePathNodes.has(node.id)) classes.push('tree-node--active');

      const group = createSvgElement('g', {
        class: classes.join(' '),
        transform: `translate(${node.x.toFixed(1)}, ${node.y.toFixed(1)})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `${formatNodeFull(node.id)}, ${node.isRoot ? 'root leader' : `parent ${node.parent}`}, rank ${node.rank}, size ${node.size}`,
      });

      if (node.isRoot) {
        group.appendChild(
          createSvgElement('circle', {
            r: nodeRadius + 6,
            class: 'node-halo',
          })
        );
      }

      group.appendChild(
        createSvgElement('circle', {
          r: nodeRadius,
          class: 'node-circle',
        })
      );

      const meta = PODCAST_STREAM_NODES[node.id];
      const codeText = createSvgElement('text', {
        y: '-3',
        class: 'node-code',
      });
      codeText.textContent = meta ? meta.code : `S${node.id}`;
      group.appendChild(codeText);

      const metaText = createSvgElement('text', {
        y: '12',
        class: 'node-sub',
      });
      metaText.textContent = `#${node.id} · r${node.rank}`;
      group.appendChild(metaText);

      if (node.isRoot) {
        const badgeRect = createSvgElement('rect', {
          x: -24,
          y: -nodeRadius - 17,
          width: 48,
          height: 15,
          rx: 7.5,
          class: 'leader-chip',
        });
        const badgeText = createSvgElement('text', {
          y: -nodeRadius - 6.5,
          class: 'leader-chip-text',
        });
        badgeText.textContent = `SZ ${node.size}`;
        group.appendChild(badgeRect);
        group.appendChild(badgeText);
      }

      if (node.id === u || node.id === v) {
        const markerLabel = node.id === u && node.id === v ? 'u,v' : node.id === u ? 'u' : 'v';
        const selPill = createSvgElement('rect', {
          x: -14,
          y: nodeRadius + 4,
          width: 28,
          height: 15,
          rx: 7.5,
          class: node.id === u ? 'selector-chip selector-chip--u' : 'selector-chip selector-chip--v',
        });
        const selText = createSvgElement('text', {
          y: nodeRadius + 14.5,
          class: 'selector-chip-text',
        });
        selText.textContent = markerLabel;
        group.appendChild(selPill);
        group.appendChild(selText);
      }

      const handleNodeSelect = (event) => {
        if (event.shiftKey) {
          els.nodeV.value = String(node.id);
          nextClickTarget = 'u';
        } else if (nextClickTarget === 'u') {
          els.nodeU.value = String(node.id);
          nextClickTarget = 'v';
        } else {
          els.nodeV.value = String(node.id);
          nextClickTarget = 'u';
        }
        highlightPathFor([node.id]);
        setStatus(
          `Selected ${formatNodeFull(node.id)} — root leader ${formatNodeTag(node.root)}, depth ${node.depth}.`,
          'info'
        );
        renderAll();
      };

      group.addEventListener('click', handleNodeSelect);
      group.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleNodeSelect(event);
        }
      });

      nodesLayer.appendChild(group);
    }

    svg.appendChild(edgesLayer);
    svg.appendChild(nodesLayer);
  }

  function renderComponentsList() {
    const groups = dsu.getComponents();
    els.componentsList.replaceChildren();

    for (const group of groups) {
      const card = createDomElement('div', 'component-pill');
      const head = createDomElement('div', 'component-pill__head');
      head.appendChild(
        createDomElement('span', 'component-pill__root', `Leader ${formatNodeTag(group.root)}`)
      );
      head.appendChild(
        createDomElement(
          'span',
          'component-pill__meta',
          `size ${group.size} · rank ${group.rank}`
        )
      );
      card.appendChild(head);

      const membersText = group.members.map((m) => formatNodeTag(m)).join(', ');
      card.appendChild(createDomElement('p', 'component-pill__members', membersText));
      els.componentsList.appendChild(card);
    }
  }

  function renderCheckpointStack() {
    const checkpoints = dsu.getCheckpoints();
    els.checkpointsStack.replaceChildren();

    if (checkpoints.length === 0) {
      els.checkpointsStack.appendChild(
        createDomElement(
          'p',
          'empty-state',
          'No checkpoints saved yet. Click Snapshot to capture a rollback restore point.'
        )
      );
      return;
    }

    // Show newest checkpoint at the top of the stack (LIFO visual order)
    for (let i = checkpoints.length - 1; i >= 0; i -= 1) {
      const cp = checkpoints[i];
      const isTop = i === checkpoints.length - 1;
      const card = createDomElement(
        'article',
        isTop ? 'checkpoint-card checkpoint-card--top' : 'checkpoint-card'
      );

      const header = createDomElement('div', 'checkpoint-card__head');
      const titleWrap = createDomElement('div', 'checkpoint-card__titles');
      titleWrap.appendChild(
        createDomElement('span', 'checkpoint-card__seq', `#${cp.id}${isTop ? ' · TOP' : ''}`)
      );
      titleWrap.appendChild(createDomElement('strong', 'checkpoint-card__label', cp.label));
      header.appendChild(titleWrap);

      const restoreBtn = createDomElement('button', 'btn btn--mini btn--amber', 'Restore');
      restoreBtn.type = 'button';
      restoreBtn.addEventListener('click', () => {
        const before = dsu.history.length;
        const comps = dsu.rollback(cp.historyLength);
        const undone = before - dsu.history.length;
        clearActivePath();
        setStatus(
          `Rolled back to "${cp.label}" (frame ${cp.historyLength}) — undid ${undone} merge${undone === 1 ? '' : 's'}, ${comps} components active.`,
          'amber'
        );
        renderAll();
      });
      header.appendChild(restoreBtn);

      card.appendChild(header);

      const meta = createDomElement('div', 'checkpoint-card__meta');
      meta.appendChild(createDomElement('span', '', `Frame: ${cp.historyLength}`));
      meta.appendChild(createDomElement('span', '', `Components: ${cp.components}`));
      meta.appendChild(createDomElement('span', '', `Max Depth: ${cp.maxDepth}`));
      card.appendChild(meta);

      els.checkpointsStack.appendChild(card);
    }
  }

  function renderHistoryList() {
    const history = dsu.getHistory();
    els.historyList.replaceChildren();

    if (history.length === 0) {
      els.historyList.appendChild(
        createDomElement(
          'p',
          'empty-state',
          'Undo stack is empty. Every non-redundant union pushes one O(1) rollback frame.'
        )
      );
      return;
    }

    for (let i = history.length - 1; i >= 0; i -= 1) {
      const frame = history[i];
      const item = createDomElement('div', 'history-item');
      const top = createDomElement('div', 'history-item__top');
      top.appendChild(
        createDomElement(
          'strong',
          'history-item__op',
          `#${frame.step}  union(${frame.a}, ${frame.b})`
        )
      );
      top.appendChild(
        createDomElement(
          'span',
          'history-item__comp',
          `${frame.componentsAfter} comp`
        )
      );
      item.appendChild(top);

      const detail =
        `parent[${frame.child}] ← ${frame.parent}` +
        ` · prevRank=${frame.prevParentRank}${frame.rankIncremented ? ' (+1)' : ''}` +
        ` · prevSize=${frame.prevParentSize}→${frame.prevParentSize + frame.childSize}`;
      item.appendChild(createDomElement('p', 'history-item__detail', detail));
      els.historyList.appendChild(item);
    }
  }

  function renderArrayInspector() {
    els.arrayInspectorBody.replaceChildren();
    for (let i = 0; i < dsu.n; i += 1) {
      const isRoot = dsu.parent[i] === i;
      const row = createDomElement('tr', isRoot ? 'row--root' : '');
      row.appendChild(createDomElement('td', '', formatNodeTag(i)));
      row.appendChild(createDomElement('td', '', String(dsu.parent[i])));
      row.appendChild(createDomElement('td', '', String(dsu.rank[i])));
      row.appendChild(createDomElement('td', '', String(dsu.size[i])));
      row.appendChild(createDomElement('td', '', isRoot ? 'Root Leader' : `Depth ${dsu.getDepth(i)}`));
      els.arrayInspectorBody.appendChild(row);
    }
  }

  function renderAll() {
    renderTelemetry();
    renderForestSvg();
    renderComponentsList();
    renderCheckpointStack();
    renderHistoryList();
    renderArrayInspector();
  }

  function loadDemoTopology() {
    const n = dsu.n;
    dsu.reset();
    clearActivePath();

    dsu.snapshot('Studio Clean Baseline');
    if (n >= 4) {
      dsu.union(0, 1);
      dsu.union(2, 3);
    }
    if (n >= 6) {
      dsu.union(4, 5);
    }
    dsu.snapshot('Pre-Broadcast Patch');
    if (n >= 4) {
      dsu.union(0, 2);
    }
    if (n >= 8) {
      dsu.union(6, 7);
      dsu.union(4, 6);
    }
    if (n >= 10) {
      dsu.union(8, 9);
    }

    setStatus(
      `Loaded demo podcast routing topology (${dsu.history.length} merges, ${dsu.checkpoints.length} checkpoints, ${dsu.getComponentCount()} active clusters).`,
      'success'
    );
    renderAll();
  }

  function buildWorstCaseHeightTree() {
    const n = dsu.n;
    dsu.reset();
    clearActivePath();
    dsu.snapshot('Before Worst-Case Merge');

    // Bottom-up pairwise merges guarantee maximum possible height floor(log2(n))
    for (let step = 1; step < n; step *= 2) {
      for (let i = 0; i + step < n; i += step * 2) {
        dsu.union(i, i + step);
      }
    }

    const deepestNode = n > 0 ? n - 1 : 0;
    if (n > 0) highlightPathFor([deepestNode]);

    setStatus(
      `Built worst-case balanced tree: maxDepth = ${dsu.getMaxDepth()} (theoretical O(log n) bound ≤ ${dsu.getHeightBound()}).`,
      'info'
    );
    renderAll();
  }

  // Event bindings
  els.btnUnion.addEventListener('click', () => {
    const { u, v } = getSelectedPair();
    const merged = dsu.union(u, v);
    if (merged) {
      highlightPathFor([u, v]);
      setStatus(
        `Merged ${formatNodeTag(u)} and ${formatNodeTag(v)} — leader ${formatNodeTag(dsu.find(u))}, ${dsu.getComponentCount()} component${dsu.getComponentCount() === 1 ? '' : 's'} remaining.`,
        'success'
      );
    } else {
      highlightPathFor([u]);
      const reason = u === v ? 'self-loop' : `already share leader ${formatNodeTag(dsu.find(u))}`;
      setStatus(
        `No-op union(${u}, ${v}): ${reason}. Undo stack unchanged (${dsu.history.length} frames).`,
        'info'
      );
    }
    renderAll();
  });

  els.btnFind.addEventListener('click', () => {
    const { u } = getSelectedPair();
    const root = dsu.find(u);
    const path = dsu.getPathToRoot(u);
    highlightPathFor([u]);
    setStatus(
      `find(${u}) → root leader ${formatNodeTag(root)} in ${path.length - 1} hop${path.length - 1 === 1 ? '' : 's'} (no path compression applied).`,
      'info'
    );
    renderAll();
  });

  els.btnConnected.addEventListener('click', () => {
    const { u, v } = getSelectedPair();
    const same = dsu.connected(u, v);
    highlightPathFor([u, v]);
    setStatus(
      same
        ? `connected(${u}, ${v}) = true — both route to leader ${formatNodeTag(dsu.find(u))}.`
        : `connected(${u}, ${v}) = false — leaders ${formatNodeTag(dsu.find(u))} and ${formatNodeTag(dsu.find(v))} are disjoint.`,
      same ? 'success' : 'amber'
    );
    renderAll();
  });

  els.btnSnap.addEventListener('click', () => {
    const rawLabel = els.checkpointLabel.value.trim();
    const target = dsu.snapshot(rawLabel || undefined);
    const latest = dsu.checkpoints[dsu.checkpoints.length - 1];
    els.checkpointLabel.value = '';
    setStatus(
      `Saved checkpoint "${latest.label}" at undo frame ${target} (${latest.components} components).`,
      'amber'
    );
    renderAll();
  });

  els.btnRollback.addEventListener('click', () => {
    const hadCheckpoints = dsu.checkpoints.length > 0;
    const poppedLabel = hadCheckpoints
      ? dsu.checkpoints[dsu.checkpoints.length - 1].label
      : 'initial singleton state (frame 0)';
    const before = dsu.history.length;
    const comps = dsu.rollback();
    const undone = before - dsu.history.length;
    clearActivePath();
    setStatus(
      `Rolled back to ${poppedLabel} — undid ${undone} merge${undone === 1 ? '' : 's'}, ${comps} components active.`,
      'amber'
    );
    renderAll();
  });

  els.btnStepBack.addEventListener('click', () => {
    const undone = dsu.stepBack();
    clearActivePath();
    if (undone) {
      setStatus(
        `Stepped back union(${undone.a}, ${undone.b}) — detached ${formatNodeTag(undone.child)} from ${formatNodeTag(undone.parent)} (${dsu.getComponentCount()} components).`,
        'amber'
      );
    } else {
      setStatus('Undo stack is already empty.', 'info');
    }
    renderAll();
  });

  els.btnDemo.addEventListener('click', loadDemoTopology);
  els.btnStress.addEventListener('click', buildWorstCaseHeightTree);

  els.btnReset.addEventListener('click', () => {
    dsu.reset();
    clearActivePath();
    setStatus(`Reset all ${dsu.n} stream nodes into isolated singleton components.`, 'info');
    renderAll();
  });

  els.strategySelect.addEventListener('change', () => {
    const nextStrategy = els.strategySelect.value === 'size' ? 'size' : 'rank';
    dsu = buildDsu(dsu.n, nextStrategy);
    clearActivePath();
    setStatus(
      `Switched balancing heuristic to union-by-${nextStrategy} and reset topology.`,
      'info'
    );
    renderAll();
  });

  els.streamSizeSelect.addEventListener('change', () => {
    const nextN = Number.parseInt(els.streamSizeSelect.value, 10) || 12;
    dsu = buildDsu(nextN, dsu.strategy);
    populateNodeSelectors();
    clearActivePath();
    setStatus(`Resized audio stream forest to ${nextN} isolated nodes.`, 'info');
    renderAll();
  });

  els.nodeU.addEventListener('change', renderForestSvg);
  els.nodeV.addEventListener('change', renderForestSvg);

  populateNodeSelectors();
  loadDemoTopology();
  return dsu;
}

if (typeof document !== 'undefined' && document.getElementById('forest-svg')) {
  initPodcastDsuApp();
}
