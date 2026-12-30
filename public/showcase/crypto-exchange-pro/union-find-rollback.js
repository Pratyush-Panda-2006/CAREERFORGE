/**
 * Crypto Exchange Pro — Rollback Disjoint Set Union (Union-Find) Engine
 *
 * Maintains connected settlement/liquidity wallet clusters with:
 * - Union-by-rank (default) or union-by-size balancing heuristics
 * - NO path compression in find(x), guaranteeing O(log n) height bound
 *   and exact O(1)-per-merge undo stack rollback
 * - O(1) lightweight checkpoint snapshots (stores stack depth, no array clones)
 * - Exact O(k) rollback restoration for k undone merges
 *
 * Zero-conflict isolated module: no external dependencies.
 */

const DEFAULT_DESK_LABELS = Object.freeze([
  'BTC-Spot',
  'ETH-Perp',
  'SOL-Desk',
  'USDC-Vault',
  'ARB-Bridge',
  'MM-Alpha',
  'MM-Beta',
  'Hedge-1',
  'Liq-PoolA',
  'Liq-PoolB',
  'OTCQ-1',
  'OTCQ-2',
  'Clearing-1',
  'Clearing-2',
  'Custody-1',
  'Custody-2',
]);

function assertNonNegativeInteger(value, name) {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, received ${String(value)}`);
  }
}

export class CryptoExchangeProRollbackDsu {
  /**
   * @param {number} size Number of elements (0..size-1)
   * @param {{ strategy?: 'rank' | 'size', labels?: string[] }} [options]
   */
  constructor(size = 8, options = {}) {
    assertNonNegativeInteger(size, 'size');
    const strategy = options.strategy ?? 'rank';
    if (strategy !== 'rank' && strategy !== 'size') {
      throw new RangeError(`strategy must be "rank" or "size", received ${String(strategy)}`);
    }
    if (options.labels !== undefined) {
      if (!Array.isArray(options.labels) || options.labels.length !== size) {
        throw new RangeError(`labels must be an array of length ${size}`);
      }
    }

    this._size = size;
    this._strategy = strategy;
    this._labels = options.labels
      ? options.labels.map((label) => String(label))
      : Array.from({ length: size }, (_, i) => DEFAULT_DESK_LABELS[i] ?? `Node-${i}`);

    this._parent = Array.from({ length: size }, (_, i) => i);
    this._rank = new Array(size).fill(0);
    this._compSize = new Array(size).fill(1);
    this._componentCount = size;

    /** @type {Array<{ child: number, parent: number, prevChildParent: number, prevParentRank: number, prevParentSize: number, prevComponentCount: number, rankIncremented: boolean, requestedA: number, requestedB: number, strategy: 'rank' | 'size' }>} */
    this._history = [];

    /** @type {Array<{ id: number, label: string, historyLength: number, componentCount: number }>} */
    this._checkpoints = [];
    this._nextCheckpointId = 1;

    this._stats = {
      unions: 0,
      merges: 0,
      redundantUnions: 0,
      finds: 0,
      rollbacks: 0,
      rolledBackMerges: 0,
    };
  }

  get size() {
    return this._size;
  }

  get strategy() {
    return this._strategy;
  }

  _assertNode(x, name = 'node') {
    if (!Number.isInteger(x) || x < 0 || x >= this._size) {
      throw new RangeError(`${name} index ${String(x)} out of bounds [0, ${Math.max(this._size - 1, -1)}]`);
    }
  }

  /**
   * Finds the root leader of element x WITHOUT path compression.
   * Preserves parent pointers so rollback remains strictly reversible in O(1)/merge.
   * Time complexity: O(log n) worst-case guaranteed by union-by-rank/size.
   *
   * @param {number} x
   * @returns {number} root leader index
   */
  find(x) {
    this._assertNode(x, 'find');
    this._stats.finds += 1;
    let cur = x;
    while (this._parent[cur] !== cur) {
      cur = this._parent[cur];
    }
    return cur;
  }

  /**
   * Returns the full traversal path from x up to its root leader (without mutating pointers).
   *
   * @param {number} x
   * @returns {number[]}
   */
  getPathToRoot(x) {
    this._assertNode(x, 'getPathToRoot');
    const path = [x];
    let cur = x;
    while (this._parent[cur] !== cur) {
      cur = this._parent[cur];
      path.push(cur);
    }
    return path;
  }

  /**
   * Checks whether two elements belong to the same connected component.
   *
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  connected(a, b) {
    this._assertNode(a, 'a');
    this._assertNode(b, 'b');
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing a and b using union-by-rank or union-by-size.
   * Self-loops and redundant unions are idempotent no-ops and do not push to the undo stack.
   *
   * @param {number} a
   * @param {number} b
   * @returns {boolean} true if two distinct components were merged, false otherwise
   */
  union(a, b) {
    this._assertNode(a, 'a');
    this._assertNode(b, 'b');
    this._stats.unions += 1;

    const rootA = this.find(a);
    const rootB = this.find(b);

    if (rootA === rootB) {
      this._stats.redundantUnions += 1;
      return false;
    }

    let parentRoot = rootA;
    let childRoot = rootB;

    if (this._strategy === 'rank') {
      if (this._rank[rootA] < this._rank[rootB]) {
        parentRoot = rootB;
        childRoot = rootA;
      }
    } else {
      if (this._compSize[rootA] < this._compSize[rootB]) {
        parentRoot = rootB;
        childRoot = rootA;
      }
    }

    const prevParentRank = this._rank[parentRoot];
    const prevParentSize = this._compSize[parentRoot];
    const prevComponentCount = this._componentCount;
    let rankIncremented = false;

    this._parent[childRoot] = parentRoot;
    this._compSize[parentRoot] += this._compSize[childRoot];

    if (this._strategy === 'rank' && this._rank[parentRoot] === this._rank[childRoot]) {
      this._rank[parentRoot] += 1;
      rankIncremented = true;
    } else if (this._strategy === 'size' && this._rank[parentRoot] < this._rank[childRoot] + 1) {
      // Keep rank accurate as upper bound on height for inspection even in size mode
      this._rank[parentRoot] = this._rank[childRoot] + 1;
      rankIncremented = true;
    }

    this._componentCount -= 1;
    this._stats.merges += 1;

    this._history.push({
      child: childRoot,
      parent: parentRoot,
      prevChildParent: childRoot,
      prevParentRank,
      prevParentSize,
      prevComponentCount,
      rankIncremented,
      requestedA: a,
      requestedB: b,
      strategy: this._strategy,
    });

    return true;
  }

  /**
   * Captures an O(1) rollback checkpoint referencing the current undo stack depth.
   * No arrays are cloned.
   *
   * @param {string} [label]
   * @returns {number} Checkpoint handle (undo stack depth at snapshot time)
   */
  snapshot(label = '') {
    const historyLength = this._history.length;
    const id = this._nextCheckpointId++;
    const cleanLabel = typeof label === 'string' && label.trim().length > 0
      ? label.trim()
      : `Checkpoint #${id}`;

    this._checkpoints.push({
      id,
      label: cleanLabel,
      historyLength,
      componentCount: this._componentCount,
    });

    return historyLength;
  }

  /**
   * Rolls back the DSU state to the specified checkpoint (undo stack depth).
   * If checkpoint is omitted, rolls back to the latest saved checkpoint.
   * Preserves checkpoints at or before the target depth so callers can branch repeatedly.
   *
   * @param {number} [checkpoint] Target undo stack depth in [0, history.length]
   * @returns {number} Number of union merges undone
   */
  rollback(checkpoint) {
    let targetDepth;
    if (checkpoint === undefined) {
      if (this._checkpoints.length === 0) {
        return 0;
      }
      targetDepth = this._checkpoints[this._checkpoints.length - 1].historyLength;
    } else {
      if (!Number.isInteger(checkpoint) || checkpoint < 0 || checkpoint > this._history.length) {
        throw new RangeError(
          `checkpoint must be an integer in [0, ${this._history.length}], received ${String(checkpoint)}`,
        );
      }
      targetDepth = checkpoint;
    }

    let undone = 0;
    while (this._history.length > targetDepth) {
      const record = this._history.pop();
      this._parent[record.child] = record.prevChildParent;
      this._rank[record.parent] = record.prevParentRank;
      this._compSize[record.parent] = record.prevParentSize;
      this._componentCount = record.prevComponentCount;
      undone += 1;
    }

    // Discard checkpoints strictly ahead of the restored timeline depth
    while (
      this._checkpoints.length > 0 &&
      this._checkpoints[this._checkpoints.length - 1].historyLength > targetDepth
    ) {
      this._checkpoints.pop();
    }

    this._stats.rollbacks += 1;
    this._stats.rolledBackMerges += undone;
    return undone;
  }

  /**
   * Convenience method to undo exactly one merge (if history is non-empty).
   *
   * @returns {object | null} The undone mutation record, or null if stack was empty
   */
  undoLast() {
    if (this._history.length === 0) return null;
    const record = this._history[this._history.length - 1];
    this.rollback(this._history.length - 1);
    return { ...record };
  }

  /**
   * @returns {number} Current count of disjoint connected components
   */
  getComponentCount() {
    return this._componentCount;
  }

  getLabel(x) {
    this._assertNode(x, 'getLabel');
    return this._labels[x];
  }

  getParent(x) {
    this._assertNode(x, 'getParent');
    return this._parent[x];
  }

  getRank(x) {
    this._assertNode(x, 'getRank');
    return this._rank[x];
  }

  getComponentSize(x) {
    this._assertNode(x, 'getComponentSize');
    const root = this.find(x);
    return this._compSize[root];
  }

  getDepth(x) {
    this._assertNode(x, 'getDepth');
    let depth = 0;
    let cur = x;
    while (this._parent[cur] !== cur) {
      cur = this._parent[cur];
      depth += 1;
    }
    return depth;
  }

  getMaxDepth() {
    let maxDepth = 0;
    for (let i = 0; i < this._size; i++) {
      const depth = this.getDepth(i);
      if (depth > maxDepth) maxDepth = depth;
    }
    return maxDepth;
  }

  getHeightBound() {
    if (this._size <= 1) return 0;
    return Math.floor(Math.log2(this._size));
  }

  getParentArray() {
    return this._parent.slice();
  }

  getRankArray() {
    return this._rank.slice();
  }

  getSizeArray() {
    return this._compSize.slice();
  }

  getHistory() {
    return this._history.map((entry) => ({ ...entry }));
  }

  getCheckpoints() {
    return this._checkpoints.map((cp) => ({ ...cp }));
  }

  /**
   * Groups all elements by root leader for UI and diagnostics.
   *
   * @returns {Array<{ leader: number, label: string, rank: number, size: number, members: number[] }>}
   */
  getComponents() {
    const groups = new Map();
    for (let i = 0; i < this._size; i++) {
      let root = i;
      while (this._parent[root] !== root) {
        root = this._parent[root];
      }
      if (!groups.has(root)) {
        groups.set(root, {
          leader: root,
          label: this._labels[root],
          rank: this._rank[root],
          size: this._compSize[root],
          members: [],
        });
      }
      groups.get(root).members.push(i);
    }
    return Array.from(groups.values()).sort((a, b) => b.size - a.size || a.leader - b.leader);
  }

  getStats() {
    return {
      size: this._size,
      components: this._componentCount,
      strategy: this._strategy,
      unions: this._stats.unions,
      merges: this._stats.merges,
      redundantUnions: this._stats.redundantUnions,
      finds: this._stats.finds,
      rollbacks: this._stats.rollbacks,
      rolledBackMerges: this._stats.rolledBackMerges,
      historyDepth: this._history.length,
      checkpointCount: this._checkpoints.length,
      maxDepth: this.getMaxDepth(),
      heightBound: this.getHeightBound(),
    };
  }
}

