/**
 * Nonprofit Impact (TerraInitia) — Randomized Treap (BST + Min/Max-Heap) Index
 *
 * In-memory balanced index over finite numeric reforestation & grant plot keys:
 * - O(log n) expected insert(key, priority?, label?)
 * - O(log n) expected erase(key)
 * - O(log n) expected split(key) -> { left (<= key), right (> key) }
 * - O(log n) expected merge(left, right)
 * - O(log n) expected kthElement(k) (1-indexed order statistic)
 * - Exact subtree-size maintenance with zero epsilon-based floating-point splits
 */

const VALID_HEAP_MODES = new Set(['max', 'min']);
const MAX_RANDOM_PRIORITY = 99999;
const MAX_LOG_ENTRIES = 32;
const SVG_NS = 'http://www.w3.org/2000/svg';

export const DEMO_GRANTS = Object.freeze([
  Object.freeze({ key: 120, priority: 46, label: 'Amazon-N1' }),
  Object.freeze({ key: 240, priority: 84, label: 'Mangrove-E4' }),
  Object.freeze({ key: 360, priority: 59, label: 'Sahel-W2' }),
  Object.freeze({ key: 480, priority: 96, label: 'Borneo-C7' }),
  Object.freeze({ key: 610, priority: 38, label: 'Kelp-Pac3' }),
  Object.freeze({ key: 740, priority: 89, label: 'Andes-S5' }),
  Object.freeze({ key: 860, priority: 63, label: 'Coral-R9' }),
  Object.freeze({ key: 980, priority: 31, label: 'Taiga-K2' }),
]);

const EXTRA_GRANT_LABELS = Object.freeze([
  'Congo-B4', 'Mekong-D1', 'Patagon-L6', 'Seagrass-7', 'Delta-P3',
  'Alpine-G2', 'Wetland-M8', 'Savanna-V5', 'Fjord-T9', 'Peat-H4',
  'Canopy-R1', 'Atoll-Q6', 'Steppe-N2', 'Estuary-K8', 'Basin-F5',
]);

export class TreapNode {
  /**
   * @param {number} key
   * @param {number} priority
   * @param {string | null} [label=null]
   */
  constructor(key, priority, label = null) {
    this.key = key;
    this.priority = priority;
    this.label = label;
    this.size = 1;
    this.left = null;
    this.right = null;
  }
}

export class NonprofitImpactTreap {
  /**
   * @param {object} [options]
   * @param {'max' | 'min'} [options.heapMode='max'] Heap priority discipline.
   * @param {() => number} [options.rng=Math.random] PRNG returning finite numbers.
   */
  constructor(options = {}) {
    const { heapMode = 'max', rng = Math.random } = options;
    if (!VALID_HEAP_MODES.has(heapMode)) {
      throw new RangeError(`Invalid heapMode "${heapMode}". Expected "max" or "min".`);
    }
    if (typeof rng !== 'function') {
      throw new TypeError('rng must be a function returning a finite number.');
    }
    this.root = null;
    this.heapMode = heapMode;
    this._rng = rng;
  }

  get size() {
    return this._nodeSize(this.root);
  }

  get height() {
    return this._nodeHeight(this.root);
  }

  _nodeSize(node) {
    return node ? node.size : 0;
  }

  _nodeHeight(node) {
    if (!node) return 0;
    return 1 + Math.max(this._nodeHeight(node.left), this._nodeHeight(node.right));
  }

  _pull(node) {
    if (node) {
      node.size = 1 + this._nodeSize(node.left) + this._nodeSize(node.right);
    }
    return node;
  }

