export const SUPPLY_CHAIN_HUBS = Object.freeze([
  Object.freeze({ id: 0, code: 'RTM', name: 'Rotterdam Hub', region: 'EU' }),
  Object.freeze({ id: 1, code: 'SIN', name: 'Singapore Port', region: 'APAC' }),
  Object.freeze({ id: 2, code: 'SHA', name: 'Shanghai Terminal', region: 'APAC' }),
  Object.freeze({ id: 3, code: 'LAX', name: 'Los Angeles Pier', region: 'NA' }),
  Object.freeze({ id: 4, code: 'DXB', name: 'Jebel Ali Hub', region: 'MEA' }),
  Object.freeze({ id: 5, code: 'ANR', name: 'Antwerp Depot', region: 'EU' }),
  Object.freeze({ id: 6, code: 'PUS', name: 'Busan Cargo', region: 'APAC' }),
  Object.freeze({ id: 7, code: 'HAM', name: 'Hamburg Quay', region: 'EU' }),
  Object.freeze({ id: 8, code: 'SSZ', name: 'Santos Port', region: 'LATAM' }),
  Object.freeze({ id: 9, code: 'SAV', name: 'Savannah Dock', region: 'NA' }),
  Object.freeze({ id: 10, code: 'TYO', name: 'Tokyo Bay', region: 'APAC' }),
  Object.freeze({ id: 11, code: 'NSA', name: 'Nhava Sheva', region: 'APAC' }),
]);

/**
 * In-memory Disjoint Set Union (Union-Find) engine with union-by-rank,
 * connected-component size tracking, and O(log n)-per-undo rollback snapshots.
 *
 * Intentionally omits path compression in find(x) so tree height remains
 * strictly bounded by floor(log2(n)) and every union mutation is cleanly
 * invertible in LIFO order.
 */
export class SupplyChainLogisticsRollbackDsu {
  constructor(n = 12) {
    if (!Number.isInteger(n) || n < 0) {
      throw new RangeError(`Node count must be a non-negative integer, received ${String(n)}`);
    }
    this.n = n;
    this.parent = [];
    this.rank = [];
    this.size = [];
    this.components = 0;
    this.history = [];
    this.checkpoints = [];
    this._checkpointMeta = [];
    this._nextCheckpointId = 1;
    this.reset();
  }

  _assertNode(x, label = 'node') {
    if (!Number.isInteger(x) || x < 0 || x >= this.n) {
      throw new RangeError(
        `Invalid ${label} index ${String(x)}; expected integer in [0, ${Math.max(0, this.n - 1)}]`
      );
    }
  }

