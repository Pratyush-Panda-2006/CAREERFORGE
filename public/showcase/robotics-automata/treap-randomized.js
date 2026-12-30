/**
 * AUTOMATA // Randomized Treap (BST + Min/Max-Heap) Balanced Index
 * Isolated Showcase Module for CAREERFORGE — Issue #8032
 *
 * Pure ES module with zero external dependencies.
 * All core operations (split, merge, insert, erase, kthElement) run in
 * expected O(log n) time and preserve BST, heap, and subtree-size invariants.
 */

const DEFAULT_PRIORITY_RANGE = 100000;
const SVG_NS = 'http://www.w3.org/2000/svg';

function normalizeNumber(value) {
  return value === 0 ? 0 : value;
}

function assertFiniteNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
  return normalizeNumber(value);
}

/**
 * Node inside a RoboticsAutomataTreap.
 */
export class TreapNode {
  constructor(key, priority, value = null, left = null, right = null) {
    this.key = assertFiniteNumber(key, 'key');
    this.priority = assertFiniteNumber(priority, 'priority');
    this.value = value;
    this.left = left;
    this.right = right;
    this.size = 1 + TreapNode.sizeOf(left) + TreapNode.sizeOf(right);
  }

  static sizeOf(node) {
    return node ? node.size : 0;
  }

  clone() {
    const copy = new TreapNode(this.key, this.priority, this.value, this.left, this.right);
    copy.size = this.size;
    return copy;
  }
}

/**
 * Computes non-overlapping 2D layout coordinates for rendering any treap root in SVG.
 * Uses in-order traversal for horizontal placement and depth for vertical placement.
 *
 * @param {TreapNode|null} root
 * @param {object} [options]
 * @returns {{ width: number, height: number, nodes: Array<object>, edges: Array<object> }}
 */
export function computeTreapLayout(root, options = {}) {
  const xSpacing = options.xSpacing ?? 122;
  const ySpacing = options.ySpacing ?? 102;
  const padX = options.padX ?? 76;
  const padY = options.padY ?? 58;

  if (!root) {
    return {
      width: 360,
      height: 180,
      nodes: [],
      edges: [],
    };
  }

  const nodes = [];
  const edges = [];
  const positions = new Map();
  let orderIndex = 0;
  let maxDepth = 0;

  const assignPositions = (node, depth) => {
    if (!node) return;
    assignPositions(node.left, depth + 1);
    const x = padX + orderIndex * xSpacing;
    const y = padY + depth * ySpacing;
    orderIndex += 1;
    if (depth > maxDepth) maxDepth = depth;
    positions.set(node, { x, y, depth });
    nodes.push({
      node,
      key: node.key,
      priority: node.priority,
      size: node.size,
      value: node.value,
      x,
      y,
      depth,
      isRoot: node === root,
    });
    assignPositions(node.right, depth + 1);
  };

  assignPositions(root, 0);

  const collectEdges = (node) => {
    if (!node) return;
    const from = positions.get(node);
    if (node.left) {
      const to = positions.get(node.left);
      edges.push({
        fromKey: node.key,
        toKey: node.left.key,
        direction: 'left',
        x1: from.x,
        y1: from.y,
        x2: to.x,
        y2: to.y,
      });
      collectEdges(node.left);
    }
    if (node.right) {
      const to = positions.get(node.right);
      edges.push({
        fromKey: node.key,
        toKey: node.right.key,
        direction: 'right',
        x1: from.x,
        y1: from.y,
        x2: to.x,
        y2: to.y,
      });
      collectEdges(node.right);
    }
  };

  collectEdges(root);

  return {
    width: Math.max(360, padX * 2 + Math.max(0, orderIndex - 1) * xSpacing),
    height: Math.max(200, padY * 2 + maxDepth * ySpacing + 28),
    nodes,
    edges,
  };
}

/**
 * In-memory Randomized Treap (BST on key + Max/Min-Heap on priority)
 * supporting persistent-spine split & merge, insert, erase, and 1-indexed
 * k-th order statistic queries in expected O(log n) time.
 */
export class RoboticsAutomataTreap {
  /**
   * @param {object} [options]
   * @param {'max'|'min'} [options.heapType='max'] Heap ordering mode for priorities.
   * @param {() => number} [options.rng=Math.random] PRNG returning values in [0, 1).
   */
  constructor(options = {}) {
    const heapType = options.heapType ?? 'max';
    if (heapType !== 'max' && heapType !== 'min') {
      throw new RangeError(`heapType must be "max" or "min", received "${heapType}"`);
    }
    const rng = options.rng ?? Math.random;
    if (typeof rng !== 'function') {
      throw new TypeError('rng must be a function');
    }

    this.heapType = heapType;
    this._rng = rng;
    this.root = null;
    this.stats = {
      inserts: 0,
      erases: 0,
      splits: 0,
      merges: 0,
      lookups: 0,
    };
  }

  /**
   * Total number of keys stored in the treap.
   */
  get size() {
    return TreapNode.sizeOf(this.root);
  }

  /**
   * Returns node height (0 for empty tree, 1 for single node).
   */
  height(node = this.root) {
    if (!node) return 0;
    return 1 + Math.max(this.height(node.left), this.height(node.right));
  }