  _assertFiniteNumber(value, name) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(`${name} must be a finite number.`);
    }
  }

  _generatePriority() {
    const raw = this._rng();
    this._assertFiniteNumber(raw, 'rng()');
    if (raw >= 0 && raw < 1) {
      return Math.floor(raw * MAX_RANDOM_PRIORITY) + 1;
    }
    return raw;
  }

  _hasHigherPriority(a, b) {
    return this.heapMode === 'max' ? a > b : a < b;
  }

  _heapOrderHolds(parentPriority, childPriority) {
    return this.heapMode === 'max'
      ? parentPriority >= childPriority
      : parentPriority <= childPriority;
  }

  /**
   * Splits `node` into [left, right] with left <= key and right > key.
   */
  _splitLe(node, key) {
    if (!node) return [null, null];
    if (node.key <= key) {
      const [rightLeft, rightRight] = this._splitLe(node.right, key);
      node.right = rightLeft;
      this._pull(node);
      return [node, rightRight];
    }
    const [leftLeft, leftRight] = this._splitLe(node.left, key);
    node.left = leftRight;
    this._pull(node);
    return [leftLeft, node];
  }

  /**
   * Splits `node` into [left, right] with left < key and right >= key.
   * Exact key comparisons avoid floating-point epsilon hacks.
   */
  _splitLt(node, key) {
    if (!node) return [null, null];
    if (node.key < key) {
      const [rightLeft, rightRight] = this._splitLt(node.right, key);
      node.right = rightLeft;
      this._pull(node);
      return [node, rightRight];
    }
    const [leftLeft, leftRight] = this._splitLt(node.left, key);
    node.left = leftRight;
    this._pull(node);
    return [leftLeft, node];
  }

  /**
   * Merges two treap roots assuming every key in `left` < every key in `right`.
   */
  _mergeNodes(left, right) {
    if (!left) return right;
    if (!right) return left;
    if (this._hasHigherPriority(left.priority, right.priority)) {
      left.right = this._mergeNodes(left.right, right);
      return this._pull(left);
    }
    right.left = this._mergeNodes(left, right.left);
    return this._pull(right);
  }

  _minNode(node) {
    let curr = node;
    while (curr && curr.left) curr = curr.left;
    return curr;
  }

  _maxNode(node) {
    let curr = node;
    while (curr && curr.right) curr = curr.right;
    return curr;
  }

  _eraseNode(node, key) {
    if (!node) return { node: null, removed: false };
    if (key < node.key) {
      const res = this._eraseNode(node.left, key);
      node.left = res.node;
      return { node: this._pull(node), removed: res.removed };
    }
    if (key > node.key) {
      const res = this._eraseNode(node.right, key);
      node.right = res.node;
      return { node: this._pull(node), removed: res.removed };
    }
    return { node: this._mergeNodes(node.left, node.right), removed: true };
  }

  _wrapRoot(root) {
    const treap = new NonprofitImpactTreap({ heapMode: this.heapMode, rng: this._rng });
    treap.root = root;
    return treap;
  }

  _extractRoot(source, argName) {
    if (source === null || source === undefined) return null;
    if (source instanceof NonprofitImpactTreap) {
      if (source.heapMode !== this.heapMode) {
        throw new RangeError(
          `Cannot merge treaps with mismatched heapMode (${source.heapMode} vs ${this.heapMode}).`
        );
      }
      return source.root;
    }
    if (source instanceof TreapNode) {
      return source;
    }
    throw new TypeError(`${argName} must be a NonprofitImpactTreap, TreapNode, or null.`);
  }

  /**
   * Inserts `key` with an optional explicit priority (auto-randomized when omitted).
   * Updating an existing key replaces its priority and preserves its label if omitted.
   */
  insert(key, priority, label = null) {
    this._assertFiniteNumber(key, 'key');
    const resolvedPriority =
      priority === undefined || priority === null ? this._generatePriority() : priority;
    this._assertFiniteNumber(resolvedPriority, 'priority');

    const [less, ge] = this._splitLt(this.root, key);
    const [equal, greater] = this._splitLe(ge, key);
    const updated = Boolean(equal);
    const resolvedLabel =
      label !== null && label !== undefined ? label : (equal ? equal.label : null);

    const freshNode = new TreapNode(key, resolvedPriority, resolvedLabel);
    this.root = this._mergeNodes(this._mergeNodes(less, freshNode), greater);

    return {
      key,
      priority: resolvedPriority,
      label: resolvedLabel,
      updated,
      size: this.size,
    };
  }

  /**
   * Deletes `key` in O(log n) expected time.
   * Returns true if a node was removed, false otherwise.
   */
  erase(key) {
    this._assertFiniteNumber(key, 'key');
    const result = this._eraseNode(this.root, key);
    this.root = result.node;
    return result.removed;
  }

  /**
   * Splits this treap around `key` in O(log n) expected time.
   * Returns `{ left, right }` where `left` holds keys <= `key` and `right` holds keys > `key`.
   * Ownership transfers to the returned partitions (`this.root` becomes null).
   */
  split(key) {
    this._assertFiniteNumber(key, 'key');
    const [leftRoot, rightRoot] = this._splitLe(this.root, key);
    this.root = null;
    return {
      left: this._wrapRoot(leftRoot),
      right: this._wrapRoot(rightRoot),
    };
  }

  /**
   * Merges `left` and `right` treaps (or raw TreapNode roots) in O(log n) expected time.
   * Requires max(left) < min(right) when both sides are non-empty.
   * Validation runs before mutating any wrapper, and `this.merge(this, other)` is safe.
   */
  merge(left, right) {
    const leftRoot = this._extractRoot(left, 'left');
    const rightRoot = this._extractRoot(right, 'right');

    if (leftRoot && rightRoot) {
      if (leftRoot === rightRoot) {
        throw new RangeError('Cannot merge a treap with itself.');
      }
      const maxLeft = this._maxNode(leftRoot).key;
      const minRight = this._minNode(rightRoot).key;
      if (maxLeft >= minRight) {
        throw new RangeError(
          `Cannot merge overlapping or out-of-order partitions (max(left)=${maxLeft} >= min(right)=${minRight}).`
        );
      }
    }

    if (left instanceof NonprofitImpactTreap) left.root = null;
    if (right instanceof NonprofitImpactTreap) right.root = null;

    this.root = this._mergeNodes(leftRoot, rightRoot);
    return this;
  }

  /**
   * Returns the 1-indexed k-th smallest entry `{ key, priority, size, label }`, or null if out of bounds.
   */
  kthElement(k) {
    if (!Number.isInteger(k) || k < 1 || k > this.size) return null;
    let curr = this.root;
    let remaining = k;
    while (curr) {
      const leftSize = this._nodeSize(curr.left);
      if (remaining <= leftSize) {
        curr = curr.left;
      } else if (remaining === leftSize + 1) {
        return {
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          label: curr.label,
        };
      } else {
        remaining -= leftSize + 1;
        curr = curr.right;
      }
    }
    return null;
  }

  /**
   * Looks up `key` in O(log n) expected time.
   */
  find(key) {
    this._assertFiniteNumber(key, 'key');
    let curr = this.root;
    while (curr) {
      if (key === curr.key) {
        return {
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          label: curr.label,
        };
      }
      curr = key < curr.key ? curr.left : curr.right;
    }
    return null;
  }

  /**
   * Returns the 1-indexed sorted rank of `key`, or null if absent.
   */
  rank(key) {
    this._assertFiniteNumber(key, 'key');
    let curr = this.root;
    let before = 0;
    while (curr) {
      if (key < curr.key) {
        curr = curr.left;
      } else if (key > curr.key) {
        before += this._nodeSize(curr.left) + 1;
        curr = curr.right;
      } else {
        return before + this._nodeSize(curr.left) + 1;
      }
    }
    return null;
  }

  /**
   * Returns all entries in ascending BST key order.
   */
  toArray() {
    const out = [];
    const stack = [];
    let curr = this.root;
    while (curr || stack.length > 0) {
      while (curr) {
        stack.push(curr);
        curr = curr.left;
      }
      curr = stack.pop();
      out.push({
        key: curr.key,
        priority: curr.priority,
        size: curr.size,
        label: curr.label,
      });
      curr = curr.right;
    }
    return out;
  }

  inorder() {
    return this.toArray();
  }

  clear() {
    this.root = null;
  }

  /**
   * Rebuilds existing entries under `'max'` or `'min'` heap ordering.
   */
  rebuildWithHeapMode(newMode) {
    if (!VALID_HEAP_MODES.has(newMode)) {
      throw new RangeError(`Invalid heapMode "${newMode}". Expected "max" or "min".`);
    }
    if (newMode === this.heapMode) return;
    const entries = this.toArray();
    this.heapMode = newMode;
    this.root = null;
    for (const entry of entries) {
      this.insert(entry.key, entry.priority, entry.label);
    }
  }

  /**
   * Non-destructive inspection of how splitting at `threshold` partitions this treap.
   * Counts true cross-boundary severed edges (`cutEdges`) and descent steps (`pathSteps`).
   */
  previewSplit(threshold) {
    this._assertFiniteNumber(threshold, 'threshold');
    let curr = this.root;
    let leftCount = 0;
    let cutEdges = 0;
    let pathSteps = 0;
    let maxLeftKey = null;
    let minRightKey = null;

    while (curr) {
      pathSteps += 1;
      if (curr.key <= threshold) {
        leftCount += this._nodeSize(curr.left) + 1;
        maxLeftKey = maxLeftKey === null ? curr.key : Math.max(maxLeftKey, curr.key);
        if (curr.right && curr.right.key > threshold) {
          cutEdges += 1;
        }
        curr = curr.right;
      } else {
        minRightKey = minRightKey === null ? curr.key : Math.min(minRightKey, curr.key);
        if (curr.left && curr.left.key <= threshold) {
          cutEdges += 1;
        }
        curr = curr.left;
      }
    }

    return {
      threshold,
      leftCount,
      rightCount: this.size - leftCount,
      maxLeftKey,
      minRightKey,
      cutEdges,
      pathSteps,
    };
  }

  /**
   * Verifies strict BST ordering, heap priority ordering, and exact subtree sizes.
   */
  verifyInvariants() {
    let bstValid = true;
    let heapValid = true;
    let sizeValid = true;
    const errors = [];

    const check = (node, minKey, maxKey, parentPriority) => {
      if (!node) return 0;

      if (!(node.key > minKey && node.key < maxKey)) {
        bstValid = false;
        errors.push(`BST violation at key=${node.key} (expected in (${minKey}, ${maxKey}))`);
      }

      if (parentPriority !== null && !this._heapOrderHolds(parentPriority, node.priority)) {
        heapValid = false;
        errors.push(
          `Heap (${this.heapMode}) violation: parent priority=${parentPriority}, child key=${node.key} priority=${node.priority}`
        );
      }

      const leftCount = check(node.left, minKey, node.key, node.priority);
      const rightCount = check(node.right, node.key, maxKey, node.priority);
      const expectedSize = 1 + leftCount + rightCount;

      if (node.size !== expectedSize) {
        sizeValid = false;
        errors.push(`Size mismatch at key=${node.key}: stored=${node.size}, expected=${expectedSize}`);
      }

      return expectedSize;
    };

    const count = check(this.root, -Infinity, Infinity, null);
    return {
      valid: bstValid && heapValid && sizeValid,
      bstValid,
      heapValid,
      sizeValid,
      count,
      errors,
    };
  }

  /**
   * Computes non-overlapping SVG layout coordinates via inorder x-rank and depth y-rank.
   */
  computeLayout(options = {}) {
    const {
      nodeWidth = 96,
      nodeHeight = 58,
      gapX = 112,
      gapY = 104,
      padX = 56,
      padY = 56,
    } = options;

    if (!this.root) {
      return { nodes: [], edges: [], width: 380, height: 180 };
    }

    const nodes = [];
    const edges = [];
    const nodeToLayout = new Map();
    let rankIndex = 0;
    let maxDepth = 0;

    const visit = (node, depth) => {
      if (!node) return;
      maxDepth = Math.max(maxDepth, depth);
      visit(node.left, depth + 1);
      const item = {
        key: node.key,
        priority: node.priority,
        size: node.size,
        label: node.label,
        depth,
        rank: rankIndex + 1,
        x: padX + rankIndex * gapX + nodeWidth / 2,
        y: padY + depth * gapY + nodeHeight / 2,
      };
      rankIndex += 1;
      nodes.push(item);
      nodeToLayout.set(node, item);
      visit(node.right, depth + 1);
    };

    visit(this.root, 0);

    for (const [node, parentItem] of nodeToLayout.entries()) {
      if (node.left) {
        edges.push({ from: parentItem, to: nodeToLayout.get(node.left), side: 'left' });
      }
      if (node.right) {
        edges.push({ from: parentItem, to: nodeToLayout.get(node.right), side: 'right' });
      }
    }

    const width = Math.max(400, padX * 2 + Math.max(0, rankIndex - 1) * gapX + nodeWidth);
    const height = Math.max(240, padY * 2 + maxDepth * gapY + nodeHeight);

    return { nodes, edges, width, height };
  }
}

