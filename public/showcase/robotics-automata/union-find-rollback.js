const VALID_STRATEGIES = new Set(['rank', 'size']);
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * In-memory Disjoint Set Union (Union-Find) engine with rollback snapshots.
 *
 * Uses union-by-rank (default) or union-by-size WITHOUT path compression so that
 * tree height stays bounded by floor(log2(n)) and every merge can be undone in O(1),
 * enabling O(log n) find/union operations and reversible checkpoint rollbacks.
 */
export class RoboticsAutomataRollbackDsu {
  constructor(n = 12, options = {}) {
    if (!Number.isInteger(n) || n < 0) {
      throw new RangeError(`Expected non-negative integer node count, received: ${n}`);
    }
    const strategy = options.strategy ?? 'rank';
    if (!VALID_STRATEGIES.has(strategy)) {
      throw new RangeError(`Invalid strategy "${strategy}". Expected "rank" or "size".`);
    }

    this.n = n;
    this.strategy = strategy;
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array(n).fill(0);
    this.size = new Array(n).fill(1);
    this.components = n;
    this.history = [];
    this.checkpoints = [];
    this._checkpointMeta = [];
    this._nextCheckpointId = 1;
  }

  _assertNode(x) {
    if (!Number.isInteger(x) || x < 0 || x >= this.n) {
      throw new RangeError(`Node index ${x} is out of bounds for range [0, ${this.n - 1}].`);
    }
  }

  /**
   * Returns the representative root of node x WITHOUT path compression
   * so parent pointers remain intact for exact rollback restoration.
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
   * Returns true if nodes a and b currently belong to the same connected component.
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Merges the components containing a and b using the configured union heuristic.
   * Returns true if a merge occurred, or false for redundant / self-loop unions.
   */
  union(a, b) {
    this._assertNode(a);
    this._assertNode(b);

    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) {
      return false;
    }

    if (this.strategy === 'rank') {
      if (this.rank[ra] < this.rank[rb]) {
        [ra, rb] = [rb, ra];
      }
    } else if (this.size[ra] < this.size[rb]) {
      [ra, rb] = [rb, ra];
    }

    const prevRank = this.rank[ra];
    const prevSize = this.size[ra];
    const childRank = this.rank[rb];
    const childSize = this.size[rb];

    this.parent[rb] = ra;
    this.size[ra] += childSize;
    if (this.strategy === 'rank') {
      if (prevRank === childRank) {
        this.rank[ra] = prevRank + 1;
      }
    } else {
      this.rank[ra] = Math.max(prevRank, childRank + 1);
    }

    this.history.push({
      step: this.history.length + 1,
      a,
      b,
      parent: ra,
      child: rb,
      prevParent: rb,
      prevRank,
      prevSize,
      newRank: this.rank[ra],
      newSize: this.size[ra],
      rankIncreased: this.rank[ra] !== prevRank,
      strategy: this.strategy,
    });

