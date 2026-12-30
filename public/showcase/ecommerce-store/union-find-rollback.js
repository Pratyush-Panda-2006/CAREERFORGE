/**
 * Nexus Store (E-Commerce Store)
 * Disjoint Set Union (Union-Find) with Union-by-Rank / Size & Rollback Snapshots.
 *
 * Design guarantees:
 * - Path compression is intentionally disabled so parent pointers stay exact and
 *   every merged union can be reverted in O(1) time per step.
 * - Union-by-rank (default) and union-by-size both bound tree height by
 *   floor(log2(n)), ensuring worst-case O(log n) find(x) and union(a, b).
 * - snapshot(label?) records an O(1) checkpoint on the checkpoint stack.
 * - rollback(checkpoint?) restores exact parent/rank/size/component state.
 * - getComponentCount() runs in O(1) time.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const ACCOUNT_LABELS = [
  'ACC-00', 'ACC-01', 'ACC-02', 'ACC-03', 'ACC-04', 'ACC-05', 'ACC-06', 'ACC-07',
  'ACC-08', 'ACC-09', 'ACC-10', 'ACC-11', 'ACC-12', 'ACC-13', 'ACC-14', 'ACC-15',
];

const DEFAULT_NODE_COUNT = 10;

export class EcommerceStoreRollbackDsu {
  #checkpointTokens = new WeakMap();
  #nextCheckpointId = 1;

  /**
   * @param {number} [nodeCount=10] Number of singleton elements labeled 0..nodeCount-1.
   * @param {{ strategy?: 'rank' | 'size' }} [options]
   */
  constructor(nodeCount = DEFAULT_NODE_COUNT, options = {}) {
    const strategy = options?.strategy ?? 'rank';
    this.#validateNodeCount(nodeCount);
    this.#validateStrategy(strategy);

    this.n = nodeCount;
    this.strategy = strategy;
    this.parent = new Int32Array(nodeCount);
    this.rank = new Int32Array(nodeCount);
    this.size = new Int32Array(nodeCount);
    this.components = nodeCount;
    /**
     * Undo stack of merged unions only (no-ops are never recorded).
     * @type {Array<{
     *   a: number,
     *   b: number,
     *   childRoot: number,
     *   parentRoot: number,
     *   prevParent: number,
     *   prevParentRank: number,
     *   prevParentSize: number,
     *   rankIncreased: boolean,
     * }>}
     */
    this.history = [];
    /**
     * Active checkpoint stack in chronological order.
     * @type {Array<{ id: number, label: string, historyIndex: number, components: number }>}
     */
    this.checkpoints = [];
    this.lastFindPath = [];
    this.lastMergedEdge = null;
    this.#resetArrays();
  }

  #validateNodeCount(nodeCount) {
    if (!Number.isSafeInteger(nodeCount) || nodeCount < 0) {
      throw new RangeError(`nodeCount must be a non-negative integer, received ${String(nodeCount)}`);
    }
  }

  #validateStrategy(strategy) {
    if (strategy !== 'rank' && strategy !== 'size') {
      throw new RangeError(`strategy must be "rank" or "size", received ${String(strategy)}`);
    }
  }

  #validateIndex(x, label = 'node') {
    if (!Number.isInteger(x) || x < 0 || x >= this.n) {
      throw new RangeError(
        `${label} index must be an integer in [0, ${Math.max(0, this.n - 1)}], received ${String(x)}`,
      );
    }
  }

  #resetArrays() {
    for (let i = 0; i < this.n; i += 1) {
      this.parent[i] = i;
      this.rank[i] = 0;
      this.size[i] = 1;
    }
    this.components = this.n;
    this.history = [];
    this.checkpoints = [];
    this.#nextCheckpointId = 1;
    this.lastFindPath = [];
    this.lastMergedEdge = null;
  }

  /**
   * Finds the root leader of x without path compression so rollbacks remain exact.
   * Time complexity: O(log n) worst-case.
   * @param {number} x
   * @returns {number}
   */
  find(x) {
    this.#validateIndex(x);
    let curr = x;
    while (this.parent[curr] !== curr) {
      curr = this.parent[curr];
    }
    return curr;
  }

  /**
   * Traces parent-pointer traversal from x to its root leader without mutating structure.
   * @param {number} x
   * @returns {{ root: number, path: number[], steps: number }}
   */
  findWithTrace(x) {
    this.#validateIndex(x);
    const path = [x];
    let curr = x;
    while (this.parent[curr] !== curr) {
      curr = this.parent[curr];
      path.push(curr);
    }
    this.lastFindPath = path.slice();
    return {
      root: curr,
      path,
      steps: path.length - 1,
    };
  }

  /**
   * Checks whether elements a and b currently belong to the same component.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing a and b using union-by-rank (or union-by-size).
   * Self-loops and redundant unions are idempotent no-ops and return false.
   * @param {number} a
   * @param {number} b
   * @returns {boolean} true if two distinct components merged, false otherwise
   */
  union(a, b) {
    const rootA = this.find(a);
    const rootB = this.find(b);

    if (rootA === rootB) {
      this.lastMergedEdge = null;
      return false;
    }

    let parentRoot = rootA;
    let childRoot = rootB;

    if (this.strategy === 'size') {
      if (
        this.size[rootA] < this.size[rootB] ||
        (this.size[rootA] === this.size[rootB] && rootA > rootB)
      ) {
        parentRoot = rootB;
        childRoot = rootA;
      }
    } else if (
      this.rank[rootA] < this.rank[rootB] ||
      (this.rank[rootA] === this.rank[rootB] && rootA > rootB)
    ) {
      parentRoot = rootB;
      childRoot = rootA;
    }

    const rankIncreased = this.rank[parentRoot] === this.rank[childRoot];
    const prevParent = this.parent[childRoot];
    const prevParentRank = this.rank[parentRoot];
    const prevParentSize = this.size[parentRoot];

    this.history.push({
      a,
      b,
      childRoot,
      parentRoot,
      prevParent,
      prevParentRank,
      prevParentSize,
      rankIncreased,
    });

    this.parent[childRoot] = parentRoot;
    if (rankIncreased) {
      this.rank[parentRoot] += 1;
    }
    this.size[parentRoot] += this.size[childRoot];
    this.components -= 1;
    this.lastMergedEdge = { a, b, childRoot, parentRoot, rankIncreased };
    this.lastFindPath = [];
    return true;
  }

  /**
   * Creates an O(1) rollback checkpoint at the current undo-stack depth.
   * Returns a frozen checkpoint descriptor accepted by rollback(checkpoint).
   * @param {string} [label='']
   * @returns {Readonly<{ id: number, label: string, historyIndex: number, components: number }>}
   */
  snapshot(label = '') {
    const id = this.#nextCheckpointId;
    this.#nextCheckpointId += 1;
    const trimmed = typeof label === 'string' ? label.trim().slice(0, 48) : '';
    const cleanLabel = trimmed.length > 0 ? trimmed : `Checkpoint #${id}`;
    const checkpoint = Object.freeze({
      id,
      label: cleanLabel,
      historyIndex: this.history.length,
      components: this.components,
    });
    this.checkpoints.push(checkpoint);
    this.#checkpointTokens.set(checkpoint, id);
    return checkpoint;
  }

  /**
   * Restores DSU state to the specified checkpoint:
   * - If called with no argument, pops the latest checkpoint and reverts to it.
   * - If called with a snapshot token from this instance, reverts to it and
   *   invalidates strictly newer checkpoints while preserving the target savepoint.
   * - If called with a numeric undo-stack depth in [0, history.length], reverts
   *   to that exact depth and removes checkpoints taken above that depth.
   *
   * Each undone merge takes O(1) time.
   * @param {Readonly<{ id: number, historyIndex: number }> | number} [checkpoint]
   * @returns {number} Number of merged unions reverted
   */
  rollback(checkpoint) {
    let targetDepth;
    let truncateCheckpointLength = null;

    if (checkpoint === undefined) {
      if (this.checkpoints.length === 0) {
        return 0;
      }
      const latest = this.checkpoints.pop();
      targetDepth = latest.historyIndex;
    } else if (typeof checkpoint === 'number') {
      if (!Number.isInteger(checkpoint) || checkpoint < 0 || checkpoint > this.history.length) {
        throw new RangeError(
          `Checkpoint depth must be an integer in [0, ${this.history.length}], received ${String(checkpoint)}`,
        );
      }
      targetDepth = checkpoint;
    } else if (typeof checkpoint === 'object' && checkpoint !== null) {
      const tokenId = this.#checkpointTokens.get(checkpoint);
      if (tokenId === undefined) {
        throw new RangeError('Unknown or foreign checkpoint token');
      }
      const stackIndex = this.checkpoints.findIndex((cp) => cp.id === tokenId);
      if (stackIndex === -1) {
        throw new RangeError(`Checkpoint #${tokenId} is no longer active`);
      }
      targetDepth = this.checkpoints[stackIndex].historyIndex;
      truncateCheckpointLength = stackIndex + 1;
    } else {
      throw new RangeError(`Invalid checkpoint token: ${String(checkpoint)}`);
    }

    let reverted = 0;
    while (this.history.length > targetDepth) {
      const entry = this.history.pop();
      this.parent[entry.childRoot] = entry.prevParent;
      this.rank[entry.parentRoot] = entry.prevParentRank;
      this.size[entry.parentRoot] = entry.prevParentSize;
      this.components += 1;
      reverted += 1;
    }

    if (truncateCheckpointLength !== null) {
      this.checkpoints.length = truncateCheckpointLength;
    } else {
      while (
        this.checkpoints.length > 0 &&
        this.checkpoints[this.checkpoints.length - 1].historyIndex > targetDepth
      ) {
        this.checkpoints.pop();
      }
    }

    this.lastMergedEdge = null;
    this.lastFindPath = [];
    return reverted;
  }

  /**
   * Reverts only the single most recent merged union, if present.
   * @returns {object | null} The reverted merge record, or null if stack is empty
   */
  undo() {
    if (this.history.length === 0) {
      return null;
    }
    const last = this.history[this.history.length - 1];
    this.rollback(this.history.length - 1);
    return { ...last };
  }

  /**
   * Returns the current number of disjoint connected components in O(1).
   * @returns {number}
   */
  getComponentCount() {
    return this.components;
  }

  /**
   * Returns the number of elements in the connected component containing x.
   * @param {number} x
   * @returns {number}
   */
  getComponentSize(x) {
    return this.size[this.find(x)];
  }

  /**
   * Returns the current undo-stack depth (count of active merged unions).
   * @returns {number}
   */
  getHistoryDepth() {
    return this.history.length;
  }

  /**
   * Returns a shallow copy of active checkpoint descriptors (oldest to newest).
   * @returns {Array<{ id: number, label: string, historyIndex: number, components: number }>}
   */
  getCheckpoints() {
    return this.checkpoints.slice();
  }

  /**
   * Computes the actual maximum node depth across all trees in the forest.
   * Guaranteed <= floor(log2(n)) for union-by-rank and union-by-size.
   * @returns {number}
   */
  getMaxDepth() {
    let maxDepth = 0;
    for (let i = 0; i < this.n; i += 1) {
      let depth = 0;
      let curr = i;
      while (this.parent[curr] !== curr) {
        curr = this.parent[curr];
        depth += 1;
      }
      if (depth > maxDepth) {
        maxDepth = depth;
      }
    }
    return maxDepth;
  }

  /**
   * Returns the theoretical height upper bound floor(log2(n)) (0 for n <= 1).
   * @returns {number}
   */
  getHeightBound() {
    return this.n <= 1 ? 0 : Math.floor(Math.log2(this.n));
  }

  /**
   * Groups nodes into connected components sorted by root leader ID.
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
    return Array.from(groups.values()).sort((left, right) => left.root - right.root);
  }

  /**
   * Returns an immutable summary snapshot of current forest telemetry.
   */
  getState() {
    return {
      n: this.n,
      strategy: this.strategy,
      components: this.components,
      historyDepth: this.history.length,
      checkpointCount: this.checkpoints.length,
      maxDepth: this.getMaxDepth(),
      heightBound: this.getHeightBound(),
      parent: Array.from(this.parent),
      rank: Array.from(this.rank),
      size: Array.from(this.size),
    };
  }

  /**
   * Resets all nodes back to singletons and optionally resizes or changes strategy.
   * @param {number} [nodeCount=this.n]
   * @param {{ strategy?: 'rank' | 'size' }} [options]
   */
  reset(nodeCount = this.n, options = {}) {
    const strategy = options?.strategy ?? this.strategy;
    this.#validateNodeCount(nodeCount);
    this.#validateStrategy(strategy);

    this.n = nodeCount;
    this.strategy = strategy;
    this.parent = new Int32Array(nodeCount);
    this.rank = new Int32Array(nodeCount);
    this.size = new Int32Array(nodeCount);
    this.#checkpointTokens = new WeakMap();
    this.#resetArrays();
  }
}

