/**
 * ApexVault — Disjoint Set Union (Union-Find) with Union-by-Rank/Size & Rollback Snapshots.
 *
 * Complexity guarantees (NO path compression, preserving strict reversible pointer history):
 * - find(x):              O(log n) worst-case, non-mutating
 * - union(a, b):          O(log n) worst-case, pushes at most 1 undo frame
 * - connected(a, b):      O(log n) worst-case
 * - snapshot(label):      O(1) time and O(1) extra space
 * - rollback(checkpoint): O(k) where k = effective merges reverted (O(1) per merge)
 * - getComponentCount():  O(1)
 */

const VALID_STRATEGIES = new Set(['rank', 'size']);

export class FintechVaultRollbackDsu {
  /**
   * @param {number} [size=0] Initial number of disjoint nodes indexed 0..size-1.
   * @param {{ strategy?: 'rank' | 'size' }} [options={}] Tie-breaking strategy ('rank' default).
   */
  constructor(size = 0, options = {}) {
    const strategy = options.strategy ?? 'rank';
    this._validateSize(size);
    this._validateStrategy(strategy);

    this.size = size;
    this.strategy = strategy;
    this.parent = [];
    this.rank = [];
    this.sizes = [];
    this.components = 0;
    this.history = [];
    this.checkpoints = [];
    this._nextCheckpointId = 1;

    this._initArrays(size);
  }

