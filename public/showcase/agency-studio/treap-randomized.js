/**
 * Agency Studio — Randomized Treap (BST + Min/Max-Heap) Balanced Index Engine
 * Zero-dependency ES module implementing O(log n) expected insert, erase, split,
 * merge, k-th order statistics, range queries, invariant verification, and a
 * pure layout engine powering the interactive SVG visualizer.
 */

/** @typedef {'max' | 'min'} HeapMode */

export class TreapNode {
  /**
   * @param {number|*} key
   * @param {number} priority
   * @param {*} value
   */
  constructor(key, priority, value = '') {
    this.key = key;
    this.priority = priority;
    this.value = value;
    this.size = 1;
    /** @type {TreapNode | null} */
    this.left = null;
    /** @type {TreapNode | null} */
    this.right = null;
  }
}

/**
 * Deterministic Mulberry32 PRNG for reproducible demos and differential tests.
 * @param {number} seed
 * @returns {() => number}
 */
export function createSeededRng(seed = 20260789) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Default numeric comparator preserving true numeric order (2 < 10). */
function defaultNumericCompare(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Read subtree size safely for nullable nodes. */
function nodeSize(node) {
  return node ? node.size : 0;
}

/** Recompute augmented subtree size on a node from its direct children. */
function updateNodeSize(node) {
  if (node) {
    node.size = 1 + nodeSize(node.left) + nodeSize(node.right);
  }
}

/** Deep-clone a subtree so split/merge/clone never alias internal pointers. */
function cloneSubtree(node) {
  if (!node) return null;
  const copy = new TreapNode(node.key, node.priority, node.value);
  copy.left = cloneSubtree(node.left);
  copy.right = cloneSubtree(node.right);
  copy.size = node.size;
  return copy;
}

/** Convert a node into a plain, detached entry snapshot. */
function toEntry(node, extra = {}) {
  return {
    key: node.key,
    priority: node.priority,
    value: node.value,
    size: node.size,
    ...extra,
  };
}

/** Convert a subtree into a plain deep JSON-safe snapshot. */
function snapshotSubtree(node) {
  if (!node) return null;
  return {
    key: node.key,
    priority: node.priority,
    value: node.value,
    size: node.size,
    left: snapshotSubtree(node.left),
    right: snapshotSubtree(node.right),
  };
}

/** Agency Studio domain presets (indexed deliverable & design-system assets). */
export const AGENCY_STUDIO_PRESETS = Object.freeze([
  { key: 42, priority: 94, value: 'Hero WebGL Mesh' },
  { key: 18, priority: 78, value: 'Design Tokens v3' },
  { key: 67, priority: 86, value: 'Client Pitch Deck' },
  { key: 11, priority: 49, value: 'Brand Type Scale' },
  { key: 29, priority: 65, value: 'Motion Curves Kit' },
  { key: 53, priority: 72, value: 'Grid System Spec' },
  { key: 84, priority: 58, value: 'WCAG Contrast Audit' },
  { key: 35, priority: 41, value: 'Icon Sprite Bundle' },
  { key: 76, priority: 31, value: 'Case Study Assets' },
]);

/**
 * In-memory Randomized Treap combining BST ordering on `key` with Min/Max-Heap
 * ordering on `priority`, augmented with subtree `size` for O(log n) order stats.
 */
export class AgencyStudioTreap {
  /**
   * @param {object} [options]
   * @param {HeapMode} [options.heapMode='max'] - Heap orientation ('max' or 'min').
   * @param {() => number} [options.rng=Math.random] - Uniform [0, 1) PRNG.
   * @param {(a: *, b: *) => number} [options.compare] - Strict total-order comparator.
   * @param {number} [options.priorityRange=10000] - Upper bound for generated integer priorities.
   */
  constructor(options = {}) {
    const {
      heapMode = 'max',
      rng = Math.random,
      compare = defaultNumericCompare,
      priorityRange = 10000,
    } = options;

    if (heapMode !== 'max' && heapMode !== 'min') {
      throw new RangeError(`Invalid heapMode "${heapMode}". Expected "max" or "min".`);
    }
    if (typeof rng !== 'function') {
      throw new TypeError('rng must be a function returning a number in [0, 1).');
    }
    if (typeof compare !== 'function') {
      throw new TypeError('compare must be a function.');
    }
    if (!Number.isFinite(priorityRange) || priorityRange < 2) {
      throw new RangeError('priorityRange must be a finite number >= 2.');
    }

    /** @type {HeapMode} */
    this.heapMode = heapMode;
    this.rng = rng;
    this.compare = compare;
    this._isDefaultNumeric = compare === defaultNumericCompare;
    this.priorityRange = Math.floor(priorityRange);
    /** @type {TreapNode | null} */
    this._root = null;
  }

  /** @returns {TreapNode | null} */
  get root() {
    return this._root;
  }

  /** @returns {number} */
  get size() {
    return nodeSize(this._root);
  }

  /** @returns {boolean} */
  get isEmpty() {
    return this._root === null;
  }

  /** Validate key according to active comparator. */
  _validateKey(key) {
    if (key === null || key === undefined) {
      throw new TypeError('Key must not be null or undefined.');
    }
    if (this._isDefaultNumeric) {
      if (typeof key !== 'number' || !Number.isFinite(key)) {
        throw new TypeError(`Key must be a finite number, received ${String(key)}.`);
      }
    }
    return key;
  }

  /** Normalize explicit priority or sample a randomized integer priority. */
  _resolvePriority(priority) {
    if (priority === undefined || priority === null) {
      return Math.floor(this.rng() * this.priorityRange) + 1;
    }
    if (typeof priority !== 'number' || !Number.isFinite(priority)) {
      throw new TypeError(`Priority must be a finite number, received ${String(priority)}.`);
    }
    return priority;
  }

  /**
   * Returns true if `a` should sit above (or tie-break ahead of) `b` in the heap.
   * For distinct priorities, this defines the unique Cartesian tree topology.
   */
  _hasHeapPrecedence(a, b) {
    return this.heapMode === 'max'
      ? a.priority >= b.priority
      : a.priority <= b.priority;
  }

  /** Returns true if parent satisfies non-strict heap invariant relative to child. */
  _satisfiesHeap(parentPriority, childPriority) {
    return this.heapMode === 'max'
      ? parentPriority >= childPriority
      : parentPriority <= childPriority;
  }

  /**
   * Split raw subtree `node` around `key`.
   * When `inclusive` is false (default): left has keys < key, right has keys >= key.
   * When `inclusive` is true: left has keys <= key, right has keys > key.
   * @param {TreapNode | null} node
   * @param {*} key
   * @param {boolean} inclusive
   * @returns {[TreapNode | null, TreapNode | null]}
   */
  _splitRaw(node, key, inclusive = false) {
    if (!node) return [null, null];
    const cmp = this.compare(node.key, key);
    const goLeft = inclusive ? cmp <= 0 : cmp < 0;

    if (goLeft) {
      const [rightLeft, rightRight] = this._splitRaw(node.right, key, inclusive);
      node.right = rightLeft;
      updateNodeSize(node);
      return [node, rightRight];
    }

    const [leftLeft, leftRight] = this._splitRaw(node.left, key, inclusive);
    node.left = leftRight;
    updateNodeSize(node);
    return [leftLeft, node];
  }

  /**
   * Merge two disjoint raw subtrees where max(left) < min(right).
   * @param {TreapNode | null} left
   * @param {TreapNode | null} right
   * @returns {TreapNode | null}
   */
  _mergeRaw(left, right) {
    if (!left) return right;
    if (!right) return left;

    if (this._hasHeapPrecedence(left, right)) {
      left.right = this._mergeRaw(left.right, right);
      updateNodeSize(left);
      return left;
    }

    right.left = this._mergeRaw(left, right.left);
    updateNodeSize(right);
    return right;
  }

  /** Find raw node matching key in O(log n). */
  _findRaw(key) {
    let curr = this._root;
    while (curr) {
      const cmp = this.compare(key, curr.key);
      if (cmp === 0) return curr;
      curr = cmp < 0 ? curr.left : curr.right;
    }
    return null;
  }

  /** Find rightmost (maximum) node of a subtree. */
  _maxRaw(node) {
    let curr = node;
    while (curr && curr.right) curr = curr.right;
    return curr;
  }

  /** Find leftmost (minimum) node of a subtree. */
  _minRaw(node) {
    let curr = node;
    while (curr && curr.left) curr = curr.left;
    return curr;
  }

  /** Count entries strictly less than `key` (or <= when `inclusive` is true). */
  _countBefore(key, inclusive = false) {
    let curr = this._root;
    let count = 0;
    while (curr) {
      const cmp = this.compare(curr.key, key);
      if (inclusive ? cmp <= 0 : cmp < 0) {
        count += nodeSize(curr.left) + 1;
        curr = curr.right;
      } else {
        curr = curr.left;
      }
    }
    return count;
  }

  /**
   * Insert a new `(key, priority, value)` node, or update priority (and optionally
   * value) when `key` already exists. Explicit `0` and negative priorities are honored.
   *
   * @param {number|*} key
   * @param {number|null|undefined} [priority]
   * @param {*} [value]
   * @returns {{ inserted: boolean, updated: boolean, node: { key: *, priority: number, value: *, size: number } }}
   */
  insert(key, priority, value) {
    this._validateKey(key);
    const resolvedPriority = this._resolvePriority(priority);
    const existing = this._findRaw(key);

    if (existing) {
      const nextValue = value === undefined ? existing.value : value;
      const [left, midAndRight] = this._splitRaw(this._root, key, false);
      const [, right] = this._splitRaw(midAndRight, key, true);
      const updatedNode = new TreapNode(key, resolvedPriority, nextValue);
      this._root = this._mergeRaw(this._mergeRaw(left, updatedNode), right);
      return {
        inserted: false,
        updated: true,
        node: toEntry(updatedNode),
      };
    }

    const newNode = new TreapNode(key, resolvedPriority, value === undefined ? '' : value);
    const [left, right] = this._splitRaw(this._root, key, false);
    this._root = this._mergeRaw(this._mergeRaw(left, newNode), right);
    return {
      inserted: true,
      updated: false,
      node: toEntry(newNode),
    };
  }

  /**
   * Remove `key` from the treap in expected O(log n).
   * @param {number|*} key
   * @returns {boolean} True if an entry was removed, false if not present.
   */
  erase(key) {
    if (key === null || key === undefined) return false;
    if (this._isDefaultNumeric && (typeof key !== 'number' || !Number.isFinite(key))) {
      return false;
    }

    const [left, midAndRight] = this._splitRaw(this._root, key, false);
    const [target, right] = this._splitRaw(midAndRight, key, true);
    this._root = this._mergeRaw(left, right);
    return target !== null;
  }

  /**
   * Non-destructively split this treap around `key`.
   * Default (`inclusive: false`): `left` contains keys < key, `right` contains keys >= key.
   * When `inclusive: true`: `left` contains keys <= key, `right` contains keys > key.
   *
   * @param {number|*} key
   * @param {{ inclusive?: boolean }} [options]
   * @returns {{ left: AgencyStudioTreap, right: AgencyStudioTreap }}
   */
  split(key, options = {}) {
    this._validateKey(key);
    const { inclusive = false } = options;
    const clonedRoot = cloneSubtree(this._root);
    const [leftRoot, rightRoot] = this._splitRaw(clonedRoot, key, Boolean(inclusive));

    const leftTreap = new AgencyStudioTreap({
      heapMode: this.heapMode,
      rng: this.rng,
      compare: this.compare,
      priorityRange: this.priorityRange,
    });
    const rightTreap = new AgencyStudioTreap({
      heapMode: this.heapMode,
      rng: this.rng,
      compare: this.compare,
      priorityRange: this.priorityRange,
    });

    leftTreap._root = leftRoot;
    rightTreap._root = rightRoot;
    return { left: leftTreap, right: rightTreap };
  }

  /**
   * Non-destructively merge two key-disjoint treaps where max(left) < min(right).
   * Returns a new `AgencyStudioTreap` containing cloned nodes from both inputs.
   *
   * @param {AgencyStudioTreap | TreapNode | null} left
   * @param {AgencyStudioTreap | TreapNode | null} right
   * @returns {AgencyStudioTreap}
   */
  merge(left, right) {
    const extractRoot = (candidate, side) => {
      if (candidate === null || candidate === undefined) return null;
      if (candidate instanceof AgencyStudioTreap) {
        if (candidate.heapMode !== this.heapMode) {
          throw new RangeError(
            `Cannot merge ${side} treap with heapMode "${candidate.heapMode}" into "${this.heapMode}" treap.`
          );
        }
        return cloneSubtree(candidate._root);
      }
      if (candidate instanceof TreapNode) {
        return cloneSubtree(candidate);
      }
      throw new TypeError(`${side} operand must be an AgencyStudioTreap, TreapNode, or null.`);
    };

    const leftRoot = extractRoot(left, 'left');
    const rightRoot = extractRoot(right, 'right');

    const maxLeft = this._maxRaw(leftRoot);
    const minRight = this._minRaw(rightRoot);
    if (maxLeft && minRight && this.compare(maxLeft.key, minRight.key) >= 0) {
      throw new RangeError(
        `Merge precondition violated: max(left)=${String(maxLeft.key)} must be strictly less than min(right)=${String(minRight.key)}.`
      );
    }

    const merged = new AgencyStudioTreap({
      heapMode: this.heapMode,
      rng: this.rng,
      compare: this.compare,
      priorityRange: this.priorityRange,
    });
    merged._root = this._mergeRaw(leftRoot, rightRoot);
    return merged;
  }

  /**
   * Static convenience wrapper for merging two disjoint `AgencyStudioTreap` instances.
   * @param {AgencyStudioTreap | null} left
   * @param {AgencyStudioTreap | null} right
   * @param {object} [options]
   * @returns {AgencyStudioTreap}
   */
  static merge(left, right, options = {}) {
    const heapMode = options.heapMode ?? left?.heapMode ?? right?.heapMode ?? 'max';
    const compare = options.compare ?? left?.compare ?? right?.compare ?? defaultNumericCompare;
    const rng = options.rng ?? left?.rng ?? right?.rng ?? Math.random;
    const priorityRange = options.priorityRange ?? left?.priorityRange ?? right?.priorityRange ?? 10000;
    const host = new AgencyStudioTreap({ heapMode, compare, rng, priorityRange });
    return host.merge(left, right);
  }

  /**
   * Query the k-th smallest element in O(log n) using subtree sizes.
   * Defaults to 0-indexed (`0 <= k < size`). Pass `{ oneIndexed: true }` for `1 <= k <= size`.
   *
   * @param {number} k
   * @param {{ oneIndexed?: boolean }} [options]
   * @returns {{ key: *, priority: number, value: *, size: number, index: number, rank: number } | null}
   */
  kthElement(k, options = {}) {
    if (typeof k !== 'number' || !Number.isInteger(k)) return null;
    const { oneIndexed = false } = options;
    const targetIndex = oneIndexed ? k - 1 : k;
    if (targetIndex < 0 || targetIndex >= this.size) return null;

    let curr = this._root;
    let remaining = targetIndex;
    while (curr) {
      const leftCount = nodeSize(curr.left);
      if (remaining === leftCount) {
        return toEntry(curr, { index: targetIndex, rank: targetIndex + 1 });
      }
      if (remaining < leftCount) {
        curr = curr.left;
      } else {
        remaining -= leftCount + 1;
        curr = curr.right;
      }
    }
    return null;
  }

  /**
   * Trace the BST search path to `key` (returns visited keys and match flag).
   * @param {number|*} key
   * @returns {{ found: boolean, path: Array<*>, entry: object | null }}
   */
  findWithPath(key) {
    if (key === null || key === undefined) return { found: false, path: [], entry: null };
    if (this._isDefaultNumeric && (typeof key !== 'number' || !Number.isFinite(key))) {
      return { found: false, path: [], entry: null };
    }

    const path = [];
    let curr = this._root;
    while (curr) {
      path.push(curr.key);
      const cmp = this.compare(key, curr.key);
      if (cmp === 0) {
        const index = this._countBefore(key, false);
        return {
          found: true,
          path,
          entry: toEntry(curr, { index, rank: index + 1 }),
        };
      }
      curr = cmp < 0 ? curr.left : curr.right;
    }
    return { found: false, path, entry: null };
  }

  /**
   * Trace the order-statistic descent path for the k-th element.
   * @param {number} k
   * @param {{ oneIndexed?: boolean }} [options]
   * @returns {{ found: boolean, path: Array<*>, entry: object | null }}
   */
  kthElementWithPath(k, options = {}) {
    if (typeof k !== 'number' || !Number.isInteger(k)) {
      return { found: false, path: [], entry: null };
    }
    const { oneIndexed = false } = options;
    const targetIndex = oneIndexed ? k - 1 : k;
    if (targetIndex < 0 || targetIndex >= this.size) {
      return { found: false, path: [], entry: null };
    }

    const path = [];
    let curr = this._root;
    let remaining = targetIndex;
    while (curr) {
      path.push(curr.key);
      const leftCount = nodeSize(curr.left);
      if (remaining === leftCount) {
        return {
          found: true,
          path,
          entry: toEntry(curr, { index: targetIndex, rank: targetIndex + 1 }),
        };
      }
      if (remaining < leftCount) {
        curr = curr.left;
      } else {
        remaining -= leftCount + 1;
        curr = curr.right;
      }
    }
    return { found: false, path, entry: null };
  }

  /**
   * Lookup a key in expected O(log n).
   * @param {number|*} key
   */
  find(key) {
    return this.findWithPath(key).entry;
  }

  /** @param {number|*} key */
  has(key) {
    if (key === null || key === undefined) return false;
    if (this._isDefaultNumeric && (typeof key !== 'number' || !Number.isFinite(key))) {
      return false;
    }
    return this._findRaw(key) !== null;
  }

  /**
   * Return 0-indexed sorted rank of `key`, or -1 if absent.
   * @param {number|*} key
   * @returns {number}
   */
  rankOf(key) {
    const found = this.findWithPath(key);
    return found.found ? found.entry.index : -1;
  }

  /**
   * Count elements in inclusive interval `[minKey, maxKey]` in expected O(log n).
   * @param {number|*} minKey
   * @param {number|*} maxKey
   * @returns {number}
   */
  rangeCount(minKey, maxKey) {
    this._validateKey(minKey);
    this._validateKey(maxKey);
    if (this.compare(minKey, maxKey) > 0) return 0;
    return this._countBefore(maxKey, true) - this._countBefore(minKey, false);
  }

  /**
   * Collect sorted entries inside inclusive interval `[minKey, maxKey]` in O(log n + m).
   * @param {number|*} minKey
   * @param {number|*} maxKey
   * @returns {Array<{ key: *, priority: number, value: *, size: number }>}
   */
  rangeQuery(minKey, maxKey) {
    this._validateKey(minKey);
    this._validateKey(maxKey);
    if (this.compare(minKey, maxKey) > 0) return [];
    const results = [];
    const walk = (node) => {
      if (!node) return;
      if (this.compare(node.key, minKey) > 0) walk(node.left);
      if (this.compare(node.key, minKey) >= 0 && this.compare(node.key, maxKey) <= 0) {
        results.push(toEntry(node));
      }
      if (this.compare(node.key, maxKey) < 0) walk(node.right);
    };
    walk(this._root);
    return results;
  }

  /** Return minimum-key entry or null when empty. */
  min() {
    const node = this._minRaw(this._root);
    return node ? toEntry(node) : null;
  }

  /** Return maximum-key entry or null when empty. */
  max() {
    const node = this._maxRaw(this._root);
    return node ? toEntry(node) : null;
  }

  /** Return node height (0 for empty, 1 for single node). */
  height() {
    const measure = (node) => {
      if (!node) return 0;
      return 1 + Math.max(measure(node.left), measure(node.right));
    };
    return measure(this._root);
  }

  /** Return theoretical expected height (~2 ln n) for random treaps. */
  expectedHeight() {
    const n = this.size;
    if (n <= 1) return n;
    return Number((2 * Math.log(n)).toFixed(2));
  }

  /**
   * Switch between 'max' and 'min' heap orientation and rebuild all entries.
   * @param {HeapMode} mode
   */
  setHeapMode(mode) {
    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError(`Invalid heapMode "${mode}". Expected "max" or "min".`);
    }
    if (mode === this.heapMode) return;
    const entries = this.inOrder();
    this.heapMode = mode;
    this._root = null;
    for (const item of entries) {
      this.insert(item.key, item.priority, item.value);
    }
  }

  /** Return entries in strict ascending BST key order. */
  inOrder() {
    const out = [];
    const walk = (node) => {
      if (!node) return;
      walk(node.left);
      out.push(toEntry(node));
      walk(node.right);
    };
    walk(this._root);
    return out;
  }

  /** Return entries in pre-order (root -> left -> right) with depth metadata. */
  preOrder() {
    const out = [];
    const walk = (node, depth) => {
      if (!node) return;
      out.push(toEntry(node, { depth }));
      walk(node.left, depth + 1);
      walk(node.right, depth + 1);
    };
    walk(this._root, 0);
    return out;
  }

  /** Return a detached plain-object snapshot of the entire treap tree. */
  toSnapshot() {
    return snapshotSubtree(this._root);
  }

  /** Deep-clone this treap including configuration and structure. */
  clone() {
    const copy = new AgencyStudioTreap({
      heapMode: this.heapMode,
      rng: this.rng,
      compare: this.compare,
      priorityRange: this.priorityRange,
    });
    copy._root = cloneSubtree(this._root);
    return copy;
  }

  /** Remove all nodes from the treap. */
  clear() {
    this._root = null;
  }

  /**
   * Verify strict BST ordering, Min/Max-Heap priority ordering, augmented subtree
   * sizes, and acyclicity across the entire tree.
   */
  validateInvariants() {
    const violations = [];
    const visited = new Set();
    let bstValid = true;
    let heapValid = true;
    let sizeValid = true;
    let acyclic = true;

    const inspect = (node, lowBound, hasLow, highBound, hasHigh) => {
      if (!node) return { count: 0, height: 0 };

      if (visited.has(node)) {
        acyclic = false;
        violations.push(`Cycle detected at key ${String(node.key)}.`);
        return { count: 0, height: 0 };
      }
      visited.add(node);

      if (hasLow && this.compare(node.key, lowBound) <= 0) {
        bstValid = false;
        violations.push(`BST violation: key ${String(node.key)} <= lower bound ${String(lowBound)}.`);
      }
      if (hasHigh && this.compare(node.key, highBound) >= 0) {
        bstValid = false;
        violations.push(`BST violation: key ${String(node.key)} >= upper bound ${String(highBound)}.`);
      }

      if (node.left && !this._satisfiesHeap(node.priority, node.left.priority)) {
        heapValid = false;
        violations.push(
          `Heap (${this.heapMode}) violation: parent ${String(node.key)} (p=${node.priority}) vs left child ${String(node.left.key)} (p=${node.left.priority}).`
        );
      }
      if (node.right && !this._satisfiesHeap(node.priority, node.right.priority)) {
        heapValid = false;
        violations.push(
          `Heap (${this.heapMode}) violation: parent ${String(node.key)} (p=${node.priority}) vs right child ${String(node.right.key)} (p=${node.right.priority}).`
        );
      }

      const leftStats = inspect(node.left, lowBound, hasLow, node.key, true);
      const rightStats = inspect(node.right, node.key, true, highBound, hasHigh);
      const expectedCount = 1 + leftStats.count + rightStats.count;

      if (node.size !== expectedCount) {
        sizeValid = false;
        violations.push(
          `Subtree size mismatch at key ${String(node.key)}: stored ${node.size}, expected ${expectedCount}.`
        );
      }

      return {
        count: expectedCount,
        height: 1 + Math.max(leftStats.height, rightStats.height),
      };
    };

    const stats = inspect(this._root, null, false, null, false);
    const valid = bstValid && heapValid && sizeValid && acyclic && violations.length === 0;
    return {
      valid,
      bstValid,
      heapValid,
      sizeValid,
      acyclic,
      count: stats.count,
      height: stats.height,
      violations,
    };
  }

  /**
   * Compute deterministic, non-overlapping SVG coordinates for every node and edge.
   * Uses in-order x-slot spacing so BST left-to-right ordering is strictly preserved.
   *
   * @param {object} [options]
   * @param {number} [options.xStep=118]
   * @param {number} [options.yStep=104]
   * @param {number} [options.padX=78]
   * @param {number} [options.padY=62]
   */
  computeLayout(options = {}) {
    const {
      xStep = 118,
      yStep = 104,
      padX = 78,
      padY = 62,
    } = options;

    if (!this._root) {
      return { nodes: [], edges: [], width: 520, height: 220 };
    }

    const nodes = [];
    const edges = [];
    let nextSlot = 0;
    let maxDepth = 0;

    const place = (node, depth) => {
      if (!node) return null;
      maxDepth = Math.max(maxDepth, depth);
      const leftPlaced = place(node.left, depth + 1);
      const slot = nextSlot++;
      const current = {
        key: node.key,
        priority: node.priority,
        value: node.value,
        size: node.size,
        depth,
        slot,
        x: padX + slot * xStep,
        y: padY + depth * yStep,
      };
      nodes.push(current);
      const rightPlaced = place(node.right, depth + 1);

      if (leftPlaced) {
        edges.push({
          fromKey: current.key,
          toKey: leftPlaced.key,
          side: 'left',
          x1: current.x,
          y1: current.y,
          x2: leftPlaced.x,
          y2: leftPlaced.y,
        });
      }
      if (rightPlaced) {
        edges.push({
          fromKey: current.key,
          toKey: rightPlaced.key,
          side: 'right',
          x1: current.x,
          y1: current.y,
          x2: rightPlaced.x,
          y2: rightPlaced.y,
        });
      }
      return current;
    };

    place(this._root, 0);
    const width = Math.max(520, padX * 2 + Math.max(0, nextSlot - 1) * xStep);
    const height = Math.max(240, padY * 2 + maxDepth * yStep + 28);
    return { nodes, edges, width, height };
  }
}

