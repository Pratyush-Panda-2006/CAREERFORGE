/**
 * YIELD MATRIX // Disjoint Set Union (Union-Find) with Union-by-Rank & Rollback Snapshots
 * Isolated showcase module — zero path compression to preserve O(log n) height & exact undo.
 */

const DEFAULT_POOL_LABELS = [
  'ETH-USDC',
  'WBTC-ETH',
  'ARB-USDC',
  'SOL-USDC',
  'AVAX-USDT',
  'DAI-FRAX',
  'OP-ETH',
  'LINK-ETH',
  'AAVE-ETH',
  'UNI-USDC',
  'POL-USDT',
  'stETH-ETH',
];

export class DefiYieldMatrixRollbackDsu {
  /**
   * @param {number} [n=12] Number of disjoint elements indexed [0, n - 1].
   */
  constructor(n = 12) {
    if (!Number.isInteger(n) || n < 0) {
      throw new RangeError(`DSU size must be a non-negative integer, received ${n}.`);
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

  _assertIndex(x) {
    if (!Number.isInteger(x) || x < 0 || x >= this.n) {
      throw new RangeError(`Node index ${x} is out of bounds [0, ${this.n - 1}].`);
    }
  }

  /**
   * Iterative root lookup WITHOUT path compression so rollbacks remain exact.
   * Time complexity: O(log n) guaranteed by union-by-rank.
   * @param {number} x
   * @returns {number}
   */
  find(x) {
    this._assertIndex(x);
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
    }
    return cur;
  }

  /**
   * Returns the parent-pointer chain from node x up to its component root without mutating state.
   * @param {number} x
   * @returns {number[]}
   */
  getPathToRoot(x) {
    this._assertIndex(x);
    const path = [x];
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
      path.push(cur);
    }
    return path;
  }

  /**
   * Merges the components containing a and b using union-by-rank while tracking component size.
   * Self-loops and already-connected nodes are idempotent no-ops returning false.
   * @param {number} a
   * @param {number} b
   * @returns {boolean} True if two distinct components were merged.
   */
  union(a, b) {
    this._assertIndex(a);
    this._assertIndex(b);
    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) {
      return false;
    }

    if (this.rank[ra] < this.rank[rb]) {
      const tmp = ra;
      ra = rb;
      rb = tmp;
    }

    const prevRank = this.rank[ra];
    const prevSize = this.size[ra];
    const prevComponents = this.components;

    this.parent[rb] = ra;
    this.size[ra] += this.size[rb];
    if (this.rank[ra] === this.rank[rb]) {
      this.rank[ra] += 1;
    }
    this.components -= 1;

