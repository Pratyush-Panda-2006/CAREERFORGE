/**
 * YIELD MATRIX // Randomized Treap (BST + Min/Max-Heap) Balanced Index
 * Isolated Showcase Module for CAREERFORGE (Issue #8007)
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export class TreapNode {
  constructor(key, priority) {
    this.key = key;
    this.priority = priority;
    this.size = 1;
    this.left = null;
    this.right = null;
  }
}

export class DefiYieldMatrixTreap {
  /**
   * @param {object} [options]
   * @param {'max' | 'min'} [options.mode='max'] Heap ordering mode.
   * @param {() => number} [options.rng=Math.random] Priority generator for randomized inserts.
   */
  constructor(options = {}) {
    const { mode = 'max', rng = Math.random } = options;
    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError(`Unsupported heap mode "${mode}". Expected "max" or "min".`);
    }
    if (typeof rng !== 'function') {
      throw new TypeError('rng option must be a function.');
    }
    this.root = null;
    this._mode = mode;
    this._rng = rng;
  }

  get mode() {
    return this._mode;
  }

  get size() {
    return this._sz(this.root);
  }

  get height() {
    return this.getHeight(this.root);
  }

  _normalizeKey(key, allowInfinity = false) {
    if (typeof key !== 'number' || Number.isNaN(key) || (!allowInfinity && !Number.isFinite(key))) {
      throw new TypeError(
        allowInfinity
          ? 'Key must be a valid non-NaN number.'
          : 'Key must be a finite number.'
      );
    }
    return key === 0 ? 0 : key;
  }

  _normalizePriority(priority) {
    if (typeof priority !== 'number' || !Number.isFinite(priority)) {
      throw new TypeError('Priority must be a finite number.');
    }
    return priority === 0 ? 0 : priority;
  }

  _sz(node) {
    return node ? node.size : 0;
  }

  _pull(node) {
    if (node) {
      node.size = 1 + this._sz(node.left) + this._sz(node.right);
    }
  }

  _takesRoot(left, right) {
    return this._mode === 'min'
      ? left.priority < right.priority
      : left.priority > right.priority;
  }

  _splitLE(key, node) {
    if (!node) return [null, null];
    if (node.key <= key) {
      const [rightLeft, rightRight] = this._splitLE(key, node.right);
      node.right = rightLeft;
      this._pull(node);
      return [node, rightRight];
    }
    const [leftLeft, leftRight] = this._splitLE(key, node.left);
    node.left = leftRight;
    this._pull(node);
    return [leftLeft, node];
  }

  _splitLT(key, node) {
    if (!node) return [null, null];
    if (node.key < key) {
      const [rightLeft, rightRight] = this._splitLT(key, node.right);
      node.right = rightLeft;
      this._pull(node);
      return [node, rightRight];
    }
    const [leftLeft, leftRight] = this._splitLT(key, node.left);
    node.left = leftRight;
    this._pull(node);
    return [leftLeft, node];
  }

  /**
   * Split into [left, right] where left has keys <= key and right has keys > key.
   * When node is omitted, ownership moves from this.root into [left, right] and this.root becomes null.
   */
  split(key, node) {
    const normalizedKey = this._normalizeKey(key, true);
    const isRootCall = node === undefined;
    const target = isRootCall ? this.root : node;
    const pair = this._splitLE(normalizedKey, target);
    if (isRootCall) {
      this.root = null;
    }
    return pair;
  }

  /**
   * Merge two treaps assuming every key in left is strictly less than every key in right.
   */
  merge(left, right) {
    if (!left) return right || null;
    if (!right) return left;
    if (this._takesRoot(left, right)) {
      left.right = this.merge(left.right, right);
      this._pull(left);
      return left;
    }
    right.left = this.merge(left, right.left);
    this._pull(right);
    return right;
  }

  /**
   * Insert (or replace existing key with new priority) in expected O(log n).
   */
  insert(key, priority) {
    const normalizedKey = this._normalizeKey(key, false);
    const rawPriority = priority === undefined ? this._rng() : priority;
    const normalizedPriority = this._normalizePriority(rawPriority);

    const [left, rest] = this._splitLT(normalizedKey, this.root);
    const [, right] = this._splitLE(normalizedKey, rest);
    const node = new TreapNode(normalizedKey, normalizedPriority);
    this.root = this.merge(this.merge(left, node), right);
    return node;
  }

  /**
   * Erase key from the treap in expected O(log n). Returns true if a node was removed.
   */
  erase(key) {
    const normalizedKey = this._normalizeKey(key, true);
    const [left, rest] = this._splitLT(normalizedKey, this.root);
    const [removed, right] = this._splitLE(normalizedKey, rest);
    this.root = this.merge(left, right);
    return removed !== null;
  }

  /**
   * Return the 1-indexed k-th smallest key, or null if k is out of bounds.
   */
  kthElement(k, node = this.root) {
    if (!node || !Number.isInteger(k) || k < 1 || k > this._sz(node)) {
      return null;
    }
    let current = node;
    let remaining = k;
    while (current) {
      const leftSize = this._sz(current.left);
      if (remaining === leftSize + 1) return current.key;
      if (remaining <= leftSize) {
        current = current.left;
      } else {
        remaining -= leftSize + 1;
        current = current.right;
      }
    }
    return null;
  }

  /**
   * Return the 1-indexed k-th node snapshot along with the traversed key path.
   */
  kthTrace(k, node = this.root) {
    if (!node || !Number.isInteger(k) || k < 1 || k > this._sz(node)) {
      return null;
    }
    let current = node;
    let remaining = k;
    const pathKeys = [];
    while (current) {
      pathKeys.push(current.key);
      const leftSize = this._sz(current.left);
      if (remaining === leftSize + 1) {
        return {
          key: current.key,
          priority: current.priority,
          size: current.size,
          pathKeys
        };
      }
      if (remaining <= leftSize) {
        current = current.left;
      } else {
        remaining -= leftSize + 1;
        current = current.right;
      }
    }
    return null;
  }

  find(key, node = this.root) {
    const normalizedKey = this._normalizeKey(key, true);
    let current = node;
    while (current) {
      if (normalizedKey === current.key) {
        return { key: current.key, priority: current.priority, size: current.size };
      }
      current = normalizedKey < current.key ? current.left : current.right;
    }
    return null;
  }

  contains(key) {
    return this.find(key) !== null;
  }

  /**
   * Count how many keys in the tree are <= key.
   */
  rank(key, node = this.root) {
    const normalizedKey = this._normalizeKey(key, true);
    let current = node;
    let count = 0;
    while (current) {
      if (current.key <= normalizedKey) {
        count += this._sz(current.left) + 1;
        current = current.right;
      } else {
        current = current.left;
      }
    }
    return count;
  }

  getHeight(node = this.root) {
    if (!node) return 0;
    let maxDepth = 0;
    const stack = [[node, 1]];
    while (stack.length > 0) {
      const [current, depth] = stack.pop();
      if (depth > maxDepth) maxDepth = depth;
      if (current.left) stack.push([current.left, depth + 1]);
      if (current.right) stack.push([current.right, depth + 1]);
    }
    return maxDepth;
  }

  clear() {
    this.root = null;
  }

  /**
   * Switch between 'max' and 'min' heap ordering while preserving all existing keys and priorities.
   */
  setMode(mode) {
    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError(`Unsupported heap mode "${mode}". Expected "max" or "min".`);
    }
    if (mode === this._mode) return this._mode;
    const entries = this.inOrder();
    this._mode = mode;
    this.root = null;
    for (const entry of entries) {
      this.insert(entry.key, entry.priority);
    }
    return this._mode;
  }

  inOrder(node = this.root, out = []) {
    if (!node) return out;
    this.inOrder(node.left, out);
    out.push({ key: node.key, priority: node.priority, size: node.size });
    this.inOrder(node.right, out);
    return out;
  }

  /**
   * Non-mutating split boundary inspection for highlighting partitions and cut edges.
   */
  previewSplit(key, node = this.root) {
    const threshold = this._normalizeKey(key, true);
    const leftKeys = [];
    const rightKeys = [];
    const splitPath = [];
    const cutEdges = [];

    for (const entry of this.inOrder(node)) {
      if (entry.key <= threshold) {
        leftKeys.push(entry.key);
      } else {
        rightKeys.push(entry.key);
      }
    }

    let current = node;
    while (current) {
      splitPath.push(current.key);
      current = current.key <= threshold ? current.right : current.left;
    }

    const walkEdges = (parent) => {
      if (!parent) return;
      const parentSide = parent.key <= threshold;
      for (const child of [parent.left, parent.right]) {
        if (!child) continue;
        if ((child.key <= threshold) !== parentSide) {
          cutEdges.push(`${parent.key}->${child.key}`);
        }
        walkEdges(child);
      }
    };
    walkEdges(node);

    return {
      threshold,
      leftKeys,
      rightKeys,
      splitPath,
      cutEdges,
      leftCount: leftKeys.length,
      rightCount: rightKeys.length
    };
  }

  /**
   * Verify BST strict key ordering, heap priority ordering, and exact subtree sizes.
   */
  validateInvariants(node = this.root) {
    let bstOk = true;
    let heapOk = true;
    let sizeOk = true;
    const errors = [];
    const visited = new Set();

    const check = (current, minKey, maxKey) => {
      if (!current) return 0;
      if (visited.has(current)) {
        bstOk = false;
        errors.push(`Cycle detected at key ${current.key}`);
        return 0;
      }
      visited.add(current);

      if (current.key <= minKey || current.key >= maxKey) {
        bstOk = false;
        errors.push(`BST violation at key ${current.key} (bounds: (${minKey}, ${maxKey}))`);
      }

      if (current.left) {
        const leftHeapValid = this._mode === 'min'
          ? current.left.priority >= current.priority
          : current.left.priority <= current.priority;
        if (!leftHeapValid) {
          heapOk = false;
          errors.push(
            `Heap (${this._mode}) violation: child ${current.left.key} (${current.left.priority}) vs parent ${current.key} (${current.priority})`
          );
        }
      }

      if (current.right) {
        const rightHeapValid = this._mode === 'min'
          ? current.right.priority >= current.priority
          : current.right.priority <= current.priority;
        if (!rightHeapValid) {
          heapOk = false;
          errors.push(
            `Heap (${this._mode}) violation: child ${current.right.key} (${current.right.priority}) vs parent ${current.key} (${current.priority})`
          );
        }
      }

      const leftCount = check(current.left, minKey, current.key);
      const rightCount = check(current.right, current.key, maxKey);
      const expectedSize = 1 + leftCount + rightCount;
      if (current.size !== expectedSize) {
        sizeOk = false;
        errors.push(`Size mismatch at key ${current.key}: stored ${current.size}, expected ${expectedSize}`);
      }
      return expectedSize;
    };

    check(node, -Infinity, Infinity);
    return {
      valid: bstOk && heapOk && sizeOk,
      bstOk,
      heapOk,
      sizeOk,
      errors
    };
  }
}