  _nextPriority() {
    const raw = this._rng();
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      throw new TypeError('rng must return a finite number');
    }
    const unit = Math.abs(raw) % 1;
    return normalizeNumber(Math.floor(unit * DEFAULT_PRIORITY_RANGE));
  }

  _pull(node) {
    if (node) {
      node.size = 1 + TreapNode.sizeOf(node.left) + TreapNode.sizeOf(node.right);
    }
    return node;
  }

  _hasHigherPriority(a, b) {
    return this.heapType === 'max'
      ? a.priority >= b.priority
      : a.priority <= b.priority;
  }

  _unwrapNode(candidate) {
    if (candidate === null || candidate === undefined) return null;
    if (candidate instanceof RoboticsAutomataTreap) return candidate.root;
    if (
      typeof candidate === 'object' &&
      typeof candidate.key === 'number' &&
      typeof candidate.priority === 'number' &&
      'left' in candidate &&
      'right' in candidate
    ) {
      return candidate;
    }
    throw new TypeError('merge arguments must be TreapNode, RoboticsAutomataTreap, or null');
  }

  _maxKeyNode(node) {
    let cur = node;
    while (cur && cur.right) cur = cur.right;
    return cur;
  }

  _minKeyNode(node) {
    let cur = node;
    while (cur && cur.left) cur = cur.left;
    return cur;
  }

  /**
   * Splits `node` into `{ left: keys <= key, right: keys > key }` without mutating inputs.
   */
  _split(node, key) {
    if (!node) return { left: null, right: null };
    if (node.key <= key) {
      const { left, right } = this._split(node.right, key);
      const next = node.clone();
      next.right = left;
      this._pull(next);
      return { left: next, right };
    }
    const { left, right } = this._split(node.left, key);
    const next = node.clone();
    next.left = right;
    this._pull(next);
    return { left, right: next };
  }

  /**
   * Splits `node` into `{ left: keys < key, right: keys >= key }` without mutating inputs.
   */
  _splitLess(node, key) {
    if (!node) return { left: null, right: null };
    if (node.key < key) {
      const { left, right } = this._splitLess(node.right, key);
      const next = node.clone();
      next.right = left;
      this._pull(next);
      return { left: next, right };
    }
    const { left, right } = this._splitLess(node.left, key);
    const next = node.clone();
    next.left = right;
    this._pull(next);
    return { left, right: next };
  }

  /**
   * Merges two key-separated treap roots while cloning along the merge spine.
   */
  _merge(left, right) {
    if (!left) return right ? right.clone() : null;
    if (!right) return left.clone();
    if (this._hasHigherPriority(left, right)) {
      const next = left.clone();
      next.right = this._merge(left.right, right);
      return this._pull(next);
    }
    const next = right.clone();
    next.left = this._merge(left, right.left);
    return this._pull(next);
  }

  /**
   * Splits the current treap at threshold `key`.
   * Leaves `this.root` intact via O(log n) spine cloning.
   *
   * @param {number} key Split threshold. `left` holds keys <= key; `right` holds keys > key.
   * @returns {{ left: TreapNode|null, right: TreapNode|null }}
   */
  split(key) {
    const k = assertFiniteNumber(key, 'key');
    this.stats.splits += 1;
    return this._split(this.root, k);
  }

  /**
   * Merges two disjoint, strictly ordered treap roots (`max(left) < min(right)`).
   * Updates `this.root` to the merged root and returns it.
   *
   * @param {TreapNode|RoboticsAutomataTreap|null} left
   * @param {TreapNode|RoboticsAutomataTreap|null} right
   * @returns {TreapNode|null}
   */
  merge(left, right) {
    const leftRoot = this._unwrapNode(left);
    const rightRoot = this._unwrapNode(right);

    if (leftRoot && rightRoot) {
      const maxLeft = this._maxKeyNode(leftRoot);
      const minRight = this._minKeyNode(rightRoot);
      if (maxLeft.key >= minRight.key) {
        throw new RangeError(
          `Cannot merge overlapping/unordered partitions: max(left)=${maxLeft.key} >= min(right)=${minRight.key}`
        );
      }
    }

    this.stats.merges += 1;
    this.root = this._merge(leftRoot, rightRoot);
    return this.root;
  }

  /**
   * Inserts a key with optional explicit priority (auto-generated when omitted).
   * Existing keys are replaced in-place with updated priority/value while preserving strict BST order.
   *
   * @param {number} key
   * @param {number|null|undefined} [priority]
   * @param {any} [value=null]
   * @returns {TreapNode} The inserted/updated node.
   */
  insert(key, priority = undefined, value = null) {
    const k = assertFiniteNumber(key, 'key');
    const resolvedPriority =
      priority === undefined || priority === null
        ? this._nextPriority()
        : assertFiniteNumber(priority, 'priority');

    const { left, right: ge } = this._splitLess(this.root, k);
    const { left: existing, right } = this._split(ge, k);
    const resolvedValue = value !== null && value !== undefined
      ? value
      : existing
        ? existing.value
        : null;

    const newNode = new TreapNode(k, resolvedPriority, resolvedValue);
    this.root = this._merge(this._merge(left, newNode), right);
    this.stats.inserts += 1;
    this.stats.splits += 2;
    this.stats.merges += 2;
    return newNode;
  }

  /**
   * Erases a key from the treap if present.
   *
   * @param {number} key
   * @returns {boolean} True when the key existed and was removed.
   */
  erase(key) {
    const k = assertFiniteNumber(key, 'key');
    const { left, right: ge } = this._splitLess(this.root, k);
    const { left: target, right } = this._split(ge, k);
    this.stats.splits += 2;
    if (!target) return false;

    this.root = this._merge(left, right);
    this.stats.erases += 1;
    this.stats.merges += 1;
    return true;
  }

  /**
   * Searches for a key and returns its node or null.
   *
   * @param {number} key
   * @returns {TreapNode|null}
   */
  find(key) {
    const k = assertFiniteNumber(key, 'key');
    this.stats.lookups += 1;
    let cur = this.root;
    while (cur) {
      if (k === cur.key) return cur;
      cur = k < cur.key ? cur.left : cur.right;
    }
    return null;
  }

  /**
   * Returns true if `key` exists in the treap.
   */
  has(key) {
    return this.find(key) !== null;
  }

  /**
   * Returns the search path keys taken to reach `key` (or where it would live).
   */
  findPath(key) {
    const k = assertFiniteNumber(key, 'key');
    const path = [];
    let cur = this.root;
    while (cur) {
      path.push(cur.key);
      if (k === cur.key) break;
      cur = k < cur.key ? cur.left : cur.right;
    }
    return path;
  }

  /**
   * Returns the 1-indexed k-th smallest node, or null if k is out of range or non-integer.
   *
   * @param {number} k 1-indexed rank (1 = minimum, size = maximum).
   * @returns {TreapNode|null}
   */
  kthNode(k) {
    this.stats.lookups += 1;
    if (typeof k !== 'number' || !Number.isInteger(k) || k < 1 || k > this.size) {
      return null;
    }

    let remaining = k;
    let cur = this.root;
    while (cur) {
      const leftSize = TreapNode.sizeOf(cur.left);
      if (remaining === leftSize + 1) return cur;
      if (remaining <= leftSize) {
        cur = cur.left;
      } else {
        remaining -= leftSize + 1;
        cur = cur.right;
      }
    }
    return null;
  }

  /**
   * Returns the 1-indexed k-th smallest key, or null when out of range.
   *
   * @param {number} k 1-indexed rank (1 = minimum, size = maximum).
   * @returns {number|null}
   */
  kthElement(k) {
    const node = this.kthNode(k);
    return node ? node.key : null;
  }

  /**
   * Returns sorted entries with keys in ascending order.
   */
  toArray(root = this.root) {
    const result = [];
    const traverse = (node) => {
      if (!node) return;
      traverse(node.left);
      result.push({
        key: node.key,
        priority: node.priority,
        size: node.size,
        value: node.value,
      });
      traverse(node.right);
    };
    traverse(root);
    return result;
  }

  /**
   * Returns sorted keys in ascending order.
   */
  keys(root = this.root) {
    const result = [];
    const traverse = (node) => {
      if (!node) return;
      traverse(node.left);
      result.push(node.key);
      traverse(node.right);
    };
    traverse(root);
    return result;
  }

  /**
   * Removes all nodes and resets counters.
   */
  clear() {
    this.root = null;
    this.resetStats();
  }

  /**
   * Resets operation telemetry counters without altering tree contents.
   */
  resetStats() {
    this.stats = {
      inserts: 0,
      erases: 0,
      splits: 0,
      merges: 0,
      lookups: 0,
    };
  }

  /**
   * Switches between max-heap and min-heap modes and rebuilds the treap
   * preserving all existing keys, priorities, and values.
   *
   * @param {'max'|'min'} heapType
   */
  setHeapType(heapType) {
    if (heapType !== 'max' && heapType !== 'min') {
      throw new RangeError(`heapType must be "max" or "min", received "${heapType}"`);
    }
    if (this.heapType === heapType) return;
    const entries = this.toArray();
    this.heapType = heapType;
    this.root = null;
    for (const entry of entries) {
      this.insert(entry.key, entry.priority, entry.value);
    }
  }

  /**
   * Verifies strict BST ordering, heap priority ordering, and exact subtree sizes.
   *
   * @param {TreapNode|null} [root=this.root]
   */
  verifyInvariants(root = this.root) {
    let bstValid = true;
    let heapValid = true;
    let sizeValid = true;
    const errors = [];

    const check = (node, minKey, maxKey, parent) => {
      if (!node) return { count: 0, height: 0 };

      if (node.key <= minKey || node.key >= maxKey) {
        bstValid = false;
        errors.push(`BST violation at key=${node.key} (expected (${minKey}, ${maxKey}))`);
      }

      if (parent && !this._hasHigherPriority(parent, node)) {
        heapValid = false;
        const op = this.heapType === 'max' ? '>=' : '<=';
        errors.push(
          `Heap violation (${this.heapType}): parent(${parent.key}, p=${parent.priority}) !${op} child(${node.key}, p=${node.priority})`
        );
      }

      const leftInfo = check(node.left, minKey, node.key, node);
      const rightInfo = check(node.right, node.key, maxKey, node);
      const actualCount = 1 + leftInfo.count + rightInfo.count;

      if (node.size !== actualCount) {
        sizeValid = false;
        errors.push(`Size mismatch at key=${node.key}: stored=${node.size}, actual=${actualCount}`);
      }

      return {
        count: actualCount,
        height: 1 + Math.max(leftInfo.height, rightInfo.height),
      };
    };

    const summary = check(root, -Infinity, Infinity, null);

    return {
      valid: bstValid && heapValid && sizeValid,
      bstValid,
      heapValid,
      sizeValid,
      nodeCount: summary.count,
      height: summary.height,
      errors,
    };
  }

  /**
   * Returns snapshot telemetry for UI indicators and diagnostics.
   */
  getMetrics() {
    const audit = this.verifyInvariants();
    const minNode = this._minKeyNode(this.root);
    const maxNode = this._maxKeyNode(this.root);
    const expectedHeight =
      audit.nodeCount === 0 ? 0 : Number((1.44 * Math.log2(audit.nodeCount + 1)).toFixed(2));

    return {
      size: audit.nodeCount,
      height: audit.height,
      expectedHeight,
      heapType: this.heapType,
      minKey: minNode ? minNode.key : null,
      maxKey: maxNode ? maxNode.key : null,
      rootKey: this.root ? this.root.key : null,
      rootPriority: this.root ? this.root.priority : null,
      invariantValid: audit.valid,
      stats: { ...this.stats },
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser UI Controller (never executes under Node unit tests)               */
/* -------------------------------------------------------------------------- */

const KINEMATICS_PRESET = [
  { key: 12, priority: 48200, label: 'J1-Base' },
  { key: 24, priority: 83400, label: 'J2-Shldr' },
  { key: 38, priority: 31500, label: 'J3-Elbow' },
  { key: 45, priority: 96100, label: 'Core-IMU' },
  { key: 52, priority: 64900, label: 'J4-Wrist' },
  { key: 67, priority: 77800, label: 'EE-Grip' },
  { key: 74, priority: 29400, label: 'LIDAR-Fw' },
  { key: 83, priority: 54700, label: 'Opt-Flow' },
  { key: 91, priority: 18600, label: 'Torque-X' },
];

const ROBOTICS_LABELS = [
  'Servo-A',
  'Servo-B',
  'Actuator',
  'Encoder',
  'LIDAR',
  'Sonar',
  'Gripper',
  'IMU-Yaw',
  'Bus-CAN',
  'Arm-IK',
  'Brake-Z',
  'Cam-Nav',
];

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    el.setAttribute(name, String(value));
  }
  return el;
}