/* ============================================================================
 * Interactive SVG Forest Visualizer Controller (Browser Only)
 * ============================================================================ */

if (typeof document !== 'undefined') {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const ui = {
    componentCountBadge: document.getElementById('component-count-badge'),
    strategyBadge: document.getElementById('strategy-badge'),
    statusBanner: document.getElementById('status-banner'),
    nodeUSelect: document.getElementById('node-u-select'),
    nodeVSelect: document.getElementById('node-v-select'),
    unionBtn: document.getElementById('union-btn'),
    findBtn: document.getElementById('find-btn'),
    checkpointLabelInput: document.getElementById('checkpoint-label-input'),
    checkpointBtn: document.getElementById('checkpoint-btn'),
    rollbackBtn: document.getElementById('rollback-btn'),
    undoStepBtn: document.getElementById('undo-step-btn'),
    strategySelect: document.getElementById('strategy-select'),
    sizeSelect: document.getElementById('size-select'),
    resetBtn: document.getElementById('reset-btn'),
    presetClearingBtn: document.getElementById('preset-clearing-btn'),
    presetBalancedBtn: document.getElementById('preset-balanced-btn'),
    presetRollbackBtn: document.getElementById('preset-rollback-btn'),
    metricComponents: document.getElementById('metric-components'),
    metricNodes: document.getElementById('metric-nodes'),
    metricCheckpoints: document.getElementById('metric-checkpoints'),
    metricHistory: document.getElementById('metric-history'),
    metricMaxDepth: document.getElementById('metric-max-depth'),
    metricHeightBound: document.getElementById('metric-height-bound'),
    metricRedundant: document.getElementById('metric-redundant'),
    metricRollbacks: document.getElementById('metric-rollbacks'),
    forestSvg: document.getElementById('forest-svg'),
    forestEmpty: document.getElementById('forest-empty'),
    pathTraceReadout: document.getElementById('path-trace-readout'),
    checkpointStack: document.getElementById('checkpoint-stack'),
    componentList: document.getElementById('component-list'),
    undoStackList: document.getElementById('undo-stack-list'),
    activityLog: document.getElementById('activity-log'),
  };

  let dsu = new CryptoExchangeProRollbackDsu(Number(ui.sizeSelect?.value || 8), {
    strategy: ui.strategySelect?.value === 'size' ? 'size' : 'rank',
  });

  let activePathNodes = new Set();
  let activePathEdges = new Set();
  let lastMergedEdge = null;
  let clickPickSlot = 'u';
  let activityEntries = [];

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  function setStatus(message, tone = 'info') {
    ui.statusBanner.textContent = message;
    ui.statusBanner.dataset.tone = tone;
    const now = new Date();
    const ts = now.toTimeString().slice(0, 8);
    activityEntries.unshift({ ts, message, tone });
    if (activityEntries.length > 24) activityEntries.length = 24;
  }

  function clearHighlights() {
    activePathNodes = new Set();
    activePathEdges = new Set();
    lastMergedEdge = null;
  }

  function populateNodeSelects() {
    const prevU = Number(ui.nodeUSelect.value);
    const prevV = Number(ui.nodeVSelect.value);
    const optionsU = [];
    const optionsV = [];
    for (let i = 0; i < dsu.size; i++) {
      const text = `${i} · ${dsu.getLabel(i)}`;
      const optU = document.createElement('option');
      optU.value = String(i);
      optU.textContent = text;
      optionsU.push(optU);

      const optV = document.createElement('option');
      optV.value = String(i);
      optV.textContent = text;
      optionsV.push(optV);
    }
    ui.nodeUSelect.replaceChildren(...optionsU);
    ui.nodeVSelect.replaceChildren(...optionsV);
    ui.nodeUSelect.value = String(Number.isInteger(prevU) && prevU >= 0 && prevU < dsu.size ? prevU : 0);
    ui.nodeVSelect.value = String(
      Number.isInteger(prevV) && prevV >= 0 && prevV < dsu.size ? prevV : Math.min(1, dsu.size - 1),
    );
  }

  function computeTreeLayout() {
    const n = dsu.size;
    const parent = dsu.getParentArray();
    const children = Array.from({ length: n }, () => []);
    const roots = [];

    for (let i = 0; i < n; i++) {
      if (parent[i] === i) {
        roots.push(i);
      } else {
        children[parent[i]].push(i);
      }
    }

    const leafSpan = (node) => {
      if (children[node].length === 0) return 1;
      let sum = 0;
      for (const ch of children[node]) sum += leafSpan(ch);
      return sum;
    };

    const nodeRadius = 24;
    const xStep = 94;
    const yStep = 96;
    const treeGap = 36;
    const padX = 48;
    const padY = 58;

    const coords = new Map();
    let maxDepth = 0;
    let cursorX = padX;

    const place = (node, leftX, depth) => {
      if (depth > maxDepth) maxDepth = depth;
      const kids = children[node];
      if (kids.length === 0) {
        coords.set(node, { x: leftX + xStep / 2, y: padY + depth * yStep, depth });
        return leftX + xStep;
      }
      let cur = leftX;
      for (const ch of kids) {
        cur = place(ch, cur, depth + 1);
      }
      const firstX = coords.get(kids[0]).x;
      const lastX = coords.get(kids[kids.length - 1]).x;
      coords.set(node, { x: (firstX + lastX) / 2, y: padY + depth * yStep, depth });
      return cur;
    };

    roots.sort((a, b) => leafSpan(b) - leafSpan(a) || a - b);
    for (const root of roots) {
      cursorX = place(root, cursorX, 0) + treeGap;
    }

    const width = Math.max(760, Math.ceil(cursorX - treeGap + padX));
    const height = Math.max(260, padY + maxDepth * yStep + 76);

    return { width, height, nodeRadius, coords, roots, parent };
  }

  function renderForest() {
    const svg = ui.forestSvg;
    if (dsu.size === 0) {
      svg.replaceChildren();
      ui.forestEmpty.hidden = false;
      return;
    }
    ui.forestEmpty.hidden = true;

    const { width, height, nodeRadius, coords, parent } = computeTreeLayout();
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));

    const defs = svgEl('defs');
    const makeMarker = (id, color) => {
      const marker = svgEl('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '6.5',
        markerHeight: '6.5',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(svgEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: color }));
      return marker;
    };
    defs.appendChild(makeMarker('arrow-default', '#64748b'));
    defs.appendChild(makeMarker('arrow-active', '#f59e0b'));
    defs.appendChild(makeMarker('arrow-merged', '#10b981'));

    const edgesLayer = svgEl('g', { class: 'forest-edges' });
    const nodesLayer = svgEl('g', { class: 'forest-nodes' });

    for (let child = 0; child < dsu.size; child++) {
      const par = parent[child];
      if (par === child) continue;
      const cPos = coords.get(child);
      const pPos = coords.get(par);
      const dx = pPos.x - cPos.x;
      const dy = pPos.y - cPos.y;
      const dist = Math.hypot(dx, dy) || 1;
      const startX = cPos.x + (dx / dist) * (nodeRadius + 2);
      const startY = cPos.y + (dy / dist) * (nodeRadius + 2);
      const endX = pPos.x - (dx / dist) * (nodeRadius + 8);
      const endY = pPos.y - (dy / dist) * (nodeRadius + 8);

      const edgeKey = `${child}->${par}`;
      const isTrace = activePathEdges.has(edgeKey);
      const isMerged = lastMergedEdge === edgeKey;

      const cls = isTrace
        ? 'parent-edge parent-edge--trace'
        : isMerged
          ? 'parent-edge parent-edge--merged'
          : 'parent-edge';

      const markerId = isTrace
        ? 'url(#arrow-active)'
        : isMerged
          ? 'url(#arrow-merged)'
          : 'url(#arrow-default)';

      const line = svgEl('line', {
        x1: startX.toFixed(1),
        y1: startY.toFixed(1),
        x2: endX.toFixed(1),
        y2: endY.toFixed(1),
        class: cls,
        'marker-end': markerId,
      });
      edgesLayer.appendChild(line);
    }

    const selectedU = Number(ui.nodeUSelect.value);
    const selectedV = Number(ui.nodeVSelect.value);

    for (let i = 0; i < dsu.size; i++) {
      const pos = coords.get(i);
      const isRoot = parent[i] === i;
      const isTrace = activePathNodes.has(i);
      const isU = i === selectedU;
      const isV = i === selectedV;

      const groupClasses = ['dsu-node'];
      if (isRoot) groupClasses.push('dsu-node--root');
      if (isTrace) groupClasses.push('dsu-node--trace');
      if (isU) groupClasses.push('dsu-node--sel-u');
      if (isV) groupClasses.push('dsu-node--sel-v');

      const g = svgEl('g', {
        class: groupClasses.join(' '),
        transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `Node ${i} (${dsu.getLabel(i)}), ${isRoot ? 'root leader' : `parent ${parent[i]}`}, rank ${dsu.getRank(i)}, size ${dsu.getComponentSize(i)}`,
      });

      const handleNodePick = () => {
        if (clickPickSlot === 'u') {
          ui.nodeUSelect.value = String(i);
          clickPickSlot = 'v';
          setStatus(`Selected node u = ${i} (${dsu.getLabel(i)}). Click another node to pick v.`, 'info');
        } else {
          ui.nodeVSelect.value = String(i);
          clickPickSlot = 'u';
          setStatus(`Selected node v = ${i} (${dsu.getLabel(i)}). Click Union(u, v) to merge.`, 'info');
        }
        renderAll();
      };

      g.addEventListener('click', handleNodePick);
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleNodePick();
        }
      });

      if (isRoot) {
        g.appendChild(svgEl('circle', { r: String(nodeRadius + 6), class: 'node-leader-halo' }));
        const badge = svgEl('text', { y: String(-(nodeRadius + 12)), class: 'node-leader-tag' });
        badge.textContent = 'LEADER';
        g.appendChild(badge);
      }

      g.appendChild(svgEl('circle', { r: String(nodeRadius), class: 'node-circle' }));

      const idText = svgEl('text', { y: '1', class: 'node-id' });
      idText.textContent = String(i);
      g.appendChild(idText);

      const metaText = svgEl('text', { y: '13', class: 'node-meta' });
      metaText.textContent = isRoot
        ? `r${dsu.getRank(i)}·s${dsu.getSizeArray()[i]}`
        : `p→${parent[i]}`;
      g.appendChild(metaText);

      const labelText = svgEl('text', { y: String(nodeRadius + 15), class: 'node-desk-label' });
      labelText.textContent = dsu.getLabel(i);
      g.appendChild(labelText);

      nodesLayer.appendChild(g);
    }

    svg.replaceChildren(defs, edgesLayer, nodesLayer);
  }

  function renderCheckpoints() {
    const checkpoints = dsu.getCheckpoints();
    const currentDepth = dsu.getHistory().length;

    if (checkpoints.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-hint';
      empty.textContent = 'No checkpoints saved yet. Click "Save Checkpoint" to capture an O(1) rollback snapshot.';
      ui.checkpointStack.replaceChildren(empty);
      return;
    }

    const cards = [];
    for (let i = checkpoints.length - 1; i >= 0; i--) {
      const cp = checkpoints[i];
      const delta = currentDepth - cp.historyLength;
      const card = document.createElement('div');
      card.className = i === checkpoints.length - 1
        ? 'checkpoint-card checkpoint-card--top'
        : 'checkpoint-card';

      const info = document.createElement('div');
      info.className = 'checkpoint-card-info';

      const titleRow = document.createElement('div');
      titleRow.className = 'checkpoint-title-row';

      const title = document.createElement('span');
      title.className = 'checkpoint-title';
      title.textContent = cp.label;

      const depthBadge = document.createElement('span');
      depthBadge.className = 'checkpoint-depth-badge';
      depthBadge.textContent = `depth ${cp.historyLength}`;

      titleRow.append(title, depthBadge);

      const meta = document.createElement('div');
      meta.className = 'checkpoint-meta';
      meta.textContent = `${cp.componentCount} components · ${delta === 0 ? 'current state' : `+${delta} merge${delta === 1 ? '' : 's'} ahead`}`;

      info.append(titleRow, meta);

      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'btn btn-rollback-sm';
      restoreBtn.textContent = delta === 0 ? 'Active' : 'Restore';
      restoreBtn.disabled = delta === 0;
      restoreBtn.addEventListener('click', () => {
        clearHighlights();
        const undone = dsu.rollback(cp.historyLength);
        ui.pathTraceReadout.textContent = 'Rolled back — run Find(u) to inspect updated pointer paths.';
        setStatus(
          `Rolled back to "${cp.label}" (depth ${cp.historyLength}). Undid ${undone} merge${undone === 1 ? '' : 's'} in O(${undone}).`,
          'rollback',
        );
        renderAll();
      });

      card.append(info, restoreBtn);
      cards.push(card);
    }

    ui.checkpointStack.replaceChildren(...cards);
  }

  function renderComponents() {
    const components = dsu.getComponents();
    const cards = components.map((comp) => {
      const card = document.createElement('div');
      card.className = comp.size > 1 ? 'component-pill component-pill--merged' : 'component-pill';

      const head = document.createElement('div');
      head.className = 'component-pill-head';
      head.textContent = `Leader ${comp.leader} (${comp.label})`;

      const sub = document.createElement('div');
      sub.className = 'component-pill-meta';
      sub.textContent = `rank ${comp.rank} · size ${comp.size} · {${comp.members.join(', ')}}`;

      card.append(head, sub);
      return card;
    });
    ui.componentList.replaceChildren(...cards);
  }

  function renderUndoStack() {
    const history = dsu.getHistory();
    if (history.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-hint';
      empty.textContent = 'Undo stack is empty. Every effective union(u, v) pushes one minimal O(1) inverse record.';
      ui.undoStackList.replaceChildren(empty);
      return;
    }

    const rows = [];
    for (let i = history.length - 1; i >= 0; i--) {
      const entry = history[i];
      const row = document.createElement('div');
      row.className = 'undo-entry';

      const idx = document.createElement('span');
      idx.className = 'undo-entry-idx';
      idx.textContent = `#${i + 1}`;

      const desc = document.createElement('span');
      desc.className = 'undo-entry-desc';
      desc.textContent = `parent[${entry.child}] ← ${entry.parent} (req ${entry.requestedA}, ${entry.requestedB})`;

      const meta = document.createElement('span');
      meta.className = 'undo-entry-meta';
      meta.textContent = entry.rankIncremented
        ? `prevRank=${entry.prevParentRank}→+1 · prevSize=${entry.prevParentSize}`
        : `rank unchanged (${entry.prevParentRank}) · prevSize=${entry.prevParentSize}`;

      row.append(idx, desc, meta);
      rows.push(row);
    }

    ui.undoStackList.replaceChildren(...rows);
  }

  function renderActivityLog() {
    const items = activityEntries.map((entry) => {
      const li = document.createElement('li');
      li.className = `activity-item activity-item--${entry.tone}`;

      const time = document.createElement('span');
      time.className = 'activity-time';
      time.textContent = entry.ts;

      const text = document.createElement('span');
      text.textContent = entry.message;

      li.append(time, text);
      return li;
    });
    ui.activityLog.replaceChildren(...items);
  }

  function renderAll() {
    const stats = dsu.getStats();

    ui.componentCountBadge.textContent = String(stats.components);
    ui.strategyBadge.textContent = stats.strategy === 'rank' ? 'Union by Rank' : 'Union by Size';

    ui.metricComponents.textContent = String(stats.components);
    ui.metricNodes.textContent = String(stats.size);
    ui.metricCheckpoints.textContent = String(stats.checkpointCount);
    ui.metricHistory.textContent = String(stats.historyDepth);
    ui.metricMaxDepth.textContent = String(stats.maxDepth);
    ui.metricHeightBound.textContent = `≤ ${stats.heightBound}`;
    ui.metricRedundant.textContent = String(stats.redundantUnions);
    ui.metricRollbacks.textContent = String(stats.rollbacks);

    ui.undoStepBtn.disabled = stats.historyDepth === 0;
    ui.rollbackBtn.disabled = stats.checkpointCount === 0 || (
      stats.checkpointCount === 1 &&
      dsu.getCheckpoints()[0].historyLength === stats.historyDepth
    );

    renderForest();
    renderCheckpoints();
    renderComponents();
    renderUndoStack();
    renderActivityLog();
  }

  function resetForest(size = Number(ui.sizeSelect.value), strategy = ui.strategySelect.value) {
    dsu = new CryptoExchangeProRollbackDsu(size, { strategy });
    clearHighlights();
    populateNodeSelects();
    ui.pathTraceReadout.textContent = 'Run Find(u) to trace parent pointers (no path compression).';
    setStatus(`Initialized ${size} isolated wallet desk nodes using union-by-${strategy}.`, 'info');
    renderAll();
  }

  function loadClearingPreset() {
    const strategy = ui.strategySelect.value;
    ui.sizeSelect.value = '8';
    dsu = new CryptoExchangeProRollbackDsu(8, { strategy });
    clearHighlights();
    populateNodeSelects();
    dsu.snapshot('Genesis');
    dsu.union(0, 1);
    dsu.union(2, 3);
    dsu.snapshot('Desk Pairs');
    dsu.union(0, 2);
    dsu.union(4, 5);
    dsu.snapshot('Bridge Linked');
    dsu.union(6, 7);
    lastMergedEdge = `${dsu.getHistory()[dsu.getHistory().length - 1].child}->${dsu.getHistory()[dsu.getHistory().length - 1].parent}`;
    ui.pathTraceReadout.textContent = 'Try Find(3) to observe the 2-hop non-compressed chain to root leader 0.';
    setStatus('Loaded DEX Clearing Clusters scenario with 3 checkpoints saved.', 'success');
    renderAll();
  }

  function loadBalancedPreset() {
    const strategy = ui.strategySelect.value;
    ui.sizeSelect.value = '8';
    dsu = new CryptoExchangeProRollbackDsu(8, { strategy });
    clearHighlights();
    populateNodeSelects();
    dsu.snapshot('Height 0');
    dsu.union(0, 1);
    dsu.union(2, 3);
    dsu.union(4, 5);
    dsu.union(6, 7);
    dsu.snapshot('Height 1 (Pairs)');
    dsu.union(0, 2);
    dsu.union(4, 6);
    dsu.snapshot('Height 2 (Quads)');
    dsu.union(0, 4);
    const last = dsu.getHistory()[dsu.getHistory().length - 1];
    lastMergedEdge = `${last.child}->${last.parent}`;
    ui.pathTraceReadout.textContent = `Worst-case balanced tree: max depth ${dsu.getMaxDepth()} equals ⌊log₂(8)⌋ = ${dsu.getHeightBound()}.`;
    setStatus('Loaded Worst-Case Balanced O(log n) Tree reaching exact height bound 3.', 'success');
    renderAll();
  }

  function loadRollbackDemoPreset() {
    const strategy = ui.strategySelect.value;
    ui.sizeSelect.value = '10';
    dsu = new CryptoExchangeProRollbackDsu(10, { strategy });
    clearHighlights();
    populateNodeSelects();
    dsu.snapshot('Pre-Settlement');
    dsu.union(0, 1);
    dsu.union(1, 2);
    dsu.snapshot('Batch #1 Cleared');
    dsu.union(3, 4);
    dsu.union(5, 6);
    dsu.union(3, 5);
    dsu.snapshot('Batch #2 Cleared');
    dsu.union(7, 8);
    dsu.union(8, 9);
    dsu.union(0, 3);
    const last = dsu.getHistory()[dsu.getHistory().length - 1];
    lastMergedEdge = `${last.child}->${last.parent}`;
    ui.pathTraceReadout.textContent = 'Click "Restore" on any Checkpoint card to jump back in time without cloning arrays.';
    setStatus('Loaded Multi-Step Rollback Demo with 3 checkpoints and 8 undo records.', 'success');
    renderAll();
  }

  ui.unionBtn.addEventListener('click', () => {
    const u = Number(ui.nodeUSelect.value);
    const v = Number(ui.nodeVSelect.value);
    activePathNodes = new Set();
    activePathEdges = new Set();

    const merged = dsu.union(u, v);
    if (merged) {
      const last = dsu.getHistory()[dsu.getHistory().length - 1];
      lastMergedEdge = `${last.child}->${last.parent}`;
      setStatus(
        `union(${u}, ${v}) merged ${last.child} (${dsu.getLabel(last.child)}) → leader ${last.parent} (${dsu.getLabel(last.parent)}). Components: ${dsu.getComponentCount()}.`,
        'success',
      );
    } else {
      lastMergedEdge = null;
      const reason = u === v ? 'self-loop no-op' : `already in component ${dsu.find(u)}`;
      setStatus(`union(${u}, ${v}) skipped (${reason}) — idempotent no-op, undo stack unchanged.`, 'warn');
    }
    renderAll();
  });

  ui.findBtn.addEventListener('click', () => {
    const u = Number(ui.nodeUSelect.value);
    const path = dsu.getPathToRoot(u);
    const root = dsu.find(u);
    lastMergedEdge = null;
    activePathNodes = new Set(path);
    activePathEdges = new Set();
    for (let i = 0; i < path.length - 1; i++) {
      activePathEdges.add(`${path[i]}->${path[i + 1]}`);
    }
    const hops = path.length - 1;
    ui.pathTraceReadout.textContent = `find(${u}) → root ${root} (${dsu.getLabel(root)}) via [${path.join(' → ')}] (${hops} hop${hops === 1 ? '' : 's'}, pointers NOT compressed)`;
    setStatus(`Traced find(${u}) in ${hops} hop${hops === 1 ? '' : 's'}. Leader is ${root} (${dsu.getLabel(root)}).`, 'info');
    renderAll();
  });

  ui.checkpointBtn.addEventListener('click', () => {
    const label = ui.checkpointLabelInput.value;
    const handle = dsu.snapshot(label);
    const cp = dsu.getCheckpoints()[dsu.getCheckpoints().length - 1];
    ui.checkpointLabelInput.value = '';
    setStatus(`Saved "${cp.label}" at undo depth ${handle} (${cp.componentCount} components) in O(1).`, 'info');
    renderAll();
  });

  ui.rollbackBtn.addEventListener('click', () => {
    const checkpoints = dsu.getCheckpoints();
    if (checkpoints.length === 0) return;

    const currentDepth = dsu.getHistory().length;
    let target = checkpoints[checkpoints.length - 1];
    if (target.historyLength === currentDepth && checkpoints.length > 1) {
      target = checkpoints[checkpoints.length - 2];
    }
    clearHighlights();
    const undone = dsu.rollback(target.historyLength);
    ui.pathTraceReadout.textContent = `Restored "${target.label}" — tree pointers match exact historical state.`;
    setStatus(
      `Rolled back to "${target.label}" (depth ${target.historyLength}). Undid ${undone} merge${undone === 1 ? '' : 's'}.`,
      'rollback',
    );
    renderAll();
  });

  ui.undoStepBtn.addEventListener('click', () => {
    clearHighlights();
    const undone = dsu.undoLast();
    if (!undone) return;
    ui.pathTraceReadout.textContent = `Undid parent[${undone.child}] ← ${undone.parent} (restored rank=${undone.prevParentRank}, size=${undone.prevParentSize}).`;
    setStatus(
      `Stepped back 1 union: split ${undone.child} back from ${undone.parent}. Components: ${dsu.getComponentCount()}.`,
      'rollback',
    );
    renderAll();
  });

  ui.strategySelect.addEventListener('change', () => {
    resetForest(Number(ui.sizeSelect.value), ui.strategySelect.value);
  });

  ui.sizeSelect.addEventListener('change', () => {
    resetForest(Number(ui.sizeSelect.value), ui.strategySelect.value);
  });

  ui.resetBtn.addEventListener('click', () => {
    resetForest(Number(ui.sizeSelect.value), ui.strategySelect.value);
  });

  ui.presetClearingBtn.addEventListener('click', loadClearingPreset);
  ui.presetBalancedBtn.addEventListener('click', loadBalancedPreset);
  ui.presetRollbackBtn.addEventListener('click', loadRollbackDemoPreset);

  // Boot with an engaging initial state that already showcases leader roots & checkpoints
  loadClearingPreset();
}