// ---------- Browser Visualizer Controller ----------

function formatKey(key) {
  if (Object.is(key, -0)) return '0';
  if (Number.isInteger(key)) return String(key);
  return String(Number(key.toFixed(6)));
}

function formatPriority(priority) {
  return Number.isFinite(priority) ? priority.toFixed(3) : String(priority);
}

function countNodes(node) {
  return node ? node.size : 0;
}

function computeTreeLayout(root) {
  const nodes = [];
  const edges = [];
  if (!root) {
    return { nodes, edges, width: 640, height: 220, maxDepth: 0 };
  }

  const colGap = 112;
  const rowGap = 96;
  const padX = 76;
  const padY = 58;
  let orderIndex = 0;
  let maxDepth = 0;

  const visit = (node, depth) => {
    if (!node) return null;
    if (depth > maxDepth) maxDepth = depth;
    const leftEntry = visit(node.left, depth + 1);
    const entry = {
      node,
      orderIndex: orderIndex++,
      depth,
      x: 0,
      y: padY + depth * rowGap
    };
    nodes.push(entry);
    const rightEntry = visit(node.right, depth + 1);
    if (leftEntry) edges.push({ parent: entry, child: leftEntry });
    if (rightEntry) edges.push({ parent: entry, child: rightEntry });
    return entry;
  };

  visit(root, 0);

  const width = nodes.length === 1
    ? 420
    : Math.max(420, padX * 2 + (nodes.length - 1) * colGap);
  const height = Math.max(220, padY * 2 + maxDepth * rowGap);

  for (const item of nodes) {
    item.x = nodes.length === 1
      ? width / 2
      : padX + item.orderIndex * colGap;
  }

  return { nodes, edges, width, height, maxDepth };
}

