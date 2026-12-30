/**
 * Agency Studio — Disjoint Set Union (Union-Find) with Union-by-Rank & Rollback Snapshots
 *
 * Uses union-by-rank WITHOUT path compression so every tree height stays bounded
 * by floor(log2(n)) and every union mutation can be undone in O(1) time per step.
 * - find(x):              O(log n) worst-case, read-only (no mutation)
 * - union(a, b):          O(log n) worst-case, pushes 1 undo entry on real merge
 * - snapshot(label):      O(1), records checkpoint at current undo-stack depth
 * - rollback(checkpoint): O(k) where k is merged unions undone (O(1) per merge)
 * - getComponentCount():  O(1)
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export class AgencyStudioRollbackDsu {
  /**
   * @param {number} [nodeCount=10] Number of singleton elements labeled 0..nodeCount-1
   */
  constructor(nodeCount = 10) {
    this.#validateNodeCount(nodeCount);
    this.n = nodeCount;
    this.parent = new Int32Array(nodeCount);
    this.rank = new Int32Array(nodeCount);
    this.size = new Int32Array(nodeCount);
    this.components = nodeCount;
    /** @type {Array<{a: number, b: number, childRoot: number, parentRoot: number, prevParent: number, prevParentRank: number, prevParentSize: number, rankIncreased: boolean}>} */
    this.history = [];
    /** @type {Array<{id: number, label: string, historyIndex: number, components: number}>} */
    this.checkpoints = [];
    this.nextCheckpointId = 1;
    this.lastFindPath = [];
    this.lastMergedEdge = null;
    this.#initArrays();
  }

  #validateNodeCount(nodeCount) {
    if (!Number.isInteger(nodeCount) || nodeCount < 0) {
      throw new RangeError(`nodeCount must be a non-negative integer, received ${String(nodeCount)}`);
    }
  }

  #validateIndex(x, label = 'node') {
    if (!Number.isInteger(x) || x < 0 || x >= this.n) {
      throw new RangeError(`${label} index must be an integer in [0, ${Math.max(0, this.n - 1)}], received ${String(x)}`);
    }
  }

  #initArrays() {
    for (let i = 0; i < this.n; i += 1) {
      this.parent[i] = i;
      this.rank[i] = 0;
      this.size[i] = 1;
    }
    this.components = this.n;
    this.history = [];
    this.checkpoints = [];
    this.nextCheckpointId = 1;
    this.lastFindPath = [];
    this.lastMergedEdge = null;
  }

  /**
   * Finds the root leader of x without path compression so rollback stays exact.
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
   * Traces parent-pointer traversal from x to its root leader without mutating state.
   * @param {number} x
   * @returns {{root: number, path: number[], steps: number}}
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
   * Returns true if elements a and b belong to the same connected component.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the sets containing a and b using union-by-rank.
   * Self-loops and redundant unions are idempotent no-ops and return false.
   * @param {number} a
   * @param {number} b
   * @returns {boolean} true if two distinct components were merged, false otherwise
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
    let rankIncreased = false;

    if (this.rank[rootA] < this.rank[rootB]) {
      parentRoot = rootB;
      childRoot = rootA;
    } else if (this.rank[rootA] === this.rank[rootB]) {
      rankIncreased = true;
    }

    const entry = {
      a,
      b,
      childRoot,
      parentRoot,
      prevParent: this.parent[childRoot],
      prevParentRank: this.rank[parentRoot],
      prevParentSize: this.size[parentRoot],
      rankIncreased,
    };

    this.parent[childRoot] = parentRoot;
    if (rankIncreased) {
      this.rank[parentRoot] += 1;
    }
    this.size[parentRoot] += this.size[childRoot];
    this.components -= 1;
    this.history.push(entry);
    this.lastMergedEdge = { childRoot, parentRoot, a, b, rankIncreased };
    this.lastFindPath = [];
    return true;
  }

  /**
   * Records a rollback checkpoint at the current undo-stack depth.
   * @param {string} [label=''] Optional human-readable checkpoint description
   * @returns {number} Undo-stack depth token accepted by rollback(checkpoint)
   */
  snapshot(label = '') {
    const id = this.nextCheckpointId;
    this.nextCheckpointId += 1;
    const cleanLabel = typeof label === 'string' && label.trim().length > 0
      ? label.trim().slice(0, 48)
      : `Checkpoint #${id}`;
    const historyIndex = this.history.length;
    this.checkpoints.push({
      id,
      label: cleanLabel,
      historyIndex,
      components: this.components,
    });
    return historyIndex;
  }

  /**
   * Reverts state back to the supplied checkpoint depth (or checkpoint object),
   * or to the most recently saved checkpoint when called with no argument.
   * @param {number | {historyIndex: number}} [checkpoint]
   * @returns {number} Number of merged union operations reverted
   */
  rollback(checkpoint) {
    let targetDepth;

    if (checkpoint === undefined) {
      if (this.checkpoints.length === 0) {
        return 0;
      }
      targetDepth = this.checkpoints[this.checkpoints.length - 1].historyIndex;
    } else if (typeof checkpoint === 'number') {
      targetDepth = checkpoint;
    } else if (typeof checkpoint === 'object' && checkpoint !== null && typeof checkpoint.historyIndex === 'number') {
      targetDepth = checkpoint.historyIndex;
    } else {
      throw new RangeError(`Invalid checkpoint token: ${String(checkpoint)}`);
    }

    if (!Number.isInteger(targetDepth) || targetDepth < 0 || targetDepth > this.history.length) {
      throw new RangeError(
        `Checkpoint depth must be an integer in [0, ${this.history.length}], received ${String(targetDepth)}`,
      );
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

    while (
      this.checkpoints.length > 0 &&
      this.checkpoints[this.checkpoints.length - 1].historyIndex > targetDepth
    ) {
      this.checkpoints.pop();
    }

    this.lastMergedEdge = null;
    this.lastFindPath = [];
    return reverted;
  }

  /**
   * Undoes the single most recent merged union operation, if any.
   * @returns {object | null} The reverted union record, or null when history is empty
   */
  undo() {
    if (this.history.length === 0) {
      return null;
    }
    const entry = this.history[this.history.length - 1];
    this.rollback(this.history.length - 1);
    return { ...entry };
  }

  /**
   * Returns the current number of disjoint connected components.
   * @returns {number}
   */
  getComponentCount() {
    return this.components;
  }

  /**
   * Returns the size of the connected component containing x.
   * @param {number} x
   * @returns {number}
   */
  getComponentSize(x) {
    return this.size[this.find(x)];
  }

  /**
   * Returns the current undo-stack depth (number of active merged unions).
   * @returns {number}
   */
  getHistoryDepth() {
    return this.history.length;
  }

  /**
   * Returns a cloned list of active undo records.
   * @returns {Array<object>}
   */
  getHistory() {
    return this.history.map((entry) => ({ ...entry }));
  }

  /**
   * Returns a cloned list of saved checkpoints.
   * @returns {Array<{id: number, label: string, historyIndex: number, components: number}>}
   */
  getCheckpoints() {
    return this.checkpoints.map((cp) => ({ ...cp }));
  }

  /**
   * Returns grouped connected components sorted by root leader id.
   * @returns {Array<{root: number, rank: number, size: number, members: number[]}>}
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
   * Builds a rooted forest representation suitable for tree layout rendering.
   * @returns {Array<{id: number, parent: number, rank: number, size: number, depth: number, isRoot: boolean, children: Array<object>}>}
   */
  getForest() {
    const childrenByParent = new Map();
    const roots = [];

    for (let i = 0; i < this.n; i += 1) {
      childrenByParent.set(i, []);
    }

    for (let i = 0; i < this.n; i += 1) {
      const p = this.parent[i];
      if (p === i) {
        roots.push(i);
      } else {
        childrenByParent.get(p).push(i);
      }
    }

    const buildNode = (id, depth) => {
      const childIds = childrenByParent.get(id) || [];
      return {
        id,
        parent: this.parent[id],
        rank: this.rank[id],
        size: this.size[id],
        depth,
        isRoot: this.parent[id] === id,
        children: childIds.map((childId) => buildNode(childId, depth + 1)),
      };
    };

    return roots.map((rootId) => buildNode(rootId, 0));
  }

  /**
   * Returns maximum node depth across all trees in the forest (0 for singletons or empty).
   * @returns {number}
   */
  getMaxHeight() {
    let maxHeight = 0;
    for (let i = 0; i < this.n; i += 1) {
      let depth = 0;
      let curr = i;
      while (this.parent[curr] !== curr) {
        curr = this.parent[curr];
        depth += 1;
      }
      if (depth > maxHeight) {
        maxHeight = depth;
      }
    }
    return maxHeight;
  }

  /**
   * Resets the forest to nodeCount isolated singleton components.
   * @param {number} [nodeCount=this.n]
   */
  reset(nodeCount = this.n) {
    this.#validateNodeCount(nodeCount);
    this.n = nodeCount;
    this.parent = new Int32Array(nodeCount);
    this.rank = new Int32Array(nodeCount);
    this.size = new Int32Array(nodeCount);
    this.#initArrays();
  }

  /**
   * Returns a read-only state snapshot for inspection or rendering.
   */
  getState() {
    return {
      nodeCount: this.n,
      components: this.components,
      parent: Array.from(this.parent),
      rank: Array.from(this.rank),
      size: Array.from(this.size),
      historyDepth: this.history.length,
      checkpointCount: this.checkpoints.length,
      maxHeight: this.getMaxHeight(),
      lastFindPath: this.lastFindPath.slice(),
      lastMergedEdge: this.lastMergedEdge ? { ...this.lastMergedEdge } : null,
    };
  }
}

