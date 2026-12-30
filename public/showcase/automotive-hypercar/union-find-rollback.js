export const DEFAULT_HYPERCAR_SUBSYSTEMS = Object.freeze([
  'ECU-MAIN',
  'CAN-BUS',
  'INV-FL',
  'INV-FR',
  'INV-RL',
  'INV-RR',
  'BAT-CELL',
  'BMS-CTRL',
  'TORQ-VEC',
  'AERO-DRS',
  'THERM-LP',
  'LIDAR-01'
]);

/**
 * In-memory Disjoint Set Union (Union-Find) engine for Automotive Hypercar
 * supporting union-by-rank (default) or union-by-size, connected-component
 * tracking, named checkpoint creation, and reversible state rollback.
 *
 * Path compression is intentionally omitted in find(x) so every union mutates
 * at most one parent link. This guarantees O(log n) worst-case find/union
 * depth (<= floor(log2(n))) and O(1) undo per reverted merge (O(k) to roll
 * back k merges to a checkpoint).
 */
export class AutomotiveHypercarRollbackDsu {
  constructor(size = 10, options = {}) {
    if (!Number.isInteger(size) || size < 0) {
      throw new RangeError(`DSU size must be a non-negative integer, received: ${size}`);
    }

    const opts = options && typeof options === 'object' ? options : {};
    const strategy = opts.strategy ?? 'rank';
    if (strategy !== 'rank' && strategy !== 'size') {
      throw new RangeError(`Strategy must be "rank" or "size", received: ${strategy}`);
    }

    this.n = size;
    this.strategy = strategy;
    this.labels = Array.from({ length: size }, (_, i) => {
      if (Array.isArray(opts.labels) && typeof opts.labels[i] === 'string' && opts.labels[i].trim()) {
        return opts.labels[i].trim();
      }
      return `Node ${i}`;
    });

    this.parent = new Int32Array(size);
    this.rank = new Int32Array(size);
    this.sizeArr = new Int32Array(size);
    for (let i = 0; i < size; i += 1) {
      this.parent[i] = i;
      this.rank[i] = 0;
      this.sizeArr[i] = 1;
    }

    this.components = size;
    this.history = [];
    this.checkpoints = [];
    this._nextCheckpointId = 1;
    this.lastOperation = null;
  }

  _assertIndex(x) {
    if (!Number.isInteger(x) || x < 0 || x >= this.n) {
      throw new RangeError(`Node index ${x} is out of bounds [0, ${Math.max(0, this.n - 1)}].`);
    }
  }

  /**
   * Finds the canonical root leader for node x without path compression.
   * Time complexity: O(log n) worst case.
   */
  find(x) {
    this._assertIndex(x);
    let curr = x;
    while (this.parent[curr] !== curr) {
      curr = this.parent[curr];
    }
    return curr;
  }

  /**
   * Returns the root leader and traversed parent-pointer path for inspection.
   */
  findWithPath(x) {
    this._assertIndex(x);
    const path = [x];
    let curr = x;
    while (this.parent[curr] !== curr) {
      curr = this.parent[curr];
      path.push(curr);
    }
    return {
      node: x,
      root: curr,
      path,
      depth: path.length - 1
    };
  }

  /**
   * Checks whether nodes a and b share the same connected-component leader.
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing a and b using union-by-rank or union-by-size.
   * Returns true if two distinct components were merged, or false for self-loops
   * and already-connected (redundant) unions.
   */
  union(a, b) {
    this._assertIndex(a);
    this._assertIndex(b);

    let rootA = this.find(a);
    let rootB = this.find(b);

    if (rootA === rootB) {
      this.lastOperation = {
        type: 'union',
        merged: false,
        reason: a === b ? 'self-loop' : 'already-connected',
        a,
        b,
        root: rootA,
        components: this.components,
        step: this.history.length
      };
      return false;
    }

    let rankIncreased = false;
    if (this.strategy === 'size') {
      if (this.sizeArr[rootA] < this.sizeArr[rootB]) {
        const tmp = rootA;
        rootA = rootB;
        rootB = tmp;
      }
    } else {
      if (this.rank[rootA] < this.rank[rootB]) {
        const tmp = rootA;
        rootA = rootB;
        rootB = tmp;
      }
      if (this.rank[rootA] === this.rank[rootB]) {
        rankIncreased = true;
      }
    }

