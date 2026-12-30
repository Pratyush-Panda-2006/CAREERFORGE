/**
 * Aura Realms — Disjoint Set Union (Union-Find) Engine with Rollback Snapshots.
 *
 * Uses union-by-rank (default) or union-by-size WITHOUT path compression so that
 * every merge modifies at most one parent pointer and can be reverted in O(1) per
 * undone operation while preserving O(log n) worst-case find(x) depth.
 */

export const DEFAULT_SANCTUARIES = Object.freeze([
  'Azure Atoll',
  'St. Barts Cove',
  'Verbier Chalet',
  'Seychelles Reef',
  'Amalfi Cliffside',
  'Kyoto Pavilion',
  'Aspen Ridge',
  'Bora Lagoon',
  'Santorini Caldera',
  'Monaco Harbor',
  'Courchevel Spire',
  'Fiji Sanctuary',
]);

export class LuxuryRealmsRollbackDsu {
  /**
   * @param {number} [size=10] Number of elements indexed 0..size-1.
   * @param {{ strategy?: 'rank' | 'size', labels?: string[] }} [options]
   */
  constructor(size = 10, options = {}) {
    if (!Number.isInteger(size) || size < 0) {
      throw new RangeError(`DSU size must be a non-negative integer, received: ${size}`);
    }

    const strategy = options.strategy ?? 'rank';
    if (strategy !== 'rank' && strategy !== 'size') {
      throw new TypeError(`Unsupported union strategy "${strategy}". Expected "rank" or "size".`);
    }

    this.n = size;
    this.strategy = strategy;
    this.labels = Array.from({ length: size }, (_, idx) => {
      if (Array.isArray(options.labels) && typeof options.labels[idx] === 'string' && options.labels[idx].trim()) {
        return options.labels[idx].trim();
      }
      return DEFAULT_SANCTUARIES[idx] ?? `Estate ${idx}`;
    });

    this.parent = [];
    this.rank = [];
    this.size = [];
    this.componentCount = size;
    this.history = [];
    this.checkpoints = [];
    this._nextCheckpointId = 1;
    this.redundantUnions = 0;
    this.totalRollbacks = 0;
    this.rolledBackSteps = 0;

    this.reset();
  }

  /**
   * Validate that a node index lies within [0, n - 1].
   * @param {number} x
   */
  _assertNode(x) {
    if (!Number.isInteger(x) || x < 0 || x >= this.n) {
      throw new RangeError(`Node index ${x} is out of bounds for DSU of size ${this.n}.`);
    }
  }

  /**
   * Resets the DSU back to n isolated singleton sets and clears history/checkpoints.
   */
  reset() {
    this.parent = Array.from({ length: this.n }, (_, i) => i);
    this.rank = new Array(this.n).fill(0);
    this.size = new Array(this.n).fill(1);
    this.componentCount = this.n;
    this.history = [];
    this.checkpoints = [];
    this._nextCheckpointId = 1;
    this.redundantUnions = 0;
    this.totalRollbacks = 0;
    this.rolledBackSteps = 0;
  }

  /**
   * Finds the root leader of x WITHOUT path compression (O(log n)).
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
   * Finds the root leader of x and returns the exact traversal path.
   * @param {number} x
   * @returns {{ root: number, path: number[], depth: number }}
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
      depth: path.length - 1,
    };
  }

  /**
   * Returns true if a and b belong to the same connected component.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing a and b using union-by-rank (or union-by-size).
   * Self-loops and redundant unions are idempotent no-ops returning false.
   *
   * @param {number} a
   * @param {number} b
   * @returns {boolean} true if two distinct components were merged, false otherwise.
   */
  union(a, b) {
    this._assertNode(a);
    this._assertNode(b);

    if (a === b) {
      this.redundantUnions += 1;
      return false;
    }

    let rootA = this.find(a);
    let rootB = this.find(b);
    if (rootA === rootB) {
      this.redundantUnions += 1;
      return false;
    }

    if (this.strategy === 'size') {
      if (this.size[rootA] < this.size[rootB]) {
        const tmp = rootA;
        rootA = rootB;
        rootB = tmp;
      }
    } else if (this.rank[rootA] < this.rank[rootB]) {
      const tmp = rootA;
      rootA = rootB;
      rootB = tmp;
    }

    const prevLeaderRank = this.rank[rootA];
    const prevLeaderSize = this.size[rootA];
    const rankIncremented = this.strategy === 'rank' && this.rank[rootA] === this.rank[rootB];