/**
 * Creates a named scenario for the interactive Nexus Store visualizer.
 * @param {'fraud' | 'balanced' | 'warehouses'} preset
 */
export function buildPresetScenario(preset) {
  if (preset === 'balanced') {
    return {
      nodeCount: 8,
      strategy: 'rank',
      steps: [
        { type: 'union', a: 0, b: 1 },
        { type: 'union', a: 2, b: 3 },
        { type: 'union', a: 4, b: 5 },
        { type: 'union', a: 6, b: 7 },
        { type: 'snapshot', label: 'Rank-1 Pairs' },
        { type: 'union', a: 0, b: 2 },
        { type: 'union', a: 4, b: 6 },
        { type: 'snapshot', label: 'Rank-2 Quads' },
        { type: 'union', a: 0, b: 4 },
      ],
      summary: 'Loaded balanced rank-3 tree (8 nodes, height 3 = floor(log2 8)) with 2 checkpoints.',
    };
  }

  if (preset === 'warehouses') {
    return {
      nodeCount: 10,
      strategy: 'rank',
      steps: [
        { type: 'union', a: 0, b: 1 },
        { type: 'union', a: 1, b: 2 },
        { type: 'union', a: 3, b: 4 },
        { type: 'snapshot', label: 'Regional Hubs Ready' },
        { type: 'union', a: 5, b: 6 },
        { type: 'union', a: 7, b: 8 },
        { type: 'union', a: 8, b: 9 },
        { type: 'snapshot', label: 'Peak Split Clusters' },
        { type: 'union', a: 0, b: 5 },
      ],
      summary: 'Loaded warehouse fulfillment zones with a speculative cross-region merge ready to roll back.',
    };
  }

  return {
    nodeCount: 10,
    strategy: 'rank',
    steps: [
      { type: 'union', a: 0, b: 3 },
      { type: 'union', a: 3, b: 6 },
      { type: 'snapshot', label: 'Baseline Device Graph' },
      { type: 'union', a: 1, b: 4 },
      { type: 'union', a: 2, b: 5 },
      { type: 'union', a: 1, b: 2 },
      { type: 'snapshot', label: 'Before Suspicious Merge' },
      { type: 'union', a: 6, b: 5 },
      { type: 'union', a: 7, b: 8 },
    ],
    summary: 'Loaded shopper fraud-cluster demo with 2 rollback checkpoints.',
  };
}

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function formatNodeTag(id) {
  return ACCOUNT_LABELS[id] ?? `N-${id}`;
}