  /**
   * Returns the root leader of node x without path compression.
   * Guaranteed O(log n) worst-case time under union-by-rank.
   */
  find(x) {
    this._assertNode(x);
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
    }
    return cur;
  }

  /**
   * Returns the exact root-lookup traversal path for node x (for UI inspection).
   */
  traceFind(x) {
    this._assertNode(x);
    const path = [x];
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
      path.push(cur);
    }
    return {
      root: cur,
      path,
      depth: path.length - 1,
    };
  }

  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the sets containing a and b using union-by-rank.
   * Returns false without modifying state or history when a and b are already
   * connected (including self-loops union(x, x)).
   */
  union(a, b) {
    this._assertNode(a, 'u');
    this._assertNode(b, 'v');

    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) {
      return false;
    }

    if (this.rank[ra] < this.rank[rb]) {
      [ra, rb] = [rb, ra];
    }

    const prevRank = this.rank[ra];
    const prevSize = this.size[ra];
    const rankIncremented = this.rank[ra] === this.rank[rb];

    this.history.push({
      step: this.history.length + 1,
      a,
      b,
      child: rb,
      parent: ra,
      prevRank,
      prevSize,
      newRank: rankIncremented ? prevRank + 1 : prevRank,
      newSize: prevSize + this.size[rb],
      rankIncremented,
    });

    this.parent[rb] = ra;
    this.size[ra] = prevSize + this.size[rb];
    if (rankIncremented) {
      this.rank[ra] = prevRank + 1;
    }
    this.components -= 1;
    return true;
  }

  /**
   * Saves a checkpoint representing the current union history length.
   * Returns the numeric checkpoint handle suitable for rollback(checkpoint).
   */
  snapshot(label = '') {
    const historyLength = this.history.length;
    const id = this._nextCheckpointId;
    this._nextCheckpointId += 1;
    const trimmed = String(label ?? '').trim();
    const displayLabel = trimmed || `Checkpoint #${id}`;

    this.checkpoints.push(historyLength);
    this._checkpointMeta.push({
      id,
      historyLength,
      label: displayLabel,
      components: this.components,
      timestamp: new Date().toISOString(),
    });
    return historyLength;
  }

  /**
   * Restores state back to the given checkpoint (history length).
   * When omitted, pops and restores the most recent saved checkpoint
   * (or unwinds to 0 if the checkpoint stack is empty).
   */
  rollback(checkpoint) {
    let target;
    if (checkpoint === undefined) {
      if (this.checkpoints.length > 0) {
        target = this.checkpoints.pop();
        this._checkpointMeta.pop();
      } else {
        target = 0;
      }
    } else {
      if (!Number.isInteger(checkpoint) || checkpoint < 0 || checkpoint > this.history.length) {
        throw new RangeError(
          `Invalid checkpoint ${String(checkpoint)}; expected integer in [0, ${this.history.length}]`
        );
      }
      target = checkpoint;
    }

    while (this.history.length > target) {
      const op = this.history.pop();
      this.parent[op.child] = op.child;
      this.rank[op.parent] = op.prevRank;
      this.size[op.parent] = op.prevSize;
      this.components += 1;
    }

    while (this.checkpoints.length > 0 && this.checkpoints[this.checkpoints.length - 1] > target) {
      this.checkpoints.pop();
      this._checkpointMeta.pop();
    }

    return this.components;
  }

  getComponentCount() {
    return this.components;
  }

  getComponentSize(x) {
    return this.size[this.find(x)];
  }

  getRank(x) {
    this._assertNode(x);
    return this.rank[x];
  }

  getMaxHeight() {
    let maxHeight = 0;
    for (let i = 0; i < this.n; i += 1) {
      const { depth } = this.traceFind(i);
      if (depth > maxHeight) {
        maxHeight = depth;
      }
    }
    return maxHeight;
  }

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
          height: 0,
        });
      }
      const group = groups.get(root);
      group.members.push(i);
      const { depth } = this.traceFind(i);
      if (depth > group.height) {
        group.height = depth;
      }
    }
    return Array.from(groups.values()).sort((a, b) => b.size - a.size || a.root - b.root);
  }

  getCheckpoints() {
    return this._checkpointMeta.map((entry) => ({ ...entry }));
  }

  getHistory() {
    return this.history.map((entry) => ({ ...entry }));
  }

  reset() {
    this.parent = Array.from({ length: this.n }, (_, i) => i);
    this.rank = new Array(this.n).fill(0);
    this.size = new Array(this.n).fill(1);
    this.components = this.n;
    this.history = [];
    this.checkpoints = [];
    this._checkpointMeta = [];
    this._nextCheckpointId = 1;
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const TREE_NODE_W = 126;
const TREE_NODE_H = 58;
const TREE_GAP_X = 16;
const TREE_LEVEL_H = 98;
const TREE_PAD_X = 18;
const TREE_PAD_Y = 20;

function formatHubShort(id) {
  const hub = SUPPLY_CHAIN_HUBS[id];
  return hub ? `${id} · ${hub.code}` : `Node ${id}`;
}

function formatHubFull(id) {
  const hub = SUPPLY_CHAIN_HUBS[id];
  return hub ? `${id} — ${hub.code} (${hub.name})` : `Node ${id}`;
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function computeTreeLayout(component, parentArr) {
  const childrenMap = new Map();
  for (const id of component.members) {
    childrenMap.set(id, []);
  }
  for (const id of component.members) {
    const p = parentArr[id];
    if (p !== id && childrenMap.has(p)) {
      childrenMap.get(p).push(id);
    }
  }
  for (const kids of childrenMap.values()) {
    kids.sort((a, b) => a - b);
  }

  const slotWidth = TREE_NODE_W + TREE_GAP_X;
  const subtreeWidth = new Map();
  const measure = (nodeId) => {
    const kids = childrenMap.get(nodeId) ?? [];
    if (kids.length === 0) {
      subtreeWidth.set(nodeId, slotWidth);
      return slotWidth;
    }
    let total = 0;
    for (const kid of kids) {
      total += measure(kid);
    }
    const width = Math.max(slotWidth, total);
    subtreeWidth.set(nodeId, width);
    return width;
  };

  const totalWidth = measure(component.root);
  const positions = new Map();
  let maxDepth = 0;

  const place = (nodeId, leftX, depth) => {
    if (depth > maxDepth) maxDepth = depth;
    const width = subtreeWidth.get(nodeId);
    const x = leftX + width / 2;
    const y = TREE_PAD_Y + depth * TREE_LEVEL_H + TREE_NODE_H / 2;
    positions.set(nodeId, { x, y, depth });

    const kids = childrenMap.get(nodeId) ?? [];
    if (kids.length === 0) return;

    const kidsTotal = kids.reduce((acc, kid) => acc + subtreeWidth.get(kid), 0);
    let cursor = leftX + (width - kidsTotal) / 2;
    for (const kid of kids) {
      const kidW = subtreeWidth.get(kid);
      place(kid, cursor, depth + 1);
      cursor += kidW;
    }
  };

  place(component.root, TREE_PAD_X, 0);

  return {
    positions,
    childrenMap,
    stageWidth: Math.max(TREE_NODE_W + TREE_PAD_X * 2, totalWidth + TREE_PAD_X * 2),
    stageHeight: TREE_PAD_Y * 2 + maxDepth * TREE_LEVEL_H + TREE_NODE_H,
  };
}

function buildForestSvg(layout, parentArr, markerId, highlightedNodes) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'tree-links-svg');
  svg.setAttribute('viewBox', `0 0 ${layout.stageWidth} ${layout.stageHeight}`);
  svg.setAttribute('width', String(layout.stageWidth));
  svg.setAttribute('height', String(layout.stageHeight));
  svg.setAttribute('aria-hidden', 'true');

  const defs = document.createElementNS(SVG_NS, 'defs');

  const makeMarker = (id, color) => {
    const marker = document.createElementNS(SVG_NS, 'marker');
    marker.setAttribute('id', id);
    marker.setAttribute('viewBox', '0 0 10 10');
    marker.setAttribute('refX', '8');
    marker.setAttribute('refY', '5');
    marker.setAttribute('markerWidth', '6');
    marker.setAttribute('markerHeight', '6');
    marker.setAttribute('orient', 'auto');
    const tip = document.createElementNS(SVG_NS, 'path');
    tip.setAttribute('d', 'M 1 1 L 9 5 L 1 9 z');
    tip.setAttribute('fill', color);
    marker.appendChild(tip);
    return marker;
  };

  defs.appendChild(makeMarker(`${markerId}-default`, '#2dd4bf'));
  defs.appendChild(makeMarker(`${markerId}-active`, '#f59e0b'));
  svg.appendChild(defs);

  for (const [childId, childPos] of layout.positions.entries()) {
    const parentId = parentArr[childId];
    if (parentId === childId) continue;
    const parentPos = layout.positions.get(parentId);
    if (!parentPos) continue;

    const x1 = childPos.x;
    const y1 = childPos.y - TREE_NODE_H / 2 - 1;
    const x2 = parentPos.x;
    const y2 = parentPos.y + TREE_NODE_H / 2 + 2;
    const midY = (y1 + y2) / 2;

    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`);
    const isActive = highlightedNodes.has(childId) && highlightedNodes.has(parentId);
    path.setAttribute('class', isActive ? 'parent-link is-active' : 'parent-link');
    path.setAttribute(
      'marker-end',
      `url(#${markerId}-${isActive ? 'active' : 'default'})`
    );
    svg.appendChild(path);
  }

  return svg;
}