/**
 * Compare two treap snapshots for exact structural topology parity.
 * @param {object | null} a
 * @param {object | null} b
 * @returns {boolean}
 */
export function snapshotsEqual(a, b) {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return (
    a.key === b.key &&
    a.priority === b.priority &&
    a.value === b.value &&
    a.size === b.size &&
    snapshotsEqual(a.left, b.left) &&
    snapshotsEqual(a.right, b.right)
  );
}

/* =========================================================================
 * Interactive Studio UI Controller (guarded so Node tests import cleanly)
 * ========================================================================= */

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [attr, val] of Object.entries(attrs)) {
    el.setAttribute(attr, String(val));
  }
  return el;
}

function createHtmlEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function truncateLabel(text, maxLen = 14) {
  const str = String(text ?? '').trim();
  if (str.length <= maxLen) return str;
  return `${str.slice(0, maxLen - 1)}…`;
}

function parseFiniteInput(raw) {
  const trimmed = String(raw ?? '').trim();
  if (trimmed === '') return { empty: true, valid: false, value: null };
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return { empty: false, valid: false, value: null };
  return { empty: false, valid: true, value: parsed };
}

function formatParity(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return a.every(
    (entry, idx) =>
      entry.key === b[idx].key &&
      entry.priority === b[idx].priority &&
      entry.value === b[idx].value
  );
}

