/**
 * Streaming Cinema Hub (CINE-STREAM)
 * Disjoint Set Union (Union-Find) Engine with Union-by-Rank & Rollback Snapshots
 *
 * Design guarantees:
 *   - Union-by-rank keeps every tree height bounded by floor(log2(n)) (no path compression).
 *   - Avoiding path compression ensures every union mutates O(1) slots, so undoing a single
 *     union is O(1) and rolling back k unions is O(k), while find(x) stays O(log n) worst-case.
 *   - Exact component sizes and ranks are restored alongside parent pointers on rollback.
 */

const CINEMA_NODE_LABELS = [
  'R00 · Premiere 4K',
  'R01 · Noir Lounge',
  'R02 · HDR-10 Hub',
  'R03 · Dolby Atmos',
  'R04 · Sci-Fi Hall',
  'R05 · Indie Vault',
  'R06 · Docu Theater',
  'R07 · Shorts Pod',
  'E08 · Relay US-W',
  'E09 · Relay EU-C',
  'E10 · Relay AP-S',
  'E11 · Relay SA-E',
];

function formatNodeLabel(index) {
  return CINEMA_NODE_LABELS[index] ?? `Node ${String(index).padStart(2, '0')}`;
}

export class StreamingCinemaHubRollbackDsu {
  /**
   * @param {number} [n=12] Number of disjoint elements indexed 0..n-1.
   */
  constructor(n = 12) {
    if (!Number.isInteger(n) || n < 0) {
      throw new RangeError(`Expected non-negative integer node count, received ${n}`);
    }
    this.n = n;
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array(n).fill(0);
    this.size = new Array(n).fill(1);
    this.components = n;
    this.history = [];
    this.checkpoints = [];
    this.checkpointMeta = [];
    this.nextCheckpointId = 1;
  }

  _assertNode(x, name = 'node') {
    if (!Number.isInteger(x) || x < 0 || x >= this.n) {
      throw new RangeError(`Expected ${name} index in [0, ${this.n - 1}], received ${x}`);
    }
  }

  _undoOne() {
    const op = this.history.pop();
    if (!op) return null;
    this.parent[op.child] = op.child;
    this.rank[op.parent] = op.prevRank;
    this.size[op.parent] = op.prevSize;
    this.components += 1;
    return op;
  }

  /**
   * Finds the root leader of x without path compression so rollback stays deterministic.
   * Time complexity: O(log n) worst case.
   * @param {number} x
   * @returns {number}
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
   * Returns whether nodes a and b currently belong to the same connected component.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Unions the sets containing a and b using union-by-rank.
   * Returns false (no-op, nothing pushed to history) for self-loops or redundant unions.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  union(a, b) {
    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) return false;

    // Attach the strictly lower-rank root under the higher-rank root.
    if (this.rank[ra] < this.rank[rb]) {
      [ra, rb] = [rb, ra];
    }

    const prevRank = this.rank[ra];
    const prevSize = this.size[ra];
    const rankIncremented = this.rank[ra] === this.rank[rb];

    this.history.push({
      child: rb,
      parent: ra,
      prevRank,
      prevSize,
      childRank: this.rank[rb],
      childSize: this.size[rb],
      nodeA: a,
      nodeB: b,
      rankIncremented,
      step: this.history.length + 1,
    });

    this.parent[rb] = ra;
    this.size[ra] += this.size[rb];
    if (rankIncremented) {
      this.rank[ra] += 1;
    }
    this.components -= 1;
    return true;
  }

  /**
   * Records a rollback checkpoint at the current history depth.
   * Returns the integer history length token accepted by rollback(checkpoint).
   * @param {string} [label]
   * @returns {number}
   */
  snapshot(label = '') {
    const cp = this.history.length;
    const id = this.nextCheckpointId++;
    const normalizedLabel = typeof label === 'string' ? label.trim() : '';
    this.checkpoints.push(cp);
    this.checkpointMeta.push({
      id,
      historyLength: cp,
      label: normalizedLabel || `CP-${id}`,
      components: this.components,
      maxHeight: this.getMaxHeight(),
      timestamp: Date.now(),
    });
    return cp;
  }