    this.history.push({
      child: rb,
      parent: ra,
      prevRank,
      nextRank: this.rank[ra],
      prevSize,
      prevComponents,
      a,
      b,
    });
    return true;
  }

  /**
   * Checks whether nodes a and b belong to the same connected component.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  connected(a, b) {
    return this.find(a) === this.find(b);
  }

  /**
   * Returns the size of the connected component containing x.
   * @param {number} x
   * @returns {number}
   */
  getSize(x) {
    return this.size[this.find(x)];
  }

  /**
   * Returns the rank of the root leader of x's component.
   * @param {number} x
   * @returns {number}
   */
  getRank(x) {
    return this.rank[this.find(x)];
  }

  /**
   * Records a rollback checkpoint at the current history depth.
   * @param {string} [label='']
   * @returns {number} History length representing this checkpoint.
   */
  snapshot(label = '') {
    const cp = this.history.length;
    const id = this.nextCheckpointId++;
    const normalizedLabel = typeof label === 'string' && label.trim()
      ? label.trim()
      : `CP-${String(id).padStart(2, '0')}`;
    this.checkpoints.push(cp);
    this.checkpointMeta.push({
      id,
      label: normalizedLabel,
      historyLength: cp,
      components: this.components,
    });
    return cp;
  }

  /**
   * Reverts state to the supplied checkpoint (or pops the latest checkpoint if omitted).
   * Each undone merge restores parent, rank, size, and component count in O(1) time.
   * @param {number} [checkpoint]
   * @returns {number} Component count after rollback.
   */
  rollback(checkpoint) {
    let target;
    if (checkpoint === undefined || checkpoint === null) {
      this.checkpointMeta.pop();
      target = this.checkpoints.pop() ?? 0;
    } else {
      if (typeof checkpoint !== 'number' || !Number.isInteger(checkpoint)) {
        throw new TypeError(`Checkpoint must be an integer, received ${checkpoint}.`);
      }
      if (checkpoint < 0 || checkpoint > this.history.length) {
        throw new RangeError(
          `Checkpoint ${checkpoint} is out of range [0, ${this.history.length}].`,
        );
      }
      target = checkpoint;
    }

    while (this.history.length > target) {
      const op = this.history.pop();
      this.parent[op.child] = op.child;
      this.rank[op.parent] = op.prevRank;
      this.size[op.parent] = op.prevSize;
      this.components = op.prevComponents;
    }

    // Prune any future checkpoints invalidated by rolling back past them.
    while (this.checkpoints.length > 0 && this.checkpoints[this.checkpoints.length - 1] > target) {
      this.checkpoints.pop();
      this.checkpointMeta.pop();
    }

    return this.components;
  }

  /**
   * Returns the current number of disjoint connected components.
   * @returns {number}
   */
  getComponentCount() {
    return this.components;
  }

  /**
   * Returns connected components grouped as arrays of node indices ordered by root index.
   * @returns {number[][]}
   */
  getComponents() {
    const groups = new Map();
    for (let i = 0; i < this.n; i++) {
      const root = this.find(i);
      if (!groups.has(root)) {
        groups.set(root, []);
      }
      groups.get(root).push(i);
    }
    return Array.from(groups.values());
  }

  /**
   * Resets the forest back to n isolated singleton components and clears all history.
   * @returns {number}
   */
  reset() {
    for (let i = 0; i < this.n; i++) {
      this.parent[i] = i;
      this.rank[i] = 0;
      this.size[i] = 1;
    }
    this.components = this.n;
    this.history = [];
    this.checkpoints = [];
    this.checkpointMeta = [];
    this.nextCheckpointId = 1;
    return this.components;
  }
}

function getPoolLabel(index) {
  return DEFAULT_POOL_LABELS[index] ?? `POOL-${index}`;
}

function computeMaxTreeDepth(dsu) {
  let maxDepth = 0;
  for (let i = 0; i < dsu.n; i++) {
    const depth = dsu.getPathToRoot(i).length - 1;
    if (depth > maxDepth) maxDepth = depth;
  }
  return maxDepth;
}