function renderTreapSvg(container, treap, options = {}) {
  container.replaceChildren();
  const {
    compact = false,
    splitThreshold = null,
    splitInclusive = false,
    highlightKeys = new Set(),
    activeKey = null,
    pathKeys = new Set(),
    onNodeClick = null,
  } = options;

  if (!treap || treap.isEmpty) {
    const emptyWrap = createHtmlEl('div', 'viz-empty');
    emptyWrap.appendChild(createHtmlEl('span', 'viz-empty-mark', '∅'));
    emptyWrap.appendChild(
      createHtmlEl('p', '', compact ? 'Empty partition' : 'Treap is empty — insert a key or load the studio preset.')
    );
    container.appendChild(emptyWrap);
    return;
  }

  const layout = treap.computeLayout(
    compact
      ? { xStep: 94, yStep: 84, padX: 60, padY: 50 }
      : { xStep: 122, yStep: 106, padX: 82, padY: 64 }
  );

  const svg = createSvgEl('svg', {
    class: compact ? 'treap-svg treap-svg-compact' : 'treap-svg',
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    width: layout.width,
    height: layout.height,
    role: 'img',
    'aria-label': `${treap.heapMode}-heap treap with ${treap.size} nodes and height ${treap.height()}`,
  });

  // Compute split boundary partition sets and divider x-coordinate
  const hasSplit = splitThreshold !== null && Number.isFinite(splitThreshold);
  const leftSet = new Set();
  const rightSet = new Set();
  let boundaryX = null;

  if (hasSplit) {
    let maxLeftX = -Infinity;
    let minRightX = Infinity;
    for (const node of layout.nodes) {
      const inLeft = splitInclusive
        ? treap.compare(node.key, splitThreshold) <= 0
        : treap.compare(node.key, splitThreshold) < 0;
      if (inLeft) {
        leftSet.add(node.key);
        maxLeftX = Math.max(maxLeftX, node.x);
      } else {
        rightSet.add(node.key);
        minRightX = Math.min(minRightX, node.x);
      }
    }

    if (maxLeftX === -Infinity && minRightX !== Infinity) {
      boundaryX = Math.max(24, minRightX - (compact ? 48 : 62));
    } else if (minRightX === Infinity && maxLeftX !== -Infinity) {
      boundaryX = Math.min(layout.width - 24, maxLeftX + (compact ? 48 : 62));
    } else if (maxLeftX !== -Infinity && minRightX !== Infinity) {
      boundaryX = (maxLeftX + minRightX) / 2;
    }

    // Subtle shaded left/right partition backdrops
    if (boundaryX !== null) {
      svg.appendChild(
        createSvgEl('rect', {
          x: 0,
          y: 0,
          width: Math.max(0, boundaryX),
          height: layout.height,
          class: 'split-zone-left',
        })
      );
      svg.appendChild(
        createSvgEl('rect', {
          x: boundaryX,
          y: 0,
          width: Math.max(0, layout.width - boundaryX),
          height: layout.height,
          class: 'split-zone-right',
        })
      );
    }
  }

  // Render tree edges
  const edgesGroup = createSvgEl('g', { class: 'treap-edges' });
  for (const edge of layout.edges) {
    const isPathEdge = pathKeys.has(edge.fromKey) && pathKeys.has(edge.toKey);
    const crossesSplit =
      hasSplit &&
      ((leftSet.has(edge.fromKey) && rightSet.has(edge.toKey)) ||
        (rightSet.has(edge.fromKey) && leftSet.has(edge.toKey)));

    const classes = ['treap-edge', `edge-${edge.side}`];
    if (isPathEdge) classes.push('edge-active-path');
    if (crossesSplit) classes.push('edge-cross-split');

    edgesGroup.appendChild(
      createSvgEl('line', {
        x1: edge.x1,
        y1: edge.y1 + (compact ? 16 : 20),
        x2: edge.x2,
        y2: edge.y2 - (compact ? 16 : 20),
        class: classes.join(' '),
      })
    );
  }
  svg.appendChild(edgesGroup);

  // Render vertical split boundary line
  if (hasSplit && boundaryX !== null) {
    const splitGroup = createSvgEl('g', { class: 'split-boundary-group' });
    splitGroup.appendChild(
      createSvgEl('line', {
        x1: boundaryX,
        y1: 26,
        x2: boundaryX,
        y2: layout.height - 12,
        class: 'split-boundary-line',
      })
    );
    const labelText = splitInclusive ? `≤ ${splitThreshold} | > ${splitThreshold}` : `< ${splitThreshold} | ≥ ${splitThreshold}`;
    const pillWidth = Math.max(88, labelText.length * 6.8 + 18);
    const pillX = Math.max(8, Math.min(layout.width - pillWidth - 8, boundaryX - pillWidth / 2));
    splitGroup.appendChild(
      createSvgEl('rect', {
        x: pillX,
        y: 6,
        width: pillWidth,
        height: 20,
        rx: 10,
        class: 'split-boundary-pill',
      })
    );
    const labelEl = createSvgEl('text', {
      x: pillX + pillWidth / 2,
      y: 20,
      'text-anchor': 'middle',
      class: 'split-boundary-label',
    });
    labelEl.textContent = labelText;
    splitGroup.appendChild(labelEl);
    svg.appendChild(splitGroup);
  }

  // Render dual-badge BST key + heap priority nodes with subtree size pills
  const cardW = compact ? 80 : 102;
  const cardH = compact ? 36 : 42;
  const halfW = cardW / 2;
  const halfH = cardH / 2;
  const dividerX = compact ? 36 : 46;

  const nodesGroup = createSvgEl('g', { class: 'treap-nodes' });
  for (const node of layout.nodes) {
    const classes = ['treap-node', `heap-${treap.heapMode}`];
    if (leftSet.has(node.key)) classes.push('part-left');
    if (rightSet.has(node.key)) classes.push('part-right');
    if (highlightKeys.has(node.key)) classes.push('node-path');
    if (activeKey === node.key) classes.push('node-selected');

    const g = createSvgEl('g', {
      class: classes.join(' '),
      transform: `translate(${node.x}, ${node.y})`,
      tabindex: onNodeClick ? '0' : '-1',
      role: onNodeClick ? 'button' : 'group',
      'aria-label': `Key ${node.key}, Priority ${node.priority}, Subtree size ${node.size}${node.value ? `, ${node.value}` : ''}`,
    });

    const title = createSvgEl('title');
    title.textContent = `Key: ${node.key} | Priority: ${node.priority} | Subtree n=${node.size}${node.value ? ` | ${node.value}` : ''}`;
    g.appendChild(title);

    // Outer dual-badge card
    g.appendChild(
      createSvgEl('rect', {
        x: -halfW,
        y: -halfH,
        width: cardW,
        height: cardH,
        rx: 10,
        class: 'node-shell',
      })
    );

    // Left BST key compartment
    g.appendChild(
      createSvgEl('rect', {
        x: -halfW + 2,
        y: -halfH + 2,
        width: dividerX - 2,
        height: cardH - 4,
        rx: 8,
        class: 'node-key-badge',
      })
    );

    // Right heap priority compartment
    g.appendChild(
      createSvgEl('rect', {
        x: -halfW + dividerX + 2,
        y: -halfH + 2,
        width: cardW - dividerX - 4,
        height: cardH - 4,
        rx: 8,
        class: 'node-prio-badge',
      })
    );

    const kCaption = createSvgEl('text', {
      x: -halfW + dividerX / 2 + 1,
      y: compact ? -5 : -6,
      'text-anchor': 'middle',
      class: 'node-micro-label',
    });
    kCaption.textContent = 'KEY';
    g.appendChild(kCaption);

    const kText = createSvgEl('text', {
      x: -halfW + dividerX / 2 + 1,
      y: compact ? 10 : 11,
      'text-anchor': 'middle',
      class: 'node-main-val node-key-val',
    });
    kText.textContent = String(node.key);
    g.appendChild(kText);

    const pCaption = createSvgEl('text', {
      x: -halfW + dividerX + (cardW - dividerX) / 2,
      y: compact ? -5 : -6,
      'text-anchor': 'middle',
      class: 'node-micro-label',
    });
    pCaption.textContent = treap.heapMode === 'max' ? 'MAX' : 'MIN';
    g.appendChild(pCaption);

    const pText = createSvgEl('text', {
      x: -halfW + dividerX + (cardW - dividerX) / 2,
      y: compact ? 10 : 11,
      'text-anchor': 'middle',
      class: 'node-main-val node-prio-val',
    });
    pText.textContent = String(node.priority);
    g.appendChild(pText);

    // Floating subtree size pill
    const sizeLabel = `n=${node.size}`;
    const sizePillW = Math.max(28, sizeLabel.length * 6.2 + 8);
    g.appendChild(
      createSvgEl('rect', {
        x: halfW - sizePillW + 4,
        y: -halfH - 9,
        width: sizePillW,
        height: 15,
        rx: 7.5,
        class: 'node-size-pill',
      })
    );
    const sizeText = createSvgEl('text', {
      x: halfW - sizePillW / 2 + 4,
      y: -halfH + 1.5,
      'text-anchor': 'middle',
      class: 'node-size-text',
    });
    sizeText.textContent = sizeLabel;
    g.appendChild(sizeText);

    // Optional compact asset caption under the node
    if (!compact && node.value) {
      const cap = createSvgEl('text', {
        x: 0,
        y: halfH + 14,
        'text-anchor': 'middle',
        class: 'node-caption',
      });
      cap.textContent = truncateLabel(node.value, 16);
      g.appendChild(cap);
    }

    if (onNodeClick) {
      g.addEventListener('click', () => onNodeClick(node));
      g.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          onNodeClick(node);
        }
      });
    }

    nodesGroup.appendChild(g);
  }
  svg.appendChild(nodesGroup);
  container.appendChild(svg);
}