function createTreeCanvas(root, options) {
  const {
    preview = null,
    forcedPartition = null,
    kthMatchKey = null,
    kthPathKeys = new Set(),
    onSelectKey = null,
    emptyText = 'Treap is empty — insert a key or seed DeFi yield pools.'
  } = options;

  const wrap = document.createElement('div');
  wrap.className = 'treap-canvas-scroll';

  if (!root) {
    const empty = document.createElement('div');
    empty.className = 'treap-empty';
    empty.textContent = emptyText;
    wrap.appendChild(empty);
    return wrap;
  }

  const layout = computeTreeLayout(root);
  const stage = document.createElement('div');
  stage.className = 'treap-stage';
  stage.style.width = `${layout.width}px`;
  stage.style.height = `${layout.height}px`;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'treap-edges');
  svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
  svg.setAttribute('width', String(layout.width));
  svg.setAttribute('height', String(layout.height));
  svg.setAttribute('aria-hidden', 'true');

  const splitPathSet = new Set(preview ? preview.splitPath : []);
  const cutEdgeSet = new Set(preview ? preview.cutEdges : []);

  if (preview && layout.nodes.length > 0) {
    let lastLeftX = null;
    let firstRightX = null;
    for (const item of layout.nodes) {
      if (item.node.key <= preview.threshold) {
        lastLeftX = item.x;
      } else if (firstRightX === null) {
        firstRightX = item.x;
      }
    }

    let boundaryX = null;
    if (lastLeftX !== null && firstRightX !== null) {
      boundaryX = (lastLeftX + firstRightX) / 2;
    } else if (lastLeftX !== null) {
      boundaryX = Math.min(layout.width - 18, lastLeftX + 56);
    } else if (firstRightX !== null) {
      boundaryX = Math.max(18, firstRightX - 56);
    }

    if (boundaryX !== null) {
      const divider = document.createElementNS(SVG_NS, 'line');
      divider.setAttribute('x1', String(boundaryX));
      divider.setAttribute('y1', '14');
      divider.setAttribute('x2', String(boundaryX));
      divider.setAttribute('y2', String(layout.height - 14));
      divider.setAttribute('class', 'split-boundary-line');
      svg.appendChild(divider);

      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', String(boundaryX));
      label.setAttribute('y', '16');
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('class', 'split-boundary-label');
      label.textContent = `T = ${formatKey(preview.threshold)}`;
      svg.appendChild(label);
    }
  }

  for (const edge of layout.edges) {
    const edgeId = `${edge.parent.node.key}->${edge.child.node.key}`;
    const midY = (edge.parent.y + edge.child.y) / 2;
    const path = document.createElementNS(SVG_NS, 'path');
    const d = `M ${edge.parent.x} ${edge.parent.y + 18} C ${edge.parent.x} ${midY}, ${edge.child.x} ${midY}, ${edge.child.x} ${edge.child.y - 22}`;
    path.setAttribute('d', d);

    let cls = 'edge-line';
    if (cutEdgeSet.has(edgeId)) {
      cls += ' edge-cut';
    } else if (
      kthPathKeys.has(edge.parent.node.key) &&
      kthPathKeys.has(edge.child.node.key)
    ) {
      cls += ' edge-kth';
    } else if (
      splitPathSet.has(edge.parent.node.key) &&
      splitPathSet.has(edge.child.node.key)
    ) {
      cls += ' edge-split-path';
    }
    path.setAttribute('class', cls);
    svg.appendChild(path);
  }

  stage.appendChild(svg);

  for (const item of layout.nodes) {
    const { node, x, y } = item;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'treap-node';
    btn.style.left = `${x}px`;
    btn.style.top = `${y}px`;

    if (node === root) btn.classList.add('is-root');
    if (forcedPartition === 'left') {
      btn.classList.add('is-left-part');
    } else if (forcedPartition === 'right') {
      btn.classList.add('is-right-part');
    } else if (preview) {
      btn.classList.add(node.key <= preview.threshold ? 'is-left-part' : 'is-right-part');
      if (splitPathSet.has(node.key)) btn.classList.add('is-split-path');
    }
    if (kthMatchKey !== null && node.key === kthMatchKey) {
      btn.classList.add('is-kth-match');
    } else if (kthPathKeys.has(node.key)) {
      btn.classList.add('is-kth-path');
    }

    const dualBadge = document.createElement('div');
    dualBadge.className = 'node-dual-badge';

    const keyPart = document.createElement('span');
    keyPart.className = 'badge-key';
    const keyTag = document.createElement('span');
    keyTag.className = 'badge-tag';
    keyTag.textContent = 'K';
    const keyVal = document.createElement('span');
    keyVal.textContent = formatKey(node.key);
    keyPart.append(keyTag, keyVal);

    const prioPart = document.createElement('span');
    prioPart.className = 'badge-prio';
    const prioTag = document.createElement('span');
    prioTag.className = 'badge-tag';
    prioTag.textContent = 'P';
    const prioVal = document.createElement('span');
    prioVal.textContent = formatPriority(node.priority);
    prioPart.append(prioTag, prioVal);

    dualBadge.append(keyPart, prioPart);

    const sizePill = document.createElement('span');
    sizePill.className = 'size-pill';
    sizePill.textContent = `sz:${node.size}`;

    btn.append(dualBadge, sizePill);
    btn.title = `Key: ${formatKey(node.key)} | Priority: ${formatPriority(node.priority)} | Subtree Size: ${node.size}`;
    btn.setAttribute(
      'aria-label',
      `Node key ${formatKey(node.key)}, priority ${formatPriority(node.priority)}, subtree size ${node.size}`
    );

    if (onSelectKey) {
      btn.addEventListener('click', () => onSelectKey(node));
    }

    stage.appendChild(btn);
  }

  wrap.appendChild(stage);
  return wrap;
}