    this.components -= 1;
    return true;
  }

  /**
   * Saves a rollback checkpoint pointing to the current undo-stack depth.
   * Returns the numeric checkpoint history length.
   */
  snapshot(label) {
    const cp = this.history.length;
    const id = this._nextCheckpointId;
    this._nextCheckpointId += 1;
    const cleanLabel = typeof label === 'string' && label.trim().length > 0
      ? label.trim()
      : `CP-${id}`;

    this.checkpoints.push(cp);
    this._checkpointMeta.push({
      id,
      checkpoint: cp,
      label: cleanLabel,
      components: this.components,
    });
    return cp;
  }

  /**
   * Rolls back all merges performed after the target checkpoint.
   * When omitted, pops and restores the most recent checkpoint (or 0 if none exist).
   * Returns the restored connected-component count.
   */
  rollback(checkpoint) {
    let target;
    if (checkpoint === undefined) {
      target = this.checkpoints.pop() ?? 0;
      this._checkpointMeta.pop();
    } else {
      if (!Number.isInteger(checkpoint) || checkpoint < 0 || checkpoint > this.history.length) {
        throw new RangeError(
          `Invalid checkpoint ${checkpoint}. Expected integer in [0, ${this.history.length}].`
        );
      }
      target = checkpoint;
      while (
        this.checkpoints.length > 0
        && this.checkpoints[this.checkpoints.length - 1] > target
      ) {
        this.checkpoints.pop();
        this._checkpointMeta.pop();
      }
    }

    while (this.history.length > target) {
      const op = this.history.pop();
      this.parent[op.child] = op.prevParent;
      this.rank[op.parent] = op.prevRank;
      this.size[op.parent] = op.prevSize;
      this.components += 1;
    }

    return this.components;
  }

  /**
   * Undoes the single most recent effective union, if any.
   */
  rollbackOne() {
    if (this.history.length === 0) {
      return this.components;
    }
    return this.rollback(this.history.length - 1);
  }

  /**
   * Updates the heuristic used for subsequent union operations.
   */
  setStrategy(strategy) {
    if (!VALID_STRATEGIES.has(strategy)) {
      throw new RangeError(`Invalid strategy "${strategy}". Expected "rank" or "size".`);
    }
    this.strategy = strategy;
  }

  /**
   * Resets the forest to n isolated singleton sets and clears history/checkpoints.
   */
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

  getComponentCount() {
    return this.components;
  }

  getComponentSize(x) {
    return this.size[this.find(x)];
  }

  getComponentRank(x) {
    return this.rank[this.find(x)];
  }

  getDepth(x) {
    this._assertNode(x);
    let cur = x;
    let depth = 0;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
      depth += 1;
    }
    return depth;
  }

  getMaxDepth() {
    let maxDepth = 0;
    for (let i = 0; i < this.n; i += 1) {
      const d = this.getDepth(i);
      if (d > maxDepth) maxDepth = d;
    }
    return maxDepth;
  }

  getPath(x) {
    this._assertNode(x);
    const path = [x];
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
      path.push(cur);
    }
    return path;
  }

  getComponents() {
    const groups = new Map();
    for (let i = 0; i < this.n; i += 1) {
      const root = this.find(i);
      let entry = groups.get(root);
      if (!entry) {
        entry = {
          root,
          rank: this.rank[root],
          size: this.size[root],
          members: [],
        };
        groups.set(root, entry);
      }
      entry.members.push(i);
    }
    return Array.from(groups.values()).sort((a, b) => a.root - b.root);
  }

  getCheckpoints() {
    return this._checkpointMeta.map((meta) => ({
      ...meta,
      unionsAfter: this.history.length - meta.checkpoint,
    }));
  }

  getHistory() {
    return this.history.map((entry) => ({ ...entry }));
  }
}

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function computeForestLayout(dsu) {
  const children = Array.from({ length: dsu.n }, () => []);
  const roots = [];

  for (let i = 0; i < dsu.n; i += 1) {
    if (dsu.parent[i] === i) {
      roots.push(i);
    } else {
      children[dsu.parent[i]].push(i);
    }
  }

  const slotWidth = 62;
  const levelHeight = 76;
  const treeGap = 28;
  const padX = 32;
  const padTop = 52;
  const padBottom = 46;

  const widths = new Array(dsu.n).fill(slotWidth);
  function measure(node) {
    const kids = children[node];
    if (kids.length === 0) {
      widths[node] = slotWidth;
      return slotWidth;
    }
    let total = 0;
    for (const child of kids) {
      total += measure(child);
    }
    widths[node] = Math.max(slotWidth, total);
    return widths[node];
  }

  let totalWidth = padX * 2;
  for (let idx = 0; idx < roots.length; idx += 1) {
    totalWidth += measure(roots[idx]);
    if (idx < roots.length - 1) totalWidth += treeGap;
  }

  const positions = new Array(dsu.n);
  let maxDepth = 0;

  function place(node, leftX, depth) {
    if (depth > maxDepth) maxDepth = depth;
    const x = leftX + widths[node] / 2;
    const y = padTop + depth * levelHeight;
    positions[node] = { x, y, depth };

    const kids = children[node];
    let childLeft = leftX;
    for (const child of kids) {
      place(child, childLeft, depth + 1);
      childLeft += widths[child];
    }
  }

  let cursorX = padX;
  for (const root of roots) {
    place(root, cursorX, 0);
    cursorX += widths[root] + treeGap;
  }

  return {
    positions,
    roots,
    width: Math.max(580, totalWidth),
    height: Math.max(200, padTop + maxDepth * levelHeight + padBottom),
  };
}

