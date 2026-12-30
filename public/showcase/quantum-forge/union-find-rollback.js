export class QuantumForgeRollbackDsu {
  constructor(n = 10) {
    if (!Number.isInteger(n) || n < 1) {
      throw new RangeError('DSU size must be a positive integer.');
    }
    this.n = n;
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array(n).fill(0);
    this.size = new Array(n).fill(1);
    this.components = n;
    this.history = [];
    this.checkpoints = [];
    this.checkpointRecords = [];
    this._nextCheckpointId = 1;
  }

  _assertNode(x) {
    if (!Number.isInteger(x) || x < 0 || x >= this.n) {
      throw new RangeError(`Node index ${x} is out of bounds [0, ${this.n - 1}].`);
    }
  }

  find(x) {
    this._assertNode(x);
    let cur = x;
    // Intentionally omit path compression to preserve exact rollback state and O(log n) worst-case depth.
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
    }
    return cur;
  }

  union(a, b) {
    this._assertNode(a);
    this._assertNode(b);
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
    this.history.push({
      child: rb,
      parent: ra,
      prevRank,
      prevSize,
      a,
      b,
    });

    this.parent[rb] = ra;
    this.size[ra] += this.size[rb];
    if (this.rank[ra] === this.rank[rb]) {
      this.rank[ra] += 1;
    }
    this.components -= 1;
    return true;
  }

  snapshot(label = '') {
    const cp = this.history.length;
    const id = this._nextCheckpointId++;
    const cleanLabel = typeof label === 'string' && label.trim()
      ? label.trim()
      : `Checkpoint ${String(id).padStart(2, '0')}`;
    this.checkpoints.push(cp);
    this.checkpointRecords.push({
      id,
      label: cleanLabel,
      historyLength: cp,
      components: this.components,
    });
    return cp;
  }

  rollback(checkpoint) {
    let target;
    if (checkpoint === undefined || checkpoint === null) {
      if (this.checkpoints.length === 0) {
        return this.components;
      }
      target = this.checkpoints.pop();
      this.checkpointRecords.pop();
    } else if (typeof checkpoint === 'number') {
      if (!Number.isInteger(checkpoint) || checkpoint < 0 || checkpoint > this.history.length) {
        throw new RangeError(
          `Checkpoint ${checkpoint} is out of bounds [0, ${this.history.length}].`
        );
      }
      target = checkpoint;
      while (this.checkpoints.length > 0 && this.checkpoints[this.checkpoints.length - 1] > target) {
        this.checkpoints.pop();
        this.checkpointRecords.pop();
      }
    } else {
      throw new TypeError('Checkpoint must be an integer history index, null, or undefined.');
    }

    while (this.history.length > target) {
      const op = this.history.pop();
      this.parent[op.child] = op.child;
      this.rank[op.parent] = op.prevRank;
      this.size[op.parent] = op.prevSize;
      this.components += 1;
    }
    return this.components;
  }

  getComponentCount() {
    return this.components;
  }

  getTreeDepth(x) {
    this._assertNode(x);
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
      const depth = this.getTreeDepth(i);
      if (depth > maxDepth) {
        maxDepth = depth;
      }
    }
    return maxDepth;
  }

  getParentChain(x) {
    this._assertNode(x);
    const chain = [x];
    let cur = x;
    while (this.parent[cur] !== cur) {
      cur = this.parent[cur];
      chain.push(cur);
    }
    return chain;
  }

  getCheckpoints() {
    return this.checkpointRecords.map((cp) => ({ ...cp }));
  }

  getComponents() {
    const groups = new Map();
    for (let i = 0; i < this.n; i++) {
      const root = this.find(i);
      if (!groups.has(root)) {
        groups.set(root, {
          root,
          rank: this.rank[root],
          size: this.size[root],
          members: [],
        });
      }
      groups.get(root).members.push(i);
    }
    return Array.from(groups.values()).sort((a, b) => a.root - b.root);
  }

  reset(n = this.n) {
    if (!Number.isInteger(n) || n < 1) {
      throw new RangeError('DSU size must be a positive integer.');
    }
    this.n = n;
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array(n).fill(0);
    this.size = new Array(n).fill(1);
    this.components = n;
    this.history = [];
    this.checkpoints = [];
    this.checkpointRecords = [];
    this._nextCheckpointId = 1;
    return this.components;
  }
}