    this.history.push({
      step: this.history.length + 1,
      leader: rootA,
      follower: rootB,
      prevParent: this.parent[rootB],
      prevLeaderRank,
      prevLeaderSize,
      rankIncremented,
      requestedA: a,
      requestedB: b,
    });

    this.parent[rootB] = rootA;
    this.size[rootA] += this.size[rootB];
    if (rankIncremented) {
      this.rank[rootA] += 1;
    }
    this.componentCount -= 1;
    return true;
  }

  /**
   * Captures the current rollback stack depth as a checkpoint token.
   * @param {string} [label]
   * @returns {number} Integer checkpoint token usable with rollback(checkpoint).
   */
  snapshot(label = '') {
    const step = this.history.length;
    const id = this._nextCheckpointId++;
    const cleanLabel = typeof label === 'string' ? label.trim() : '';

    this.checkpoints.push({
      id,
      step,
      label: cleanLabel || `Checkpoint #${id}`,
      componentCount: this.componentCount,
      maxHeight: this.getMaxHeight(),
    });

    return step;
  }

  /**
   * Rewinds the DSU state to the provided checkpoint token (or the latest saved
   * checkpoint when omitted). Runs in O(k) time where k is the number of undone merges.
   *
   * @param {number} [checkpoint]
   * @returns {number} Number of merge operations rolled back.
   */
  rollback(checkpoint) {
    let target = checkpoint;

    if (target === undefined) {
      if (this.checkpoints.length > 0) {
        const top = this.checkpoints[this.checkpoints.length - 1];
        target = top.step;
      } else {
        target = 0;
      }
    }

    if (!Number.isInteger(target) || target < 0 || target > this.history.length) {
      throw new RangeError(
        `Invalid checkpoint ${target}. Expected integer in [0, ${this.history.length}].`,
      );
    }

    let undone = 0;
    while (this.history.length > target) {
      const frame = this.history.pop();
      this.parent[frame.follower] = frame.prevParent;
      this.rank[frame.leader] = frame.prevLeaderRank;
      this.size[frame.leader] = frame.prevLeaderSize;
      this.componentCount += 1;
      undone += 1;
    }

    // Discard checkpoints captured strictly after the restored step; keep checkpoints at or before target.
    while (this.checkpoints.length > 0 && this.checkpoints[this.checkpoints.length - 1].step > target) {
      this.checkpoints.pop();
    }

    if (undone > 0) {
      this.totalRollbacks += 1;
      this.rolledBackSteps += undone;
    }

    return undone;
  }

  /**
   * Reverts a single most recent union merge in O(1) time.
   * @returns {object | null} The undone merge record, or null if nothing to undo.
   */
  undo() {
    if (this.history.length === 0) {
      return null;
    }
    const frame = this.history.pop();
    this.parent[frame.follower] = frame.prevParent;
    this.rank[frame.leader] = frame.prevLeaderRank;
    this.size[frame.leader] = frame.prevLeaderSize;
    this.componentCount += 1;

    while (this.checkpoints.length > 0 && this.checkpoints[this.checkpoints.length - 1].step > this.history.length) {
      this.checkpoints.pop();
    }

    this.totalRollbacks += 1;
    this.rolledBackSteps += 1;
    return { ...frame };
  }