  _validateSize(size) {
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new RangeError(`DSU size must be a non-negative integer, received: ${size}`);
    }
  }

  _validateStrategy(strategy) {
    if (!VALID_STRATEGIES.has(strategy)) {
      throw new RangeError(`Invalid union strategy "${strategy}". Expected "rank" or "size".`);
    }
  }

  _assertNode(x) {
    if (!Number.isInteger(x) || x < 0 || x >= this.size) {
      throw new RangeError(`Node index ${x} is out of bounds for DSU of size ${this.size}.`);
    }
  }

  _initArrays(size) {
    this.size = size;
    this.parent = Array.from({ length: size }, (_, i) => i);
    this.rank = new Array(size).fill(0);
    this.sizes = new Array(size).fill(1);
    this.components = size;
    this.history = [];
    this.checkpoints = [];
    this._nextCheckpointId = 1;
  }

  /**
   * Finds the representative root leader of node x without mutating parent pointers.
   * @param {number} x Node index.
   * @returns {number} Root node index.
   */
  find(x) {
    this._assertNode(x);
    let curr = x;
    while (this.parent[curr] !== curr) {
      curr = this.parent[curr];
    }
    return curr;
  }

  /**
   * Returns the root leader and traversed parent-pointer chain for visualization.
   * Strictly non-mutating.
   * @param {number} x Node index.
   * @returns {{ root: number, path: number[] }}
   */
  findWithPath(x) {
    this._assertNode(x);
    const path = [x];
    let curr = x;
    while (this.parent[curr] !== curr) {
      curr = this.parent[curr];
      path.push(curr);
    }
    return { root: curr, path };
  }

  /**
   * Returns true if nodes a and b belong to the same connected component.
   * @param {number} a First node index.
   * @param {number} b Second node index.
   * @returns {boolean}
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing a and b using union-by-rank (default) or union-by-size.
   * Self-loops and redundant unions are idempotent no-ops and do not push undo frames.
   * @param {number} a First node index.
   * @param {number} b Second node index.
   * @returns {boolean} True if two distinct components were merged; false otherwise.
   */
  union(a, b) {
    this._assertNode(a);
    this._assertNode(b);

    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA === rootB) {
      return false;
    }

    let root = rootA;
    let child = rootB;
    if (this.strategy === 'size') {
      if (this.sizes[rootA] < this.sizes[rootB]) {
        root = rootB;
        child = rootA;
      }
    } else if (this.rank[rootA] < this.rank[rootB]) {
      root = rootB;
      child = rootA;
    }

    const prevParent = this.parent[child];
    const prevRank = this.rank[root];
    const prevSize = this.sizes[root];

    // Maintain exact upper-bound tree height in both rank and size strategies.
    const nextRank = this.strategy === 'size'
      ? Math.max(prevRank, this.rank[child] + 1)
      : (prevRank === this.rank[child] ? prevRank + 1 : prevRank);

    this.parent[child] = root;
    this.rank[root] = nextRank;
    this.sizes[root] = prevSize + this.sizes[child];
    this.components -= 1;

    this.history.push({
      a,
      b,
      child,
      root,
      prevParent,
      prevRank,
      prevSize,
      rankIncremented: nextRank !== prevRank,
    });

    return true;
  }

  /**
   * Records a lightweight O(1) rollback checkpoint at the current history depth.
   * @param {string} [label=''] Optional human-readable checkpoint label.
   * @returns {number} Integer checkpoint version token accepted by rollback(checkpoint).
   */
  snapshot(label = '') {
    const id = this._nextCheckpointId++;
    const version = this.history.length;
    const cleanLabel = String(label ?? '').trim() || `Checkpoint #${id}`;
    this.checkpoints.push({
      id,
      version,
      label: cleanLabel,
      components: this.components,
      createdAt: Date.now(),
    });
    return version;
  }

  _popUndoFrame() {
    const frame = this.history.pop();
    this.parent[frame.child] = frame.prevParent;
    this.rank[frame.root] = frame.prevRank;
    this.sizes[frame.root] = frame.prevSize;
    this.components += 1;
    return frame;
  }

  /**
   * Reverts all union mutations performed after the given checkpoint version.
   * If omitted, rolls back to the most recent saved checkpoint (no-op if none exist).
   * Retained checkpoints at or before the target version remain reusable for branching.
   * Checkpoints strictly ahead of the target version are pruned.
   * @param {number} [checkpoint] Integer version returned by snapshot().
   * @returns {number} Number of union operations reverted.
   */
  rollback(checkpoint) {
    let target;
    if (checkpoint === undefined) {
      if (this.checkpoints.length === 0) {
        return 0;
      }
      target = this.checkpoints[this.checkpoints.length - 1].version;
    } else {
      if (!Number.isSafeInteger(checkpoint) || checkpoint < 0 || checkpoint > this.history.length) {
        throw new RangeError(
          `Invalid checkpoint ${checkpoint}. Must be an integer between 0 and ${this.history.length}.`,
        );
      }
      target = checkpoint;
    }

    let reverted = 0;
    while (this.history.length > target) {
      this._popUndoFrame();
      reverted += 1;
    }

    while (this.checkpoints.length > 0 && this.checkpoints[this.checkpoints.length - 1].version > target) {
      this.checkpoints.pop();
    }

    return reverted;
  }

  /**
   * Undoes up to the requested number of most recent effective union operations.
   * @param {number} [steps=1] Number of merges to undo.
   * @returns {number} Actual number of merges reverted.
   */
  rollbackSteps(steps = 1) {
    if (!Number.isSafeInteger(steps) || steps < 0) {
      throw new RangeError(`Rollback steps must be a non-negative integer, received: ${steps}`);
    }
    const target = Math.max(0, this.history.length - steps);
    return this.rollback(target);
  }

  /**
   * Returns the current number of disjoint connected components in O(1).
   * @returns {number}
   */
  getComponentCount() {
    return this.components;
  }

  /**
   * Returns the number of nodes in node x's connected component.
   * @param {number} x Node index.
   * @returns {number}
   */
  getSize(x) {
    return this.sizes[this.find(x)];
  }

  /**
   * Returns the rank (height upper bound) of node x's root leader.
   * @param {number} x Node index.
   * @returns {number}
   */
  getRank(x) {
    return this.rank[this.find(x)];
  }

  /**
   * Returns the number of active undo frames on the history stack.
   * @returns {number}
   */
  getHistoryLength() {
    return this.history.length;
  }

  /**
   * Computes the actual maximum root-to-node depth across the current forest.
   * @returns {number}
   */
  getMaxHeight() {
    let maxDepth = 0;
    for (let i = 0; i < this.size; i += 1) {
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
   * Groups all node indices into connected components sorted by root leader ID.
   * @returns {number[][]}
   */
  getComponents() {
    const groups = new Map();
    for (let i = 0; i < this.size; i += 1) {
      const root = this.find(i);
      if (!groups.has(root)) {
        groups.set(root, []);
      }
      groups.get(root).push(i);
    }
    return Array.from(groups.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, members]) => members);
  }

  /**
   * Returns shallow copies of saved checkpoints ordered oldest to newest.
   * @returns {Array<{ id: number, version: number, label: string, components: number, createdAt: number }>}
   */
  getCheckpoints() {
    return this.checkpoints.map((cp) => ({ ...cp }));
  }

  /**
   * Returns a cloned snapshot of engine arrays and history suitable for UI rendering.
   */
  getState() {
    return {
      size: this.size,
      strategy: this.strategy,
      components: this.components,
      historyLength: this.history.length,
      maxHeight: this.getMaxHeight(),
      parent: this.parent.slice(),
      rank: this.rank.slice(),
      sizes: this.sizes.slice(),
      checkpoints: this.getCheckpoints(),
      history: this.history.map((frame) => ({ ...frame })),
    };
  }

  /**
   * Resets the DSU back to singleton components and clears all history and checkpoints.
   * @param {number} [newSize=this.size] Optional new node count.
   * @param {{ strategy?: 'rank' | 'size' }} [options={}] Optional strategy override.
   */
  reset(newSize = this.size, options = {}) {
    const strategy = options.strategy ?? this.strategy;
    this._validateSize(newSize);
    this._validateStrategy(strategy);
    this.strategy = strategy;
    this._initArrays(newSize);
  }
}