export function initTreapStudio(rootEl = document.querySelector('[data-treap-studio]')) {
  if (!rootEl) return null;

  const ui = {
    // Metrics
    metricSize: rootEl.querySelector('#metric-size'),
    metricSizeSub: rootEl.querySelector('#metric-size-sub'),
    metricHeight: rootEl.querySelector('#metric-height'),
    metricHeightSub: rootEl.querySelector('#metric-height-sub'),
    balanceBarFill: rootEl.querySelector('#balance-bar-fill'),
    metricInvariant: rootEl.querySelector('#metric-invariant'),
    metricInvariantSub: rootEl.querySelector('#metric-invariant-sub'),
    metricLastOp: rootEl.querySelector('#metric-last-op'),
    metricLastOpSub: rootEl.querySelector('#metric-last-op-sub'),
    statusBanner: rootEl.querySelector('#treap-status-banner'),
    statusMsg: rootEl.querySelector('#treap-status-msg'),
    // Controls
    insertKey: rootEl.querySelector('#insert-key'),
    insertPriority: rootEl.querySelector('#insert-priority'),
    insertLabel: rootEl.querySelector('#insert-label'),
    btnInsert: rootEl.querySelector('#btn-insert'),
    btnRandomNode: rootEl.querySelector('#btn-random-node'),
    eraseKey: rootEl.querySelector('#erase-key'),
    btnErase: rootEl.querySelector('#btn-erase'),
    btnFind: rootEl.querySelector('#btn-find'),
    kthInput: rootEl.querySelector('#kth-input'),
    kthMode: rootEl.querySelector('#kth-mode'),
    btnKth: rootEl.querySelector('#btn-kth'),
    kthResult: rootEl.querySelector('#kth-result'),
    splitKey: rootEl.querySelector('#split-key'),
    splitInclusive: rootEl.querySelector('#split-inclusive'),
    splitPreview: rootEl.querySelector('#split-preview'),
    btnSplit: rootEl.querySelector('#btn-split'),
    btnMerge: rootEl.querySelector('#btn-merge'),
    btnModeMax: rootEl.querySelector('#btn-mode-max'),
    btnModeMin: rootEl.querySelector('#btn-mode-min'),
    btnPreset: rootEl.querySelector('#btn-preset'),
    btnBatch: rootEl.querySelector('#btn-batch'),
    btnStress: rootEl.querySelector('#btn-stress'),
    btnClear: rootEl.querySelector('#btn-clear'),
    // Visualizers
    mainViz: rootEl.querySelector('#treap-main-viz'),
    mainVizMeta: rootEl.querySelector('#main-viz-meta'),
    splitSection: rootEl.querySelector('#split-results-section'),
    leftViz: rootEl.querySelector('#treap-left-viz'),
    rightViz: rootEl.querySelector('#treap-right-viz'),
    leftMeta: rootEl.querySelector('#split-left-meta'),
    rightMeta: rootEl.querySelector('#split-right-meta'),
    parityBadge: rootEl.querySelector('#split-parity-badge'),
    inorderStrip: rootEl.querySelector('#inorder-strip'),
    opLog: rootEl.querySelector('#op-log'),
  };

  let rng = createSeededRng(20260789);
  const treap = new AgencyStudioTreap({ heapMode: 'max', rng, priorityRange: 99 });

  const state = {
    activeKey: null,
    highlightKeys: new Set(),
    lastOpTitle: 'Ready',
    lastOpDetail: 'Studio preset loaded',
    splitThreshold: null,
    leftTreap: null,
    rightTreap: null,
    preSplitOrder: null,
    preSplitSnapshot: null,
    log: [],
    assetSeq: 1,
  };

  function pushLog(action, detail, tone = 'info') {
    state.log.unshift({ action, detail, tone, time: new Date().toLocaleTimeString() });
    if (state.log.length > 18) state.log.pop();
    state.lastOpTitle = action;
    state.lastOpDetail = detail;
  }

  function setStatus(message, tone = 'info') {
    if (ui.statusBanner) ui.statusBanner.dataset.tone = tone;
    if (ui.statusMsg) ui.statusMsg.textContent = message;
  }

  function clearSplitPreview() {
    state.leftTreap = null;
    state.rightTreap = null;
    state.preSplitOrder = null;
    state.preSplitSnapshot = null;
    if (ui.btnMerge) ui.btnMerge.disabled = true;
    if (ui.splitSection) ui.splitSection.hidden = true;
    if (ui.parityBadge) {
      ui.parityBadge.textContent = 'Awaiting split';
      ui.parityBadge.dataset.state = 'idle';
    }
  }

  function getActivePreviewThreshold() {
    if (!ui.splitPreview?.checked) return null;
    const parsed = parseFiniteInput(ui.splitKey?.value);
    return parsed.valid ? parsed.value : null;
  }

  function loadPreset() {
    rng = createSeededRng(20260789);
    treap.rng = rng;
    treap.clear();
    clearSplitPreview();
    for (const item of AGENCY_STUDIO_PRESETS) {
      treap.insert(item.key, item.priority, item.value);
    }
    state.activeKey = treap.root ? treap.root.key : null;
    state.highlightKeys = new Set();
    if (ui.splitKey && !ui.splitKey.value) ui.splitKey.value = '42';
    pushLog('Preset Loaded', `${AGENCY_STUDIO_PRESETS.length} deliverables indexed`, 'info');
    setStatus(
      `Loaded ${AGENCY_STUDIO_PRESETS.length} Agency Studio assets into a balanced ${treap.heapMode}-heap treap.`,
      'success'
    );
    render();
  }

  function renderInOrderStrip(splitThreshold, splitInclusive) {
    if (!ui.inorderStrip) return;
    ui.inorderStrip.replaceChildren();
    const entries = treap.inOrder();
    if (entries.length === 0) {
      ui.inorderStrip.appendChild(createHtmlEl('span', 'inorder-empty', 'No indexed keys.'));
      return;
    }

    let insertedDivider = false;
    entries.forEach((entry, idx) => {
      if (splitThreshold !== null && !insertedDivider) {
        const inRight = splitInclusive
          ? treap.compare(entry.key, splitThreshold) > 0
          : treap.compare(entry.key, splitThreshold) >= 0;
        if (inRight) {
          insertedDivider = true;
          const divider = createHtmlEl('span', 'inorder-split-divider', 'SPLIT');
          divider.setAttribute('aria-hidden', 'true');
          ui.inorderStrip.appendChild(divider);
        }
      }

      const btn = createHtmlEl('button', 'inorder-chip');
      btn.type = 'button';
      if (state.activeKey === entry.key) btn.classList.add('chip-active');
      if (splitThreshold !== null) {
        const inLeft = splitInclusive
          ? treap.compare(entry.key, splitThreshold) <= 0
          : treap.compare(entry.key, splitThreshold) < 0;
        btn.classList.add(inLeft ? 'chip-left' : 'chip-right');
      }

      btn.appendChild(createHtmlEl('span', 'chip-rank', `#${idx}`));
      btn.appendChild(createHtmlEl('strong', 'chip-key', `k:${entry.key}`));
      btn.appendChild(createHtmlEl('span', 'chip-prio', `p:${entry.priority}`));
      btn.title = `${entry.value || 'Indexed node'} · subtree n=${entry.size}`;
      btn.addEventListener('click', () => {
        const trace = treap.findWithPath(entry.key);
        state.activeKey = entry.key;
        state.highlightKeys = new Set(trace.path);
        if (ui.eraseKey) ui.eraseKey.value = String(entry.key);
        setStatus(
          `Selected key=${entry.key} (priority=${entry.priority}, rank #${idx}, subtree n=${entry.size}${entry.value ? `, "${entry.value}"` : ''}).`,
          'info'
        );
        render();
      });
      ui.inorderStrip.appendChild(btn);
    });
  }

  function renderLog() {
    if (!ui.opLog) return;
    ui.opLog.replaceChildren();
    if (state.log.length === 0) {
      ui.opLog.appendChild(createHtmlEl('li', 'log-empty', 'No operations recorded yet.'));
      return;
    }
    for (const entry of state.log) {
      const li = createHtmlEl('li', `log-item log-${entry.tone}`);
      const header = createHtmlEl('div', 'log-row');
      header.appendChild(createHtmlEl('strong', 'log-action', entry.action));
      header.appendChild(createHtmlEl('span', 'log-time', entry.time));
      li.appendChild(header);
      li.appendChild(createHtmlEl('p', 'log-detail', entry.detail));
      ui.opLog.appendChild(li);
    }
  }

  function render() {
    const report = treap.validateInvariants();
    const n = treap.size;
    const h = report.height;
    const expected = treap.expectedHeight();
    const splitInclusive = Boolean(ui.splitInclusive?.checked);
    const previewThreshold = getActivePreviewThreshold();

    if (ui.metricSize) ui.metricSize.textContent = `${n} ${n === 1 ? 'Node' : 'Nodes'}`;
    if (ui.metricSizeSub) {
      ui.metricSizeSub.textContent = treap.root
        ? `root k=${treap.root.key} · p=${treap.root.priority}`
        : 'empty index';
    }

    if (ui.metricHeight) ui.metricHeight.textContent = `h=${h}`;
    if (ui.metricHeightSub) {
      ui.metricHeightSub.textContent = n <= 1 ? 'trivial balance' : `expected ~${expected} (2·ln n)`;
    }
    if (ui.balanceBarFill) {
      const ratio = expected > 0 ? Math.min(100, Math.round((h / (expected * 1.8)) * 100)) : 0;
      ui.balanceBarFill.style.width = `${n === 0 ? 0 : Math.max(12, ratio)}%`;
    }

    if (ui.metricInvariant) {
      ui.metricInvariant.textContent = report.valid
        ? `${treap.heapMode.toUpperCase()} · VALID`
        : 'VIOLATION';
      ui.metricInvariant.dataset.valid = String(report.valid);
    }
    if (ui.metricInvariantSub) {
      ui.metricInvariantSub.textContent = `BST ${report.bstValid ? '✓' : '✗'} · Heap ${report.heapValid ? '✓' : '✗'} · Size ${report.sizeValid ? '✓' : '✗'}`;
    }

    if (ui.metricLastOp) ui.metricLastOp.textContent = state.lastOpTitle;
    if (ui.metricLastOpSub) ui.metricLastOpSub.textContent = state.lastOpDetail;

    if (ui.btnModeMax) ui.btnModeMax.setAttribute('aria-pressed', String(treap.heapMode === 'max'));
    if (ui.btnModeMin) ui.btnModeMin.setAttribute('aria-pressed', String(treap.heapMode === 'min'));

    if (ui.mainVizMeta) {
      ui.mainVizMeta.textContent =
        previewThreshold !== null
          ? `Split preview @ ${previewThreshold} (${splitInclusive ? '≤ | >' : '< | ≥'})`
          : `${treap.heapMode === 'max' ? 'Max-Heap' : 'Min-Heap'} · ${n} nodes`;
    }

    if (ui.mainViz) {
      renderTreapSvg(ui.mainViz, treap, {
        splitThreshold: previewThreshold,
        splitInclusive,
        activeKey: state.activeKey,
        highlightKeys: state.highlightKeys,
        pathKeys: state.highlightKeys,
        onNodeClick: (node) => {
          const trace = treap.findWithPath(node.key);
          state.activeKey = node.key;
          state.highlightKeys = new Set(trace.path);
          if (ui.eraseKey) ui.eraseKey.value = String(node.key);
          setStatus(
            `Inspected key=${node.key} · priority=${node.priority} · subtree n=${node.size} · rank #${trace.entry?.index ?? '?'}.`,
            'info'
          );
          render();
        },
      });
    }

    if (state.leftTreap && state.rightTreap && ui.splitSection && ui.leftViz && ui.rightViz) {
      ui.splitSection.hidden = false;
      const opLeft = splitInclusive ? '≤' : '<';
      const opRight = splitInclusive ? '>' : '≥';
      if (ui.leftMeta) {
        ui.leftMeta.textContent = `keys ${opLeft} ${state.splitThreshold} · ${state.leftTreap.size} nodes · h=${state.leftTreap.height()}`;
      }
      if (ui.rightMeta) {
        ui.rightMeta.textContent = `keys ${opRight} ${state.splitThreshold} · ${state.rightTreap.size} nodes · h=${state.rightTreap.height()}`;
      }
      renderTreapSvg(ui.leftViz, state.leftTreap, { compact: true });
      renderTreapSvg(ui.rightViz, state.rightTreap, { compact: true });
    }

    renderInOrderStrip(previewThreshold, splitInclusive);
    renderLog();
  }

  // Event bindings
  ui.btnInsert?.addEventListener('click', () => {
    const kParsed = parseFiniteInput(ui.insertKey?.value);
    if (!kParsed.valid) {
      setStatus('Enter a valid finite numeric key to insert or update.', 'error');
      return;
    }
    const pParsed = parseFiniteInput(ui.insertPriority?.value);
    if (!pParsed.empty && !pParsed.valid) {
      setStatus('Priority must be blank (random) or a valid finite number.', 'error');
      return;
    }
    const rawLabel = ui.insertLabel?.value.trim();
    const res = treap.insert(
      kParsed.value,
      pParsed.empty ? undefined : pParsed.value,
      rawLabel ? rawLabel : undefined
    );
    clearSplitPreview();
    const trace = treap.findWithPath(res.node.key);
    state.activeKey = res.node.key;
    state.highlightKeys = new Set(trace.path);
    pushLog(
      res.inserted ? 'Inserted' : 'Updated',
      `k=${res.node.key}, p=${res.node.priority}${res.node.value ? ` · ${res.node.value}` : ''}`,
      'success'
    );
    setStatus(
      `${res.inserted ? 'Inserted' : 'Reprioritized'} key=${res.node.key} with priority=${res.node.priority} (tree height ${treap.height()}).`,
      'success'
    );
    render();
  });

  ui.btnRandomNode?.addEventListener('click', () => {
    let candidate = Math.floor(rng() * 190) + 1;
    let attempts = 0;
    while (treap.has(candidate) && attempts < 50) {
      candidate = Math.floor(rng() * 990) + 1;
      attempts += 1;
    }
    const prio = Math.floor(rng() * 99) + 1;
    const label = `Sprint Node #${state.assetSeq++}`;
    treap.insert(candidate, prio, label);
    clearSplitPreview();
    const trace = treap.findWithPath(candidate);
    state.activeKey = candidate;
    state.highlightKeys = new Set(trace.path);
    if (ui.insertKey) ui.insertKey.value = String(candidate);
    if (ui.insertPriority) ui.insertPriority.value = String(prio);
    if (ui.insertLabel) ui.insertLabel.value = label;
    pushLog('Random Insert', `k=${candidate}, p=${prio}`, 'success');
    setStatus(`Inserted random node k=${candidate}, p=${prio} (${label}).`, 'success');
    render();
  });

  ui.btnErase?.addEventListener('click', () => {
    const kParsed = parseFiniteInput(ui.eraseKey?.value);
    if (!kParsed.valid) {
      setStatus('Enter a valid finite numeric key to erase.', 'error');
      return;
    }
    const removed = treap.erase(kParsed.value);
    clearSplitPreview();
    state.highlightKeys = new Set();
    if (removed) {
      if (state.activeKey === kParsed.value) state.activeKey = null;
      pushLog('Erased', `k=${kParsed.value}`, 'warn');
      setStatus(`Erased key=${kParsed.value} via split + merge; invariants preserved.`, 'success');
    } else {
      pushLog('Erase Miss', `k=${kParsed.value} not found`, 'info');
      setStatus(`Key=${kParsed.value} was not found in the treap.`, 'warn');
    }
    render();
  });

  ui.btnFind?.addEventListener('click', () => {
    const kParsed = parseFiniteInput(ui.eraseKey?.value);
    if (!kParsed.valid) {
      setStatus('Enter a valid finite numeric key to look up.', 'error');
      return;
    }
    const res = treap.findWithPath(kParsed.value);
    state.highlightKeys = new Set(res.path);
    if (res.found) {
      state.activeKey = res.entry.key;
      pushLog('Found Key', `k=${res.entry.key} in ${res.path.length} hops`, 'info');
      setStatus(
        `Found key=${res.entry.key} (p=${res.entry.priority}, rank #${res.entry.index}, subtree n=${res.entry.size}) in ${res.path.length} step(s): [${res.path.join(' → ')}].`,
        'success'
      );
    } else {
      state.activeKey = null;
      pushLog('Key Miss', `k=${kParsed.value} (${res.path.length} hops)`, 'warn');
      setStatus(
        `Key=${kParsed.value} not found after ${res.path.length} step(s)${res.path.length ? `: [${res.path.join(' → ')}]` : ''}.`,
        'warn'
      );
    }
    render();
  });

  ui.btnKth?.addEventListener('click', () => {
    const kParsed = parseFiniteInput(ui.kthInput?.value);
    if (!kParsed.valid || !Number.isInteger(kParsed.value)) {
      if (ui.kthResult) ui.kthResult.textContent = 'Invalid integer k';
      setStatus('Enter an integer rank k for k-th order statistic lookup.', 'error');
      return;
    }
    const oneIndexed = ui.kthMode?.value === '1';
    const trace = treap.kthElementWithPath(kParsed.value, { oneIndexed });
    state.highlightKeys = new Set(trace.path);
    if (trace.found) {
      state.activeKey = trace.entry.key;
      if (ui.kthResult) {
        ui.kthResult.textContent = `k=${trace.entry.key} · p=${trace.entry.priority} · n=${trace.entry.size}`;
      }
      pushLog(
        `k-th (${oneIndexed ? '1-idx' : '0-idx'})`,
        `#${kParsed.value} → k=${trace.entry.key} (${trace.path.length} hops)`,
        'success'
      );
      setStatus(
        `${oneIndexed ? '1-indexed' : '0-indexed'} k=${kParsed.value} resolved to key=${trace.entry.key} (p=${trace.entry.priority}, subtree n=${trace.entry.size}) in ${trace.path.length} step(s).`,
        'success'
      );
    } else {
      state.activeKey = null;
      if (ui.kthResult) ui.kthResult.textContent = 'Out of bounds';
      pushLog('k-th Miss', `k=${kParsed.value} outside valid range`, 'warn');
      setStatus(
        treap.isEmpty
          ? 'Treap is empty; no k-th element available.'
          : `Rank k=${kParsed.value} is out of bounds for size=${treap.size} (${oneIndexed ? `1..${treap.size}` : `0..${treap.size - 1}`}).`,
        'warn'
      );
    }
    render();
  });

  ui.btnSplit?.addEventListener('click', () => {
    const tParsed = parseFiniteInput(ui.splitKey?.value);
    if (!tParsed.valid) {
      setStatus('Enter a valid finite numeric split threshold.', 'error');
      return;
    }
    const inclusive = Boolean(ui.splitInclusive?.checked);
    state.preSplitOrder = treap.inOrder();
    state.preSplitSnapshot = treap.toSnapshot();
    const { left, right } = treap.split(tParsed.value, { inclusive });
    state.splitThreshold = tParsed.value;
    state.leftTreap = left;
    state.rightTreap = right;
    if (ui.splitPreview) ui.splitPreview.checked = true;
    if (ui.btnMerge) ui.btnMerge.disabled = false;
    if (ui.parityBadge) {
      ui.parityBadge.textContent = `Split ready (${left.size} + ${right.size} = ${treap.size})`;
      ui.parityBadge.dataset.state = 'split';
    }
    pushLog(
      'Split',
      `threshold=${tParsed.value} (${inclusive ? '≤|>' : '<|≥'}) → L:${left.size}, R:${right.size}`,
      'info'
    );
    setStatus(
      `Split around ${tParsed.value} (${inclusive ? '≤ | >' : '< | ≥'}): Left has ${left.size} node(s), Right has ${right.size} node(s). Click "Merge Left + Right" to verify roundtrip parity.`,
      'success'
    );
    render();
  });

  ui.btnMerge?.addEventListener('click', () => {
    if (!state.leftTreap || !state.rightTreap) {
      setStatus('Perform a split first before merging partitions.', 'warn');
      return;
    }
    const merged = treap.merge(state.leftTreap, state.rightTreap);
    const orderMatch = formatParity(state.preSplitOrder, merged.inOrder());
    const topoMatch = snapshotsEqual(state.preSplitSnapshot, merged.toSnapshot());
    const report = merged.validateInvariants();

    if (ui.parityBadge) {
      ui.parityBadge.textContent =
        orderMatch && report.valid
          ? topoMatch
            ? 'Roundtrip parity: EXACT (Order + Topology ✓)'
            : 'Roundtrip parity: Sorted Order ✓ (tie-broken topology)'
          : 'Roundtrip parity mismatch';
      ui.parityBadge.dataset.state = orderMatch && report.valid ? 'ok' : 'error';
    }
    treap.clear();
    for (const item of merged.inOrder()) {
      treap.insert(item.key, item.priority, item.value);
    }
    pushLog(
      'Merge Roundtrip',
      `L+R=${merged.size} · order ${orderMatch ? '✓' : '✗'} · topo ${topoMatch ? '✓' : '≈'}`,
      orderMatch && report.valid ? 'success' : 'error'
    );
    setStatus(
      `Merged partitions into ${merged.size} node(s). Order parity: ${orderMatch ? 'PASS' : 'FAIL'}, Topology parity: ${topoMatch ? 'EXACT' : 'TIED'}, Invariants: ${report.valid ? 'VALID' : 'INVALID'}.`,
      orderMatch && report.valid ? 'success' : 'error'
    );
    render();
  });

  ui.splitKey?.addEventListener('input', () => render());
  ui.splitInclusive?.addEventListener('change', () => render());
  ui.splitPreview?.addEventListener('change', () => render());

  ui.btnModeMax?.addEventListener('click', () => {
    if (treap.heapMode === 'max') return;
    treap.setHeapMode('max');
    clearSplitPreview();
    pushLog('Heap Mode', 'Switched to Max-Heap', 'info');
    setStatus('Rebuilt treap as Max-Heap (parent priority ≥ child priority).', 'info');
    render();
  });

  ui.btnModeMin?.addEventListener('click', () => {
    if (treap.heapMode === 'min') return;
    treap.setHeapMode('min');
    clearSplitPreview();
    pushLog('Heap Mode', 'Switched to Min-Heap', 'info');
    setStatus('Rebuilt treap as Min-Heap (parent priority ≤ child priority).', 'info');
    render();
  });

  ui.btnPreset?.addEventListener('click', loadPreset);

  ui.btnBatch?.addEventListener('click', () => {
    let added = 0;
    let attempts = 0;
    while (added < 8 && attempts < 120) {
      const k = Math.floor(rng() * 199) + 1;
      attempts += 1;
      if (!treap.has(k)) {
        const p = Math.floor(rng() * 99) + 1;
        treap.insert(k, p, `Asset #${state.assetSeq++}`);
        added += 1;
      }
    }
    clearSplitPreview();
    pushLog('Batch Insert', `Added ${added} randomized nodes (n=${treap.size})`, 'success');
    setStatus(`Inserted ${added} random nodes. Current height=${treap.height()} vs expected ~${treap.expectedHeight()}.`, 'success');
    render();
  });

  ui.btnStress?.addEventListener('click', () => {
    const check = new AgencyStudioTreap({
      heapMode: treap.heapMode,
      rng: createSeededRng(91234),
      priorityRange: 100000,
    });
    for (let i = 0; i < 500; i += 1) {
      check.insert(i * 2 + 1, undefined, `Stress ${i}`);
    }
    const midSplit = check.split(500);
    const merged = check.merge(midSplit.left, midSplit.right);
    const report = merged.validateInvariants();
    const orderOk = formatParity(check.inOrder(), merged.inOrder());
    const topoOk = snapshotsEqual(check.toSnapshot(), merged.toSnapshot());
    pushLog(
      'Stress Check',
      `n=500 · h=${report.height} (exp ${check.expectedHeight()}) · ${report.valid && orderOk ? 'PASS' : 'FAIL'}`,
      report.valid && orderOk ? 'success' : 'error'
    );
    setStatus(
      `500-node stress check: height=${report.height} vs expected ~${check.expectedHeight()}, invariants=${report.valid ? 'VALID' : 'FAIL'}, split-merge order=${orderOk ? 'PASS' : 'FAIL'}, topology=${topoOk ? 'EXACT' : 'TIED'}.`,
      report.valid && orderOk ? 'success' : 'error'
    );
    render();
  });

  ui.btnClear?.addEventListener('click', () => {
    treap.clear();
    clearSplitPreview();
    state.activeKey = null;
    state.highlightKeys = new Set();
    if (ui.kthResult) ui.kthResult.textContent = '—';
    pushLog('Cleared', 'All nodes removed', 'warn');
    setStatus('Cleared the randomized treap index.', 'info');
    render();
  });

  loadPreset();
  return { treap, render };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  const boot = () => {
    const rootEl = document.querySelector('[data-treap-studio]');
    if (rootEl) initTreapStudio(rootEl);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