if (typeof document !== 'undefined') {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const dsu = new QuantumForgeRollbackDsu(10);

  const sizeSelect = document.getElementById('register-size');
  const nodeUSelect = document.getElementById('node-u');
  const nodeVSelect = document.getElementById('node-v');
  const findNodeSelect = document.getElementById('find-node');
  const checkpointLabelInput = document.getElementById('checkpoint-label');

  const unionBtn = document.getElementById('union-btn');
  const findBtn = document.getElementById('find-btn');
  const snapshotBtn = document.getElementById('snapshot-btn');
  const rollbackBtn = document.getElementById('rollback-btn');
  const resetBtn = document.getElementById('reset-btn');

  const componentCountEl = document.getElementById('component-count');
  const maxDepthEl = document.getElementById('max-depth');
  const historyCountEl = document.getElementById('history-count');
  const checkpointCountEl = document.getElementById('checkpoint-count');
  const statusBannerEl = document.getElementById('status-banner');
  const forestEl = document.getElementById('forest-visualizer');
  const checkpointStackEl = document.getElementById('checkpoint-stack');
  const parentTableBodyEl = document.getElementById('parent-table-body');
  const historyListEl = document.getElementById('history-list');

  let tracedChain = [];
  let lastMergedEdge = null;

  const setStatus = (message, tone = 'info') => {
    statusBannerEl.textContent = message;
    statusBannerEl.dataset.tone = tone;
  };

  const makeSvg = (tag, attrs = {}) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) {
      el.setAttribute(key, String(value));
    }
    return el;
  };

  const populateSelectors = () => {
    const prevU = Number(nodeUSelect.value);
    const prevV = Number(nodeVSelect.value);
    const prevF = Number(findNodeSelect.value);

    const buildOptions = () =>
      Array.from({ length: dsu.n }, (_, i) => {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `q${i} (node ${i})`;
        return opt;
      });

    nodeUSelect.replaceChildren(...buildOptions());
    nodeVSelect.replaceChildren(...buildOptions());
    findNodeSelect.replaceChildren(...buildOptions());

    nodeUSelect.value = String(Number.isInteger(prevU) && prevU < dsu.n ? prevU : 0);
    nodeVSelect.value = String(Number.isInteger(prevV) && prevV < dsu.n ? prevV : Math.min(1, dsu.n - 1));
    findNodeSelect.value = String(Number.isInteger(prevF) && prevF < dsu.n ? prevF : 0);
  };

  const computeForestLayout = () => {
    const childrenMap = Array.from({ length: dsu.n }, () => []);
    const roots = [];
    for (let i = 0; i < dsu.n; i++) {
      if (dsu.parent[i] === i) {
        roots.push(i);
      } else {
        childrenMap[dsu.parent[i]].push(i);
      }
    }
    roots.sort((a, b) => a - b);
    for (const list of childrenMap) {
      list.sort((a, b) => a - b);
    }

    const nodeSpacingX = 78;
    const componentGapX = 22;
    const levelGapY = 98;
    const topPad = 56;
    const sidePad = 52;
    const bottomPad = 56;

    const coords = new Map();
    const edges = [];
    let cursorX = sidePad;
    let maxDepth = 0;
    let maxX = sidePad;

    const place = (node, depth, localState) => {
      maxDepth = Math.max(maxDepth, depth);
      const kids = childrenMap[node];
      if (kids.length === 0) {
        const x = localState.x;
        localState.x += nodeSpacingX;
        maxX = Math.max(maxX, x);
        coords.set(node, { x, y: topPad + depth * levelGapY, depth });
        return x;
      }
      const kidXs = kids.map((child) => {
        edges.push({ child, parent: node });
        return place(child, depth + 1, localState);
      });
      const x = (kidXs[0] + kidXs[kidXs.length - 1]) / 2;
      maxX = Math.max(maxX, x);
      coords.set(node, { x, y: topPad + depth * levelGapY, depth });
      return x;
    };

    for (const root of roots) {
      const localState = { x: cursorX };
      place(root, 0, localState);
      cursorX = localState.x + componentGapX;
    }

    const width = Math.max(520, maxX + sidePad);
    const height = Math.max(196, topPad + maxDepth * levelGapY + bottomPad);
    return { coords, edges, width, height, roots };
  };

  const renderForest = () => {
    const { coords, edges, width, height } = computeForestLayout();
    const tracedNodes = new Set(tracedChain);
    const tracedEdges = new Set();
    for (let i = 0; i < tracedChain.length - 1; i++) {
      tracedEdges.add(`${tracedChain[i]}->${tracedChain[i + 1]}`);
    }

    const radius = 23;
    const svg = makeSvg('svg', {
      viewBox: `0 0 ${width} ${height}`,
      width,
      height,
      class: 'forest-svg',
      role: 'img',
      'aria-label': `Disjoint set forest with ${dsu.getComponentCount()} connected components`,
    });

    const defs = makeSvg('defs');
    const makeArrow = (id, className) => {
      const marker = makeSvg('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '8.5',
        refY: '5',
        markerWidth: '6.5',
        markerHeight: '6.5',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(makeSvg('path', { d: 'M 0 1.2 L 9 5 L 0 8.8 z', class: className }));
      return marker;
    };
    defs.appendChild(makeArrow('arrow-default', 'pointer-head'));
    defs.appendChild(makeArrow('arrow-traced', 'pointer-head is-traced'));
    defs.appendChild(makeArrow('arrow-merged', 'pointer-head is-merged'));
    svg.appendChild(defs);

    const edgeLayer = makeSvg('g', { class: 'edge-layer' });
    for (const edge of edges) {
      const from = coords.get(edge.child);
      const to = coords.get(edge.parent);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const x1 = from.x + (dx / dist) * (radius + 2);
      const y1 = from.y + (dy / dist) * (radius + 2);
      const x2 = to.x - (dx / dist) * (radius + 6);
      const y2 = to.y - (dy / dist) * (radius + 6);

      const edgeKey = `${edge.child}->${edge.parent}`;
      const isTraced = tracedEdges.has(edgeKey);
      const isMerged = lastMergedEdge && lastMergedEdge.child === edge.child && lastMergedEdge.parent === edge.parent;

      const lineClasses = ['pointer-line'];
      let markerId = 'arrow-default';
      if (isMerged) {
        lineClasses.push('is-merged');
        markerId = 'arrow-merged';
      } else if (isTraced) {
        lineClasses.push('is-traced');
        markerId = 'arrow-traced';
      }

      edgeLayer.appendChild(
        makeSvg('line', {
          x1: x1.toFixed(1),
          y1: y1.toFixed(1),
          x2: x2.toFixed(1),
          y2: y2.toFixed(1),
          class: lineClasses.join(' '),
          'marker-end': `url(#${markerId})`,
        })
      );
    }
    svg.appendChild(edgeLayer);

    const nodeLayer = makeSvg('g', { class: 'node-layer' });
    for (let i = 0; i < dsu.n; i++) {
      const pos = coords.get(i);
      const isRoot = dsu.parent[i] === i;
      const isTraced = tracedNodes.has(i);
      const isMerged = lastMergedEdge && (lastMergedEdge.child === i || lastMergedEdge.parent === i);

      const classes = ['tree-node'];
      if (isRoot) classes.push('is-root');
      if (isTraced) classes.push('is-traced');
      if (isMerged) classes.push('is-merged');

      const group = makeSvg('g', {
        class: classes.join(' '),
        transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `Qubit q${i}, parent ${dsu.parent[i]}, rank ${dsu.rank[i]}, size ${dsu.size[i]}${isRoot ? ', root leader' : ''}`,
      });

      const handleSelect = () => {
        findNodeSelect.value = String(i);
        tracedChain = dsu.getParentChain(i);
        lastMergedEdge = null;
        const root = tracedChain[tracedChain.length - 1];
        setStatus(
          `find(${i}) → root q${root} via chain [${tracedChain.map((n) => `q${n}`).join(' → ')}] (${tracedChain.length - 1} hop${tracedChain.length - 1 === 1 ? '' : 's'}).`,
          'info'
        );
        render();
      };
      group.addEventListener('click', handleSelect);
      group.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleSelect();
        }
      });

      if (isRoot) {
        group.appendChild(makeSvg('circle', { r: radius + 6, class: 'node-halo' }));
        const badgeText = makeSvg('text', { y: -(radius + 13), class: 'root-tag' });
        badgeText.textContent = 'ROOT';
        group.appendChild(badgeText);
      }

      group.appendChild(makeSvg('circle', { r: radius, class: 'node-circle' }));

      const label = makeSvg('text', { y: 4, class: 'node-label' });
      label.textContent = `q${i}`;
      group.appendChild(label);

      const meta = makeSvg('text', { y: radius + 16, class: 'node-meta' });
      meta.textContent = isRoot ? `r:${dsu.rank[i]} · s:${dsu.size[i]}` : `p:q${dsu.parent[i]} · r:${dsu.rank[i]}`;
      group.appendChild(meta);

      nodeLayer.appendChild(group);
    }
    svg.appendChild(nodeLayer);

    forestEl.replaceChildren(svg);
  };

  const renderCheckpoints = () => {
    const records = dsu.getCheckpoints().reverse();
    if (records.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = 'No checkpoints saved yet. Create a snapshot before speculative unions.';
      checkpointStackEl.replaceChildren(empty);
      return;
    }

    const cards = records.map((cp, idx) => {
      const card = document.createElement('article');
      card.className = idx === 0 ? 'checkpoint-card is-top' : 'checkpoint-card';

      const header = document.createElement('div');
      header.className = 'checkpoint-head';

      const idTag = document.createElement('span');
      idTag.className = 'checkpoint-id';
      idTag.textContent = `CP-${String(cp.id).padStart(2, '0')}`;

      const topTag = document.createElement('span');
      const deltaOps = dsu.history.length - cp.historyLength;
      topTag.className = 'checkpoint-delta';
      topTag.textContent = deltaOps === 0 ? 'Current' : `+${deltaOps} op${deltaOps === 1 ? '' : 's'}`;

      header.append(idTag, topTag);

      const title = document.createElement('p');
      title.className = 'checkpoint-title';
      title.textContent = cp.label;

      const meta = document.createElement('p');
      meta.className = 'checkpoint-meta';
      meta.textContent = `history@${cp.historyLength} · ${cp.components} component${cp.components === 1 ? '' : 's'}`;

      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'btn btn-secondary btn-xs';
      restoreBtn.textContent = 'Rollback Here';
      restoreBtn.addEventListener('click', () => {
        const beforeOps = dsu.history.length;
        const remaining = dsu.rollback(cp.historyLength);
        const undone = beforeOps - dsu.history.length;
        tracedChain = [];
        lastMergedEdge = null;
        setStatus(
          `Rolled back to ${cp.label} (history@${cp.historyLength}): reverted ${undone} union${undone === 1 ? '' : 's'}, ${remaining} components active.`,
          'warn'
        );
        render();
      });

      card.append(header, title, meta, restoreBtn);
      return card;
    });

    checkpointStackEl.replaceChildren(...cards);
  };

  const renderParentTable = () => {
    const tracedSet = new Set(tracedChain);
    const rows = Array.from({ length: dsu.n }, (_, i) => {
      const tr = document.createElement('tr');
      const isRoot = dsu.parent[i] === i;
      if (isRoot) tr.classList.add('row-root');
      if (tracedSet.has(i)) tr.classList.add('row-traced');

      const root = dsu.find(i);
      const values = [
        `q${i}`,
        isRoot ? `q${i} (self)` : `q${dsu.parent[i]}`,
        String(dsu.rank[i]),
        String(dsu.size[i]),
        `q${root}`,
      ];
      for (const value of values) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.appendChild(td);
      }
      return tr;
    });
    parentTableBodyEl.replaceChildren(...rows);
  };

  const renderHistory = () => {
    if (dsu.history.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty-state';
      empty.textContent = 'Undo stack is empty — no effective unions recorded.';
      historyListEl.replaceChildren(empty);
      return;
    }

    const items = [...dsu.history].reverse().map((op, reverseIdx) => {
      const opIndex = dsu.history.length - reverseIdx;
      const li = document.createElement('li');
      li.className = 'history-item';

      const main = document.createElement('span');
      main.className = 'history-op';
      main.textContent = `#${opIndex} union(q${op.a}, q${op.b}) → q${op.child} ⟶ q${op.parent}`;

      const prev = document.createElement('span');
      prev.className = 'history-prev';
      prev.textContent = `prevRank=${op.prevRank}, prevSize=${op.prevSize}`;

      li.append(main, prev);
      return li;
    });
    historyListEl.replaceChildren(...items);
  };

  const render = () => {
    const rankBound = Math.max(0, Math.floor(Math.log2(dsu.n)));
    componentCountEl.textContent = String(dsu.getComponentCount());
    maxDepthEl.textContent = `${dsu.getMaxDepth()} / ${rankBound}`;
    historyCountEl.textContent = String(dsu.history.length);
    checkpointCountEl.textContent = String(dsu.checkpointRecords.length);
    rollbackBtn.disabled = dsu.checkpointRecords.length === 0;

    renderForest();
    renderCheckpoints();
    renderParentTable();
    renderHistory();
  };

  unionBtn.addEventListener('click', () => {
    const u = Number(nodeUSelect.value);
    const v = Number(nodeVSelect.value);
    const merged = dsu.union(u, v);
    tracedChain = [];
    if (!merged) {
      lastMergedEdge = null;
      const root = dsu.find(u);
      const kind = u === v ? 'Self-loop' : 'Redundant union';
      setStatus(
        `${kind}: union(q${u}, q${v}) is a no-op (both already in root q${root}). Undo stack unchanged.`,
        'info'
      );
    } else {
      const latest = dsu.history[dsu.history.length - 1];
      lastMergedEdge = { child: latest.child, parent: latest.parent };
      setStatus(
        `Merged q${u} & q${v}: attached root q${latest.child} → q${latest.parent} (rank ${dsu.rank[latest.parent]}, size ${dsu.size[latest.parent]}).`,
        'success'
      );
    }
    render();
  });

  findBtn.addEventListener('click', () => {
    const x = Number(findNodeSelect.value);
    tracedChain = dsu.getParentChain(x);
    lastMergedEdge = null;
    const root = tracedChain[tracedChain.length - 1];
    const hops = tracedChain.length - 1;
    setStatus(
      `find(q${x}) → root leader q${root} via [${tracedChain.map((n) => `q${n}`).join(' → ')}] (${hops} hop${hops === 1 ? '' : 's'}, no path compression).`,
      'info'
    );
    render();
  });

  snapshotBtn.addEventListener('click', () => {
    const label = checkpointLabelInput.value;
    const cp = dsu.snapshot(label);
    const saved = dsu.checkpointRecords[dsu.checkpointRecords.length - 1];
    checkpointLabelInput.value = '';
    setStatus(
      `Saved ${saved.label} at history@${cp} (${dsu.getComponentCount()} components).`,
      'accent'
    );
    render();
  });

  rollbackBtn.addEventListener('click', () => {
    const latest = dsu.checkpointRecords[dsu.checkpointRecords.length - 1];
    if (!latest) return;
    const beforeOps = dsu.history.length;
    const remaining = dsu.rollback();
    const undone = beforeOps - dsu.history.length;
    tracedChain = [];
    lastMergedEdge = null;
    setStatus(
      `Popped ${latest.label}: reverted ${undone} union${undone === 1 ? '' : 's'}, restored ${remaining} components.`,
      'warn'
    );
    render();
  });

  const handleReset = (newSize = dsu.n, message) => {
    dsu.reset(newSize);
    tracedChain = [];
    lastMergedEdge = null;
    populateSelectors();
    setStatus(message ?? `Reset register to ${dsu.n} isolated qubit components.`, 'info');
    render();
  };

  resetBtn.addEventListener('click', () => handleReset(dsu.n));
  sizeSelect.addEventListener('change', () => {
    const nextSize = Number(sizeSelect.value);
    handleReset(nextSize, `Initialized ${nextSize} isolated qubit components (rank bound ⌊log₂ ${nextSize}⌋ = ${Math.floor(Math.log2(nextSize))}).`);
  });

  populateSelectors();
  setStatus(
    `Initialized ${dsu.n} isolated qubit components. Union-by-rank keeps height ≤ ⌊log₂ ${dsu.n}⌋ = ${Math.floor(Math.log2(dsu.n))}.`,
    'info'
  );
  render();
}