function seedDemoNetwork(dsu) {
  dsu.reset();
  dsu.snapshot('Baseline Hubs');
  dsu.union(0, 1); // RTM <- SIN (rank 1)
  dsu.union(2, 3); // SHA <- LAX (rank 1)
  dsu.union(0, 2); // RTM <- SHA (rank 2, height 2)
  dsu.union(4, 5); // DXB <- ANR (rank 1)
  dsu.snapshot('EMEA-APAC Core');
  dsu.union(4, 6); // DXB <- PUS (rank 1, size 3)
  dsu.union(7, 8); // HAM <- SSZ (rank 1, size 2)
}

function mountRollbackDsuApp() {
  const forestEl = document.getElementById('forest-view');
  const compEl = document.getElementById('comp-count');
  if (!forestEl || !compEl) return;

  const dsu = new SupplyChainLogisticsRollbackDsu(SUPPLY_CHAIN_HUBS.length);
  const uSelect = document.getElementById('node-u');
  const vSelect = document.getElementById('node-v');
  const cpLabelInput = document.getElementById('checkpoint-label');
  const statusEl = document.getElementById('status-banner');
  const largestEl = document.getElementById('metric-largest');
  const totalHubsEl = document.getElementById('metric-total-hubs');
  const historyCountEl = document.getElementById('metric-unions');
  const cpCountEl = document.getElementById('metric-checkpoints');
  const maxHeightEl = document.getElementById('metric-height');
  const maxBoundEl = document.getElementById('metric-bound');
  const checkpointStackEl = document.getElementById('checkpoint-stack');
  const historyListEl = document.getElementById('history-list');
  const stateTableBodyEl = document.getElementById('state-table-body');
  const btnRollback = document.getElementById('btn-rollback');
  const btnUnion = document.getElementById('btn-union');
  const btnConnected = document.getElementById('btn-connected');
  const btnSnap = document.getElementById('btn-snap');
  const btnDemo = document.getElementById('btn-demo');
  const btnReset = document.getElementById('btn-reset');

  let inspectedNode = null;
  let lastStatus = {
    tone: 'info',
    message:
      'Loaded demo freight alliances: 6 components, 2 checkpoints, and max height 2. Click any hub to trace find(x), or roll back checkpoints.',
  };

  const setStatus = (message, tone = 'info') => {
    lastStatus = { message, tone };
    if (statusEl) {
      statusEl.textContent = message;
      statusEl.dataset.tone = tone;
    }
  };

  const populateSelectors = () => {
    if (!uSelect || !vSelect) return;
    const makeOption = (hub) => {
      const opt = document.createElement('option');
      opt.value = String(hub.id);
      opt.textContent = formatHubFull(hub.id);
      return opt;
    };
    uSelect.replaceChildren(...SUPPLY_CHAIN_HUBS.map(makeOption));
    vSelect.replaceChildren(...SUPPLY_CHAIN_HUBS.map(makeOption));
    uSelect.value = '0';
    vSelect.value = '4';
  };

  const renderForest = (highlightedNodes) => {
    const components = dsu.getComponents();
    const cards = components.map((comp) => {
      const card = createEl('article', 'tree-card');
      if (comp.size > 1) {
        card.classList.add('is-merged');
      }

      const header = createEl('div', 'tree-card-header');
      const titleGroup = createEl('div', 'tree-card-title');
      titleGroup.appendChild(createEl('span', 'leader-dot'));
      titleGroup.appendChild(
        createEl('strong', '', `Leader ${formatHubShort(comp.root)}`)
      );
      header.appendChild(titleGroup);

      const meta = createEl('div', 'tree-card-meta');
      meta.appendChild(createEl('span', 'meta-pill', `rank ${comp.rank}`));
      meta.appendChild(createEl('span', 'meta-pill', `size ${comp.size}`));
      meta.appendChild(createEl('span', 'meta-pill', `h=${comp.height}`));
      header.appendChild(meta);
      card.appendChild(header);

      const stageWrap = createEl('div', 'tree-stage-wrap');
      const layout = computeTreeLayout(comp, dsu.parent);
      const stage = createEl('div', 'tree-stage');
      stage.style.width = `${layout.stageWidth}px`;
      stage.style.height = `${layout.stageHeight}px`;

      const svg = buildForestSvg(
        layout,
        dsu.parent,
        `dsu-arrow-${comp.root}`,
        highlightedNodes
      );
      stage.appendChild(svg);

      for (const memberId of comp.members) {
        const pos = layout.positions.get(memberId);
        const isLeader = memberId === comp.root;
        const isSelected = inspectedNode === memberId;
        const isPath = highlightedNodes.has(memberId);
        const hub = SUPPLY_CHAIN_HUBS[memberId];

        const btn = createEl('button', 'tree-node');
        btn.type = 'button';
        if (isLeader) btn.classList.add('is-leader');
        if (isPath) btn.classList.add('is-path');
        if (isSelected) btn.classList.add('is-selected');
        btn.style.left = `${pos.x}px`;
        btn.style.top = `${pos.y}px`;
        btn.style.width = `${TREE_NODE_W}px`;
        btn.style.height = `${TREE_NODE_H}px`;
        btn.setAttribute(
          'aria-label',
          `${formatHubFull(memberId)}, parent ${dsu.parent[memberId]}, rank ${dsu.rank[memberId]}, ${isLeader ? 'root leader' : 'child node'}`
        );

        const topRow = createEl('span', 'node-top');
        topRow.appendChild(createEl('span', 'node-code', `${memberId} · ${hub?.code ?? 'HUB'}`));
        if (isLeader) {
          topRow.appendChild(createEl('span', 'node-role', 'ROOT'));
        }
        btn.appendChild(topRow);

        const parentText = isLeader
          ? `p:self · r:${dsu.rank[memberId]}`
          : `p:${dsu.parent[memberId]} · r:${dsu.rank[memberId]}`;
        btn.appendChild(createEl('span', 'node-sub', parentText));

        btn.addEventListener('click', () => {
          inspectedNode = memberId;
          const trace = dsu.traceFind(memberId);
          const hopChain = trace.path.map((n) => formatHubShort(n)).join(' → ');
          setStatus(
            `find(${memberId}): ${hopChain} (${trace.depth} hop${trace.depth === 1 ? '' : 's'}, no path compression).`,
            'info'
          );
          render();
        });

        stage.appendChild(btn);
      }

      stageWrap.appendChild(stage);
      card.appendChild(stageWrap);
      return card;
    });

    forestEl.replaceChildren(...cards);
  };

  const renderCheckpoints = () => {
    if (!checkpointStackEl) return;
    const cps = dsu.getCheckpoints();
    if (cps.length === 0) {
      const empty = createEl(
        'div',
        'empty-state',
        'No saved checkpoints. Click "Create Checkpoint" to bookmark the current forest state.'
      );
      checkpointStackEl.replaceChildren(empty);
      return;
    }

    const cards = cps
      .slice()
      .reverse()
      .map((cp, idx) => {
        const card = createEl('article', 'checkpoint-card');
        if (idx === 0) card.classList.add('is-top');

        const header = createEl('div', 'checkpoint-head');
        const title = createEl('strong', 'checkpoint-label', cp.label);
        header.appendChild(title);
        if (idx === 0) {
          header.appendChild(createEl('span', 'stack-tag', 'TOP'));
        }
        card.appendChild(header);

        const stats = createEl('div', 'checkpoint-stats');
        stats.appendChild(createEl('span', '', `cp=${cp.historyLength}`));
        stats.appendChild(createEl('span', '', `${cp.components} comp`));
        stats.appendChild(createEl('span', '', formatTime(cp.timestamp)));
        card.appendChild(stats);

        const actions = createEl('div', 'checkpoint-actions');
        const restoreBtn = createEl('button', 'btn-restore', `Rollback to cp=${cp.historyLength}`);
        restoreBtn.type = 'button';
        restoreBtn.addEventListener('click', () => {
          const before = dsu.history.length;
          const reverted = before - cp.historyLength;
          dsu.rollback(cp.historyLength);
          setStatus(
            `Rolled back to "${cp.label}" (cp=${cp.historyLength}): reverted ${reverted} union${reverted === 1 ? '' : 's'}, now ${dsu.getComponentCount()} components.`,
            'rollback'
          );
          render();
        });
        actions.appendChild(restoreBtn);
        card.appendChild(actions);

        return card;
      });

    checkpointStackEl.replaceChildren(...cards);
  };

  const renderHistory = () => {
    if (!historyListEl) return;
    const history = dsu.getHistory();
    if (history.length === 0) {
      historyListEl.replaceChildren(
        createEl('li', 'empty-state', 'Undo stack is empty (0 active union mutations).')
      );
      return;
    }

    const items = history
      .slice()
      .reverse()
      .map((op) => {
        const li = createEl('li', 'history-item');
        const line = createEl(
          'span',
          'history-op',
          `#${op.step} union(${op.a}, ${op.b}) → ${formatHubShort(op.child)} ⇒ ${formatHubShort(op.parent)}`
        );
        const undoNote = createEl(
          'span',
          'history-undo',
          `undo: p[${op.child}]=${op.child}, rank[${op.parent}]=${op.prevRank}, size[${op.parent}]=${op.prevSize}`
        );
        li.appendChild(line);
        li.appendChild(undoNote);
        return li;
      });

    historyListEl.replaceChildren(...items);
  };

  const renderStateTable = (highlightedNodes) => {
    if (!stateTableBodyEl) return;
    const rows = Array.from({ length: dsu.n }, (_, i) => {
      const root = dsu.find(i);
      const isLeader = root === i;
      const tr = createEl('tr', '');
      if (isLeader) tr.classList.add('row-leader');
      if (highlightedNodes.has(i)) tr.classList.add('row-highlighted');

      const hub = SUPPLY_CHAIN_HUBS[i];
      tr.appendChild(createEl('td', 'mono', `${i} · ${hub?.code ?? 'HUB'}`));
      tr.appendChild(createEl('td', 'mono', String(dsu.parent[i])));
      tr.appendChild(createEl('td', 'mono', String(dsu.rank[i])));
      tr.appendChild(createEl('td', 'mono', String(dsu.size[i])));
      tr.appendChild(
        createEl('td', 'mono', isLeader ? `${root} (leader)` : String(root))
      );
      return tr;
    });

    stateTableBodyEl.replaceChildren(...rows);
  };

  const render = () => {
    const highlightedNodes = new Set();
    if (inspectedNode !== null && inspectedNode < dsu.n) {
      const trace = dsu.traceFind(inspectedNode);
      for (const id of trace.path) {
        highlightedNodes.add(id);
      }
    }

    const compCount = dsu.getComponentCount();
    const maxHeight = dsu.getMaxHeight();
    const bound = dsu.n > 0 ? Math.floor(Math.log2(dsu.n)) : 0;
    const largestSize = dsu.getComponents()[0]?.size ?? 0;

    compEl.textContent = String(compCount);
    if (largestEl) largestEl.textContent = String(largestSize);
    if (totalHubsEl) totalHubsEl.textContent = `of ${dsu.n} supply hubs`;
    if (historyCountEl) historyCountEl.textContent = String(dsu.history.length);
    if (cpCountEl) cpCountEl.textContent = String(dsu.checkpoints.length);
    if (maxHeightEl) maxHeightEl.textContent = String(maxHeight);
    if (maxBoundEl) maxBoundEl.textContent = `≤ ⌊log₂(${dsu.n})⌋ = ${bound}`;
    if (btnRollback) {
      btnRollback.disabled = dsu.history.length === 0 && dsu.checkpoints.length === 0;
    }

    if (statusEl) {
      statusEl.textContent = lastStatus.message;
      statusEl.dataset.tone = lastStatus.tone;
    }

    renderForest(highlightedNodes);
    renderCheckpoints();
    renderHistory();
    renderStateTable(highlightedNodes);
  };

  const handleUnion = () => {
    const u = Number(uSelect.value);
    const v = Number(vSelect.value);
    if (u === v) {
      inspectedNode = u;
      setStatus(
        `No-op: self-loop union(${u}, ${v}) ignored (${formatHubShort(u)} is already connected to itself).`,
        'warn'
      );
      render();
      return;
    }

    const ru = dsu.find(u);
    const rv = dsu.find(v);
    const merged = dsu.union(u, v);
    if (!merged) {
      inspectedNode = u;
      setStatus(
        `No-op: ${formatHubShort(u)} and ${formatHubShort(v)} already share leader ${formatHubShort(ru)}. History unchanged.`,
        'warn'
      );
    } else {
      const newRoot = dsu.find(u);
      inspectedNode = newRoot === ru ? rv : ru;
      setStatus(
        `Merged ${formatHubShort(u)} & ${formatHubShort(v)} under leader ${formatHubShort(newRoot)} (rank=${dsu.rank[newRoot]}, size=${dsu.size[newRoot]}). Components: ${dsu.getComponentCount()}.`,
        'success'
      );
    }
    render();
  };

  const handleCheckConnected = () => {
    const u = Number(uSelect.value);
    const v = Number(vSelect.value);
    const tu = dsu.traceFind(u);
    const tv = dsu.traceFind(v);
    inspectedNode = u;
    if (tu.root === tv.root) {
      setStatus(
        `Connected: ${formatHubShort(u)} (${tu.depth} hops) and ${formatHubShort(v)} (${tv.depth} hops) share leader ${formatHubShort(tu.root)}.`,
        'success'
      );
    } else {
      setStatus(
        `Disconnected: ${formatHubShort(u)} → ${formatHubShort(tu.root)} (${tu.depth} hops), ${formatHubShort(v)} → ${formatHubShort(tv.root)} (${tv.depth} hops).`,
        'info'
      );
    }
    render();
  };

  const handleSnapshot = () => {
    const rawLabel = cpLabelInput?.value ?? '';
    const cp = dsu.snapshot(rawLabel);
    const latest = dsu.getCheckpoints().at(-1);
    if (cpLabelInput) cpLabelInput.value = '';
    setStatus(
      `Saved "${latest?.label ?? `cp=${cp}`}" at history depth cp=${cp} (${dsu.getComponentCount()} components).`,
      'checkpoint'
    );
    render();
  };

  const handleRollback = () => {
    const beforeLen = dsu.history.length;
    const cps = dsu.getCheckpoints();
    const targetMeta = cps.at(-1);
    const nextComp = dsu.rollback();
    const reverted = beforeLen - dsu.history.length;
    if (targetMeta) {
      setStatus(
        `Popped "${targetMeta.label}" (cp=${targetMeta.historyLength}): reverted ${reverted} union${reverted === 1 ? '' : 's'}, restored ${nextComp} components.`,
        'rollback'
      );
    } else {
      setStatus(
        `Checkpoint stack empty — rolled back to initial state (reverted ${reverted} union${reverted === 1 ? '' : 's'}, ${nextComp} components).`,
        'rollback'
      );
    }
    render();
  };

  populateSelectors();
  seedDemoNetwork(dsu);

  btnUnion?.addEventListener('click', handleUnion);
  btnConnected?.addEventListener('click', handleCheckConnected);
  btnSnap?.addEventListener('click', handleSnapshot);
  btnRollback?.addEventListener('click', handleRollback);
  cpLabelInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleSnapshot();
    }
  });
  btnDemo?.addEventListener('click', () => {
    seedDemoNetwork(dsu);
    inspectedNode = null;
    setStatus(
      'Demo network reloaded: 6 components, 2 checkpoints, 6 unions (max height 2).',
      'info'
    );
    render();
  });
  btnReset?.addEventListener('click', () => {
    dsu.reset();
    inspectedNode = null;
    setStatus(
      `Forest reset to ${dsu.n} isolated supply-chain hubs (${dsu.getComponentCount()} components, 0 checkpoints).`,
      'info'
    );
    render();
  });

  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountRollbackDsuApp);
  } else {
    mountRollbackDsuApp();
  }
}