  /**
   * Returns the current number of disjoint connected components.
   * @returns {number}
   */
  getComponentCount() {
    return this.componentCount;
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
   * Returns the stored rank of node x.
   * @param {number} x
   * @returns {number}
   */
  getRank(x) {
    this._assertNode(x);
    return this.rank[x];
  }

  /**
   * Returns the direct parent pointer of node x.
   * @param {number} x
   * @returns {number}
   */
  getParent(x) {
    this._assertNode(x);
    return this.parent[x];
  }

  /**
   * Returns the hop distance from x to its root leader.
   * @param {number} x
   * @returns {number}
   */
  getDepth(x) {
    return this.findWithPath(x).depth;
  }

  /**
   * Returns the maximum tree height across all components in the forest.
   * @returns {number}
   */
  getMaxHeight() {
    let maxDepth = 0;
    for (let i = 0; i < this.n; i += 1) {
      const depth = this.getDepth(i);
      if (depth > maxDepth) {
        maxDepth = depth;
      }
    }
    return maxDepth;
  }

  /**
   * Returns current root leaders in ascending index order.
   * @returns {number[]}
   */
  getRoots() {
    const roots = [];
    for (let i = 0; i < this.n; i += 1) {
      if (this.parent[i] === i) {
        roots.push(i);
      }
    }
    return roots;
  }

  /**
   * Returns all connected components as arrays of node indices grouped by root leader.
   * @returns {number[][]}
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
    return Array.from(groups.keys())
      .sort((a, b) => a - b)
      .map((root) => groups.get(root));
  }

  /**
   * Returns a cloned snapshot of all saved checkpoint entries.
   * @returns {Array<{ id: number, step: number, label: string, componentCount: number, maxHeight: number }>}
   */
  getCheckpoints() {
    return this.checkpoints.map((cp) => ({ ...cp }));
  }

  /**
   * Returns a cloned snapshot of the DSU internal state and telemetry.
   */
  getState() {
    return {
      n: this.n,
      strategy: this.strategy,
      labels: [...this.labels],
      parent: [...this.parent],
      rank: [...this.rank],
      size: [...this.size],
      componentCount: this.componentCount,
      historyDepth: this.history.length,
      maxHeight: this.getMaxHeight(),
      theoreticalMaxHeight: this.n > 1 ? Math.floor(Math.log2(this.n)) : 0,
      redundantUnions: this.redundantUnions,
      totalRollbacks: this.totalRollbacks,
      rolledBackSteps: this.rolledBackSteps,
      checkpoints: this.getCheckpoints(),
      history: this.history.map((frame) => ({ ...frame })),
    };
  }
}

/* ============================================================================
 * Interactive Forest Visualizer Controller (Browser Only)
 * ============================================================================ */

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([key, value]) => {
    el.setAttribute(key, String(value));
  });
  return el;
}

function shortenLabel(label) {
  if (!label) return '';
  const words = label.split(/\s+/);
  if (words[0].length >= 11) {
    return `${words[0].slice(0, 10)}…`;
  }
  return words[0];
}

function layoutForest(dsu) {
  const children = Array.from({ length: dsu.n }, () => []);
  const roots = [];

  for (let i = 0; i < dsu.n; i += 1) {
    if (dsu.parent[i] === i) {
      roots.push(i);
    } else {
      children[dsu.parent[i]].push(i);
    }
  }

  const slotWidth = 86;
  const levelHeight = 92;
  const treeGap = 32;
  const padX = 28;
  const topY = 58;

  const subtreeWidth = (node) => {
    if (children[node].length === 0) {
      return 1;
    }
    return children[node].reduce((sum, child) => sum + subtreeWidth(child), 0);
  };

  const positions = new Map();
  const lanes = [];
  let maxDepth = 0;
  let cursorX = padX;

  roots.forEach((root) => {
    const units = subtreeWidth(root);
    const widthPx = Math.max(units * slotWidth, 92);
    const laneStartX = cursorX;
    let leafCursor = laneStartX + (widthPx - units * slotWidth) / 2;

    const place = (node, depth) => {
      if (depth > maxDepth) maxDepth = depth;
      const kids = children[node];
      if (kids.length === 0) {
        const x = leafCursor + slotWidth / 2;
        leafCursor += slotWidth;
        positions.set(node, { x, y: topY + depth * levelHeight, depth });
        return x;
      }
      const childXs = kids.map((child) => place(child, depth + 1));
      const x = (childXs[0] + childXs[childXs.length - 1]) / 2;
      positions.set(node, { x, y: topY + depth * levelHeight, depth });
      return x;
    };

    place(root, 0);
    lanes.push({
      root,
      x: laneStartX,
      y: 16,
      width: widthPx,
      size: dsu.size[root],
    });
    cursorX += widthPx + treeGap;
  });

  const totalWidth = Math.max(640, cursorX - treeGap + padX);
  const totalHeight = Math.max(330, topY + (maxDepth + 1) * levelHeight + 36);
  lanes.forEach((lane) => {
    lane.height = totalHeight - 32;
  });

  return { positions, lanes, totalWidth, totalHeight };
}