/* ---------------------------------------------------------------------------
 * Interactive Forest Visualizer & DOM Controller (browser-only)
 * Uses safe DOM / SVG APIs exclusively (no innerHTML).
 * ------------------------------------------------------------------------- */

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function createHtmlElement(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== '') el.textContent = text;
  return el;
}

function computeForestLayout(forest) {
  const X_UNIT = 82;
  const Y_STEP = 96;
  const TOP_PAD = 58;
  const SIDE_PAD = 44;
  const TREE_GAP = 34;

  const widthCache = new Map();
  const measureWidth = (node) => {
    if (node.children.length === 0) {
      widthCache.set(node.id, 1);
      return 1;
    }
    let total = 0;
    for (const child of node.children) {
      total += measureWidth(child);
    }
    widthCache.set(node.id, total);
    return total;
  };

  for (const root of forest) {
    measureWidth(root);
  }

  const positions = new Map();
  const nodes = [];
  const edges = [];
  let maxDepth = 0;
  let cursorX = SIDE_PAD;

  const place = (node, startX) => {
    const spanUnits = widthCache.get(node.id) || 1;
    const spanPx = spanUnits * X_UNIT;
    const x = startX + spanPx / 2;
    const y = TOP_PAD + node.depth * Y_STEP;

    if (node.depth > maxDepth) {
      maxDepth = node.depth;
    }

    positions.set(node.id, { x, y });
    nodes.push({ ...node, x, y });

    let childCursor = startX;
    for (const child of node.children) {
      const childSpanPx = (widthCache.get(child.id) || 1) * X_UNIT;
      place(child, childCursor);
      edges.push({ childId: child.id, parentId: node.id });
      childCursor += childSpanPx;
    }
  };

  forest.forEach((root, index) => {
    if (index > 0) {
      cursorX += TREE_GAP;
    }
    const rootSpanPx = (widthCache.get(root.id) || 1) * X_UNIT;
    place(root, cursorX);
    cursorX += rootSpanPx;
  });

  const width = Math.max(640, cursorX + SIDE_PAD);
  const height = Math.max(250, TOP_PAD + maxDepth * Y_STEP + 68);

  return { nodes, edges, positions, width, height };
}