    const record = {
      step: this.history.length + 1,
      a,
      b,
      parentRoot: rootA,
      childRoot: rootB,
      prevParent: this.parent[rootB],
      prevRank: this.rank[rootA],
      prevSize: this.sizeArr[rootA],
      prevComponents: this.components,
      rankIncreased,
      strategy: this.strategy
    };

    this.history.push(record);
    this.parent[rootB] = rootA;
    this.sizeArr[rootA] += this.sizeArr[rootB];
    if (rankIncreased) {
      this.rank[rootA] += 1;
    }
    this.components -= 1;

    this.lastOperation = {
      type: 'union',
      merged: true,
      ...record,
      newRank: this.rank[rootA],
      newSize: this.sizeArr[rootA],
      components: this.components
    };
    return true;
  }

  /**
   * Creates a named checkpoint capturing the current undo-history depth.
   * Returns the integer checkpoint token to pass directly to rollback(checkpoint).
   */
  snapshot(label = '') {
    const token = this.history.length;
    const id = this._nextCheckpointId++;
    const cleanLabel =
      typeof label === 'string' && label.trim()
        ? label.trim()
        : `CP-${String(id).padStart(2, '0')}`;

    const entry = {
      id,
      label: cleanLabel,
      token,
      historyLength: token,
      components: this.components
    };
    this.checkpoints.push(entry);

    this.lastOperation = {
      type: 'snapshot',
      checkpoint: { ...entry },
      components: this.components,
      step: token
    };
    return token;
  }

  /**
   * Rolls DSU state back to the given checkpoint token, or pops the latest
   * saved checkpoint when called with no argument.
   * Each undone merge restores parent, rank, size, and component count in O(1).
   * Returns the number of merged operations reverted.
   */
  rollback(checkpoint) {
    let target;
    let restoredLabel = '';

    if (checkpoint === undefined) {
      if (this.checkpoints.length === 0) {
        this.lastOperation = {
          type: 'rollback',
          undone: 0,
          restoredTo: this.history.length,
          label: '',
          emptyStack: true,
          components: this.components
        };
        return 0;
      }
      const popped = this.checkpoints.pop();
      target = popped.historyLength;
      restoredLabel = popped.label;
    } else if (typeof checkpoint === 'number') {
      if (!Number.isInteger(checkpoint) || checkpoint < 0 || checkpoint > this.history.length) {
        throw new RangeError(
          `Checkpoint ${checkpoint} is out of bounds [0, ${this.history.length}].`
        );
      }
      target = checkpoint;
      this.checkpoints = this.checkpoints.filter((cp) => cp.historyLength <= target);
      let matching = null;
      for (let i = this.checkpoints.length - 1; i >= 0; i -= 1) {
        if (this.checkpoints[i].historyLength === target) {
          matching = this.checkpoints[i];
          break;
        }
      }
      restoredLabel = matching ? matching.label : `op #${target}`;
    } else {
      throw new TypeError('Checkpoint must be a non-negative integer token or undefined.');
    }

    let undone = 0;
    while (this.history.length > target) {
      const entry = this.history.pop();
      this.parent[entry.childRoot] = entry.prevParent;
      this.rank[entry.parentRoot] = entry.prevRank;
      this.sizeArr[entry.parentRoot] = entry.prevSize;
      this.components = entry.prevComponents;
      undone += 1;
    }

    this.lastOperation = {
      type: 'rollback',
      undone,
      restoredTo: target,
      label: restoredLabel,
      emptyStack: false,
      components: this.components
    };
    return undone;
  }

  /**
   * Returns the current number of disjoint connected components.
   */
  getComponentCount() {
    return this.components;
  }

  /**
   * Returns the size of the component containing node x.
   */
  getComponentSize(x) {
    return this.sizeArr[this.find(x)];
  }

  /**
   * Returns the rank stored at the root leader of node x.
   */
  getRank(x) {
    return this.rank[this.find(x)];
  }

  /**
   * Returns the number of effective merges recorded on the undo stack.
   */
  getHistoryLength() {
    return this.history.length;
  }

  /**
   * Returns a cloned array of saved checkpoint metadata entries.
   */
  getCheckpoints() {
    return this.checkpoints.map((cp) => ({ ...cp }));
  }

