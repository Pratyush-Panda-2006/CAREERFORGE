/**
 * Virtual Museum 3D — Randomized Treap (BST + Min/Max-Heap) Balanced Index
 *
 * Implements expected O(log n) insert, erase, split, merge, and 1-indexed
 * k-th order statistic queries with exact subtree-size tracking and strict
 * BST + heap invariant verification.
 */

const VALID_HEAP_MODES = new Set(['max', 'min']);
const SVG_NS = 'http://www.w3.org/2000/svg';

export const MUSEUM_ARTIFACT_PRESET = [
  { key: 120, priority: 44, label: 'Golden Scarab' },
  { key: 260, priority: 78, label: 'Cycladic Idol' },
  { key: 390, priority: 61, label: 'Bronze Astrolabe' },
  { key: 500, priority: 95, label: 'Rosetta Stone' },
  { key: 640, priority: 53, label: 'Venus de Milo' },
  { key: 780, priority: 84, label: 'Winged Victory' },
  { key: 910, priority: 37, label: 'Ming Porcelain' },
  { key: 1050, priority: 69, label: 'Jade Bi Disc' },
];

const EXTRA_ARTIFACTS = [
  'Terracotta Guard',
  'Canopic Jar',
  'Athenian Amphora',
  'Marble Bust',
  'Cuneiform Tablet',
  'Obsidian Mask',
  'Gilded Chalice',
  'Sumerian Lyre',
  'Roman Cameo',
  'Ivory Relief',
  'Etruscan Helmet',
  'Nubian Necklace',
];

function normalizeZero(value) {
  return value === 0 ? 0 : value;
}

function assertFiniteNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number.`);
  }
  return normalizeZero(value);
}

export class TreapNode {
  constructor(key, priority, label = null) {
    this.key = normalizeZero(key);
    this.priority = normalizeZero(priority);
    this.label = label;
    this.size = 1;
    this.left = null;
    this.right = null;
  }
}

export class VirtualMuseum3dTreap {
  /**
   * @param {object} [options]
   * @param {'max' | 'min'} [options.heapMode='max'] Heap ordering rule on priority.
   * @param {() => number} [options.rng=Math.random] PRNG used when priority is omitted.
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

  _nextPriority() {
    return assertFiniteNumber(this._rng(), 'rng() priority');
  }

  _leftTakesTop(left, right) {
    return this.heapMode === 'max'
      ? left.priority >= right.priority
      : left.priority <= right.priority;
  }

  _heapOrdered(parentPriority, childPriority) {
    return this.heapMode === 'max'
      ? parentPriority >= childPriority
      : parentPriority <= childPriority;
  }

  /**
   * Strict internal split into [keys < key, keys >= key] so duplicate
   * insert/erase never relies on floating-point epsilon offsets.
   */
  _splitLessThan(key, node) {
    if (!node) return [null, null];
    if (node.key < key) {
      const [rl, rr] = this._splitLessThan(key, node.right);
      node.right = rl;
      this._pull(node);
      return [node, rr];
    }
    const [ll, lr] = this._splitLessThan(key, node.left);
    node.left = lr;
    this._pull(node);
    return [ll, node];
  }

  /**
   * Splits `node` (defaults to `this.root`) into `[left, right]` in expected O(log n).
   * Every key in `left` satisfies `k <= key`; every key in `right` satisfies `k > key`.
   */
  split(key, node = this.root) {
    const threshold = assertFiniteNumber(key, 'key');
    if (!node) return [null, null];
    if (node.key <= threshold) {
      const [rl, rr] = this.split(threshold, node.right);
      node.right = rl;
      this._pull(node);
      return [node, rr];
    }
    const [ll, lr] = this.split(threshold, node.left);
    node.left = lr;
    this._pull(node);
    return [ll, node];
  }

  /**
   * Merges two key-separated treaps (`max(left) < min(right)`) in expected O(log n).
   */
  merge(left, right) {
    if (!left) return right ?? null;
    if (!right) return left;
    if (this._leftTakesTop(left, right)) {
      left.right = this.merge(left.right, right);
      return this._pull(left);
    }
    right.left = this.merge(left, right.left);
    return this._pull(right);
  }

  /**
   * Inserts a key or updates its priority/label if already present.
   * When `priority` is omitted or null, draws a priority from the configured PRNG.
   */
  insert(key, priority = undefined, label = undefined) {
    const cleanKey = assertFiniteNumber(key, 'key');
    const cleanPriority = priority === undefined || priority === null
      ? this._nextPriority()
      : assertFiniteNumber(priority, 'priority');

    const [less, eqOrGreater] = this._splitLessThan(cleanKey, this.root);
    const [existing, greater] = this.split(cleanKey, eqOrGreater);
    const updated = existing !== null;
    const resolvedLabel = label === undefined
      ? (existing ? existing.label : null)
      : label;

    const node = new TreapNode(cleanKey, cleanPriority, resolvedLabel);
    this.root = this.merge(this.merge(less, node), greater);

    return {
      key: cleanKey,
      priority: cleanPriority,
      label: resolvedLabel,
      size: this.size,
      updated,
    };
  }

  /**
   * Removes `key` if present in expected O(log n). Returns true when deleted.
   */
  erase(key) {
    const cleanKey = assertFiniteNumber(key, 'key');
    const [less, eqOrGreater] = this._splitLessThan(cleanKey, this.root);
    const [target, greater] = this.split(cleanKey, eqOrGreater);
    this.root = this.merge(less, greater);
    return target !== null;
  }

  /**
   * Returns the 1-indexed k-th smallest key, or null if out of bounds.
   */
  kthElement(k, node = this.root) {
    const match = this.kthNode(k, node);
    return match ? match.key : null;
  }

  /**
   * Returns metadata and search path for the 1-indexed k-th smallest node, or null.
   */
  kthNode(k, node = this.root) {
    if (!node || typeof k !== 'number' || !Number.isInteger(k)) return null;
    if (k < 1 || k > this._nodeSize(node)) return null;

    let curr = node;
    let remaining = k;
    const path = [];
    while (curr) {
      path.push(curr.key);
      const leftSize = this._nodeSize(curr.left);
      if (remaining === leftSize + 1) {
        return {
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          label: curr.label,
          rank: k,
          path,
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

  /**
   * Looks up a node by key in expected O(log n).
   */
  find(key, node = this.root) {
    const cleanKey = assertFiniteNumber(key, 'key');
    let curr = node;
    while (curr) {
      if (cleanKey === curr.key) {
        return {
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          label: curr.label,
        };
      }
      curr = cleanKey < curr.key ? curr.left : curr.right;
    }
    return null;
  }

  /**
   * Returns the 1-indexed sorted rank of `key`, or null if absent.
   */
  rankOf(key, node = this.root) {
    const cleanKey = assertFiniteNumber(key, 'key');
    let curr = node;
    let rank = 0;
    while (curr) {
      if (cleanKey < curr.key) {
        curr = curr.left;
      } else if (cleanKey > curr.key) {
        rank += this._nodeSize(curr.left) + 1;
        curr = curr.right;
      } else {
        return rank + this._nodeSize(curr.left) + 1;
      }
    }
    return null;
  }

  /**
   * Returns sorted entries whose keys fall within [low, high] inclusive.
   */
  rangeQuery(low, high) {
    const lo = assertFiniteNumber(low, 'low');
    const hi = assertFiniteNumber(high, 'high');
    if (lo > hi || !this.root) return [];

    const results = [];
    const visit = (node) => {
      if (!node) return;
      if (node.key > lo) visit(node.left);
      if (node.key >= lo && node.key <= hi) {
        results.push({
          key: node.key,
          priority: node.priority,
          size: node.size,
          label: node.label,
        });
      }
      if (node.key < hi) visit(node.right);
    };
    visit(this.root);
    return results;
  }

  /**
   * Returns entries sorted in ascending BST key order.
   */
  inorder(node = this.root) {
    const items = [];
    const traverse = (curr) => {
      if (!curr) return;
      traverse(curr.left);
      items.push({
        key: curr.key,
        priority: curr.priority,
        size: curr.size,
        label: curr.label,
      });
      traverse(curr.right);
    };
    traverse(node);
    return items;
  }

  cloneSubtree(node = this.root) {
    if (!node) return null;
    const copy = new TreapNode(node.key, node.priority, node.label);
    copy.left = this.cloneSubtree(node.left);
    copy.right = this.cloneSubtree(node.right);
    return this._pull(copy);
  }

  toSnapshot(node = this.root) {
    if (!node) return null;
    return {
      key: node.key,
      priority: node.priority,
      size: node.size,
      label: node.label,
      left: this.toSnapshot(node.left),
      right: this.toSnapshot(node.right),
    };
  }

  /**
   * Non-destructively previews splitting the live treap at `threshold` (`<= T` | `> T`).
   */
  splitPreview(threshold) {
    const cleanThreshold = assertFiniteNumber(threshold, 'threshold');
    const clone = this.cloneSubtree(this.root);
    const [left, right] = this.split(cleanThreshold, clone);
    return {
      threshold: cleanThreshold,
      leftSnapshot: this.toSnapshot(left),
      rightSnapshot: this.toSnapshot(right),
      leftCount: this._nodeSize(left),
      rightCount: this._nodeSize(right),
      leftHeight: this._nodeHeight(left),
      rightHeight: this._nodeHeight(right),
      leftKeys: this.inorder(left).map((entry) => entry.key),
      rightKeys: this.inorder(right).map((entry) => entry.key),
    };
  }

  /**
   * Performs a destructive split followed by merge back into `this.root` and verifies
   * full entry parity and tree invariants.
   */
  roundtripSplitMerge(threshold) {
    const cleanThreshold = assertFiniteNumber(threshold, 'threshold');
    const before = this.inorder();
    const [left, right] = this.split(cleanThreshold, this.root);
    const leftCount = this._nodeSize(left);
    const rightCount = this._nodeSize(right);
    const leftValid = this.validate(left).valid;
    const rightValid = this.validate(right).valid;

    this.root = this.merge(left, right);
    const after = this.inorder();
    const validation = this.validate(this.root);
    const parity = before.length === after.length
      && before.every((item, idx) => (
        item.key === after[idx].key
        && item.priority === after[idx].priority
        && item.label === after[idx].label
      ));

    return {
      threshold: cleanThreshold,
      leftCount,
      rightCount,
      leftValid,
      rightValid,
      parity,
      validation,
    };
  }

  /**
   * Changes between Max-Heap and Min-Heap ordering and rebuilds the tree in place.
   */
  setHeapMode(mode) {
    if (!VALID_HEAP_MODES.has(mode)) {
      throw new RangeError(`Invalid heapMode "${mode}". Expected "max" or "min".`);
    }
    if (this.heapMode === mode) return this.heapMode;
    const entries = this.inorder();
    this.heapMode = mode;
    this.root = null;
    for (const entry of entries) {
      this.insert(entry.key, entry.priority, entry.label);
    }
    return this.heapMode;
  }

  clear() {
    this.root = null;
  }

  loadPreset(entries = MUSEUM_ARTIFACT_PRESET) {
    this.clear();
    for (const entry of entries) {
      this.insert(entry.key, entry.priority, entry.label ?? null);
    }
    return this.size;
  }

  /**
   * Audits BST strict ordering, heap priority rule, exact subtree sizes, and acyclicity.
   */
  validate(node = this.root) {
    const visited = new Set();
    let bstValid = true;
    let heapValid = true;
    let sizeValid = true;
    let cycleDetected = false;
    const reasons = [];

    const check = (curr, minKey, maxKey) => {
      if (!curr) return { count: 0, height: 0 };
      if (visited.has(curr)) {
        cycleDetected = true;
        reasons.push(`Cycle detected at key ${curr.key}`);
        return { count: 0, height: 0 };
      }
      visited.add(curr);

      if (minKey !== null && curr.key <= minKey) {
        bstValid = false;
        reasons.push(`BST violation: key ${curr.key} <= lower bound ${minKey}`);
      }
      if (maxKey !== null && curr.key >= maxKey) {
        bstValid = false;
        reasons.push(`BST violation: key ${curr.key} >= upper bound ${maxKey}`);
      }

      if (curr.left && !this._heapOrdered(curr.priority, curr.left.priority)) {
        heapValid = false;
        reasons.push(`Heap violation (${this.heapMode}): parent ${curr.key}(p=${curr.priority}) vs left ${curr.left.key}(p=${curr.left.priority})`);
      }
      if (curr.right && !this._heapOrdered(curr.priority, curr.right.priority)) {
        heapValid = false;
        reasons.push(`Heap violation (${this.heapMode}): parent ${curr.key}(p=${curr.priority}) vs right ${curr.right.key}(p=${curr.right.priority})`);
      }

      const leftInfo = check(curr.left, minKey, curr.key);
      const rightInfo = check(curr.right, curr.key, maxKey);
      const expectedSize = 1 + leftInfo.count + rightInfo.count;
      if (curr.size !== expectedSize) {
        sizeValid = false;
        reasons.push(`Size mismatch at key ${curr.key}: stored ${curr.size}, expected ${expectedSize}`);
      }

      return {
        count: expectedSize,
        height: 1 + Math.max(leftInfo.height, rightInfo.height),
      };
    };

    const summary = check(node, null, null);
    return {
      valid: bstValid && heapValid && sizeValid && !cycleDetected,
      bstValid,
      heapValid,
      sizeValid,
      cycleDetected,
      nodeCount: summary.count,
      height: summary.height,
      reasons,
    };
  }
}

/* ---------------- Browser UI Controller (guarded for node:test) ---------------- */

function formatNum(value) {
  if (!Number.isFinite(value)) return '—';
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(2)));
}

function truncateLabel(label, maxLen = 15) {
  if (!label) return '';
  return label.length > maxLen ? `${label.slice(0, maxLen - 1)}…` : label;
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [attr, val] of Object.entries(attrs)) {
    el.setAttribute(attr, String(val));
  }
  return el;
}

function computeTreeLayout(snapshot, options = {}) {
  const {
    nodeWidth = 112,
    nodeHeight = 56,
    colStep = 128,
    rowStep = 94,
    padX = 36,
    padTop = 44,
    padBottom = 42,
  } = options;

  const nodes = [];
  const edges = [];
  let maxDepth = 0;
  let orderIndex = 0;

  const place = (node, depth, parentLayout = null) => {
    if (!node) return null;
    if (depth > maxDepth) maxDepth = depth;
    const leftLayout = place(node.left, depth + 1, null);
    const x = padX + orderIndex * colStep + nodeWidth / 2;
    const y = padTop + depth * rowStep + nodeHeight / 2;
    orderIndex += 1;

    const current = {
      key: node.key,
      priority: node.priority,
      size: node.size,
      label: node.label,
      x,
      y,
      depth,
      rank: orderIndex,
      parent: parentLayout,
    };
    nodes.push(current);

    if (leftLayout) {
      edges.push({ from: current, to: leftLayout });
    }
    const rightLayout = place(node.right, depth + 1, current);
    if (rightLayout) {
      edges.push({ from: current, to: rightLayout });
    }
    return current;
  };

  place(snapshot, 0, null);
  const width = Math.max(340, padX * 2 + Math.max(1, orderIndex) * colStep);
  const height = Math.max(190, padTop + (maxDepth + 1) * rowStep + padBottom);
  return { nodes, edges, width, height, nodeWidth, nodeHeight };
}

function renderTreapSvg(svg, snapshot, options = {}) {
  const {
    compact = false,
    splitThreshold = null,
    highlightKey = null,
    pathKeys = new Set(),
    forcedPartition = null,
  } = options;

  if (!snapshot) {
    svg.replaceChildren();
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    return;
  }

  const layout = computeTreeLayout(
    snapshot,
    compact
      ? { nodeWidth: 94, nodeHeight: 46, colStep: 108, rowStep: 76, padX: 22, padTop: 28, padBottom: 28 }
      : { nodeWidth: 114, nodeHeight: 56, colStep: 132, rowStep: 96, padX: 38, padTop: 48, padBottom: 46 }
  );

  svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
  svg.setAttribute('width', String(layout.width));
  svg.setAttribute('height', String(layout.height));

  const children = [];

  // Draw optional split boundary line between max key <= T and min key > T.
  if (splitThreshold !== null && forcedPartition === null && layout.nodes.length > 0) {
    const leftNodes = layout.nodes.filter((n) => n.key <= splitThreshold);
    const rightNodes = layout.nodes.filter((n) => n.key > splitThreshold);
    let boundaryX;
    if (leftNodes.length === 0) {
      boundaryX = rightNodes[0].x - layout.nodeWidth / 2 - 14;
    } else if (rightNodes.length === 0) {
      boundaryX = leftNodes[leftNodes.length - 1].x + layout.nodeWidth / 2 + 14;
    } else {
      boundaryX = (leftNodes[leftNodes.length - 1].x + rightNodes[0].x) / 2;
    }

    children.push(createSvgEl('line', {
      x1: boundaryX,
      y1: 22,
      x2: boundaryX,
      y2: layout.height - 16,
      class: 'split-boundary-line',
    }));

    const labelText = `T = ${formatNum(splitThreshold)}`;
    const pillWidth = Math.max(66, labelText.length * 7.6 + 18);
    const pillCenterX = Math.min(
      layout.width - pillWidth / 2 - 4,
      Math.max(pillWidth / 2 + 4, boundaryX)
    );
    children.push(createSvgEl('rect', {
      x: pillCenterX - pillWidth / 2,
      y: 8,
      width: pillWidth,
      height: 20,
      rx: 10,
      class: 'split-boundary-pill',
    }));
    const textEl = createSvgEl('text', {
      x: pillCenterX,
      y: 21.5,
      class: 'split-boundary-text',
    });
    textEl.textContent = labelText;
    children.push(textEl);
  }

  // Draw edges underneath nodes.
  for (const edge of layout.edges) {
    const classes = ['treap-edge'];
    const bothPath = pathKeys.has(edge.from.key) && pathKeys.has(edge.to.key);
    if (bothPath) {
      classes.push('is-search-path');
    } else if (forcedPartition === 'left') {
      classes.push('is-left-edge');
    } else if (forcedPartition === 'right') {
      classes.push('is-right-edge');
    } else if (splitThreshold !== null) {
      const fromLeft = edge.from.key <= splitThreshold;
      const toLeft = edge.to.key <= splitThreshold;
      if (fromLeft !== toLeft) classes.push('is-cut-edge');
      else if (fromLeft) classes.push('is-left-edge');
      else classes.push('is-right-edge');
    }

    children.push(createSvgEl('line', {
      x1: edge.from.x,
      y1: edge.from.y + layout.nodeHeight / 2 - 4,
      x2: edge.to.x,
      y2: edge.to.y - layout.nodeHeight / 2 + 4,
      class: classes.join(' '),
    }));
  }

  // Draw dual-badge nodes with BST key, heap priority, and subtree size pill.
  const nw = layout.nodeWidth;
  const nh = layout.nodeHeight;
  const badgeGap = 5;
  const badgeH = compact ? 22 : 25;
  const badgeW = (nw - 14 - badgeGap) / 2;

  for (const node of layout.nodes) {
    const classes = ['treap-node'];
    if (forcedPartition === 'left') {
      classes.push('is-split-left');
    } else if (forcedPartition === 'right') {
      classes.push('is-split-right');
    } else if (splitThreshold !== null) {
      classes.push(node.key <= splitThreshold ? 'is-split-left' : 'is-split-right');
    }

    if (highlightKey !== null && node.key === highlightKey) {
      classes.push('is-kth');
    } else if (pathKeys.has(node.key)) {
      classes.push('is-path');
    }

    const group = createSvgEl('g', { class: classes.join(' ') });
    const tooltip = createSvgEl('title');
    tooltip.textContent = `Key: ${formatNum(node.key)} | Priority: ${formatNum(node.priority)} | Subtree Size: ${node.size}${node.label ? ` | Artifact: ${node.label}` : ''}`;
    group.appendChild(tooltip);

    const frameX = node.x - nw / 2;
    const frameY = node.y - nh / 2;
    group.appendChild(createSvgEl('rect', {
      x: frameX,
      y: frameY,
      width: nw,
      height: nh,
      rx: 10,
      class: 'treap-node-frame',
    }));

    const badgeY = frameY + (compact ? 11 : 14);
    const keyBadgeX = frameX + 7;
    const prioBadgeX = keyBadgeX + badgeW + badgeGap;

    group.appendChild(createSvgEl('rect', {
      x: keyBadgeX,
      y: badgeY,
      width: badgeW,
      height: badgeH,
      rx: 6,
      class: 'badge-key-bg',
    }));
    const keyText = createSvgEl('text', {
      x: keyBadgeX + badgeW / 2,
      y: badgeY + badgeH / 2 + 4,
      class: 'badge-key-text',
    });
    keyText.textContent = formatNum(node.key);
    group.appendChild(keyText);

    group.appendChild(createSvgEl('rect', {
      x: prioBadgeX,
      y: badgeY,
      width: badgeW,
      height: badgeH,
      rx: 6,
      class: 'badge-priority-bg',
    }));
    const prioText = createSvgEl('text', {
      x: prioBadgeX + badgeW / 2,
      y: badgeY + badgeH / 2 + 4,
      class: 'badge-priority-text',
    });
    prioText.textContent = `P:${formatNum(node.priority)}`;
    group.appendChild(prioText);

    // Subtree size pill centered along the bottom edge.
    const pillTextStr = `sz:${node.size}`;
    const pillW = Math.max(40, pillTextStr.length * 6.5 + 14);
    const pillH = compact ? 15 : 17;
    const pillX = node.x - pillW / 2;
    const pillY = frameY + nh - pillH / 2 - 2;
    group.appendChild(createSvgEl('rect', {
      x: pillX,
      y: pillY,
      width: pillW,
      height: pillH,
      rx: pillH / 2,
      class: 'size-pill-bg',
    }));
    const pillText = createSvgEl('text', {
      x: node.x,
      y: pillY + pillH / 2 + 3.2,
      class: 'size-pill-text',
    });
    pillText.textContent = pillTextStr;
    group.appendChild(pillText);

    if (!compact && node.label) {
      const labelEl = createSvgEl('text', {
        x: node.x,
        y: frameY + nh + 20,
        class: 'node-artifact-label',
      });
      labelEl.textContent = truncateLabel(node.label);
      group.appendChild(labelEl);
    }

    children.push(group);
  }

  svg.replaceChildren(...children);
}

if (typeof document !== 'undefined') {
  const treap = new VirtualMuseum3dTreap({
    heapMode: 'max',
    rng: () => Math.floor(Math.random() * 100),
  });
  treap.loadPreset(MUSEUM_ARTIFACT_PRESET);

  const state = {
    splitThreshold: null,
    highlightKey: null,
    pathKeys: new Set(),
    log: [],
    extraCursor: 0,
  };

  const els = {
    modeMaxBtn: document.getElementById('mode-max-btn'),
    modeMinBtn: document.getElementById('mode-min-btn'),
    metricSize: document.getElementById('metric-size'),
    metricSizeNote: document.getElementById('metric-size-note'),
    metricHeight: document.getElementById('metric-height'),
    metricHeightNote: document.getElementById('metric-height-note'),
    metricRoot: document.getElementById('metric-root'),
    metricRootNote: document.getElementById('metric-root-note'),
    metricInvariant: document.getElementById('metric-invariant'),
    metricInvariantNote: document.getElementById('metric-invariant-note'),
    insertKey: document.getElementById('insert-key'),
    insertPriority: document.getElementById('insert-priority'),
    insertLabel: document.getElementById('insert-label'),
    insertBtn: document.getElementById('insert-btn'),
    insertRandomBtn: document.getElementById('insert-random-btn'),
    eraseKey: document.getElementById('erase-key'),
    eraseBtn: document.getElementById('erase-btn'),
    kthInput: document.getElementById('kth-input'),
    kthBtn: document.getElementById('kth-btn'),
    splitThreshold: document.getElementById('split-threshold'),
    splitPreviewBtn: document.getElementById('split-preview-btn'),
    splitRoundtripBtn: document.getElementById('split-roundtrip-btn'),
    splitClearBtn: document.getElementById('split-clear-btn'),
    presetBtn: document.getElementById('preset-btn'),
    shuffleBtn: document.getElementById('shuffle-btn'),
    clearAllBtn: document.getElementById('clear-all-btn'),
    statusBanner: document.getElementById('status-banner'),
    mainTreeEmpty: document.getElementById('main-tree-empty'),
    mainTreeSvg: document.getElementById('main-tree-svg'),
    splitPreviewSection: document.getElementById('split-preview-section'),
    splitLeftRule: document.getElementById('split-left-rule'),
    splitRightRule: document.getElementById('split-right-rule'),
    splitLeftMeta: document.getElementById('split-left-meta'),
    splitRightMeta: document.getElementById('split-right-meta'),
    splitLeftSvg: document.getElementById('split-left-svg'),
    splitRightSvg: document.getElementById('split-right-svg'),
    splitLeftKeys: document.getElementById('split-left-keys'),
    splitRightKeys: document.getElementById('split-right-keys'),
    inorderMeta: document.getElementById('inorder-meta'),
    inorderBody: document.getElementById('inorder-body'),
    opLog: document.getElementById('op-log'),
  };

  const setStatus = (message, tone = 'ok') => {
    els.statusBanner.textContent = message;
    els.statusBanner.className = 'status-banner';
    if (tone === 'warn') els.statusBanner.classList.add('is-warn');
    else if (tone === 'error') els.statusBanner.classList.add('is-error');
    else if (tone === 'info') els.statusBanner.classList.add('is-info');
  };

  const pushLog = (message) => {
    state.log.unshift(message);
    if (state.log.length > 8) state.log.length = 8;
  };

  const parseFiniteInput = (inputEl, name) => {
    const raw = inputEl.value.trim();
    if (raw === '') return { ok: false, error: `Enter a numeric value for ${name}.` };
    const value = Number(raw);
    if (!Number.isFinite(value)) return { ok: false, error: `${name} must be a finite number.` };
    return { ok: true, value };
  };

  const renderKeyChips = (container, keys, variant) => {
    if (keys.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'key-chip';
      empty.textContent = 'Empty partition';
      container.replaceChildren(empty);
      return;
    }
    container.replaceChildren(...keys.map((key) => {
      const chip = document.createElement('span');
      chip.className = `key-chip ${variant}`;
      chip.textContent = formatNum(key);
      return chip;
    }));
  };

  const render = () => {
    const validation = treap.validate();
    const size = treap.size;
    const height = treap.height;
    const optimalHeight = size === 0 ? 0 : Math.floor(Math.log2(size)) + 1;

    els.metricSize.textContent = String(size);
    els.metricSizeNote.textContent = size === 1 ? '1 active artifact' : `${size} active artifacts`;
    els.metricHeight.textContent = String(height);
    els.metricHeightNote.textContent = `Optimal: ${optimalHeight} · ${treap.heapMode === 'max' ? 'Max-Heap' : 'Min-Heap'}`;

    if (treap.root) {
      els.metricRoot.textContent = `${formatNum(treap.root.key)} · P:${formatNum(treap.root.priority)}`;
      els.metricRootNote.textContent = treap.root.label ? treap.root.label : 'Heap apex';
    } else {
      els.metricRoot.textContent = '—';
      els.metricRootNote.textContent = 'Empty tree';
    }

    els.metricInvariant.textContent = validation.valid ? 'VALID' : 'BROKEN';
    els.metricInvariant.className = `metric-value ${validation.valid ? 'is-valid' : 'is-invalid'}`;
    els.metricInvariantNote.textContent = validation.valid
      ? 'BST · Heap · Size verified'
      : validation.reasons[0] || 'Check invariants';

    const isMax = treap.heapMode === 'max';
    els.modeMaxBtn.classList.toggle('is-active', isMax);
    els.modeMaxBtn.setAttribute('aria-pressed', String(isMax));
    els.modeMinBtn.classList.toggle('is-active', !isMax);
    els.modeMinBtn.setAttribute('aria-pressed', String(!isMax));

    const snapshot = treap.toSnapshot();
    els.mainTreeEmpty.hidden = size > 0;
    els.mainTreeSvg.style.display = size > 0 ? 'block' : 'none';
    renderTreapSvg(els.mainTreeSvg, snapshot, {
      splitThreshold: state.splitThreshold,
      highlightKey: state.highlightKey,
      pathKeys: state.pathKeys,
    });

    if (state.splitThreshold !== null && size > 0) {
      const preview = treap.splitPreview(state.splitThreshold);
      els.splitPreviewSection.hidden = false;
      els.splitLeftRule.textContent = `k ≤ ${formatNum(preview.threshold)}`;
      els.splitRightRule.textContent = `k > ${formatNum(preview.threshold)}`;
      els.splitLeftMeta.textContent = `${preview.leftCount} nodes · h=${preview.leftHeight}`;
      els.splitRightMeta.textContent = `${preview.rightCount} nodes · h=${preview.rightHeight}`;
      renderTreapSvg(els.splitLeftSvg, preview.leftSnapshot, { compact: true, forcedPartition: 'left' });
      renderTreapSvg(els.splitRightSvg, preview.rightSnapshot, { compact: true, forcedPartition: 'right' });
      renderKeyChips(els.splitLeftKeys, preview.leftKeys, 'key-chip-left');
      renderKeyChips(els.splitRightKeys, preview.rightKeys, 'key-chip-right');
    } else {
      els.splitPreviewSection.hidden = true;
    }

    const entries = treap.inorder();
    els.inorderMeta.textContent = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
    els.inorderBody.replaceChildren(...entries.map((entry, idx) => {
      const tr = document.createElement('tr');
      const isKth = state.highlightKey !== null && entry.key === state.highlightKey;
      const isLeft = state.splitThreshold !== null && entry.key <= state.splitThreshold;
      const isRight = state.splitThreshold !== null && entry.key > state.splitThreshold;

      if (isKth) tr.className = 'is-kth-row';
      else if (isLeft) tr.className = 'is-left-row';
      else if (isRight) tr.className = 'is-right-row';

      const cells = [
        String(idx + 1),
        formatNum(entry.key),
        formatNum(entry.priority),
        String(entry.size),
        entry.label || '—',
      ];
      cells.forEach((text, colIdx) => {
        const td = document.createElement('td');
        if (colIdx === 4) td.className = 'artifact-col';
        td.textContent = text;
        tr.appendChild(td);
      });

      const partTd = document.createElement('td');
      const tag = document.createElement('span');
      if (state.splitThreshold === null) {
        tag.className = 'partition-tag partition-tag-none';
        tag.textContent = '—';
      } else if (isLeft) {
        tag.className = 'partition-tag partition-tag-left';
        tag.textContent = 'Left ≤ T';
      } else {
        tag.className = 'partition-tag partition-tag-right';
        tag.textContent = 'Right > T';
      }
      partTd.appendChild(tag);
      tr.appendChild(partTd);
      return tr;
    }));

    els.opLog.replaceChildren(...state.log.map((line) => {
      const li = document.createElement('li');
      li.textContent = line;
      return li;
    }));
  };

  const handleInsert = () => {
    const keyParsed = parseFiniteInput(els.insertKey, 'Catalog Key');
    if (!keyParsed.ok) {
      setStatus(keyParsed.error, 'error');
      return;
    }

    let priority;
    const rawPrio = els.insertPriority.value.trim();
    if (rawPrio !== '') {
      const prioParsed = parseFiniteInput(els.insertPriority, 'Priority');
      if (!prioParsed.ok) {
        setStatus(prioParsed.error, 'error');
        return;
      }
      priority = prioParsed.value;
    }

    const labelRaw = els.insertLabel.value.trim();
    const labelArg = labelRaw === '' ? undefined : labelRaw;
    const result = treap.insert(keyParsed.value, priority, labelArg);

    state.highlightKey = result.key;
    state.pathKeys = new Set([result.key]);
    const action = result.updated ? 'Updated' : 'Inserted';
    const msg = `${action} key ${formatNum(result.key)} (priority=${formatNum(result.priority)}${result.label ? `, "${result.label}"` : ''}) · n=${result.size}.`;
    pushLog(msg);
    setStatus(msg, 'ok');
    els.insertKey.value = '';
    els.insertPriority.value = '';
    els.insertLabel.value = '';
    render();
  };

  const handleInsertRandom = () => {
    let key = 100 + Math.floor(Math.random() * 1100);
    while (treap.find(key) !== null) {
      key += 17;
    }
    const label = EXTRA_ARTIFACTS[state.extraCursor % EXTRA_ARTIFACTS.length];
    state.extraCursor += 1;
    const result = treap.insert(key, undefined, label);
    state.highlightKey = result.key;
    state.pathKeys = new Set([result.key]);
    const msg = `Inserted random artifact "${label}" key=${result.key}, priority=${result.priority}.`;
    pushLog(msg);
    setStatus(msg, 'ok');
    render();
  };

  const handleErase = () => {
    const parsed = parseFiniteInput(els.eraseKey, 'Erase Key');
    if (!parsed.ok) {
      setStatus(parsed.error, 'error');
      return;
    }
    const removed = treap.erase(parsed.value);
    if (state.highlightKey === parsed.value) {
      state.highlightKey = null;
      state.pathKeys = new Set();
    }
    if (removed) {
      const msg = `Erased key ${formatNum(parsed.value)} · remaining n=${treap.size}.`;
      pushLog(msg);
      setStatus(msg, 'ok');
    } else {
      const msg = `Key ${formatNum(parsed.value)} not found — tree unchanged.`;
      pushLog(msg);
      setStatus(msg, 'warn');
    }
    els.eraseKey.value = '';
    render();
  };

  const handleKth = () => {
    const parsed = parseFiniteInput(els.kthInput, 'k');
    if (!parsed.ok || !Number.isInteger(parsed.value)) {
      setStatus('k must be an integer between 1 and n.', 'error');
      return;
    }
    const match = treap.kthNode(parsed.value);
    if (!match) {
      state.highlightKey = null;
      state.pathKeys = new Set();
      const msg = `k=${parsed.value} is out of range (valid: 1..${treap.size}).`;
      pushLog(msg);
      setStatus(msg, 'warn');
      render();
      return;
    }
    state.highlightKey = match.key;
    state.pathKeys = new Set(match.path);
    const msg = `kthElement(${match.rank}) = ${formatNum(match.key)} (P:${formatNum(match.priority)}, sz:${match.size}${match.label ? `, "${match.label}"` : ''}) · path [${match.path.join(' → ')}].`;
    pushLog(msg);
    setStatus(msg, 'info');
    render();
  };

  const handleSplitPreview = () => {
    const parsed = parseFiniteInput(els.splitThreshold, 'Split Threshold');
    if (!parsed.ok) {
      setStatus(parsed.error, 'error');
      return;
    }
    state.splitThreshold = parsed.value;
    state.highlightKey = null;
    state.pathKeys = new Set();
    const preview = treap.splitPreview(parsed.value);
    const msg = `Split boundary highlighted at T=${formatNum(parsed.value)} → Left (≤ T): ${preview.leftCount} nodes, Right (> T): ${preview.rightCount} nodes.`;
    pushLog(msg);
    setStatus(msg, 'info');
    render();
  };

  const handleSplitRoundtrip = () => {
    const parsed = parseFiniteInput(els.splitThreshold, 'Split Threshold');
    if (!parsed.ok) {
      setStatus(parsed.error, 'error');
      return;
    }
    state.splitThreshold = parsed.value;
    state.highlightKey = null;
    state.pathKeys = new Set();
    const result = treap.roundtripSplitMerge(parsed.value);
    const msg = `Split(${formatNum(result.threshold)}) → Merge roundtrip: L=${result.leftCount}, R=${result.rightCount}, parity=${result.parity ? 'MATCH' : 'MISMATCH'}, valid=${result.validation.valid}.`;
    pushLog(msg);
    setStatus(msg, result.parity && result.validation.valid ? 'ok' : 'error');
    render();
  };

  const handleSplitClear = () => {
    state.splitThreshold = null;
    pushLog('Cleared split boundary highlight.');
    setStatus('Split boundary cleared.', 'info');
    render();
  };

  const handleModeChange = (mode) => {
    if (treap.heapMode === mode) return;
    treap.setHeapMode(mode);
    state.highlightKey = null;
    state.pathKeys = new Set();
    const msg = `Switched to ${mode === 'max' ? 'Max-Heap' : 'Min-Heap'} ordering and rebalanced ${treap.size} nodes.`;
    pushLog(msg);
    setStatus(msg, 'info');
    render();
  };

  const handleLoadPreset = () => {
    treap.loadPreset(MUSEUM_ARTIFACT_PRESET);
    state.splitThreshold = 500;
    state.highlightKey = null;
    state.pathKeys = new Set();
    const msg = `Loaded ${treap.size} curated Virtual Museum 3D artifacts with split boundary T=500.`;
    pushLog(msg);
    setStatus(msg, 'ok');
    render();
  };

  const handleShuffle = () => {
    const entries = treap.inorder();
    if (entries.length === 0) {
      setStatus('Insert artifacts before shuffling priorities.', 'warn');
      return;
    }
    treap.clear();
    for (const entry of entries) {
      treap.insert(entry.key, undefined, entry.label);
    }
    state.highlightKey = null;
    state.pathKeys = new Set();
    const msg = `Re-randomized priorities for ${treap.size} nodes (new height=${treap.height}).`;
    pushLog(msg);
    setStatus(msg, 'ok');
    render();
  };

  const handleClearAll = () => {
    treap.clear();
    state.splitThreshold = null;
    state.highlightKey = null;
    state.pathKeys = new Set();
    const msg = 'Cleared all artifacts from the treap index.';
    pushLog(msg);
    setStatus(msg, 'warn');
    render();
  };

  els.insertBtn.addEventListener('click', handleInsert);
  els.insertRandomBtn.addEventListener('click', handleInsertRandom);
  els.eraseBtn.addEventListener('click', handleErase);
  els.kthBtn.addEventListener('click', handleKth);
  els.splitPreviewBtn.addEventListener('click', handleSplitPreview);
  els.splitRoundtripBtn.addEventListener('click', handleSplitRoundtrip);
  els.splitClearBtn.addEventListener('click', handleSplitClear);
  els.modeMaxBtn.addEventListener('click', () => handleModeChange('max'));
  els.modeMinBtn.addEventListener('click', () => handleModeChange('min'));
  els.presetBtn.addEventListener('click', handleLoadPreset);
  els.shuffleBtn.addEventListener('click', handleShuffle);
  els.clearAllBtn.addEventListener('click', handleClearAll);

  [els.insertKey, els.insertPriority, els.insertLabel].forEach((input) => {
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') handleInsert();
    });
  });
  els.eraseKey.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') handleErase();
  });
  els.kthInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') handleKth();
  });
  els.splitThreshold.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') handleSplitPreview();
  });

  state.splitThreshold = 500;
  pushLog(`Initialized museum preset (${treap.size} artifacts, Max-Heap, split T=500).`);
  render();
}
