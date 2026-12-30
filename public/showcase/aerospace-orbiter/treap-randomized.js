/**
 * ORBITER-X // Randomized Treap (BST + Min/Max-Heap) Balanced Index
 * Issue #7987 — public/showcase/aerospace-orbiter/treap-randomized.js
 *
 * Pure ES module with zero external dependencies.
 * Safe to import directly in Node.js (`node:test`) and in the browser.
 */

export const ORBITAL_PRESETS = Object.freeze({
  telemetry: Object.freeze({
    id: 'telemetry',
    label: 'Orbital Telemetry',
    description: 'Curated LEO/MEO relay window keys with varied priorities.',
    entries: Object.freeze([
      { key: 42, priority: 86, value: 'LEO-Apogee' },
      { key: 18, priority: 64, value: 'Solar-Trim' },
      { key: 67, priority: 78, value: 'Ka-Band' },
      { key: 11, priority: 35, value: 'IMU-Cal' },
      { key: 29, priority: 52, value: 'Star-Track' },
      { key: 54, priority: 49, value: 'Thruster-A' },
      { key: 83, priority: 61, value: 'Deep-DSN' },
      { key: 73, priority: 28, value: 'Dock-LiDAR' },
      { key: 24, priority: 22, value: 'Thermal-S2' },
    ]),
  }),
  sorted: Object.freeze({
    id: 'sorted',
    label: 'Sorted Sequence',
    description: 'Monotonic keys 10..80 demonstrating randomized balance vs skewed BST.',
    entries: Object.freeze([
      { key: 10, priority: 41, value: 'Slot-01' },
      { key: 20, priority: 73, value: 'Slot-02' },
      { key: 30, priority: 29, value: 'Slot-03' },
      { key: 40, priority: 94, value: 'Slot-04' },
      { key: 50, priority: 58, value: 'Slot-05' },
      { key: 60, priority: 81, value: 'Slot-06' },
      { key: 70, priority: 36, value: 'Slot-07' },
      { key: 80, priority: 66, value: 'Slot-08' },
    ]),
  }),
  stress: Object.freeze({
    id: 'stress',
    label: 'Constellation (15)',
    description: '15 orbital keys ideal for split threshold and k-th order queries.',
    entries: Object.freeze([
      { key: 50, priority: 97, value: 'CORE-HUB' },
      { key: 25, priority: 84, value: 'WEST-G1' },
      { key: 75, priority: 89, value: 'EAST-G1' },
      { key: 12, priority: 62, value: 'POLAR-N' },
      { key: 37, priority: 71, value: 'RELAY-W' },
      { key: 62, priority: 68, value: 'RELAY-E' },
      { key: 88, priority: 74, value: 'GEO-ARC' },
      { key: 5, priority: 33, value: 'BEACON-1' },
      { key: 19, priority: 48, value: 'SYNC-W2' },
      { key: 31, priority: 42, value: 'DRIFT-W' },
      { key: 44, priority: 55, value: 'NADIR-C' },
      { key: 56, priority: 39, value: 'OPTIC-E' },
      { key: 69, priority: 51, value: 'BEACON-2' },
      { key: 81, priority: 46, value: 'SOLAR-E' },
      { key: 95, priority: 27, value: 'APOGEE-X' },
    ]),
  }),
});

/**
 * Deterministic Mulberry32 PRNG returning values in [0, 1).
 * Used when a `seed` is provided to `AerospaceOrbiterTreap`.
 */