  /**
   * Returns a cloned array of undo-history entries.
   */
  getHistory() {
    return this.history.map((entry) => ({ ...entry }));
  }

  /**
   * Returns a structured snapshot of the forest for rendering and assertions.
   */
  getForestState() {
    const childrenByNode = Array.from({ length: this.n }, () => []);
    const roots = [];

    for (let i = 0; i < this.n; i += 1) {
      if (this.parent[i] === i) {
        roots.push(i);
      } else {
        childrenByNode[this.parent[i]].push(i);
      }
    }

    const depths = new Int32Array(this.n);
    const rootOf = new Int32Array(this.n);
    let maxDepth = 0;

    for (const rootId of roots) {
      const stack = [{ id: rootId, depth: 0 }];
      while (stack.length > 0) {
        const current = stack.pop();
        depths[current.id] = current.depth;
        rootOf[current.id] = rootId;
        if (current.depth > maxDepth) {
          maxDepth = current.depth;
        }
        const kids = childrenByNode[current.id];
        for (let k = kids.length - 1; k >= 0; k -= 1) {
          stack.push({ id: kids[k], depth: current.depth + 1 });
        }
      }
    }

    const nodes = Array.from({ length: this.n }, (_, i) => ({
      id: i,
      label: this.labels[i],
      parent: this.parent[i],
      isRoot: this.parent[i] === i,
      root: rootOf[i],
      rank: this.rank[i],
      size: this.sizeArr[i],
      depth: depths[i],
      children: childrenByNode[i]
    }));

    return {
      nodes,
      roots,
      maxDepth,
      depthBound: this.n > 0 ? Math.floor(Math.log2(this.n)) : 0,
      components: this.components,
      historyLength: this.history.length,
      strategy: this.strategy
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser UI Controller (guarded so Node.js imports stay side-effect free)    */
/* -------------------------------------------------------------------------- */

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function createEl(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) {
    el.className = className;
  }
  if (text !== '') {
    el.textContent = text;
  }
  return el;
}

function computeForestLayout(state) {
  const nodeGapX = 114;
  const levelGapY = 104;
  const treeGapX = 36;
  const padX = 48;
  const padTop = 58;
  const padBottom = 56;

  const nodeMap = new Map();
  for (const node of state.nodes) {
    nodeMap.set(node.id, node);
  }

  const subtreeWidth = new Map();
  function measure(id) {
    const node = nodeMap.get(id);
    if (node.children.length === 0) {
      subtreeWidth.set(id, nodeGapX);
      return nodeGapX;
    }
    let total = 0;
    for (const childId of node.children) {
      total += measure(childId);
    }
    const width = Math.max(nodeGapX, total);
    subtreeWidth.set(id, width);
    return width;
  }

  const positions = new Map();
  function place(id, leftX, depth) {
    const node = nodeMap.get(id);
    const width = subtreeWidth.get(id);
    positions.set(id, { x: leftX + width / 2, y: padTop + depth * levelGapY });

    if (node.children.length > 0) {
      let childrenTotal = 0;
      for (const childId of node.children) {
        childrenTotal += subtreeWidth.get(childId);
      }
      let cursorX = leftX + (width - childrenTotal) / 2;
      for (const childId of node.children) {
        place(childId, cursorX, depth + 1);
        cursorX += subtreeWidth.get(childId);
      }
    }
  }

  let cursorX = padX;
  for (const rootId of state.roots) {
    const w = measure(rootId);
    place(rootId, cursorX, 0);
    cursorX += w + treeGapX;
  }

  const width = Math.max(660, cursorX - treeGapX + padX);
  const height = Math.max(260, padTop + state.maxDepth * levelGapY + padBottom);
  return { positions, width, height };
}

export function initAutomotiveHypercarDsuApp(doc = globalThis.document) {
  if (!doc) {
    return null;
  }

  const els = {
    componentBadge: doc.getElementById('component-count-badge'),
    strategyBadge: doc.getElementById('strategy-badge'),
    metricComponents: doc.getElementById('metric-components'),
    metricHistory: doc.getElementById('metric-history'),
    metricCheckpoints: doc.getElementById('metric-checkpoints'),
    metricDepth: doc.getElementById('metric-depth'),
    nodeCountSelect: doc.getElementById('node-count-select'),
    strategySelect: doc.getElementById('strategy-select'),
    nodeU: doc.getElementById('node-u'),
    nodeV: doc.getElementById('node-v'),
    btnUnion: doc.getElementById('btn-union'),
    btnFind: doc.getElementById('btn-find'),
    btnConnected: doc.getElementById('btn-connected'),
    btnDemo: doc.getElementById('btn-demo'),
    btnRandom: doc.getElementById('btn-random'),
    btnReset: doc.getElementById('btn-reset'),
    checkpointLabel: doc.getElementById('checkpoint-label'),
    btnSnapshot: doc.getElementById('btn-snapshot'),
    btnRollbackLatest: doc.getElementById('btn-rollback-latest'),
    btnRollbackZero: doc.getElementById('btn-rollback-zero'),
    checkpointStack: doc.getElementById('checkpoint-stack'),
    forestSvg: doc.getElementById('forest-svg'),
    pathInspector: doc.getElementById('path-inspector'),
    stateTableBody: doc.getElementById('state-table-body'),
    opLog: doc.getElementById('op-log'),
    statusBanner: doc.getElementById('status-banner')
  };

  if (!els.forestSvg || !els.btnUnion) {
    return null;
  }

  let dsu = createDsuInstance(10, 'rank');
  let highlightedPath = new Set();
  let highlightedEdges = new Set();
  let lastChangedNodeIds = new Set();
  let latestMergedEdge = null;
  const logEntries = [];

  function createDsuInstance(size, strategy) {
    const labels = DEFAULT_HYPERCAR_SUBSYSTEMS.slice(0, size);
    return new AutomotiveHypercarRollbackDsu(size, { labels, strategy });
  }

  function clearHighlights() {
    highlightedPath = new Set();
    highlightedEdges = new Set();
    lastChangedNodeIds = new Set();
    latestMergedEdge = null;
  }

  function pushLog(kind, message) {
    const timestamp = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    logEntries.unshift({ kind, message, timestamp });
    if (logEntries.length > 20) {
      logEntries.pop();
    }
  }

  function setBanner(kind, message) {
    if (!els.statusBanner) {
      return;
    }
    els.statusBanner.className = `status-banner status-${kind}`;
    els.statusBanner.textContent = message;
  }

  function populateNodeSelects() {
    const prevU = els.nodeU.value;
    const prevV = els.nodeV.value;

    els.nodeU.replaceChildren();
    els.nodeV.replaceChildren();

    for (let i = 0; i < dsu.n; i += 1) {
      const text = `${i} · ${dsu.labels[i]}`;
      const optU = createEl('option', '', text);
      optU.value = String(i);
      const optV = createEl('option', '', text);
      optV.value = String(i);
      els.nodeU.appendChild(optU);
      els.nodeV.appendChild(optV);
    }

    const fallbackU = 0;
    const fallbackV = dsu.n > 1 ? 1 : 0;
    els.nodeU.value = prevU !== '' && Number(prevU) < dsu.n ? prevU : String(fallbackU);
    els.nodeV.value = prevV !== '' && Number(prevV) < dsu.n ? prevV : String(fallbackV);
  }

  function resetPathInspector(text) {
    if (els.pathInspector) {
      els.pathInspector.replaceChildren();
      els.pathInspector.textContent =
        text || 'Click any subsystem node in the forest to inspect its parent-pointer find(x) path.';
    }
  }

  function highlightFindPath(nodeId, updateBanner = true) {
    const result = dsu.findWithPath(nodeId);
    highlightedPath = new Set(result.path);
    highlightedEdges = new Set();
    for (let i = 0; i < result.path.length - 1; i += 1) {
      highlightedEdges.add(`${result.path[i]}->${result.path[i + 1]}`);
    }
    latestMergedEdge = null;
    lastChangedNodeIds = new Set();

    const chainText = result.path.map((id) => `${id} (${dsu.labels[id]})`).join(' → ');
    if (els.pathInspector) {
      els.pathInspector.replaceChildren();
      els.pathInspector.appendChild(createEl('span', 'inspector-key', 'FIND PATH: '));
      els.pathInspector.appendChild(createEl('span', 'inspector-chain', chainText));
      els.pathInspector.appendChild(
        createEl(
          'span',
          'inspector-meta',
          ` · depth ${result.depth} · leader #${result.root} (size ${dsu.getComponentSize(result.root)})`
        )
      );
    }

    if (updateBanner) {
      setBanner(
        'info',
        `find(${nodeId}) → leader #${result.root} (${dsu.labels[result.root]}) in ${result.depth} hop${result.depth === 1 ? '' : 's'} (no path compression).`
      );
      pushLog('find', `FIND(${nodeId}) → leader ${result.root} [depth=${result.depth}]`);
    }
    render();
  }

  function renderMetrics(state) {
    const compWord = state.components === 1 ? 'Component' : 'Components';
    if (els.componentBadge) {
      els.componentBadge.textContent = `${state.components} ${compWord}`;
    }
    if (els.strategyBadge) {
      els.strategyBadge.textContent =
        state.strategy === 'rank' ? 'UNION-BY-RANK' : 'UNION-BY-SIZE';
    }
    if (els.metricComponents) {
      els.metricComponents.textContent = String(state.components);
    }
    if (els.metricHistory) {
      els.metricHistory.textContent = String(state.historyLength);
    }
    if (els.metricCheckpoints) {
      els.metricCheckpoints.textContent = String(dsu.checkpoints.length);
    }
    if (els.metricDepth) {
      els.metricDepth.textContent = `${state.maxDepth} / ${state.depthBound}`;
    }
    if (els.btnRollbackLatest) {
      els.btnRollbackLatest.disabled = dsu.checkpoints.length === 0;
    }
    if (els.btnRollbackZero) {
      els.btnRollbackZero.disabled = state.historyLength === 0;
    }
  }

  function renderForestSvg(state) {
    const svg = els.forestSvg;
    svg.replaceChildren();

    const { positions, width, height } = computeForestLayout(state);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));

    const defs = createSvgElement('defs');
    const markerSpecs = [
      ['arrow-parent', 'svg-arrow-default', '6'],
      ['arrow-active', 'svg-arrow-active', '7'],
      ['arrow-merged', 'svg-arrow-merged', '7']
    ];
    for (const [id, cls, dim] of markerSpecs) {
      const marker = createSvgElement('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: dim,
        markerHeight: dim,
        orient: 'auto-start-reverse'
      });
      marker.appendChild(createSvgElement('path', { d: 'M 0 1 L 10 5 L 0 9 z', class: cls }));
      defs.appendChild(marker);
    }
    svg.appendChild(defs);