  /**
   * Restores DSU state to the supplied checkpoint depth, or pops the latest saved checkpoint
   * (falling back to 0 when the checkpoint stack is empty).
   * @param {number} [checkpoint]
   * @returns {number} Updated connected component count.
   */
  rollback(checkpoint) {
    let target;
    if (checkpoint === undefined) {
      target = this.checkpoints.pop() ?? 0;
      if (this.checkpointMeta.length > 0) {
        this.checkpointMeta.pop();
      }
    } else {
      if (!Number.isInteger(checkpoint) || checkpoint < 0 || checkpoint > this.history.length) {
        throw new RangeError(
          `Expected checkpoint in [0, ${this.history.length}], received ${checkpoint}`,
        );
      }
      target = checkpoint;
    }

    while (this.history.length > target) {
      this._undoOne();
    }

    // Prune checkpoints strictly ahead of the restored history depth.
    // Keeping checkpoints at `<= target` lets explicit rollback(cp) be reused cleanly.
    while (this.checkpoints.length > 0 && this.checkpoints[this.checkpoints.length - 1] > target) {
      this.checkpoints.pop();
    }
    while (
      this.checkpointMeta.length > 0 &&
      this.checkpointMeta[this.checkpointMeta.length - 1].historyLength > target
    ) {
      this.checkpointMeta.pop();
    }

    return this.components;
  }