function seedDemoScenario(dsu) {
  dsu.reset(10);
  dsu.snapshot('Initial singletons');
  dsu.union(0, 1);
  dsu.union(2, 3);
  dsu.union(4, 5);
  dsu.snapshot('Pairs merged');
  dsu.union(0, 2);
  dsu.union(6, 7);
}

export function initUnionFindRollbackApp(rootDoc = document) {
  const forestSvg = rootDoc.getElementById('forestSvg');
  if (!forestSvg) return null;

  const selectNodeCount = rootDoc.getElementById('nodeCountSelect');
  const selectU = rootDoc.getElementById('nodeUSelect');
  const selectV = rootDoc.getElementById('nodeVSelect');
  const inputCheckpointLabel = rootDoc.getElementById('checkpointLabelInput');
  const btnUnion = rootDoc.getElementById('btnUnion');
  const btnFind = rootDoc.getElementById('btnFind');
  const btnConnected = rootDoc.getElementById('btnConnected');
  const btnSnapshot = rootDoc.getElementById('btnSnapshot');
  const btnUndo = rootDoc.getElementById('btnUndo');
  const btnRollbackLatest = rootDoc.getElementById('btnRollbackLatest');
  const btnReset = rootDoc.getElementById('btnReset');
  const btnLoadDemo = rootDoc.getElementById('btnLoadDemo');
  const statusBanner = rootDoc.getElementById('statusBanner');
  const componentCountBadge = rootDoc.getElementById('componentCountBadge');
  const metricNodes = rootDoc.getElementById('metricNodes');
  const metricMaxHeight = rootDoc.getElementById('metricMaxHeight');
  const metricHistoryDepth = rootDoc.getElementById('metricHistoryDepth');
  const metricCheckpoints = rootDoc.getElementById('metricCheckpoints');
  const checkpointStack = rootDoc.getElementById('checkpointStack');
  const historyList = rootDoc.getElementById('historyList');
  const arrayTableBody = rootDoc.getElementById('arrayTableBody');
  const componentChips = rootDoc.getElementById('componentChips');

  const dsu = new AgencyStudioRollbackDsu(10);
  seedDemoScenario(dsu);
  let pickToggle = 'u';

  const setStatus = (message, tone = 'info') => {
    if (!statusBanner) return;
    statusBanner.textContent = message;
    statusBanner.dataset.tone = tone;
  };

  const populateNodeSelectors = () => {
    const prevU = Number.parseInt(selectU.value, 10);
    const prevV = Number.parseInt(selectV.value, 10);
    const uOptions = [];
    const vOptions = [];
    for (let i = 0; i < dsu.n; i += 1) {
      const optU = createHtmlElement('option', '', `Node ${i}`);
      optU.value = String(i);
      uOptions.push(optU);

      const optV = createHtmlElement('option', '', `Node ${i}`);
      optV.value = String(i);
      vOptions.push(optV);
    }
    selectU.replaceChildren(...uOptions);
    selectV.replaceChildren(...vOptions);

    const safeU = Number.isInteger(prevU) && prevU >= 0 && prevU < dsu.n ? prevU : 0;
    const safeV = Number.isInteger(prevV) && prevV >= 0 && prevV < dsu.n ? prevV : Math.min(4, dsu.n - 1);
    selectU.value = String(safeU);
    selectV.value = String(safeV);
  };

  const renderForest = (state) => {
    const forest = dsu.getForest();
    const layout = computeForestLayout(forest);
    const tracedNodes = new Set(state.lastFindPath);
    const tracedEdges = new Set();

    for (let i = 0; i < state.lastFindPath.length - 1; i += 1) {
      tracedEdges.add(`${state.lastFindPath[i]}->${state.lastFindPath[i + 1]}`);
    }

    const defs = createSvgElement('defs');
    const makeArrow = (id, color) => {
      const marker = createSvgElement('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '8',
        refY: '5',
        markerWidth: '6',
        markerHeight: '6',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(createSvgElement('path', { d: 'M 0 1.5 L 8.5 5 L 0 8.5 z', fill: color }));
      return marker;
    };

    defs.appendChild(makeArrow('arrow-default', '#64748b'));
    defs.appendChild(makeArrow('arrow-trace', '#38bdf8'));
    defs.appendChild(makeArrow('arrow-merged', '#a855f7'));

    const edgeLayer = createSvgElement('g', { class: 'forest-edges' });
    const nodeLayer = createSvgElement('g', { class: 'forest-nodes' });

    const NODE_R = 25;
    const lastEdge = state.lastMergedEdge;

    for (const edge of layout.edges) {
      const from = layout.positions.get(edge.childId);
      const to = layout.positions.get(edge.parentId);
      if (!from || !to) continue;

      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      // Child -> Parent directed pointer link
      const x1 = from.x + ux * (NODE_R + 2);
      const y1 = from.y + uy * (NODE_R + 2);
      const x2 = to.x - ux * (NODE_R + 7);
      const y2 = to.y - uy * (NODE_R + 7);

      const isTraced = tracedEdges.has(`${edge.childId}->${edge.parentId}`);
      const isMerged = lastEdge && lastEdge.childRoot === edge.childId && lastEdge.parentRoot === edge.parentId;

      const classes = ['parent-link'];
      let markerId = 'arrow-default';
      if (isTraced) {
        classes.push('is-traced');
        markerId = 'arrow-trace';
      } else if (isMerged) {
        classes.push('is-merged');
        markerId = 'arrow-merged';
      }

      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      const curveOffset = Math.abs(dx) > 40 ? 12 : 0;
      const cx = midX - uy * curveOffset;
      const cy = midY + ux * curveOffset;

      edgeLayer.appendChild(createSvgElement('path', {
        d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`,
        class: classes.join(' '),
        'marker-end': `url(#${markerId})`,
      }));
    }

    for (const node of layout.nodes) {
      const isTraced = tracedNodes.has(node.id);
      const isMergedChild = lastEdge && lastEdge.childRoot === node.id;
      const isMergedParent = lastEdge && lastEdge.parentRoot === node.id;

      const classes = ['dsu-node'];
      if (node.isRoot) classes.push('is-root');
      if (isTraced) classes.push('is-traced');
      if (isMergedChild || isMergedParent) classes.push('is-merged');

      const group = createSvgElement('g', {
        class: classes.join(' '),
        transform: `translate(${node.x.toFixed(1)}, ${node.y.toFixed(1)})`,
        role: 'button',
        tabindex: '0',
        'aria-label': `Node ${node.id}${node.isRoot ? ', root leader' : `, parent ${node.parent}`}, rank ${node.rank}, size ${node.size}`,
      });

      if (node.isRoot) {
        group.appendChild(createSvgElement('circle', {
          r: NODE_R + 7,
          class: 'root-halo',
        }));

        const pill = createSvgElement('rect', {
          x: -22,
          y: -NODE_R - 23,
          width: 44,
          height: 15,
          rx: 7.5,
          class: 'root-pill',
        });
        const pillText = createSvgElement('text', {
          x: 0,
          y: -NODE_R - 12.5,
          class: 'root-pill-text',
          'text-anchor': 'middle',
        });
        pillText.textContent = 'ROOT';
        group.appendChild(pill);
        group.appendChild(pillText);
      }

      group.appendChild(createSvgElement('circle', {
        r: NODE_R,
        class: 'node-circle',
      }));

      const label = createSvgElement('text', {
        x: 0,
        y: -1,
        class: 'node-id-text',
        'text-anchor': 'middle',
      });
      label.textContent = String(node.id);
      group.appendChild(label);

      const meta = createSvgElement('text', {
        x: 0,
        y: 13,
        class: 'node-meta-text',
        'text-anchor': 'middle',
      });
      meta.textContent = node.isRoot ? `r${node.rank}·s${node.size}` : `p→${node.parent}`;
      group.appendChild(meta);

      const handleNodeSelect = () => {
        if (pickToggle === 'u') {
          selectU.value = String(node.id);
          pickToggle = 'v';
        } else {
          selectV.value = String(node.id);
          pickToggle = 'u';
        }
        const trace = dsu.findWithTrace(node.id);
        setStatus(
          `find(${node.id}) → root ${trace.root} in ${trace.steps} hop${trace.steps === 1 ? '' : 's'} (path: ${trace.path.join(' → ')})`,
          'trace',
        );
        render();
      };

      group.addEventListener('click', handleNodeSelect);
      group.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleNodeSelect();
        }
      });

      nodeLayer.appendChild(group);
    }

    forestSvg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
    forestSvg.replaceChildren(defs, edgeLayer, nodeLayer);
  };

  const renderCheckpoints = (state) => {
    const cps = dsu.getCheckpoints();
    if (cps.length === 0) {
      checkpointStack.replaceChildren(
        createHtmlElement('p', 'empty-state', 'No checkpoints saved yet. Save a snapshot before merging to enable instant rollback.'),
      );
      return;
    }

    const cards = cps.slice().reverse().map((cp) => {
      const isCurrent = cp.historyIndex === state.historyDepth;
      const undoCount = state.historyDepth - cp.historyIndex;

      const card = createHtmlElement('article', `checkpoint-card${isCurrent ? ' is-active' : ''}`);
      const header = createHtmlElement('div', 'checkpoint-card-head');
      const titleWrap = createHtmlElement('div', 'checkpoint-title-wrap');
      titleWrap.appendChild(createHtmlElement('span', 'checkpoint-id', `CP #${cp.id}`));
      titleWrap.appendChild(createHtmlElement('strong', 'checkpoint-label', cp.label));
      header.appendChild(titleWrap);

      if (isCurrent) {
        header.appendChild(createHtmlElement('span', 'checkpoint-state-badge is-current', 'ACTIVE'));
      } else {
        header.appendChild(createHtmlElement('span', 'checkpoint-state-badge', `-${undoCount} op${undoCount === 1 ? '' : 's'}`));
      }

      const meta = createHtmlElement('div', 'checkpoint-meta');
      meta.appendChild(createHtmlElement('span', '', `Depth ${cp.historyIndex}`));
      meta.appendChild(createHtmlElement('span', '', `${cp.components} component${cp.components === 1 ? '' : 's'}`));

      const restoreBtn = createHtmlElement('button', 'btn btn-card-restore', isCurrent ? 'Current State' : 'Restore');
      restoreBtn.type = 'button';
      restoreBtn.disabled = isCurrent;
      restoreBtn.addEventListener('click', () => {
        const reverted = dsu.rollback(cp.historyIndex);
        setStatus(
          `Rolled back ${reverted} union${reverted === 1 ? '' : 's'} to CP #${cp.id} (“${cp.label}”). Components: ${dsu.getComponentCount()}.`,
          'rollback',
        );
        render();
      });

      const footer = createHtmlElement('div', 'checkpoint-card-foot');
      footer.appendChild(meta);
      footer.appendChild(restoreBtn);

      card.appendChild(header);
      card.appendChild(footer);
      return card;
    });

    checkpointStack.replaceChildren(...cards);
  };

  const renderHistory = () => {
    const history = dsu.getHistory();
    if (history.length === 0) {
      historyList.replaceChildren(
        createHtmlElement('li', 'history-empty', 'Undo stack is empty (all nodes at initial state).'),
      );
      return;
    }

    const items = history.slice().reverse().map((entry, revIdx) => {
      const stackIndex = history.length - revIdx;
      const li = createHtmlElement('li', 'history-item');
      li.appendChild(createHtmlElement('span', 'history-step', `#${stackIndex}`));
      const desc = entry.rankIncreased
        ? `union(${entry.a}, ${entry.b}): parent[${entry.childRoot}] ← ${entry.parentRoot} (rank ${entry.prevParentRank}→${entry.prevParentRank + 1})`
        : `union(${entry.a}, ${entry.b}): parent[${entry.childRoot}] ← ${entry.parentRoot}`;
      li.appendChild(createHtmlElement('span', 'history-desc', desc));
      return li;
    });

    historyList.replaceChildren(...items);
  };

  const renderArraysTable = (state) => {
    const rows = [
      { label: 'node i', values: Array.from({ length: state.nodeCount }, (_, i) => i), kind: 'index' },
      { label: 'parent[i]', values: state.parent, kind: 'parent' },
      { label: 'rank[i]', values: state.rank, kind: 'rank' },
      { label: 'size[i]', values: state.size, kind: 'size' },
    ];

    const trs = rows.map((row) => {
      const tr = createHtmlElement('tr', `array-row is-${row.kind}`);
      const th = createHtmlElement('th', '', row.label);
      th.scope = 'row';
      tr.appendChild(th);
      row.values.forEach((val, idx) => {
        const isRoot = state.parent[idx] === idx;
        const td = createHtmlElement('td', isRoot ? 'is-root-cell' : '', String(val));
        tr.appendChild(td);
      });
      return tr;
    });

    arrayTableBody.replaceChildren(...trs);
  };

  const renderComponentChips = () => {
    const groups = dsu.getComponents();
    const chips = groups.map((group) => {
      const chip = createHtmlElement('span', 'component-chip');
      chip.appendChild(createHtmlElement('span', 'chip-leader', `R${group.root}`));
      chip.appendChild(createHtmlElement('span', 'chip-members', `{${group.members.join(', ')}}`));
      return chip;
    });
    componentChips.replaceChildren(...chips);
  };

  const render = () => {
    const state = dsu.getState();
    componentCountBadge.textContent = `${state.components} Component${state.components === 1 ? '' : 's'}`;
    metricNodes.textContent = String(state.nodeCount);
    metricMaxHeight.textContent = String(state.maxHeight);
    metricHistoryDepth.textContent = String(state.historyDepth);
    metricCheckpoints.textContent = String(state.checkpointCount);

    btnUndo.disabled = state.historyDepth === 0;
    const cps = dsu.getCheckpoints();
    const hasEarlierCheckpoint = cps.some((cp) => cp.historyIndex < state.historyDepth);
    btnRollbackLatest.disabled = !hasEarlierCheckpoint;

    renderForest(state);
    renderCheckpoints(state);
    renderHistory();
    renderArraysTable(state);
    renderComponentChips();
  };

  populateNodeSelectors();
  render();
  setStatus('Loaded demo forest with 2 saved checkpoints. Click any node to trace find(x), or run union(u, v).', 'info');

  btnUnion.addEventListener('click', () => {
    const u = Number.parseInt(selectU.value, 10);
    const v = Number.parseInt(selectV.value, 10);
    const merged = dsu.union(u, v);
    if (!merged) {
      const root = dsu.find(u);
      const reason = u === v ? 'self-loop' : 'already in the same component';
      setStatus(`No-op union(${u}, ${v}) — ${reason} (root ${root}). Undo stack unchanged.`, 'warn');
    } else {
      const edge = dsu.getState().lastMergedEdge;
      const rankNote = edge.rankIncreased ? ' (equal rank tie → root rank +1)' : '';
      setStatus(
        `Merged (${u}, ${v}): attached root ${edge.childRoot} under root ${edge.parentRoot}${rankNote}. Components: ${dsu.getComponentCount()}.`,
        'success',
      );
    }
    render();
  });

  btnFind.addEventListener('click', () => {
    const u = Number.parseInt(selectU.value, 10);
    const trace = dsu.findWithTrace(u);
    setStatus(
      `find(${u}) → root ${trace.root} in ${trace.steps} hop${trace.steps === 1 ? '' : 's'} (path: ${trace.path.join(' → ')}, no compression).`,
      'trace',
    );
    render();
  });

  btnConnected.addEventListener('click', () => {
    const u = Number.parseInt(selectU.value, 10);
    const v = Number.parseInt(selectV.value, 10);
    const rootU = dsu.find(u);
    const rootV = dsu.find(v);
    const same = rootU === rootV;
    setStatus(
      same
        ? `connected(${u}, ${v}) = true — shared root leader ${rootU} (size ${dsu.getComponentSize(u)}).`
        : `connected(${u}, ${v}) = false — separate leaders ${rootU} and ${rootV}.`,
      same ? 'success' : 'info',
    );
    render();
  });

  btnSnapshot.addEventListener('click', () => {
    const rawLabel = inputCheckpointLabel.value;
    const depth = dsu.snapshot(rawLabel);
    const created = dsu.getCheckpoints().at(-1);
    inputCheckpointLabel.value = '';
    setStatus(`Saved ${created.label} (CP #${created.id}) at undo depth ${depth} with ${created.components} components.`, 'snapshot');
    render();
  });

  btnUndo.addEventListener('click', () => {
    const entry = dsu.undo();
    if (!entry) {
      setStatus('Nothing to undo — forest is already at depth 0.', 'warn');
      return;
    }
    setStatus(
      `Undid union(${entry.a}, ${entry.b}): detached root ${entry.childRoot} from ${entry.parentRoot}. Components: ${dsu.getComponentCount()}.`,
      'rollback',
    );
    render();
  });

  btnRollbackLatest.addEventListener('click', () => {
    const cps = dsu.getCheckpoints();
    const depth = dsu.getHistoryDepth();
    const target = [...cps].reverse().find((cp) => cp.historyIndex < depth);
    if (!target) {
      setStatus('Already at or before the latest saved checkpoint.', 'warn');
      return;
    }
    const reverted = dsu.rollback(target.historyIndex);
    setStatus(
      `Rolled back ${reverted} union${reverted === 1 ? '' : 's'} to CP #${target.id} (“${target.label}”).`,
      'rollback',
    );
    render();
  });

  btnReset.addEventListener('click', () => {
    const count = Number.parseInt(selectNodeCount.value, 10) || 10;
    dsu.reset(count);
    populateNodeSelectors();
    setStatus(`Reset forest to ${count} singleton components.`, 'info');
    render();
  });

  btnLoadDemo.addEventListener('click', () => {
    selectNodeCount.value = '10';
    seedDemoScenario(dsu);
    populateNodeSelectors();
    setStatus('Loaded demo forest with 2 saved checkpoints and multi-level union-by-rank trees.', 'info');
    render();
  });

  selectNodeCount.addEventListener('change', () => {
    const count = Number.parseInt(selectNodeCount.value, 10) || 10;
    dsu.reset(count);
    populateNodeSelectors();
    setStatus(`Reinitialized forest with ${count} singleton components.`, 'info');
    render();
  });

  return { dsu, render };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initUnionFindRollbackApp(document), { once: true });
  } else {
    initUnionFindRollbackApp(document);
  }
}