/* ============================================================================
   Browser Interactive Visualizer & Controller
   ============================================================================ */

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function computeForestLayout(state) {
  const { size, parent } = state;
  const childrenMap = Array.from({ length: size }, () => []);
  const roots = [];

  for (let i = 0; i < size; i += 1) {
    if (parent[i] === i) {
      roots.push(i);
    } else {
      childrenMap[parent[i]].push(i);
    }
  }

  const slotWidth = 96;
  const levelHeight = 100;
  const padX = 54;
  const padTop = 78;
  const padBottom = 48;

  const widthCache = new Map();
  const measure = (node) => {
    const kids = childrenMap[node];
    if (kids.length === 0) {
      widthCache.set(node, slotWidth);
      return slotWidth;
    }
    const sum = kids.reduce((acc, child) => acc + measure(child), 0);
    const total = Math.max(slotWidth, sum);
    widthCache.set(node, total);
    return total;
  };

  roots.forEach(measure);

  const positions = new Map();
  let maxDepth = 0;

  const assign = (node, leftX, depth) => {
    const subtreeWidth = widthCache.get(node);
    const x = leftX + subtreeWidth / 2;
    const y = padTop + depth * levelHeight;
    positions.set(node, { x, y, depth });
    if (depth > maxDepth) {
      maxDepth = depth;
    }

    const kids = childrenMap[node];
    let cursor = leftX;
    if (kids.length > 0) {
      const kidsSum = kids.reduce((acc, child) => acc + widthCache.get(child), 0);
      cursor += (subtreeWidth - kidsSum) / 2;
      for (const child of kids) {
        const w = widthCache.get(child);
        assign(child, cursor, depth + 1);
        cursor += w;
      }
    }
  };

  const treeGap = 32;
  let cursorX = padX;
  for (const root of roots) {
    assign(root, cursorX, 0);
    cursorX += widthCache.get(root) + treeGap;
  }

  const totalWidth = roots.length === 0 ? 640 : Math.max(640, cursorX - treeGap + padX);
  const totalHeight = roots.length === 0 ? 220 : Math.max(250, padTop + maxDepth * levelHeight + padBottom);

  return { positions, totalWidth, totalHeight, roots };
}

function appendArrowMarker(defs, id, color) {
  const marker = createSvgElement('marker', {
    id,
    viewBox: '0 0 10 10',
    refX: '9',
    refY: '5',
    markerWidth: '7',
    markerHeight: '7',
    orient: 'auto-start-reverse',
  });
  marker.appendChild(createSvgElement('path', {
    d: 'M 0 1.2 L 9.2 5 L 0 8.8 z',
    fill: color,
  }));
  defs.appendChild(marker);
}