if (typeof document !== 'undefined') {
  const initUi = () => {
    const dsu = new DefiYieldMatrixRollbackDsu(DEFAULT_POOL_LABELS.length);
    const nodeUEl = document.getElementById('node-u');
    const nodeVEl = document.getElementById('node-v');
    const nodeFindEl = document.getElementById('node-find');
    const labelInputEl = document.getElementById('checkpoint-label');
    const compCountEl = document.getElementById('comp-count');
    const opCountEl = document.getElementById('op-count');
    const cpCountEl = document.getElementById('cp-count');
    const maxDepthEl = document.getElementById('max-depth');
    const statusEl = document.getElementById('status-banner');
    const forestEl = document.getElementById('forest-view');
    const checkpointStackEl = document.getElementById('checkpoint-stack');
    const parentTableBodyEl = document.getElementById('parent-table-body');
    const historyLogEl = document.getElementById('history-log');
    const unionBtn = document.getElementById('btn-union');
    const findBtn = document.getElementById('btn-find');
    const snapBtn = document.getElementById('btn-snap');
    const rollbackBtn = document.getElementById('btn-rollback');
    const resetBtn = document.getElementById('btn-reset');

    if (!forestEl || !compCountEl) return;

    let tracedPath = new Set();
    let tracedRoot = null;
    let lastMergedChild = null;

    function setStatus(message, tone = 'info') {
      if (!statusEl) return;
      statusEl.textContent = message;
      statusEl.dataset.tone = tone;
    }

    function populateSelect(selectEl, defaultIdx) {
      if (!selectEl) return;
      const options = Array.from({ length: dsu.n }, (_, i) => {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `#${i} · ${getPoolLabel(i)}`;
        if (i === defaultIdx) opt.selected = true;
        return opt;
      });
      selectEl.replaceChildren(...options);
    }

    function buildChildrenMap() {
      const children = Array.from({ length: dsu.n }, () => []);
      const roots = [];
      for (let i = 0; i < dsu.n; i++) {
        if (dsu.parent[i] === i) {
          roots.push(i);
        } else {
          children[dsu.parent[i]].push(i);
        }
      }
      return { children, roots };
    }

    function createTreeNodeElement(nodeIdx, childrenMap, isRoot) {
      const item = document.createElement('li');
      item.className = isRoot ? 'tree-branch is-root-branch' : 'tree-branch';

      const card = document.createElement('div');
      card.className = 'tree-node';
      if (isRoot) card.classList.add('is-leader');
      if (tracedPath.has(nodeIdx)) card.classList.add('is-traced');
      if (tracedRoot === nodeIdx) card.classList.add('is-traced-root');
      if (lastMergedChild === nodeIdx) card.classList.add('is-recently-linked');

      const topRow = document.createElement('div');
      topRow.className = 'tree-node-top';

      const idChip = document.createElement('span');
      idChip.className = 'node-id';
      idChip.textContent = `#${nodeIdx}`;
      topRow.appendChild(idChip);

      if (isRoot) {
        const leaderBadge = document.createElement('span');
        leaderBadge.className = 'leader-badge';
        leaderBadge.textContent = 'LEADER';
        topRow.appendChild(leaderBadge);
      } else {
        const pointerPill = document.createElement('span');
        pointerPill.className = 'pointer-pill';
        pointerPill.textContent = `↑ P${dsu.parent[nodeIdx]}`;
        pointerPill.title = `parent[${nodeIdx}] = ${dsu.parent[nodeIdx]}`;
        topRow.appendChild(pointerPill);
      }

      const poolName = document.createElement('div');
      poolName.className = 'node-label';
      poolName.textContent = getPoolLabel(nodeIdx);

      const metaRow = document.createElement('div');
      metaRow.className = 'node-meta';
      metaRow.textContent = `rank ${dsu.rank[nodeIdx]} · size ${dsu.size[nodeIdx]}`;

      card.append(topRow, poolName, metaRow);
      item.appendChild(card);

      const kids = childrenMap[nodeIdx];
      if (kids.length > 0) {
        const childList = document.createElement('ul');
        childList.className = 'tree-children';
        for (const childIdx of kids) {
          childList.appendChild(createTreeNodeElement(childIdx, childrenMap, false));
        }
        item.appendChild(childList);
      }

      return item;
    }

    function renderForest() {
      const { children, roots } = buildChildrenMap();
      const clusters = roots.map((rootIdx) => {
        const cluster = document.createElement('article');
        cluster.className = dsu.size[rootIdx] > 1 ? 'tree-cluster is-merged' : 'tree-cluster';
        if (tracedRoot === rootIdx) cluster.classList.add('is-traced-cluster');

        const clusterHead = document.createElement('div');
        clusterHead.className = 'cluster-head';

        const title = document.createElement('span');
        title.className = 'cluster-title';
        title.textContent = `Root #${rootIdx} (${getPoolLabel(rootIdx)})`;

        const stats = document.createElement('span');
        stats.className = 'cluster-stats';
        stats.textContent = `size ${dsu.size[rootIdx]} · rank ${dsu.rank[rootIdx]}`;

        clusterHead.append(title, stats);

        const rootList = document.createElement('ul');
        rootList.className = 'tree-root-list';
        rootList.appendChild(createTreeNodeElement(rootIdx, children, true));

        cluster.append(clusterHead, rootList);
        return cluster;
      });
      forestEl.replaceChildren(...clusters);
    }

    function renderCheckpoints() {
      if (!checkpointStackEl) return;
      if (dsu.checkpointMeta.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No checkpoints saved yet. Capture a snapshot before testing merges.';
        checkpointStackEl.replaceChildren(empty);
        return;
      }

      const cards = [];
      for (let i = dsu.checkpointMeta.length - 1; i >= 0; i--) {
        const meta = dsu.checkpointMeta[i];
        const isTop = i === dsu.checkpointMeta.length - 1;
        const delta = dsu.history.length - meta.historyLength;

        const card = document.createElement('div');
        card.className = isTop ? 'checkpoint-card is-top' : 'checkpoint-card';

        const head = document.createElement('div');
        head.className = 'checkpoint-head';

        const name = document.createElement('strong');
        name.className = 'checkpoint-label';
        name.textContent = meta.label;

        const tag = document.createElement('span');
        tag.className = 'checkpoint-tag';
        tag.textContent = isTop ? 'TOP · LIFO' : `FRAME ${i + 1}`;

        head.append(name, tag);

        const details = document.createElement('div');
        details.className = 'checkpoint-meta';

        const opChip = document.createElement('span');
        opChip.textContent = `op #${meta.historyLength}`;

        const compChip = document.createElement('span');
        compChip.textContent = `${meta.components} comp`;

        const deltaChip = document.createElement('span');
        deltaChip.className = delta > 0 ? 'checkpoint-delta is-dirty' : 'checkpoint-delta';
        deltaChip.textContent = delta > 0 ? `+${delta} merge${delta === 1 ? '' : 's'} ahead` : 'at HEAD';

        details.append(opChip, compChip, deltaChip);

        const actionBtn = document.createElement('button');
        actionBtn.type = 'button';
        actionBtn.className = 'btn btn-card-rollback';
        actionBtn.textContent = delta > 0 ? `Rollback (−${delta})` : 'Restore Point';
        actionBtn.addEventListener('click', () => {
          const undone = dsu.history.length - meta.historyLength;
          dsu.rollback(meta.historyLength);
          tracedPath = new Set();
          tracedRoot = null;
          lastMergedChild = null;
          setStatus(
            `Rolled back ${undone} merge${undone === 1 ? '' : 's'} to ${meta.label} (op #${meta.historyLength}). Components: ${dsu.getComponentCount()}.`,
            'warn',
          );
          render();
        });

        card.append(head, details, actionBtn);
        cards.push(card);
      }

      checkpointStackEl.replaceChildren(...cards);
    }

    function renderParentTable() {
      if (!parentTableBodyEl) return;
      const rows = Array.from({ length: dsu.n }, (_, i) => {
        const root = dsu.find(i);
        const isLeader = root === i;
        const tr = document.createElement('tr');
        if (isLeader) tr.classList.add('is-leader-row');
        if (tracedPath.has(i)) tr.classList.add('is-traced-row');

        const tdNode = document.createElement('td');
        tdNode.textContent = `#${i} ${getPoolLabel(i)}`;

        const tdParent = document.createElement('td');
        tdParent.textContent = isLeader ? `${i} (self)` : `${dsu.parent[i]} ↑`;

        const tdRank = document.createElement('td');
        tdRank.textContent = String(dsu.rank[i]);

        const tdSize = document.createElement('td');
        tdSize.textContent = String(dsu.size[i]);

        const tdRoot = document.createElement('td');
        tdRoot.textContent = `#${root}`;

        tr.append(tdNode, tdParent, tdRank, tdSize, tdRoot);
        return tr;
      });
      parentTableBodyEl.replaceChildren(...rows);
    }

    function renderHistoryLog() {
      if (!historyLogEl) return;
      if (dsu.history.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Undo stack is empty. Every successful union pushes one O(1) revert record.';
        historyLogEl.replaceChildren(empty);
        return;
      }

      const items = [];
      for (let i = dsu.history.length - 1; i >= 0; i--) {
        const op = dsu.history[i];
        const row = document.createElement('div');
        row.className = 'history-item';

        const seq = document.createElement('span');
        seq.className = 'history-seq';
        seq.textContent = `#${i + 1}`;

        const desc = document.createElement('span');
        desc.className = 'history-desc';
        const rankNote = op.nextRank !== op.prevRank ? ` · rank ${op.prevRank}→${op.nextRank}` : '';
        desc.textContent = `union(${op.a}, ${op.b}) → child #${op.child} linked under leader #${op.parent}${rankNote}`;

        row.append(seq, desc);
        items.push(row);
      }
      historyLogEl.replaceChildren(...items);
    }

    function render() {
      compCountEl.textContent = String(dsu.getComponentCount());
      if (opCountEl) opCountEl.textContent = String(dsu.history.length);
      if (cpCountEl) cpCountEl.textContent = String(dsu.checkpoints.length);
      if (maxDepthEl) maxDepthEl.textContent = String(computeMaxTreeDepth(dsu));
      if (rollbackBtn) rollbackBtn.disabled = dsu.checkpoints.length === 0;

      renderForest();
      renderCheckpoints();
      renderParentTable();
      renderHistoryLog();
    }

    populateSelect(nodeUEl, 0);
    populateSelect(nodeVEl, 1);
    populateSelect(nodeFindEl, 0);

    unionBtn?.addEventListener('click', () => {
      const a = Number(nodeUEl?.value ?? 0);
      const b = Number(nodeVEl?.value ?? 0);
      const merged = dsu.union(a, b);
      tracedPath = new Set();
      tracedRoot = null;
      if (merged) {
        const op = dsu.history[dsu.history.length - 1];
        lastMergedChild = op.child;
        setStatus(
          `Merged ${getPoolLabel(a)} (#${a}) with ${getPoolLabel(b)} (#${b}). Leader #${op.parent} now owns ${dsu.size[op.parent]} pools (rank ${dsu.rank[op.parent]}).`,
          'success',
        );
      } else {
        lastMergedChild = null;
        const root = dsu.find(a);
        const reason = a === b ? 'Self-loop ignored' : 'Already connected';
        setStatus(
          `${reason}: #${a} and #${b} share root leader #${root}. Undo stack unchanged.`,
          'neutral',
        );
      }
      render();
    });

    findBtn?.addEventListener('click', () => {
      const x = Number(nodeFindEl?.value ?? 0);
      const path = dsu.getPathToRoot(x);
      tracedPath = new Set(path);
      tracedRoot = path[path.length - 1];
      lastMergedChild = null;
      const hops = path.length - 1;
      setStatus(
        `find(${x}) path: ${path.map((id) => `#${id}`).join(' → ')} (${hops} hop${hops === 1 ? '' : 's'}, no path compression).`,
        'info',
      );
      render();
    });

    snapBtn?.addEventListener('click', () => {
      const label = labelInputEl?.value ?? '';
      const cp = dsu.snapshot(label);
      const meta = dsu.checkpointMeta[dsu.checkpointMeta.length - 1];
      if (labelInputEl) labelInputEl.value = '';
      setStatus(
        `Saved checkpoint ${meta.label} at op #${cp} (${meta.components} components).`,
        'info',
      );
      render();
    });

    rollbackBtn?.addEventListener('click', () => {
      if (dsu.checkpoints.length === 0) {
        setStatus('No checkpoints on the stack to roll back.', 'neutral');
        return;
      }
      const prevLen = dsu.history.length;
      const meta = dsu.checkpointMeta[dsu.checkpointMeta.length - 1];
      dsu.rollback();
      const undone = prevLen - dsu.history.length;
      tracedPath = new Set();
      tracedRoot = null;
      lastMergedChild = null;
      setStatus(
        `Popped ${meta.label} (op #${meta.historyLength}) and reverted ${undone} merge${undone === 1 ? '' : 's'}. Components: ${dsu.getComponentCount()}.`,
        'warn',
      );
      render();
    });

    resetBtn?.addEventListener('click', () => {
      dsu.reset();
      tracedPath = new Set();
      tracedRoot = null;
      lastMergedChild = null;
      setStatus(`Reset forest to ${dsu.getComponentCount()} isolated liquidity pool components.`, 'neutral');
      render();
    });

    render();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUi);
  } else {
    initUi();
  }
}
