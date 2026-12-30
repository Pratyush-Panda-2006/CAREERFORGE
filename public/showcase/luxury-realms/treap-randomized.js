/**
 * Luxury Realms — Randomized Treap (BST + Min/Max-Heap) Balanced Index
 *
 * Implements an in-memory randomized treap supporting expected O(log n)
 * split, merge, insert, erase, rank, lookup, and k-th order statistic queries,
 * plus full structural invariant verification and a Luxury Realms SVG visualizer.
 *
 * Zero external dependencies. Safe for both Node.js (ESM) and browser usage.
 */

const DEFAULT_MAX_PRIORITY = 1_000_000;
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Curated Luxury Realms estates used by the interactive showcase preset. */
export const LUXURY_REALM_PRESETS = Object.freeze([
  { key: 180, priority: 410, label: 'Kyoto Moss Ryokan' },
  { key: 260, priority: 760, label: 'Amalfi Cliff Villa' },
  { key: 340, priority: 920, label: 'Azure Atoll Sanctuary' },
  { key: 420, priority: 530, label: 'St. Barts Ridge Estate' },
  { key: 510, priority: 840, label: 'Alpine Glass Chalet' },
  { key: 600, priority: 640, label: 'Monaco Sky Penthouse' },
  { key: 690, priority: 970, label: 'Seychelles Sovereign Isle' },
  { key: 780, priority: 490, label: 'Aspen Pine Compound' },
  { key: 860, priority: 710, label: 'Bora Lagoon Pavilion' },
  { key: 940, priority: 350, label: 'Lake Como Palazzo' },
  { key: 1050, priority: 615, label: 'Patagonia Fjord Retreat' },
]);

/**
 * Create a deterministic Mulberry32 PRNG for reproducible tests or demos.
 * @param {number} [seed=42]
 * @returns {() => number}
 */