function formatPriority(priority) {
  if (Number.isInteger(priority)) return String(priority);
  return Number(priority.toFixed(2)).toString();
}

function renderTreapSvg(svgEl, emptyEl, root, options = {}) {
  const {
    highlightKey = null,
    highlightMode = null,
    highlightPath = new Set(),
    splitThreshold = null,
    partitionSide = null,
  } = options;

  while (svgEl.firstChild) {
    svgEl.removeChild(svgEl.firstChild);
  }

  if (!root) {
    svgEl.classList.add('is-hidden');
    emptyEl.classList.remove('is-hidden');
    return;
  }

  svgEl.classList.remove('is-hidden');
  emptyEl.classList.add('is-hidden');

  const layout = computeTreapLayout(root);
  svgEl.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
  svgEl.setAttribute('width', String(layout.width));
  svgEl.setAttribute('height', String(layout.height));

  // Optional live split-boundary guide line inside the unified tree
  if (splitThreshold !== null && partitionSide === null) {
    let maxLeftX = -Infinity;
    let minRightX = Infinity;
    for (const item of layout.nodes) {
      if (item.key <= splitThreshold) {
        if (item.x > maxLeftX) maxLeftX = item.x;
      } else if (item.x < minRightX) {
        minRightX = item.x;
      }
    }

    let boundaryX = null;
    if (Number.isFinite(maxLeftX) && Number.isFinite(minRightX)) {
      boundaryX = (maxLeftX + minRightX) / 2;
    } else if (Number.isFinite(maxLeftX)) {
      boundaryX = maxLeftX + 61;
    } else if (Number.isFinite(minRightX)) {
      boundaryX = minRightX - 61;
    }

    if (boundaryX !== null) {
      svgEl.appendChild(
        createSvgElement('line', {
          x1: boundaryX,
          y1: 12,
          x2: boundaryX,
          y2: layout.height - 12,
          class: 'split-boundary-line',
        })
      );
      const bLabel = createSvgElement('text', {
        x: boundaryX,
        y: 22,
        'text-anchor': 'middle',
        class: 'split-boundary-label',
      });
      bLabel.textContent = `split ≤ ${splitThreshold} | > ${splitThreshold}`;
      svgEl.appendChild(bLabel);
    }
  }

  const edgeLayer = createSvgElement('g', { class: 'edge-layer' });
  for (const edge of layout.edges) {
    const classes = ['treap-edge'];
    if (partitionSide === 'left') {
      classes.push('edge-split-left');
    } else if (partitionSide === 'right') {
      classes.push('edge-split-right');
    } else if (highlightPath.has(edge.fromKey) && highlightPath.has(edge.toKey)) {
      classes.push('edge-highlighted');
    } else if (splitThreshold !== null) {
      const fromLeft = edge.fromKey <= splitThreshold;
      const toLeft = edge.toKey <= splitThreshold;
      if (fromLeft !== toLeft) {
        classes.push('edge-cross-split');
      }
    }

    edgeLayer.appendChild(
      createSvgElement('line', {
        x1: edge.x1,
        y1: edge.y1 + 20,
        x2: edge.x2,
        y2: edge.y2 - 20,
        class: classes.join(' '),
      })
    );
  }
  svgEl.appendChild(edgeLayer);

  const nodeLayer = createSvgElement('g', { class: 'node-layer' });
  const cardW = 92;
  const cardH = 44;

  for (const item of layout.nodes) {
    const groupClasses = ['treap-node-group'];
    if (item.isRoot) groupClasses.push('node-root');

    if (partitionSide === 'left') {
      groupClasses.push('node-split-left');
    } else if (partitionSide === 'right') {
      groupClasses.push('node-split-right');
    } else if (splitThreshold !== null) {
      groupClasses.push(item.key <= splitThreshold ? 'node-split-left' : 'node-split-right');
    }

    if (highlightKey !== null && item.key === highlightKey) {
      if (highlightMode === 'kth') groupClasses.push('node-active-kth');
      else if (highlightMode === 'insert') groupClasses.push('node-active-insert');
      else groupClasses.push('node-active-found');
    }

    const g = createSvgElement('g', {
      class: groupClasses.join(' '),
      transform: `translate(${item.x}, ${item.y})`,
      'data-key': item.key,
    });

    const title = createSvgElement('title');
    title.textContent = `Key: ${item.key} | Priority: ${item.priority} | Subtree size: ${item.size}${item.value ? ` | Label: ${item.value}` : ''}`;
    g.appendChild(title);

    // Outer node card
    g.appendChild(
      createSvgElement('rect', {
        x: -cardW / 2,
        y: -cardH / 2,
        width: cardW,
        height: cardH,
        rx: 10,
        class: 'node-card',
      })
    );

    // Dual-badge divider between BST key (top) and Heap priority (bottom)
    g.appendChild(
      createSvgElement('line', {
        x1: -cardW / 2 + 1,
        y1: 0,
        x2: cardW / 2 - 1,
        y2: 0,
        class: 'node-divider',
      })
    );

    // Top-half BST key badge
    g.appendChild(
      createSvgElement('rect', {
        x: -cardW / 2 + 2,
        y: -cardH / 2 + 2,
        width: cardW - 4,
        height: cardH / 2 - 3,
        rx: 8,
        class: 'node-key-badge',
      })
    );

    const keyText = createSvgElement('text', {
      x: 0,
      y: -7,
      'text-anchor': 'middle',
      class: 'node-key-text',
    });
    keyText.textContent = `K: ${item.key}`;
    g.appendChild(keyText);

    // Bottom-half Heap priority badge
    g.appendChild(
      createSvgElement('rect', {
        x: -cardW / 2 + 2,
        y: 1,
        width: cardW - 4,
        height: cardH / 2 - 3,
        rx: 8,
        class: 'node-priority-badge',
      })
    );

    const prioText = createSvgElement('text', {
      x: 0,
      y: 14,
      'text-anchor': 'middle',
      class: 'node-priority-text',
    });
    prioText.textContent = `P: ${formatPriority(item.priority)}`;
    g.appendChild(prioText);

    // Subtree size pill on top-right corner
    const szLabel = `sz:${item.size}`;
    const pillW = Math.max(34, szLabel.length * 6.5 + 8);
    const pillCenterX = cardW / 2 - 12;
    g.appendChild(
      createSvgElement('rect', {
        x: pillCenterX - pillW / 2,
        y: -cardH / 2 - 10,
        width: pillW,
        height: 16,
        rx: 8,
        class: 'node-size-pill',
      })
    );
    const szText = createSvgElement('text', {
      x: pillCenterX,
      y: -cardH / 2 + 1,
      'text-anchor': 'middle',
      class: 'node-size-text',
    });
    szText.textContent = szLabel;
    g.appendChild(szText);

    // Optional compact robotics label beneath node
    if (item.value) {
      const subLabel = createSvgElement('text', {
        x: 0,
        y: cardH / 2 + 13,
        'text-anchor': 'middle',
        class: 'node-label-text',
      });
      subLabel.textContent = String(item.value).slice(0, 12);
      g.appendChild(subLabel);
    }

    nodeLayer.appendChild(g);
  }

  svgEl.appendChild(nodeLayer);
}