function initVisualizer() {
  const el = {
    componentBadge: document.getElementById('component-count-badge'),
    metricNodes: document.getElementById('metric-nodes'),
    metricHistory: document.getElementById('metric-history'),
    metricHeight: document.getElementById('metric-height'),
    metricBound: document.getElementById('metric-bound'),
    metricCheckpoints: document.getElementById('metric-checkpoints'),
    metricStrategy: document.getElementById('metric-strategy'),
    strategySelect: document.getElementById('strategy-select'),
    nodeCountInput: document.getElementById('node-count-input'),
    resizeBtn: document.getElementById('resize-btn'),
    inputU: document.getElementById('input-u'),
    inputV: document.getElementById('input-v'),
    unionBtn: document.getElementById('union-btn'),
    findBtn: document.getElementById('find-btn'),
    checkpointLabel: document.getElementById('checkpoint-label'),
    snapshotBtn: document.getElementById('snapshot-btn'),
    rollbackLatestBtn: document.getElementById('rollback-latest-btn'),
    undoStepBtn: document.getElementById('undo-step-btn'),
    demoBtn: document.getElementById('demo-btn'),
    resetBtn: document.getElementById('reset-btn'),
    statusBanner: document.getElementById('status-banner'),
    selectTargetHint: document.getElementById('select-target-hint'),
    forestSvg: document.getElementById('forest-svg'),
    forestEmpty: document.getElementById('forest-empty'),
    checkpointStack: document.getElementById('checkpoint-stack'),
    stateTableBody: document.getElementById('state-table-body'),
    historyStack: document.getElementById('history-stack'),
    activityLog: document.getElementById('activity-log'),
  };

  if (!el.forestSvg || !el.componentBadge) {
    return;
  }

  let dsu = new FintechVaultRollbackDsu(10, { strategy: 'rank' });
  let highlightedNodes = new Set();
  let highlightedEdges = new Set();
  let recentNodes = new Set();
  let recentEdges = new Set();
  let nextClickTarget = 'u';
  let logs = [];

  const setStatus = (message, tone = 'info') => {
    el.statusBanner.textContent = message;
    el.statusBanner.dataset.tone = tone;
  };

  const addLog = (action, detail, tone = 'info') => {
    const time = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    logs.unshift({ time, action, detail, tone });
    if (logs.length > 30) {
      logs = logs.slice(0, 30);
    }
  };

  const clearHighlights = () => {
    highlightedNodes = new Set();
    highlightedEdges = new Set();
    recentNodes = new Set();
    recentEdges = new Set();
  };

  const syncInputBounds = () => {
    const maxNode = Math.max(0, dsu.size - 1);
    el.inputU.max = String(maxNode);
    el.inputV.max = String(maxNode);
    if (Number(el.inputU.value) > maxNode) el.inputU.value = String(maxNode);
    if (Number(el.inputV.value) > maxNode) el.inputV.value = String(maxNode);
    el.nodeCountInput.value = String(dsu.size);
    el.strategySelect.value = dsu.strategy;
  };

  const parseNodeInput = (inputEl, label) => {
    const raw = inputEl.value.trim();
    const num = Number(raw);
    if (raw === '' || !Number.isInteger(num) || num < 0 || num >= dsu.size) {
      setStatus(`Invalid ${label}: enter an integer node ID between 0 and ${Math.max(0, dsu.size - 1)}.`, 'error');
      return null;
    }
    return num;
  };

  const renderForest = (state) => {
    el.forestSvg.replaceChildren();
    if (state.size === 0) {
      el.forestEmpty.hidden = false;
      el.forestSvg.hidden = true;
      return;
    }
    el.forestEmpty.hidden = true;
    el.forestSvg.hidden = false;

    const { positions, totalWidth, totalHeight } = computeForestLayout(state);
    el.forestSvg.setAttribute('viewBox', `0 0 ${totalWidth} ${totalHeight}`);
    el.forestSvg.setAttribute('width', String(totalWidth));
    el.forestSvg.setAttribute('height', String(totalHeight));

    const defs = createSvgElement('defs');
    appendArrowMarker(defs, 'arrow-default', '#475569');
    appendArrowMarker(defs, 'arrow-path', '#38bdf8');
    appendArrowMarker(defs, 'arrow-recent', '#f59e0b');
    el.forestSvg.appendChild(defs);

    const edgeLayer = createSvgElement('g', { class: 'dsu-edges' });
    const nodeLayer = createSvgElement('g', { class: 'dsu-nodes' });
    const nodeRadius = 26;

    // Draw directed parent-pointer links (child -> parent).
    for (let i = 0; i < state.size; i += 1) {
      const p = state.parent[i];
      if (p === i) continue;

      const from = positions.get(i);
      const to = positions.get(p);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;
      const targetIsRoot = state.parent[p] === p;

      const x1 = from.x + ux * (nodeRadius + 2);
      const y1 = from.y + uy * (nodeRadius + 2);
      const x2 = to.x - ux * (nodeRadius + (targetIsRoot ? 9 : 4));
      const y2 = to.y - uy * (nodeRadius + (targetIsRoot ? 9 : 4));

      const edgeKey = `${i}->${p}`;
      let edgeClass = 'dsu-link';
      let markerId = 'arrow-default';
      if (highlightedEdges.has(edgeKey)) {
        edgeClass += ' dsu-link--path';
        markerId = 'arrow-path';
      } else if (recentEdges.has(edgeKey)) {
        edgeClass += ' dsu-link--recent';
        markerId = 'arrow-recent';
      }

      const line = createSvgElement('line', {
        x1: x1.toFixed(1),
        y1: y1.toFixed(1),
        x2: x2.toFixed(1),
        y2: y2.toFixed(1),
        class: edgeClass,
        'marker-end': `url(#${markerId})`,
      });
      const title = createSvgElement('title');
      title.textContent = `parent[${i}] = ${p}`;
      line.appendChild(title);
      edgeLayer.appendChild(line);
    }

    // Draw leader/root and child nodes.
    for (let i = 0; i < state.size; i += 1) {
      const pos = positions.get(i);
      const isRoot = state.parent[i] === i;
      const isPath = highlightedNodes.has(i);
      const isRecent = recentNodes.has(i);

      const classes = ['dsu-node', isRoot ? 'dsu-node--root' : 'dsu-node--child'];
      if (isPath) classes.push('dsu-node--path');
      if (isRecent) classes.push('dsu-node--recent');

      const g = createSvgElement('g', {
        class: classes.join(' '),
        transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `Node ${i}, ${isRoot ? 'root leader' : `parent ${state.parent[i]}`}, rank ${state.rank[i]}, size ${state.sizes[i]}`,
      });

      const handleSelect = () => {
        if (nextClickTarget === 'u') {
          el.inputU.value = String(i);
          nextClickTarget = 'v';
        } else {
          el.inputV.value = String(i);
          nextClickTarget = 'u';
        }
        el.selectTargetHint.textContent = `Next node click sets input ${nextClickTarget}`;
      };

      g.addEventListener('click', handleSelect);
      g.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          handleSelect();
        }
      });

      const tooltip = createSvgElement('title');
      tooltip.textContent = isRoot
        ? `Vault #${i} (ROOT LEADER) · rank=${state.rank[i]} · size=${state.sizes[i]}`
        : `Vault #${i} · parent=${state.parent[i]} · rank=${state.rank[i]} · size=${state.sizes[i]}`;
      g.appendChild(tooltip);

      if (isRoot) {
        g.appendChild(createSvgElement('circle', {
          class: 'dsu-node__halo',
          r: nodeRadius + 6,
        }));
        const badgeText = createSvgElement('text', {
          class: 'dsu-node__leader-tag',
          x: 0,
          y: -(nodeRadius + 27),
          'text-anchor': 'middle',
        });
        badgeText.textContent = 'LEADER';
        g.appendChild(badgeText);

        // Place root rank/size pill above the leader circle where no edges ever enter.
        g.appendChild(createSvgElement('rect', {
          class: 'dsu-node__pill',
          x: -36,
          y: -(nodeRadius + 22),
          width: 72,
          height: 15,
          rx: 7.5,
        }));
        const rootMeta = createSvgElement('text', {
          class: 'dsu-node__meta dsu-node__meta--root',
          x: 0,
          y: -(nodeRadius + 11.5),
          'text-anchor': 'middle',
        });
        rootMeta.textContent = `r:${state.rank[i]} · s:${state.sizes[i]}`;
        g.appendChild(rootMeta);
      }

      g.appendChild(createSvgElement('circle', {
        class: 'dsu-node__circle',
        r: nodeRadius,
      }));

      const label = createSvgElement('text', {
        class: 'dsu-node__label',
        x: 0,
        y: isRoot ? 5 : 1,
        'text-anchor': 'middle',
      });
      label.textContent = String(i);
      g.appendChild(label);

      if (!isRoot) {
        // Keep child rank inside the circle so parent-pointer edges never overlap text.
        const meta = createSvgElement('text', {
          class: 'dsu-node__meta dsu-node__meta--inner',
          x: 0,
          y: 15,
          'text-anchor': 'middle',
        });
        meta.textContent = `r:${state.rank[i]}`;
        g.appendChild(meta);
      }

      nodeLayer.appendChild(g);
    }

    el.forestSvg.appendChild(edgeLayer);
    el.forestSvg.appendChild(nodeLayer);
  };

  const renderCheckpoints = (state) => {
    el.checkpointStack.replaceChildren();
    if (state.checkpoints.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-card';
      empty.textContent = 'No snapshots on the stack yet. Click "Create Snapshot" to save an O(1) rollback point.';
      el.checkpointStack.appendChild(empty);
      return;
    }

    // Display stack top-down (newest checkpoint first).
    const ordered = state.checkpoints.slice().reverse();
    ordered.forEach((cp, index) => {
      const card = document.createElement('article');
      const isHead = index === 0;
      const unionsAhead = state.historyLength - cp.version;
      const prunedCount = state.checkpoints.filter((item) => item.version > cp.version).length;

      card.className = 'checkpoint-card';
      if (isHead) card.classList.add('checkpoint-card--head');
      if (unionsAhead === 0) card.classList.add('checkpoint-card--synced');

      const header = document.createElement('div');
      header.className = 'checkpoint-card__header';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'checkpoint-card__title-wrap';

      const title = document.createElement('h3');
      title.className = 'checkpoint-card__title';
      title.textContent = cp.label;
      titleWrap.appendChild(title);

      const chipRow = document.createElement('div');
      chipRow.className = 'checkpoint-card__chips';

      const versionChip = document.createElement('span');
      versionChip.className = 'chip chip--mono';
      versionChip.textContent = `v${cp.version}`;
      chipRow.appendChild(versionChip);

      if (isHead) {
        const headChip = document.createElement('span');
        headChip.className = 'chip chip--emerald';
        headChip.textContent = 'STACK TOP';
        chipRow.appendChild(headChip);
      }

      header.appendChild(titleWrap);
      header.appendChild(chipRow);

      const meta = document.createElement('p');
      meta.className = 'checkpoint-card__meta';
      const deltaText = unionsAhead === 0
        ? 'Matches current state'
        : `${unionsAhead} union${unionsAhead === 1 ? '' : 's'} ahead`;
      const pruneText = prunedCount > 0 ? ` · prunes ${prunedCount} newer` : '';
      meta.textContent = `${cp.components} components · ${deltaText}${pruneText}`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn--ghost btn--sm checkpoint-card__btn';
      btn.textContent = unionsAhead === 0 ? 'At Checkpoint' : `Rollback to v${cp.version}`;
      btn.disabled = unionsAhead === 0 && prunedCount === 0;
      btn.addEventListener('click', () => {
        clearHighlights();
        const reverted = dsu.rollback(cp.version);
        addLog('ROLLBACK', `Restored "${cp.label}" (v${cp.version}), reverted ${reverted} union(s).`, 'amber');
        setStatus(`Rolled back ${reverted} union operation(s) to "${cp.label}" (v${cp.version}).`, 'amber');
        render();
      });

      card.appendChild(header);
      card.appendChild(meta);
      card.appendChild(btn);
      el.checkpointStack.appendChild(card);
    });
  };

  const renderStateTable = (state) => {
    const rows = [];
    for (let i = 0; i < state.size; i += 1) {
      const tr = document.createElement('tr');
      const isRoot = state.parent[i] === i;
      const root = dsu.find(i);
      if (isRoot) tr.className = 'is-root-row';
      if (highlightedNodes.has(i)) tr.classList.add('is-path-row');

      const cells = [
        { text: String(i), cls: 'mono' },
        { text: String(state.parent[i]), cls: 'mono' },
        { text: String(state.rank[i]), cls: 'mono' },
        { text: String(state.sizes[i]), cls: 'mono' },
        { text: String(root), cls: 'mono' },
        { text: isRoot ? 'Leader' : 'Child', cls: isRoot ? 'role-pill role-pill--root' : 'role-pill' },
      ];

      cells.forEach(({ text, cls }) => {
        const td = document.createElement('td');
        if (cls.startsWith('role-pill')) {
          const span = document.createElement('span');
          span.className = cls;
          span.textContent = text;
          td.appendChild(span);
        } else {
          td.className = cls;
          td.textContent = text;
        }
        tr.appendChild(td);
      });
      rows.push(tr);
    }
    el.stateTableBody.replaceChildren(...rows);
  };

  const renderHistoryStack = (state) => {
    el.historyStack.replaceChildren();
    const checkpointsByVersion = new Map();
    for (const cp of state.checkpoints) {
      if (!checkpointsByVersion.has(cp.version)) {
        checkpointsByVersion.set(cp.version, []);
      }
      checkpointsByVersion.get(cp.version).push(cp);
    }

    if (state.history.length === 0 && state.checkpoints.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-card';
      empty.textContent = 'Undo stack is empty. Effective union(u, v) merges push one O(1) rollback frame.';
      el.historyStack.appendChild(empty);
      return;
    }

    const items = [];
    for (let v = state.history.length; v >= 0; v -= 1) {
      const cps = checkpointsByVersion.get(v);
      if (cps) {
        cps.slice().reverse().forEach((cp) => {
          const marker = document.createElement('div');
          marker.className = 'history-marker';
          marker.textContent = `CHECKPOINT v${cp.version} · ${cp.label} (${cp.components} comp.)`;
          items.push(marker);
        });
      }
      if (v > 0) {
        const frame = state.history[v - 1];
        const row = document.createElement('div');
        row.className = 'history-frame';

        const left = document.createElement('span');
        left.className = 'history-frame__op mono';
        left.textContent = `#${v}  union(${frame.a}, ${frame.b}) -> ${frame.child}→${frame.root}`;

        const right = document.createElement('span');
        right.className = 'history-frame__prev mono';
        right.textContent = `prevParent:${frame.prevParent}  prevRank:${frame.prevRank}  prevSize:${frame.prevSize}`;

        row.appendChild(left);
        row.appendChild(right);
        items.push(row);
      }
    }

    el.historyStack.replaceChildren(...items);
  };

  const renderLog = () => {
    const items = logs.map((entry) => {
      const li = document.createElement('li');
      li.className = `log-item log-item--${entry.tone}`;

      const time = document.createElement('span');
      time.className = 'log-item__time mono';
      time.textContent = entry.time;

      const badge = document.createElement('span');
      badge.className = 'log-item__badge';
      badge.textContent = entry.action;

      const text = document.createElement('span');
      text.className = 'log-item__detail';
      text.textContent = entry.detail;

      li.appendChild(time);
      li.appendChild(badge);
      li.appendChild(text);
      return li;
    });
    el.activityLog.replaceChildren(...items);
  };

  const render = () => {
    const state = dsu.getState();
    const heightBound = state.size <= 1 ? 0 : Math.floor(Math.log2(state.size));

    el.componentBadge.textContent = String(state.components);
    el.metricNodes.textContent = String(state.size);
    el.metricHistory.textContent = String(state.historyLength);
    el.metricHeight.textContent = String(state.maxHeight);
    el.metricBound.textContent = `≤ ${heightBound}`;
    el.metricCheckpoints.textContent = String(state.checkpoints.length);
    el.metricStrategy.textContent = state.strategy === 'size' ? 'Union by Size' : 'Union by Rank';

    el.rollbackLatestBtn.disabled = state.checkpoints.length === 0
      || state.historyLength === state.checkpoints[state.checkpoints.length - 1].version;
    el.undoStepBtn.disabled = state.historyLength === 0;

    renderForest(state);
    renderCheckpoints(state);
    renderStateTable(state);
    renderHistoryStack(state);
    renderLog();
  };

  const handleUnion = () => {
    const u = parseNodeInput(el.inputU, 'node u');
    const v = parseNodeInput(el.inputV, 'node v');
    if (u === null || v === null) return;

    clearHighlights();
    const merged = dsu.union(u, v);
    if (merged) {
      const frame = dsu.history[dsu.history.length - 1];
      recentNodes.add(frame.child);
      recentNodes.add(frame.root);
      recentEdges.add(`${frame.child}->${frame.root}`);
      const detail = `Merged (${u}, ${v}): attached root ${frame.child} under leader ${frame.root} (rank ${dsu.rank[frame.root]}, size ${dsu.sizes[frame.root]}).`;
      addLog('UNION', detail, 'emerald');
      setStatus(detail, 'emerald');
    } else {
      const root = dsu.find(u);
      const reason = u === v ? `self-loop union(${u}, ${v})` : `nodes ${u} and ${v} already share leader ${root}`;
      const detail = `No-op (${reason}). History stack unchanged.`;
      addLog('IDEMPOTENT', detail, 'info');
      setStatus(detail, 'info');
    }
    render();
  };

  const handleFind = () => {
    const u = parseNodeInput(el.inputU, 'node u');
    const v = parseNodeInput(el.inputV, 'node v');
    if (u === null || v === null) return;

    clearHighlights();
    const pathU = dsu.findWithPath(u);
    const pathV = dsu.findWithPath(v);

    [pathU.path, pathV.path].forEach((chain) => {
      for (let i = 0; i < chain.length; i += 1) {
        highlightedNodes.add(chain[i]);
        if (i + 1 < chain.length) {
          highlightedEdges.add(`${chain[i]}->${chain[i + 1]}`);
        }
      }
    });

    const same = pathU.root === pathV.root;
    const detail = same
      ? `CONNECTED: find(${u})=${pathU.root} [${pathU.path.join('→')}], find(${v})=${pathV.root} [${pathV.path.join('→')}]`
      : `DISJOINT: find(${u})=${pathU.root} [${pathU.path.join('→')}], find(${v})=${pathV.root} [${pathV.path.join('→')}]`;
    addLog('FIND', detail, same ? 'emerald' : 'cyan');
    setStatus(detail, same ? 'emerald' : 'cyan');
    render();
  };

  const handleSnapshot = () => {
    const label = el.checkpointLabel.value.trim();
    const version = dsu.snapshot(label);
    const saved = dsu.checkpoints[dsu.checkpoints.length - 1];
    el.checkpointLabel.value = '';
    const detail = `Saved "${saved.label}" at version v${version} (${saved.components} components) in O(1).`;
    addLog('SNAPSHOT', detail, 'cyan');
    setStatus(detail, 'cyan');
    render();
  };

  const handleRollbackLatest = () => {
    if (dsu.checkpoints.length === 0) return;
    clearHighlights();
    const targetCp = dsu.checkpoints[dsu.checkpoints.length - 1];
    const reverted = dsu.rollback(targetCp.version);
    const detail = `Rolled back ${reverted} union(s) to latest checkpoint "${targetCp.label}" (v${targetCp.version}).`;
    addLog('ROLLBACK', detail, 'amber');
    setStatus(detail, 'amber');
    render();
  };

  const handleUndoStep = () => {
    if (dsu.history.length === 0) return;
    clearHighlights();
    const last = dsu.history[dsu.history.length - 1];
    recentNodes.add(last.child);
    recentNodes.add(last.root);
    dsu.rollbackSteps(1);
    const detail = `Undid union(${last.a}, ${last.b}), restoring ${last.child} as independent leader.`;
    addLog('UNDO', detail, 'amber');
    setStatus(detail, 'amber');
    render();
  };

  const loadDemoScenario = () => {
    clearHighlights();
    const strategy = el.strategySelect.value === 'size' ? 'size' : 'rank';
    dsu.reset(10, { strategy });
    logs = [];

    dsu.snapshot('Baseline Vaults');
    dsu.union(0, 1);
    dsu.union(2, 3);
    dsu.union(0, 2);
    dsu.snapshot('Cluster A Cleared');
    dsu.union(4, 5);
    dsu.union(6, 7);
    dsu.union(4, 6);
    dsu.union(8, 9);

    syncInputBounds();
    el.inputU.value = '3';
    el.inputV.value = '7';
    addLog('DEMO', 'Loaded 10-node ApexVault clearing topology with 2 checkpoints and 7 merges.', 'emerald');
    setStatus('Loaded demo clearing forest (3 components, 2 checkpoints). Try Union(3, 7) or Rollback to "Cluster A Cleared".', 'emerald');
    render();
  };

  const handleReset = () => {
    const requested = Number(el.nodeCountInput.value);
    const size = Number.isInteger(requested) ? Math.min(16, Math.max(4, requested)) : dsu.size;
    const strategy = el.strategySelect.value === 'size' ? 'size' : 'rank';
    clearHighlights();
    dsu.reset(size, { strategy });
    syncInputBounds();
    logs = [];
    addLog('RESET', `Initialized ${size} isolated singleton vaults (${strategy === 'size' ? 'union-by-size' : 'union-by-rank'}).`, 'info');
    setStatus(`Reset to ${size} disjoint singleton components.`, 'info');
    render();
  };

  el.unionBtn.addEventListener('click', handleUnion);
  el.findBtn.addEventListener('click', handleFind);
  el.snapshotBtn.addEventListener('click', handleSnapshot);
  el.rollbackLatestBtn.addEventListener('click', handleRollbackLatest);
  el.undoStepBtn.addEventListener('click', handleUndoStep);
  el.demoBtn.addEventListener('click', loadDemoScenario);
  el.resetBtn.addEventListener('click', handleReset);
  el.resizeBtn.addEventListener('click', handleReset);
  el.strategySelect.addEventListener('change', handleReset);

  [el.inputU, el.inputV].forEach((input) => {
    input.addEventListener('keydown', (evt) => {
      if (evt.key === 'Enter') {
        evt.preventDefault();
        handleUnion();
      }
    });
  });

  el.checkpointLabel.addEventListener('keydown', (evt) => {
    if (evt.key === 'Enter') {
      evt.preventDefault();
      handleSnapshot();
    }
  });

  loadDemoScenario();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initVisualizer);
  } else {
    initVisualizer();
  }
}
