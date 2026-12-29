export class AgritechPrecisionFarmingRollbackDsu {
    constructor(size = 8, labels = []) {
        if (!Number.isInteger(size) || size < 1) {
            throw new RangeError('DSU size must be a positive integer.');
        }
        this.n = size;
        this.labels = Array.from({ length: size }, (_, i) => labels[i] || `Plot ${i}`);
        this.parent = Array.from({ length: size }, (_, i) => i);
        this.sizeArr = Array.from({ length: size }, () => 1);
        this.components = size;
        this.history = [];
        this.checkpoints = [];
        this.nextCheckpointId = 1;
    }

    _assertIndex(x) {
        if (!Number.isInteger(x) || x < 0 || x >= this.n) {
            throw new RangeError(`Node index ${x} is out of bounds [0, ${this.n - 1}].`);
        }
    }

    find(x) {
        this._assertIndex(x);
        let curr = x;
        while (this.parent[curr] !== curr) {
            curr = this.parent[curr];
        }
        return curr;
    }

    union(a, b) {
        this._assertIndex(a);
        this._assertIndex(b);
        let ra = this.find(a);
        let rb = this.find(b);

        if (ra === rb) {
            return {
                merged: false,
                a,
                b,
                root: ra,
                child: null,
                components: this.components
            };
        }

        if (this.sizeArr[ra] < this.sizeArr[rb]) {
            const tmp = ra;
            ra = rb;
            rb = tmp;
        }

        this.history.push({
            child: rb,
            prevParent: this.parent[rb],
            root: ra,
            prevRootSize: this.sizeArr[ra],
            prevComponents: this.components,
            a,
            b
        });

        this.parent[rb] = ra;
        this.sizeArr[ra] += this.sizeArr[rb];
        this.components -= 1;

        return {
            merged: true,
            a,
            b,
            root: ra,
            child: rb,
            components: this.components
        };
    }

    snapshot(label = '') {
        const id = this.nextCheckpointId++;
        const cp = {
            id,
            label: label.trim() || `CP-${String(id).padStart(2, '0')}`,
            historyLength: this.history.length,
            components: this.components
        };
        this.checkpoints.push(cp);
        return { ...cp };
    }

    rollback(checkpoint) {
        let targetLength;
        let targetLabel = '';

        if (checkpoint === undefined || checkpoint === null) {
            if (this.checkpoints.length === 0) {
                return {
                    restoredTo: this.history.length,
                    undone: 0,
                    components: this.components,
                    checkpoint: null
                };
            }
            const popped = this.checkpoints.pop();
            targetLength = popped.historyLength;
            targetLabel = popped.label;
        } else if (typeof checkpoint === 'number') {
            targetLength = Math.max(0, Math.min(checkpoint, this.history.length));
            this.checkpoints = this.checkpoints.filter((cp) => cp.historyLength <= targetLength);
            targetLabel = `op #${targetLength}`;
        } else if (typeof checkpoint === 'object' && typeof checkpoint.historyLength === 'number') {
            targetLength = Math.max(0, Math.min(checkpoint.historyLength, this.history.length));
            const idx = this.checkpoints.findIndex((cp) => cp.id === checkpoint.id);
            if (idx !== -1) {
                this.checkpoints = this.checkpoints.slice(0, idx);
            } else {
                this.checkpoints = this.checkpoints.filter((cp) => cp.historyLength <= targetLength);
            }
            targetLabel = checkpoint.label || `CP-${checkpoint.id}`;
        } else {
            throw new TypeError('Invalid checkpoint passed to rollback().');
        }

        let undone = 0;
        while (this.history.length > targetLength) {
            const op = this.history.pop();
            this.parent[op.child] = op.prevParent;
            this.sizeArr[op.root] = op.prevRootSize;
            this.components = op.prevComponents;
            undone += 1;
        }

        return {
            restoredTo: targetLength,
            undone,
            components: this.components,
            checkpoint: targetLabel
        };
    }

    getComponentCount() {
        return this.components;
    }

    getCheckpoints() {
        return this.checkpoints.map((cp) => ({ ...cp }));
    }

    getHistory() {
        return this.history.map((op) => ({ ...op }));
    }

    getForest() {
        const childrenMap = Array.from({ length: this.n }, () => []);
        const roots = [];

        for (let i = 0; i < this.n; i++) {
            if (this.parent[i] === i) {
                roots.push(i);
            } else {
                childrenMap[this.parent[i]].push(i);
            }
        }

        const buildSubtree = (nodeId, depth) => ({
            id: nodeId,
            label: this.labels[nodeId],
            parent: this.parent[nodeId],
            size: this.sizeArr[nodeId],
            isRoot: this.parent[nodeId] === nodeId,
            depth,
            children: childrenMap[nodeId].map((childId) => buildSubtree(childId, depth + 1))
        });

        return {
            roots: roots.map((r) => buildSubtree(r, 0)),
            parent: [...this.parent],
            sizeArr: [...this.sizeArr],
            components: this.components
        };
    }

    reset(size = this.n) {
        this.n = size;
        this.labels = Array.from({ length: size }, (_, i) => this.labels[i] || `Plot ${i}`);
        this.parent = Array.from({ length: size }, (_, i) => i);
        this.sizeArr = Array.from({ length: size }, () => 1);
        this.components = size;
        this.history = [];
        this.checkpoints = [];
        this.nextCheckpointId = 1;
    }
}