function layoutForest(dsu) {
  const childrenMap = new Map();
  for (let i = 0; i < dsu.n; i += 1) {
    childrenMap.set(i, []);
  }
  for (let i = 0; i < dsu.n; i += 1) {
    if (dsu.parent[i] !== i) {
      childrenMap.get(dsu.parent[i]).push(i);
    }
  }
  for (const children of childrenMap.values()) {
    children.sort((a, b) => a - b);
  }

  const components = dsu.getComponents();
  const slotSpacing = 82;
  const levelSpacing = 86;
  const componentGap = 46;
  const rowGap = 62;
  const padX = 48;
  const padTop = 58;
  const maxRowWidth = 860;
  const nodeRadius = 22;

  const treeLayouts = components.map((comp) => {
    let nextLeaf = 0;
    const localPos = new Map();
    let maxDepth = 0;

    function assign(node, depth) {
      if (depth > maxDepth) {
        maxDepth = depth;
      }
      const children = childrenMap.get(node);
      if (children.length === 0) {
        const x = nextLeaf * slotSpacing;
        nextLeaf += 1;
        localPos.set(node, { x, depth });
        return x;
      }
      let sumX = 0;
      for (const child of children) {
        sumX += assign(child, depth + 1);
      }
      const x = sumX / children.length;
      localPos.set(node, { x, depth });
      return x;
    }

    assign(comp.root, 0);
    const width = Math.max(1, nextLeaf) * slotSpacing;
    return {
      root: comp.root,
      rank: comp.rank,
      size: comp.size,
      width,
      height: maxDepth * levelSpacing + nodeRadius * 2 + 28,
      localPos,
    };
  });

  // Pack component trees into horizontal rows without overlap.
  const rows = [];
  let currentRow = [];
  let currentWidth = 0;

  for (const tree of treeLayouts) {
    const needed = currentRow.length === 0 ? tree.width : currentWidth + componentGap + tree.width;
    if (currentRow.length > 0 && needed > maxRowWidth) {
      rows.push({ trees: currentRow, width: currentWidth });
      currentRow = [tree];
      currentWidth = tree.width;
    } else {
      currentRow.push(tree);
      currentWidth = needed;
    }
  }
  if (currentRow.length > 0) {
    rows.push({ trees: currentRow, width: currentWidth });
  }

  const widestRow = rows.reduce((max, row) => Math.max(max, row.width), 0);
  const viewWidth = Math.max(760, widestRow + padX * 2);

  const positions = new Map();
  let cursorY = padTop;

  for (const row of rows) {
    let cursorX = (viewWidth - row.width) / 2;
    let rowMaxHeight = 0;

    for (const tree of row.trees) {
      if (tree.height > rowMaxHeight) {
        rowMaxHeight = tree.height;
      }
      for (const [nodeId, coords] of tree.localPos.entries()) {
        positions.set(nodeId, {
          x: cursorX + coords.x + slotSpacing / 2,
          y: cursorY + coords.depth * levelSpacing,
          isRoot: nodeId === tree.root,
        });
      }
      cursorX += tree.width + componentGap;
    }
    cursorY += rowMaxHeight + rowGap;
  }

  const viewHeight = Math.max(250, cursorY - rowGap + 38);
  return { positions, viewWidth, viewHeight, nodeRadius };
}