  /**
   * Reverts exactly one recorded union operation without altering earlier history.
   * @returns {object|null} The undone operation record, or null when history is empty.
   */
  undoStep() {
    const undone = this._undoOne();
    if (!undone) return null;
    while (
      this.checkpoints.length > 0 &&
      this.checkpoints[this.checkpoints.length - 1] > this.history.length
    ) {
      this.checkpoints.pop();
    }
    while (
      this.checkpointMeta.length > 0 &&
      this.checkpointMeta[this.checkpointMeta.length - 1].historyLength > this.history.length
    ) {
      this.checkpointMeta.pop();
    }
    return { ...undone };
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
   * Returns the distance (edge count) from node x up to its root leader.
   * @param {number} x
   * @returns {number}
   */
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

  /**
   * Returns the maximum root-to-leaf edge height across all trees in the forest.
   * @returns {number}
   */
  getMaxHeight() {
    let maxHeight = 0;
    for (let i = 0; i < this.n; i += 1) {
      const depth = this.getDepth(i);
      if (depth > maxHeight) maxHeight = depth;
    }
    return maxHeight;
  }

  /**
   * Returns a shallow copy of the saved checkpoint metadata stack.
   * @returns {Array<object>}
   */
  getCheckpointStack() {
    return this.checkpointMeta.map((cp) => ({ ...cp }));
  }

  /**
   * Returns the number of reversible unions currently stored in the undo stack.
   * @returns {number}
   */
  getHistoryLength() {
    return this.history.length;
  }

  /**
   * Returns a snapshot of all nodes, root-to-children adjacency lists, and forest metrics.
   * @returns {object}
   */
  getForestState() {
    const children = Array.from({ length: this.n }, () => []);
    const roots = [];
    const nodes = [];

    for (let i = 0; i < this.n; i += 1) {
      const parent = this.parent[i];
      const root = this.find(i);
      const isRoot = parent === i;
      if (isRoot) {
        roots.push(i);
      } else {
        children[parent].push(i);
      }
      nodes.push({
        id: i,
        parent,
        root,
        rank: this.rank[i],
        size: this.size[i],
        depth: this.getDepth(i),
        isRoot,
      });
    }

    return {
      n: this.n,
      components: this.components,
      maxHeight: this.getMaxHeight(),
      rankHeightBound: this.n > 1 ? Math.floor(Math.log2(this.n)) : 0,
      historyLength: this.history.length,
      checkpointCount: this.checkpointMeta.length,
      roots,
      children,
      nodes,
    };
  }

  /**
   * Resets the DSU back to n isolated singleton sets with empty history and checkpoints.
   */
  reset() {
    this.parent = Array.from({ length: this.n }, (_, i) => i);
    this.rank = new Array(this.n).fill(0);
    this.size = new Array(this.n).fill(1);
    this.components = this.n;
    this.history = [];
    this.checkpoints = [];
    this.checkpointMeta = [];
    this.nextCheckpointId = 1;
  }
}

function initVisualizer() {
  const rootEl = document.querySelector('[data-dsu-engine]');
  if (!rootEl) return;

  const dsu = new StreamingCinemaHubRollbackDsu(12);
  let lastMergedPair = null;

  const uSelect = document.getElementById('node-u');
  const vSelect = document.getElementById('node-v');
  const cpLabelInput = document.getElementById('checkpoint-label');
  const statusBanner = document.getElementById('status-banner');
  const compCountEl = document.getElementById('comp-count');
  const compBadgeTextEl = document.getElementById('comp-badge-total');
  const maxHeightEl = document.getElementById('max-height');
  const heightBoundEl = document.getElementById('height-bound');
  const historyDepthEl = document.getElementById('history-depth');
  const checkpointCountEl = document.getElementById('checkpoint-count');
  const forestViewEl = document.getElementById('forest-view');
  const stateTableBody = document.getElementById('state-table-body');
  const checkpointStackEl = document.getElementById('checkpoint-stack');
  const historyLogEl = document.getElementById('history-log');
  const rollbackBtn = document.getElementById('btn-rollback');
  const undoStepBtn = document.getElementById('btn-step-back');

  function populateNodeSelects() {
    if (!uSelect || !vSelect) return;
    const uOptions = [];
    const vOptions = [];
    for (let i = 0; i < dsu.n; i += 1) {
      const text = `${i} — ${formatNodeLabel(i)}`;
      const optU = document.createElement('option');
      optU.value = String(i);
      optU.textContent = text;
      uOptions.push(optU);

      const optV = document.createElement('option');
      optV.value = String(i);
      optV.textContent = text;
      vOptions.push(optV);
    }
    uSelect.replaceChildren(...uOptions);
    vSelect.replaceChildren(...vOptions);
    uSelect.value = '0';
    vSelect.value = '1';
  }

  function setStatus(message, tone = 'info') {
    if (!statusBanner) return;
    statusBanner.textContent = message;
    statusBanner.dataset.tone = tone;
  }

  function createMetaPill(text, className) {
    const pill = document.createElement('span');
    pill.className = className ? `node-pill ${className}` : 'node-pill';
    pill.textContent = text;
    return pill;
  }

  function buildTreeNodeElement(nodeId, state) {
    const node = state.nodes[nodeId];
    const branch = document.createElement('div');
    branch.className = node.isRoot ? 'tree-branch is-root-branch' : 'tree-branch';

    const card = document.createElement('div');
    const isHighlighted =
      lastMergedPair !== null && (lastMergedPair.child === nodeId || lastMergedPair.parent === nodeId);
    card.className = [
      'node-card',
      node.isRoot ? 'leader' : 'child-node',
      isHighlighted ? 'is-recent' : '',
    ]
      .filter(Boolean)
      .join(' ');
    card.setAttribute('role', 'treeitem');

    const header = document.createElement('div');
    header.className = 'node-card-head';

    const idBadge = document.createElement('span');
    idBadge.className = 'node-id';
    idBadge.textContent = `#${node.id}`;
    header.appendChild(idBadge);

    const roleTag = document.createElement('span');
    roleTag.className = node.isRoot ? 'role-tag is-root' : 'role-tag';
    roleTag.textContent = node.isRoot ? 'ROOT LEADER' : `p → #${node.parent}`;
    header.appendChild(roleTag);

    card.appendChild(header);

    const labelEl = document.createElement('div');
    labelEl.className = 'node-label';
    labelEl.textContent = formatNodeLabel(node.id);
    card.appendChild(labelEl);

    const metrics = document.createElement('div');
    metrics.className = 'node-pills';
    metrics.appendChild(createMetaPill(`rank:${node.rank}`, 'pill-rank'));
    metrics.appendChild(createMetaPill(`size:${node.size}`, 'pill-size'));
    metrics.appendChild(createMetaPill(`d:${node.depth}`, 'pill-depth'));
    card.appendChild(metrics);

    branch.appendChild(card);

    const kids = state.children[nodeId];
    if (kids.length > 0) {
      const childrenWrap = document.createElement('div');
      childrenWrap.className = 'tree-children';
      childrenWrap.setAttribute('role', 'group');

      for (const childId of kids) {
        const edge = document.createElement('div');
        edge.className = 'tree-child-slot';

        const pointerTag = document.createElement('span');
        pointerTag.className = 'parent-link-arrow';
        pointerTag.setAttribute('aria-hidden', 'true');
        pointerTag.textContent = `↑ #${nodeId}`;
        edge.appendChild(pointerTag);

        edge.appendChild(buildTreeNodeElement(childId, state));
        childrenWrap.appendChild(edge);
      }

      branch.appendChild(childrenWrap);
    }

    return branch;
  }

  function renderForest(state) {
    if (!forestViewEl) return;
    const trees = state.roots.map((rootId) => {
      const rootNode = state.nodes[rootId];
      const container = document.createElement('article');
      container.className =
        rootNode.size > 1 ? 'component-tree is-merged' : 'component-tree is-singleton';

      const head = document.createElement('div');
      head.className = 'component-tree-head';

      const title = document.createElement('span');
      title.className = 'component-tree-title';
      title.textContent = `Component Root #${rootId}`;

      const badge = document.createElement('span');
      badge.className = 'component-tree-size';
      badge.textContent = `${rootNode.size} ${rootNode.size === 1 ? 'node' : 'nodes'} · rank ${rootNode.rank}`;

      head.append(title, badge);
      container.appendChild(head);

      const treeBody = document.createElement('div');
      treeBody.className = 'tree-canvas';
      treeBody.setAttribute('role', 'tree');
      treeBody.appendChild(buildTreeNodeElement(rootId, state));
      container.appendChild(treeBody);

      return container;
    });

    forestViewEl.replaceChildren(...trees);
  }

  function renderStateTable(state) {
    if (!stateTableBody) return;
    const rows = state.nodes.map((node) => {
      const tr = document.createElement('tr');
      if (node.isRoot) tr.className = 'is-root-row';

      const cells = [
        String(node.id),
        formatNodeLabel(node.id),
        node.isRoot ? `${node.parent} (self)` : `${node.parent} ↑`,
        String(node.rank),
        String(node.size),
        `#${node.root}`,
      ];

      cells.forEach((value, idx) => {
        const td = document.createElement('td');
        td.textContent = value;
        if (idx === 0 || idx >= 2) td.className = 'mono-cell';
        tr.appendChild(td);
      });

      return tr;
    });

    stateTableBody.replaceChildren(...rows);
  }

  function renderCheckpointStack(state) {
    if (!checkpointStackEl) return;
    const stack = dsu.getCheckpointStack();
    if (stack.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent =
        'No checkpoints saved yet. Click "Create Snapshot" to pin the current forest state.';
      checkpointStackEl.replaceChildren(empty);
      return;
    }

    const cards = stack
      .slice()
      .reverse()
      .map((cp, idx) => {
        const isTop = idx === 0;
        const card = document.createElement('article');
        card.className = isTop ? 'checkpoint-card is-top' : 'checkpoint-card';

        const topRow = document.createElement('div');
        topRow.className = 'checkpoint-card-head';

        const titleWrap = document.createElement('div');
        titleWrap.className = 'checkpoint-title-wrap';

        const label = document.createElement('strong');
        label.className = 'checkpoint-label';
        label.textContent = cp.label;
        titleWrap.appendChild(label);

        if (isTop) {
          const lifo = document.createElement('span');
          lifo.className = 'lifo-tag';
          lifo.textContent = 'TOP · LIFO';
          titleWrap.appendChild(lifo);
        }

        const restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'btn btn-checkpoint-restore';
        restoreBtn.textContent = 'Restore';
        restoreBtn.addEventListener('click', () => {
          const beforeOps = dsu.getHistoryLength();
          dsu.rollback(cp.historyLength);
          lastMergedPair = null;
          const reverted = beforeOps - dsu.getHistoryLength();
          setStatus(
            `Rolled back to ${cp.label} (history depth ${cp.historyLength}): undid ${reverted} union${reverted === 1 ? '' : 's'}, ${dsu.getComponentCount()} components active.`,
            'warn',
          );
          render();
        });

        topRow.append(titleWrap, restoreBtn);

        const meta = document.createElement('div');
        meta.className = 'checkpoint-meta';
        meta.textContent = `depth: ${cp.historyLength} · components: ${cp.components} · maxH: ${cp.maxHeight}`;

        const delta = state.historyLength - cp.historyLength;
        const deltaEl = document.createElement('div');
        deltaEl.className = 'checkpoint-delta';
        deltaEl.textContent =
          delta === 0
            ? 'Synced with current forest state'
            : `${delta} union${delta === 1 ? '' : 's'} ahead of checkpoint`;

        card.append(topRow, meta, deltaEl);
        return card;
      });

    checkpointStackEl.replaceChildren(...cards);
  }

  function renderHistoryLog() {
    if (!historyLogEl) return;
    if (dsu.history.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent =
        'Undo stack is empty. Redundant unions and self-loops never push records here.';
      historyLogEl.replaceChildren(empty);
      return;
    }

    const latestCheckpointDepth =
      dsu.checkpoints.length > 0 ? dsu.checkpoints[dsu.checkpoints.length - 1] : 0;

    const entries = dsu.history
      .slice()
      .reverse()
      .map((op) => {
        const isAboveCheckpoint = op.step > latestCheckpointDepth;
        const row = document.createElement('div');
        row.className = isAboveCheckpoint ? 'history-entry is-above-checkpoint' : 'history-entry';

        const title = document.createElement('div');
        title.className = 'history-title';
        title.textContent = `#${op.step}  union(${op.nodeA}, ${op.nodeB}) → attach #${op.child} under #${op.parent}`;

        const detail = document.createElement('div');
        detail.className = 'history-detail';
        const nextRank = op.rankIncremented ? op.prevRank + 1 : op.prevRank;
        const nextSize = op.prevSize + op.childSize;
        detail.textContent = `rank[${op.parent}]: ${op.prevRank}→${nextRank} · size[${op.parent}]: ${op.prevSize}→${nextSize}`;

        row.append(title, detail);
        return row;
      });

    historyLogEl.replaceChildren(...entries);
  }

  function render() {
    const state = dsu.getForestState();
    if (compCountEl) compCountEl.textContent = String(state.components);
    if (compBadgeTextEl) compBadgeTextEl.textContent = String(state.n);
    if (maxHeightEl) maxHeightEl.textContent = String(state.maxHeight);
    if (heightBoundEl) heightBoundEl.textContent = `Bound ≤ ⌊log₂(${state.n})⌋ = ${state.rankHeightBound}`;
    if (historyDepthEl) historyDepthEl.textContent = String(state.historyLength);
    if (checkpointCountEl) checkpointCountEl.textContent = String(state.checkpointCount);

    if (rollbackBtn) rollbackBtn.disabled = state.historyLength === 0 && state.checkpointCount === 0;
    if (undoStepBtn) undoStepBtn.disabled = state.historyLength === 0;

    renderForest(state);
    renderStateTable(state);
    renderCheckpointStack(state);
    renderHistoryLog();
  }

  function handleUnion() {
    const u = Number(uSelect?.value ?? 0);
    const v = Number(vSelect?.value ?? 0);
    const raBefore = dsu.find(u);
    const rbBefore = dsu.find(v);
    const merged = dsu.union(u, v);

    if (!merged) {
      lastMergedPair = null;
      const reason =
        u === v
          ? `Self-loop union(${u}, ${v}) ignored`
          : `Redundant union(${u}, ${v}) ignored — already share root #${raBefore}`;
      setStatus(`${reason}. History stack unchanged (${dsu.getHistoryLength()} ops).`, 'muted');
    } else {
      const op = dsu.history[dsu.history.length - 1];
      lastMergedPair = { child: op.child, parent: op.parent };
      const rankNote = op.rankIncremented
        ? `equal rank ⇒ rank[#${op.parent}] incremented to ${dsu.rank[op.parent]}`
        : `higher rank kept at ${dsu.rank[op.parent]}`;
      setStatus(
        `union(${u}, ${v}): merged root #${rbBefore === op.child ? rbBefore : raBefore} → #${op.parent} (${rankNote}). Components: ${dsu.getComponentCount()}.`,
        'success',
      );
    }
    render();
  }

  function handleCheckConnected() {
    const u = Number(uSelect?.value ?? 0);
    const v = Number(vSelect?.value ?? 0);
    const ru = dsu.find(u);
    const rv = dsu.find(v);
    const isSame = ru === rv;
    setStatus(
      isSame
        ? `connected(${u}, ${v}) = true — both resolve to root leader #${ru} (size ${dsu.getComponentSize(u)}).`
        : `connected(${u}, ${v}) = false — #${u} → root #${ru}, #${v} → root #${rv}.`,
      isSame ? 'success' : 'info',
    );
  }

  function handleSnapshot() {
    const customLabel = cpLabelInput?.value ?? '';
    const cp = dsu.snapshot(customLabel);
    const saved = dsu.checkpointMeta[dsu.checkpointMeta.length - 1];
    if (cpLabelInput) cpLabelInput.value = '';
    setStatus(
      `Saved checkpoint ${saved.label} at history depth ${cp} (${saved.components} components, maxH ${saved.maxHeight}).`,
      'info',
    );
    render();
  }

  function handleRollback() {
    const topMeta = dsu.checkpointMeta[dsu.checkpointMeta.length - 1];
    const beforeOps = dsu.getHistoryLength();
    dsu.rollback();
    lastMergedPair = null;
    const reverted = beforeOps - dsu.getHistoryLength();
    const targetName = topMeta ? topMeta.label : 'initial state (depth 0)';
    setStatus(
      `Rolled back to ${targetName}: reverted ${reverted} union${reverted === 1 ? '' : 's'}, ${dsu.getComponentCount()} components active.`,
      'warn',
    );
    render();
  }

  function handleUndoStep() {
    const undone = dsu.undoStep();
    lastMergedPair = null;
    if (!undone) {
      setStatus('Undo stack is already empty.', 'muted');
      return;
    }
    setStatus(
      `Undid step #${undone.step} union(${undone.nodeA}, ${undone.nodeB}): detached #${undone.child} from #${undone.parent} (rank restored to ${undone.prevRank}).`,
      'warn',
    );
    render();
  }

  function handleReset() {
    dsu.reset();
    lastMergedPair = null;
    setStatus(`Reset forest to ${dsu.n} isolated singleton components.`, 'info');
    render();
  }

  function applyPreset(name) {
    dsu.reset();
    lastMergedPair = null;

    if (name === 'premiere') {
      dsu.union(0, 1);
      dsu.union(2, 3);
      dsu.snapshot('Before Backbone');
      dsu.union(0, 2);
      dsu.union(8, 9);
      dsu.snapshot('Regional Sync');
      dsu.union(4, 5);
      dsu.union(8, 10);
      setStatus(
        'Loaded "Premiere Watch Party" preset with 2 saved checkpoints and a rank-2 cinema cluster.',
        'info',
      );
    } else if (name === 'balanced-tree') {
      dsu.union(0, 1);
      dsu.union(2, 3);
      dsu.snapshot('Pairs (r=1)');
      dsu.union(0, 2);
      dsu.union(4, 5);
      dsu.union(6, 7);
      dsu.union(4, 6);
      dsu.snapshot('Quads (r=2)');
      dsu.union(0, 4);
      setStatus(
        'Loaded "Rank-3 Balanced Tree" preset: 8 nodes merged into height 3 = log₂(8).',
        'info',
      );
    } else if (name === 'equal-rank') {
      dsu.union(0, 1);
      dsu.union(2, 3);
      dsu.snapshot('Pre Equal-Rank Merge');
      dsu.union(1, 3);
      setStatus(
        'Loaded "Equal-Rank Merge" preset: roll back to see rank[0] drop from 2 back to 1.',
        'info',
      );
    }

    render();
  }

  document.getElementById('btn-union')?.addEventListener('click', handleUnion);
  document.getElementById('btn-connected')?.addEventListener('click', handleCheckConnected);
  document.getElementById('btn-snap')?.addEventListener('click', handleSnapshot);
  rollbackBtn?.addEventListener('click', handleRollback);
  undoStepBtn?.addEventListener('click', handleUndoStep);
  document.getElementById('btn-reset')?.addEventListener('click', handleReset);

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPreset(btn.getAttribute('data-preset'));
    });
  });

  populateNodeSelects();
  render();
}

if (typeof document !== 'undefined') {
  initVisualizer();
}
