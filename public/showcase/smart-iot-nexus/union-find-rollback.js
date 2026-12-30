/**
 * Smart IoT Nexus — Disjoint Set Union (Union-Find) with Rollback Snapshots.
 *
 * Implements union-by-rank (default) and optional union-by-size WITHOUT path
 * compression so every union mutation is recorded on an undo stack and can be
 * rolled back deterministically in O(k) time (O(log n) worst-case tree height).
 */

const VALID_STRATEGIES = new Set(['rank', 'size']);

function assertNonNegativeInteger(value, name) {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, received ${String(value)}`);
  }
}

export class SmartIotNexusRollbackDsu {
  /**
   * @param {number} [n=12] Number of elements (indexed 0 .. n - 1).
   * @param {{ strategy?: 'rank' | 'size' }} [options] Merge heuristic configuration.
   */
  constructor(n = 12, options = {}) {
    assertNonNegativeInteger(n, 'n');
    const strategy = options.strategy ?? 'rank';
    if (!VALID_STRATEGIES.has(strategy)) {
      throw new RangeError(`strategy must be "rank" or "size", received ${String(strategy)}`);
    }

    this.n = n;
    this.strategy = strategy;
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array(n).fill(0);
    this.size = new Array(n).fill(1);
    this.components = n;
    this.history = [];
    this.checkpoints = [];
    this._nextCheckpointId = 1;
  }

  _assertNode(x, name = 'node') {
    if (!Number.isInteger(x) || x < 0 || x >= this.n) {
      throw new RangeError(`${name} index out of bounds [0, ${this.n - 1}]: ${String(x)}`);
    }
  }

  /**
   * Finds the root leader of x without path compression so rollback remains exact.
   * Time complexity: O(log n).
   */
  find(x) {
    this._assertNode(x, 'x');
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
    }
    return cur;
  }

  /**
   * Returns both the root leader and the full parent-pointer walk from x to root.
   * Non-mutating (no path compression).
   */
  findWithPath(x) {
    this._assertNode(x, 'x');
    const path = [x];
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
      path.push(cur);
    }
    return { root: cur, path };
  }

  /**
   * Checks whether a and b belong to the same connected component.
   */
  connected(a, b) {
    this._assertNode(a, 'a');
    this._assertNode(b, 'b');
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing a and b using the configured heuristic
   * (union-by-rank by default, or union-by-size).
   * Returns true if two distinct components were merged, or false for self-loops
   * and redundant unions (leaving history and component count unchanged).
   */
  union(a, b) {
    this._assertNode(a, 'a');
    this._assertNode(b, 'b');

    let rootA = this.find(a);
    let rootB = this.find(b);
    if (rootA === rootB) {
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

    const prevParent = this.parent[rootB];
    const prevRank = this.rank[rootA];
    const prevSize = this.size[rootA];

    this.parent[rootB] = rootA;
    this.size[rootA] += this.size[rootB];

    let rankIncreased = false;
    if (this.strategy === 'size') {
      const candidateRank = this.rank[rootB] + 1;
      if (candidateRank > this.rank[rootA]) {
        this.rank[rootA] = candidateRank;
        rankIncreased = true;
      }
    } else if (this.rank[rootA] === this.rank[rootB]) {
      this.rank[rootA] += 1;
      rankIncreased = true;
    }

    this.history.push({
      child: rootB,
      parent: rootA,
      inputA: a,
      inputB: b,
      prevParent,
      prevRank,
      prevSize,
      rankIncreased,
    });
    this.components -= 1;
    return true;
  }

  /**
   * Saves a rollback checkpoint referencing the current union-history length.
   * Returns the numeric checkpoint version for direct use with rollback(checkpoint).
   */
  snapshot(label = '') {
    const version = this.history.length;
    const id = this._nextCheckpointId++;
    const cleanLabel = String(label || '').trim() || `CP-${id}`;
    this.checkpoints.push({
      id,
      version,
      label: cleanLabel,
      components: this.components,
      maxDepth: this.getMaxDepth(),
      createdAt: new Date().toISOString(),
    });
    return version;
  }

  /**
   * Reverts union operations back to `checkpoint` (history length).
   * If omitted, pops and rolls back to the most recent checkpoint (or 0 if none).
   * Returns the restored connected-component count.
   */
  rollback(checkpoint) {
    let target;
    if (checkpoint === undefined) {
      target = this.checkpoints.length > 0 ? this.checkpoints.pop().version : 0;
    } else {
      if (!Number.isInteger(checkpoint) || checkpoint < 0 || checkpoint > this.history.length) {
        throw new RangeError(
          `checkpoint must be an integer in [0, ${this.history.length}], received ${String(checkpoint)}`
        );
      }
      target = checkpoint;
    }

    while (this.history.length > target) {
      const entry = this.history.pop();
      this.parent[entry.child] = entry.prevParent;
      this.rank[entry.parent] = entry.prevRank;
      this.size[entry.parent] = entry.prevSize;
      this.components += 1;
    }

    while (
      this.checkpoints.length > 0 &&
      this.checkpoints[this.checkpoints.length - 1].version > target
    ) {
      this.checkpoints.pop();
    }

    return this.components;
  }

  getComponentCount() {
    return this.components;
  }

  getSize(x) {
    return this.size[this.find(x)];
  }

  getRank(x) {
    return this.rank[this.find(x)];
  }

  getDepth(x) {
    this._assertNode(x, 'x');
    let depth = 0;
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
      depth += 1;
    }
    return depth;
  }

  getMaxDepth() {
    let maxDepth = 0;
    for (let i = 0; i < this.n; i++) {
      const depth = this.getDepth(i);
      if (depth > maxDepth) {
        maxDepth = depth;
      }
    }
    return maxDepth;
  }

  getComponents() {
    const groups = new Map();
    for (let i = 0; i < this.n; i++) {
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

  getCheckpoints() {
    return this.checkpoints.map((cp) => ({ ...cp }));
  }

  getHistory() {
    return this.history.map((entry) => ({ ...entry }));
  }

  getForestSnapshot() {
    const roots = [];
    const children = Array.from({ length: this.n }, () => []);
    for (let i = 0; i < this.n; i++) {
      if (this.parent[i] === i) {
        roots.push(i);
      } else {
        children[this.parent[i]].push(i);
      }
    }
    for (let i = 0; i < this.n; i++) {
      children[i].sort((a, b) => a - b);
    }
    roots.sort((a, b) => a - b);

    return {
      n: this.n,
      strategy: this.strategy,
      components: this.components,
      historyLength: this.history.length,
      maxDepth: this.getMaxDepth(),
      parent: this.parent.slice(),
      rank: this.rank.slice(),
      size: this.size.slice(),
      roots,
      children,
    };
  }

  reset() {
    this.parent = Array.from({ length: this.n }, (_, i) => i);
    this.rank = new Array(this.n).fill(0);
    this.size = new Array(this.n).fill(1);
    this.components = this.n;
    this.history = [];
    this.checkpoints = [];
    this._nextCheckpointId = 1;
  }
}

const SENSOR_LABELS = [
  'Boiler',
  'Turbine',
  'HVAC',
  'Valve',
  'Pump',
  'Solar',
  'Relay',
  'Chiller',
  'Substation',
  'Conveyor',
  'Gateway',
  'Exhaust',
  'Cooling',
  'Press',
  'Feeder',
  'Battery',
  'Inverter',
  'Scrubber',
  'Flowmeter',
  'Sensor',
];

const SVG_NS = 'http://www.w3.org/2000/svg';

function sensorName(index) {
  return SENSOR_LABELS[index % SENSOR_LABELS.length];
}

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function computeTreeLayout(forest) {
  const { n, roots, children } = forest;
  const colWidth = 84;
  const levelHeight = 86;
  const treeGap = 28;
  const shelfGap = 52;
  const padX = 48;
  const padTop = 52;
  const padBottom = 46;
  const maxShelfCols = Math.max(8, Math.min(10, n));

  const subtreeWidth = new Array(n).fill(1);
  const treeHeight = new Array(n).fill(0);

  const measure = (node) => {
    const kids = children[node];
    if (kids.length === 0) {
      subtreeWidth[node] = 1;
      treeHeight[node] = 0;
      return;
    }
    let widthSum = 0;
    let maxChildH = 0;
    for (const kid of kids) {
      measure(kid);
      widthSum += subtreeWidth[kid];
      if (treeHeight[kid] > maxChildH) {
        maxChildH = treeHeight[kid];
      }
    }
    subtreeWidth[node] = Math.max(1, widthSum);
    treeHeight[node] = maxChildH + 1;
  };

  for (const root of roots) {
    measure(root);
  }

  // Group roots into horizontal shelves so isolated forests stay legible.
  const shelves = [];
  let currentShelf = [];
  let currentCols = 0;
  for (const root of roots) {
    const w = subtreeWidth[root];
    if (currentShelf.length > 0 && currentCols + w > maxShelfCols) {
      shelves.push(currentShelf);
      currentShelf = [root];
      currentCols = w;
    } else {
      currentShelf.push(root);
      currentCols += w;
    }
  }
  if (currentShelf.length > 0) {
    shelves.push(currentShelf);
  }

  const positions = new Array(n);
  let maxRowWidth = 0;
  let cursorY = padTop;

  const place = (node, startX, depthY) => {
    const kids = children[node];
    if (kids.length === 0) {
      positions[node] = { x: startX + colWidth / 2, y: depthY };
      return;
    }
    let childX = startX;
    for (const kid of kids) {
      place(kid, childX, depthY + levelHeight);
      childX += subtreeWidth[kid] * colWidth;
    }
    const firstPos = positions[kids[0]].x;
    const lastPos = positions[kids[kids.length - 1]].x;
    positions[node] = { x: (firstPos + lastPos) / 2, y: depthY };
  };

  for (const shelf of shelves) {
    const rowWidth =
      shelf.reduce((acc, r) => acc + subtreeWidth[r] * colWidth, 0) +
      Math.max(0, shelf.length - 1) * treeGap;
    if (rowWidth > maxRowWidth) {
      maxRowWidth = rowWidth;
    }

    let cursorX = padX;
    let maxShelfHeight = 0;
    for (const root of shelf) {
      place(root, cursorX, cursorY);
      cursorX += subtreeWidth[root] * colWidth + treeGap;
      if (treeHeight[root] > maxShelfHeight) {
        maxShelfHeight = treeHeight[root];
      }
    }
    cursorY += (maxShelfHeight + 1) * levelHeight + shelfGap;
  }

  const width = Math.max(640, maxRowWidth + padX * 2);
  const height = Math.max(290, cursorY - shelfGap + padBottom);
  return { positions, width, height };
}

function initShowcaseApp() {
  const rootEl = document.getElementById('dsu-app');
  if (!rootEl) return;

  const nodeCountEl = document.getElementById('node-count-input');
  const strategyEl = document.getElementById('strategy-select');
  const resizeBtn = document.getElementById('btn-resize');
  const nodeUEl = document.getElementById('node-u');
  const nodeVEl = document.getElementById('node-v');
  const unionBtn = document.getElementById('btn-union');
  const findBtn = document.getElementById('btn-find');
  const checkBtn = document.getElementById('btn-check');
  const labelInput = document.getElementById('checkpoint-label');
  const snapshotBtn = document.getElementById('btn-snapshot');
  const rollbackBtn = document.getElementById('btn-rollback');
  const rollbackZeroBtn = document.getElementById('btn-rollback-zero');
  const demoBtn = document.getElementById('btn-demo');
  const resetBtn = document.getElementById('btn-reset');

  const compBadgeEl = document.getElementById('component-count-badge');
  const historyMetricEl = document.getElementById('metric-history');
  const depthMetricEl = document.getElementById('metric-depth');
  const boundMetricEl = document.getElementById('metric-bound');
  const cpMetricEl = document.getElementById('metric-checkpoints');
  const forestSvg = document.getElementById('forest-svg');
  const checkpointStackEl = document.getElementById('checkpoint-stack');
  const pointerListEl = document.getElementById('pointer-list');
  const historyLogEl = document.getElementById('history-log');
  const statusBannerEl = document.getElementById('status-banner');
  const clickTargetHintEl = document.getElementById('click-target-hint');

  let dsu = new SmartIotNexusRollbackDsu(12, { strategy: 'rank' });
  let highlightedNodes = new Set();
  let highlightedEdges = new Set();
  let latestMergedEdge = null;
  let nextClickTarget = 'u';
  let eventLog = [];

  const pushLog = (message, tone = 'info') => {
    eventLog.unshift({ message, tone, step: dsu.history.length });
    if (eventLog.length > 24) {
      eventLog.length = 24;
    }
    statusBannerEl.textContent = message;
    statusBannerEl.dataset.tone = tone;
  };

  const clearHighlights = () => {
    highlightedNodes = new Set();
    highlightedEdges = new Set();
    latestMergedEdge = null;
  };

  const seedDemoMesh = () => {
    dsu.reset();
    clearHighlights();
    eventLog = [];

    if (dsu.n >= 4) {
      dsu.union(0, 1);
      if (dsu.n >= 5) dsu.union(1, 2);
      dsu.snapshot('Boiler Loop');
    }
    if (dsu.n >= 7) {
      dsu.union(3, 4);
      dsu.union(4, 5);
      dsu.union(6, 7 % dsu.n);
      dsu.snapshot('Valve & Relay Mesh');
    }
    if (dsu.n >= 9) {
      dsu.union(0, 3);
      latestMergedEdge = `${dsu.history[dsu.history.length - 1].child}->${dsu.history[dsu.history.length - 1].parent}`;
    }
    pushLog(
      `Loaded sample IoT mesh (${dsu.n} sensors, ${dsu.getComponentCount()} clusters, ${dsu.getCheckpoints().length} checkpoints).`,
      'ok'
    );
  };

  const populateSelectors = () => {
    const prevU = Math.min(Number(nodeUEl.value || 0), Math.max(0, dsu.n - 1));
    const prevV = Math.min(Number(nodeVEl.value || 1), Math.max(0, dsu.n - 1));

    const buildOptions = (selected) =>
      Array.from({ length: dsu.n }, (_, i) => {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `S${i} · ${sensorName(i)}`;
        if (i === selected) opt.selected = true;
        return opt;
      });

    nodeUEl.replaceChildren(...buildOptions(prevU));
    nodeVEl.replaceChildren(...buildOptions(prevV));
  };

  const renderSvgForest = (forest) => {
    const { positions, width, height } = computeTreeLayout(forest);
    forestSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    const defs = createSvgElement('defs');
    const mkArrow = (id, color) => {
      const marker = createSvgElement('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '8.5',
        refY: '5',
        markerWidth: '6.5',
        markerHeight: '6.5',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(createSvgElement('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: color }));
      return marker;
    };
    defs.appendChild(mkArrow('arrow-default', '#64748b'));
    defs.appendChild(mkArrow('arrow-path', '#38bdf8'));
    defs.appendChild(mkArrow('arrow-merged', '#f59e0b'));

    const edgeLayer = createSvgElement('g', { class: 'edge-layer' });
    const nodeLayer = createSvgElement('g', { class: 'node-layer' });
    const nodeRadius = 22;

    // Draw directed parent-pointer edges: child -> parent
    for (let i = 0; i < forest.n; i++) {
      const p = forest.parent[i];
      if (p === i) continue;
      const start = positions[i];
      const end = positions[p];
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;
      const x1 = start.x + ux * (nodeRadius + 1);
      const y1 = start.y + uy * (nodeRadius + 1);
      const x2 = end.x - ux * (nodeRadius + 4);
      const y2 = end.y - uy * (nodeRadius + 4);

      const edgeKey = `${i}->${p}`;
      let edgeClass = 'parent-link';
      let markerId = 'arrow-default';
      if (latestMergedEdge === edgeKey) {
        edgeClass += ' is-merged';
        markerId = 'arrow-merged';
      } else if (highlightedEdges.has(edgeKey)) {
        edgeClass += ' is-highlighted';
        markerId = 'arrow-path';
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
      title.textContent = `parent[S${i}] = S${p}`;
      line.appendChild(title);
      edgeLayer.appendChild(line);
    }

    // Draw nodes with root-leader badges and rank/size telemetry
    const selectedU = Number(nodeUEl.value);
    const selectedV = Number(nodeVEl.value);
    for (let i = 0; i < forest.n; i++) {
      const pos = positions[i];
      const isRoot = forest.parent[i] === i;
      const isHighlighted = highlightedNodes.has(i);
      const groupClasses = ['forest-node'];
      if (isRoot) groupClasses.push('is-root');
      if (isHighlighted) groupClasses.push('is-highlighted');
      if (i === selectedU || i === selectedV) groupClasses.push('is-selected');

      const g = createSvgElement('g', {
        class: groupClasses.join(' '),
        transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
        role: 'button',
        tabindex: '0',
        'aria-label': `Sensor S${i} ${sensorName(i)}, ${isRoot ? 'root leader' : `parent S${forest.parent[i]}`}, rank ${forest.rank[i]}, size ${forest.size[i]}`,
      });

      if (isRoot) {
        g.appendChild(createSvgElement('circle', { r: nodeRadius + 5, class: 'root-halo' }));
        const crown = createSvgElement('text', {
          x: '0',
          y: String(-(nodeRadius + 10)),
          class: 'root-tag',
          'text-anchor': 'middle',
        });
        crown.textContent = 'LEADER';
        g.appendChild(crown);
      }

      g.appendChild(createSvgElement('circle', { r: nodeRadius, class: 'node-circle' }));

      const label = createSvgElement('text', {
        x: '0',
        y: '4',
        class: 'node-id',
        'text-anchor': 'middle',
      });
      label.textContent = `S${i}`;
      g.appendChild(label);

      const meta = createSvgElement('text', {
        x: '0',
        y: String(nodeRadius + 15),
        class: 'node-meta',
        'text-anchor': 'middle',
      });
      meta.textContent = isRoot
        ? `r:${forest.rank[i]} s:${forest.size[i]}`
        : `p:S${forest.parent[i]}`;
      g.appendChild(meta);

      const handlePick = () => {
        if (nextClickTarget === 'u') {
          nodeUEl.value = String(i);
          nextClickTarget = 'v';
        } else {
          nodeVEl.value = String(i);
          nextClickTarget = 'u';
        }
        const trace = dsu.findWithPath(i);
        highlightedNodes = new Set(trace.path);
        highlightedEdges = new Set();
        for (let k = 0; k < trace.path.length - 1; k++) {
          highlightedEdges.add(`${trace.path[k]}->${trace.path[k + 1]}`);
        }
        latestMergedEdge = null;
        clickTargetHintEl.textContent = `Next node click sets: Node ${nextClickTarget.toUpperCase()}`;
        pushLog(
          `Selected S${i} (${sensorName(i)}) → root leader S${trace.root} · path: ${trace.path.map((n) => `S${n}`).join(' → ')}`,
          'info'
        );
        render();
      };

      g.addEventListener('click', handlePick);
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePick();
        }
      });

      nodeLayer.appendChild(g);
    }

    forestSvg.replaceChildren(defs, edgeLayer, nodeLayer);
  };

  const renderCheckpoints = () => {
    const cps = dsu.getCheckpoints().slice().reverse();
    if (cps.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'checkpoint-empty';
      empty.textContent = 'No saved checkpoints yet. Capture a snapshot before risky merges.';
      checkpointStackEl.replaceChildren(empty);
      return;
    }

    const cards = cps.map((cp, idx) => {
      const card = document.createElement('article');
      card.className = idx === 0 ? 'checkpoint-card is-top' : 'checkpoint-card';

      const head = document.createElement('div');
      head.className = 'checkpoint-head';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'checkpoint-title-wrap';

      const name = document.createElement('span');
      name.className = 'checkpoint-name';
      name.textContent = cp.label;
      titleWrap.appendChild(name);

      if (idx === 0) {
        const tag = document.createElement('span');
        tag.className = 'checkpoint-top-tag';
        tag.textContent = 'TOP';
        titleWrap.appendChild(tag);
      }

      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'btn btn-ghost btn-sm';
      restoreBtn.textContent = 'Restore';
      restoreBtn.addEventListener('click', () => {
        const prevLen = dsu.history.length;
        const restored = dsu.rollback(cp.version);
        const undone = prevLen - dsu.history.length;
        clearHighlights();
        pushLog(
          `Rolled back to "${cp.label}" (v${cp.version}) · undone ${undone} union(s), ${restored} component(s).`,
          'warn'
        );
        render();
      });

      head.append(titleWrap, restoreBtn);

      const meta = document.createElement('div');
      meta.className = 'checkpoint-meta';
      const stats = [
        `v${cp.version}`,
        `${cp.components} comp`,
        `depth ${cp.maxDepth}`,
      ];
      for (const s of stats) {
        const pill = document.createElement('span');
        pill.className = 'meta-chip';
        pill.textContent = s;
        meta.appendChild(pill);
      }

      card.append(head, meta);
      return card;
    });

    checkpointStackEl.replaceChildren(...cards);
  };

  const renderPointerTable = (forest) => {
    const items = Array.from({ length: forest.n }, (_, i) => {
      const root = dsu.find(i);
      const isRoot = root === i;
      const chip = document.createElement('div');
      chip.className = isRoot ? 'pointer-chip is-root' : 'pointer-chip';

      const idSpan = document.createElement('span');
      idSpan.className = 'pointer-id';
      idSpan.textContent = `S${i}`;

      const arrowSpan = document.createElement('span');
      arrowSpan.className = 'pointer-arrow';
      arrowSpan.textContent = isRoot ? '★' : '→';

      const targetSpan = document.createElement('span');
      targetSpan.className = 'pointer-target';
      targetSpan.textContent = isRoot
        ? `LEADER (r:${forest.rank[i]}, s:${forest.size[i]})`
        : `p:S${forest.parent[i]} (root S${root})`;

      chip.append(idSpan, arrowSpan, targetSpan);
      return chip;
    });
    pointerListEl.replaceChildren(...items);
  };

  const renderHistoryLog = () => {
    if (eventLog.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'log-item';
      empty.textContent = 'Ready for DSU operations.';
      historyLogEl.replaceChildren(empty);
      return;
    }

    const rows = eventLog.map((item) => {
      const li = document.createElement('li');
      li.className = `log-item tone-${item.tone}`;
      const step = document.createElement('span');
      step.className = 'log-step';
      step.textContent = `v${item.step}`;
      const msg = document.createElement('span');
      msg.textContent = item.message;
      li.append(step, msg);
      return li;
    });
    historyLogEl.replaceChildren(...rows);
  };

  const render = () => {
    const forest = dsu.getForestSnapshot();
    const logBound = forest.n > 1 ? Math.floor(Math.log2(forest.n)) : 0;

    compBadgeEl.textContent = `${forest.components} Component${forest.components === 1 ? '' : 's'}`;
    historyMetricEl.textContent = String(forest.historyLength);
    depthMetricEl.textContent = String(forest.maxDepth);
    boundMetricEl.textContent = `≤ ${logBound}`;
    cpMetricEl.textContent = String(dsu.checkpoints.length);
    rollbackBtn.disabled = dsu.history.length === 0 && dsu.checkpoints.length === 0;
    rollbackZeroBtn.disabled = dsu.history.length === 0 && dsu.checkpoints.length === 0;

    renderSvgForest(forest);
    renderCheckpoints();
    renderPointerTable(forest);
    renderHistoryLog();
  };

  unionBtn.addEventListener('click', () => {
    const u = Number(nodeUEl.value);
    const v = Number(nodeVEl.value);
    const merged = dsu.union(u, v);
    if (merged) {
      const last = dsu.history[dsu.history.length - 1];
      highlightedNodes = new Set([u, v, last.child, last.parent]);
      highlightedEdges = new Set();
      latestMergedEdge = `${last.child}->${last.parent}`;
      pushLog(
        `union(S${u}, S${v}) merged S${last.child} → S${last.parent} via ${dsu.strategy} (${dsu.getComponentCount()} components remaining).`,
        'ok'
      );
    } else {
      const trace = dsu.findWithPath(u);
      highlightedNodes = new Set(trace.path);
      highlightedEdges = new Set();
      for (let k = 0; k < trace.path.length - 1; k++) {
        highlightedEdges.add(`${trace.path[k]}->${trace.path[k + 1]}`);
      }
      latestMergedEdge = null;
      const kind = u === v ? 'Self-loop' : 'Redundant union';
      pushLog(
        `${kind}: union(S${u}, S${v}) is idempotent (already under leader S${trace.root}). Undo stack unchanged.`,
        'info'
      );
    }
    render();
  });

  findBtn.addEventListener('click', () => {
    const u = Number(nodeUEl.value);
    const trace = dsu.findWithPath(u);
    highlightedNodes = new Set(trace.path);
    highlightedEdges = new Set();
    for (let k = 0; k < trace.path.length - 1; k++) {
      highlightedEdges.add(`${trace.path[k]}->${trace.path[k + 1]}`);
    }
    latestMergedEdge = null;
    pushLog(
      `find(S${u}) = S${trace.root} · depth ${trace.path.length - 1} · path: ${trace.path.map((n) => `S${n}`).join(' → ')}`,
      'info'
    );
    render();
  });

  checkBtn.addEventListener('click', () => {
    const u = Number(nodeUEl.value);
    const v = Number(nodeVEl.value);
    const traceU = dsu.findWithPath(u);
    const traceV = dsu.findWithPath(v);
    const isConnected = traceU.root === traceV.root;
    highlightedNodes = new Set([...traceU.path, ...traceV.path]);
    highlightedEdges = new Set();
    for (let k = 0; k < traceU.path.length - 1; k++) {
      highlightedEdges.add(`${traceU.path[k]}->${traceU.path[k + 1]}`);
    }
    for (let k = 0; k < traceV.path.length - 1; k++) {
      highlightedEdges.add(`${traceV.path[k]}->${traceV.path[k + 1]}`);
    }
    latestMergedEdge = null;
    pushLog(
      isConnected
        ? `connected(S${u}, S${v}) = true (shared leader S${traceU.root}).`
        : `connected(S${u}, S${v}) = false (leaders S${traceU.root} ≠ S${traceV.root}).`,
      isConnected ? 'ok' : 'warn'
    );
    render();
  });

  snapshotBtn.addEventListener('click', () => {
    const label = labelInput.value.trim();
    const version = dsu.snapshot(label);
    labelInput.value = '';
    const saved = dsu.checkpoints[dsu.checkpoints.length - 1];
    pushLog(
      `Created checkpoint "${saved.label}" at v${version} (${saved.components} components).`,
      'ok'
    );
    render();
  });

  rollbackBtn.addEventListener('click', () => {
    const top = dsu.checkpoints[dsu.checkpoints.length - 1];
    const prevLen = dsu.history.length;
    const restored = dsu.rollback();
    const undone = prevLen - dsu.history.length;
    clearHighlights();
    const targetName = top ? `"${top.label}" (v${top.version})` : 'initial state (v0)';
    pushLog(
      `Rolled back to ${targetName} · undone ${undone} union(s), ${restored} component(s).`,
      'warn'
    );
    render();
  });

  rollbackZeroBtn.addEventListener('click', () => {
    const prevLen = dsu.history.length;
    dsu.rollback(0);
    clearHighlights();
    pushLog(
      `Rolled back to v0 · undone ${prevLen} union(s), ${dsu.getComponentCount()} isolated sensors.`,
      'warn'
    );
    render();
  });

  resizeBtn.addEventListener('click', () => {
    const rawCount = Number(nodeCountEl.value);
    const clamped = Number.isFinite(rawCount) ? Math.min(20, Math.max(4, Math.round(rawCount))) : 12;
    nodeCountEl.value = String(clamped);
    const strategy = strategyEl.value === 'size' ? 'size' : 'rank';
    dsu = new SmartIotNexusRollbackDsu(clamped, { strategy });
    clearHighlights();
    eventLog = [];
    populateSelectors();
    pushLog(`Initialized fresh ${clamped}-sensor forest using union-by-${strategy}.`, 'info');
    render();
  });

  strategyEl.addEventListener('change', () => {
    const strategy = strategyEl.value === 'size' ? 'size' : 'rank';
    dsu = new SmartIotNexusRollbackDsu(dsu.n, { strategy });
    clearHighlights();
    eventLog = [];
    pushLog(`Switched heuristic to union-by-${strategy} and reset forest.`, 'info');
    render();
  });

  demoBtn.addEventListener('click', () => {
    seedDemoMesh();
    render();
  });

  resetBtn.addEventListener('click', () => {
    dsu.reset();
    clearHighlights();
    pushLog(`Reset all ${dsu.n} sensor nodes to singleton components.`, 'warn');
    render();
  });

  nodeUEl.addEventListener('change', render);
  nodeVEl.addEventListener('change', render);

  populateSelectors();
  seedDemoMesh();
  render();
}

if (typeof document !== 'undefined') {
  initShowcaseApp();
}