function initShowcaseApp() {
  const rootEl = document.querySelector('[data-dsu-store]');
  if (!rootEl) return;

  const dsu = new EcommerceStoreRollbackDsu(DEFAULT_NODE_COUNT, { strategy: 'rank' });

  const refs = {
    componentBadge: document.getElementById('componentCountBadge'),
    metricForest: document.getElementById('metric-forest'),
    metricForestSub: document.getElementById('metric-forest-sub'),
    metricDepth: document.getElementById('metric-depth'),
    metricDepthSub: document.getElementById('metric-depth-sub'),
    metricHistory: document.getElementById('metric-history'),
    metricHistorySub: document.getElementById('metric-history-sub'),
    metricCheckpoints: document.getElementById('metric-checkpoints'),
    metricCheckpointsSub: document.getElementById('metric-checkpoints-sub'),
    statusBanner: document.getElementById('dsu-status-banner'),
    statusMessage: document.getElementById('dsu-status-msg'),
    nodeU: document.getElementById('dsu-node-u'),
    nodeV: document.getElementById('dsu-node-v'),
    unionBtn: document.getElementById('dsu-union-btn'),
    findBtn: document.getElementById('dsu-find-btn'),
    connectedBtn: document.getElementById('dsu-connected-btn'),
    checkpointLabel: document.getElementById('dsu-checkpoint-label'),
    snapshotBtn: document.getElementById('dsu-snapshot-btn'),
    rollbackBtn: document.getElementById('dsu-rollback-btn'),
    undoBtn: document.getElementById('dsu-undo-btn'),
    sizeSelect: document.getElementById('dsu-size-select'),
    strategySelect: document.getElementById('dsu-strategy-select'),
    resetBtn: document.getElementById('dsu-reset-btn'),
    forestSvg: document.getElementById('dsu-forest-svg'),
    forestMeta: document.getElementById('dsu-forest-meta'),
    arrayGrid: document.getElementById('dsu-array-grid'),
    checkpointStack: document.getElementById('dsu-checkpoint-stack'),
    checkpointStackBadge: document.getElementById('dsu-checkpoint-stack-badge'),
    historyList: document.getElementById('dsu-history-list'),
    historyCountBadge: document.getElementById('dsu-history-count-badge'),
    presetButtons: Array.from(document.querySelectorAll('[data-preset]')),
  };

  let clickSelectTarget = 'u';

  function setStatus(message, tone = 'info') {
    refs.statusBanner.dataset.tone = tone;
    refs.statusMessage.textContent = message;
  }

  function populateNodeSelectors() {
    const prevU = Number(refs.nodeU.value);
    const prevV = Number(refs.nodeV.value);

    const buildOptions = (select) => {
      const frag = document.createDocumentFragment();
      for (let i = 0; i < dsu.n; i += 1) {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `${i} (${formatNodeTag(i)})`;
        frag.appendChild(opt);
      }
      select.replaceChildren(frag);
    };

    buildOptions(refs.nodeU);
    buildOptions(refs.nodeV);

    refs.nodeU.value = String(Number.isInteger(prevU) && prevU >= 0 && prevU < dsu.n ? prevU : 0);
    refs.nodeV.value = String(
      Number.isInteger(prevV) && prevV >= 0 && prevV < dsu.n
        ? prevV
        : Math.min(1, Math.max(0, dsu.n - 1)),
    );
  }

  function renderForest() {
    const svg = refs.forestSvg;
    const { positions, viewWidth, viewHeight, nodeRadius } = layoutForest(dsu);
    svg.setAttribute('viewBox', `0 0 ${viewWidth} ${viewHeight}`);
    svg.setAttribute('width', String(viewWidth));
    svg.setAttribute('height', String(viewHeight));

    const findSet = new Set(dsu.lastFindPath);
    const findEdges = new Set();
    for (let i = 0; i < dsu.lastFindPath.length - 1; i += 1) {
      findEdges.add(`${dsu.lastFindPath[i]}->${dsu.lastFindPath[i + 1]}`);
    }

    const defs = createSvgElement('defs');
    const makeArrowMarker = (id, color) => {
      const marker = createSvgElement('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '7',
        markerHeight: '7',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(createSvgElement('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: color }));
      return marker;
    };

    defs.appendChild(makeArrowMarker('dsu-arrow-default', '#64748b'));
    defs.appendChild(makeArrowMarker('dsu-arrow-find', '#38bdf8'));
    defs.appendChild(makeArrowMarker('dsu-arrow-merged', '#34d399'));
    defs.appendChild(makeArrowMarker('dsu-arrow-root', '#f59e0b'));

    const linksLayer = createSvgElement('g', { class: 'forest-links' });
    const nodesLayer = createSvgElement('g', { class: 'forest-nodes' });

    const lastMerged = dsu.lastMergedEdge;

    for (let i = 0; i < dsu.n; i += 1) {
      const parentId = dsu.parent[i];
      const pos = positions.get(i);
      if (!pos) continue;

      if (parentId === i) {
        // Subtle self-loop above root leader nodes representing parent[r] = r.
        const selfPath = createSvgElement('path', {
          d: `M ${pos.x - 10} ${pos.y - nodeRadius + 2} C ${pos.x - 22} ${pos.y - nodeRadius - 26}, ${pos.x + 22} ${pos.y - nodeRadius - 26}, ${pos.x + 11} ${pos.y - nodeRadius + 1}`,
          class: 'root-self-loop',
          'marker-end': 'url(#dsu-arrow-root)',
        });
        linksLayer.appendChild(selfPath);
        continue;
      }

      const parentPos = positions.get(parentId);
      if (!parentPos) continue;

      const dx = parentPos.x - pos.x;
      const dy = parentPos.y - pos.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      const x1 = pos.x + ux * (nodeRadius + 2);
      const y1 = pos.y + uy * (nodeRadius + 2);
      const x2 = parentPos.x - ux * (nodeRadius + 8);
      const y2 = parentPos.y - uy * (nodeRadius + 8);

      const isFindEdge = findEdges.has(`${i}->${parentId}`);
      const isMergedEdge =
        lastMerged !== null && lastMerged.childRoot === i && lastMerged.parentRoot === parentId;

      const classes = ['parent-link'];
      let markerId = 'dsu-arrow-default';
      if (isFindEdge) {
        classes.push('is-find-path');
        markerId = 'dsu-arrow-find';
      } else if (isMergedEdge) {
        classes.push('is-last-merged');
        markerId = 'dsu-arrow-merged';
      }

      linksLayer.appendChild(
        createSvgElement('line', {
          x1,
          y1,
          x2,
          y2,
          class: classes.join(' '),
          'marker-end': `url(#${markerId})`,
        }),
      );
    }

    const selectedU = Number(refs.nodeU.value);
    const selectedV = Number(refs.nodeV.value);

    for (let i = 0; i < dsu.n; i += 1) {
      const pos = positions.get(i);
      if (!pos) continue;

      const isRoot = pos.isRoot;
      const isOnFindPath = findSet.has(i);
      const isSelected = i === selectedU || i === selectedV;
      const groupClasses = ['forest-node'];
      if (isRoot) groupClasses.push('is-root');
      if (isOnFindPath) groupClasses.push('is-find-path');
      if (isSelected) groupClasses.push('is-selected');

      const g = createSvgElement('g', {
        class: groupClasses.join(' '),
        transform: `translate(${pos.x}, ${pos.y})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `Node ${i}, parent ${dsu.parent[i]}, rank ${dsu.rank[i]}, size ${dsu.size[i]}${isRoot ? ', root leader' : ''}`,
      });

      g.addEventListener('click', () => handleNodePick(i));
      g.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleNodePick(i);
        }
      });

      if (isRoot) {
        g.appendChild(
          createSvgElement('circle', {
            r: nodeRadius + 6,
            class: 'node-leader-halo',
          }),
        );
        const rootTag = createSvgElement('text', {
          y: -(nodeRadius + 24),
          class: 'node-root-tag',
        });
        rootTag.textContent = 'ROOT';
        g.appendChild(rootTag);
      }

      g.appendChild(
        createSvgElement('circle', {
          r: nodeRadius,
          class: 'node-circle',
        }),
      );

      const label = createSvgElement('text', {
        y: 5,
        class: 'node-id',
      });
      label.textContent = String(i);
      g.appendChild(label);

      const meta = createSvgElement('text', {
        y: nodeRadius + 15,
        class: 'node-meta',
      });
      meta.textContent = isRoot ? `r:${dsu.rank[i]} · s:${dsu.size[i]}` : `p:${dsu.parent[i]}`;
      g.appendChild(meta);

      nodesLayer.appendChild(g);
    }

    svg.replaceChildren(defs, linksLayer, nodesLayer);
    const maxDepth = dsu.getMaxDepth();
    refs.forestMeta.textContent = `${dsu.getComponentCount()} ${dsu.getComponentCount() === 1 ? 'tree' : 'trees'} · depth ${maxDepth} / ${dsu.getHeightBound()}`;
  }

  function renderArrayStrip() {
    const findSet = new Set(dsu.lastFindPath);
    const lastMerged = dsu.lastMergedEdge;
    const frag = document.createDocumentFragment();

    for (let i = 0; i < dsu.n; i += 1) {
      const isRoot = dsu.parent[i] === i;
      const cell = document.createElement('div');
      cell.className = 'array-cell';
      if (isRoot) cell.classList.add('is-root');
      if (findSet.has(i)) cell.classList.add('is-find-path');
      if (lastMerged && lastMerged.childRoot === i) cell.classList.add('is-last-merged');

      const idx = document.createElement('span');
      idx.className = 'cell-index';
      idx.textContent = `[${i}]`;

      const pRow = document.createElement('span');
      pRow.className = 'cell-parent';
      pRow.textContent = `p=${dsu.parent[i]}`;

      const rsRow = document.createElement('span');
      rsRow.className = 'cell-meta';
      rsRow.textContent = isRoot ? `r=${dsu.rank[i]} s=${dsu.size[i]}` : `r=${dsu.rank[i]}`;

      cell.append(idx, pRow, rsRow);
      frag.appendChild(cell);
    }

    refs.arrayGrid.replaceChildren(frag);
  }

  function renderCheckpoints() {
    const list = dsu.getCheckpoints().reverse();
    refs.checkpointStackBadge.textContent = `${list.length} saved`;

    if (list.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = 'No checkpoints on the stack yet. Capture a snapshot before merging to enable instant rollback.';
      refs.checkpointStack.replaceChildren(empty);
      return;
    }

    const currentDepth = dsu.getHistoryDepth();
    const frag = document.createDocumentFragment();

    for (const cp of list) {
      const card = document.createElement('article');
      card.className = 'checkpoint-card';
      const pendingUndo = currentDepth - cp.historyIndex;
      if (pendingUndo === 0) {
        card.classList.add('is-current');
      }

      const main = document.createElement('div');
      main.className = 'checkpoint-main';

      const titleRow = document.createElement('div');
      titleRow.className = 'checkpoint-title-row';

      const idChip = document.createElement('span');
      idChip.className = 'cp-id';
      idChip.textContent = `#${cp.id}`;

      const name = document.createElement('strong');
      name.className = 'cp-label';
      name.textContent = cp.label;

      titleRow.append(idChip, name);

      if (pendingUndo === 0) {
        const atBadge = document.createElement('span');
        atBadge.className = 'cp-state-badge';
        atBadge.textContent = 'CURRENT';
        titleRow.appendChild(atBadge);
      }

      const meta = document.createElement('p');
      meta.className = 'cp-meta';
      meta.textContent = `depth ${cp.historyIndex} · ${cp.components} components · ${pendingUndo} merge${pendingUndo === 1 ? '' : 's'} ahead`;

      main.append(titleRow, meta);

      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'btn btn-restore';
      restoreBtn.textContent = pendingUndo === 0 ? 'At Point' : 'Restore';
      restoreBtn.disabled = false;
      restoreBtn.setAttribute('aria-label', `Restore checkpoint ${cp.id}: ${cp.label}`);
      restoreBtn.addEventListener('click', () => {
        try {
          const reverted = dsu.rollback(cp);
          setStatus(
            reverted > 0
              ? `Rolled back ${reverted} merge${reverted === 1 ? '' : 's'} to "${cp.label}" (#${cp.id}).`
              : `Already at "${cp.label}" (#${cp.id}); newer checkpoints cleared.`,
            'rollback',
          );
          renderAll();
        } catch (err) {
          setStatus(err instanceof Error ? err.message : 'Rollback failed.', 'error');
        }
      });

      card.append(main, restoreBtn);
      frag.appendChild(card);
    }

    refs.checkpointStack.replaceChildren(frag);
  }

  function renderHistory() {
    const entries = dsu.history.slice().reverse();
    refs.historyCountBadge.textContent = `${entries.length} ${entries.length === 1 ? 'merge' : 'merges'}`;

    if (entries.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = 'Undo stack is empty. Redundant unions and self-loops never add entries.';
      refs.historyList.replaceChildren(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    entries.forEach((entry, idx) => {
      const stackPos = entries.length - idx;
      const item = document.createElement('li');
      item.className = 'history-item';

      const step = document.createElement('span');
      step.className = 'history-step';
      step.textContent = `#${stackPos}`;

      const detail = document.createElement('span');
      detail.className = 'history-detail';
      detail.textContent = `union(${entry.a}, ${entry.b}): ${entry.childRoot} → ${entry.parentRoot}`;

      item.append(step, detail);

      if (entry.rankIncreased) {
        const badge = document.createElement('span');
        badge.className = 'rank-badge';
        badge.textContent = `rank ${entry.prevParentRank}→${entry.prevParentRank + 1}`;
        item.appendChild(badge);
      }

      frag.appendChild(item);
    });

    refs.historyList.replaceChildren(frag);
  }

  function renderMetrics() {
    const count = dsu.getComponentCount();
    const maxDepth = dsu.getMaxDepth();
    const bound = dsu.getHeightBound();
    const strategyLabel = dsu.strategy === 'size' ? 'union-by-size' : 'union-by-rank';

    refs.componentBadge.textContent = `${count} ${count === 1 ? 'Component' : 'Components'}`;
    refs.metricForest.textContent = `${dsu.n} Nodes`;
    refs.metricForestSub.textContent = `${strategyLabel} · no path compression`;
    refs.metricDepth.textContent = `${maxDepth} / ${bound}`;
    refs.metricDepthSub.textContent = `actual height vs floor(log2 ${Math.max(1, dsu.n)})`;
    refs.metricHistory.textContent = `${dsu.history.length} ${dsu.history.length === 1 ? 'Merge' : 'Merges'}`;
    refs.metricHistorySub.textContent = `O(1) undo record per real merge`;
    refs.metricCheckpoints.textContent = `${dsu.checkpoints.length} Saved`;
    refs.metricCheckpointsSub.textContent =
      dsu.checkpoints.length > 0
        ? `top at depth ${dsu.checkpoints[dsu.checkpoints.length - 1].historyIndex}`
        : 'stack ready for snapshot()';

    refs.rollbackBtn.disabled = dsu.checkpoints.length === 0;
    refs.undoBtn.disabled = dsu.history.length === 0;
  }

  function renderAll() {
    renderMetrics();
    renderForest();
    renderArrayStrip();
    renderCheckpoints();
    renderHistory();
  }

  function handleNodePick(nodeId) {
    if (clickSelectTarget === 'u') {
      refs.nodeU.value = String(nodeId);
      clickSelectTarget = 'v';
    } else {
      refs.nodeV.value = String(nodeId);
      clickSelectTarget = 'u';
    }
    const trace = dsu.findWithTrace(nodeId);
    setStatus(
      `find(${nodeId}) = ${trace.root} · path: ${trace.path.join(' → ')} (${trace.steps} hop${trace.steps === 1 ? '' : 's'})`,
      'info',
    );
    renderAll();
  }

  function applyPreset(name) {
    const scenario = buildPresetScenario(name);
    dsu.reset(scenario.nodeCount, { strategy: scenario.strategy });
    refs.sizeSelect.value = String(scenario.nodeCount);
    refs.strategySelect.value = scenario.strategy;
    populateNodeSelectors();

    for (const step of scenario.steps) {
      if (step.type === 'union') {
        dsu.union(step.a, step.b);
      } else if (step.type === 'snapshot') {
        dsu.snapshot(step.label);
      }
    }

    setStatus(scenario.summary, 'ok');
    renderAll();
  }

  refs.unionBtn.addEventListener('click', () => {
    const u = Number(refs.nodeU.value);
    const v = Number(refs.nodeV.value);
    try {
      const merged = dsu.union(u, v);
      if (merged) {
        const edge = dsu.lastMergedEdge;
        const rankNote = edge.rankIncreased ? ' (rank +1)' : '';
        setStatus(
          `Merged union(${u}, ${v}): root ${edge.childRoot} → ${edge.parentRoot}${rankNote}. Components: ${dsu.getComponentCount()}.`,
          'ok',
        );
      } else if (u === v) {
        setStatus(`Self-loop union(${u}, ${v}) ignored (idempotent no-op).`, 'warn');
      } else {
        const leader = dsu.find(u);
        setStatus(
          `Redundant union(${u}, ${v}) ignored — both already share root ${leader}.`,
          'warn',
        );
      }
      renderAll();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Union failed.', 'error');
    }
  });

  refs.findBtn.addEventListener('click', () => {
    const u = Number(refs.nodeU.value);
    try {
      const trace = dsu.findWithTrace(u);
      setStatus(
        `find(${u}) → root ${trace.root} · parent path: ${trace.path.join(' → ')} (${trace.steps} hop${trace.steps === 1 ? '' : 's'}, read-only).`,
        'info',
      );
      renderAll();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Find failed.', 'error');
    }
  });

  refs.connectedBtn.addEventListener('click', () => {
    const u = Number(refs.nodeU.value);
    const v = Number(refs.nodeV.value);
    try {
      const same = dsu.connected(u, v);
      const ru = dsu.find(u);
      const rv = dsu.find(v);
      dsu.lastFindPath = [];
      setStatus(
        same
          ? `connected(${u}, ${v}) = true (shared root ${ru}, size ${dsu.getComponentSize(u)}).`
          : `connected(${u}, ${v}) = false (root ${ru} ≠ root ${rv}).`,
        same ? 'ok' : 'warn',
      );
      renderAll();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Connectivity check failed.', 'error');
    }
  });

  refs.snapshotBtn.addEventListener('click', () => {
    const cp = dsu.snapshot(refs.checkpointLabel.value);
    refs.checkpointLabel.value = '';
    setStatus(
      `Captured snapshot #${cp.id} "${cp.label}" at depth ${cp.historyIndex} (${cp.components} components).`,
      'info',
    );
    renderAll();
  });

  refs.rollbackBtn.addEventListener('click', () => {
    if (dsu.checkpoints.length === 0) {
      setStatus('No checkpoints available to roll back.', 'warn');
      return;
    }
    const target = dsu.checkpoints[dsu.checkpoints.length - 1];
    const reverted = dsu.rollback();
    setStatus(
      `Popped "${target.label}" (#${target.id}) and reverted ${reverted} merge${reverted === 1 ? '' : 's'}. Components: ${dsu.getComponentCount()}.`,
      'rollback',
    );
    renderAll();
  });

  refs.undoBtn.addEventListener('click', () => {
    const undone = dsu.undo();
    if (!undone) {
      setStatus('Nothing to undo.', 'warn');
      return;
    }
    setStatus(
      `Undid union(${undone.a}, ${undone.b}): detached ${undone.childRoot} from ${undone.parentRoot}. Components: ${dsu.getComponentCount()}.`,
      'rollback',
    );
    renderAll();
  });

  refs.resetBtn.addEventListener('click', () => {
    const nextSize = Number(refs.sizeSelect.value);
    const nextStrategy = refs.strategySelect.value === 'size' ? 'size' : 'rank';
    dsu.reset(nextSize, { strategy: nextStrategy });
    populateNodeSelectors();
    setStatus(`Reset forest to ${nextSize} singleton nodes (${nextStrategy} heuristic).`, 'info');
    renderAll();
  });

  refs.sizeSelect.addEventListener('change', () => {
    const nextSize = Number(refs.sizeSelect.value);
    dsu.reset(nextSize, { strategy: dsu.strategy });
    populateNodeSelectors();
    setStatus(`Resized forest to ${nextSize} singleton nodes.`, 'info');
    renderAll();
  });

  refs.strategySelect.addEventListener('change', () => {
    const nextStrategy = refs.strategySelect.value === 'size' ? 'size' : 'rank';
    dsu.reset(dsu.n, { strategy: nextStrategy });
    setStatus(
      `Switched to union-by-${nextStrategy} and reset forest to ${dsu.n} singletons.`,
      'info',
    );
    renderAll();
  });

  refs.nodeU.addEventListener('change', renderForest);
  refs.nodeV.addEventListener('change', renderForest);

  for (const button of refs.presetButtons) {
    button.addEventListener('click', () => {
      applyPreset(button.dataset.preset);
    });
  }

  applyPreset('fraud');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initShowcaseApp, { once: true });
  } else {
    initShowcaseApp();
  }
}