    const linksLayer = createSvgElement('g', { class: 'links-layer' });
    const nodesLayer = createSvgElement('g', { class: 'nodes-layer' });
    const nodeRadius = 24;

    for (const node of state.nodes) {
      if (node.isRoot) {
        continue;
      }
      const from = positions.get(node.id);
      const to = positions.get(node.parent);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      const startX = from.x + ux * (nodeRadius + 2);
      const startY = from.y + uy * (nodeRadius + 2);
      const endX = to.x - ux * (nodeRadius + 9);
      const endY = to.y - uy * (nodeRadius + 9);
      const midX = (startX + endX) / 2;
      const midY = (startY + endY) / 2;

      const edgeKey = `${node.id}->${node.parent}`;
      let linkClass = 'parent-link';
      let marker = 'url(#arrow-parent)';
      if (latestMergedEdge === edgeKey) {
        linkClass = 'parent-link is-merged';
        marker = 'url(#arrow-merged)';
      } else if (highlightedEdges.has(edgeKey)) {
        linkClass = 'parent-link is-highlighted';
        marker = 'url(#arrow-active)';
      }

      const d = `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${midX.toFixed(1)} ${(midY + 10).toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`;
      linksLayer.appendChild(
        createSvgElement('path', {
          d,
          class: linkClass,
          'marker-end': marker
        })
      );
    }