function initShowcase() {
  const rootApp = document.getElementById('dsu-app');
  if (!rootApp) return;

  const els = {
    compBadgeValue: document.getElementById('component-count-value'),
    strategyPill: document.getElementById('strategy-pill'),
    metricNodes: document.getElementById('metric-nodes'),
    metricHistory: document.getElementById('metric-history'),
    metricHeight: document.getElementById('metric-height'),
    metricRedundant: document.getElementById('metric-redundant'),
    metricRollbacks: document.getElementById('metric-rollbacks'),
    nodeUSelect: document.getElementById('node-u-select'),
    nodeVSelect: document.getElementById('node-v-select'),
    unionBtn: document.getElementById('union-btn'),
    findBtn: document.getElementById('check-connected-btn'),
    checkpointInput: document.getElementById('checkpoint-label-input'),
    snapshotBtn: document.getElementById('snapshot-btn'),
    undoBtn: document.getElementById('undo-btn'),
    rollbackBtn: document.getElementById('rollback-latest-btn'),
    sizeSelect: document.getElementById('size-select'),
    strategySelect: document.getElementById('strategy-select'),
    presetAllianceBtn: document.getElementById('preset-alliance-btn'),
    presetRedundantBtn: document.getElementById('preset-redundant-btn'),
    resetBtn: document.getElementById('reset-btn'),
    statusBanner: document.getElementById('status-banner'),
    forestSvg: document.getElementById('forest-svg'),
    traceReadout: document.getElementById('trace-readout'),
    checkpointStack: document.getElementById('checkpoint-stack'),
    checkpointCountPill: document.getElementById('checkpoint-count-pill'),
    tableBody: document.getElementById('state-table-body'),
    opLog: document.getElementById('operation-log'),
  };

  let dsu = new LuxuryRealmsRollbackDsu(Number(els.sizeSelect.value), {
    strategy: els.strategySelect.value,
  });
  let tracedNodes = new Set();
  let tracedEdges = new Set();
  let activeTraceText = 'Select Find & Trace or click a node in the forest to inspect its root traversal.';
  let logEntries = [];

  const pushLog = (kind, message) => {
    logEntries.unshift({
      kind,
      message,
      step: dsu.history.length,
    });
    if (logEntries.length > 24) {
      logEntries.length = 24;
    }
  };

  const setStatus = (message, tone = 'default') => {
    els.statusBanner.textContent = message;
    els.statusBanner.className = 'status-banner';
    if (tone === 'ok') els.statusBanner.classList.add('status-banner--ok');
    if (tone === 'warn') els.statusBanner.classList.add('status-banner--warn');
    if (tone === 'rollback') els.statusBanner.classList.add('status-banner--rollback');
  };

  const populateNodeSelectors = () => {
    const prevU = Number(els.nodeUSelect.value);
    const prevV = Number(els.nodeVSelect.value);

    const buildOptions = (selectEl) => {
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < dsu.n; i += 1) {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `${i} · ${dsu.labels[i]}`;
        fragment.appendChild(opt);
      }
      selectEl.replaceChildren(fragment);
    };

    buildOptions(els.nodeUSelect);
    buildOptions(els.nodeVSelect);

    els.nodeUSelect.value = String(prevU >= 0 && prevU < dsu.n ? prevU : 0);
    els.nodeVSelect.value = String(prevV >= 0 && prevV < dsu.n ? prevV : Math.min(1, dsu.n - 1));
  };

  const traceNode = (nodeId) => {
    const { root, path, depth } = dsu.findWithPath(nodeId);
    tracedNodes = new Set(path);
    tracedEdges = new Set();
    for (let i = 0; i < path.length - 1; i += 1) {
      tracedEdges.add(`${path[i]}->${path[i + 1]}`);
    }
    const chain = path.map((id) => `${id}(${shortenLabel(dsu.labels[id])})`).join(' -> ');
    activeTraceText = `find(${nodeId}) = ${root}  |  hops: ${depth}  |  path: ${chain}`;
    setStatus(`Traced find(${nodeId}): root leader is ${root} (${dsu.labels[root]}) in ${depth} hop${depth === 1 ? '' : 's'}.`, 'ok');
    render();
  };

  const renderForest = (state) => {
    const defs = els.forestSvg.querySelector('defs');
    els.forestSvg.replaceChildren();
    if (defs) els.forestSvg.appendChild(defs);

    const { positions, lanes, totalWidth, totalHeight } = layoutForest(dsu);
    els.forestSvg.setAttribute('viewBox', `0 0 ${totalWidth} ${totalHeight}`);
    els.forestSvg.setAttribute('width', String(totalWidth));
    els.forestSvg.setAttribute('height', String(totalHeight));

    const lastFrame = state.history.length > 0 ? state.history[state.history.length - 1] : null;
    const recentEdgeKey = lastFrame ? `${lastFrame.follower}->${lastFrame.leader}` : null;
    const tracedRoot = tracedNodes.size > 0
      ? [...tracedNodes].find((id) => dsu.parent[id] === id)
      : null;

    // 1. Component lanes
    const lanesLayer = createSvgElement('g');
    lanes.forEach((lane) => {
      const rect = createSvgElement('rect', {
        x: lane.x,
        y: lane.y,
        width: lane.width,
        height: lane.height,
        class: tracedRoot === lane.root ? 'component-lane component-lane--highlight' : 'component-lane',
      });
      lanesLayer.appendChild(rect);

      const label = createSvgElement('text', {
        x: lane.x + lane.width / 2,
        y: lane.y + 18,
        'text-anchor': 'middle',
        class: 'lane-label',
      });
      label.textContent = `C${lane.root} · size ${lane.size}`;
      lanesLayer.appendChild(label);
    });
    els.forestSvg.appendChild(lanesLayer);

    // 2. Parent-pointer links (child -> parent)
    const edgesLayer = createSvgElement('g');
    const nodeRadius = 21;
    for (let child = 0; child < state.n; child += 1) {
      const parent = state.parent[child];
      if (parent === child) continue;

      const from = positions.get(child);
      const to = positions.get(parent);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const startX = from.x + (dx / dist) * (nodeRadius + 2);
      const startY = from.y + (dy / dist) * (nodeRadius + 2);
      const endX = to.x - (dx / dist) * (nodeRadius + 6);
      const endY = to.y - (dy / dist) * (nodeRadius + 6);
      const ctrlY = (startY + endY) / 2;

      const key = `${child}->${parent}`;
      const isTraced = tracedEdges.has(key);
      const isRecent = key === recentEdgeKey;

      let edgeClass = 'tree-edge';
      let marker = 'url(#arrow-default)';
      if (isTraced) {
        edgeClass = 'tree-edge tree-edge--trace';
        marker = 'url(#arrow-trace)';
      } else if (isRecent) {
        edgeClass = 'tree-edge tree-edge--recent';
        marker = 'url(#arrow-recent)';
      }

      const path = createSvgElement('path', {
        d: `M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${startX.toFixed(1)} ${ctrlY.toFixed(1)}, ${endX.toFixed(1)} ${ctrlY.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`,
        class: edgeClass,
        'marker-end': marker,
      });
      edgesLayer.appendChild(path);
    }
    els.forestSvg.appendChild(edgesLayer);

    // 3. Nodes
    const nodesLayer = createSvgElement('g');
    for (let i = 0; i < state.n; i += 1) {
      const pos = positions.get(i);
      const isRoot = state.parent[i] === i;
      const isTraced = tracedNodes.has(i);
      const isRecent = Boolean(lastFrame && (lastFrame.leader === i || lastFrame.follower === i));

      const classes = ['tree-node'];
      if (isRoot) classes.push('tree-node--root');
      if (isTraced) classes.push('tree-node--trace');
      if (isRecent) classes.push('tree-node--recent');

      const g = createSvgElement('g', {
        class: classes.join(' '),
        transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `Node ${i} ${dsu.labels[i]}, parent ${state.parent[i]}, rank ${state.rank[i]}, size ${state.size[i]}`,
      });

      if (isRoot) {
        g.appendChild(createSvgElement('circle', { r: nodeRadius + 6, class: 'tree-node__halo' }));
        const crown = createSvgElement('text', { y: -(nodeRadius + 10), class: 'tree-node__crown' });
        crown.textContent = 'ROOT';
        g.appendChild(crown);
      }

      g.appendChild(createSvgElement('circle', { r: nodeRadius, class: 'tree-node__circle' }));

      const idText = createSvgElement('text', { class: 'tree-node__id' });
      idText.textContent = String(i);
      g.appendChild(idText);

      const labelText = createSvgElement('text', { y: nodeRadius + 15, class: 'tree-node__label' });
      labelText.textContent = shortenLabel(dsu.labels[i]);
      g.appendChild(labelText);

      const metaText = createSvgElement('text', { y: nodeRadius + 27, class: 'tree-node__meta' });
      metaText.textContent = state.strategy === 'size' ? `s=${state.size[i]} r=${state.rank[i]}` : `r=${state.rank[i]} s=${state.size[i]}`;
      g.appendChild(metaText);

      g.addEventListener('click', () => traceNode(i));
      g.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          traceNode(i);
        }
      });

      nodesLayer.appendChild(g);
    }
    els.forestSvg.appendChild(nodesLayer);
  };

  const renderCheckpoints = (state) => {
    const cps = [...state.checkpoints].reverse();
    els.checkpointCountPill.textContent = `${cps.length} saved`;
    els.checkpointStack.replaceChildren();

    if (cps.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'checkpoint-stack-empty';
      empty.textContent = 'No checkpoints captured yet. Click "Checkpoint" to pin the current forest state.';
      els.checkpointStack.appendChild(empty);
    } else {
      cps.forEach((cp, idx) => {
        const card = document.createElement('article');
        const isHead = idx === 0 && cp.step === state.historyDepth;
        card.className = isHead ? 'checkpoint-card checkpoint-card--head' : 'checkpoint-card';

        const top = document.createElement('div');
        top.className = 'checkpoint-card__top';
        const title = document.createElement('h3');
        title.className = 'checkpoint-card__title';
        title.textContent = cp.label;
        const stepBadge = document.createElement('span');
        stepBadge.className = 'checkpoint-card__step';
        stepBadge.textContent = `step ${cp.step}`;
        top.append(title, stepBadge);

        const stats = document.createElement('div');
        stats.className = 'checkpoint-card__stats';
        const cSpan = document.createElement('span');
        cSpan.textContent = `components: ${cp.componentCount}`;
        const hSpan = document.createElement('span');
        hSpan.textContent = `height: ${cp.maxHeight}`;
        stats.append(cSpan, hSpan);

        const actions = document.createElement('div');
        actions.className = 'checkpoint-card__actions';
        const delta = state.historyDepth - cp.step;
        const deltaText = document.createElement('span');
        deltaText.className = 'checkpoint-card__delta';
        deltaText.textContent = delta === 0 ? 'Matches current state' : `+${delta} merge${delta === 1 ? '' : 's'} ahead`;

        const rbBtn = document.createElement('button');
        rbBtn.type = 'button';
        rbBtn.className = 'checkpoint-card__btn';
        rbBtn.textContent = 'Rollback Here';
        rbBtn.disabled = delta === 0;
        rbBtn.addEventListener('click', () => {
          const undone = dsu.rollback(cp.step);
          tracedNodes.clear();
          tracedEdges.clear();
          activeTraceText = `Restored "${cp.label}" (step ${cp.step}). Undid ${undone} merge${undone === 1 ? '' : 's'}.`;
          pushLog('rollback', `rollback("${cp.label}" @ step ${cp.step}) — undone ${undone}`);
          setStatus(`Rolled back to "${cp.label}" (step ${cp.step}); ${dsu.getComponentCount()} active components.`, 'rollback');
          render();
        });

        actions.append(deltaText, rbBtn);
        card.append(top, stats, actions);
        els.checkpointStack.appendChild(card);
      });
    }

    // Base state card at step 0
    const baseCard = document.createElement('article');
    baseCard.className = 'checkpoint-card checkpoint-card--base';
    const bTop = document.createElement('div');
    bTop.className = 'checkpoint-card__top';
    const bTitle = document.createElement('h3');
    bTitle.className = 'checkpoint-card__title';
    bTitle.textContent = 'Initial Singleton Forest';
    const bStep = document.createElement('span');
    bStep.className = 'checkpoint-card__step';
    bStep.textContent = 'step 0';
    bTop.append(bTitle, bStep);

    const bActions = document.createElement('div');
    bActions.className = 'checkpoint-card__actions';
    const bInfo = document.createElement('span');
    bInfo.className = 'checkpoint-card__delta';
    bInfo.textContent = `${state.n} isolated estates`;

    const bBtn = document.createElement('button');
    bBtn.type = 'button';
    bBtn.className = 'checkpoint-card__btn';
    bBtn.textContent = 'Rewind to 0';
    bBtn.disabled = state.historyDepth === 0;
    bBtn.addEventListener('click', () => {
      const undone = dsu.rollback(0);
      tracedNodes.clear();
      tracedEdges.clear();
      activeTraceText = `Rewound all ${undone} merge${undone === 1 ? '' : 's'} back to singleton forest.`;
      pushLog('rollback', `rollback(0) — undone ${undone}`);
      setStatus(`Rewound to step 0; all ${dsu.getComponentCount()} components restored.`, 'rollback');
      render();
    });

    bActions.append(bInfo, bBtn);
    baseCard.append(bTop, bActions);
    els.checkpointStack.appendChild(baseCard);
  };

  const renderTable = (state) => {
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < state.n; i += 1) {
      const tr = document.createElement('tr');
      const root = dsu.find(i);
      const isRoot = state.parent[i] === i;
      if (isRoot) tr.classList.add('is-root');
      if (tracedNodes.has(i)) tr.classList.add('is-traced');

      const tdId = document.createElement('td');
      tdId.textContent = String(i);

      const tdName = document.createElement('td');
      tdName.className = 'sanctuary-cell';
      tdName.textContent = dsu.labels[i];
      if (isRoot) {
        const badge = document.createElement('span');
        badge.className = 'root-tag';
        badge.textContent = 'ROOT';
        tdName.appendChild(badge);
      }

      const tdParent = document.createElement('td');
      tdParent.textContent = String(state.parent[i]);

      const tdRank = document.createElement('td');
      tdRank.textContent = String(state.rank[i]);

      const tdSize = document.createElement('td');
      tdSize.textContent = String(state.size[i]);

      const tdRoot = document.createElement('td');
      tdRoot.textContent = String(root);

      const tdDepth = document.createElement('td');
      tdDepth.textContent = String(dsu.getDepth(i));

      tr.append(tdId, tdName, tdParent, tdRank, tdSize, tdRoot, tdDepth);
      fragment.appendChild(tr);
    }
    els.tableBody.replaceChildren(fragment);
  };

  const renderLog = () => {
    const fragment = document.createDocumentFragment();
    if (logEntries.length === 0) {
      const li = document.createElement('li');
      li.className = 'log-item';
      li.textContent = 'No operations recorded yet.';
      fragment.appendChild(li);
    } else {
      logEntries.forEach((entry) => {
        const li = document.createElement('li');
        li.className = `log-item log-item--${entry.kind}`;
        const msg = document.createElement('span');
        msg.textContent = entry.message;
        const step = document.createElement('span');
        step.className = 'log-item__step';
        step.textContent = `s=${entry.step}`;
        li.append(msg, step);
        fragment.appendChild(li);
      });
    }
    els.opLog.replaceChildren(fragment);
  };

  const render = () => {
    const state = dsu.getState();
    els.compBadgeValue.textContent = String(state.componentCount);
    els.strategyPill.textContent = state.strategy === 'size' ? 'Union by Size' : 'Union by Rank';
    els.metricNodes.textContent = String(state.n);
    els.metricHistory.textContent = String(state.historyDepth);

    els.metricHeight.replaceChildren();
    els.metricHeight.append(document.createTextNode(`${state.maxHeight} `));
    const bound = document.createElement('small');
    bound.textContent = `/ ${state.theoreticalMaxHeight}`;
    els.metricHeight.appendChild(bound);

    els.metricRedundant.textContent = String(state.redundantUnions);
    els.metricRollbacks.textContent = String(state.totalRollbacks);
    els.undoBtn.disabled = state.historyDepth === 0;
    els.rollbackBtn.disabled = state.historyDepth === 0;
    els.traceReadout.textContent = activeTraceText;

    renderForest(state);
    renderCheckpoints(state);
    renderTable(state);
    renderLog();
  };

  const handleUnion = () => {
    const u = Number(els.nodeUSelect.value);
    const v = Number(els.nodeVSelect.value);
    const merged = dsu.union(u, v);

    tracedNodes.clear();
    tracedEdges.clear();

    if (merged) {
      const frame = dsu.history[dsu.history.length - 1];
      activeTraceText = `Merged ${u} & ${v}: root ${frame.follower} attached under leader ${frame.leader} (rank ${dsu.rank[frame.leader]}, size ${dsu.size[frame.leader]}).`;
      pushLog('union', `union(${u}, ${v}) -> ${frame.follower} -> ${frame.leader}`);
      setStatus(`Merged ${u} (${dsu.labels[u]}) and ${v} (${dsu.labels[v]}). Components: ${dsu.getComponentCount()}.`, 'ok');
    } else {
      const reason = u === v ? 'self-loop' : 'already connected';
      activeTraceText = `No-op union(${u}, ${v}): ${reason}. Rollback stack unchanged.`;
      pushLog('noop', `union(${u}, ${v}) ignored (${reason})`);
      setStatus(`Idempotent no-op: ${u} and ${v} (${reason}). State and history unchanged.`, 'warn');
    }
    render();
  };

  const handleSnapshot = () => {
    const label = els.checkpointInput.value.trim();
    const cpStep = dsu.snapshot(label);
    const saved = dsu.checkpoints[dsu.checkpoints.length - 1];
    els.checkpointInput.value = '';
    pushLog('snapshot', `snapshot("${saved.label}") -> step ${cpStep}`);
    setStatus(`Saved "${saved.label}" at step ${cpStep} (${saved.componentCount} components).`, 'ok');
    render();
  };

  const handleUndo = () => {
    const undone = dsu.undo();
    tracedNodes.clear();
    tracedEdges.clear();
    if (!undone) return;
    activeTraceText = `Undid step ${undone.step}: detached ${undone.follower} from ${undone.leader} in O(1).`;
    pushLog('rollback', `undo() detached ${undone.follower} from ${undone.leader}`);
    setStatus(`Undid union(${undone.requestedA}, ${undone.requestedB}). Components: ${dsu.getComponentCount()}.`, 'rollback');
    render();
  };

  const handleRollbackLatest = () => {
    const cps = dsu.getCheckpoints();
    if (cps.length === 0) {
      const undone = dsu.rollback(0);
      tracedNodes.clear();
      tracedEdges.clear();
      pushLog('rollback', `rollback(0) — undone ${undone}`);
      setStatus(`No saved checkpoints; rewound ${undone} merge${undone === 1 ? '' : 's'} to step 0.`, 'rollback');
      render();
      return;
    }
    const targetCp = cps[cps.length - 1];
    const target = targetCp.step === dsu.history.length && cps.length > 1
      ? cps[cps.length - 2]
      : targetCp;
    const undone = dsu.rollback(target.step);
    tracedNodes.clear();
    tracedEdges.clear();
    activeTraceText = `Rolled back to "${target.label}" (step ${target.step}). Undid ${undone} merge${undone === 1 ? '' : 's'}.`;
    pushLog('rollback', `rollback("${target.label}" @ ${target.step}) — undone ${undone}`);
    setStatus(`Rolled back to "${target.label}" (${dsu.getComponentCount()} active components).`, 'rollback');
    render();
  };

  const rebuildEngine = (keepMessage) => {
    dsu = new LuxuryRealmsRollbackDsu(Number(els.sizeSelect.value), {
      strategy: els.strategySelect.value,
    });
    tracedNodes.clear();
    tracedEdges.clear();
    logEntries = [];
    populateNodeSelectors();
    activeTraceText = 'Select Find & Trace or click a node in the forest to inspect its root traversal.';
    if (!keepMessage) {
      setStatus(`Initialized ${dsu.n} isolated estates using union-by-${dsu.strategy}.`);
    }
    render();
  };

  const runAllianceDemo = () => {
    rebuildEngine(true);
    dsu.union(0, 1);
    pushLog('union', 'union(0, 1)');
    dsu.union(2, 3);
    pushLog('union', 'union(2, 3)');
    dsu.snapshot('Regional Pairs');
    pushLog('snapshot', 'snapshot("Regional Pairs")');
    dsu.union(0, 2);
    pushLog('union', 'union(0, 2) -> rank bump');
    if (dsu.n >= 6) {
      dsu.union(4, 5);
      pushLog('union', 'union(4, 5)');
      dsu.snapshot('Mediterranean Wing');
      pushLog('snapshot', 'snapshot("Mediterranean Wing")');
      dsu.union(1, 5);
      pushLog('union', 'union(1, 5) -> cross-cluster merge');
    }
    traceNode(Math.min(3, dsu.n - 1));
    setStatus(`Loaded alliance demo with ${dsu.checkpoints.length} nested checkpoints and height ${dsu.getMaxHeight()}.`, 'ok');
    render();
  };

  const runRedundantDemo = () => {
    if (dsu.n < 3) return;
    const u = 0;
    const v = 1;
    const w = 2;
    dsu.union(u, v);
    dsu.union(v, w);
    const cp = dsu.snapshot('Before Redundant Test');
    const selfOk = dsu.union(u, u);
    const cycleOk = dsu.union(u, w);
    pushLog('snapshot', `snapshot("Before Redundant Test") @ ${cp}`);
    pushLog('noop', `union(${u}, ${u}) -> ${selfOk} (self-loop)`);
    pushLog('noop', `union(${u}, ${w}) -> ${cycleOk} (already connected)`);
    traceNode(w);
    setStatus(`Self-loop and redundant union(${u}, ${w}) both returned false with zero undo-stack growth.`, 'warn');
    render();
  };

  els.unionBtn.addEventListener('click', handleUnion);
  els.findBtn.addEventListener('click', () => traceNode(Number(els.nodeUSelect.value)));
  els.snapshotBtn.addEventListener('click', handleSnapshot);
  els.checkpointInput.addEventListener('keydown', (evt) => {
    if (evt.key === 'Enter') {
      evt.preventDefault();
      handleSnapshot();
    }
  });
  els.undoBtn.addEventListener('click', handleUndo);
  els.rollbackBtn.addEventListener('click', handleRollbackLatest);
  els.sizeSelect.addEventListener('change', () => rebuildEngine(false));
  els.strategySelect.addEventListener('change', () => rebuildEngine(false));
  els.presetAllianceBtn.addEventListener('click', runAllianceDemo);
  els.presetRedundantBtn.addEventListener('click', runRedundantDemo);
  els.resetBtn.addEventListener('click', () => rebuildEngine(false));

  populateNodeSelectors();
  render();
}

if (typeof document !== 'undefined') {
  initShowcase();
}