function mountRoboticsRollbackDsuApp() {
  const uEl = document.getElementById('node-u');
  const vEl = document.getElementById('node-v');
  const nodeCountEl = document.getElementById('node-count');
  const strategyEl = document.getElementById('strategy-select');
  const cpLabelEl = document.getElementById('checkpoint-label');
  const compEl = document.getElementById('comp-count');
  const metricCompEl = document.getElementById('metric-components');
  const historyCountEl = document.getElementById('history-count');
  const maxDepthEl = document.getElementById('max-depth');
  const depthBoundEl = document.getElementById('depth-bound');
  const cpCountEl = document.getElementById('checkpoint-count');
  const statusEl = document.getElementById('status-banner');
  const svgEl = document.getElementById('forest-svg');
  const forestEl = document.getElementById('forest-view');
  const cpStackEl = document.getElementById('checkpoint-stack');
  const historyLogEl = document.getElementById('history-log');
  const arrayParentEl = document.getElementById('array-parent');
  const arrayRankEl = document.getElementById('array-rank');
  const arraySizeEl = document.getElementById('array-size');
  const btnRollback = document.getElementById('btn-rollback');
  const btnUndo = document.getElementById('btn-undo');

  let dsu = new RoboticsAutomataRollbackDsu(12, { strategy: 'rank' });
  let highlightedNodes = new Set();
  let highlightedEdges = new Set();
  let selectTurn = 'u';

  function setStatus(message, tone = 'info') {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.dataset.tone = tone;
  }

  function highlightPaths(nodes) {
    highlightedNodes = new Set();
    highlightedEdges = new Set();
    for (const node of nodes) {
      if (node < 0 || node >= dsu.n) continue;
      const path = dsu.getPath(node);
      for (let i = 0; i < path.length; i += 1) {
        highlightedNodes.add(path[i]);
        if (i < path.length - 1) {
          highlightedEdges.add(`${path[i]}->${path[i + 1]}`);
        }
      }
    }
  }

  function parseNodeInput(inputEl) {
    if (!inputEl || inputEl.value.trim() === '') return null;
    const val = Number(inputEl.value);
    if (!Number.isInteger(val) || val < 0 || val >= dsu.n) return null;
    return val;
  }

  function readNodeInputs() {
    const u = parseNodeInput(uEl);
    const v = parseNodeInput(vEl);
    if (u === null || v === null) {
      setStatus(`Enter integer node indices in range 0..${dsu.n - 1}.`, 'warn');
      return null;
    }
    return { u, v };
  }

  function selectNodeFromVisualizer(node) {
    if (selectTurn === 'u') {
      uEl.value = String(node);
      selectTurn = 'v';
      setStatus(`Selected u = ${node}. Click another node to set v.`, 'info');
    } else {
      vEl.value = String(node);
      selectTurn = 'u';
      setStatus(`Selected v = ${node}. Ready to run Union(${uEl.value}, ${node}) or Check Path.`, 'info');
    }
    render();
  }

  function renderSvg() {
    if (!svgEl) return;
    const { positions, width, height } = computeForestLayout(dsu);
    svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);

    const defs = createSvgElement('defs');
    const markerDefault = createSvgElement('marker', {
      id: 'dsu-arrow',
      viewBox: '0 0 10 10',
      refX: '9',
      refY: '5',
      markerWidth: '6',
      markerHeight: '6',
      orient: 'auto-start-reverse',
    });
    markerDefault.appendChild(createSvgElement('path', {
      d: 'M 0 1 L 10 5 L 0 9 z',
      fill: '#94a3b8',
    }));

    const markerHighlight = createSvgElement('marker', {
      id: 'dsu-arrow-active',
      viewBox: '0 0 10 10',
      refX: '9',
      refY: '5',
      markerWidth: '6',
      markerHeight: '6',
      orient: 'auto-start-reverse',
    });
    markerHighlight.appendChild(createSvgElement('path', {
      d: 'M 0 1 L 10 5 L 0 9 z',
      fill: '#a78bfa',
    }));

    defs.append(markerDefault, markerHighlight);

    const edgeLayer = createSvgElement('g');
    const nodeLayer = createSvgElement('g');
    const radius = 20;
    const selectedU = parseNodeInput(uEl);
    const selectedV = parseNodeInput(vEl);

    for (let i = 0; i < dsu.n; i += 1) {
      const p = dsu.parent[i];
      const pos = positions[i];
      if (p === i) {
        const loop = createSvgElement('path', {
          d: `M ${pos.x - 10} ${pos.y - 17} C ${pos.x - 18} ${pos.y - 42}, ${pos.x + 18} ${pos.y - 42}, ${pos.x + 10} ${pos.y - 17}`,
          class: 'svg-self-loop',
        });
        edgeLayer.appendChild(loop);
        continue;
      }

      const parentPos = positions[p];
      const dx = parentPos.x - pos.x;
      const dy = parentPos.y - pos.y;
      const dist = Math.hypot(dx, dy) || 1;
      const sx = pos.x + (dx / dist) * radius;
      const sy = pos.y + (dy / dist) * radius;
      const ex = parentPos.x - (dx / dist) * (radius + 3);
      const ey = parentPos.y - (dy / dist) * (radius + 3);
      const isActive = highlightedEdges.has(`${i}->${p}`);

      const line = createSvgElement('line', {
        x1: sx.toFixed(1),
        y1: sy.toFixed(1),
        x2: ex.toFixed(1),
        y2: ey.toFixed(1),
        class: isActive ? 'svg-link is-highlighted' : 'svg-link',
        'marker-end': isActive ? 'url(#dsu-arrow-active)' : 'url(#dsu-arrow)',
      });
      const tip = createSvgElement('title');
      tip.textContent = `parent[${i}] = ${p}`;
      line.appendChild(tip);
      edgeLayer.appendChild(line);
    }

    for (let i = 0; i < dsu.n; i += 1) {
      const pos = positions[i];
      const isRoot = dsu.parent[i] === i;
      const classes = ['svg-node'];
      if (isRoot) classes.push('is-leader');
      if (highlightedNodes.has(i)) classes.push('is-highlighted');
      if (i === selectedU || i === selectedV) classes.push('is-selected');

      const g = createSvgElement('g', {
        class: classes.join(' '),
        transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
      });
      g.addEventListener('click', () => selectNodeFromVisualizer(i));

      const tip = createSvgElement('title');
      tip.textContent = isRoot
        ? `Node ${i} (ROOT) | rank=${dsu.rank[i]} | size=${dsu.size[i]}`
        : `Node ${i} | parent=${dsu.parent[i]} | root=${dsu.find(i)} | depth=${pos.depth}`;
      g.appendChild(tip);

      if (isRoot) {
        g.appendChild(createSvgElement('circle', { r: radius + 4, class: 'leader-ring' }));
        const badge = createSvgElement('text', { y: -33, class: 'svg-node-badge' });
        badge.textContent = 'ROOT';
        g.appendChild(badge);
      }

      g.appendChild(createSvgElement('circle', { r: radius, class: 'node-body' }));

      const label = createSvgElement('text', { y: 0, class: 'svg-node-id' });
      label.textContent = String(i);
      g.appendChild(label);

      const meta = createSvgElement('text', { y: 31, class: 'svg-node-meta' });
      meta.textContent = isRoot ? `r:${dsu.rank[i]} s:${dsu.size[i]}` : `p:${dsu.parent[i]}`;
      g.appendChild(meta);

      nodeLayer.appendChild(g);
    }

    svgEl.replaceChildren(defs, edgeLayer, nodeLayer);
  }

  function renderNodeCards() {
    if (!forestEl) return;
    const selectedU = parseNodeInput(uEl);
    const selectedV = parseNodeInput(vEl);

    const cards = Array.from({ length: dsu.n }, (_, i) => {
      const root = dsu.find(i);
      const isRoot = root === i;
      const depth = dsu.getDepth(i);
      const card = document.createElement('button');
      card.type = 'button';
      const classes = ['node-card'];
      if (isRoot) classes.push('leader');
      if (highlightedNodes.has(i)) classes.push('is-highlighted');
      if (i === selectedU) classes.push('is-selected-u');
      if (i === selectedV) classes.push('is-selected-v');
      card.className = classes.join(' ');
      card.addEventListener('click', () => selectNodeFromVisualizer(i));

      const top = document.createElement('div');
      top.className = 'node-card-top';

      const title = document.createElement('span');
      title.className = 'node-card-title';
      title.textContent = `Joint ${i}`;

      const tag = document.createElement('span');
      tag.className = isRoot ? 'role-tag is-root' : 'role-tag';
      tag.textContent = isRoot ? 'Leader' : 'Child';
      top.append(title, tag);

      const pointer = document.createElement('div');
      pointer.className = 'node-pointer';
      pointer.textContent = isRoot
        ? `parent: ${i} (self)`
        : `parent: ${dsu.parent[i]} → root: ${root}`;

      const metrics = document.createElement('div');
      metrics.className = 'node-metrics';
      metrics.textContent = isRoot
        ? `rank: ${dsu.rank[i]} • size: ${dsu.size[i]} • d: 0`
        : `depth: ${depth} • comp size: ${dsu.size[root]}`;

      card.append(top, pointer, metrics);
      return card;
    });

    forestEl.replaceChildren(...cards);
  }

  function renderArrayRow(container, values) {
    if (!container) return;
    const cells = values.map((val, idx) => {
      const cell = document.createElement('span');
      cell.className = dsu.parent[idx] === idx ? 'array-cell is-root' : 'array-cell';
      cell.title = `index ${idx}`;
      cell.textContent = String(val);
      return cell;
    });
    container.replaceChildren(...cells);
  }

  function renderCheckpoints() {
    if (!cpStackEl) return;
    const checkpoints = dsu.getCheckpoints().reverse();
    if (checkpoints.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No checkpoints saved yet. Click Snapshot to bookmark the current forest.';
      cpStackEl.replaceChildren(empty);
      return;
    }

    const cards = checkpoints.map((cp, idx) => {
      const card = document.createElement('div');
      card.className = idx === 0 ? 'checkpoint-card is-head' : 'checkpoint-card';

      const top = document.createElement('div');
      top.className = 'checkpoint-top';

      const title = document.createElement('span');
      title.className = 'checkpoint-title';
      title.textContent = cp.label;

      const badge = document.createElement('span');
      badge.className = 'checkpoint-badge';
      badge.textContent = idx === 0 ? `TOP • hist #${cp.checkpoint}` : `hist #${cp.checkpoint}`;
      top.append(title, badge);

      const meta = document.createElement('div');
      meta.className = 'checkpoint-meta';
      meta.textContent = `Components: ${cp.components} • Merges since: ${cp.unionsAfter}`;

      const actions = document.createElement('div');
      actions.className = 'checkpoint-actions';

      const hint = document.createElement('span');
      hint.className = 'checkpoint-meta';
      hint.textContent = cp.unionsAfter === 0 ? 'At current state' : `Undo ${cp.unionsAfter} op(s)`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-danger btn-xs';
      btn.textContent = 'Rollback Here';
      btn.addEventListener('click', () => {
        const before = dsu.history.length;
        const comps = dsu.rollback(cp.checkpoint);
        highlightedNodes = new Set();
        highlightedEdges = new Set();
        setStatus(
          `Rolled back to "${cp.label}" (history #${cp.checkpoint}): unwound ${before - dsu.history.length} union(s), ${comps} component(s) active.`,
          'rollback'
        );
        render();
      });

      actions.append(hint, btn);
      card.append(top, meta, actions);
      return card;
    });

    cpStackEl.replaceChildren(...cards);
  }

  function renderHistory() {
    if (!historyLogEl) return;
    const history = dsu.getHistory().reverse();
    if (history.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Undo stack is empty. Effective merges push compact O(1) rollback records here.';
      historyLogEl.replaceChildren(empty);
      return;
    }

    const items = history.map((entry, idx) => {
      const item = document.createElement('div');
      item.className = idx === 0 ? 'history-item is-top' : 'history-item';

      const head = document.createElement('div');
      head.className = 'history-item-head';

      const left = document.createElement('span');
      left.textContent = `#${entry.step} union(${entry.a}, ${entry.b})`;

      const right = document.createElement('span');
      right.textContent = `${entry.child} → ${entry.parent}`;
      head.append(left, right);

      const sub = document.createElement('div');
      sub.className = 'history-item-sub';
      const rankNote = entry.rankIncreased
        ? `rank ${entry.prevRank}→${entry.newRank}`
        : `rank ${entry.prevRank}`;
      sub.textContent = `${entry.strategy} • ${rankNote} • size ${entry.prevSize}→${entry.newSize}`;

      item.append(head, sub);
      return item;
    });

    historyLogEl.replaceChildren(...items);
  }

  function render() {
    const comps = dsu.getComponentCount();
    const maxDepth = dsu.getMaxDepth();
    const bound = dsu.n > 0 ? Math.floor(Math.log2(dsu.n)) : 0;

    if (compEl) compEl.textContent = String(comps);
    if (metricCompEl) metricCompEl.textContent = String(comps);
    if (historyCountEl) historyCountEl.textContent = String(dsu.history.length);
    if (maxDepthEl) maxDepthEl.textContent = String(maxDepth);
    if (depthBoundEl) depthBoundEl.textContent = `Bound: ≤ ⌊log₂ ${dsu.n}⌋ = ${bound}`;
    if (cpCountEl) cpCountEl.textContent = String(dsu.checkpoints.length);
    if (btnRollback) btnRollback.disabled = dsu.checkpoints.length === 0 && dsu.history.length === 0;
    if (btnUndo) btnUndo.disabled = dsu.history.length === 0;

    renderSvg();
    renderNodeCards();
    renderArrayRow(arrayParentEl, dsu.parent);
    renderArrayRow(arrayRankEl, dsu.rank);
    renderArrayRow(arraySizeEl, dsu.size);
    renderCheckpoints();
    renderHistory();
  }

  document.getElementById('btn-union')?.addEventListener('click', () => {
    const pair = readNodeInputs();
    if (!pair) return;
    const { u, v } = pair;
    const merged = dsu.union(u, v);
    highlightPaths([u, v]);
    if (!merged) {
      const root = dsu.find(u);
      const reason = u === v ? 'self-loop' : 'already connected';
      setStatus(`No-op (${reason}): nodes ${u} and ${v} already share root ${root}.`, 'warn');
    } else {
      const op = dsu.history[dsu.history.length - 1];
      const rankInfo = op.rankIncreased ? `rank[${op.parent}] increased to ${op.newRank}` : `rank[${op.parent}] stayed ${op.newRank}`;
      setStatus(
        `Merged ${u} and ${v}: attached root ${op.child} → ${op.parent} (${rankInfo}, size=${op.newSize}). Components: ${dsu.getComponentCount()}.`,
        'ok'
      );
    }
    render();
  });

  document.getElementById('btn-connected')?.addEventListener('click', () => {
    const pair = readNodeInputs();
    if (!pair) return;
    const { u, v } = pair;
    highlightPaths([u, v]);
    const pathU = dsu.getPath(u).join('→');
    const pathV = dsu.getPath(v).join('→');
    const same = dsu.connected(u, v);
    setStatus(
      same
        ? `CONNECTED: find(${u}) [${pathU}] and find(${v}) [${pathV}] share root ${dsu.find(u)}.`
        : `DISJOINT: find(${u}) [${pathU}] ≠ find(${v}) [${pathV}].`,
      same ? 'ok' : 'info'
    );
    render();
  });

  document.getElementById('btn-snap')?.addEventListener('click', () => {
    const label = cpLabelEl?.value.trim() || undefined;
    const cp = dsu.snapshot(label);
    const meta = dsu.getCheckpoints().at(-1);
    if (cpLabelEl) cpLabelEl.value = '';
    setStatus(
      `Saved checkpoint "${meta.label}" at history #${cp} (${dsu.getComponentCount()} components).`,
      'info'
    );
    render();
  });

  document.getElementById('btn-rollback')?.addEventListener('click', () => {
    const before = dsu.history.length;
    const poppedMeta = dsu.getCheckpoints().at(-1);
    const comps = dsu.rollback();
    highlightedNodes = new Set();
    highlightedEdges = new Set();
    const unwound = before - dsu.history.length;
    const label = poppedMeta ? `"${poppedMeta.label}" (hist #${poppedMeta.checkpoint})` : 'origin (hist #0)';
    setStatus(
      `Rolled back to ${label}: unwound ${unwound} union(s), ${comps} component(s) active.`,
      'rollback'
    );
    render();
  });

  document.getElementById('btn-undo')?.addEventListener('click', () => {
    if (dsu.history.length === 0) return;
    const top = dsu.history[dsu.history.length - 1];
    dsu.rollbackOne();
    highlightedNodes = new Set([top.child, top.parent]);
    highlightedEdges = new Set();
    setStatus(
      `Undid union(${top.a}, ${top.b}): detached ${top.child} from ${top.parent} (rank restored to ${top.prevRank}, size to ${top.prevSize}).`,
      'rollback'
    );
    render();
  });

  strategyEl?.addEventListener('change', () => {
    const next = strategyEl.value;
    dsu.setStrategy(next);
    setStatus(`Switched heuristic to union-by-${next} for subsequent merges (existing undo entries stay reversible).`, 'info');
    render();
  });

  document.getElementById('btn-resize')?.addEventListener('click', () => {
    if (!nodeCountEl || nodeCountEl.value.trim() === '') {
      setStatus('Node count n must be an integer between 2 and 24.', 'warn');
      return;
    }
    const n = Number(nodeCountEl.value);
    if (!Number.isInteger(n) || n < 2 || n > 24) {
      setStatus('Node count n must be an integer between 2 and 24.', 'warn');
      return;
    }
    dsu = new RoboticsAutomataRollbackDsu(n, { strategy: strategyEl.value });
    uEl.max = String(n - 1);
    vEl.max = String(n - 1);
    uEl.value = '0';
    vEl.value = String(Math.min(1, n - 1));
    highlightedNodes = new Set();
    highlightedEdges = new Set();
    setStatus(`Resized forest to ${n} isolated nodes using union-by-${strategyEl.value}.`, 'info');
    render();
  });

  document.getElementById('btn-demo')?.addEventListener('click', () => {
    const demoSize = Math.max(8, Math.min(12, dsu.n));
    nodeCountEl.value = String(demoSize);
    uEl.max = String(demoSize - 1);
    vEl.max = String(demoSize - 1);
    dsu = new RoboticsAutomataRollbackDsu(demoSize, { strategy: strategyEl.value });
    dsu.union(0, 1);
    dsu.union(2, 3);
    dsu.snapshot('Chassis Pairs');
    dsu.union(0, 2);
    dsu.union(4, 5);
    dsu.union(6, 7);
    dsu.snapshot('Arm Clusters');
    dsu.union(4, 6);
    dsu.union(1, 7);
    highlightPaths([1, 7]);
    setStatus(
      `Loaded demo swarm with 2 checkpoints: ${dsu.getComponentCount()} active component(s), max depth ${dsu.getMaxDepth()}. Try rolling back!`,
      'ok'
    );
    render();
  });

  document.getElementById('btn-reset')?.addEventListener('click', () => {
    dsu.reset();
    highlightedNodes = new Set();
    highlightedEdges = new Set();
    setStatus(`Reset all ${dsu.n} joints to singleton components; history and checkpoints cleared.`, 'info');
    render();
  });

  render();
}

if (typeof document !== 'undefined') {
  mountRoboticsRollbackDsuApp();
}