if (typeof document !== 'undefined') {
    const DEFAULT_PLOTS = [
        'North Drip',
        'East Pivot',
        'South Orchard',
        'West Greenhouse',
        'Ridge Terrace',
        'Basin Sensor',
        'Canal Gate',
        'Silo Relay'
    ];

    const dsu = new AgritechPrecisionFarmingRollbackDsu(DEFAULT_PLOTS.length, DEFAULT_PLOTS);

    const nodeASelect = document.getElementById('node-a');
    const nodeBSelect = document.getElementById('node-b');
    const unionBtn = document.getElementById('union-btn');
    const findSelect = document.getElementById('find-node');
    const findBtn = document.getElementById('find-btn');
    const cpLabelInput = document.getElementById('checkpoint-label');
    const snapshotBtn = document.getElementById('snapshot-btn');
    const rollbackBtn = document.getElementById('rollback-btn');
    const resetBtn = document.getElementById('reset-btn');
    const componentBadge = document.getElementById('component-count');
    const opCountEl = document.getElementById('op-count');
    const cpCountEl = document.getElementById('cp-count');
    const statusBanner = document.getElementById('status-banner');
    const forestContainer = document.getElementById('forest-container');
    const checkpointStack = document.getElementById('checkpoint-stack');
    const parentTableBody = document.getElementById('parent-table-body');

    let highlightedPath = new Set();

    const populateSelects = () => {
        const options = dsu.labels
            .map((label, idx) => `<option value="${idx}">${idx}: ${label}</option>`)
            .join('');
        if (nodeASelect) nodeASelect.innerHTML = options;
        if (nodeBSelect) {
            nodeBSelect.innerHTML = options;
            nodeBSelect.value = '1';
        }
        if (findSelect) findSelect.innerHTML = options;
    };

    const setStatus = (message, tone = 'info') => {
        if (!statusBanner) return;
        statusBanner.textContent = message;
        statusBanner.dataset.tone = tone;
    };

    const renderTreeNode = (node) => {
        const isHighlighted = highlightedPath.has(node.id);
        const rootClass = node.isRoot ? 'tree-node tree-node--root' : 'tree-node';
        const activeClass = isHighlighted ? ' tree-node--active' : '';
        const childrenHtml = node.children.length
            ? `<ul class="tree-children">${node.children
                .map(
                    (child) => `
            <li class="tree-branch">
              <div class="pointer-link" aria-hidden="true">
                <span class="pointer-arrow">↑</span>
                <span class="pointer-label">p=${node.id}</span>
              </div>
              ${renderTreeNode(child)}
            </li>`
                )
                .join('')}</ul>`
            : '';

        return `
      <div class="${rootClass}${activeClass}" data-node-id="${node.id}">
        <div class="node-head">
          <span class="node-id">#${node.id}</span>
          ${node.isRoot ? '<span class="leader-pill">ROOT</span>' : '<span class="member-pill">CHILD</span>'}
        </div>
        <div class="node-name">${node.label}</div>
        <div class="node-meta">
          <span>parent: <strong>${node.parent}</strong></span>
          <span>size: <strong>${node.size}</strong></span>
        </div>
        ${childrenHtml}
      </div>`;
    };

    const renderAll = () => {
        const forest = dsu.getForest();
        const checkpoints = dsu.getCheckpoints();
        const history = dsu.getHistory();

        if (componentBadge) {
            componentBadge.textContent = String(dsu.getComponentCount());
        }
        if (opCountEl) {
            opCountEl.textContent = String(history.length);
        }
        if (cpCountEl) {
            cpCountEl.textContent = String(checkpoints.length);
        }
        if (rollbackBtn) {
            rollbackBtn.disabled = checkpoints.length === 0;
        }

        if (forestContainer) {
            forestContainer.innerHTML = forest.roots
                .map(
                    (root) => `
          <div class="component-tree">
            ${renderTreeNode(root)}
          </div>`
                )
                .join('');
        }

        if (parentTableBody) {
            parentTableBody.innerHTML = forest.parent
                .map(
                    (p, i) => `
          <tr class="${highlightedPath.has(i) ? 'row-active' : ''}">
            <td>#${i} (${dsu.labels[i]})</td>
            <td>${p}${p === i ? ' <span class="self-tag">self</span>' : ''}</td>
            <td>${forest.sizeArr[i]}</td>
          </tr>`
                )
                .join('');
        }

        if (checkpointStack) {
            if (checkpoints.length === 0) {
                checkpointStack.innerHTML = '<div class="stack-empty">No checkpoints saved yet. Take a snapshot before testing irrigation merges.</div>';
            } else {
                checkpointStack.innerHTML = [...checkpoints]
                    .reverse()
                    .map(
                        (cp) => `
            <article class="checkpoint-card" data-cp-id="${cp.id}">
              <div class="cp-info">
                <div class="cp-title">${cp.label}</div>
                <div class="cp-meta">ops: ${cp.historyLength} · zones: ${cp.components}</div>
              </div>
              <button type="button" class="btn btn-rollback-item" data-cp-id="${cp.id}">Rollback Here</button>
            </article>`
                    )
                    .join('');
            }
        }
    };

    if (unionBtn) {
        unionBtn.addEventListener('click', () => {
            const a = Number(nodeASelect.value);
            const b = Number(nodeBSelect.value);
            const res = dsu.union(a, b);
            highlightedPath = new Set([a, b, res.root]);
            if (res.merged) {
                setStatus(`Merged zone #${res.child} under leader #${res.root}. Active components: ${res.components}.`, 'success');
            } else {
                setStatus(`Nodes #${a} and #${b} are already connected under leader #${res.root}.`, 'warn');
            }
            renderAll();
        });
    }

    if (findBtn) {
        findBtn.addEventListener('click', () => {
            let curr = Number(findSelect.value);
            const path = [curr];
            while (dsu.parent[curr] !== curr) {
                curr = dsu.parent[curr];
                path.push(curr);
            }
            highlightedPath = new Set(path);
            setStatus(`find(${findSelect.value}) -> leader #${curr} (${dsu.labels[curr]}) via path [${path.join(' -> ')}].`, 'info');
            renderAll();
        });
    }

    if (snapshotBtn) {
        snapshotBtn.addEventListener('click', () => {
            const cp = dsu.snapshot(cpLabelInput ? cpLabelInput.value : '');
            if (cpLabelInput) cpLabelInput.value = '';
            setStatus(`Saved checkpoint "${cp.label}" at ${cp.historyLength} ops (${cp.components} zones).`, 'success');
            renderAll();
        });
    }

    if (rollbackBtn) {
        rollbackBtn.addEventListener('click', () => {
            const res = dsu.rollback();
            highlightedPath = new Set();
            setStatus(`Rolled back to "${res.checkpoint}" (${res.undone} merge${res.undone === 1 ? '' : 's'} undone). Active components: ${res.components}.`, 'warn');
            renderAll();
        });
    }

    if (checkpointStack) {
        checkpointStack.addEventListener('click', (event) => {
            const btn = event.target.closest('.btn-rollback-item');
            if (!btn) return;
            const cpId = Number(btn.dataset.cpId);
            const cp = dsu.getCheckpoints().find((item) => item.id === cpId);
            if (!cp) return;
            const res = dsu.rollback(cp);
            highlightedPath = new Set();
            setStatus(`Rolled back to "${res.checkpoint}" (${res.undone} merge${res.undone === 1 ? '' : 's'} undone). Active components: ${res.components}.`, 'warn');
            renderAll();
        });
    }

    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            dsu.reset(DEFAULT_PLOTS.length);
            highlightedPath = new Set();
            setStatus('Reset all irrigation plots to isolated components.', 'info');
            renderAll();
        });
    }

    populateSelects();
    dsu.union(0, 1);
    dsu.snapshot('Base Manifold');
    dsu.union(2, 3);
    dsu.union(1, 3);
    setStatus('Initialized with 1 saved checkpoint ("Base Manifold") and 2 speculative merges.', 'info');
    renderAll();
}