const DEFAULT_POOLS = [
  { key: 180, priority: 0.412 },
  { key: 320, priority: 0.785 },
  { key: 490, priority: 0.624 },
  { key: 640, priority: 0.941 },
  { key: 815, priority: 0.538 },
  { key: 975, priority: 0.819 },
  { key: 1240, priority: 0.356 }
];

function initVisualizer() {
  const visualizerEl = document.getElementById('treap-visualizer');
  if (!visualizerEl) return;

  const treap = new DefiYieldMatrixTreap({ mode: 'max' });
  for (const pool of DEFAULT_POOLS) {
    treap.insert(pool.key, pool.priority);
  }

  let splitState = null;
  let previewThreshold = 640;
  let kthHighlight = null;

  const keyInput = document.getElementById('key-input');
  const priorityInput = document.getElementById('priority-input');
  const kthInput = document.getElementById('kth-input');
  const splitInput = document.getElementById('split-input');

  const btnInsert = document.getElementById('btn-insert');
  const btnErase = document.getElementById('btn-erase');
  const btnSeed = document.getElementById('btn-seed');
  const btnClear = document.getElementById('btn-clear');
  const btnKth = document.getElementById('btn-kth');
  const btnPreviewSplit = document.getElementById('btn-preview-split');
  const btnClearPreview = document.getElementById('btn-clear-preview');
  const btnExecuteSplit = document.getElementById('btn-execute-split');
  const btnMerge = document.getElementById('btn-merge');
  const modeMaxBtn = document.getElementById('mode-max');
  const modeMinBtn = document.getElementById('mode-min');

  const metricSize = document.getElementById('metric-size');
  const metricHeight = document.getElementById('metric-height');
  const metricRoot = document.getElementById('metric-root');
  const metricInvariants = document.getElementById('metric-invariants');
  const metricExpectedHeight = document.getElementById('metric-expected-height');
  const modeBadge = document.getElementById('mode-badge');
  const kthOutput = document.getElementById('kth-output');
  const splitSummary = document.getElementById('split-summary');
  const inorderStrip = document.getElementById('inorder-strip');
  const opLog = document.getElementById('op-log');
  const splitModeBanner = document.getElementById('split-mode-banner');

  function logOp(message, tone = 'info') {
    const li = document.createElement('li');
    li.className = `log-entry log-${tone}`;
    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = new Date().toLocaleTimeString([], { hour12: false });
    const text = document.createElement('span');
    text.textContent = message;
    li.append(time, text);
    opLog.prepend(li);
    while (opLog.children.length > 16) {
      opLog.removeChild(opLog.lastChild);
    }
  }

  function handleSelectNode(node) {
    keyInput.value = formatKey(node.key);
    splitInput.value = formatKey(node.key);
    logOp(`Selected key ${formatKey(node.key)} (prio ${formatPriority(node.priority)}, sz:${node.size})`, 'info');
  }

  function updateControls() {
    const isSplit = splitState !== null;
    btnInsert.disabled = isSplit;
    btnErase.disabled = isSplit;
    btnSeed.disabled = isSplit;
    btnClear.disabled = isSplit;
    btnPreviewSplit.disabled = isSplit;
    btnExecuteSplit.disabled = isSplit || treap.size === 0;
    btnMerge.disabled = !isSplit;
    modeMaxBtn.disabled = isSplit;
    modeMinBtn.disabled = isSplit;

    modeMaxBtn.classList.toggle('is-active', treap.mode === 'max');
    modeMinBtn.classList.toggle('is-active', treap.mode === 'min');
    modeMaxBtn.setAttribute('aria-pressed', String(treap.mode === 'max'));
    modeMinBtn.setAttribute('aria-pressed', String(treap.mode === 'min'));
    modeBadge.textContent = treap.mode === 'max' ? 'MAX-HEAP' : 'MIN-HEAP';
    splitModeBanner.hidden = !isSplit;
  }

  function renderMetrics() {
    if (splitState) {
      const leftSize = countNodes(splitState.leftRoot);
      const rightSize = countNodes(splitState.rightRoot);
      const total = leftSize + rightSize;
      const leftHeight = treap.getHeight(splitState.leftRoot);
      const rightHeight = treap.getHeight(splitState.rightRoot);
      const leftInv = treap.validateInvariants(splitState.leftRoot);
      const rightInv = treap.validateInvariants(splitState.rightRoot);
      const allValid = leftInv.valid && rightInv.valid;

      metricSize.textContent = `${leftSize} + ${rightSize}`;
      metricHeight.textContent = `${leftHeight} | ${rightHeight}`;
      metricExpectedHeight.textContent = total > 0 ? `≈ ${(2 * Math.log2(total + 1)).toFixed(1)} max` : '0.0';
      metricRoot.textContent = `Split @ ${formatKey(splitState.threshold)}`;
      metricInvariants.textContent = allValid ? 'BST ✓ · Heap ✓ · Size ✓' : 'Invariant Warning';
      metricInvariants.classList.toggle('is-valid', allValid);
      metricInvariants.classList.toggle('is-invalid', !allValid);
      return;
    }

    const total = treap.size;
    const height = treap.height;
    const inv = treap.validateInvariants();
    metricSize.textContent = String(total);
    metricHeight.textContent = String(height);
    metricExpectedHeight.textContent = total > 0 ? `≈ ${(2 * Math.log2(total + 1)).toFixed(1)} max` : '0.0';
    metricRoot.textContent = treap.root
      ? `K:${formatKey(treap.root.key)} / P:${formatPriority(treap.root.priority)}`
      : 'Empty';
    metricInvariants.textContent = inv.valid ? 'BST ✓ · Heap ✓ · Size ✓' : 'Invariant Error';
    metricInvariants.classList.toggle('is-valid', inv.valid);
    metricInvariants.classList.toggle('is-invalid', !inv.valid);
  }

  function renderInOrder() {
    const entries = splitState
      ? [
          ...treap.inOrder(splitState.leftRoot).map((e) => ({ ...e, side: 'left' })),
          ...treap.inOrder(splitState.rightRoot).map((e) => ({ ...e, side: 'right' }))
        ]
      : treap.inOrder().map((e) => ({
          ...e,
          side: previewThreshold === null
            ? 'neutral'
            : e.key <= previewThreshold ? 'left' : 'right'
        }));

    if (entries.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'strip-empty';
      empty.textContent = 'No keys indexed.';
      inorderStrip.replaceChildren(empty);
      return;
    }

    const pills = entries.map((entry, idx) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `order-pill side-${entry.side}`;
      if (kthHighlight && kthHighlight.key === entry.key) {
        pill.classList.add('is-kth-match');
      }
      pill.textContent = `#${idx + 1} · ${formatKey(entry.key)}`;
      pill.title = `Rank ${idx + 1} | Priority ${formatPriority(entry.priority)} | Subtree sz:${entry.size}`;
      pill.addEventListener('click', () => {
        kthInput.value = String(idx + 1);
        runKthLookup();
      });
      return pill;
    });

    inorderStrip.replaceChildren(...pills);
  }

  function render() {
    updateControls();
    renderMetrics();
    renderInOrder();

    const kthMatchKey = kthHighlight ? kthHighlight.key : null;
    const kthPathKeys = new Set(kthHighlight ? kthHighlight.pathKeys : []);

    if (splitState) {
      const arena = document.createElement('div');
      arena.className = 'split-arena';

      const leftPane = document.createElement('div');
      leftPane.className = 'split-pane pane-left';
      const leftHead = document.createElement('div');
      leftHead.className = 'pane-header';
      leftHead.textContent = `Left Partition (keys ≤ ${formatKey(splitState.threshold)}) · ${countNodes(splitState.leftRoot)} node(s)`;
      leftPane.append(
        leftHead,
        createTreeCanvas(splitState.leftRoot, {
          forcedPartition: 'left',
          kthMatchKey: kthHighlight?.partition === 'left' ? kthMatchKey : null,
          kthPathKeys: kthHighlight?.partition === 'left' ? kthPathKeys : new Set(),
          onSelectKey: handleSelectNode,
          emptyText: 'No keys ≤ threshold.'
        })
      );

      const divider = document.createElement('div');
      divider.className = 'split-arena-divider';
      const tag = document.createElement('span');
      tag.textContent = `T = ${formatKey(splitState.threshold)}`;
      divider.appendChild(tag);

      const rightPane = document.createElement('div');
      rightPane.className = 'split-pane pane-right';
      const rightHead = document.createElement('div');
      rightHead.className = 'pane-header';
      rightHead.textContent = `Right Partition (keys > ${formatKey(splitState.threshold)}) · ${countNodes(splitState.rightRoot)} node(s)`;
      rightPane.append(
        rightHead,
        createTreeCanvas(splitState.rightRoot, {
          forcedPartition: 'right',
          kthMatchKey: kthHighlight?.partition === 'right' ? kthMatchKey : null,
          kthPathKeys: kthHighlight?.partition === 'right' ? kthPathKeys : new Set(),
          onSelectKey: handleSelectNode,
          emptyText: 'No keys > threshold.'
        })
      );

      arena.append(leftPane, divider, rightPane);
      visualizerEl.replaceChildren(arena);

      splitSummary.textContent =
        `Active split at T=${formatKey(splitState.threshold)}: Left has ${countNodes(splitState.leftRoot)} node(s), Right has ${countNodes(splitState.rightRoot)} node(s). Click "Merge Back" to rejoin via merge(left, right).`;
      return;
    }

    const preview = previewThreshold !== null && treap.root
      ? treap.previewSplit(previewThreshold)
      : null;

    const canvas = createTreeCanvas(treap.root, {
      preview,
      kthMatchKey,
      kthPathKeys,
      onSelectKey: handleSelectNode
    });
    visualizerEl.replaceChildren(canvas);

    if (preview) {
      splitSummary.textContent =
        `Split preview @ T=${formatKey(preview.threshold)}: ${preview.leftCount} left (≤ T) · ${preview.rightCount} right (> T) · ${preview.cutEdges.length} cut edge(s) highlighted.`;
    } else {
      splitSummary.textContent = 'Enter a split threshold T to highlight the left/right partition boundary and cut edges.';
    }
  }

  function runInsert() {
    const key = Number(keyInput.value);
    if (keyInput.value.trim() === '' || !Number.isFinite(key)) {
      logOp('Insert failed: enter a finite numeric key.', 'warn');
      return;
    }
    const rawPrio = priorityInput.value.trim();
    let priority;
    if (rawPrio !== '') {
      priority = Number(rawPrio);
      if (!Number.isFinite(priority)) {
        logOp('Insert failed: priority must be a finite number.', 'warn');
        return;
      }
    }
    const existed = treap.contains(key);
    const node = treap.insert(key, priority);
    kthHighlight = null;
    logOp(
      `${existed ? 'Updated' : 'Inserted'} key ${formatKey(node.key)} with priority ${formatPriority(node.priority)} (${treap.mode}-heap).`,
      'ok'
    );
    priorityInput.value = '';
    render();
  }

  function runErase() {
    const key = Number(keyInput.value);
    if (keyInput.value.trim() === '' || !Number.isFinite(key)) {
      logOp('Erase failed: enter a finite numeric key.', 'warn');
      return;
    }
    const removed = treap.erase(key);
    kthHighlight = null;
    if (removed) {
      logOp(`Erased key ${formatKey(key)}. Remaining nodes: ${treap.size}.`, 'ok');
    } else {
      logOp(`Key ${formatKey(key)} not found in treap.`, 'warn');
    }
    render();
  }

  function runKthLookup() {
    const k = Number(kthInput.value);
    if (!Number.isInteger(k) || k < 1) {
      kthHighlight = null;
      kthOutput.textContent = 'Enter a positive integer k (1-indexed).';
      render();
      return;
    }

    if (splitState) {
      const leftSize = countNodes(splitState.leftRoot);
      const total = leftSize + countNodes(splitState.rightRoot);
      if (k > total) {
        kthHighlight = null;
        kthOutput.textContent = `Out of bounds: k=${k}, total partitioned nodes=${total}.`;
        render();
        return;
      }
      const inLeft = k <= leftSize;
      const trace = inLeft
        ? treap.kthTrace(k, splitState.leftRoot)
        : treap.kthTrace(k - leftSize, splitState.rightRoot);
      kthHighlight = trace ? { ...trace, partition: inLeft ? 'left' : 'right' } : null;
      kthOutput.textContent = trace
        ? `k=${k} → Key ${formatKey(trace.key)} (prio ${formatPriority(trace.priority)}) in ${inLeft ? 'Left' : 'Right'} partition · path: [${trace.pathKeys.map(formatKey).join(' → ')}]`
        : 'Not found.';
      logOp(`k-th query (k=${k}) resolved to ${formatKey(trace.key)} in ${inLeft ? 'left' : 'right'} treap.`, 'info');
      render();
      return;
    }

    const trace = treap.kthTrace(k);
    if (!trace) {
      kthHighlight = null;
      kthOutput.textContent = `Out of bounds: k=${k}, treap size=${treap.size}.`;
      render();
      return;
    }

    kthHighlight = { ...trace, partition: 'root' };
    kthOutput.textContent =
      `k=${k} → Key ${formatKey(trace.key)} · Prio ${formatPriority(trace.priority)} · sz:${trace.size} · path: [${trace.pathKeys.map(formatKey).join(' → ')}]`;
    logOp(`k-th query (k=${k}) → key ${formatKey(trace.key)} in ${trace.pathKeys.length} step(s).`, 'info');
    render();
  }

  function runPreviewSplit() {
    const threshold = Number(splitInput.value);
    if (splitInput.value.trim() === '' || Number.isNaN(threshold)) {
      logOp('Split preview requires a valid numeric threshold T.', 'warn');
      return;
    }
    previewThreshold = threshold;
    logOp(`Highlighted split boundary at T=${formatKey(threshold)}.`, 'info');
    render();
  }

  function runExecuteSplit() {
    const threshold = Number(splitInput.value);
    if (splitInput.value.trim() === '' || Number.isNaN(threshold)) {
      logOp('Split failed: enter a valid numeric threshold T.', 'warn');
      return;
    }
    const [leftRoot, rightRoot] = treap.split(threshold);
    splitState = { threshold, leftRoot, rightRoot };
    previewThreshold = null;
    kthHighlight = null;
    logOp(
      `Executed split(${formatKey(threshold)}) → Left:${countNodes(leftRoot)}, Right:${countNodes(rightRoot)}.`,
      'ok'
    );
    render();
  }

  function runMerge() {
    if (!splitState) return;
    const prevThreshold = splitState.threshold;
    treap.root = treap.merge(splitState.leftRoot, splitState.rightRoot);
    splitState = null;
    previewThreshold = prevThreshold;
    kthHighlight = null;
    const inv = treap.validateInvariants();
    logOp(
      `Merged partitions via merge(left, right) → ${treap.size} node(s), invariants ${inv.valid ? 'VERIFIED' : 'FAILED'}.`,
      inv.valid ? 'ok' : 'warn'
    );
    render();
  }

  btnInsert.addEventListener('click', runInsert);
  btnErase.addEventListener('click', runErase);
  btnKth.addEventListener('click', runKthLookup);
  btnPreviewSplit.addEventListener('click', runPreviewSplit);
  btnClearPreview.addEventListener('click', () => {
    previewThreshold = null;
    logOp('Cleared split boundary highlight.', 'info');
    render();
  });
  btnExecuteSplit.addEventListener('click', runExecuteSplit);
  btnMerge.addEventListener('click', runMerge);

  btnSeed.addEventListener('click', () => {
    treap.clear();
    for (const pool of DEFAULT_POOLS) {
      treap.insert(pool.key, pool.priority);
    }
    kthHighlight = null;
    previewThreshold = 640;
    splitInput.value = '640';
    logOp(`Seeded ${DEFAULT_POOLS.length} DeFi yield pool keys (APY bps).`, 'ok');
    render();
  });

  btnClear.addEventListener('click', () => {
    treap.clear();
    kthHighlight = null;
    previewThreshold = null;
    kthOutput.textContent = 'Treap cleared. Insert keys to run order-statistic queries.';
    logOp('Cleared all nodes from the treap.', 'info');
    render();
  });

  modeMaxBtn.addEventListener('click', () => {
    treap.setMode('max');
    kthHighlight = null;
    logOp('Switched heap invariant to MAX-HEAP (parent priority ≥ child priority).', 'ok');
    render();
  });

  modeMinBtn.addEventListener('click', () => {
    treap.setMode('min');
    kthHighlight = null;
    logOp('Switched heap invariant to MIN-HEAP (parent priority ≤ child priority).', 'ok');
    render();
  });

  keyInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') runInsert();
  });
  priorityInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') runInsert();
  });
  kthInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') runKthLookup();
  });
  splitInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !splitState) runPreviewSplit();
  });

  splitInput.value = String(previewThreshold);
  logOp(`Initialized ${DEFAULT_POOLS.length} DeFi yield pool entries in MAX-HEAP mode.`, 'ok');
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initVisualizer);
  } else {
    initVisualizer();
  }
}