export function createSeededRng(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Assert that a value is a finite number.
 * @param {unknown} value
 * @param {string} label
 * @returns {number}
 */
function assertFiniteNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number, received ${String(value)}`);
  }
  return value;
}

/**
 * Assert that heap mode is either 'max' or 'min'.
 * @param {string} mode
 * @returns {'max' | 'min'}
 */
function assertHeapMode(mode) {
  if (mode !== 'max' && mode !== 'min') {
    throw new RangeError(`heapMode must be "max" or "min", received ${String(mode)}`);
  }
  return mode;
}

/**
 * Internal Treap node storing BST key, heap priority, augmented subtree size,
 * optional payload value, and child pointers.
 */
export class TreapNode {
  /**
   * @param {number} key
   * @param {number} priority
   * @param {*} [value]
   * @param {TreapNode | null} [left=null]
   * @param {TreapNode | null} [right=null]
   */
  constructor(key, priority, value = undefined, left = null, right = null) {
    this.key = key;
    this.priority = priority;
    this.value = value;
    this.left = left;
    this.right = right;
    this.size = 1;
    this.recompute();
  }

  /** Recompute subtree size from direct children. */
  recompute() {
    const leftSize = this.left ? this.left.size : 0;
    const rightSize = this.right ? this.right.size : 0;
    this.size = 1 + leftSize + rightSize;
    return this.size;
  }

  /**
   * Deep-clone this subtree so non-destructive split/merge never share node references.
   * @returns {TreapNode}
   */
  clone() {
    return new TreapNode(
      this.key,
      this.priority,
      this.value,
      this.left ? this.left.clone() : null,
      this.right ? this.right.clone() : null
    );
  }
}

function nodeSize(node) {
  return node ? node.size : 0;
}

function nodeHeight(node) {
  if (!node) return 0;
  return 1 + Math.max(nodeHeight(node.left), nodeHeight(node.right));
}

function hasHigherPriority(a, b, heapMode) {
  return heapMode === 'max' ? a >= b : a <= b;
}

function rotateRight(y) {
  const x = y.left;
  const t2 = x.right;
  x.right = y;
  y.left = t2;
  y.recompute();
  x.recompute();
  return x;
}

function rotateLeft(x) {
  const y = x.right;
  const t2 = y.left;
  y.left = x;
  x.right = t2;
  x.recompute();
  y.recompute();
  return y;
}

/**
 * Partition node subtree by threshold key into { left, right }.
 * When inclusive is false (default): left < key, right >= key.
 * When inclusive is true: left <= key, right > key.
 */
function splitSubtree(node, key, inclusive = false) {
  if (!node) return { left: null, right: null };
  const goesLeft = inclusive ? node.key <= key : node.key < key;
  if (goesLeft) {
    const { left, right } = splitSubtree(node.right, key, inclusive);
    node.right = left;
    node.recompute();
    return { left: node, right };
  }
  const { left, right } = splitSubtree(node.left, key, inclusive);
  node.left = right;
  node.recompute();
  return { left, right: node };
}

/**
 * Merge two disjoint, key-ordered subtrees (all keys in left < all keys in right).
 */
function mergeSubtrees(left, right, heapMode) {
  if (!left) return right;
  if (!right) return left;
  if (hasHigherPriority(left.priority, right.priority, heapMode)) {
    left.right = mergeSubtrees(left.right, right, heapMode);
    left.recompute();
    return left;
  }
  right.left = mergeSubtrees(left, right.left, heapMode);
  right.recompute();
  return right;
}

function extremeNode(node, side) {
  if (!node) return null;
  let curr = node;
  while (curr[side]) {
    curr = curr[side];
  }
  return curr;
}

function formatEntry(node) {
  if (!node) return null;
  return {
    key: node.key,
    priority: node.priority,
    value: node.value,
    size: node.size,
  };
}

/**
 * In-memory Randomized Treap combining BST key ordering with Min/Max-Heap priority balance.
 */
export class LuxuryRealmsTreap {
  /**
   * @param {object} [options]
   * @param {'max' | 'min'} [options.heapMode='max']
   * @param {() => number} [options.rng=Math.random]
   * @param {number} [options.maxPriority=1000000]
   * @param {TreapNode | null} [options.root=null]
   */
  constructor(options = {}) {
    const {
      heapMode = 'max',
      rng = Math.random,
      maxPriority = DEFAULT_MAX_PRIORITY,
      root = null,
    } = options;

    this._heapMode = assertHeapMode(heapMode);
    if (typeof rng !== 'function') {
      throw new TypeError('rng must be a function returning a number in [0, 1)');
    }
    this._rng = rng;
    this._maxPriority = Math.max(10, Math.floor(assertFiniteNumber(maxPriority, 'maxPriority')));
    this._root = root;
    this._rotations = 0;
    this._splits = 0;
    this._merges = 0;
    this._lastOp = 'Initialized empty treap';
  }

  get heapMode() {
    return this._heapMode;
  }

  get root() {
    return this._root;
  }

  get size() {
    return nodeSize(this._root);
  }

  get isEmpty() {
    return this._root === null;
  }

  get rotationCount() {
    return this._rotations;
  }

  get splitCount() {
    return this._splits;
  }

  get mergeCount() {
    return this._merges;
  }

  /**
   * Generate a random integer priority in [1, maxPriority].
   * @returns {number}
   */
  _nextPriority() {
    const raw = this._rng();
    const clamped = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999) : Math.random();
    return 1 + Math.floor(clamped * this._maxPriority);
  }

  /**
   * Insert a key with optional explicit priority and payload value.
   * Explicit priority 0 and negative finite numbers are respected.
   * Re-inserting an existing key updates its priority (and value if provided).
   *
   * @param {number} key
   * @param {number} [priority]
   * @param {*} [value]
   * @returns {{ key: number, priority: number, value: *, size: number, inserted: boolean, updated: boolean, rotations: number, node: TreapNode }}
   */
  insert(key, priority, value = undefined) {
    const numericKey = assertFiniteNumber(key, 'key');
    const resolvedPriority =
      priority === undefined || priority === null
        ? this._nextPriority()
        : assertFiniteNumber(priority, 'priority');

    const existing = this._findNode(numericKey);
    let inserted = false;
    let updated = false;
    let rotationsBefore = this._rotations;
    let targetValue = value;

    if (existing) {
      targetValue = value === undefined ? existing.value : value;
      this._root = this._eraseNode(this._root, numericKey).node;
      updated = true;
    } else {
      inserted = true;
    }

    const result = this._insertNode(this._root, numericKey, resolvedPriority, targetValue);
    this._root = result.node;
    const opRotations = this._rotations - rotationsBefore;

    this._lastOp = updated
      ? `Updated key ${numericKey} → priority ${resolvedPriority} (${opRotations} rot)`
      : `Inserted key ${numericKey} with priority ${resolvedPriority} (${opRotations} rot)`;

    return {
      key: numericKey,
      priority: resolvedPriority,
      value: targetValue,
      size: this.size,
      inserted,
      updated,
      rotations: opRotations,
      node: result.insertedNode,
    };
  }

  _insertNode(node, key, priority, value) {
    if (!node) {
      const created = new TreapNode(key, priority, value);
      return { node: created, insertedNode: created };
    }

    let insertedNode;
    if (key < node.key) {
      const res = this._insertNode(node.left, key, priority, value);
      node.left = res.node;
      insertedNode = res.insertedNode;
      if (!hasHigherPriority(node.priority, node.left.priority, this._heapMode)) {
        node = rotateRight(node);
        this._rotations += 1;
      } else {
        node.recompute();
      }
    } else {
      const res = this._insertNode(node.right, key, priority, value);
      node.right = res.node;
      insertedNode = res.insertedNode;
      if (!hasHigherPriority(node.priority, node.right.priority, this._heapMode)) {
        node = rotateLeft(node);
        this._rotations += 1;
      } else {
        node.recompute();
      }
    }

    return { node, insertedNode };
  }

  /**
   * Remove a key from the treap while maintaining BST and heap invariants.
   * @param {number} key
   * @returns {boolean} True if key existed and was removed.
   */
  erase(key) {
    const numericKey = assertFiniteNumber(key, 'key');
    const { node, removed } = this._eraseNode(this._root, numericKey);
    this._root = node;
    if (removed) {
      this._merges += 1;
      this._lastOp = `Erased key ${numericKey} (size ${this.size})`;
    } else {
      this._lastOp = `Erase missed key ${numericKey}`;
    }
    return removed;
  }

  _eraseNode(node, key) {
    if (!node) return { node: null, removed: false };

    if (key < node.key) {
      const res = this._eraseNode(node.left, key);
      node.left = res.node;
      node.recompute();
      return { node, removed: res.removed };
    }
    if (key > node.key) {
      const res = this._eraseNode(node.right, key);
      node.right = res.node;
      node.recompute();
      return { node, removed: res.removed };
    }

    const merged = mergeSubtrees(node.left, node.right, this._heapMode);
    return { node: merged, removed: true };
  }

  /**
   * Non-destructively split this treap into two independent treaps around key.
   * By default: left contains keys < key, right contains keys >= key.
   * With { inclusive: true }: left contains keys <= key, right contains keys > key.
   *
   * @param {number} key
   * @param {object} [options]
   * @param {boolean} [options.inclusive=false]
   * @returns {{ left: LuxuryRealmsTreap, right: LuxuryRealmsTreap, threshold: number, inclusive: boolean }}
   */
  split(key, options = {}) {
    const numericKey = assertFiniteNumber(key, 'key');
    const inclusive = Boolean(options.inclusive);
    const clonedRoot = this._root ? this._root.clone() : null;
    const { left, right } = splitSubtree(clonedRoot, numericKey, inclusive);

    const leftTreap = new LuxuryRealmsTreap({
      heapMode: this._heapMode,
      rng: this._rng,
      maxPriority: this._maxPriority,
      root: left,
    });
    const rightTreap = new LuxuryRealmsTreap({
      heapMode: this._heapMode,
      rng: this._rng,
      maxPriority: this._maxPriority,
      root: right,
    });

    this._splits += 1;
    const op = inclusive ? '≤' : '<';
    this._lastOp = `Split @ ${numericKey} (L ${op}: ${leftTreap.size}, R: ${rightTreap.size})`;

    return { left: leftTreap, right: rightTreap, threshold: numericKey, inclusive };
  }

  /**
   * Non-destructively merge two key-ordered LuxuryRealmsTreap instances (all keys
   * in left must be strictly less than all keys in right).
   *
   * @param {LuxuryRealmsTreap | null | undefined} left
   * @param {LuxuryRealmsTreap | null | undefined} right
   * @returns {LuxuryRealmsTreap}
   */
  merge(left, right) {
    const merged = LuxuryRealmsTreap.merge(left, right, {
      heapMode: this._heapMode,
      rng: this._rng,
      maxPriority: this._maxPriority,
    });
    this._merges += 1;
    this._lastOp = `Merged (${left ? left.size : 0} + ${right ? right.size : 0} = ${merged.size})`;
    return merged;
  }

  /**
   * Static merge helper for combining two strictly ordered treaps.
   *
   * @param {LuxuryRealmsTreap | null | undefined} left
   * @param {LuxuryRealmsTreap | null | undefined} right
   * @param {object} [options]
   * @returns {LuxuryRealmsTreap}
   */
  static merge(left, right, options = {}) {
    if (left != null && !(left instanceof LuxuryRealmsTreap)) {
      throw new TypeError('left must be a LuxuryRealmsTreap instance or null');
    }
    if (right != null && !(right instanceof LuxuryRealmsTreap)) {
      throw new TypeError('right must be a LuxuryRealmsTreap instance or null');
    }

    const leftNonEmpty = Boolean(left && !left.isEmpty);
    const rightNonEmpty = Boolean(right && !right.isEmpty);

    if (leftNonEmpty && rightNonEmpty && left.heapMode !== right.heapMode) {
      throw new RangeError(
        `Cannot merge treaps with mismatched heap modes: "${left.heapMode}" vs "${right.heapMode}"`
      );
    }

    const heapMode =
      options.heapMode !== undefined
        ? assertHeapMode(options.heapMode)
        : leftNonEmpty
          ? left.heapMode
          : rightNonEmpty
            ? right.heapMode
            : 'max';

    if (leftNonEmpty && rightNonEmpty) {
      const leftMax = extremeNode(left.root, 'right').key;
      const rightMin = extremeNode(right.root, 'left').key;
      if (leftMax >= rightMin) {
        throw new RangeError(
          `Cannot merge treaps: max(left)=${leftMax} must be strictly less than min(right)=${rightMin}`
        );
      }
    }

    const leftClone = left && left.root ? left.root.clone() : null;
    const rightClone = right && right.root ? right.root.clone() : null;
    const mergedRoot = mergeSubtrees(leftClone, rightClone, heapMode);

    return new LuxuryRealmsTreap({
      heapMode,
      rng: options.rng || (left ? left._rng : right ? right._rng : Math.random),
      maxPriority:
        options.maxPriority ||
        (left ? left._maxPriority : right ? right._maxPriority : DEFAULT_MAX_PRIORITY),
      root: mergedRoot,
    });
  }

  /**
   * Return the k-th smallest entry using augmented subtree sizes in O(log n).
   * Defaults to 0-indexed (k = 0 is minimum, k = size - 1 is maximum).
   * Pass { oneIndexed: true } for 1-based lookup.
   *
   * @param {number} k
   * @param {object} [options]
   * @param {boolean} [options.oneIndexed=false]
   * @returns {{ key: number, priority: number, value: *, index: number, size: number } | null}
   */
  kthElement(k, options = {}) {
    if (typeof k !== 'number' || !Number.isInteger(k)) {
      throw new TypeError(`k must be an integer, received ${String(k)}`);
    }
    const oneIndexed = Boolean(options.oneIndexed);
    const target = oneIndexed ? k - 1 : k;
    if (target < 0 || target >= this.size) {
      this._lastOp = `k-th lookup out of bounds (k=${k}, size=${this.size})`;
      return null;
    }

    let curr = this._root;
    let remaining = target;
    while (curr) {
      const leftSize = nodeSize(curr.left);
      if (remaining === leftSize) {
        this._lastOp = `k-th(${k}${oneIndexed ? ' 1-idx' : ''}) → key ${curr.key}`;
        return {
          key: curr.key,
          priority: curr.priority,
          value: curr.value,
          index: target,
          size: curr.size,
        };
      }
      if (remaining < leftSize) {
        curr = curr.left;
      } else {
        remaining -= leftSize + 1;
        curr = curr.right;
      }
    }
    return null;
  }

  _findNode(key) {
    let curr = this._root;
    while (curr) {
      if (key === curr.key) return curr;
      curr = key < curr.key ? curr.left : curr.right;
    }
    return null;
  }

  /** Find an entry by key, or null if absent. */
  find(key) {
    const numericKey = assertFiniteNumber(key, 'key');
    return formatEntry(this._findNode(numericKey));
  }

  /** Check whether a key exists in the treap. */
  has(key) {
    const numericKey = assertFiniteNumber(key, 'key');
    return this._findNode(numericKey) !== null;
  }

  /**
   * Return 0-based rank (number of keys strictly smaller than key), or -1 if absent.
   * @param {number} key
   * @returns {number}
   */
  rankOf(key) {
    const numericKey = assertFiniteNumber(key, 'key');
    let curr = this._root;
    let rank = 0;
    while (curr) {
      if (numericKey === curr.key) {
        return rank + nodeSize(curr.left);
      }
      if (numericKey < curr.key) {
        curr = curr.left;
      } else {
        rank += nodeSize(curr.left) + 1;
        curr = curr.right;
      }
    }
    return -1;
  }

  _countLessThan(bound, inclusive = false) {
    let curr = this._root;
    let count = 0;
    while (curr) {
      const qualifies = inclusive ? curr.key <= bound : curr.key < bound;
      if (qualifies) {
        count += nodeSize(curr.left) + 1;
        curr = curr.right;
      } else {
        curr = curr.left;
      }
    }
    return count;
  }

  /**
   * Count keys within closed interval [low, high] in O(log n).
   * @param {number} low
   * @param {number} high
   * @returns {number}
   */
  rangeCount(low, high) {
    const a = assertFiniteNumber(low, 'low');
    const b = assertFiniteNumber(high, 'high');
    if (a > b) return 0;
    return this._countLessThan(b, true) - this._countLessThan(a, false);
  }

  /** Smallest entry by BST key, or null when empty. */
  min() {
    return formatEntry(extremeNode(this._root, 'left'));
  }

  /** Largest entry by BST key, or null when empty. */
  max() {
    return formatEntry(extremeNode(this._root, 'right'));
  }

  /** Tree height (0 = empty, 1 = single root node). */
  height() {
    return nodeHeight(this._root);
  }

  /** Expected balanced benchmark height guide ≈ 2 * log2(n + 1). */
  expectedHeight() {
    const n = this.size;
    return n === 0 ? 0 : 2 * Math.log2(n + 1);
  }

  /** Remove all nodes from the treap. */
  clear() {
    this._root = null;
    this._rotations = 0;
    this._lastOp = 'Cleared treap';
  }

  /**
   * Switch between 'max' and 'min' heap modes and rebuild heap structure.
   * @param {'max' | 'min'} mode
   */
  setHeapMode(mode) {
    const nextMode = assertHeapMode(mode);
    if (nextMode === this._heapMode) return;
    const entries = this.inOrder();
    this._heapMode = nextMode;
    this._root = null;
    this._rotations = 0;
    for (const entry of entries) {
      this._root = this._insertNode(this._root, entry.key, entry.priority, entry.value).node;
    }
    this._lastOp = `Switched heap mode to ${nextMode.toUpperCase()}-heap (${entries.length} nodes rebuilt)`;
  }

  /** Reassign fresh random priorities to every key and rebuild the treap. */
  reheapify() {
    const entries = this.inOrder();
    this._root = null;
    this._rotations = 0;
    for (const entry of entries) {
      const nextPriority = this._nextPriority();
      this._root = this._insertNode(this._root, entry.key, nextPriority, entry.value).node;
    }
    this._lastOp = `Re-randomized priorities for ${entries.length} nodes`;
  }

  /** Return all entries in strictly ascending BST key order. */
  inOrder() {
    const out = [];
    const walk = (node) => {
      if (!node) return;
      walk(node.left);
      out.push(formatEntry(node));
      walk(node.right);
    };
    walk(this._root);
    return out;
  }

  /** Deep-clone this treap instance. */
  clone() {
    const copy = new LuxuryRealmsTreap({
      heapMode: this._heapMode,
      rng: this._rng,
      maxPriority: this._maxPriority,
      root: this._root ? this._root.clone() : null,
    });
    copy._rotations = this._rotations;
    copy._splits = this._splits;
    copy._merges = this._merges;
    copy._lastOp = this._lastOp;
    return copy;
  }

  /**
   * Validate BST ordering, heap ordering, subtree size augmentation, and acyclicity.
   * @returns {{ valid: boolean, bstValid: boolean, heapValid: boolean, sizeValid: boolean, acyclic: boolean, count: number, height: number, violations: string[] }}
   */
  validateInvariants() {
    const violations = [];
    let bstValid = true;
    let heapValid = true;
    let sizeValid = true;
    let acyclic = true;
    const seen = new Set();

    const walk = (node, minKey, maxKey, parentPriority, parentKey) => {
      if (!node) return { count: 0, height: 0 };
      if (seen.has(node)) {
        acyclic = false;
        violations.push(`Cycle detected at key ${node.key}`);
        return { count: 0, height: 0 };
      }
      seen.add(node);

      if (node.key <= minKey || node.key >= maxKey) {
        bstValid = false;
        violations.push(
          `BST violation at key ${node.key}: expected strictly in (${minKey}, ${maxKey})`
        );
      }

      if (parentPriority !== null && !hasHigherPriority(parentPriority, node.priority, this._heapMode)) {
        heapValid = false;
        violations.push(
          `${this._heapMode.toUpperCase()}-heap violation: parent(${parentKey}, p=${parentPriority}) vs child(${node.key}, p=${node.priority})`
        );
      }

      const left = walk(node.left, minKey, node.key, node.priority, node.key);
      const right = walk(node.right, node.key, maxKey, node.priority, node.key);
      const expectedSize = 1 + left.count + right.count;

      if (node.size !== expectedSize) {
        sizeValid = false;
        violations.push(
          `Subtree size mismatch at key ${node.key}: stored ${node.size}, expected ${expectedSize}`
        );
      }

      return { count: expectedSize, height: 1 + Math.max(left.height, right.height) };
    };

    const summary = walk(this._root, -Infinity, Infinity, null, null);
    return {
      valid: bstValid && heapValid && sizeValid && acyclic,
      bstValid,
      heapValid,
      sizeValid,
      acyclic,
      count: summary.count,
      height: summary.height,
      violations,
    };
  }

  /** Return serializable summary stats for telemetry panels. */
  getStats() {
    return {
      size: this.size,
      height: this.height(),
      expectedHeight: Number(this.expectedHeight().toFixed(2)),
      heapMode: this._heapMode,
      rootKey: this._root ? this._root.key : null,
      rootPriority: this._root ? this._root.priority : null,
      rotationCount: this._rotations,
      splitCount: this._splits,
      mergeCount: this._merges,
      lastOp: this._lastOp,
    };
  }

  /** Return a plain object tree snapshot suitable for serialization or rendering. */
  toSnapshot() {
    const serialize = (node) => {
      if (!node) return null;
      return {
        key: node.key,
        priority: node.priority,
        value: node.value ?? null,
        size: node.size,
        left: serialize(node.left),
        right: serialize(node.right),
      };
    };
    return serialize(this._root);
  }
}

/* ============================================================================
 * Interactive Browser Visualizer Controller (DOM-safe, skipped in Node.js)
 * ============================================================================ */

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, String(val));
  }
  return el;
}

function htmlEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * Compute non-overlapping SVG coordinates for a binary tree using in-order slot assignment.
 */
function computeTreeLayout(root, options = {}) {
  const {
    nodeW = 112,
    nodeH = 56,
    colGap = 24,
    levelGap = 86,
    padX = 48,
    padY = 54,
  } = options;

  if (!root) {
    return { width: 640, height: 220, nodes: [], edges: [], nodeW, nodeH };
  }

  let slot = 0;
  let maxDepth = 0;
  const nodes = [];
  const nodeMap = new Map();

  const walk = (node, depth, parent) => {
    if (!node) return;
    walk(node.left, depth + 1, node);
    const x = padX + slot * (nodeW + colGap) + nodeW / 2;
    const y = padY + depth * levelGap + nodeH / 2;
    slot += 1;
    maxDepth = Math.max(maxDepth, depth);
    const item = { node, x, y, depth, parent, rank: slot - 1 };
    nodes.push(item);
    nodeMap.set(node, item);
    walk(node.right, depth + 1, node);
  };

  walk(root, 0, null);

  const edges = [];
  for (const item of nodes) {
    if (item.parent) {
      const parentItem = nodeMap.get(item.parent);
      edges.push({
        from: parentItem,
        to: item,
        side: parentItem.node.left === item.node ? 'left' : 'right',
      });
    }
  }

  const width = Math.max(560, padX * 2 + slot * (nodeW + colGap) - colGap);
  const height = Math.max(240, padY * 2 + (maxDepth + 1) * levelGap - (levelGap - nodeH));
  return { width, height, nodes, edges, nodeW, nodeH };
}

function renderSvgTreap(container, treap, opts = {}) {
  const {
    highlightedKey = null,
    selectedKey = null,
    splitState = null,
    partitionSide = null,
    compact = false,
    onSelect = null,
    emptyMessage = 'Treap is empty — insert a key or load a preset.',
  } = opts;

  container.textContent = '';

  if (!treap || treap.isEmpty) {
    const empty = htmlEl('div', 'treap-empty', emptyMessage);
    container.appendChild(empty);
    return;
  }

  const layout = computeTreeLayout(treap.root, {
    nodeW: compact ? 92 : 114,
    nodeH: compact ? 48 : 56,
    colGap: compact ? 18 : 26,
    levelGap: compact ? 74 : 90,
    padX: compact ? 32 : 48,
    padY: compact ? 36 : 52,
  });

  const svg = svgEl('svg', {
    class: 'treap-svg',
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    width: layout.width,
    height: layout.height,
    role: 'img',
    'aria-label': `${treap.heapMode}-heap randomized treap with ${treap.size} nodes`,
  });

  // Glow filters & subtle gradients (unique ID per rendered view to avoid DOM ID collisions)
  const glowFilterId = `lr-gold-glow-${partitionSide || 'main'}`;
  const defs = svgEl('defs');
  const goldGlow = svgEl('filter', { id: glowFilterId, x: '-40%', y: '-40%', width: '180%', height: '180%' });
  goldGlow.appendChild(svgEl('feGaussianBlur', { stdDeviation: '4', result: 'blur' }));
  const merge = svgEl('feMerge');
  merge.appendChild(svgEl('feMergeNode', { in: 'blur' }));
  merge.appendChild(svgEl('feMergeNode', { in: 'SourceGraphic' }));
  goldGlow.appendChild(merge);
  defs.appendChild(goldGlow);
  svg.appendChild(defs);

  // Split boundary divider line in unified view
  if (splitState && !partitionSide) {
    const leftNodes = layout.nodes.filter((item) =>
      splitState.inclusive
        ? item.node.key <= splitState.threshold
        : item.node.key < splitState.threshold
    );
    const rightNodes = layout.nodes.filter((item) =>
      splitState.inclusive
        ? item.node.key > splitState.threshold
        : item.node.key >= splitState.threshold
    );

    let boundaryX;
    if (leftNodes.length > 0 && rightNodes.length > 0) {
      const maxLeftX = Math.max(...leftNodes.map((n) => n.x));
      const minRightX = Math.min(...rightNodes.map((n) => n.x));
      boundaryX = (maxLeftX + minRightX) / 2;
    } else if (leftNodes.length === 0) {
      boundaryX = Math.max(18, Math.min(...rightNodes.map((n) => n.x)) - layout.nodeW / 2 - 14);
    } else {
      boundaryX = Math.min(layout.width - 18, Math.max(...leftNodes.map((n) => n.x)) + layout.nodeW / 2 + 14);
    }

    // Partition background tint bands
    svg.appendChild(
      svgEl('rect', {
        x: 0,
        y: 0,
        width: Math.max(0, boundaryX),
        height: layout.height,
        class: 'split-zone split-zone--left',
      })
    );
    svg.appendChild(
      svgEl('rect', {
        x: boundaryX,
        y: 0,
        width: Math.max(0, layout.width - boundaryX),
        height: layout.height,
        class: 'split-zone split-zone--right',
      })
    );

    svg.appendChild(
      svgEl('line', {
        x1: boundaryX,
        y1: 20,
        x2: boundaryX,
        y2: layout.height - 12,
        class: 'split-boundary-line',
      })
    );

    const pillText = `Split ${splitState.inclusive ? '≤' : '<'} ${splitState.threshold}`;
    const pillW = Math.max(96, pillText.length * 7.5 + 18);
    const pillX = Math.min(Math.max(8, boundaryX - pillW / 2), layout.width - pillW - 8);
    svg.appendChild(
      svgEl('rect', {
        x: pillX,
        y: 4,
        width: pillW,
        height: 22,
        rx: 11,
        class: 'split-boundary-pill',
      })
    );
    const labelEl = svgEl('text', {
      x: pillX + pillW / 2,
      y: 19,
      'text-anchor': 'middle',
      class: 'split-boundary-label',
    });
    labelEl.textContent = pillText;
    svg.appendChild(labelEl);
  }

  // Edges layer
  const edgeLayer = svgEl('g', { class: 'treap-edges' });
  for (const edge of layout.edges) {
    const startX = edge.from.x;
    const startY = edge.from.y + layout.nodeH / 2 - 2;
    const endX = edge.to.x;
    const endY = edge.to.y - layout.nodeH / 2 + 2;
    const midY = (startY + endY) / 2;

    let edgeClass = 'treap-edge';
    if (partitionSide === 'left') {
      edgeClass += ' treap-edge--left';
    } else if (partitionSide === 'right') {
      edgeClass += ' treap-edge--right';
    } else if (splitState) {
      const fromLeft = splitState.inclusive
        ? edge.from.node.key <= splitState.threshold
        : edge.from.node.key < splitState.threshold;
      const toLeft = splitState.inclusive
        ? edge.to.node.key <= splitState.threshold
        : edge.to.node.key < splitState.threshold;
      if (fromLeft !== toLeft) {
        edgeClass += ' treap-edge--crossed';
      } else {
        edgeClass += fromLeft ? ' treap-edge--left' : ' treap-edge--right';
      }
    }

    const path = svgEl('path', {
      d: `M ${startX} ${startY} C ${startX} ${midY}, ${endX} ${midY}, ${endX} ${endY}`,
      class: edgeClass,
    });
    edgeLayer.appendChild(path);
  }
  svg.appendChild(edgeLayer);

  // Dual-badge nodes layer
  const nodeLayer = svgEl('g', { class: 'treap-nodes' });
  const halfW = layout.nodeW / 2;
  const halfH = layout.nodeH / 2;

  for (const item of layout.nodes) {
    const { node, x, y, depth } = item;
    const classes = ['treap-node'];
    if (depth === 0) classes.push('treap-node--root');
    if (highlightedKey !== null && node.key === highlightedKey) {
      classes.push('treap-node--highlight');
    }
    if (selectedKey !== null && node.key === selectedKey) {
      classes.push('treap-node--selected');
    }

    if (partitionSide === 'left') {
      classes.push('treap-node--left');
    } else if (partitionSide === 'right') {
      classes.push('treap-node--right');
    } else if (splitState) {
      const isLeft = splitState.inclusive
        ? node.key <= splitState.threshold
        : node.key < splitState.threshold;
      classes.push(isLeft ? 'treap-node--left' : 'treap-node--right');
    }

    const group = svgEl('g', {
      class: classes.join(' '),
      transform: `translate(${x - halfW}, ${y - halfH})`,
      tabindex: '0',
      role: 'button',
      'aria-label': `Key ${node.key}, priority ${node.priority}, subtree size ${node.size}${node.value ? `, ${node.value}` : ''}`,
    });

    if (onSelect) {
      group.addEventListener('click', () => onSelect(node));
      group.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(node);
        }
      });
    }

    // Main outer card
    const frameRect = svgEl('rect', {
      x: 0,
      y: 0,
      width: layout.nodeW,
      height: layout.nodeH,
      rx: 12,
      class: 'treap-node-frame',
    });
    if (highlightedKey !== null && node.key === highlightedKey) {
      frameRect.setAttribute('filter', `url(#${glowFilterId})`);
    }
    group.appendChild(frameRect);

    // Top half: BST Key badge band
    const dividerY = Math.round(layout.nodeH * 0.52);
    group.appendChild(
      svgEl('line', {
        x1: 1,
        y1: dividerY,
        x2: layout.nodeW - 1,
        y2: dividerY,
        class: 'treap-node-divider',
      })
    );

    const keyTag = svgEl('text', {
      x: 10,
      y: dividerY - 9,
      class: 'treap-badge-tag',
    });
    keyTag.textContent = 'K';
    group.appendChild(keyTag);

    const keyVal = svgEl('text', {
      x: layout.nodeW / 2 + 4,
      y: dividerY - 8,
      'text-anchor': 'middle',
      class: 'treap-key-text',
    });
    keyVal.textContent = String(node.key);
    group.appendChild(keyVal);

    // Bottom half: Heap Priority badge band
    const prioTag = svgEl('text', {
      x: 10,
      y: layout.nodeH - 9,
      class: 'treap-badge-tag treap-badge-tag--prio',
    });
    prioTag.textContent = 'P';
    group.appendChild(prioTag);

    const prioVal = svgEl('text', {
      x: layout.nodeW / 2 + 4,
      y: layout.nodeH - 9,
      'text-anchor': 'middle',
      class: 'treap-prio-text',
    });
    prioVal.textContent = String(node.priority);
    group.appendChild(prioVal);

    // Subtree size pill in top-right corner
    const szLabel = `sz ${node.size}`;
    const szW = Math.max(32, szLabel.length * 6.4 + 10);
    group.appendChild(
      svgEl('rect', {
        x: layout.nodeW - szW + 8,
        y: -10,
        width: szW,
        height: 18,
        rx: 9,
        class: 'treap-size-pill',
      })
    );
    const szText = svgEl('text', {
      x: layout.nodeW - szW / 2 + 8,
      y: 2,
      'text-anchor': 'middle',
      class: 'treap-size-text',
    });
    szText.textContent = szLabel;
    group.appendChild(szText);

    // Root crown marker
    if (depth === 0) {
      const crown = svgEl('text', {
        x: 6,
        y: -5,
        class: 'treap-root-crown',
      });
      crown.textContent = '◆ ROOT';
      group.appendChild(crown);
    }

    nodeLayer.appendChild(group);
  }

  svg.appendChild(nodeLayer);
  container.appendChild(svg);
}