export function createSeededRng(seed) {
  let state = seed >>> 0;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Single node inside the Randomized Treap.
 */
export class TreapNode {
  constructor(key, priority, value = null) {
    this.key = key;
    this.priority = priority;
    this.value = value;
    this.left = null;
    this.right = null;
    this.size = 1;
    this.height = 1;
  }
}

function getSize(node) {
  return node ? node.size : 0;
}

function getHeight(node) {
  return node ? node.height : 0;
}

function pull(node) {
  if (!node) return null;
  node.size = 1 + getSize(node.left) + getSize(node.right);
  node.height = 1 + Math.max(getHeight(node.left), getHeight(node.right));
  return node;
}

function cloneNode(node) {
  if (!node) return null;
  const copy = new TreapNode(node.key, node.priority, node.value);
  copy.left = cloneNode(node.left);
  copy.right = cloneNode(node.right);
  copy.size = node.size;
  copy.height = node.height;
  return copy;
}

function assertFiniteNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number (received ${String(value)}).`);
  }
}

function getMinKey(node) {
  let current = node;
  while (current && current.left) {
    current = current.left;
  }
  return current ? current.key : null;
}

function getMaxKey(node) {
  let current = node;
  while (current && current.right) {
    current = current.right;
  }
  return current ? current.key : null;
}

function snapshotNode(node, extra = {}) {
  if (!node) return null;
  return {
    key: node.key,
    priority: node.priority,
    value: node.value,
    size: node.size,
    height: node.height,
    ...extra,
  };
}

/**
 * In-memory Randomized Treap (BST ordered by `key` + Min/Max-Heap ordered by `priority`).
 *
 * All core operations run in expected O(log n) time:
 * - insert(key, priority, value?)
 * - erase(key)
 * - split(key, options?)
 * - merge(left, right)
 * - kthElement(k)  (1-indexed order statistic)
 */
export class AerospaceOrbiterTreap {
  constructor(options = {}) {
    const {
      heapMode = 'max',
      maxPriority = 999,
      rng = null,
      seed = null,
    } = options;

    if (heapMode !== 'max' && heapMode !== 'min') {
      throw new RangeError(`heapMode must be "max" or "min" (received "${heapMode}").`);
    }
    if (!Number.isInteger(maxPriority) || maxPriority < 1) {
      throw new RangeError(`maxPriority must be a positive integer (received ${String(maxPriority)}).`);
    }

    this._heapMode = heapMode;
    this._maxPriority = maxPriority;
    this._seed = seed;
    if (typeof rng === 'function') {
      this._rng = rng;
    } else if (seed !== null && seed !== undefined) {
      this._rng = createSeededRng(seed);
    } else {
      this._rng = Math.random;
    }

    this.root = null;
  }

  get heapMode() {
    return this._heapMode;
  }

  get maxPriority() {
    return this._maxPriority;
  }

  get size() {
    return getSize(this.root);
  }

  get height() {
    return getHeight(this.root);
  }

  _nextPriority() {
    const sample = this._rng();
    return 1 + Math.floor(sample * this._maxPriority);
  }

  _leftWinsHeap(leftPriority, rightPriority) {
    return this._heapMode === 'max'
      ? leftPriority >= rightPriority
      : leftPriority <= rightPriority;
  }

  _splitNodes(node, key, inclusive = true) {
    if (!node) return [null, null];
    const goesLeft = inclusive ? node.key <= key : node.key < key;
    if (goesLeft) {
      const [rightLeft, rightRight] = this._splitNodes(node.right, key, inclusive);
      node.right = rightLeft;
      pull(node);
      return [node, rightRight];
    }
    const [leftLeft, leftRight] = this._splitNodes(node.left, key, inclusive);
    node.left = leftRight;
    pull(node);
    return [leftLeft, node];
  }

  _mergeNodes(left, right) {
    if (!left) return right;
    if (!right) return left;
    if (this._leftWinsHeap(left.priority, right.priority)) {
      left.right = this._mergeNodes(left.right, right);
      return pull(left);
    }
    right.left = this._mergeNodes(left, right.left);
    return pull(right);
  }

  _spawnEmpty() {
    return new AerospaceOrbiterTreap({
      heapMode: this._heapMode,
      maxPriority: this._maxPriority,
      rng: this._rng,
    });
  }

  /**
   * Insert a key with optional explicit priority (auto-randomized when omitted)
   * and optional telemetry value. Existing keys are updated in place (re-prioritized)
   * so BST keys stay strictly unique and heap invariants hold.
   */
  insert(key, priority, value = null) {
    assertFiniteNumber(key, 'key');
    const resolvedPriority =
      priority === undefined || priority === null || priority === ''
        ? this._nextPriority()
        : priority;
    assertFiniteNumber(resolvedPriority, 'priority');

    const [lt, ge] = this._splitNodes(this.root, key, false);
    const [eq, gt] = this._splitNodes(ge, key, true);
    const updated = eq !== null;
    const nodeValue = value === null && eq ? eq.value : value;

    const freshNode = new TreapNode(key, resolvedPriority, nodeValue);
    this.root = this._mergeNodes(this._mergeNodes(lt, freshNode), gt);

    return {
      key,
      priority: resolvedPriority,
      value: nodeValue,
      updated,
      size: this.size,
      height: this.height,
    };
  }

  /**
   * Remove a key if present. Returns `true` if removed, `false` if not found.
   */
  erase(key) {
    assertFiniteNumber(key, 'key');
    const [lt, ge] = this._splitNodes(this.root, key, false);
    const [eq, gt] = this._splitNodes(ge, key, true);
    this.root = this._mergeNodes(lt, gt);
    return eq !== null;
  }

  /**
   * Split this treap around `key` without mutating this instance.
   * When `inclusive` is true (default), `left` has keys <= key and `right` has keys > key.
   * When `inclusive` is false, `left` has keys < key and `right` has keys >= key.
   */
  split(key, options = {}) {
    assertFiniteNumber(key, 'key');
    const inclusive = options.inclusive !== false;
    const clonedRoot = cloneNode(this.root);
    const [leftRoot, rightRoot] = this._splitNodes(clonedRoot, key, inclusive);

    const left = this._spawnEmpty();
    left.root = leftRoot;
    const right = this._spawnEmpty();
    right.root = rightRoot;

    return {
      left,
      right,
      threshold: key,
      inclusive,
    };
  }

  /**
   * Merge `left` and `right` (each may be an AerospaceOrbiterTreap, TreapNode, or null)
   * into this treap, validating disjoint ordered keys: max(left) < min(right).
   * Inputs are cloned so external treaps are never mutated or aliased.
   * Returns `this` for chaining.
   */
  merge(left, right) {
    if (
      left instanceof AerospaceOrbiterTreap &&
      right instanceof AerospaceOrbiterTreap &&
      left.heapMode !== right.heapMode
    ) {
      throw new RangeError(
        `Cannot merge treaps with mismatched heap modes ("${left.heapMode}" vs "${right.heapMode}").`
      );
    }

    const leftRaw = left instanceof AerospaceOrbiterTreap ? left.root : left ?? null;
    const rightRaw = right instanceof AerospaceOrbiterTreap ? right.root : right ?? null;

    if (leftRaw !== null && !(leftRaw instanceof TreapNode)) {
      throw new TypeError('left must be an AerospaceOrbiterTreap, TreapNode, or null.');
    }
    if (rightRaw !== null && !(rightRaw instanceof TreapNode)) {
      throw new TypeError('right must be an AerospaceOrbiterTreap, TreapNode, or null.');
    }

    if (leftRaw && rightRaw) {
      const leftMax = getMaxKey(leftRaw);
      const rightMin = getMinKey(rightRaw);
      if (!(leftMax < rightMin)) {
        throw new RangeError(
          `Cannot merge treaps: max(left)=${leftMax} must be strictly less than min(right)=${rightMin}.`
        );
      }
    }

    const leftClone = cloneNode(leftRaw);
    const rightClone = cloneNode(rightRaw);
    this.root = this._mergeNodes(leftClone, rightClone);
    return this;
  }

  /**
   * Static convenience wrapper returning a brand-new merged AerospaceOrbiterTreap.
   */
  static merge(left, right, options = {}) {
    const inferredMode =
      options.heapMode ??
      (left instanceof AerospaceOrbiterTreap
        ? left.heapMode
        : right instanceof AerospaceOrbiterTreap
          ? right.heapMode
          : 'max');
    const result = new AerospaceOrbiterTreap({
      ...options,
      heapMode: inferredMode,
    });
    return result.merge(left, right);
  }

  /**
   * Return the 1-indexed k-th smallest element in O(log n) time, or `null` if out of range.
   */
  kthElement(k) {
    if (!Number.isInteger(k) || k < 1 || k > this.size) {
      return null;
    }

    let current = this.root;
    let remaining = k;
    while (current) {
      const leftSize = getSize(current.left);
      if (remaining === leftSize + 1) {
        return snapshotNode(current, { rank: k });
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

  /**
   * Return the traversal key path taken by `kthElement(k)`.
   */
  kthPath(k) {
    if (!Number.isInteger(k) || k < 1 || k > this.size) {
      return [];
    }
    const path = [];
    let current = this.root;
    let remaining = k;
    while (current) {
      path.push(current.key);
      const leftSize = getSize(current.left);
      if (remaining === leftSize + 1) {
        break;
      }
      if (remaining <= leftSize) {
        current = current.left;
      } else {
        remaining -= leftSize + 1;
        current = current.right;
      }
    }
    return path;
  }

  /**
   * Look up a key in O(log n) time. Returns a node snapshot or `null`.
   */
  find(key) {
    assertFiniteNumber(key, 'key');
    let current = this.root;
    while (current) {
      if (key === current.key) {
        return snapshotNode(current);
      }
      current = key < current.key ? current.left : current.right;
    }
    return null;
  }

  /**
   * Return true if `key` exists in the treap.
   */
  contains(key) {
    return this.find(key) !== null;
  }

  /**
   * Return the 1-indexed sorted rank of `key`, or `null` if absent.
   */
  rankOf(key) {
    assertFiniteNumber(key, 'key');
    let current = this.root;
    let rank = 0;
    while (current) {
      if (key === current.key) {
        return rank + getSize(current.left) + 1;
      }
      if (key < current.key) {
        current = current.left;
      } else {
        rank += getSize(current.left) + 1;
        current = current.right;
      }
    }
    return null;
  }

  /**
   * Return the traversal key path for searching `key`.
   */
  searchPath(key) {
    assertFiniteNumber(key, 'key');
    const path = [];
    let current = this.root;
    while (current) {
      path.push(current.key);
      if (key === current.key) {
        break;
      }
      current = key < current.key ? current.left : current.right;
    }
    return path;
  }

  /**
   * Switch between 'max' and 'min' heap ordering, rebuilding the tree from existing entries.
   */
  setHeapMode(mode) {
    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError(`heapMode must be "max" or "min" (received "${mode}").`);
    }
    if (mode === this._heapMode) return this;
    const entries = this.inOrder();
    this._heapMode = mode;
    this.root = null;
    for (const entry of entries) {
      this.insert(entry.key, entry.priority, entry.value);
    }
    return this;
  }

  /**
   * Remove all nodes from the treap.
   */
  clear() {
    this.root = null;
  }

  /**
   * Return a deep clone of this treap.
   */
  clone() {
    const copy = this._spawnEmpty();
    copy.root = cloneNode(this.root);
    return copy;
  }

  /**
   * Sorted in-order traversal returning snapshots of every node.
   */
  inOrder() {
    const result = [];
    const visit = (node) => {
      if (!node) return;
      visit(node.left);
      result.push(snapshotNode(node));
      visit(node.right);
    };
    visit(this.root);
    return result;
  }

  /**
   * Sorted array of all keys.
   */
  keys() {
    return this.inOrder().map((entry) => entry.key);
  }

  /**
   * Validate BST ordering, heap ordering, subtree sizes, and subtree heights.
   */
  validateInvariants() {
    const errors = [];
    let bstOk = true;
    let heapOk = true;
    let sizeOk = true;
    let heightOk = true;
    let visited = 0;

    const verify = (node, minBound, maxBound) => {
      if (!node) return { size: 0, height: 0 };
      visited += 1;

      if (minBound !== null && !(node.key > minBound)) {
        bstOk = false;
        errors.push(`BST violation at key ${node.key}: expected > ${minBound}.`);
      }
      if (maxBound !== null && !(node.key < maxBound)) {
        bstOk = false;
        errors.push(`BST violation at key ${node.key}: expected < ${maxBound}.`);
      }

      if (node.left && !this._leftWinsHeap(node.priority, node.left.priority)) {
        heapOk = false;
        errors.push(
          `${this._heapMode}-heap violation: parent (${node.key}, p=${node.priority}) vs left child (${node.left.key}, p=${node.left.priority}).`
        );
      }
      if (node.right && !this._leftWinsHeap(node.priority, node.right.priority)) {
        heapOk = false;
        errors.push(
          `${this._heapMode}-heap violation: parent (${node.key}, p=${node.priority}) vs right child (${node.right.key}, p=${node.right.priority}).`
        );
      }

      const leftInfo = verify(node.left, minBound, node.key);
      const rightInfo = verify(node.right, node.key, maxBound);
      const expectedSize = 1 + leftInfo.size + rightInfo.size;
      const expectedHeight = 1 + Math.max(leftInfo.height, rightInfo.height);

      if (node.size !== expectedSize) {
        sizeOk = false;
        errors.push(`Subtree size mismatch at key ${node.key}: stored ${node.size}, expected ${expectedSize}.`);
      }
      if (node.height !== expectedHeight) {
        heightOk = false;
        errors.push(`Subtree height mismatch at key ${node.key}: stored ${node.height}, expected ${expectedHeight}.`);
      }

      return { size: expectedSize, height: expectedHeight };
    };

    const summary = verify(this.root, null, null);
    const idealHeight = summary.size === 0 ? 0 : Math.ceil(Math.log2(summary.size + 1));

    return {
      valid: errors.length === 0,
      bstOk,
      heapOk,
      sizeOk,
      heightOk,
      nodeCount: visited,
      height: summary.height,
      idealHeight,
      errors,
    };
  }

  /**
   * High-level statistics for UI telemetry and diagnostics.
   */
  getStats() {
    const check = this.validateInvariants();
    const expectedHeight =
      check.nodeCount === 0 ? 0 : Number((2 * Math.log(check.nodeCount + 1)).toFixed(1));
    return {
      size: check.nodeCount,
      height: check.height,
      idealHeight: check.idealHeight,
      expectedHeight,
      heapMode: this._heapMode,
      minKey: getMinKey(this.root),
      maxKey: getMaxKey(this.root),
      rootKey: this.root ? this.root.key : null,
      rootPriority: this.root ? this.root.priority : null,
      valid: check.valid,
      bstOk: check.bstOk,
      heapOk: check.heapOk,
      sizeOk: check.sizeOk,
      heightOk: check.heightOk,
      errors: check.errors,
    };
  }

  /**
   * Compute non-overlapping SVG coordinates using in-order column slots.
   */
  toLayout(options = {}) {
    const {
      minSlotWidth = 84,
      levelGap = 92,
      padX = 56,
      padY = 58,
      minWidth = 720,
      minHeight = 320,
    } = options;

    const nodes = [];
    const edges = [];
    const total = this.size;

    if (total === 0) {
      return {
        width: minWidth,
        height: minHeight,
        nodes: [],
        edges: [],
        maxDepth: 0,
      };
    }

    const neededWidth = Math.max(minWidth, padX * 2 + Math.max(1, total - 1) * minSlotWidth);
    const usableWidth = neededWidth - padX * 2;
    const stepX = total === 1 ? 0 : usableWidth / (total - 1);

    let column = 0;
    let maxDepth = 0;

    const assign = (node, depth, parentPos) => {
      if (!node) return;
      if (depth > maxDepth) maxDepth = depth;
      assign(node.left, depth + 1, null);

      const x = total === 1 ? neededWidth / 2 : padX + column * stepX;
      const y = padY + depth * levelGap;
      const placed = {
        key: node.key,
        priority: node.priority,
        value: node.value,
        size: node.size,
        height: node.height,
        rank: column + 1,
        depth,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        leftKey: node.left ? node.left.key : null,
        rightKey: node.right ? node.right.key : null,
      };
      column += 1;
      nodes.push(placed);
      assign(node.right, depth + 1, null);
      return placed;
    };

    assign(this.root, 0, null);
    const byKey = new Map(nodes.map((n) => [n.key, n]));

    for (const node of nodes) {
      if (node.leftKey !== null) {
        const child = byKey.get(node.leftKey);
        edges.push({
          fromKey: node.key,
          toKey: child.key,
          side: 'left',
          x1: node.x,
          y1: node.y,
          x2: child.x,
          y2: child.y,
        });
      }
      if (node.rightKey !== null) {
        const child = byKey.get(node.rightKey);
        edges.push({
          fromKey: node.key,
          toKey: child.key,
          side: 'right',
          x1: node.x,
          y1: node.y,
          x2: child.x,
          y2: child.y,
        });
      }
    }

    const height = Math.max(minHeight, padY * 2 + maxDepth * levelGap + 30);
    return {
      width: Math.round(neededWidth),
      height: Math.round(height),
      nodes,
      edges,
      maxDepth,
    };
  }
}

/* ==========================================================================
 * Browser Visualizer (skipped automatically when imported in Node.js)
 * ========================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgElement(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text !== null) {
    el.textContent = text;
  }
  return el;
}

function formatNumber(n) {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

function renderTreapSvg(svgEl, treap, opts = {}) {
  if (!svgEl) return;
  const {
    compact = false,
    activeKey = null,
    pathKeys = new Set(),
    splitThreshold = null,
    splitInclusive = true,
    onNodeClick = null,
    emptyText = 'Treap is empty — insert a key or load an orbital preset.',
  } = opts;

  while (svgEl.firstChild) {
    svgEl.removeChild(svgEl.firstChild);
  }

  const layout = treap.toLayout(
    compact
      ? { minSlotWidth: 74, levelGap: 78, padX: 46, padY: 46, minWidth: 320, minHeight: 210 }
      : { minSlotWidth: 92, levelGap: 96, padX: 60, padY: 60, minWidth: 740, minHeight: 330 }
  );

  svgEl.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
  svgEl.setAttribute('width', String(layout.width));
  svgEl.setAttribute('height', String(layout.height));

  if (layout.nodes.length === 0) {
    const emptyMsg = createSvgElement(
      'text',
      {
        x: layout.width / 2,
        y: layout.height / 2,
        'text-anchor': 'middle',
        'dominant-baseline': 'middle',
        class: 'svg-empty-label',
      },
      emptyText
    );
    svgEl.appendChild(emptyMsg);
    return;
  }

  const hasSplit = splitThreshold !== null && Number.isFinite(splitThreshold);
  const belongsLeft = (key) => (splitInclusive ? key <= splitThreshold : key < splitThreshold);

  // Subtle horizontal depth guides
  const gridLayer = createSvgElement('g', { class: 'svg-depth-layer', 'aria-hidden': 'true' });
  const levelGap = compact ? 78 : 96;
  const padY = compact ? 46 : 60;
  for (let d = 0; d <= layout.maxDepth; d += 1) {
    const y = padY + d * levelGap;
    gridLayer.appendChild(
      createSvgElement('line', {
        x1: 12,
        y1: y,
        x2: layout.width - 12,
        y2: y,
        class: 'depth-guide-line',
      })
    );
    if (!compact) {
      gridLayer.appendChild(
        createSvgElement(
          'text',
          { x: 16, y: y - 10, class: 'depth-guide-label' },
          `d=${d}`
        )
      );
    }
  }
  svgEl.appendChild(gridLayer);

  // Split boundary vertical line & partition backdrop shading
  if (hasSplit) {
    const leftNodes = layout.nodes.filter((n) => belongsLeft(n.key));
    const rightNodes = layout.nodes.filter((n) => !belongsLeft(n.key));
    let boundaryX;
    if (leftNodes.length === 0) {
      boundaryX = Math.max(24, rightNodes[0].x - (compact ? 36 : 44));
    } else if (rightNodes.length === 0) {
      boundaryX = Math.min(layout.width - 24, leftNodes[leftNodes.length - 1].x + (compact ? 36 : 44));
    } else {
      boundaryX = (leftNodes[leftNodes.length - 1].x + rightNodes[0].x) / 2;
    }

    const splitLayer = createSvgElement('g', { class: 'svg-split-layer', 'aria-hidden': 'true' });
    splitLayer.appendChild(
      createSvgElement('rect', {
        x: 0,
        y: 0,
        width: Math.max(0, boundaryX),
        height: layout.height,
        class: 'split-zone-left',
      })
    );
    splitLayer.appendChild(
      createSvgElement('rect', {
        x: boundaryX,
        y: 0,
        width: Math.max(0, layout.width - boundaryX),
        height: layout.height,
        class: 'split-zone-right',
      })
    );
    splitLayer.appendChild(
      createSvgElement('line', {
        x1: boundaryX,
        y1: 12,
        x2: boundaryX,
        y2: layout.height - 12,
        class: 'split-boundary-line',
      })
    );

    const opLeft = splitInclusive ? '≤' : '<';
    const opRight = splitInclusive ? '>' : '≥';
    const labelAnchor = boundaryX < 130 ? 'start' : boundaryX > layout.width - 130 ? 'end' : 'middle';
    const badgeX =
      labelAnchor === 'start' ? boundaryX + 8 : labelAnchor === 'end' ? boundaryX - 8 : boundaryX;
    splitLayer.appendChild(
      createSvgElement(
        'text',
        { x: badgeX, y: 24, 'text-anchor': labelAnchor, class: 'split-boundary-label' },
        `SPLIT ${opLeft} ${formatNumber(splitThreshold)} | ${opRight} ${formatNumber(splitThreshold)}`
      )
    );
    svgEl.appendChild(splitLayer);
  }

  // Edges
  const edgeLayer = createSvgElement('g', { class: 'svg-edge-layer' });
  for (const edge of layout.edges) {
    const onPath = pathKeys.has(edge.fromKey) && pathKeys.has(edge.toKey);
    const crossesSplit = hasSplit && belongsLeft(edge.fromKey) !== belongsLeft(edge.toKey);
    const classes = ['treap-edge'];
    if (onPath) classes.push('is-path');
    if (crossesSplit) classes.push('is-cut');
    edgeLayer.appendChild(
      createSvgElement('line', {
        x1: edge.x1,
        y1: edge.y1,
        x2: edge.x2,
        y2: edge.y2,
        class: classes.join(' '),
      })
    );
  }
  svgEl.appendChild(edgeLayer);

  // Dual-badge nodes (BST key + heap priority) with subtree size pill
  const nodeLayer = createSvgElement('g', { class: 'svg-node-layer' });
  const cardW = compact ? 58 : 70;
  const cardH = compact ? 42 : 48;
  const halfW = cardW / 2;
  const halfH = cardH / 2;

  for (const node of layout.nodes) {
    const classes = ['treap-node'];
    if (node.key === activeKey) classes.push('is-active');
    if (pathKeys.has(node.key)) classes.push('is-path');
    if (hasSplit) {
      classes.push(belongsLeft(node.key) ? 'is-left-part' : 'is-right-part');
    }

    const g = createSvgElement('g', {
      transform: `translate(${node.x}, ${node.y})`,
      class: classes.join(' '),
      tabindex: compact ? '-1' : '0',
      role: 'button',
      'aria-label': `Key ${node.key}, priority ${node.priority}, subtree size ${node.size}, rank ${node.rank}`,
    });

    const titleText = node.value
      ? `key=${node.key} | priority=${node.priority} | size=${node.size} | rank=#${node.rank} | ${node.value}`
      : `key=${node.key} | priority=${node.priority} | size=${node.size} | rank=#${node.rank}`;
    g.appendChild(createSvgElement('title', {}, titleText));

    // Card frame
    g.appendChild(
      createSvgElement('rect', {
        x: -halfW,
        y: -halfH,
        width: cardW,
        height: cardH,
        rx: 9,
        ry: 9,
        class: 'node-card',
      })
    );

    // Top half: BST Key badge
    g.appendChild(
      createSvgElement('path', {
        d: `M ${-halfW + 1} ${-halfH + 9} Q ${-halfW + 1} ${-halfH + 1} ${-halfW + 9} ${-halfH + 1} L ${halfW - 9} ${-halfH + 1} Q ${halfW - 1} ${-halfH + 1} ${halfW - 1} ${-halfH + 9} L ${halfW - 1} 0 L ${-halfW + 1} 0 Z`,
        class: 'node-key-band',
      })
    );

    // Divider line
    g.appendChild(
      createSvgElement('line', {
        x1: -halfW + 1,
        y1: 0,
        x2: halfW - 1,
        y2: 0,
        class: 'node-divider',
      })
    );

    // Key text
    g.appendChild(
      createSvgElement(
        'text',
        {
          x: 0,
          y: compact ? -10 : -11,
          'text-anchor': 'middle',
          'dominant-baseline': 'middle',
          class: 'node-key-text',
        },
        `K:${formatNumber(node.key)}`
      )
    );

    // Priority text
    g.appendChild(
      createSvgElement(
        'text',
        {
          x: 0,
          y: compact ? 11 : 12,
          'text-anchor': 'middle',
          'dominant-baseline': 'middle',
          class: 'node-prio-text',
        },
        `P:${formatNumber(node.priority)}`
      )
    );

    // Subtree size pill (top-right corner)
    const szLabel = `s${node.size}`;
    const pillW = Math.max(24, szLabel.length * 6.5 + 10);
    g.appendChild(
      createSvgElement('rect', {
        x: halfW - pillW + 9,
        y: -halfH - 9,
        width: pillW,
        height: 16,
        rx: 8,
        ry: 8,
        class: 'node-size-pill',
      })
    );
    g.appendChild(
      createSvgElement(
        'text',
        {
          x: halfW - pillW / 2 + 9,
          y: -halfH - 0.5,
          'text-anchor': 'middle',
          'dominant-baseline': 'middle',
          class: 'node-size-text',
        },
        szLabel
      )
    );

    // Optional node label under card in full view
    if (!compact && node.value) {
      g.appendChild(
        createSvgElement(
          'text',
          {
            x: 0,
            y: halfH + 14,
            'text-anchor': 'middle',
            class: 'node-value-label',
          },
          node.value
        )
      );
    }

    if (typeof onNodeClick === 'function') {
      const handleSelect = () => onNodeClick(node);
      g.addEventListener('click', handleSelect);
      g.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleSelect();
        }
      });
    }

    nodeLayer.appendChild(g);
  }

  svgEl.appendChild(nodeLayer);
}

