export class AgritechPrecisionFarmingTreap {
    constructor() {
        this.root = null;
    }

    _nodeSize(node) {
        return node ? node.size : 0;
    }

    _pull(node) {
        if (node) {
            node.size = 1 + this._nodeSize(node.left) + this._nodeSize(node.right);
        }
        return node;
    }

    size() {
        return this._nodeSize(this.root);
    }

    split(key, node = this.root) {
        if (!node) {
            return [null, null];
        }
        if (node.key <= key) {
            const [leftSub, rightSub] = this.split(key, node.right);
            node.right = leftSub;
            this._pull(node);
            return [node, rightSub];
        }
        const [leftSub, rightSub] = this.split(key, node.left);
        node.left = rightSub;
        this._pull(node);
        return [leftSub, node];
    }

    merge(left, right) {
        if (!left) return right;
        if (!right) return left;

        if (left.priority >= right.priority) {
            left.right = this.merge(left.right, right);
            return this._pull(left);
        }
        right.left = this.merge(left, right.left);
        return this._pull(right);
    }

    insert(key, priority = Math.floor(Math.random() * 99) + 1) {
        const numericKey = Number(key);
        const numericPriority = Number(priority);
        if (!Number.isFinite(numericKey) || !Number.isFinite(numericPriority)) {
            throw new TypeError('Key and priority must be finite numbers.');
        }

        this.erase(numericKey);
        const newNode = {
            key: numericKey,
            priority: numericPriority,
            size: 1,
            left: null,
            right: null
        };
        const [left, right] = this.split(numericKey, this.root);
        this.root = this.merge(this.merge(left, newNode), right);

        return {
            key: numericKey,
            priority: numericPriority,
            size: this.size()
        };
    }

    erase(key) {
        const numericKey = Number(key);
        const [leftWithKey, right] = this.split(numericKey, this.root);
        const [left, mid] = this.split(numericKey - Number.EPSILON * Math.max(1, Math.abs(numericKey)), leftWithKey);
        const removed = mid !== null;
        this.root = this.merge(left, right);
        return removed;
    }

    kthElement(k) {
        const rank = Number(k);
        if (!Number.isInteger(rank) || rank < 1 || rank > this.size()) {
            return null;
        }

        let curr = this.root;
        let remaining = rank;

        while (curr) {
            const leftSize = this._nodeSize(curr.left);
            if (remaining === leftSize + 1) {
                return {
                    key: curr.key,
                    priority: curr.priority,
                    rank
                };
            }
            if (remaining <= leftSize) {
                curr = curr.left;
            } else {
                remaining -= leftSize + 1;
                curr = curr.right;
            }
        }
        return null;
    }

    getInOrder(node = this.root, out = []) {
        if (!node) return out;
        this.getInOrder(node.left, out);
        out.push({ key: node.key, priority: node.priority, size: node.size });
        this.getInOrder(node.right, out);
        return out;
    }

    _cloneNode(node) {
        if (!node) return null;
        return {
            key: node.key,
            priority: node.priority,
            size: node.size,
            left: this._cloneNode(node.left),
            right: this._cloneNode(node.right)
        };
    }

    getTree() {
        return this._cloneNode(this.root);
    }
}

