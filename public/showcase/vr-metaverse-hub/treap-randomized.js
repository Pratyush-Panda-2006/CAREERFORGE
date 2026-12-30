/**
 * VR Metaverse Hub — Randomized Treap (BST + Min/Max-Heap) Balanced Index
 *
 * Implements an in-memory treap over finite numeric spatial shard keys with:
 * - O(log n) expected insert(key, priority, label?)
 * - O(log n) expected erase(key)
 * - O(log n) expected split(key) -> { left (<= key), right (> key) }
 * - O(log n) expected merge(left, right)
 * - O(log n) expected kthElement(k) (1-indexed order statistic)
 * - Exact subtree-size maintenance and zero epsilon-based float splits
 */

const VALID_HEAP_MODES = new Set(['max', 'min']);
const MAX_RANDOM_PRIORITY = 99999;
const MAX_LOG_ENTRIES = 36;
const SVG_NS = 'http://www.w3.org/2000/svg';

export const DEMO_SHARDS = Object.freeze([
  Object.freeze({ key: 120, priority: 44, label: 'Spawn-Pad' }),
  Object.freeze({ key: 240, priority: 82, label: 'Sky-Atrium' }),
  Object.freeze({ key: 360, priority: 58, label: 'Echo-Vault' }),
  Object.freeze({ key: 480, priority: 95, label: 'Nexus-Core' }),
  Object.freeze({ key: 610, priority: 37, label: 'Holo-Deck' }),
  Object.freeze({ key: 740, priority: 88, label: 'Orbit-Dock' }),
  Object.freeze({ key: 860, priority: 64, label: 'Arena-IX' }),
  Object.freeze({ key: 980, priority: 29, label: 'Pulse-Grid' }),
]);

