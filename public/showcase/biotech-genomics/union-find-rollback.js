export const DEFAULT_GENOMIC_SAMPLES = Object.freeze([
  'BRCA1-A',
  'BRCA1-B',
  'TP53-01',
  'TP53-02',
  'EGFR-X1',
  'EGFR-X2',
  'KRAS-G1',
  'KRAS-G2',
  'MYC-C01',
  'MYC-C02',
  'ALK-F01',
  'ALK-F02'
]);

/**
 * In-memory Disjoint Set Union (Union-Find) engine for Biotech Genomics
 * supporting union-by-rank (default) or union-by-size, exact component
 * tracking, named checkpoint creation, and reversible state rollback.
 *
 * Path compression is intentionally omitted in find(x) so every union
 * mutates at most one parent link, keeping find() O(log n) worst-case
 * and each undone merge strictly O(1) (O(k) to undo k merges).
 */
export class BiotechGenomicsRollbackDsu {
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
   * Returns the root and traversed parent-pointer path for visualization.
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
   * Checks whether nodes a and b currently share the same component leader.
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing nodes a and b.
   * Returns true if two distinct components were merged, or false for
   * self-loops and already-connected (redundant) unions.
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
   * Saves a named checkpoint referencing the current history depth.
   * Returns the integer history token so callers can pass it directly to rollback(cp).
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
   * Restores DSU state to a previously captured checkpoint token, or pops the
   * most recent saved checkpoint when called with no argument.
   * Returns the number of union operations reverted.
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
      const matching = this.checkpoints.findLast((cp) => cp.historyLength === target);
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
   * Returns the cardinality of the component containing node x.
   */
  getComponentSize(x) {
    return this.sizeArr[this.find(x)];
  }

  /**
   * Returns the rank stored at the canonical root leader of node x.
   */
  getRank(x) {
    return this.rank[this.find(x)];
  }

  /**
   * Returns the current number of recorded union operations on the undo stack.
   */
  getHistoryLength() {
    return this.history.length;
  }

  /**
   * Returns a safe shallow copy of the saved checkpoint stack.
   */
  getCheckpoints() {
    return this.checkpoints.map((cp) => ({ ...cp }));
  }

  /**
   * Returns a safe shallow copy of the union undo history.
   */
  getHistory() {
    return this.history.map((entry) => ({ ...entry }));
  }