    for (const node of state.nodes) {
      const pos = positions.get(node.id);
      const groupClasses = ['dsu-node'];
      if (node.isRoot) {
        groupClasses.push('is-root');
      }
      if (highlightedPath.has(node.id)) {
        groupClasses.push('is-path');
      }
      if (lastChangedNodeIds.has(node.id)) {
        groupClasses.push('is-changed');
      }

      const g = createSvgElement('g', {
        class: groupClasses.join(' '),
        transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `Node ${node.id} ${node.label}, ${node.isRoot ? 'root leader' : `parent ${node.parent}`}, rank ${node.rank}, size ${node.size}`
      });

      g.addEventListener('click', () => {
        els.nodeU.value = String(node.id);
        highlightFindPath(node.id, true);
      });
      g.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          els.nodeU.value = String(node.id);
          highlightFindPath(node.id, true);
        }
      });

      if (node.isRoot) {
        g.appendChild(createSvgElement('circle', { r: nodeRadius + 6, class: 'root-halo' }));
        const tagText = createSvgElement('text', {
          x: '0',
          y: String(-nodeRadius - 12),
          class: 'node-role-tag'
        });
        tagText.textContent = 'LEADER';
        g.appendChild(tagText);
      }

      g.appendChild(createSvgElement('circle', { r: nodeRadius, class: 'node-circle' }));

      const idText = createSvgElement('text', { x: '0', y: '5', class: 'node-id' });
      idText.textContent = String(node.id);
      g.appendChild(idText);

      const labelText = createSvgElement('text', {
        x: '0',
        y: String(nodeRadius + 16),
        class: 'node-label'
      });
      labelText.textContent = node.label;
      g.appendChild(labelText);

      const metaText = createSvgElement('text', {
        x: '0',
        y: String(nodeRadius + 30),
        class: 'node-meta'
      });
      metaText.textContent = node.isRoot
        ? `R:${node.rank} · S:${node.size}`
        : `p:${node.parent} · d:${node.depth}`;
      g.appendChild(metaText);

      nodesLayer.appendChild(g);
    }

    svg.appendChild(linksLayer);
    svg.appendChild(nodesLayer);
  }

  function renderCheckpoints() {
    if (!els.checkpointStack) {
      return;
    }
    els.checkpointStack.replaceChildren();
    const stack = dsu.getCheckpoints();
    if (stack.length === 0) {
      els.checkpointStack.appendChild(
        createEl('div', 'checkpoint-empty', 'No saved checkpoints yet. Click "Checkpoint" before merging.')
      );
      return;
    }

    for (let i = stack.length - 1; i >= 0; i -= 1) {
      const cp = stack[i];
      const isTop = i === stack.length - 1;
      const isCurrent = cp.historyLength === dsu.history.length;
      const cardClasses = ['checkpoint-card'];
      if (isTop) {
        cardClasses.push('is-top');
      }
      if (isCurrent) {
        cardClasses.push('is-current');
      }

      const card = createEl('article', cardClasses.join(' '));
      const info = createEl('div', 'checkpoint-info');
      const titleRow = createEl('div', 'checkpoint-title-row');
      titleRow.appendChild(createEl('span', 'checkpoint-name', cp.label));
      if (isTop) {
        titleRow.appendChild(createEl('span', 'checkpoint-pill pill-top', 'TOP'));
      }
      if (isCurrent) {
        titleRow.appendChild(createEl('span', 'checkpoint-pill pill-active', 'ACTIVE'));
      }
      info.appendChild(titleRow);
      info.appendChild(
        createEl(
          'span',
          'checkpoint-meta',
          `op #${cp.historyLength} · ${cp.components} comp${cp.components === 1 ? '' : 's'}`
        )
      );

      const btn = createEl('button', 'btn btn-ghost btn-sm', 'Restore');
      btn.type = 'button';
      btn.addEventListener('click', () => {
        const undone = dsu.rollback(cp.token);
        clearHighlights();
        resetPathInspector(`Rolled back ${undone} merge${undone === 1 ? '' : 's'} to "${cp.label}".`);
        setBanner(
          'warn',
          `rollback(${cp.token}) restored "${cp.label}" — reverted ${undone} merge${undone === 1 ? '' : 's'}; ${dsu.getComponentCount()} components active.`
        );
        pushLog('rollback', `ROLLBACK → "${cp.label}" [op #${cp.token}, undone=${undone}]`);
        render();
      });

      card.appendChild(info);
      card.appendChild(btn);
      els.checkpointStack.appendChild(card);
    }
  }

  function renderStateTable(state) {
    if (!els.stateTableBody) {
      return;
    }
    els.stateTableBody.replaceChildren();
    for (const node of state.nodes) {
      const tr = createEl('tr');
      if (node.isRoot) {
        tr.classList.add('is-root-row');
      }
      if (highlightedPath.has(node.id)) {
        tr.classList.add('is-path-row');
      }
      tr.appendChild(createEl('td', '', String(node.id)));
      tr.appendChild(createEl('td', '', node.label));
      tr.appendChild(createEl('td', '', String(node.parent)));
      tr.appendChild(createEl('td', '', String(node.rank)));
      tr.appendChild(createEl('td', '', String(node.size)));
      tr.appendChild(createEl('td', '', String(node.depth)));

      const leaderCell = createEl('td');
      if (node.isRoot) {
        leaderCell.appendChild(createEl('span', 'leader-badge', 'ROOT'));
      } else {
        leaderCell.appendChild(createEl('span', 'member-ref', `→ #${node.root}`));
      }
      tr.appendChild(leaderCell);
      els.stateTableBody.appendChild(tr);
    }
  }

  function renderOpLog() {
    if (!els.opLog) {
      return;
    }
    els.opLog.replaceChildren();
    if (logEntries.length === 0) {
      els.opLog.appendChild(createEl('li', 'log-entry log-muted', 'No operations logged yet.'));
      return;
    }
    for (const entry of logEntries) {
      const li = createEl('li', `log-entry log-${entry.kind}`);
      li.appendChild(createEl('span', 'log-time', entry.timestamp));
      li.appendChild(createEl('span', 'log-msg', entry.message));
      els.opLog.appendChild(li);
    }
  }

  function render() {
    const state = dsu.getForestState();
    renderMetrics(state);
    renderForestSvg(state);
    renderCheckpoints();
    renderStateTable(state);
    renderOpLog();
  }

  function loadTrackTopology() {
    const size = Number(els.nodeCountSelect.value);
    const strategy = els.strategySelect.value;
    dsu = createDsuInstance(size, strategy);
    clearHighlights();
    populateNodeSelects();
    dsu.snapshot('Baseline');
    const demoPairs = [
      [0, 1],
      [2, 3],
      [4, 5]
    ];
    for (const [a, b] of demoPairs) {
      if (a < dsu.n && b < dsu.n) {
        dsu.union(a, b);
      }
    }
    dsu.snapshot('Axle Pairs');
    if (dsu.n > 7) {
      dsu.union(6, 7);
    }
    if (dsu.n > 4) {
      dsu.union(2, 4);
    }
    const lastOp = dsu.lastOperation;
    if (lastOp && lastOp.merged) {
      latestMergedEdge = `${lastOp.childRoot}->${lastOp.parentRoot}`;
      lastChangedNodeIds = new Set([lastOp.childRoot, lastOp.parentRoot]);
    }
    pushLog('snapshot', `Loaded track topology (${dsu.getHistoryLength()} merges, ${dsu.checkpoints.length} checkpoints).`);
    setBanner(
      'info',
      `Track topology ready: ${dsu.getComponentCount()} components across ${dsu.n} hypercar subsystems (${dsu.strategy} heuristic).`
    );
    resetPathInspector();
    render();
  }

  els.btnUnion.addEventListener('click', () => {
    const u = Number(els.nodeU.value);
    const v = Number(els.nodeV.value);
    const merged = dsu.union(u, v);
    const op = dsu.lastOperation;
    highlightedPath = new Set();
    highlightedEdges = new Set();

    if (merged) {
      latestMergedEdge = `${op.childRoot}->${op.parentRoot}`;
      lastChangedNodeIds = new Set([op.childRoot, op.parentRoot]);
      setBanner(
        'success',
        `union(${u}, ${v}) linked #${op.childRoot} → #${op.parentRoot} (${op.strategy}; rank=${op.newRank}, size=${op.newSize}).`
      );
      pushLog(
        'union',
        `UNION(${u}, ${v}): ${op.childRoot} → ${op.parentRoot} [${dsu.getComponentCount()} comps]`
      );
    } else {
      latestMergedEdge = null;
      lastChangedNodeIds = new Set([u, v]);
      const why = op.reason === 'self-loop' ? 'self-loop ignored' : 'already connected';
      setBanner('info', `union(${u}, ${v}) is a no-op (${why}; leader #${op.root}).`);
      pushLog('noop', `UNION(${u}, ${v}) no-op (${why})`);
    }
    render();
  });

  els.btnFind.addEventListener('click', () => {
    const u = Number(els.nodeU.value);
    highlightFindPath(u, true);
  });

  els.btnConnected.addEventListener('click', () => {
    const u = Number(els.nodeU.value);
    const v = Number(els.nodeV.value);
    const same = dsu.connected(u, v);
    const ru = dsu.find(u);
    const rv = dsu.find(v);
    setBanner(
      same ? 'success' : 'warn',
      same
        ? `connected(${u}, ${v}) → true (shared leader #${ru}: ${dsu.labels[ru]}).`
        : `connected(${u}, ${v}) → false (leaders #${ru} vs #${rv}).`
    );
    pushLog('find', `CONNECTED(${u}, ${v}) → ${same}`);
    render();
  });

  els.btnSnapshot.addEventListener('click', () => {
    const rawLabel = els.checkpointLabel.value.trim();
    const token = dsu.snapshot(rawLabel);
    const cp = dsu.lastOperation.checkpoint;
    els.checkpointLabel.value = '';
    setBanner(
      'info',
      `Saved checkpoint "${cp.label}" at op #${token} (${cp.components} components).`
    );
    pushLog('snapshot', `SNAPSHOT "${cp.label}" [op #${token}]`);
    render();
  });

  els.btnRollbackLatest.addEventListener('click', () => {
    const undone = dsu.rollback();
    const op = dsu.lastOperation;
    clearHighlights();
    if (op.emptyStack) {
      setBanner('info', 'Checkpoint stack is empty — nothing to roll back.');
    } else {
      resetPathInspector(`Popped "${op.label}" and reverted ${undone} merge${undone === 1 ? '' : 's'}.`);
      setBanner(
        'warn',
        `Popped checkpoint "${op.label}" — reverted ${undone} merge${undone === 1 ? '' : 's'}; ${dsu.getComponentCount()} components active.`
      );
      pushLog('rollback', `ROLLBACK POP "${op.label}" [undone=${undone}]`);
    }
    render();
  });

  els.btnRollbackZero.addEventListener('click', () => {
    const undone = dsu.rollback(0);
    clearHighlights();
    resetPathInspector('Reverted entire undo stack to op #0.');
    setBanner(
      'warn',
      `Reverted to op #0 — undone ${undone} merge${undone === 1 ? '' : 's'}; all ${dsu.n} subsystems isolated.`
    );
    pushLog('rollback', `ROLLBACK → op #0 [undone=${undone}]`);
    render();
  });

  els.btnRandom.addEventListener('click', () => {
    if (dsu.n < 2) {
      return;
    }
    const candidates = [];
    for (let i = 0; i < dsu.n; i += 1) {
      for (let j = i + 1; j < dsu.n; j += 1) {
        if (!dsu.connected(i, j)) {
          candidates.push([i, j]);
        }
      }
    }
    if (candidates.length === 0) {
      setBanner('info', 'All subsystems are already merged into 1 connected component.');
      pushLog('noop', 'RANDOM UNION skipped (fully connected)');
      render();
      return;
    }
    const [a, b] = candidates[Math.floor(Math.random() * candidates.length)];
    els.nodeU.value = String(a);
    els.nodeV.value = String(b);
    els.btnUnion.click();
  });

  els.btnDemo.addEventListener('click', loadTrackTopology);

  els.btnReset.addEventListener('click', () => {
    const size = Number(els.nodeCountSelect.value);
    const strategy = els.strategySelect.value;
    dsu = createDsuInstance(size, strategy);
    clearHighlights();
    populateNodeSelects();
    resetPathInspector();
    setBanner('info', `Forest reset: ${size} isolated subsystems (${strategy} heuristic).`);
    pushLog('rollback', `RESET forest [n=${size}, strategy=${strategy}]`);
    render();
  });

  const handleConfigChange = () => {
    const size = Number(els.nodeCountSelect.value);
    const strategy = els.strategySelect.value;
    dsu = createDsuInstance(size, strategy);
    clearHighlights();
    populateNodeSelects();
    resetPathInspector();
    setBanner('info', `Reinitialized engine: n=${size}, strategy=${strategy}.`);
    pushLog('info', `CONFIG n=${size}, strategy=${strategy}`);
    render();
  };

  els.nodeCountSelect.addEventListener('change', handleConfigChange);
  els.strategySelect.addEventListener('change', handleConfigChange);

  loadTrackTopology();
  return dsu;
}

if (typeof document !== 'undefined') {
  initAutomotiveHypercarDsuApp(document);
}