function mountVisualizer() {
  const app = document.getElementById('treap-app');
  if (!app) return;

  const elements = {
    sizeBadge: document.getElementById('size-count-badge'),
    heapBadge: document.getElementById('heap-mode-badge'),
    metricSize: document.getElementById('metric-size'),
    metricHeight: document.getElementById('metric-height'),
    metricIdeal: document.getElementById('metric-ideal'),
    metricHeap: document.getElementById('metric-heap'),
    metricHeapSub: document.getElementById('metric-heap-sub'),
    metricRoot: document.getElementById('metric-root'),
    metricRootSub: document.getElementById('metric-root-sub'),
    metricInvariant: document.getElementById('metric-invariant'),
    metricInvariantSub: document.getElementById('metric-invariant-sub'),
    statusBanner: document.getElementById('status-banner'),
    heapMaxBtn: document.getElementById('heap-max-btn'),
    heapMinBtn: document.getElementById('heap-min-btn'),
    insertKeyInput: document.getElementById('insert-key-input'),
    insertPrioInput: document.getElementById('insert-prio-input'),
    insertLabelInput: document.getElementById('insert-label-input'),
    insertBtn: document.getElementById('insert-btn'),
    insertRandomBtn: document.getElementById('insert-random-btn'),
    eraseKeyInput: document.getElementById('erase-key-input'),
    eraseBtn: document.getElementById('erase-btn'),
    kthInput: document.getElementById('kth-input'),
    kthBtn: document.getElementById('kth-btn'),
    splitInput: document.getElementById('split-threshold-input'),
    splitInclusiveCheckbox: document.getElementById('split-inclusive-checkbox'),
    splitBtn: document.getElementById('split-btn'),
    mergeBtn: document.getElementById('merge-btn'),
    clearSplitBtn: document.getElementById('clear-split-btn'),
    presetTelemetryBtn: document.getElementById('preset-telemetry-btn'),
    presetSortedBtn: document.getElementById('preset-sorted-btn'),
    presetStressBtn: document.getElementById('preset-stress-btn'),
    clearAllBtn: document.getElementById('clear-all-btn'),
    mainSvg: document.getElementById('treap-svg'),
    splitView: document.getElementById('split-view'),
    leftPartitionMeta: document.getElementById('left-partition-meta'),
    rightPartitionMeta: document.getElementById('right-partition-meta'),
    leftSvg: document.getElementById('split-left-svg'),
    rightSvg: document.getElementById('split-right-svg'),
    parityBadge: document.getElementById('parity-badge'),
    orderStrip: document.getElementById('order-strip'),
    invariantGrid: document.getElementById('invariant-grid'),
    opLog: document.getElementById('op-log'),
  };

  let treap = new AerospaceOrbiterTreap({ heapMode: 'max', maxPriority: 99 });
  let activeKey = null;
  let pathKeys = new Set();
  let splitState = null; // { left, right, threshold, inclusive }
  const history = [];

  function setStatus(message, tone = 'info') {
    if (!elements.statusBanner) return;
    elements.statusBanner.textContent = message;
    elements.statusBanner.dataset.tone = tone;
  }

  function pushLog(tag, message, tone = 'info') {
    const now = new Date();
    const stamp = now.toTimeString().slice(0, 8);
    history.unshift({ tag, message, tone, stamp });
    if (history.length > 24) history.length = 24;
    renderLog();
  }

  function renderLog() {
    if (!elements.opLog) return;
    elements.opLog.textContent = '';
    if (history.length === 0) {
      const li = document.createElement('li');
      li.className = 'log-empty';
      li.textContent = 'No operations recorded yet.';
      elements.opLog.appendChild(li);
      return;
    }
    for (const item of history) {
      const li = document.createElement('li');
      li.className = `log-item tone-${item.tone}`;

      const timeEl = document.createElement('span');
      timeEl.className = 'log-time';
      timeEl.textContent = item.stamp;

      const tagEl = document.createElement('span');
      tagEl.className = 'log-tag';
      tagEl.textContent = item.tag;

      const msgEl = document.createElement('span');
      msgEl.className = 'log-msg';
      msgEl.textContent = item.message;

      li.append(timeEl, tagEl, msgEl);
      elements.opLog.appendChild(li);
    }
  }

  function renderOrderStrip() {
    if (!elements.orderStrip) return;
    elements.orderStrip.textContent = '';
    const entries = treap.inOrder();
    if (entries.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-hint';
      empty.textContent = 'Sorted in-order index will appear here as nodes are inserted.';
      elements.orderStrip.appendChild(empty);
      return;
    }

    entries.forEach((entry, idx) => {
      const rank = idx + 1;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'order-chip';
      if (entry.key === activeKey) chip.classList.add('is-active');
      if (splitState) {
        const isLeft = splitState.inclusive
          ? entry.key <= splitState.threshold
          : entry.key < splitState.threshold;
        chip.classList.add(isLeft ? 'is-left-part' : 'is-right-part');
      }

      const rankSpan = document.createElement('span');
      rankSpan.className = 'chip-rank';
      rankSpan.textContent = `#${rank}`;

      const keySpan = document.createElement('span');
      keySpan.className = 'chip-key';
      keySpan.textContent = `K:${formatNumber(entry.key)}`;

      const prioSpan = document.createElement('span');
      prioSpan.className = 'chip-prio';
      prioSpan.textContent = `P:${formatNumber(entry.priority)}`;

      chip.title = `Click to run kthElement(${rank})`;
      chip.append(rankSpan, keySpan, prioSpan);
      chip.addEventListener('click', () => {
        if (elements.kthInput) elements.kthInput.value = String(rank);
        handleKthLookup(rank);
      });
      elements.orderStrip.appendChild(chip);
    });
  }

  function renderInvariants(stats) {
    if (!elements.invariantGrid) return;
    elements.invariantGrid.textContent = '';
    const checks = [
      {
        label: 'BST Order',
        ok: stats.bstOk,
        detail: 'left.key < node.key < right.key',
      },
      {
        label: `${stats.heapMode === 'max' ? 'Max' : 'Min'}-Heap Order`,
        ok: stats.heapOk,
        detail:
          stats.heapMode === 'max'
            ? 'parent.priority ≥ child.priority'
            : 'parent.priority ≤ child.priority',
      },
      {
        label: 'Subtree Sizes',
        ok: stats.sizeOk,
        detail: '1 + size(L) + size(R)',
      },
      {
        label: 'Subtree Heights',
        ok: stats.heightOk,
        detail: '1 + max(h(L), h(R))',
      },
    ];

    for (const check of checks) {
      const card = document.createElement('div');
      card.className = `inv-pill ${check.ok ? 'is-ok' : 'is-fail'}`;

      const title = document.createElement('strong');
      title.textContent = `${check.ok ? 'PASS' : 'FAIL'} · ${check.label}`;

      const desc = document.createElement('span');
      desc.textContent = check.detail;

      card.append(title, desc);
      elements.invariantGrid.appendChild(card);
    }
  }

  function renderSplitView() {
    if (!elements.splitView) return;
    const isActive = splitState !== null;
    elements.splitView.hidden = !isActive;
    if (elements.mergeBtn) elements.mergeBtn.disabled = !isActive;
    if (elements.clearSplitBtn) elements.clearSplitBtn.disabled = !isActive;

    if (!isActive) return;

    const opLeft = splitState.inclusive ? '≤' : '<';
    const opRight = splitState.inclusive ? '>' : '≥';
    const leftStats = splitState.left.getStats();
    const rightStats = splitState.right.getStats();

    if (elements.leftPartitionMeta) {
      elements.leftPartitionMeta.textContent = `keys ${opLeft} ${formatNumber(splitState.threshold)} · ${leftStats.size} nodes · h=${leftStats.height}`;
    }
    if (elements.rightPartitionMeta) {
      elements.rightPartitionMeta.textContent = `keys ${opRight} ${formatNumber(splitState.threshold)} · ${rightStats.size} nodes · h=${rightStats.height}`;
    }
    if (elements.parityBadge) {
      const combined = leftStats.size + rightStats.size;
      const parityOk = combined === treap.size && leftStats.valid && rightStats.valid;
      elements.parityBadge.textContent = parityOk
        ? `PARITY OK · ${leftStats.size} + ${rightStats.size} = ${treap.size}`
        : `PARITY CHECK · ${leftStats.size} + ${rightStats.size} vs ${treap.size}`;
      elements.parityBadge.dataset.ok = parityOk ? 'true' : 'false';
    }

    renderTreapSvg(elements.leftSvg, splitState.left, {
      compact: true,
      emptyText: 'Empty left partition',
    });
    renderTreapSvg(elements.rightSvg, splitState.right, {
      compact: true,
      emptyText: 'Empty right partition',
    });
  }

  function renderAll() {
    const stats = treap.getStats();

    if (elements.sizeBadge) {
      elements.sizeBadge.textContent = `${stats.size} ${stats.size === 1 ? 'Node' : 'Nodes'}`;
    }
    if (elements.heapBadge) {
      elements.heapBadge.textContent = `${stats.heapMode.toUpperCase()}-HEAP · O(log n)`;
    }
    if (elements.metricSize) elements.metricSize.textContent = String(stats.size);
    if (elements.metricHeight) elements.metricHeight.textContent = String(stats.height);
    if (elements.metricIdeal) {
      elements.metricIdeal.textContent =
        stats.size === 0
          ? 'Empty index'
          : `Ideal ⌈log₂(n+1)⌉ = ${stats.idealHeight}`;
    }
    if (elements.metricHeap) {
      elements.metricHeap.textContent = stats.heapMode === 'max' ? 'MAX' : 'MIN';
    }
    if (elements.metricHeapSub) {
      elements.metricHeapSub.textContent =
        stats.heapMode === 'max' ? 'Higher priority at root' : 'Lower priority at root';
    }
    if (elements.metricRoot) {
      elements.metricRoot.textContent =
        stats.rootKey === null ? '—' : `${formatNumber(stats.rootKey)}`;
    }
    if (elements.metricRootSub) {
      elements.metricRootSub.textContent =
        stats.rootPriority === null ? 'No root node' : `Priority P = ${formatNumber(stats.rootPriority)}`;
    }
    if (elements.metricInvariant) {
      elements.metricInvariant.textContent = stats.valid ? 'OK' : 'FAIL';
      elements.metricInvariant.className = `metric-value ${stats.valid ? 'success' : 'danger'}`;
    }
    if (elements.metricInvariantSub) {
      elements.metricInvariantSub.textContent = stats.valid
        ? 'BST + Heap + Sizes valid'
        : `${stats.errors.length} invariant error(s)`;
    }

    const isMax = stats.heapMode === 'max';
    elements.heapMaxBtn?.classList.toggle('is-active', isMax);
    elements.heapMaxBtn?.setAttribute('aria-pressed', String(isMax));
    elements.heapMinBtn?.classList.toggle('is-active', !isMax);
    elements.heapMinBtn?.setAttribute('aria-pressed', String(!isMax));

    renderTreapSvg(elements.mainSvg, treap, {
      activeKey,
      pathKeys,
      splitThreshold: splitState ? splitState.threshold : null,
      splitInclusive: splitState ? splitState.inclusive : true,
      onNodeClick: (node) => {
        activeKey = node.key;
        pathKeys = new Set(treap.searchPath(node.key));
        if (elements.eraseKeyInput) elements.eraseKeyInput.value = String(node.key);
        if (elements.splitInput) elements.splitInput.value = String(node.key);
        if (elements.kthInput) elements.kthInput.value = String(node.rank);
        setStatus(
          `Selected node K=${node.key}, P=${node.priority} (subtree size=${node.size}, rank=#${node.rank}${node.value ? `, ${node.value}` : ''}).`,
          'info'
        );
        renderAll();
      },
    });

    renderSplitView();
    renderOrderStrip();
    renderInvariants(stats);
  }

  function handleInsert() {
    const rawKey = elements.insertKeyInput?.value?.trim();
    if (rawKey === '' || rawKey === undefined) {
      setStatus('Enter a numeric BST key before inserting.', 'warn');
      elements.insertKeyInput?.focus();
      return;
    }
    const key = Number(rawKey);
    if (!Number.isFinite(key)) {
      setStatus('Key must be a valid finite number.', 'warn');
      return;
    }

    const rawPrio = elements.insertPrioInput?.value?.trim();
    let priority;
    if (rawPrio !== '' && rawPrio !== undefined) {
      priority = Number(rawPrio);
      if (!Number.isFinite(priority)) {
        setStatus('Priority must be a valid finite number (or leave blank for random).', 'warn');
        return;
      }
    }

    const label = elements.insertLabelInput?.value?.trim() || null;
    const res = treap.insert(key, priority, label);
    activeKey = res.key;
    pathKeys = new Set(treap.searchPath(res.key));
    splitState = null;

    if (elements.insertPrioInput) elements.insertPrioInput.value = '';
    if (elements.insertLabelInput) elements.insertLabelInput.value = '';

    const verb = res.updated ? 'Updated' : 'Inserted';
    setStatus(
      `${verb} (K=${res.key}, P=${res.priority}). Size=${res.size}, height=${res.height}.`,
      'success'
    );
    pushLog(res.updated ? 'UPDATE' : 'INSERT', `K=${res.key}, P=${res.priority}${res.value ? ` · ${res.value}` : ''}`, 'success');
    renderAll();
  }

  function handleInsertRandom() {
    let candidate = Math.floor(Math.random() * 99) + 1;
    let attempts = 0;
    while (treap.contains(candidate) && attempts < 50) {
      candidate = Math.floor(Math.random() * 199) + 1;
      attempts += 1;
    }
    const res = treap.insert(candidate, undefined, `ORB-${candidate}`);
    activeKey = res.key;
    pathKeys = new Set(treap.searchPath(res.key));
    splitState = null;
    if (elements.insertKeyInput) elements.insertKeyInput.value = String(candidate);
    setStatus(
      `Inserted random node (K=${res.key}, P=${res.priority}). Tree height=${res.height}.`,
      'success'
    );
    pushLog('RANDOM', `K=${res.key}, P=${res.priority} · ORB-${candidate}`, 'success');
    renderAll();
  }

  function handleErase() {
    const rawKey = elements.eraseKeyInput?.value?.trim();
    if (rawKey === '' || rawKey === undefined) {
      setStatus('Enter a key to erase from the treap.', 'warn');
      elements.eraseKeyInput?.focus();
      return;
    }
    const key = Number(rawKey);
    if (!Number.isFinite(key)) {
      setStatus('Delete key must be a valid finite number.', 'warn');
      return;
    }

    const removed = treap.erase(key);
    splitState = null;
    pathKeys = new Set();
    activeKey = null;

    if (removed) {
      setStatus(`Erased key ${key}. Remaining nodes=${treap.size}, height=${treap.height}.`, 'success');
      pushLog('ERASE', `Removed K=${key} (size=${treap.size})`, 'info');
    } else {
      setStatus(`Key ${key} was not found in the treap — tree unchanged.`, 'warn');
      pushLog('ERASE', `Miss K=${key}`, 'warn');
    }
    renderAll();
  }

  function handleKthLookup(explicitK) {
    const rawK = explicitK !== undefined ? String(explicitK) : elements.kthInput?.value?.trim();
    if (rawK === '' || rawK === undefined) {
      setStatus('Enter a 1-indexed rank k to query kthElement(k).', 'warn');
      elements.kthInput?.focus();
      return;
    }
    const k = Number(rawK);
    if (!Number.isInteger(k) || k < 1 || k > treap.size) {
      activeKey = null;
      pathKeys = new Set();
      setStatus(
        treap.size === 0
          ? 'Treap is empty — no k-th order element exists.'
          : `Out of range: k must be an integer between 1 and ${treap.size}.`,
        'warn'
      );
      pushLog('KTH', `k=${rawK} out of range (1..${treap.size})`, 'warn');
      renderAll();
      return;
    }

    const result = treap.kthElement(k);
    activeKey = result.key;
    pathKeys = new Set(treap.kthPath(k));
    setStatus(
      `kthElement(${k}) → K=${result.key}, P=${result.priority} (visited ${pathKeys.size} node(s), subtree size=${result.size}).`,
      'success'
    );
    pushLog('KTH', `k=${k} → K=${result.key}, P=${result.priority}`, 'info');
    renderAll();
  }

  function handleSplit() {
    const rawThreshold = elements.splitInput?.value?.trim();
    if (rawThreshold === '' || rawThreshold === undefined) {
      setStatus('Enter a split threshold value before splitting.', 'warn');
      elements.splitInput?.focus();
      return;
    }
    const threshold = Number(rawThreshold);
    if (!Number.isFinite(threshold)) {
      setStatus('Split threshold must be a valid finite number.', 'warn');
      return;
    }
    const inclusive = elements.splitInclusiveCheckbox
      ? elements.splitInclusiveCheckbox.checked
      : true;

    splitState = treap.split(threshold, { inclusive });
    activeKey = null;
    pathKeys = new Set();
    const opLeft = inclusive ? '≤' : '<';
    const opRight = inclusive ? '>' : '≥';
    setStatus(
      `Split at ${threshold}: Left (${opLeft} ${threshold}) has ${splitState.left.size} node(s), Right (${opRight} ${threshold}) has ${splitState.right.size} node(s).`,
      'success'
    );
    pushLog(
      'SPLIT',
      `T=${threshold} (${inclusive ? '≤ / >' : '< / ≥'}) → L:${splitState.left.size} | R:${splitState.right.size}`,
      'info'
    );
    renderAll();
  }

  function handleMergeRoundtrip() {
    if (!splitState) return;
    const beforeKeys = treap.keys();
    const { left, right, threshold } = splitState;
    treap.merge(left, right);
    const afterKeys = treap.keys();
    const exactMatch =
      beforeKeys.length === afterKeys.length &&
      beforeKeys.every((k, idx) => k === afterKeys[idx]);

    splitState = null;
    activeKey = null;
    pathKeys = new Set();

    setStatus(
      exactMatch
        ? `Merged Left + Right back around T=${threshold} — exact roundtrip parity verified (${afterKeys.length} keys, invariants OK).`
        : 'Merged partitions, but key parity mismatch detected!',
      exactMatch ? 'success' : 'danger'
    );
    pushLog('MERGE', `Roundtrip L+R (${afterKeys.length} nodes) · ${exactMatch ? 'parity OK' : 'mismatch'}`, exactMatch ? 'success' : 'warn');
    renderAll();
  }

  function loadPreset(presetId) {
    const preset = ORBITAL_PRESETS[presetId];
    if (!preset) return;
    const mode = treap.heapMode;
    treap = new AerospaceOrbiterTreap({ heapMode: mode, maxPriority: 99 });
    for (const item of preset.entries) {
      treap.insert(item.key, item.priority, item.value);
    }
    splitState = null;
    activeKey = null;
    pathKeys = new Set();
    if (elements.splitInput && preset.entries.length > 0) {
      const sorted = treap.keys();
      elements.splitInput.value = String(sorted[Math.floor(sorted.length / 2) - 1]);
    }
    setStatus(`Loaded "${preset.label}" (${treap.size} nodes, height=${treap.height}).`, 'info');
    pushLog('PRESET', `${preset.label} (${treap.size} nodes, h=${treap.height})`, 'info');
    renderAll();
  }

  // Event bindings
  elements.heapMaxBtn?.addEventListener('click', () => {
    treap.setHeapMode('max');
    if (splitState) {
      splitState = treap.split(splitState.threshold, { inclusive: splitState.inclusive });
    }
    setStatus('Switched to Max-Heap priority ordering — higher priorities float to root.', 'info');
    pushLog('HEAP', 'Switched to MAX-HEAP mode', 'info');
    renderAll();
  });

  elements.heapMinBtn?.addEventListener('click', () => {
    treap.setHeapMode('min');
    if (splitState) {
      splitState = treap.split(splitState.threshold, { inclusive: splitState.inclusive });
    }
    setStatus('Switched to Min-Heap priority ordering — lower priorities float to root.', 'info');
    pushLog('HEAP', 'Switched to MIN-HEAP mode', 'info');
    renderAll();
  });

  elements.insertBtn?.addEventListener('click', handleInsert);
  elements.insertRandomBtn?.addEventListener('click', handleInsertRandom);
  elements.eraseBtn?.addEventListener('click', handleErase);
  elements.kthBtn?.addEventListener('click', () => handleKthLookup());
  elements.splitBtn?.addEventListener('click', handleSplit);
  elements.mergeBtn?.addEventListener('click', handleMergeRoundtrip);
  elements.clearSplitBtn?.addEventListener('click', () => {
    splitState = null;
    setStatus('Cleared split overlay. Showing unified treap index.', 'info');
    renderAll();
  });

  elements.presetTelemetryBtn?.addEventListener('click', () => loadPreset('telemetry'));
  elements.presetSortedBtn?.addEventListener('click', () => loadPreset('sorted'));
  elements.presetStressBtn?.addEventListener('click', () => loadPreset('stress'));
  elements.clearAllBtn?.addEventListener('click', () => {
    treap.clear();
    splitState = null;
    activeKey = null;
    pathKeys = new Set();
    setStatus('Cleared treap index. Insert nodes or load a preset to begin.', 'info');
    pushLog('CLEAR', 'Removed all nodes', 'info');
    renderAll();
  });

  // Enter key shortcuts on inputs
  elements.insertKeyInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleInsert();
  });
  elements.insertPrioInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleInsert();
  });
  elements.insertLabelInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleInsert();
  });
  elements.eraseKeyInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleErase();
  });
  elements.kthInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleKthLookup();
  });
  elements.splitInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleSplit();
  });

  loadPreset('telemetry');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountVisualizer);
  } else {
    mountVisualizer();
  }
}