  /**
   * Returns a read-only structural snapshot of the entire forest for rendering
   * and invariant verification.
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
  const nodeGapX = 112;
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
    const cx = leftX + width / 2;
    const cy = padTop + depth * levelGapY;
    positions.set(id, { x: cx, y: cy });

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

  const width = Math.max(640, cursorX - treeGapX + padX);
  const height = Math.max(250, padTop + state.maxDepth * levelGapY + padBottom);
  return { positions, width, height };
}

export function initBiotechGenomicsDsuApp(doc = globalThis.document) {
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
    cohortSize: doc.getElementById('cohort-size-select'),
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
    const labels = DEFAULT_GENOMIC_SAMPLES.slice(0, size);
    return new BiotechGenomicsRollbackDsu(size, { labels, strategy });
  }

  function pushLog(kind, message) {
    const timestamp = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    logEntries.unshift({ kind, message, timestamp });
    if (logEntries.length > 18) {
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
    els.nodeU.value = Number(prevU) < dsu.n && prevU !== '' ? prevU : String(fallbackU);
    els.nodeV.value = Number(prevV) < dsu.n && prevV !== '' ? prevV : String(fallbackV);
  }

  function highlightFindPath(nodeId, updateBanner = true) {
    const result = dsu.findWithPath(nodeId);
    highlightedPath = new Set(result.path);
    highlightedEdges = new Set();
    for (let i = 0; i < result.path.length - 1; i += 1) {
      highlightedEdges.add(`${result.path[i]}->${result.path[i + 1]}`);
    }
    latestMergedEdge = null;

    const chainText = result.path
      .map((id) => `${id} (${dsu.labels[id]})`)
      .join(' → ');

    if (els.pathInspector) {
      els.pathInspector.replaceChildren();
      els.pathInspector.appendChild(createEl('span', 'inspector-key', 'FIND PATH: '));
      els.pathInspector.appendChild(createEl('span', 'inspector-chain', chainText));
      els.pathInspector.appendChild(
        createEl(
          'span',
          'inspector-meta',
          ` · depth ${result.depth} · root #${result.root} (size ${dsu.getComponentSize(result.root)})`
        )
      );
    }

    if (updateBanner) {
      setBanner(
        'info',
        `find(${nodeId}) → root #${result.root} (${dsu.labels[result.root]}) in ${result.depth} hop${result.depth === 1 ? '' : 's'} (no path compression).`
      );
      pushLog('find', `FIND(${nodeId}) → root ${result.root} [depth=${result.depth}]`);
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

    const arrowDefault = createSvgElement('marker', {
      id: 'arrow-parent',
      viewBox: '0 0 10 10',
      refX: '9',
      refY: '5',
      markerWidth: '6',
      markerHeight: '6',
      orient: 'auto-start-reverse'
    });
    arrowDefault.appendChild(createSvgElement('path', { d: 'M 0 1 L 10 5 L 0 9 z', class: 'svg-arrow-default' }));
    defs.appendChild(arrowDefault);

    const arrowActive = createSvgElement('marker', {
      id: 'arrow-active',
      viewBox: '0 0 10 10',
      refX: '9',
      refY: '5',
      markerWidth: '7',
      markerHeight: '7',
      orient: 'auto-start-reverse'
    });
    arrowActive.appendChild(createSvgElement('path', { d: 'M 0 1 L 10 5 L 0 9 z', class: 'svg-arrow-active' }));
    defs.appendChild(arrowActive);

    const arrowMerged = createSvgElement('marker', {
      id: 'arrow-merged',
      viewBox: '0 0 10 10',
      refX: '9',
      refY: '5',
      markerWidth: '7',
      markerHeight: '7',
      orient: 'auto-start-reverse'
    });
    arrowMerged.appendChild(createSvgElement('path', { d: 'M 0 1 L 10 5 L 0 9 z', class: 'svg-arrow-merged' }));
    defs.appendChild(arrowMerged);

    svg.appendChild(defs);

    const linksLayer = createSvgElement('g', { class: 'links-layer' });
    const nodesLayer = createSvgElement('g', { class: 'nodes-layer' });
    const nodeRadius = 24;

    // Draw directed parent-pointer links (child -> parent)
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
      const isFindEdge = highlightedEdges.has(edgeKey);
      const isLatestMerged = latestMergedEdge === edgeKey;

      const d = `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${midX.toFixed(1)} ${(midY + 10).toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`;
      let linkClass = 'parent-link';
      let marker = 'url(#arrow-parent)';
      if (isLatestMerged) {
        linkClass = 'parent-link is-merged';
        marker = 'url(#arrow-merged)';
      } else if (isFindEdge) {
        linkClass = 'parent-link is-highlighted';
        marker = 'url(#arrow-active)';
      }

      linksLayer.appendChild(
        createSvgElement('path', {
          d,
          class: linkClass,
          'marker-end': marker
        })
      );
    }

    // Draw component nodes & root leader styling
    for (const node of state.nodes) {
      const pos = positions.get(node.id);
      const isPath = highlightedPath.has(node.id);
      const isChanged = lastChangedNodeIds.has(node.id);

      const groupClasses = ['dsu-node'];
      if (node.isRoot) {
        groupClasses.push('is-root');
      }
      if (isPath) {
        groupClasses.push('is-path');
      }
      if (isChanged) {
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
        g.appendChild(
          createSvgElement('circle', {
            r: nodeRadius + 6,
            class: 'root-halo'
          })
        );
        const tagText = createSvgElement('text', {
          x: '0',
          y: String(-nodeRadius - 12),
          class: 'node-role-tag'
        });
        tagText.textContent = 'ROOT';
        g.appendChild(tagText);
      }

      g.appendChild(
        createSvgElement('circle', {
          r: nodeRadius,
          class: 'node-circle'
        })
      );

      const idText = createSvgElement('text', {
        x: '0',
        y: '5',
        class: 'node-id'
      });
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

  function renderCheckpointStack(state) {
    const container = els.checkpointStack;
    if (!container) {
      return;
    }
    container.replaceChildren();

    const checkpoints = dsu.getCheckpoints().reverse();
    if (checkpoints.length === 0) {
      const empty = createEl(
        'div',
        'checkpoint-empty',
        'No checkpoints saved yet. Capture a snapshot before merging cohorts to enable instant state rollback.'
      );
      container.appendChild(empty);
      return;
    }

    checkpoints.forEach((cp, idx) => {
      const card = createEl('article', idx === 0 ? 'checkpoint-card is-top' : 'checkpoint-card');
      const isCurrent = cp.historyLength === state.historyLength;
      if (isCurrent) {
        card.classList.add('is-current');
      }

      const info = createEl('div', 'checkpoint-info');
      const titleRow = createEl('div', 'checkpoint-title-row');
      titleRow.appendChild(createEl('span', 'checkpoint-name', cp.label));
      if (idx === 0) {
        titleRow.appendChild(createEl('span', 'checkpoint-pill pill-top', 'TOP'));
      }
      if (isCurrent) {
        titleRow.appendChild(createEl('span', 'checkpoint-pill pill-active', 'ACTIVE'));
      }
      info.appendChild(titleRow);

      const meta = createEl(
        'div',
        'checkpoint-meta',
        `op #${cp.historyLength} · ${cp.components} comp${cp.components === 1 ? '' : 's'}`
      );
      info.appendChild(meta);

      const restoreBtn = createEl('button', 'btn btn-ghost btn-sm', 'Restore');
      restoreBtn.type = 'button';
      restoreBtn.disabled = isCurrent;
      restoreBtn.setAttribute('aria-label', `Rollback to checkpoint ${cp.label} at operation ${cp.historyLength}`);
      restoreBtn.addEventListener('click', () => {
        try {
          const undone = dsu.rollback(cp.token);
          highlightedPath.clear();
          highlightedEdges.clear();
          latestMergedEdge = null;
          lastChangedNodeIds.clear();
          setBanner(
            'warn',
            `Rolled back ${undone} union${undone === 1 ? '' : 's'} to ${cp.label} (op #${cp.token}, ${dsu.getComponentCount()} components).`
          );
          pushLog('rollback', `ROLLBACK(${cp.token}) [${cp.label}] undone=${undone}`);
          render();
        } catch (err) {
          setBanner('error', err.message);
        }
      });

      card.appendChild(info);
      card.appendChild(restoreBtn);
      container.appendChild(card);
    });
  }

  function renderStateTable(state) {
    const tbody = els.stateTableBody;
    if (!tbody) {
      return;
    }
    tbody.replaceChildren();

    for (const node of state.nodes) {
      const tr = createEl('tr', node.isRoot ? 'row-root' : '');
      if (lastChangedNodeIds.has(node.id)) {
        tr.classList.add('row-changed');
      }

      tr.appendChild(createEl('td', 'mono', String(node.id)));
      tr.appendChild(createEl('td', 'mono sample-cell', node.label));
      tr.appendChild(
        createEl('td', 'mono', node.isRoot ? `${node.parent} (self)` : String(node.parent))
      );
      tr.appendChild(createEl('td', 'mono', String(node.rank)));
      tr.appendChild(createEl('td', 'mono', String(node.size)));
      tr.appendChild(
        createEl(
          'td',
          node.isRoot ? 'role-cell is-root-text' : 'role-cell',
          node.isRoot ? 'Leader' : `→ ${node.root}`
        )
      );
      tbody.appendChild(tr);
    }
  }

  function renderLog() {
    if (!els.opLog) {
      return;
    }
    els.opLog.replaceChildren();

    if (logEntries.length === 0) {
      els.opLog.appendChild(
        createEl('li', 'log-entry log-muted', 'Engine ready. Execute union(u, v) or load a demo cohort.')
      );
      return;
    }

    for (const item of logEntries) {
      const li = createEl('li', `log-entry log-${item.kind}`);
      li.appendChild(createEl('span', 'log-time', item.timestamp));
      li.appendChild(createEl('span', 'log-msg', item.message));
      els.opLog.appendChild(li);
    }
  }

  function render() {
    const state = dsu.getForestState();
    renderMetrics(state);
    renderForestSvg(state);
    renderCheckpointStack(state);
    renderStateTable(state);
    renderLog();
  }

  function runUnion(u, v) {
    const merged = dsu.union(u, v);
    const op = dsu.lastOperation;
    highlightedPath.clear();
    highlightedEdges.clear();
    lastChangedNodeIds.clear();

    if (merged) {
      latestMergedEdge = `${op.childRoot}->${op.parentRoot}`;
      lastChangedNodeIds.add(op.parentRoot);
      lastChangedNodeIds.add(op.childRoot);
      const rankNote = op.rankIncreased ? ` (rank ${op.prevRank} → ${op.newRank})` : '';
      setBanner(
        'success',
        `Merged ${dsu.labels[u]} & ${dsu.labels[v]}: root #${op.childRoot} → leader #${op.parentRoot}${rankNote}. Components: ${op.components}.`
      );
      pushLog(
        'union',
        `UNION(${u}, ${v}) → ${op.childRoot}→${op.parentRoot}${rankNote} [comps=${op.components}]`
      );
    } else {
      latestMergedEdge = null;
      highlightedPath.add(op.root);
      const reasonText = op.reason === 'self-loop' ? 'self-loop ignored' : 'already connected';
      setBanner(
        'info',
        `No-op union(${u}, ${v}): ${reasonText} under leader #${op.root} (${dsu.labels[op.root]}). Undo stack unchanged.`
      );
      pushLog('noop', `UNION(${u}, ${v}) → NO-OP (${reasonText}, root=${op.root})`);
    }
    render();
  }

  function loadDemoCohort() {
    const size = Number(els.cohortSize?.value ?? 10);
    const strategy = els.strategySelect?.value ?? 'rank';
    dsu = createDsuInstance(size, strategy);
    highlightedPath.clear();
    highlightedEdges.clear();
    lastChangedNodeIds.clear();
    latestMergedEdge = null;
    logEntries.length = 0;

    populateNodeSelects();
    dsu.snapshot('Baseline-0');

    if (size >= 2) dsu.union(0, 1);
    if (size >= 4) dsu.union(2, 3);
    dsu.snapshot('Paired-Loci');

    if (size >= 4) dsu.union(0, 2);
    if (size >= 6) dsu.union(4, 5);
    dsu.snapshot('BRCA-TP53-Merge');

    if (size >= 8) {
      dsu.union(6, 7);
      dsu.union(4, 6);
    }
    if (size >= 10) {
      dsu.union(8, 9);
    }

    pushLog('demo', `Loaded ${size}-sample genomic cohort (${strategy}) with 3 checkpoints.`);
    setBanner(
      'success',
      `Demo loaded: ${dsu.getComponentCount()} connected components, ${dsu.getHistoryLength()} unions, 3 rollback checkpoints.`
    );
    render();
  }

  function resetForest(announce = true) {
    const size = Number(els.cohortSize?.value ?? 10);
    const strategy = els.strategySelect?.value ?? 'rank';
    dsu = createDsuInstance(size, strategy);
    highlightedPath.clear();
    highlightedEdges.clear();
    lastChangedNodeIds.clear();
    latestMergedEdge = null;
    if (els.pathInspector) {
      els.pathInspector.textContent = 'Click any node in the forest to inspect its parent-pointer find(x) path.';
    }
    populateNodeSelects();
    if (announce) {
      pushLog('reset', `RESET(${size} samples, strategy=${strategy})`);
      setBanner('info', `Initialized fresh forest of ${size} isolated genomic samples.`);
    }
    render();
  }

  // Event bindings
  els.btnUnion.addEventListener('click', () => {
    const u = Number(els.nodeU.value);
    const v = Number(els.nodeV.value);
    runUnion(u, v);
  });

  if (els.btnFind) {
    els.btnFind.addEventListener('click', () => {
      highlightFindPath(Number(els.nodeU.value), true);
    });
  }

  if (els.btnConnected) {
    els.btnConnected.addEventListener('click', () => {
      const u = Number(els.nodeU.value);
      const v = Number(els.nodeV.value);
      const same = dsu.connected(u, v);
      const rootU = dsu.findWithPath(u);
      const rootV = dsu.findWithPath(v);
      highlightedPath = new Set([...rootU.path, ...rootV.path]);
      highlightedEdges = new Set();
      for (let i = 0; i < rootU.path.length - 1; i += 1) {
        highlightedEdges.add(`${rootU.path[i]}->${rootU.path[i + 1]}`);
      }
      for (let i = 0; i < rootV.path.length - 1; i += 1) {
        highlightedEdges.add(`${rootV.path[i]}->${rootV.path[i + 1]}`);
      }
      latestMergedEdge = null;
      setBanner(
        same ? 'success' : 'info',
        same
          ? `connected(${u}, ${v}) = true (shared leader #${rootU.root} ${dsu.labels[rootU.root]}).`
          : `connected(${u}, ${v}) = false (leaders #${rootU.root} vs #${rootV.root}).`
      );
      pushLog('find', `CONNECTED(${u}, ${v}) → ${same}`);
      render();
    });
  }

  if (els.btnDemo) {
    els.btnDemo.addEventListener('click', loadDemoCohort);
  }

  if (els.btnRandom) {
    els.btnRandom.addEventListener('click', () => {
      const u = Math.floor(Math.random() * dsu.n);
      const v = Math.floor(Math.random() * dsu.n);
      els.nodeU.value = String(u);
      els.nodeV.value = String(v);
      runUnion(u, v);
    });
  }

  if (els.btnReset) {
    els.btnReset.addEventListener('click', () => resetForest(true));
  }

  if (els.cohortSize) {
    els.cohortSize.addEventListener('change', () => resetForest(true));
  }

  if (els.strategySelect) {
    els.strategySelect.addEventListener('change', () => resetForest(true));
  }

  if (els.btnSnapshot) {
    els.btnSnapshot.addEventListener('click', () => {
      const customLabel = els.checkpointLabel?.value ?? '';
      const token = dsu.snapshot(customLabel);
      const latest = dsu.checkpoints[dsu.checkpoints.length - 1];
      if (els.checkpointLabel) {
        els.checkpointLabel.value = '';
      }
      setBanner(
        'info',
        `Saved checkpoint ${latest.label} at op #${token} (${dsu.getComponentCount()} components).`
      );
      pushLog('snapshot', `SNAPSHOT(${latest.label}) → token=${token}`);
      render();
    });
  }

  if (els.btnRollbackLatest) {
    els.btnRollbackLatest.addEventListener('click', () => {
      const top = dsu.checkpoints[dsu.checkpoints.length - 1];
      const undone = dsu.rollback();
      highlightedPath.clear();
      highlightedEdges.clear();
      latestMergedEdge = null;
      lastChangedNodeIds.clear();
      if (top) {
        setBanner(
          'warn',
          `Popped ${top.label} and reverted ${undone} union${undone === 1 ? '' : 's'} (components: ${dsu.getComponentCount()}).`
        );
        pushLog('rollback', `ROLLBACK() popped ${top.label}, undone=${undone}`);
      } else {
        setBanner('info', 'Checkpoint stack is empty.');
      }
      render();
    });
  }

  if (els.btnRollbackZero) {
    els.btnRollbackZero.addEventListener('click', () => {
      const undone = dsu.rollback(0);
      highlightedPath.clear();
      highlightedEdges.clear();
      latestMergedEdge = null;
      lastChangedNodeIds.clear();
      setBanner(
        'warn',
        `Reverted all ${undone} union${undone === 1 ? '' : 's'} to initial isolated state (op #0).`
      );
      pushLog('rollback', `ROLLBACK(0) undone=${undone}`);
      render();
    });
  }

  // Seed initial demo state so the visualizer showcases forest trees & checkpoints immediately
  loadDemoCohort();

  return {
    getDsu: () => dsu,
    render
  };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initBiotechGenomicsDsuApp());
  } else {
    initBiotechGenomicsDsuApp();
  }
}