const EXTRA_SHARD_LABELS = Object.freeze([
  'Portal-V', 'Nova-Hub', 'Prism-Bay', 'Zen-Dome', 'Voxel-Lab',
  'Drift-Gate', 'Aether-Pod', 'Sync-Tower', 'Cyber-Pier', 'Warp-Arch',
  'Mesh-Hall', 'Relay-One', 'Cortex-Rim', 'Flux-Plinth', 'Quanta-Loft',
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

export class VrMetaverseHubTreap {
  /**
   * @param {object} [options]
   * @param {'max' | 'min'} [options.heapMode='max'] Priority heap discipline.
   * @param {() => number} [options.rng=Math.random] PRNG function returning finite numbers.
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
   * Avoids floating-point epsilon adjustments during duplicate-key updates.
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
    const treap = new VrMetaverseHubTreap({ heapMode: this.heapMode, rng: this._rng });
    treap.root = root;
    return treap;
  }

  _extractRoot(source, argName) {
    if (source === null || source === undefined) return null;
    if (source instanceof VrMetaverseHubTreap) {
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
    throw new TypeError(`${argName} must be a VrMetaverseHubTreap, TreapNode, or null.`);
  }

  /**
   * Inserts a key with an optional explicit priority (auto-randomized if omitted).
   * If `key` already exists, replaces its priority (and label when provided).
   */
  insert(key, priority, label = null) {
    this._assertFiniteNumber(key, 'key');
    const resolvedPriority =
      priority === undefined || priority === null ? this._generatePriority() : priority;
    this._assertFiniteNumber(resolvedPriority, 'priority');

    const [less, ge] = this._splitLt(this.root, key);
    const [equal, greater] = this._splitLe(ge, key);
    const updated = Boolean(equal);
    const resolvedLabel = label !== null && label !== undefined ? label : (equal ? equal.label : null);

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
   * Removes `key` from the treap in O(log n) expected time.
   * Returns true if a node was removed, false if the key was absent.
   */
  erase(key) {
    this._assertFiniteNumber(key, 'key');
    const result = this._eraseNode(this.root, key);
    this.root = result.node;
    return result.removed;
  }

  /**
   * Splits this treap around threshold `key` in O(log n) expected time.
   * Returns `{ left, right }` where `left` holds keys <= `key` and `right` holds keys > `key`.
   * Ownership of nodes transfers to the returned partitions (`this.root` becomes null).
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
   * Stores the merged tree in `this`, clears wrapper references to prevent aliasing, and returns `this`.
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

    if (left instanceof VrMetaverseHubTreap) left.root = null;
    if (right instanceof VrMetaverseHubTreap) right.root = null;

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
   * Finds `key` in O(log n) expected time.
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
   * Returns all entries sorted by ascending key.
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
   * Re-organizes existing entries under a new heap mode ('max' or 'min').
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
   * Non-destructive inspection of how a split at `threshold` would partition this treap.
   */
  previewSplit(threshold) {
    this._assertFiniteNumber(threshold, 'threshold');
    let curr = this.root;
    let leftCount = 0;
    let cutEdges = 0;
    let maxLeftKey = null;
    let minRightKey = null;

    while (curr) {
      if (curr.key <= threshold) {
        leftCount += this._nodeSize(curr.left) + 1;
        maxLeftKey = maxLeftKey === null ? curr.key : Math.max(maxLeftKey, curr.key);
        if (curr.right) cutEdges += 1;
        curr = curr.right;
      } else {
        minRightKey = minRightKey === null ? curr.key : Math.min(minRightKey, curr.key);
        if (curr.left) cutEdges += 1;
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
    };
  }

  /**
   * Verifies strict BST key ordering, heap priority ordering, and exact subtree sizes.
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
   * Computes non-overlapping SVG coordinates using inorder x-rank and depth y-rank.
   */
  computeLayout(options = {}) {
    const {
      nodeWidth = 84,
      nodeHeight = 56,
      gapX = 96,
      gapY = 92,
      padX = 56,
      padY = 52,
    } = options;

    if (!this.root) {
      return { nodes: [], edges: [], width: 320, height: 180 };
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
        const childItem = nodeToLayout.get(node.left);
        edges.push({ from: parentItem, to: childItem, side: 'left' });
      }
      if (node.right) {
        const childItem = nodeToLayout.get(node.right);
        edges.push({ from: parentItem, to: childItem, side: 'right' });
      }
    }

    const width = Math.max(360, padX * 2 + Math.max(1, rankIndex - 1) * gapX + nodeWidth);
    const height = Math.max(220, padY * 2 + maxDepth * gapY + nodeHeight);

    return { nodes, edges, width, height };
  }
}

export function createDemoTreap(heapMode = 'max', rng = Math.random) {
  const treap = new VrMetaverseHubTreap({ heapMode, rng });
  for (const shard of DEMO_SHARDS) {
    treap.insert(shard.key, shard.priority, shard.label);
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
  let lastNotice = { text: 'Loaded 8 XR spatial shards into a randomized max-heap treap.', tone: 'info' };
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
    lastNotice = { text, tone };
    els.statusBanner.textContent = text;
    els.statusBanner.className = `status-banner tone-${tone}`;
  }

  function getPreviewThreshold() {
    if (activeSplit) return activeSplit.threshold;
    const raw = els.splitKey.value.trim();
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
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
    const merged = new VrMetaverseHubTreap({ heapMode: activeSplit.left.heapMode });
    merged.merge(activeSplit.left, activeSplit.right);
    treap = merged;
    activeSplit = null;
    pushLog('MERGE', `Auto-merged partitions before ${actionLabel}.`, 'info');
    return true;
  }

  function drawTreapSvg(svg, targetTreap, options = {}) {
    const {
      previewThreshold = null,
      partitionSide = null,
      emptyText = 'Empty treap (0 nodes)',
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

    const nodeWidth = 84;
    const nodeHeight = 54;
    const layout = targetTreap.computeLayout({
      nodeWidth,
      nodeHeight,
      gapX: 98,
      gapY: 94,
      padX: 52,
      padY: 48,
    });

    svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);

    // Subtle horizontal level guide lines
    const maxDepth = layout.nodes.reduce((acc, n) => Math.max(acc, n.depth), 0);
    for (let d = 0; d <= maxDepth; d += 1) {
      const ly = 48 + d * 94 + nodeHeight / 2;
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
        y: ly - 10,
        class: 'svg-depth-label',
      });
      dLabel.textContent = `d${d}`;
      svg.appendChild(dLabel);
    }

    // Split threshold vertical boundary guide in single-tree preview mode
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
      if (lastLeftX !== null && firstRightX !== null) {
        const bx = (lastLeftX + firstRightX) / 2;
        svg.appendChild(
          createSvgElement('line', {
            x1: bx,
            y1: 14,
            x2: bx,
            y2: layout.height - 14,
            class: 'svg-split-line',
          })
        );
        const tagStr = `τ = ${formatNumber(previewThreshold)}`;
        const tagW = Math.max(72, Math.ceil(tagStr.length * 6.8 + 18));
        const tag = createSvgElement('rect', {
          x: bx - tagW / 2,
          y: 8,
          width: tagW,
          height: 20,
          rx: 10,
          class: 'svg-split-tag-bg',
        });
        const tagText = createSvgElement('text', {
          x: bx,
          y: 22,
          'text-anchor': 'middle',
          class: 'svg-split-tag-text',
        });
        tagText.textContent = tagStr;
        svg.append(tag, tagText);
      }
    }

    // Edges
    for (const edge of layout.edges) {
      const startX = edge.from.x;
      const startY = edge.from.y + nodeHeight / 2 - 2;
      const endX = edge.to.x;
      const endY = edge.to.y - nodeHeight / 2 + 2;
      const midY = (startY + endY) / 2;

      const isCutEdge =
        previewThreshold !== null &&
        partitionSide === null &&
        (edge.from.key <= previewThreshold) !== (edge.to.key <= previewThreshold);

      const d = `M ${startX} ${startY} C ${startX} ${midY}, ${endX} ${midY}, ${endX} ${endY}`;
      svg.appendChild(
        createSvgElement('path', {
          d,
          class: isCutEdge ? 'treap-edge is-cut' : 'treap-edge',
        })
      );
    }

    // Dual-badge nodes
    for (const n of layout.nodes) {
      const groupClasses = ['treap-node'];
      if (partitionSide === 'left' || (partitionSide === null && previewThreshold !== null && n.key <= previewThreshold)) {
        groupClasses.push('split-left');
      } else if (partitionSide === 'right' || (partitionSide === null && previewThreshold !== null && n.key > previewThreshold)) {
        groupClasses.push('split-right');
      }
      if (highlightedKey !== null && n.key === highlightedKey) {
        groupClasses.push('is-highlighted');
      }

      const g = createSvgElement('g', {
        class: groupClasses.join(' '),
        transform: `translate(${n.x - nodeWidth / 2}, ${n.y - nodeHeight / 2})`,
        tabindex: '0',
        role: 'button',
        'aria-label': `Key ${n.key}, Priority ${n.priority}, Subtree size ${n.size}${n.label ? `, ${n.label}` : ''}`,
      });

      // Highlight halo ring
      if (highlightedKey !== null && n.key === highlightedKey) {
        g.appendChild(
          createSvgElement('rect', {
            x: -5,
            y: -5,
            width: nodeWidth + 10,
            height: nodeHeight + 10,
            rx: 15,
            class: 'node-halo',
          })
        );
      }

      // Main card shell
      g.appendChild(
        createSvgElement('rect', {
          x: 0,
          y: 0,
          width: nodeWidth,
          height: nodeHeight,
          rx: 11,
          class: 'node-shell',
        })
      );

      // Top BST key band
      g.appendChild(
        createSvgElement('rect', {
          x: 3,
          y: 3,
          width: nodeWidth - 6,
          height: 24,
          rx: 8,
          class: 'node-key-band',
        })
      );

      const keyText = createSvgElement('text', {
        x: nodeWidth / 2,
        y: 19,
        'text-anchor': 'middle',
        class: 'node-key-text',
      });
      keyText.textContent = `K:${formatNumber(n.key)}`;
      g.appendChild(keyText);

      // Bottom heap priority band
      g.appendChild(
        createSvgElement('rect', {
          x: 3,
          y: 29,
          width: nodeWidth - 6,
          height: 22,
          rx: 7,
          class: 'node-prio-band',
        })
      );

      const prioText = createSvgElement('text', {
        x: nodeWidth / 2,
        y: 44,
        'text-anchor': 'middle',
        class: 'node-prio-text',
      });
      prioText.textContent = `P:${formatNumber(n.priority)}`;
      g.appendChild(prioText);

      // Subtree size pill (floating top-right corner)
      const szTextStr = `sz:${n.size}`;
      const pillW = Math.max(30, szTextStr.length * 6 + 10);
      g.appendChild(
        createSvgElement('rect', {
          x: nodeWidth - pillW + 8,
          y: -11,
          width: pillW,
          height: 18,
          rx: 9,
          class: 'node-size-pill',
        })
      );
      const szText = createSvgElement('text', {
        x: nodeWidth - pillW / 2 + 8,
        y: 1.5,
        'text-anchor': 'middle',
        class: 'node-size-text',
      });
      szText.textContent = szTextStr;
      g.appendChild(szText);

      // Optional shard label below card
      if (n.label) {
        const lbl = createSvgElement('text', {
          x: nodeWidth / 2,
          y: nodeHeight + 14,
          'text-anchor': 'middle',
          class: 'node-shard-label',
        });
        lbl.textContent = n.label;
        g.appendChild(lbl);
      }

      const selectNode = () => {
        els.eraseKey.value = formatNumber(n.key);
        els.splitKey.value = formatNumber(n.key);
        els.insertKey.value = formatNumber(n.key);
        els.kthInput.value = String(n.rank);
        highlightedKey = n.key;
        setNotice(
          `Selected shard key=${formatNumber(n.key)} (priority=${formatNumber(n.priority)}, rank=#${n.rank}, subtree sz=${n.size}${n.label ? `, ${n.label}` : ''}).`,
          'info'
        );
        render();
      };

      g.addEventListener('click', selectNode);
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectNode();
        }
      });

      svg.appendChild(g);
    }
  }

  function renderInorderStrip(previewThreshold) {
    els.inorderStrip.textContent = '';
    const entries = activeSplit
      ? [
          ...activeSplit.left.toArray().map((e) => ({ ...e, side: 'left' })),
          ...activeSplit.right.toArray().map((e) => ({ ...e, side: 'right' })),
        ]
      : treap.toArray().map((e) => ({
          ...e,
          side: previewThreshold === null ? null : e.key <= previewThreshold ? 'left' : 'right',
        }));

    if (entries.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'inorder-empty';
      empty.textContent = '∅ No keys indexed.';
      els.inorderStrip.appendChild(empty);
      return;
    }

    let insertedDivider = false;
    entries.forEach((entry, idx) => {
      if (!insertedDivider && previewThreshold !== null && entry.side === 'right') {
        const div = document.createElement('span');
        div.className = 'inorder-split-divider';
        div.textContent = `| τ=${formatNumber(previewThreshold)} |`;
        els.inorderStrip.appendChild(div);
        insertedDivider = true;
      }

      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'inorder-chip';
      if (entry.side === 'left') chip.classList.add('is-left');
      if (entry.side === 'right') chip.classList.add('is-right');
      if (highlightedKey !== null && entry.key === highlightedKey) chip.classList.add('is-highlighted');

      const rankSpan = document.createElement('span');
      rankSpan.className = 'chip-rank';
      rankSpan.textContent = `#${idx + 1}`;
      const valSpan = document.createElement('span');
      valSpan.className = 'chip-val';
      valSpan.textContent = `${formatNumber(entry.key)}:${formatNumber(entry.priority)}`;
      chip.append(rankSpan, valSpan);

      chip.addEventListener('click', () => {
        highlightedKey = entry.key;
        els.kthInput.value = String(idx + 1);
        els.eraseKey.value = formatNumber(entry.key);
        els.splitKey.value = formatNumber(entry.key);
        render();
      });

      els.inorderStrip.appendChild(chip);
    });
  }

  function render() {
    const mode = activeSplit ? activeSplit.left.heapMode : treap.heapMode;
    els.modeMaxBtn.classList.toggle('active', mode === 'max');
    els.modeMinBtn.classList.toggle('active', mode === 'min');
    els.modeMaxBtn.setAttribute('aria-pressed', String(mode === 'max'));
    els.modeMinBtn.setAttribute('aria-pressed', String(mode === 'min'));

    const inv = combineInvariants();
    const totalSize = activeSplit ? activeSplit.left.size + activeSplit.right.size : treap.size;
    const totalHeight = activeSplit
      ? Math.max(activeSplit.left.height, activeSplit.right.height)
      : treap.height;

    els.statSize.textContent = String(totalSize);
    els.statHeight.textContent = totalSize === 0 ? '0' : `${totalHeight} / ~${idealHeight(totalSize)}`;

    if (activeSplit) {
      els.statRoot.textContent = `${activeSplit.left.size}L | ${activeSplit.right.size}R`;
    } else if (treap.root) {
      els.statRoot.textContent = `K:${formatNumber(treap.root.key)} P:${formatNumber(treap.root.priority)}`;
    } else {
      els.statRoot.textContent = '∅';
    }

    els.statInvariant.textContent = inv.valid ? 'PASS' : 'FAIL';
    els.statInvariant.className = inv.valid ? 'metric-val metric-pass' : 'metric-val metric-fail';
    els.statInvariantSub.textContent = inv.valid
      ? `BST · ${mode.toUpperCase()}-HEAP · SZ`
      : inv.errors[0] || 'Invariant mismatch';

    const previewThreshold = getPreviewThreshold();

    if (!activeSplit && previewThreshold !== null) {
      const info = treap.previewSplit(previewThreshold);
      els.splitPreview.textContent =
        `Preview τ=${formatNumber(info.threshold)}: ${info.leftCount} left (≤) · ${info.rightCount} right (>) · ${info.cutEdges} cut edge(s)`;
    } else if (activeSplit) {
      els.splitPreview.textContent =
        `Split active at τ=${formatNumber(activeSplit.threshold)}: ${activeSplit.left.size} left · ${activeSplit.right.size} right`;
    } else {
      els.splitPreview.textContent = 'Enter a threshold τ to highlight the split boundary.';
    }

    els.mergeBtn.disabled = !activeSplit;
    els.splitBtn.disabled = Boolean(activeSplit);

    if (activeSplit) {
      els.singleView.classList.add('hidden');
      els.splitView.classList.remove('hidden');
      const tStr = formatNumber(activeSplit.threshold);
      els.leftThresholdTag.textContent = `Keys ≤ ${tStr}`;
      els.rightThresholdTag.textContent = `Keys > ${tStr}`;
      els.leftCountBadge.textContent = `${activeSplit.left.size} node${activeSplit.left.size === 1 ? '' : 's'}`;
      els.rightCountBadge.textContent = `${activeSplit.right.size} node${activeSplit.right.size === 1 ? '' : 's'}`;
      els.splitDividerLabel.textContent = `τ = ${tStr}`;
      drawTreapSvg(els.leftSvg, activeSplit.left, {
        partitionSide: 'left',
        emptyText: `∅ No keys ≤ ${tStr}`,
      });
      drawTreapSvg(els.rightSvg, activeSplit.right, {
        partitionSide: 'right',
        emptyText: `∅ No keys > ${tStr}`,
      });
    } else {
      els.splitView.classList.add('hidden');
      els.singleView.classList.remove('hidden');
      drawTreapSvg(els.mainSvg, treap, {
        previewThreshold,
        emptyText: '∅ Treap is empty — insert a shard or click Load Demo',
      });
    }

    renderInorderStrip(previewThreshold);
    els.statusBanner.textContent = lastNotice.text;
    els.statusBanner.className = `status-banner tone-${lastNotice.tone}`;
  }

  function parseStrictNumber(inputEl, fieldLabel) {
    const raw = inputEl.value.trim();
    if (raw === '') {
      setNotice(`Please enter a numeric ${fieldLabel}.`, 'warn');
      return null;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      setNotice(`${fieldLabel} must be a finite number.`, 'error');
      return null;
    }
    return parsed;
  }

  els.insertForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = parseStrictNumber(els.insertKey, 'key');
    if (key === null) return;

    const prioRaw = els.insertPriority.value.trim();
    let priority;
    if (prioRaw !== '') {
      const parsedPrio = Number(prioRaw);
      if (!Number.isFinite(parsedPrio)) {
        setNotice('Priority must be a finite number (or leave blank for random).', 'error');
        return;
      }
      priority = parsedPrio;
    } else {
      priority = Math.floor(Math.random() * 90) + 10;
    }

    const labelRaw = els.insertLabel.value.trim();
    const label = labelRaw ? labelRaw.slice(0, 14) : null;

    ensureUnifiedForMutation('insert');
    const res = treap.insert(key, priority, label);
    highlightedKey = res.key;
    const action = res.updated ? 'Updated' : 'Inserted';
    const msg = `${action} K:${formatNumber(res.key)} with P:${formatNumber(res.priority)}${res.label ? ` (${res.label})` : ''}. Size=${res.size}.`;
    setNotice(msg, 'success');
    pushLog(res.updated ? 'UPDATE' : 'INSERT', msg, 'success');
    els.insertKey.value = '';
    els.insertPriority.value = '';
    els.insertLabel.value = '';
    render();
  });

  els.eraseForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = parseStrictNumber(els.eraseKey, 'key');
    if (key === null) return;

    ensureUnifiedForMutation('erase');
    const removed = treap.erase(key);
    if (removed) {
      if (highlightedKey === key) highlightedKey = null;
      const msg = `Erased key K:${formatNumber(key)}. Remaining size=${treap.size}.`;
      setNotice(msg, 'success');
      pushLog('ERASE', msg, 'warn');
    } else {
      const msg = `Key K:${formatNumber(key)} was not found in the treap.`;
      setNotice(msg, 'warn');
      pushLog('ERASE', msg, 'warn');
    }
    render();
  });

  els.kthForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = els.kthInput.value.trim();
    const k = Number(raw);
    if (!raw || !Number.isInteger(k) || k < 1) {
      setNotice('k must be a positive integer (1-indexed).', 'warn');
      els.kthResult.textContent = 'Invalid k';
      return;
    }

    let entry = null;
    if (activeSplit) {
      const leftSize = activeSplit.left.size;
      if (k <= leftSize) {
        entry = activeSplit.left.kthElement(k);
      } else {
        entry = activeSplit.right.kthElement(k - leftSize);
      }
    } else {
      entry = treap.kthElement(k);
    }

    if (!entry) {
      const total = activeSplit ? activeSplit.left.size + activeSplit.right.size : treap.size;
      const msg = `k=${k} is out of bounds (valid range: 1..${total}).`;
      els.kthResult.textContent = 'Out of bounds';
      setNotice(msg, 'warn');
      pushLog('KTH', msg, 'warn');
      highlightedKey = null;
    } else {
      highlightedKey = entry.key;
      const msg = `#${k} smallest → K:${formatNumber(entry.key)}, P:${formatNumber(entry.priority)}, sz:${entry.size}${entry.label ? ` (${entry.label})` : ''}.`;
      els.kthResult.textContent = `K:${formatNumber(entry.key)} · P:${formatNumber(entry.priority)}`;
      setNotice(msg, 'info');
      pushLog('KTH', msg, 'info');
    }
    render();
  });

  els.splitKey.addEventListener('input', () => {
    render();
  });

  els.splitForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (activeSplit) {
      setNotice('Partitions are already split. Click Merge Back first to re-split.', 'warn');
      return;
    }
    const threshold = parseStrictNumber(els.splitKey, 'split threshold');
    if (threshold === null) return;

    const { left, right } = treap.split(threshold);
    activeSplit = { threshold, left, right };
    const msg = `Split at τ=${formatNumber(threshold)} → Left (${left.size} keys ≤ τ), Right (${right.size} keys > τ).`;
    setNotice(msg, 'info');
    pushLog('SPLIT', msg, 'info');
    render();
  });

  els.mergeBtn.addEventListener('click', () => {
    if (!activeSplit) return;
    const { threshold, left, right } = activeSplit;
    const leftSize = left.size;
    const rightSize = right.size;
    const merged = new VrMetaverseHubTreap({ heapMode: left.heapMode });
    merged.merge(left, right);
    treap = merged;
    activeSplit = null;
    const msg = `Merged Left(${leftSize}) + Right(${rightSize}) across τ=${formatNumber(threshold)} → total ${treap.size} nodes.`;
    setNotice(msg, 'success');
    pushLog('MERGE', msg, 'success');
    render();
  });

  function switchHeapMode(nextMode) {
    const didMerge = ensureUnifiedForMutation(`switching to ${nextMode}-heap`);
    if (treap.heapMode === nextMode) {
      if (didMerge) {
        setNotice(`Merged partitions back into unified ${nextMode.toUpperCase()}-HEAP treap.`, 'info');
        render();
      }
      return;
    }
    treap.rebuildWithHeapMode(nextMode);
    const msg = `Rebalanced treap as ${nextMode.toUpperCase()}-HEAP (same keys & priorities, height=${treap.height}).`;
    setNotice(msg, 'info');
    pushLog('MODE', msg, 'info');
    render();
  }

  els.modeMaxBtn.addEventListener('click', () => switchHeapMode('max'));
  els.modeMinBtn.addEventListener('click', () => switchHeapMode('min'));

  els.randomInsertBtn.addEventListener('click', () => {
    ensureUnifiedForMutation('random insert');
    let candidate = Math.floor(Math.random() * 980) + 20;
    let attempts = 0;
    while (treap.find(candidate) !== null && attempts < 20) {
      candidate = Math.floor(Math.random() * 980) + 20;
      attempts += 1;
    }
    const priority = Math.floor(Math.random() * 90) + 10;
    const label = EXTRA_SHARD_LABELS[randomCounter % EXTRA_SHARD_LABELS.length];
    randomCounter += 1;
    const res = treap.insert(candidate, priority, label);
    highlightedKey = res.key;
    const msg = `Random shard ${res.label}: K:${res.key}, P:${res.priority}. Size=${res.size}.`;
    setNotice(msg, 'success');
    pushLog('RAND', msg, 'success');
    render();
  });

  els.loadDemoBtn.addEventListener('click', () => {
    const mode = activeSplit ? activeSplit.left.heapMode : treap.heapMode;
    activeSplit = null;
    treap = createDemoTreap(mode);
    highlightedKey = null;
    els.kthResult.textContent = '—';
    const msg = `Reloaded 8 demo spatial shards (${mode.toUpperCase()}-HEAP).`;
    setNotice(msg, 'info');
    pushLog('DEMO', msg, 'info');
    render();
  });

  els.clearBtn.addEventListener('click', () => {
    const mode = activeSplit ? activeSplit.left.heapMode : treap.heapMode;
    activeSplit = null;
    treap = new VrMetaverseHubTreap({ heapMode: mode });
    highlightedKey = null;
    els.kthResult.textContent = '—';
    const msg = 'Cleared treap index (0 nodes).';
    setNotice(msg, 'warn');
    pushLog('CLEAR', msg, 'warn');
    render();
  });

  els.splitKey.value = '500';
  pushLog('INIT', 'Seeded 8 XR spatial shards with live BST + MAX-HEAP invariant checks.', 'info');
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initVisualizer);
  } else {
    initVisualizer();
  }
}