if (typeof document !== 'undefined') {
    const treap = new AgritechPrecisionFarmingTreap();

    const insertKeyInput = document.getElementById('insert-key');
    const insertPriorityInput = document.getElementById('insert-priority');
    const insertBtn = document.getElementById('insert-btn');
    const randomPriorityBtn = document.getElementById('random-priority-btn');
    const eraseKeyInput = document.getElementById('erase-key');
    const eraseBtn = document.getElementById('erase-btn');
    const kthInput = document.getElementById('kth-input');
    const kthBtn = document.getElementById('kth-btn');
    const splitInput = document.getElementById('split-threshold');
    const splitBtn = document.getElementById('split-btn');
    const clearSplitBtn = document.getElementById('clear-split-btn');
    const statusBanner = document.getElementById('status-banner');
    const totalSizeEl = document.getElementById('total-size');
    const treeHeightEl = document.getElementById('tree-height');
    const treapStage = document.getElementById('treap-stage');
    const inorderStrip = document.getElementById('inorder-strip');

    let activeKthKey = null;
    let splitThreshold = null;

    const getHeight = (node) => {
        if (!node) return 0;
        return 1 + Math.max(getHeight(node.left), getHeight(node.right));
    };

    const setStatus = (msg, tone = 'info') => {
        if (!statusBanner) return;
        statusBanner.textContent = msg;
        statusBanner.dataset.tone = tone;
    };

    const renderNode = (node) => {
        if (!node) {
            return '<div class="treap-null">null</div>';
        }

        const sideClass =
            splitThreshold === null
                ? ''
                : node.key <= splitThreshold
                    ? ' is-split-left'
                    : ' is-split-right';
        const kthClass = activeKthKey === node.key ? ' is-kth-hit' : '';

        return `
      <div class="treap-subtree">
        <article class="treap-node${sideClass}${kthClass}">
          <div class="node-badges">
            <span class="badge-key" title="BST Key">K:${node.key}</span>
            <span class="badge-prio" title="Max-Heap Priority">P:${node.priority}</span>
          </div>
          <div class="node-footer">
            <span class="size-pill">size ${node.size}</span>
            ${splitThreshold !== null
                ? `<span class="side-pill">${node.key <= splitThreshold ? 'L <= T' : 'R > T'}</span>`
                : ''
            }
          </div>
        </article>
        ${node.left || node.right
                ? `<div class="treap-children">
                 <div class="child-slot">${renderNode(node.left)}</div>
                 <div class="child-slot">${renderNode(node.right)}</div>
               </div>`
                : ''
            }
      </div>`;
    };

    const renderAll = () => {
        const root = treap.getTree();
        const sorted = treap.getInOrder();

        if (totalSizeEl) totalSizeEl.textContent = String(treap.size());
        if (treeHeightEl) treeHeightEl.textContent = String(getHeight(root));

        if (treapStage) {
            if (!root) {
                treapStage.innerHTML = '<div class="stage-empty">Treap is empty. Insert a sensor reading key to build the tree.</div>';
            } else {
                treapStage.innerHTML = renderNode(root);
            }
        }

        if (inorderStrip) {
            if (sorted.length === 0) {
                inorderStrip.innerHTML = '<span class="strip-empty">No sorted keys yet</span>';
            } else {
                inorderStrip.innerHTML = sorted
                    .map((item, idx) => {
                        const side =
                            splitThreshold === null
                                ? ''
                                : item.key <= splitThreshold
                                    ? ' is-split-left'
                                    : ' is-split-right';
                        const hit = activeKthKey === item.key ? ' is-kth-hit' : '';
                        const divider =
                            splitThreshold !== null &&
                                idx > 0 &&
                                sorted[idx - 1].key <= splitThreshold &&
                                item.key > splitThreshold
                                ? '<span class="split-divider" aria-label="Split boundary">|</span>'
                                : '';
                        return `${divider}<span class="inorder-chip${side}${hit}">#${idx + 1}: ${item.key} <em>(p${item.priority})</em></span>`;
                    })
                    .join('');
            }
        }
    };

    if (randomPriorityBtn && insertPriorityInput) {
        randomPriorityBtn.addEventListener('click', () => {
            insertPriorityInput.value = String(Math.floor(Math.random() * 99) + 1);
        });
    }

    if (insertBtn) {
        insertBtn.addEventListener('click', () => {
            const k = Number(insertKeyInput.value);
            const p = insertPriorityInput.value === ''
                ? Math.floor(Math.random() * 99) + 1
                : Number(insertPriorityInput.value);
            if (!Number.isFinite(k) || !Number.isFinite(p)) {
                setStatus('Enter valid numeric key and priority values.', 'warn');
                return;
            }
            treap.insert(k, p);
            activeKthKey = k;
            setStatus(`Inserted key ${k} with max-heap priority ${p}. Total nodes: ${treap.size()}.`, 'success');
            renderAll();
        });
    }

    if (eraseBtn) {
        eraseBtn.addEventListener('click', () => {
            const k = Number(eraseKeyInput.value);
            const removed = treap.erase(k);
            activeKthKey = null;
            setStatus(
                removed ? `Deleted key ${k}. Remaining nodes: ${treap.size()}.` : `Key ${k} was not found in the treap.`,
                removed ? 'warn' : 'info'
            );
            renderAll();
        });
    }

    if (kthBtn) {
        kthBtn.addEventListener('click', () => {
            const rank = Number(kthInput.value);
            const found = treap.kthElement(rank);
            if (!found) {
                activeKthKey = null;
                setStatus(`Rank k=${rank} is out of bounds [1, ${treap.size()}].`, 'warn');
            } else {
                activeKthKey = found.key;
                setStatus(`k-th lookup (${rank}) -> key ${found.key} (priority ${found.priority}).`, 'success');
            }
            renderAll();
        });
    }

    if (splitBtn) {
        splitBtn.addEventListener('click', () => {
            const t = Number(splitInput.value);
            if (!Number.isFinite(t)) {
                setStatus('Enter a numeric split threshold.', 'warn');
                return;
            }
            splitThreshold = t;
            activeKthKey = null;
            const [left, right] = treap.split(t);
            const leftCount = treap._nodeSize(left);
            const rightCount = treap._nodeSize(right);
            treap.root = treap.merge(left, right);
            setStatus(`Split boundary T=${t}: ${leftCount} node(s) in L (<= T), ${rightCount} node(s) in R (> T).`, 'info');
            renderAll();
        });
    }

    if (clearSplitBtn) {
        clearSplitBtn.addEventListener('click', () => {
            splitThreshold = null;
            setStatus('Cleared split boundary highlight.', 'info');
            renderAll();
        });
    }

    [
        [42, 78],
        [18, 64],
        [65, 91],
        [11, 35],
        [29, 52],
        [54, 44],
        [83, 70]
    ].forEach(([k, p]) => treap.insert(k, p));

    setStatus('Loaded 7 soil-moisture zone keys into the randomized treap.', 'info');
    renderAll();
}