export function createDemoTreap(heapMode = 'max', rng = Math.random) {
  const treap = new NonprofitImpactTreap({ heapMode, rng });
  for (const grant of DEMO_GRANTS) {
    treap.insert(grant.key, grant.priority, grant.label);
  }
  return treap;
}

/* -------------------------------------------------------------------------- */
/*  Browser Visualizer Controller (guarded for Node.js unit-test imports)     */
/* -------------------------------------------------------------------------- */

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    el.setAttribute(name, String(value));
  }
  return el;
}

function formatNumber(val) {
  if (Number.isInteger(val)) return String(val);
  return String(Number(val.toFixed(4)));
}

function truncateText(text, maxLen = 11) {
  if (!text) return '';
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

function idealHeight(count) {
  if (count <= 0) return 0;
  return Math.floor(Math.log2(count)) + 1;
}

function initVisualizer() {
  const els = {
    statSize: document.getElementById('stat-size'),
    statHeight: document.getElementById('stat-height'),
    statRoot: document.getElementById('stat-root'),
    statInvariant: document.getElementById('stat-invariant'),
    statInvariantSub: document.getElementById('stat-invariant-sub'),
    modeMaxBtn: document.getElementById('mode-max-btn'),
    modeMinBtn: document.getElementById('mode-min-btn'),
    randomInsertBtn: document.getElementById('random-insert-btn'),
    loadDemoBtn: document.getElementById('load-demo-btn'),
    clearBtn: document.getElementById('clear-btn'),
    insertForm: document.getElementById('insert-form'),
    insertKey: document.getElementById('insert-key'),
    insertPriority: document.getElementById('insert-priority'),
    insertLabel: document.getElementById('insert-label'),
    eraseForm: document.getElementById('erase-form'),
    eraseKey: document.getElementById('erase-key'),
    kthForm: document.getElementById('kth-form'),
    kthInput: document.getElementById('kth-input'),
    kthResult: document.getElementById('kth-result'),
    splitForm: document.getElementById('split-form'),
    splitKey: document.getElementById('split-key'),
    splitPreview: document.getElementById('split-preview'),
    splitBtn: document.getElementById('split-btn'),
    mergeBtn: document.getElementById('merge-btn'),
    singleView: document.getElementById('single-view'),
    splitView: document.getElementById('split-view'),
    mainSvg: document.getElementById('treap-svg'),
    leftSvg: document.getElementById('treap-left-svg'),
    rightSvg: document.getElementById('treap-right-svg'),
    leftCountBadge: document.getElementById('left-count-badge'),
    rightCountBadge: document.getElementById('right-count-badge'),
    leftThresholdTag: document.getElementById('left-threshold-tag'),
    rightThresholdTag: document.getElementById('right-threshold-tag'),
    splitDividerLabel: document.getElementById('split-divider-label'),
    inorderStrip: document.getElementById('inorder-strip'),
    statusBanner: document.getElementById('status-banner'),
    logList: document.getElementById('op-log'),
  };

  if (!els.mainSvg) return;

  let treap = createDemoTreap('max');
  let activeSplit = null; // { threshold, left, right }
  let highlightedKey = null;
  let randomCounter = 0;
  const logEntries = [];

  function pushLog(tag, message, tone = 'info') {
    logEntries.unshift({ tag, message, tone });
    if (logEntries.length > MAX_LOG_ENTRIES) logEntries.pop();
    renderLog();
  }

  function renderLog() {
    els.logList.textContent = '';
    for (const entry of logEntries) {
      const li = document.createElement('li');
      li.className = `log-item log-${entry.tone}`;
      const badge = document.createElement('span');
      badge.className = 'log-tag';
      badge.textContent = entry.tag;
      const text = document.createElement('span');
      text.className = 'log-msg';
      text.textContent = entry.message;
      li.append(badge, text);
      els.logList.appendChild(li);
    }
  }

  function setNotice(text, tone = 'info') {
    els.statusBanner.textContent = text;
    els.statusBanner.className = `status-banner tone-${tone}`;
  }

  function parseOptionalThreshold() {
    if (activeSplit) return activeSplit.threshold;
    const raw = els.splitKey.value.trim();
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function currentHeapMode() {
    return activeSplit ? activeSplit.left.heapMode : treap.heapMode;
  }

  function combineInvariants() {
    if (!activeSplit) {
      return treap.verifyInvariants();
    }
    const leftInv = activeSplit.left.verifyInvariants();
    const rightInv = activeSplit.right.verifyInvariants();
    const leftArr = activeSplit.left.toArray();
    const rightArr = activeSplit.right.toArray();
    const partitionValid =
      leftArr.every((e) => e.key <= activeSplit.threshold) &&
      rightArr.every((e) => e.key > activeSplit.threshold);
    return {
      valid: leftInv.valid && rightInv.valid && partitionValid,
      bstValid: leftInv.bstValid && rightInv.bstValid && partitionValid,
      heapValid: leftInv.heapValid && rightInv.heapValid,
      sizeValid: leftInv.sizeValid && rightInv.sizeValid,
      count: leftInv.count + rightInv.count,
      errors: [...leftInv.errors, ...rightInv.errors],
    };
  }

  function ensureUnifiedForMutation(actionLabel) {
    if (!activeSplit) return false;
    const merged = new NonprofitImpactTreap({ heapMode: activeSplit.left.heapMode });
    merged.merge(activeSplit.left, activeSplit.right);
    treap = merged;
    activeSplit = null;
    pushLog('MERGE', `Auto-merged partitions before ${actionLabel}.`, 'info');
    return true;
  }

  function selectKey(key, entryHint = null) {
    highlightedKey = key;
    const formatted = formatNumber(key);
    els.insertKey.value = formatted;
    els.eraseKey.value = formatted;
    els.splitKey.value = formatted;
    if (entryHint) {
      els.insertPriority.value = formatNumber(entryHint.priority);
      els.insertLabel.value = entryHint.label ?? '';
    }
    const rankPos = !activeSplit
      ? treap.rank(key)
      : (() => {
          const leftSize = activeSplit.left.size;
          const lr = activeSplit.left.rank(key);
          if (lr !== null) return lr;
          const rr = activeSplit.right.rank(key);
          return rr !== null ? leftSize + rr : null;
        })();
    if (rankPos !== null) {
      els.kthInput.value = String(rankPos);
      const entry = entryHint ?? (!activeSplit ? treap.find(key) : null);
      if (entry) {
        els.kthResult.textContent = `#${rankPos} → k=${formatNumber(entry.key)}, p=${formatNumber(entry.priority)}${entry.label ? ` (${entry.label})` : ''}`;
      }
    }
    setNotice(
      `Selected plot key ${formatted}${entryHint?.label ? ` (${entryHint.label})` : ''}${rankPos !== null ? ` at rank #${rankPos}` : ''}. Controls pre-filled.`,
      'info'
    );
    render();
  }

  function drawTreapSvg(svg, targetTreap, options = {}) {
    const {
      previewThreshold = null,
      partitionSide = null,
      emptyText = 'Empty treap (0 grants)',
    } = options;

    svg.textContent = '';

    if (targetTreap.size === 0) {
      svg.setAttribute('viewBox', '0 0 420 180');
      const box = createSvgElement('rect', {
        x: 24,
        y: 28,
        width: 372,
        height: 124,
        rx: 14,
        class: 'svg-empty-frame',
      });
      const label = createSvgElement('text', {
        x: 210,
        y: 95,
        'text-anchor': 'middle',
        class: 'svg-empty-text',
      });
      label.textContent = emptyText;
      svg.append(box, label);
      return;
    }

    const nodeWidth = 96;
    const nodeHeight = 58;
    const gapX = 112;
    const gapY = 104;
    const padX = 56;
    const padY = 56;

    const layout = targetTreap.computeLayout({
      nodeWidth,
      nodeHeight,
      gapX,
      gapY,
      padX,
      padY,
    });

    svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);

    // Subtle horizontal level guides
    const maxDepth = layout.nodes.reduce((acc, n) => Math.max(acc, n.depth), 0);
    for (let d = 0; d <= maxDepth; d += 1) {
      const ly = padY + d * gapY + nodeHeight / 2;
      svg.appendChild(
        createSvgElement('line', {
          x1: 16,
          y1: ly,
          x2: layout.width - 16,
          y2: ly,
          class: 'svg-depth-guide',
        })
      );
      const dLabel = createSvgElement('text', {
        x: 16,
        y: ly - 12,
        class: 'svg-depth-label',
      });
      dLabel.textContent = `d${d}`;
      svg.appendChild(dLabel);
    }

    // Track cross-boundary cut edges during preview mode
    const cutKeys = new Set();
    const isCutEdge = (edge) =>
      previewThreshold !== null &&
      partitionSide === null &&
      (edge.from.key <= previewThreshold) !== (edge.to.key <= previewThreshold);

    // Split threshold vertical boundary guide
    if (previewThreshold !== null && partitionSide === null) {
      let lastLeftX = null;
      let firstRightX = null;
      for (const n of layout.nodes) {
        if (n.key <= previewThreshold) {
          lastLeftX = n.x;
        } else if (firstRightX === null) {
          firstRightX = n.x;
        }
      }

      let bx = null;
      if (lastLeftX !== null && firstRightX !== null) {
        bx = (lastLeftX + firstRightX) / 2;
      } else if (lastLeftX !== null) {
        bx = layout.width - 24;
      } else if (firstRightX !== null) {
        bx = 24;
      }

      if (bx !== null) {
        svg.appendChild(
          createSvgElement('line', {
            x1: bx,
            y1: 12,
            x2: bx,
            y2: layout.height - 12,
            class: 'svg-split-line',
          })
        );
        const tagStr = `τ = ${formatNumber(previewThreshold)}`;
        const tagW = Math.max(70, Math.ceil(tagStr.length * 6.8 + 18));
        const clampedX = Math.max(tagW / 2 + 8, Math.min(layout.width - tagW / 2 - 8, bx));
        svg.appendChild(
          createSvgElement('rect', {
            x: clampedX - tagW / 2,
            y: 6,
            width: tagW,
            height: 20,
            rx: 10,
            class: 'svg-split-tag-bg',
          })
        );
        const tagText = createSvgElement('text', {
          x: clampedX,
          y: 20,
          'text-anchor': 'middle',
          class: 'svg-split-tag-text',
        });
        tagText.textContent = tagStr;
        svg.appendChild(tagText);
      }
    }

    // Draw edges first so nodes sit cleanly on top
    const cutBadges = [];
    for (const edge of layout.edges) {
      const cut = isCutEdge(edge);
      if (cut) {
        cutKeys.add(edge.from.key);
        cutKeys.add(edge.to.key);
      }

      const x1 = edge.from.x;
      const y1 = edge.from.y + nodeHeight / 2 - 4;
      const x2 = edge.to.x;
      const y2 = edge.to.y - nodeHeight / 2 + 2;
      const midY = (y1 + y2) / 2;
      const d = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;

      let edgeClass = 'svg-edge';
      if (cut) {
        edgeClass += ' svg-edge-cut';
      } else if (partitionSide === 'left') {
        edgeClass += ' svg-edge-left';
      } else if (partitionSide === 'right') {
        edgeClass += ' svg-edge-right';
      } else if (previewThreshold !== null) {
        edgeClass += edge.from.key <= previewThreshold ? ' svg-edge-left' : ' svg-edge-right';
      }

      svg.appendChild(createSvgElement('path', { d, class: edgeClass }));

      if (cut) {
        cutBadges.push({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 });
      }
    }

    for (const cb of cutBadges) {
      svg.appendChild(
        createSvgElement('rect', {
          x: cb.x - 19,
          y: cb.y - 9,
          width: 38,
          height: 18,
          rx: 9,
          class: 'svg-cut-badge-bg',
        })
      );
      const t = createSvgElement('text', {
        x: cb.x,
        y: cb.y + 4,
        'text-anchor': 'middle',
        class: 'svg-cut-badge-text',
      });
      t.textContent = 'CUT';
      svg.appendChild(t);
    }

    // Draw dual-badge nodes
    const halfW = nodeWidth / 2;
    const halfH = nodeHeight / 2;
    const badgeMargin = 4;
    const badgeGap = 4;
    const badgeW = (nodeWidth - badgeMargin * 2 - badgeGap) / 2;
    const rightBadgeX = badgeMargin + badgeW + badgeGap;

    for (const n of layout.nodes) {
      const classes = ['treap-node'];
      if (n.depth === 0) classes.push('is-root');
      if (highlightedKey !== null && n.key === highlightedKey) classes.push('is-selected');
      if (cutKeys.has(n.key)) classes.push('is-cut-node');
      if (partitionSide === 'left') {
        classes.push('is-left');
      } else if (partitionSide === 'right') {
        classes.push('is-right');
      } else if (previewThreshold !== null) {
        classes.push(n.key <= previewThreshold ? 'is-left' : 'is-right');
      }

      const g = createSvgElement('g', {
        class: classes.join(' '),
        transform: `translate(${n.x - halfW}, ${n.y - halfH})`,
        role: 'button',
        tabindex: '0',
        'aria-label': `Key ${formatNumber(n.key)}, priority ${formatNumber(n.priority)}, subtree size ${n.size}${n.label ? `, grant ${n.label}` : ''}`,
      });

      // Outer node shell
      g.appendChild(
        createSvgElement('rect', {
          x: 0,
          y: 0,
          width: nodeWidth,
          height: nodeHeight,
          rx: 12,
          class: 'node-shell',
        })
      );

      // Root tag pill above depth 0
      if (n.depth === 0) {
        g.appendChild(
          createSvgElement('rect', {
            x: halfW - 22,
            y: -22,
            width: 44,
            height: 15,
            rx: 7.5,
            class: 'node-root-pill',
          })
        );
        const rootText = createSvgElement('text', {
          x: halfW,
          y: -11,
          'text-anchor': 'middle',
          class: 'node-root-text',
        });
        rootText.textContent = 'ROOT';
        g.appendChild(rootText);
      }

      // Optional grant label header strip
      if (n.label) {
        const lbl = createSvgElement('text', {
          x: halfW,
          y: 12.5,
          'text-anchor': 'middle',
          class: 'node-label-text',
        });
        lbl.textContent = truncateText(n.label, 12);
        g.appendChild(lbl);
      }

      const badgeY = n.label ? 17 : 10;
      const badgeH = n.label ? 30 : 35;

      // Left dual badge: BST Key
      g.appendChild(
        createSvgElement('rect', {
          x: badgeMargin,
          y: badgeY,
          width: badgeW,
          height: badgeH,
          rx: 8,
          class: 'node-badge-key',
        })
      );
      const kCap = createSvgElement('text', {
        x: badgeMargin + badgeW / 2,
        y: badgeY + 10,
        'text-anchor': 'middle',
        class: 'node-badge-cap',
      });
      kCap.textContent = 'KEY';
      const kVal = createSvgElement('text', {
        x: badgeMargin + badgeW / 2,
        y: badgeY + (n.label ? 24 : 26),
        'text-anchor': 'middle',
        class: 'node-badge-val',
      });
      kVal.textContent = truncateText(formatNumber(n.key), 7);
      g.append(kCap, kVal);

      // Right dual badge: Heap Priority
      g.appendChild(
        createSvgElement('rect', {
          x: rightBadgeX,
          y: badgeY,
          width: badgeW,
          height: badgeH,
          rx: 8,
          class: 'node-badge-prio',
        })
      );
      const pCap = createSvgElement('text', {
        x: rightBadgeX + badgeW / 2,
        y: badgeY + 10,
        'text-anchor': 'middle',
        class: 'node-badge-cap',
      });
      pCap.textContent = 'PRI';
      const pVal = createSvgElement('text', {
        x: rightBadgeX + badgeW / 2,
        y: badgeY + (n.label ? 24 : 26),
        'text-anchor': 'middle',
        class: 'node-badge-val',
      });
      pVal.textContent = truncateText(formatNumber(n.priority), 7);
      g.append(pCap, pVal);

      // Subtree size pill overlapping bottom center
      const szStr = `sz=${n.size}`;
      const szW = Math.max(40, szStr.length * 6.4 + 12);
      g.appendChild(
        createSvgElement('rect', {
          x: halfW - szW / 2,
          y: nodeHeight - 8,
          width: szW,
          height: 16,
          rx: 8,
          class: 'node-size-pill',
        })
      );
      const szText = createSvgElement('text', {
        x: halfW,
        y: nodeHeight + 3.5,
        'text-anchor': 'middle',
        class: 'node-size-text',
      });
      szText.textContent = szStr;
      g.appendChild(szText);

      const handleSelect = () => selectKey(n.key, n);
      g.addEventListener('click', handleSelect);
      g.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          handleSelect();
        }
      });

      svg.appendChild(g);
    }
  }

  function renderInorderStrip() {
    els.inorderStrip.textContent = '';
    const previewThreshold = parseOptionalThreshold();

    const entries = activeSplit
      ? [
          ...activeSplit.left.toArray().map((e) => ({ ...e, side: 'left' })),
          ...activeSplit.right.toArray().map((e) => ({ ...e, side: 'right' })),
        ]
      : treap.toArray().map((e) => ({
          ...e,
          side:
            previewThreshold === null ? null : e.key <= previewThreshold ? 'left' : 'right',
        }));

    if (entries.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'inorder-empty';
      empty.textContent = 'No grant plots indexed yet.';
      els.inorderStrip.appendChild(empty);
      return;
    }

    let insertedDivider = false;
    entries.forEach((entry, idx) => {
      if (
        previewThreshold !== null &&
        !insertedDivider &&
        idx > 0 &&
        entries[idx - 1].side === 'left' &&
        entry.side === 'right'
      ) {
        insertedDivider = true;
        const divider = document.createElement('span');
        divider.className = 'inorder-split-marker';
        divider.textContent = `| τ=${formatNumber(previewThreshold)}`;
        els.inorderStrip.appendChild(divider);
      }

      const chip = document.createElement('button');
      chip.type = 'button';
      const chipClasses = ['inorder-chip'];
      if (entry.side === 'left') chipClasses.push('chip-left');
      if (entry.side === 'right') chipClasses.push('chip-right');
      if (highlightedKey !== null && entry.key === highlightedKey) {
        chipClasses.push('chip-selected');
      }
      chip.className = chipClasses.join(' ');

      const rankEl = document.createElement('span');
      rankEl.className = 'chip-rank';
      rankEl.textContent = `#${idx + 1}`;
      const keyEl = document.createElement('span');
      keyEl.className = 'chip-key';
      keyEl.textContent = formatNumber(entry.key);
      const prioEl = document.createElement('span');
      prioEl.className = 'chip-prio';
      prioEl.textContent = `p:${formatNumber(entry.priority)}`;

      chip.append(rankEl, keyEl, prioEl);
      chip.addEventListener('click', () => selectKey(entry.key, entry));
      els.inorderStrip.appendChild(chip);
    });
  }

  function renderSplitPreview() {
    if (activeSplit) {
      els.splitPreview.textContent = `Active split at τ = ${formatNumber(activeSplit.threshold)} · Left: ${activeSplit.left.size} plots (≤ τ) · Right: ${activeSplit.right.size} plots (> τ). Click Merge Back to rejoin.`;
      return;
    }
    const raw = els.splitKey.value.trim();
    if (!raw) {
      els.splitPreview.textContent = 'Enter a threshold τ to highlight the split boundary and cut edges.';
      return;
    }
    const threshold = Number(raw);
    if (!Number.isFinite(threshold)) {
      els.splitPreview.textContent = 'Enter a valid finite number for threshold τ.';
      return;
    }
    const info = treap.previewSplit(threshold);
    els.splitPreview.textContent = `Preview τ = ${formatNumber(threshold)}: ${info.leftCount} left (≤ τ) · ${info.rightCount} right (> τ) · ${info.cutEdges} cut edge${info.cutEdges === 1 ? '' : 's'} · ${info.pathSteps} descent step${info.pathSteps === 1 ? '' : 's'}.`;
  }

  function render() {
    const mode = currentHeapMode();
    const isMax = mode === 'max';
    els.modeMaxBtn.classList.toggle('active', isMax);
    els.modeMaxBtn.setAttribute('aria-pressed', String(isMax));
    els.modeMinBtn.classList.toggle('active', !isMax);
    els.modeMinBtn.setAttribute('aria-pressed', String(!isMax));

    const totalSize = activeSplit ? activeSplit.left.size + activeSplit.right.size : treap.size;
    const heightVal = activeSplit
      ? Math.max(activeSplit.left.height, activeSplit.right.height)
      : treap.height;
    const ideal = idealHeight(totalSize);

    els.statSize.textContent = String(totalSize);
    els.statHeight.textContent = totalSize === 0 ? '0' : `${heightVal} / ${ideal}`;

    if (activeSplit) {
      const lRoot = activeSplit.left.root;
      const rRoot = activeSplit.right.root;
      els.statRoot.textContent = `${lRoot ? formatNumber(lRoot.key) : '∅'} | ${rRoot ? formatNumber(rRoot.key) : '∅'}`;
    } else if (treap.root) {
      els.statRoot.textContent = `k=${formatNumber(treap.root.key)} p=${formatNumber(treap.root.priority)}`;
    } else {
      els.statRoot.textContent = '∅';
    }

    const inv = combineInvariants();
    els.statInvariant.textContent = inv.valid ? 'PASS' : 'FAIL';
    els.statInvariant.className = `metric-val ${inv.valid ? 'metric-pass' : 'metric-fail'}`;
    const flags = [
      inv.bstValid ? 'BST ✓' : 'BST ✕',
      inv.heapValid ? `${mode.toUpperCase()}-HEAP ✓` : `${mode.toUpperCase()}-HEAP ✕`,
      inv.sizeValid ? 'SZ ✓' : 'SZ ✕',
    ];
    els.statInvariantSub.textContent = flags.join(' · ');

    els.mergeBtn.disabled = !activeSplit;
    els.splitBtn.disabled = Boolean(activeSplit);

    if (activeSplit) {
      els.singleView.classList.add('hidden');
      els.splitView.classList.remove('hidden');
      const tStr = formatNumber(activeSplit.threshold);
      els.leftThresholdTag.textContent = `Left Partition (keys ≤ ${tStr})`;
      els.rightThresholdTag.textContent = `Right Partition (keys > ${tStr})`;
      els.leftCountBadge.textContent = `${activeSplit.left.size} plot${activeSplit.left.size === 1 ? '' : 's'}`;
      els.rightCountBadge.textContent = `${activeSplit.right.size} plot${activeSplit.right.size === 1 ? '' : 's'}`;
      els.splitDividerLabel.textContent = `τ = ${tStr}`;
      drawTreapSvg(els.leftSvg, activeSplit.left, {
        partitionSide: 'left',
        emptyText: `No plots ≤ ${tStr}`,
      });
      drawTreapSvg(els.rightSvg, activeSplit.right, {
        partitionSide: 'right',
        emptyText: `No plots > ${tStr}`,
      });
    } else {
      els.splitView.classList.add('hidden');
      els.singleView.classList.remove('hidden');
      drawTreapSvg(els.mainSvg, treap, {
        previewThreshold: parseOptionalThreshold(),
        emptyText: 'Empty treap — insert a grant plot or click Load Demo',
      });
    }

    renderSplitPreview();
    renderInorderStrip();
  }

  function handleModeSwitch(newMode) {
    if (currentHeapMode() === newMode) return;
    if (activeSplit) {
      activeSplit.left.rebuildWithHeapMode(newMode);
      activeSplit.right.rebuildWithHeapMode(newMode);
    } else {
      treap.rebuildWithHeapMode(newMode);
    }
    pushLog('MODE', `Rebalanced treap under ${newMode}-heap priority ordering.`, 'info');
    setNotice(`Switched to ${newMode}-heap ordering while preserving all BST keys and labels.`, 'success');
    render();
  }

  els.modeMaxBtn.addEventListener('click', () => handleModeSwitch('max'));
  els.modeMinBtn.addEventListener('click', () => handleModeSwitch('min'));

  els.insertForm.addEventListener('submit', (evt) => {
    evt.preventDefault();
    const rawKey = els.insertKey.value.trim();
    const key = Number(rawKey);
    if (!rawKey || !Number.isFinite(key)) {
      setNotice('Please enter a valid finite numeric key to insert.', 'warn');
      els.insertKey.focus();
      return;
    }

    const rawPriority = els.insertPriority.value.trim();
    let priority;
    if (rawPriority !== '') {
      priority = Number(rawPriority);
      if (!Number.isFinite(priority)) {
        setNotice('Priority must be a finite number (or leave blank for random).', 'warn');
        els.insertPriority.focus();
        return;
      }
    }

    const rawLabel = els.insertLabel.value.trim();
    const label = rawLabel ? rawLabel : null;

    ensureUnifiedForMutation(`insert(${formatNumber(key)})`);
    const res = treap.insert(key, priority, label);
    highlightedKey = res.key;
    const action = res.updated ? 'Updated' : 'Inserted';
    const msg = `${action} key=${formatNumber(res.key)} with priority=${formatNumber(res.priority)}${res.label ? ` (${res.label})` : ''}. Size=${res.size}.`;
    pushLog(res.updated ? 'UPDATE' : 'INSERT', msg, 'success');
    setNotice(msg, 'success');
    els.insertPriority.value = '';
    els.insertLabel.value = '';
    render();
  });

  els.eraseForm.addEventListener('submit', (evt) => {
    evt.preventDefault();
    const rawKey = els.eraseKey.value.trim();
    const key = Number(rawKey);
    if (!rawKey || !Number.isFinite(key)) {
      setNotice('Please enter a valid finite numeric key to erase.', 'warn');
      els.eraseKey.focus();
      return;
    }

    ensureUnifiedForMutation(`erase(${formatNumber(key)})`);
    const removed = treap.erase(key);
    if (removed) {
      if (highlightedKey === key) highlightedKey = null;
      const msg = `Erased key=${formatNumber(key)} via subtree merge. Size=${treap.size}.`;
      pushLog('ERASE', msg, 'warn');
      setNotice(msg, 'success');
    } else {
      const msg = `Key=${formatNumber(key)} was not found in the treap.`;
      pushLog('ERASE', msg, 'muted');
      setNotice(msg, 'warn');
    }
    render();
  });

  els.kthForm.addEventListener('submit', (evt) => {
    evt.preventDefault();
    const rawK = els.kthInput.value.trim();
    const k = Number(rawK);
    const totalSize = activeSplit ? activeSplit.left.size + activeSplit.right.size : treap.size;
    if (!rawK || !Number.isInteger(k) || k < 1) {
      els.kthResult.textContent = 'Invalid rank';
      setNotice('Enter a positive integer rank k (1 ≤ k ≤ n).', 'warn');
      els.kthInput.focus();
      return;
    }

    let entry = null;
    if (!activeSplit) {
      entry = treap.kthElement(k);
    } else if (k <= activeSplit.left.size) {
      entry = activeSplit.left.kthElement(k);
    } else {
      entry = activeSplit.right.kthElement(k - activeSplit.left.size);
    }

    if (!entry) {
      els.kthResult.textContent = `Out of range (n=${totalSize})`;
      setNotice(`Rank k=${k} is out of bounds for ${totalSize} indexed plot${totalSize === 1 ? '' : 's'}.`, 'warn');
      pushLog('KTH', `k=${k} out of range (n=${totalSize}).`, 'muted');
      return;
    }

    highlightedKey = entry.key;
    const summary = `#${k} → k=${formatNumber(entry.key)}, p=${formatNumber(entry.priority)}${entry.label ? ` (${entry.label})` : ''}`;
    els.kthResult.textContent = summary;
    pushLog('KTH', `Found ${summary} using subtree sizes.`, 'info');
    setNotice(`Order statistic lookup succeeded: ${summary}.`, 'success');
    render();
  });

  els.splitKey.addEventListener('input', () => {
    if (!activeSplit) {
      render();
    }
  });

  els.splitForm.addEventListener('submit', (evt) => {
    evt.preventDefault();
    if (activeSplit) return;
    const rawThreshold = els.splitKey.value.trim();
    const threshold = Number(rawThreshold);
    if (!rawThreshold || !Number.isFinite(threshold)) {
      setNotice('Enter a valid finite split threshold τ.', 'warn');
      els.splitKey.focus();
      return;
    }
    const { left, right } = treap.split(threshold);
    activeSplit = { threshold, left, right };
    const msg = `Split treap at τ=${formatNumber(threshold)} → Left (${left.size}) | Right (${right.size}).`;
    pushLog('SPLIT', msg, 'warn');
    setNotice(`${msg} Click Merge Back to recombine.`, 'success');
    render();
  });

  els.mergeBtn.addEventListener('click', () => {
    if (!activeSplit) return;
    const { threshold, left, right } = activeSplit;
    const merged = new NonprofitImpactTreap({ heapMode: left.heapMode });
    merged.merge(left, right);
    treap = merged;
    activeSplit = null;
    const msg = `Merged partitions around τ=${formatNumber(threshold)} back into unified treap (${treap.size} plots).`;
    pushLog('MERGE', msg, 'success');
    setNotice(msg, 'success');
    render();
  });

  els.randomInsertBtn.addEventListener('click', () => {
    ensureUnifiedForMutation('random insert');
    const existingKeys = new Set(treap.toArray().map((e) => e.key));
    let key = 50 + Math.floor(Math.random() * 940);
    let attempts = 0;
    while (existingKeys.has(key) && attempts < 50) {
      key = 50 + Math.floor(Math.random() * 940);
      attempts += 1;
    }
    const label = EXTRA_GRANT_LABELS[randomCounter % EXTRA_GRANT_LABELS.length];
    randomCounter += 1;
    const priority = Math.floor(Math.random() * 98) + 1;
    const res = treap.insert(key, priority, label);
    highlightedKey = res.key;
    const msg = `Inserted random grant key=${res.key}, p=${res.priority} (${label}).`;
    pushLog('RANDOM', msg, 'success');
    setNotice(msg, 'success');
    render();
  });

  els.loadDemoBtn.addEventListener('click', () => {
    const mode = currentHeapMode();
    treap = createDemoTreap(mode);
    activeSplit = null;
    highlightedKey = null;
    els.kthResult.textContent = '—';
    els.splitKey.value = '500';
    pushLog('RESET', `Loaded ${DEMO_GRANTS.length} TerraInitia reforestation grants (${mode}-heap).`, 'info');
    setNotice(`Loaded ${DEMO_GRANTS.length} TerraInitia grants with split preview at τ = 500.`, 'info');
    render();
  });

  els.clearBtn.addEventListener('click', () => {
    treap.clear();
    activeSplit = null;
    highlightedKey = null;
    els.kthResult.textContent = '—';
    els.splitKey.value = '';
    pushLog('CLEAR', 'Cleared all grant nodes from treap.', 'warn');
    setNotice('Treap cleared (0 indexed grants).', 'warn');
    render();
  });

  // Initial preview highlights the balanced boundary between Borneo-C7 (480) and Kelp-Pac3 (610)
  els.splitKey.value = '500';
  pushLog('INIT', `Loaded ${DEMO_GRANTS.length} TerraInitia grants into max-heap treap.`, 'info');
  render();
}

if (typeof document !== 'undefined') {
  initVisualizer();
}