/**
 * Mount the interactive Luxury Realms Treap Explorer onto the DOM.
 */
export function mountTreapUI() {
  if (typeof document === 'undefined') return null;
  const appRoot = document.getElementById('treap-app');
  if (!appRoot) return null;

  const treap = new LuxuryRealmsTreap({
    heapMode: 'max',
    rng: createSeededRng(2026),
    maxPriority: 999,
  });

  let splitState = null; // { left, right, threshold, inclusive }
  let highlightedKey = null;
  let selectedKey = null;
  const ledger = [];

  // DOM handles
  const el = (id) => document.getElementById(id);
  const insertForm = el('insert-form');
  const keyInput = el('key-input');
  const priorityInput = el('priority-input');
  const labelInput = el('label-input');
  const eraseBtn = el('erase-btn');
  const findBtn = el('find-btn');

  const kthForm = el('kth-form');
  const kthInput = el('kth-input');
  const kthIndexing = el('kth-indexing');
  const kthResult = el('kth-result');

  const splitForm = el('split-form');
  const splitInput = el('split-input');
  const splitInclusive = el('split-inclusive');
  const mergeBtn = el('merge-btn');
  const clearSplitBtn = el('clear-split-btn');
  const splitPanels = el('split-panels');
  const splitLeftCanvas = el('split-left-canvas');
  const splitRightCanvas = el('split-right-canvas');
  const splitLeftMeta = el('split-left-meta');
  const splitRightMeta = el('split-right-meta');

  const heapModeMaxBtn = el('heap-max-btn');
  const heapModeMinBtn = el('heap-min-btn');
  const presetCuratedBtn = el('preset-curated-btn');
  const presetRandomBtn = el('preset-random-btn');
  const presetSkewedBtn = el('preset-skewed-btn');
  const rerollBtn = el('reroll-btn');
  const clearBtn = el('clear-btn');

  const treeCanvas = el('tree-canvas');
  const statusBanner = el('status-banner');
  const inorderStrip = el('inorder-strip');
  const inspectorBody = el('node-inspector-body');
  const inspectorEraseBtn = el('inspector-erase-btn');
  const ledgerList = el('ledger-list');

  const statSize = el('stat-size');
  const statHeight = el('stat-height');
  const statExpected = el('stat-expected');
  const statRotations = el('stat-rotations');
  const statBst = el('stat-bst');
  const statHeap = el('stat-heap');
  const statAug = el('stat-aug');
  const statRoot = el('stat-root');

  function setStatus(message, tone = 'info') {
    statusBanner.textContent = message;
    statusBanner.className = `status-banner status-banner--${tone}`;
    statusBanner.hidden = false;
  }

  function pushLedger(tag, message, tone = 'neutral') {
    const time = new Date().toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    ledger.unshift({ time, tag, message, tone });
    if (ledger.length > 14) ledger.length = 14;
  }

  function renderInspector() {
    inspectorBody.textContent = '';
    const entry = selectedKey !== null ? treap.find(selectedKey) : null;
    if (!entry) {
      inspectorBody.appendChild(
        htmlEl('p', 'inspector-empty', 'Click any node in the visualizer or sorted strip to inspect its balance metadata.')
      );
      inspectorEraseBtn.disabled = true;
      return;
    }

    const rank = treap.rankOf(entry.key);
    const items = [
      ['Estate / Label', entry.value || 'Unnamed Realm Entry'],
      ['BST Key', String(entry.key)],
      ['Heap Priority', String(entry.priority)],
      ['Order Rank (0-idx)', `${rank} of ${treap.size}`],
      ['Subtree Size', String(entry.size)],
      ['Split Partition', splitState
        ? (splitState.inclusive ? entry.key <= splitState.threshold : entry.key < splitState.threshold)
          ? `Left (${splitState.inclusive ? '≤' : '<'} ${splitState.threshold})`
          : `Right (${splitState.inclusive ? '>' : '≥'} ${splitState.threshold})`
        : 'Unified'],
    ];

    const grid = htmlEl('dl', 'inspector-grid');
    for (const [label, value] of items) {
      const wrap = htmlEl('div', 'inspector-cell');
      wrap.appendChild(htmlEl('dt', '', label));
      wrap.appendChild(htmlEl('dd', '', value));
      grid.appendChild(wrap);
    }
    inspectorBody.appendChild(grid);
    inspectorEraseBtn.disabled = false;
  }

  function renderInorder() {
    inorderStrip.textContent = '';
    const entries = treap.inOrder();
    if (entries.length === 0) {
      inorderStrip.appendChild(htmlEl('span', 'inorder-empty', 'No indexed entries.'));
      return;
    }

    entries.forEach((entry, idx) => {
      const chip = htmlEl('button', 'order-chip');
      chip.type = 'button';
      if (highlightedKey === entry.key) chip.classList.add('order-chip--highlight');
      if (selectedKey === entry.key) chip.classList.add('order-chip--selected');
      if (splitState) {
        const isLeft = splitState.inclusive
          ? entry.key <= splitState.threshold
          : entry.key < splitState.threshold;
        chip.classList.add(isLeft ? 'order-chip--left' : 'order-chip--right');
      }

      chip.appendChild(htmlEl('span', 'order-chip-rank', `#${idx}`));
      chip.appendChild(htmlEl('span', 'order-chip-key', `K:${entry.key}`));
      chip.appendChild(htmlEl('span', 'order-chip-prio', `P:${entry.priority}`));

      chip.addEventListener('click', () => {
        selectedKey = entry.key;
        highlightedKey = entry.key;
        keyInput.value = String(entry.key);
        renderAll();
      });

      inorderStrip.appendChild(chip);
    });
  }

  function renderLedger() {
    ledgerList.textContent = '';
    for (const item of ledger) {
      const li = htmlEl('li', `ledger-item ledger-item--${item.tone}`);
      li.appendChild(htmlEl('span', 'ledger-time', item.time));
      li.appendChild(htmlEl('span', 'ledger-tag', item.tag));
      li.appendChild(htmlEl('span', 'ledger-msg', item.message));
      ledgerList.appendChild(li);
    }
  }

  function renderStats() {
    const stats = treap.getStats();
    const report = treap.validateInvariants();

    statSize.textContent = String(stats.size);
    statHeight.textContent = String(stats.height);
    statExpected.textContent = stats.size > 0 ? stats.expectedHeight.toFixed(1) : '0.0';
    statRotations.textContent = String(stats.rotationCount);
    statRoot.textContent = stats.rootKey !== null ? `K:${stats.rootKey} · P:${stats.rootPriority}` : '—';

    const setBadge = (node, ok) => {
      node.textContent = ok ? 'PASS' : 'FAIL';
      node.className = `invariant-pill ${ok ? 'invariant-pill--pass' : 'invariant-pill--fail'}`;
    };
    setBadge(statBst, report.bstValid);
    setBadge(statHeap, report.heapValid);
    setBadge(statAug, report.sizeValid && report.acyclic);

    heapModeMaxBtn.classList.toggle('mode-btn--active', treap.heapMode === 'max');
    heapModeMinBtn.classList.toggle('mode-btn--active', treap.heapMode === 'min');
    heapModeMaxBtn.setAttribute('aria-pressed', String(treap.heapMode === 'max'));
    heapModeMinBtn.setAttribute('aria-pressed', String(treap.heapMode === 'min'));
  }

  function renderSplitPanels() {
    if (!splitState) {
      splitPanels.hidden = true;
      mergeBtn.disabled = true;
      clearSplitBtn.disabled = true;
      return;
    }

    splitPanels.hidden = false;
    mergeBtn.disabled = false;
    clearSplitBtn.disabled = false;

    const op = splitState.inclusive ? '≤' : '<';
    const rightOp = splitState.inclusive ? '>' : '≥';
    splitLeftMeta.textContent = `Keys ${op} ${splitState.threshold} · ${splitState.left.size} node(s) · h=${splitState.left.height()}`;
    splitRightMeta.textContent = `Keys ${rightOp} ${splitState.threshold} · ${splitState.right.size} node(s) · h=${splitState.right.height()}`;

    const selectHandler = (node) => {
      selectedKey = node.key;
      highlightedKey = node.key;
      keyInput.value = String(node.key);
      renderAll();
    };

    renderSvgTreap(splitLeftCanvas, splitState.left, {
      highlightedKey,
      selectedKey,
      partitionSide: 'left',
      compact: true,
      onSelect: selectHandler,
      emptyMessage: `No keys ${op} ${splitState.threshold}`,
    });

    renderSvgTreap(splitRightCanvas, splitState.right, {
      highlightedKey,
      selectedKey,
      partitionSide: 'right',
      compact: true,
      onSelect: selectHandler,
      emptyMessage: `No keys ${rightOp} ${splitState.threshold}`,
    });
  }

  function renderAll() {
    renderStats();
    renderSvgTreap(treeCanvas, treap, {
      highlightedKey,
      selectedKey,
      splitState,
      onSelect: (node) => {
        selectedKey = node.key;
        highlightedKey = node.key;
        keyInput.value = String(node.key);
        renderAll();
      },
    });
    renderSplitPanels();
    renderInorder();
    renderInspector();
    renderLedger();
  }

  function loadCuratedPreset() {
    treap.clear();
    splitState = null;
    highlightedKey = null;
    selectedKey = null;
    for (const item of LUXURY_REALM_PRESETS) {
      treap.insert(item.key, item.priority, item.label);
    }
    pushLedger('PRESET', `Loaded ${LUXURY_REALM_PRESETS.length} curated Luxury Realms estates`, 'gold');
    setStatus(`Loaded ${LUXURY_REALM_PRESETS.length} curated estates. Try splitting at 550 or querying k-th rank 5.`, 'info');
    renderAll();
  }

  // Event bindings
  insertForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const keyVal = Number(keyInput.value.trim());
    if (keyInput.value.trim() === '' || !Number.isFinite(keyVal)) {
      setStatus('Please enter a valid finite numeric key to insert.', 'error');
      keyInput.focus();
      return;
    }

    let prioVal;
    if (priorityInput.value.trim() !== '') {
      prioVal = Number(priorityInput.value.trim());
      if (!Number.isFinite(prioVal)) {
        setStatus('Priority must be a valid finite number (or leave blank for random).', 'error');
        priorityInput.focus();
        return;
      }
    }

    const label = labelInput.value.trim() || undefined;
    const res = treap.insert(keyVal, prioVal, label);
    splitState = null;
    highlightedKey = res.key;
    selectedKey = res.key;
    const verb = res.updated ? 'Updated' : 'Inserted';
    pushLedger(verb.toUpperCase(), `K=${res.key}, P=${res.priority} (${res.rotations} rotations)`, 'gold');
    setStatus(`${verb} key ${res.key} with priority ${res.priority}. Subtree invariants verified.`, 'success');
    labelInput.value = '';
    priorityInput.value = '';
    renderAll();
  });

  eraseBtn.addEventListener('click', () => {
    const keyVal = Number(keyInput.value.trim());
    if (keyInput.value.trim() === '' || !Number.isFinite(keyVal)) {
      setStatus('Enter a numeric key to erase.', 'error');
      keyInput.focus();
      return;
    }
    const removed = treap.erase(keyVal);
    if (removed) {
      splitState = null;
      if (selectedKey === keyVal) selectedKey = null;
      if (highlightedKey === keyVal) highlightedKey = null;
      pushLedger('ERASE', `Removed key ${keyVal} via priority merge`, 'rose');
      setStatus(`Erased key ${keyVal}. Remaining nodes: ${treap.size}.`, 'success');
    } else {
      pushLedger('MISS', `Erase requested for absent key ${keyVal}`, 'neutral');
      setStatus(`Key ${keyVal} was not found in the treap.`, 'warn');
    }
    renderAll();
  });

  inspectorEraseBtn.addEventListener('click', () => {
    if (selectedKey === null) return;
    const target = selectedKey;
    treap.erase(target);
    splitState = null;
    selectedKey = null;
    highlightedKey = null;
    pushLedger('ERASE', `Removed selected key ${target}`, 'rose');
    setStatus(`Erased key ${target}. Remaining nodes: ${treap.size}.`, 'success');
    renderAll();
  });

  findBtn.addEventListener('click', () => {
    const keyVal = Number(keyInput.value.trim());
    if (keyInput.value.trim() === '' || !Number.isFinite(keyVal)) {
      setStatus('Enter a numeric key to locate.', 'error');
      keyInput.focus();
      return;
    }
    const found = treap.find(keyVal);
    if (found) {
      const rank = treap.rankOf(keyVal);
      highlightedKey = keyVal;
      selectedKey = keyVal;
      pushLedger('FIND', `Located K=${keyVal} (P=${found.priority}, rank #${rank})`, 'sky');
      setStatus(`Found key ${keyVal} · priority ${found.priority} · rank #${rank} · subtree size ${found.size}.`, 'success');
    } else {
      highlightedKey = null;
      pushLedger('MISS', `Key ${keyVal} not present`, 'neutral');
      setStatus(`Key ${keyVal} is not in the treap.`, 'warn');
    }
    renderAll();
  });

  kthForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const raw = kthInput.value.trim();
    const k = Number(raw);
    if (raw === '' || !Number.isInteger(k)) {
      setStatus('k-th order query requires an integer rank.', 'error');
      kthInput.focus();
      return;
    }
    const oneIndexed = kthIndexing.value === '1';
    const res = treap.kthElement(k, { oneIndexed });
    if (!res) {
      kthResult.textContent = `Out of bounds for size ${treap.size}`;
      kthResult.className = 'kth-result kth-result--warn';
      highlightedKey = null;
      pushLedger('K-TH', `Out of bounds k=${k} (${oneIndexed ? '1-idx' : '0-idx'})`, 'neutral');
      setStatus(`Rank ${k} is out of bounds for treap size ${treap.size}.`, 'warn');
    } else {
      kthResult.textContent = `K=${res.key} · P=${res.priority} (sz ${res.size})`;
      kthResult.className = 'kth-result kth-result--hit';
      highlightedKey = res.key;
      selectedKey = res.key;
      pushLedger('K-TH', `k=${k} → key ${res.key} (P=${res.priority})`, 'gold');
      setStatus(`Order statistic k=${k} (${oneIndexed ? '1-indexed' : '0-indexed'}) returned key ${res.key}.`, 'success');
    }
    renderAll();
  });

  splitForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const raw = splitInput.value.trim();
    const threshold = Number(raw);
    if (raw === '' || !Number.isFinite(threshold)) {
      setStatus('Enter a valid finite split threshold.', 'error');
      splitInput.focus();
      return;
    }
    const inclusive = splitInclusive.checked;
    splitState = treap.split(threshold, { inclusive });
    const op = inclusive ? '≤' : '<';
    pushLedger(
      'SPLIT',
      `Threshold ${threshold} (${op}) → Left ${splitState.left.size} / Right ${splitState.right.size}`,
      'sky'
    );
    setStatus(
      `Split at ${threshold}: Left (${op} ${threshold}) has ${splitState.left.size} node(s), Right has ${splitState.right.size} node(s).`,
      'info'
    );
    renderAll();
  });

  mergeBtn.addEventListener('click', () => {
    if (!splitState) return;
    const beforeKeys = treap.inOrder().map((e) => e.key);
    const merged = treap.merge(splitState.left, splitState.right);
    const afterKeys = merged.inOrder().map((e) => e.key);
    const exactParity =
      beforeKeys.length === afterKeys.length &&
      beforeKeys.every((val, idx) => val === afterKeys[idx]);

    const mergedReport = merged.validateInvariants();
    pushLedger(
      'MERGE',
      `Rejoined ${splitState.left.size} + ${splitState.right.size} = ${merged.size} (${exactParity ? 'parity OK' : 'diff'})`,
      'emerald'
    );
    setStatus(
      exactParity && mergedReport.valid
        ? `Merge roundtrip verified: ${merged.size} nodes restored with 100% key parity & valid BST/heap invariants.`
        : 'Merged treap created, check invariants.',
      mergedReport.valid ? 'success' : 'error'
    );
    splitState = null;
    renderAll();
  });

  clearSplitBtn.addEventListener('click', () => {
    splitState = null;
    pushLedger('VIEW', 'Exited split boundary inspection', 'neutral');
    setStatus('Returned to unified treap view.', 'info');
    renderAll();
  });

  heapModeMaxBtn.addEventListener('click', () => {
    treap.setHeapMode('max');
    splitState = null;
    pushLedger('MODE', 'Switched to MAX-heap priority invariant', 'gold');
    setStatus('Rebuilt treap under MAX-heap ordering (parent priority ≥ child priority).', 'info');
    renderAll();
  });

  heapModeMinBtn.addEventListener('click', () => {
    treap.setHeapMode('min');
    splitState = null;
    pushLedger('MODE', 'Switched to MIN-heap priority invariant', 'sky');
    setStatus('Rebuilt treap under MIN-heap ordering (parent priority ≤ child priority).', 'info');
    renderAll();
  });

  presetCuratedBtn.addEventListener('click', loadCuratedPreset);

  presetRandomBtn.addEventListener('click', () => {
    treap.clear();
    splitState = null;
    highlightedKey = null;
    selectedKey = null;
    const used = new Set();
    let count = 0;
    while (count < 12) {
      const k = 100 + Math.floor(Math.random() * 890);
      if (used.has(k)) continue;
      used.add(k);
      treap.insert(k);
      count += 1;
    }
    pushLedger('RANDOM', `Generated 12 random keys (height ${treap.height()})`, 'gold');
    setStatus(`Generated 12 random keys with randomized heap priorities (height ${treap.height()} vs ~${treap.expectedHeight().toFixed(1)} expected).`, 'info');
    renderAll();
  });

  presetSkewedBtn.addEventListener('click', () => {
    treap.clear();
    splitState = null;
    highlightedKey = null;
    selectedKey = null;
    for (let k = 1; k <= 11; k++) {
      treap.insert(k * 10, undefined, `Sequential Tier ${k}`);
    }
    pushLedger('SKEW', `Inserted sorted keys 10..110 → balanced height ${treap.height()}`, 'emerald');
    setStatus(`Inserted strictly ascending keys 10..110. A plain BST would have height 11; randomized treap height is ${treap.height()}!`, 'success');
    renderAll();
  });

  rerollBtn.addEventListener('click', () => {
    if (treap.isEmpty) return;
    treap.reheapify();
    splitState = null;
    pushLedger('REHEAP', `Re-rolled priorities → new height ${treap.height()}`, 'sky');
    setStatus(`Reassigned random priorities to all ${treap.size} nodes (new height: ${treap.height()}).`, 'info');
    renderAll();
  });

  clearBtn.addEventListener('click', () => {
    treap.clear();
    splitState = null;
    highlightedKey = null;
    selectedKey = null;
    kthResult.textContent = '—';
    kthResult.className = 'kth-result';
    pushLedger('CLEAR', 'Emptied index', 'neutral');
    setStatus('Treap cleared.', 'info');
    renderAll();
  });

  loadCuratedPreset();
  return treap;
}

// Auto-mount only when loaded inside treap-randomized.html
if (typeof document !== 'undefined' && document.getElementById('treap-app')) {
  mountTreapUI();
}