function initBrowserApp() {
  const treap = new RoboticsAutomataTreap({ heapType: 'max' });
  let lastSplit = null;
  let splitThresholdPreview = null;
  let highlightKey = null;
  let highlightMode = null;
  let highlightPath = new Set();

  const els = {
    insertForm: document.getElementById('insert-form'),
    insertKey: document.getElementById('insert-key'),
    insertPriority: document.getElementById('insert-priority'),
    insertLabel: document.getElementById('insert-label'),
    eraseForm: document.getElementById('erase-form'),
    eraseKey: document.getElementById('erase-key'),
    kthForm: document.getElementById('kth-form'),
    kthInput: document.getElementById('kth-input'),
    splitForm: document.getElementById('split-form'),
    splitThreshold: document.getElementById('split-threshold'),
    btnSplit: document.getElementById('btn-split'),
    btnMerge: document.getElementById('btn-merge'),
    btnClearSplit: document.getElementById('btn-clear-split'),
    heapMaxBtn: document.getElementById('heap-max-btn'),
    heapMinBtn: document.getElementById('heap-min-btn'),
    btnPresetKinematics: document.getElementById('btn-preset-kinematics'),
    btnInsertRandom: document.getElementById('btn-insert-random'),
    btnStressSample: document.getElementById('btn-stress-sample'),
    btnClearAll: document.getElementById('btn-clear-all'),
    statusBanner: document.getElementById('status-banner'),
    invariantPill: document.getElementById('invariant-pill'),
    heapModeBadge: document.getElementById('heap-mode-badge'),
    viewModeBadge: document.getElementById('view-mode-badge'),
    metricSize: document.getElementById('metric-size'),
    metricHeight: document.getElementById('metric-height'),
    metricExpectedHeight: document.getElementById('metric-expected-height'),
    metricRoot: document.getElementById('metric-root'),
    metricSplitsMerges: document.getElementById('metric-splits-merges'),
    metricOps: document.getElementById('metric-ops'),
    unifiedView: document.getElementById('unified-view'),
    treapSvg: document.getElementById('treap-svg'),
    treapEmpty: document.getElementById('treap-empty'),
    splitView: document.getElementById('split-view'),
    splitLeftCount: document.getElementById('split-left-count'),
    splitRightCount: document.getElementById('split-right-count'),
    splitThresholdDisplay: document.getElementById('split-threshold-display'),
    splitLeftSvg: document.getElementById('split-left-svg'),
    splitRightSvg: document.getElementById('split-right-svg'),
    splitLeftEmpty: document.getElementById('split-left-empty'),
    splitRightEmpty: document.getElementById('split-right-empty'),
    inorderStrip: document.getElementById('inorder-strip'),
    opLog: document.getElementById('op-log'),
  };

  if (!els.treapSvg || !els.insertForm) return;

  function setStatus(message, level = 'info') {
    els.statusBanner.textContent = message;
    els.statusBanner.className = `status-banner status-${level}`;
  }

  function addLog(tag, message) {
    const item = document.createElement('li');
    item.className = 'log-entry';

    const badge = document.createElement('span');
    badge.className = `log-tag log-tag-${tag.toLowerCase()}`;
    badge.textContent = tag.toUpperCase();

    const text = document.createElement('span');
    text.className = 'log-msg';
    text.textContent = message;

    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = new Date().toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    item.appendChild(badge);
    item.appendChild(text);
    item.appendChild(time);
    els.opLog.prepend(item);

    while (els.opLog.children.length > 24) {
      els.opLog.removeChild(els.opLog.lastChild);
    }
  }

  function parseOptionalThreshold() {
    const raw = els.splitThreshold.value.trim();
    if (raw === '') return null;
    const num = Number(raw);
    return Number.isFinite(num) ? num : null;
  }

  function renderInOrderStrip(entries) {
    while (els.inorderStrip.firstChild) {
      els.inorderStrip.removeChild(els.inorderStrip.firstChild);
    }

    if (entries.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'strip-empty';
      empty.textContent = 'No keys indexed — insert a key or load Kinematics preset.';
      els.inorderStrip.appendChild(empty);
      return;
    }

    entries.forEach((entry, idx) => {
      const k = idx + 1;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'index-pill';

      const activeThreshold = lastSplit ? lastSplit.threshold : splitThresholdPreview;
      if (activeThreshold !== null) {
        pill.classList.add(entry.key <= activeThreshold ? 'index-pill-left' : 'index-pill-right');
      }
      if (highlightKey === entry.key && highlightMode === 'kth') {
        pill.classList.add('index-pill-kth');
      }

      const rankSpan = document.createElement('span');
      rankSpan.className = 'index-pill-k';
      rankSpan.textContent = `#${k}`;

      const keySpan = document.createElement('span');
      keySpan.className = 'index-pill-key';
      keySpan.textContent = String(entry.key);

      pill.appendChild(rankSpan);
      pill.appendChild(keySpan);
      pill.title = `k=${k} | key=${entry.key} | priority=${entry.priority} | sz=${entry.size}${entry.value ? ` | ${entry.value}` : ''} (click to populate Erase / k-th)`;

      pill.addEventListener('click', () => {
        els.eraseKey.value = String(entry.key);
        els.kthInput.value = String(k);
        highlightKey = entry.key;
        highlightMode = 'kth';
        highlightPath = new Set(treap.findPath(entry.key));
        setStatus(`Selected rank k=${k} → key=${entry.key} (priority=${entry.priority}, sz=${entry.size})`, 'info');
        render();
      });

      els.inorderStrip.appendChild(pill);
    });
  }

  function render() {
    const metrics = treap.getMetrics();
    const entries = treap.toArray();

    els.metricSize.textContent = String(metrics.size);
    els.metricHeight.textContent = String(metrics.height);
    els.metricExpectedHeight.textContent = `exp ≈ ${metrics.expectedHeight}`;
    els.metricRoot.textContent =
      metrics.rootKey === null ? '—' : `${metrics.rootKey} / p:${formatPriority(metrics.rootPriority)}`;
    els.metricSplitsMerges.textContent = `${metrics.stats.splits} / ${metrics.stats.merges}`;
    els.metricOps.textContent = `${metrics.stats.inserts}i · ${metrics.stats.erases}e · ${metrics.stats.lookups}q`;

    els.heapModeBadge.textContent = metrics.heapType === 'max' ? 'MAX-HEAP' : 'MIN-HEAP';
    els.heapMaxBtn.classList.toggle('is-active', metrics.heapType === 'max');
    els.heapMinBtn.classList.toggle('is-active', metrics.heapType === 'min');
    els.heapMaxBtn.setAttribute('aria-pressed', String(metrics.heapType === 'max'));
    els.heapMinBtn.setAttribute('aria-pressed', String(metrics.heapType === 'min'));

    els.invariantPill.textContent = metrics.invariantValid
      ? 'BST + HEAP + SIZE: PASS'
      : 'INVARIANT VIOLATION';
    els.invariantPill.className = `invariant-pill ${
      metrics.invariantValid ? 'invariant-pass' : 'invariant-fail'
    }`;

    if (lastSplit) {
      els.unifiedView.classList.add('is-hidden');
      els.splitView.classList.remove('is-hidden');
      els.btnMerge.disabled = false;
      els.btnClearSplit.disabled = false;
      els.viewModeBadge.textContent = `SPLIT VIEW @ ${lastSplit.threshold}`;
      els.splitThresholdDisplay.textContent = `threshold = ${lastSplit.threshold}`;
      els.splitLeftCount.textContent = `${TreapNode.sizeOf(lastSplit.left)} nodes`;
      els.splitRightCount.textContent = `${TreapNode.sizeOf(lastSplit.right)} nodes`;

      renderTreapSvg(els.splitLeftSvg, els.splitLeftEmpty, lastSplit.left, {
        partitionSide: 'left',
      });
      renderTreapSvg(els.splitRightSvg, els.splitRightEmpty, lastSplit.right, {
        partitionSide: 'right',
      });
    } else {
      els.unifiedView.classList.remove('is-hidden');
      els.splitView.classList.add('is-hidden');
      els.btnMerge.disabled = true;
      els.btnClearSplit.disabled = true;
      els.viewModeBadge.textContent =
        splitThresholdPreview !== null
          ? `UNIFIED + PREVIEW @ ${splitThresholdPreview}`
          : 'UNIFIED TREAP';

      renderTreapSvg(els.treapSvg, els.treapEmpty, treap.root, {
        highlightKey,
        highlightMode,
        highlightPath,
        splitThreshold: splitThresholdPreview,
      });
    }

    renderInOrderStrip(entries);
  }

  function loadKinematicsPreset() {
    treap.clear();
    lastSplit = null;
    highlightKey = null;
    highlightMode = null;
    highlightPath = new Set();
    for (const item of KINEMATICS_PRESET) {
      treap.insert(item.key, item.priority, item.label);
    }
    els.splitThreshold.value = '50';
    splitThresholdPreview = 50;
    addLog('INSERT', `Loaded ${KINEMATICS_PRESET.length} kinematics index nodes.`);
    setStatus(`Loaded ${KINEMATICS_PRESET.length} Robotics Automata nodes. Try Split @ 50 or k-th lookup!`, 'success');
    render();
  }

  function generateUniqueRandomKey(min = 1, max = 199) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const candidate = min + Math.floor(Math.random() * (max - min + 1));
      if (!treap.has(candidate)) return candidate;
    }
    return max + Math.floor(Math.random() * 500) + 1;
  }

  els.insertForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const rawKey = els.insertKey.value.trim();
    const rawPrio = els.insertPriority.value.trim();
    const label = els.insertLabel.value.trim() || null;

    if (rawKey === '') {
      setStatus('Please enter a numeric key to insert.', 'warn');
      return;
    }
    const key = Number(rawKey);
    const priority = rawPrio === '' ? undefined : Number(rawPrio);

    try {
      const existed = treap.has(key);
      const node = treap.insert(key, priority, label);
      lastSplit = null;
      highlightKey = node.key;
      highlightMode = 'insert';
      highlightPath = new Set(treap.findPath(node.key));
      els.insertKey.value = '';
      els.insertPriority.value = '';
      els.insertLabel.value = '';
      addLog(
        'INSERT',
        `${existed ? 'Updated' : 'Inserted'} key=${node.key}, priority=${node.priority} (O(log n))`
      );
      setStatus(
        `${existed ? 'Updated' : 'Inserted'} key ${node.key} with priority ${node.priority}. Tree height: ${treap.height()}.`,
        'success'
      );
      render();
    } catch (err) {
      addLog('ERROR', err.message);
      setStatus(err.message, 'error');
    }
  });

  els.eraseForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const rawKey = els.eraseKey.value.trim();
    if (rawKey === '') {
      setStatus('Please enter a numeric key to erase.', 'warn');
      return;
    }
    const key = Number(rawKey);
    try {
      const removed = treap.erase(key);
      lastSplit = null;
      highlightKey = null;
      highlightMode = null;
      highlightPath = new Set();
      if (removed) {
        addLog('ERASE', `Erased key=${key} via split/merge (O(log n))`);
        setStatus(`Erased key ${key}. Remaining nodes: ${treap.size}.`, 'success');
      } else {
        addLog('ERASE', `Key=${key} not found.`);
        setStatus(`Key ${key} was not found in the index.`, 'warn');
      }
      render();
    } catch (err) {
      addLog('ERROR', err.message);
      setStatus(err.message, 'error');
    }
  });

  els.kthForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const rawK = els.kthInput.value.trim();
    if (rawK === '') {
      setStatus('Please enter a 1-indexed rank k.', 'warn');
      return;
    }
    const k = Number(rawK);
    const node = treap.kthNode(k);
    lastSplit = null;
    if (!node) {
      highlightKey = null;
      highlightMode = null;
      highlightPath = new Set();
      addLog('KTH', `k=${k} out of bounds [1, ${treap.size}]`);
      setStatus(`k=${k} is out of bounds. Enter an integer in [1, ${treap.size}].`, 'warn');
    } else {
      highlightKey = node.key;
      highlightMode = 'kth';
      highlightPath = new Set(treap.findPath(node.key));
      addLog('KTH', `k=${k} → key=${node.key}, p=${node.priority}, sz=${node.size}`);
      setStatus(
        `k=${k} order statistic: key=${node.key}, priority=${node.priority}, subtree size=${node.size}${node.value ? `, label="${node.value}"` : ''}.`,
        'success'
      );
    }
    render();
  });

  els.splitThreshold.addEventListener('input', () => {
    splitThresholdPreview = parseOptionalThreshold();
    if (!lastSplit) render();
  });

  els.splitForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const threshold = parseOptionalThreshold();
    if (threshold === null) {
      setStatus('Enter a valid finite numeric split threshold.', 'warn');
      return;
    }
    const beforeKeys = treap.keys();
    const { left, right } = treap.split(threshold);
    lastSplit = { threshold, left, right, beforeKeys };
    splitThresholdPreview = threshold;
    highlightKey = null;
    highlightMode = null;
    highlightPath = new Set();

    const leftCount = TreapNode.sizeOf(left);
    const rightCount = TreapNode.sizeOf(right);
    addLog('SPLIT', `Split @ ${threshold} → Left(${leftCount}) | Right(${rightCount})`);
    setStatus(
      `Split at threshold ${threshold}: ${leftCount} node(s) ≤ ${threshold}, ${rightCount} node(s) > ${threshold}. Click Merge to recombine.`,
      'info'
    );
    render();
  });

  els.btnMerge.addEventListener('click', () => {
    if (!lastSplit) return;
    const { left, right, threshold, beforeKeys } = lastSplit;
    treap.merge(left, right);
    const afterKeys = treap.keys();
    const parityOk =
      beforeKeys.length === afterKeys.length &&
      beforeKeys.every((val, i) => val === afterKeys[i]);
    lastSplit = null;
    addLog(
      'MERGE',
      `Merged partitions from split @ ${threshold} — parity ${parityOk ? 'EXACT' : 'MISMATCH'}`
    );
    setStatus(
      `Merged Left and Right partitions (${treap.size} nodes). Roundtrip parity: ${parityOk ? 'EXACT MATCH' : 'MISMATCH'}.`,
      parityOk ? 'success' : 'error'
    );
    render();
  });

  els.btnClearSplit.addEventListener('click', () => {
    lastSplit = null;
    setStatus('Returned to unified treap view.', 'info');
    render();
  });

  els.heapMaxBtn.addEventListener('click', () => {
    if (treap.heapType === 'max') return;
    treap.setHeapType('max');
    lastSplit = null;
    highlightKey = null;
    highlightPath = new Set();
    addLog('MODE', 'Switched heap invariant to MAX-HEAP (parent.priority >= child.priority).');
    setStatus('Rebuilt treap in MAX-HEAP mode.', 'info');
    render();
  });

  els.heapMinBtn.addEventListener('click', () => {
    if (treap.heapType === 'min') return;
    treap.setHeapType('min');
    lastSplit = null;
    highlightKey = null;
    highlightPath = new Set();
    addLog('MODE', 'Switched heap invariant to MIN-HEAP (parent.priority <= child.priority).');
    setStatus('Rebuilt treap in MIN-HEAP mode.', 'info');
    render();
  });

  els.btnPresetKinematics.addEventListener('click', loadKinematicsPreset);

  els.btnInsertRandom.addEventListener('click', () => {
    lastSplit = null;
    const inserted = [];
    for (let i = 0; i < 5; i += 1) {
      const k = generateUniqueRandomKey(1, 199);
      const label = ROBOTICS_LABELS[Math.floor(Math.random() * ROBOTICS_LABELS.length)];
      const node = treap.insert(k, undefined, label);
      inserted.push(node.key);
    }
    const lastKey = inserted[inserted.length - 1];
    highlightKey = lastKey;
    highlightMode = 'insert';
    highlightPath = new Set(treap.findPath(lastKey));
    addLog('INSERT', `Inserted 5 random keys: [${inserted.join(', ')}]`);
    setStatus(`Inserted 5 random keys (${inserted.join(', ')}). Total nodes: ${treap.size}.`, 'success');
    render();
  });

  els.btnStressSample.addEventListener('click', () => {
    treap.clear();
    lastSplit = null;
    highlightKey = null;
    highlightPath = new Set();
    const used = new Set();
    while (used.size < 15) {
      used.add(5 + Math.floor(Math.random() * 190));
    }
    const keys = Array.from(used);
    keys.forEach((k, idx) => {
      treap.insert(k, undefined, ROBOTICS_LABELS[idx % ROBOTICS_LABELS.length]);
    });
    const mid = Math.round((Math.min(...keys) + Math.max(...keys)) / 2);
    els.splitThreshold.value = String(mid);
    splitThresholdPreview = mid;
    addLog('INSERT', `Generated 15-node randomized treap (height=${treap.height()}).`);
    setStatus(`Generated 15-node balanced treap (height=${treap.height()}).`, 'success');
    render();
  });

  els.btnClearAll.addEventListener('click', () => {
    treap.clear();
    lastSplit = null;
    splitThresholdPreview = null;
    els.splitThreshold.value = '';
    highlightKey = null;
    highlightMode = null;
    highlightPath = new Set();
    addLog('ERASE', 'Cleared all nodes from treap.');
    setStatus('Treap cleared.', 'info');
    render();
  });

  loadKinematicsPreset();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBrowserApp);
  } else {
    initBrowserApp();
  }
}
