/**
 * Crypto Exchange Pro — Randomized Treap (BST + Min/Max-Heap) Balanced Index
 *
 * Implements an in-memory randomized treap supporting expected O(log n)
 * split, merge, insert, erase, rank, lookup, and k-th order statistic queries,
 * plus structural invariant validation and a browser visualizer controller.
 *
 * Zero external dependencies. Safe for both Node.js (ESM) and browser usage.
 */

const DEFAULT_MAX_PRIORITY = 1_000_000;

/**
 * Create a deterministic Mulberry32 PRNG for reproducible tests or demos.
 * @param {number} seed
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
 * Assert that a numeric value is finite.
 * @param {number} value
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
 * Internal treap node carrying BST key, heap priority, subtree size, and optional metadata.
 */
export class TreapNode {
  /**
   * @param {number} key
   * @param {number} priority
   * @param {*} [value]
   * @param {TreapNode | null} [left]
   * @param {TreapNode | null} [right]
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

  /** Recompute augmented subtree size from direct children. */
  recompute() {
    const leftSize = this.left ? this.left.size : 0;
    const rightSize = this.right ? this.right.size : 0;
    this.size = 1 + leftSize + rightSize;
    return this.size;
  }

  /**
   * Deep-clone this subtree so non-destructive splits and merges never alias nodes.
   * @returns {TreapNode}
   */
  clone() {
    const leftClone = this.left ? this.left.clone() : null;
    const rightClone = this.right ? this.right.clone() : null;
    return new TreapNode(this.key, this.priority, this.value, leftClone, rightClone);
  }
}

/**
 * Compute node count of a subtree.
 * @param {TreapNode | null} node
 * @returns {number}
 */
function nodeSize(node) {
  return node ? node.size : 0;
}

/**
 * Compute height of a subtree (empty = 0, leaf = 1).
 * @param {TreapNode | null} node
 * @returns {number}
 */
function nodeHeight(node) {
  if (!node) return 0;
  return 1 + Math.max(nodeHeight(node.left), nodeHeight(node.right));
}

/**
 * Find minimum node in a subtree.
 * @param {TreapNode | null} node
 * @returns {TreapNode | null}
 */
function minNode(node) {
  let curr = node;
  while (curr && curr.left) curr = curr.left;
  return curr;
}

/**
 * Find maximum node in a subtree.
 * @param {TreapNode | null} node
 * @returns {TreapNode | null}
 */
function maxNode(node) {
  let curr = node;
  while (curr && curr.right) curr = curr.right;
  return curr;
}

/**
 * Unwrap a TreapNode root from either a CryptoExchangeProTreap instance or a raw node.
 * @param {CryptoExchangeProTreap | TreapNode | null | undefined} input
 * @returns {TreapNode | null}
 */
function unwrapRoot(input) {
  if (!input) return null;
  if (input instanceof CryptoExchangeProTreap) return input.root;
  if (input instanceof TreapNode) return input;
  throw new TypeError('Expected a CryptoExchangeProTreap instance, TreapNode, or null');
}

/**
 * Format a clean immutable node snapshot.
 * @param {TreapNode} node
 * @param {number} [rank]
 */
function toEntry(node, rank = undefined) {
  const entry = {
    key: node.key,
    priority: node.priority,
    size: node.size,
  };
  if (node.value !== undefined) entry.value = node.value;
  if (rank !== undefined) entry.rank = rank;
  return entry;
}

/**
 * Randomized Treap (BST + Min/Max-Heap) balanced index for Crypto Exchange Pro.
 *
 * - BST invariant: for every node, all keys in `left` < `node.key` < all keys in `right`.
 * - Heap invariant:
 *   - `heapMode === 'max'` (default): `parent.priority >= child.priority`
 *   - `heapMode === 'min'`: `parent.priority <= child.priority`
 * - Order-statistic invariant: `node.size === 1 + size(node.left) + size(node.right)`.
 */
export class CryptoExchangeProTreap {
  /**
   * @param {object} [options]
   * @param {'max' | 'min'} [options.heapMode='max'] Heap priority orientation.
   * @param {() => number} [options.rng=Math.random] Random source returning values in [0, 1).
   * @param {number} [options.maxPriority=1_000_000] Upper bound for generated integer priorities.
   */
  constructor(options = {}) {
    const {
      heapMode = 'max',
      rng = Math.random,
      maxPriority = DEFAULT_MAX_PRIORITY,
    } = options;

    if (heapMode !== 'max' && heapMode !== 'min') {
      throw new RangeError(`heapMode must be 'max' or 'min', received ${String(heapMode)}`);
    }
    if (typeof rng !== 'function') {
      throw new TypeError('rng must be a function returning a number in [0, 1)');
    }

    /** @type {TreapNode | null} */
    this.root = null;
    /** @type {'max' | 'min'} */
    this.heapMode = heapMode;
    this.rng = rng;
    this.maxPriority = Math.max(10, Math.floor(maxPriority));
    this.stats = {
      operations: 0,
      lastOp: 'init',
      lastVisited: 0,
      lastDurationUs: 0,
    };
  }

  /** Number of keys stored in the treap. */
  get size() {
    return nodeSize(this.root);
  }

  /** Whether the treap contains zero keys. */
  get isEmpty() {
    return this.root === null;
  }

  /**
   * Determine whether candidate priority `a` should sit above `b` according to `heapMode`.
   * @param {number} a
   * @param {number} b
   * @returns {boolean}
   */
  _higherPriority(a, b) {
    return this.heapMode === 'max' ? a >= b : a <= b;
  }

  /**
   * Generate a random integer priority in `[1, this.maxPriority]`.
   * @returns {number}
   */
  _generatePriority() {
    const r = Math.min(Math.max(Number(this.rng()), 0), 0.999999999);
    return Math.floor(r * this.maxPriority) + 1;
  }

  /**
   * Return the height of the treap (0 when empty, 1 for a single node).
   * @returns {number}
   */
  height() {
    return nodeHeight(this.root);
  }

  /**
   * Expected height bound for a randomized treap of current size (~2 * log2(n + 1)).
   * @returns {number}
   */
  expectedHeight() {
    const n = this.size;
    if (n === 0) return 0;
    return Number((2 * Math.log2(n + 1)).toFixed(2));
  }

  /** Remove all keys from the treap. */
  clear() {
    this.root = null;
    this.stats.operations += 1;
    this.stats.lastOp = 'clear';
    this.stats.lastVisited = 0;
    this.stats.lastDurationUs = 0;
  }

  /**
   * Create a new treap sharing this instance's heap configuration.
   * @param {TreapNode | null} rootNode
   * @returns {CryptoExchangeProTreap}
   */
  _spawn(rootNode) {
    const treap = new CryptoExchangeProTreap({
      heapMode: this.heapMode,
      rng: this.rng,
      maxPriority: this.maxPriority,
    });
    treap.root = rootNode;
    return treap;
  }

  /**
   * Internal recursive split: partitions `node` into `[left, right]`
   * where `left` contains keys `< key` and `right` contains keys `>= key`.
   * @param {TreapNode | null} node
   * @param {number} key
   * @param {{ visited: number }} [counter]
   * @returns {[TreapNode | null, TreapNode | null]}
   */
  _splitNode(node, key, counter = { visited: 0 }) {
    if (!node) return [null, null];
    counter.visited += 1;

    if (node.key < key) {
      const [rightLeft, rightRight] = this._splitNode(node.right, key, counter);
      node.right = rightLeft;
      node.recompute();
      return [node, rightRight];
    }

    const [leftLeft, leftRight] = this._splitNode(node.left, key, counter);
    node.left = leftRight;
    node.recompute();
    return [leftLeft, node];
  }

  /**
   * Internal recursive merge: assumes all keys in `left` < all keys in `right`.
   * @param {TreapNode | null} left
   * @param {TreapNode | null} right
   * @param {{ visited: number }} [counter]
   * @returns {TreapNode | null}
   */
  _mergeNodes(left, right, counter = { visited: 0 }) {
    if (!left) return right;
    if (!right) return left;
    counter.visited += 1;

    if (this._higherPriority(left.priority, right.priority)) {
      left.right = this._mergeNodes(left.right, right, counter);
      left.recompute();
      return left;
    }

    right.left = this._mergeNodes(left, right.left, counter);
    right.recompute();
    return right;
  }

  /**
   * Insert a key with optional explicit priority and metadata into the treap.
   * If `key` already exists:
   * - Updates metadata when `value` is provided.
   * - When `priority` is explicitly provided, repositions the node so heap invariants hold.
   *
   * @param {number} key Finite numeric BST key (e.g., price level).
   * @param {number | null} [priority] Finite numeric heap priority (auto-randomized when omitted/null).
   * @param {*} [value] Optional payload associated with the key.
   * @returns {{ key: number, priority: number, size: number, value?: *, updated: boolean, visited: number }}
   */
  insert(key, priority = undefined, value = undefined) {
    const start = performanceNow();
    const numericKey = assertFiniteNumber(key, 'key');
    const explicitPriority = priority !== undefined && priority !== null;
    const numericPriority = explicitPriority
      ? assertFiniteNumber(priority, 'priority')
      : this._generatePriority();

    const counter = { visited: 0 };
    const existing = this._findNode(this.root, numericKey, counter);
    let updated = false;

    if (existing) {
      updated = true;
      if (!explicitPriority) {
        if (value !== undefined) existing.value = value;
        this._recordStats('insert-update', counter.visited, performanceNow() - start);
        return { ...toEntry(existing), updated: true, visited: counter.visited };
      }
      const nextValue = value !== undefined ? value : existing.value;
      const withoutExisting = this._eraseExact(this.root, numericKey, counter);
      const [less, greater] = this._splitNode(withoutExisting, numericKey, counter);
      const newNode = new TreapNode(numericKey, numericPriority, nextValue);
      this.root = this._mergeNodes(this._mergeNodes(less, newNode, counter), greater, counter);
      this._recordStats('insert-reprioritize', counter.visited, performanceNow() - start);
      return { ...toEntry(newNode), updated: true, visited: counter.visited };
    }

    const [left, right] = this._splitNode(this.root, numericKey, counter);
    const node = new TreapNode(numericKey, numericPriority, value);
    this.root = this._mergeNodes(this._mergeNodes(left, node, counter), right, counter);
    this._recordStats('insert', counter.visited, performanceNow() - start);

    return { ...toEntry(node), updated, visited: counter.visited };
  }

  /**
   * Internal helper to remove an exact key from a subtree.
   * @param {TreapNode | null} node
   * @param {number} key
   * @param {{ visited: number }} counter
   * @returns {TreapNode | null}
   */
  _eraseExact(node, key, counter) {
    if (!node) return null;
    counter.visited += 1;

    if (node.key === key) {
      return this._mergeNodes(node.left, node.right, counter);
    }
    if (key < node.key) {
      node.left = this._eraseExact(node.left, key, counter);
    } else {
      node.right = this._eraseExact(node.right, key, counter);
    }
    node.recompute();
    return node;
  }

  /**
   * Remove a key from the treap in expected O(log n) time.
   * @param {number} key
   * @returns {boolean} True if the key existed and was removed, false otherwise.
   */
  erase(key) {
    const start = performanceNow();
    const numericKey = assertFiniteNumber(key, 'key');
    const beforeSize = this.size;
    const counter = { visited: 0 };

    if (!this._findNode(this.root, numericKey, counter)) {
      this._recordStats('erase-miss', counter.visited, performanceNow() - start);
      return false;
    }

    this.root = this._eraseExact(this.root, numericKey, counter);
    this._recordStats('erase', counter.visited, performanceNow() - start);
    return this.size === beforeSize - 1;
  }

  /**
   * Non-destructively split this treap at `key` into two independent balanced treaps:
   * - `left`: all keys strictly `< key`
   * - `right`: all keys `>= key`
   *
   * Because nodes are cloned, `this` remains intact so callers can compare or roundtrip.
   *
   * @param {number} key Split threshold key.
   * @returns {{ left: CryptoExchangeProTreap, right: CryptoExchangeProTreap, threshold: number, visited: number }}
   */
  split(key) {
    const start = performanceNow();
    const threshold = assertFiniteNumber(key, 'key');
    const counter = { visited: 0 };
    const clonedRoot = this.root ? this.root.clone() : null;
    const [leftRoot, rightRoot] = this._splitNode(clonedRoot, threshold, counter);

    this._recordStats('split', counter.visited, performanceNow() - start);
    return {
      left: this._spawn(leftRoot),
      right: this._spawn(rightRoot),
      threshold,
      visited: counter.visited,
    };
  }

  /**
   * Non-destructively merge two key-disjoint treaps (all keys in `left` < all keys in `right`).
   * Accepts either `CryptoExchangeProTreap` instances or raw `TreapNode | null` roots.
   *
   * @param {CryptoExchangeProTreap | TreapNode | null} left
   * @param {CryptoExchangeProTreap | TreapNode | null} right
   * @returns {CryptoExchangeProTreap}
   */
  merge(left, right) {
    const start = performanceNow();
    if (left instanceof CryptoExchangeProTreap && left.heapMode !== this.heapMode) {
      throw new RangeError(`Cannot merge '${left.heapMode}'-heap treap into '${this.heapMode}'-heap treap`);
    }
    if (right instanceof CryptoExchangeProTreap && right.heapMode !== this.heapMode) {
      throw new RangeError(`Cannot merge '${right.heapMode}'-heap treap into '${this.heapMode}'-heap treap`);
    }

    const leftRaw = unwrapRoot(left);
    const rightRaw = unwrapRoot(right);

    if (leftRaw && rightRaw) {
      const leftMax = maxNode(leftRaw);
      const rightMin = minNode(rightRaw);
      if (leftMax.key >= rightMin.key) {
        throw new RangeError(
          `Cannot merge overlapping treaps: max(left)=${leftMax.key} must be strictly less than min(right)=${rightMin.key}`
        );
      }
    }

    const counter = { visited: 0 };
    const leftClone = leftRaw ? leftRaw.clone() : null;
    const rightClone = rightRaw ? rightRaw.clone() : null;
    const mergedRoot = this._mergeNodes(leftClone, rightClone, counter);

    this._recordStats('merge', counter.visited, performanceNow() - start);
    return this._spawn(mergedRoot);
  }

  /**
   * Return the 0-indexed k-th smallest element in expected O(log n) time.
   * Returns `null` if `k` is out of range `[0, size - 1]` or not an integer.
   *
   * @param {number} k Zero-based order statistic index.
   * @returns {{ key: number, priority: number, size: number, rank: number, value?: * } | null}
   */
  kthElement(k) {
    const start = performanceNow();
    if (typeof k !== 'number' || !Number.isInteger(k) || k < 0 || k >= this.size) {
      this._recordStats('kth-miss', 0, performanceNow() - start);
      return null;
    }

    let curr = this.root;
    let remaining = k;
    let visited = 0;

    while (curr) {
      visited += 1;
      const leftCount = nodeSize(curr.left);
      if (remaining < leftCount) {
        curr = curr.left;
      } else if (remaining === leftCount) {
        this._recordStats('kth', visited, performanceNow() - start);
        return toEntry(curr, k);
      } else {
        remaining -= leftCount + 1;
        curr = curr.right;
      }
    }

    this._recordStats('kth-miss', visited, performanceNow() - start);
    return null;
  }

  /**
   * Return the 0-indexed rank of `key`, or `-1` if not present.
   * @param {number} key
   * @returns {number}
   */
  rankOf(key) {
    const numericKey = assertFiniteNumber(key, 'key');
    let curr = this.root;
    let rank = 0;

    while (curr) {
      if (numericKey < curr.key) {
        curr = curr.left;
      } else if (numericKey > curr.key) {
        rank += nodeSize(curr.left) + 1;
        curr = curr.right;
      } else {
        return rank + nodeSize(curr.left);
      }
    }
    return -1;
  }

  /**
   * Internal lookup node helper.
   * @param {TreapNode | null} node
   * @param {number} key
   * @param {{ visited: number }} counter
   * @returns {TreapNode | null}
   */
  _findNode(node, key, counter) {
    let curr = node;
    while (curr) {
      counter.visited += 1;
      if (key === curr.key) return curr;
      curr = key < curr.key ? curr.left : curr.right;
    }
    return null;
  }

  /**
   * Find an entry by key and return a snapshot (or `null`).
   * @param {number} key
   * @returns {{ key: number, priority: number, size: number, value?: * } | null}
   */
  find(key) {
    const start = performanceNow();
    const numericKey = assertFiniteNumber(key, 'key');
    const counter = { visited: 0 };
    const found = this._findNode(this.root, numericKey, counter);
    this._recordStats('find', counter.visited, performanceNow() - start);
    return found ? toEntry(found) : null;
  }

  /**
   * Check whether `key` exists in the treap.
   * @param {number} key
   * @returns {boolean}
   */
  has(key) {
    return this.find(key) !== null;
  }

  /** Return the search path keys taken to locate `key` (for UI visualization). */
  tracePath(key) {
    const numericKey = assertFiniteNumber(key, 'key');
    const path = [];
    let curr = this.root;
    while (curr) {
      path.push(curr.key);
      if (numericKey === curr.key) break;
      curr = numericKey < curr.key ? curr.left : curr.right;
    }
    return path;
  }

  /** Return the search path keys taken to locate the 0-indexed k-th element. */
  traceKthPath(k) {
    if (!Number.isInteger(k) || k < 0 || k >= this.size) return [];
    const path = [];
    let curr = this.root;
    let remaining = k;
    while (curr) {
      path.push(curr.key);
      const leftCount = nodeSize(curr.left);
      if (remaining < leftCount) {
        curr = curr.left;
      } else if (remaining === leftCount) {
        break;
      } else {
        remaining -= leftCount + 1;
        curr = curr.right;
      }
    }
    return path;
  }

  /** Return minimum entry snapshot or `null` if empty. */
  min() {
    const node = minNode(this.root);
    return node ? toEntry(node, 0) : null;
  }

  /** Return maximum entry snapshot or `null` if empty. */
  max() {
    const node = maxNode(this.root);
    return node ? toEntry(node, this.size - 1) : null;
  }

  /**
   * Count how many keys lie in the closed interval `[low, high]`.
   * @param {number} low
   * @param {number} high
   * @returns {number}
   */
  rangeCount(low, high) {
    const lo = assertFiniteNumber(low, 'low');
    const hi = assertFiniteNumber(high, 'high');
    if (lo > hi) return 0;

    const countLessThan = (threshold) => {
      let curr = this.root;
      let count = 0;
      while (curr) {
        if (curr.key < threshold) {
          count += nodeSize(curr.left) + 1;
          curr = curr.right;
        } else {
          curr = curr.left;
        }
      }
      return count;
    };

    const countLessOrEqual = (threshold) => {
      let curr = this.root;
      let count = 0;
      while (curr) {
        if (curr.key <= threshold) {
          count += nodeSize(curr.left) + 1;
          curr = curr.right;
        } else {
          curr = curr.left;
        }
      }
      return count;
    };

    return countLessOrEqual(hi) - countLessThan(lo);
  }

  /**
   * Return sorted in-order array of entry snapshots.
   * @returns {Array<{ key: number, priority: number, size: number, rank: number, value?: * }>}
   */
  inOrder() {
    const result = [];
    const visit = (node) => {
      if (!node) return;
      visit(node.left);
      result.push(toEntry(node, result.length));
      visit(node.right);
    };
    visit(this.root);
    return result;
  }

  /** Alias for `inOrder()`. */
  toArray() {
    return this.inOrder();
  }

  /**
   * Return a structural snapshot of the tree suitable for rendering.
   * @returns {object | null}
   */
  getSnapshot() {
    const clone = (node, depth) => {
      if (!node) return null;
      return {
        key: node.key,
        priority: node.priority,
        size: node.size,
        depth,
        value: node.value,
        left: clone(node.left, depth + 1),
        right: clone(node.right, depth + 1),
      };
    };
    return clone(this.root, 0);
  }

  /**
   * Verify BST ordering, heap priority ordering, subtree size augmentation,
   * and tree acyclicity across every node in the treap.
   */
  validateInvariants() {
    const violations = [];
    const seen = new Set();
    let bstValid = true;
    let heapValid = true;
    let sizeValid = true;
    let count = 0;

    const verify = (node, minKey, maxKey, parentPriority) => {
      if (!node) return 0;

      if (seen.has(node)) {
        violations.push(`Cycle detected at key ${node.key}`);
        bstValid = false;
        return 0;
      }
      seen.add(node);
      count += 1;

      if (node.key <= minKey || node.key >= maxKey) {
        bstValid = false;
        violations.push(
          `BST violation at key ${node.key}: expected (${minKey}, ${maxKey})`
        );
      }

      if (parentPriority !== null && !this._higherPriority(parentPriority, node.priority)) {
        heapValid = false;
        violations.push(
          `Heap (${this.heapMode}) violation at key ${node.key}: parent=${parentPriority}, child=${node.priority}`
        );
      }

      const leftCount = verify(node.left, minKey, node.key, node.priority);
      const rightCount = verify(node.right, node.key, maxKey, node.priority);
      const expectedSize = 1 + leftCount + rightCount;

      if (node.size !== expectedSize) {
        sizeValid = false;
        violations.push(
          `Size violation at key ${node.key}: stored=${node.size}, expected=${expectedSize}`
        );
      }

      return expectedSize;
    };

    verify(this.root, -Infinity, Infinity, null);

    return {
      valid: bstValid && heapValid && sizeValid && violations.length === 0,
      heapMode: this.heapMode,
      count,
      height: this.height(),
      expectedHeight: this.expectedHeight(),
      bstValid,
      heapValid,
      sizeValid,
      violations,
    };
  }

  /** Record telemetry for the last operation. */
  _recordStats(lastOp, lastVisited, elapsedMs) {
    this.stats.operations += 1;
    this.stats.lastOp = lastOp;
    this.stats.lastVisited = lastVisited;
    this.stats.lastDurationUs = Math.max(0, Math.round(elapsedMs * 1000));
  }
}

/** Safe high-resolution clock wrapper for Node and browser. */
function performanceNow() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

// ============================================================================
// Browser Visualizer Controller (only runs when DOM is present)
// ============================================================================

const PRESETS = {
  btc: {
    label: 'BTC-PERP Order Book Ladder',
    threshold: 94450,
    items: [
      { key: 94100, priority: 420, value: 'BID · 18.4 BTC' },
      { key: 94180, priority: 780, value: 'BID · 31.2 BTC' },
      { key: 94250, priority: 950, value: 'BID · 54.0 BTC' },
      { key: 94320, priority: 610, value: 'BID · 22.8 BTC' },
      { key: 94400, priority: 840, value: 'BID · 40.5 BTC' },
      { key: 94550, priority: 890, value: 'ASK · 36.1 BTC' },
      { key: 94620, priority: 530, value: 'ASK · 14.9 BTC' },
      { key: 94700, priority: 710, value: 'ASK · 28.0 BTC' },
      { key: 94820, priority: 360, value: 'ASK · 12.6 BTC' },
    ],
  },
  eth: {
    label: 'ETH-PERP Liquidity Depth',
    threshold: 3850,
    items: [
      { key: 3780, priority: 310, value: 'BID · 210 ETH' },
      { key: 3805, priority: 670, value: 'BID · 490 ETH' },
      { key: 3825, priority: 880, value: 'BID · 640 ETH' },
      { key: 3840, priority: 520, value: 'BID · 320 ETH' },
      { key: 3860, priority: 940, value: 'ASK · 710 ETH' },
      { key: 3885, priority: 730, value: 'ASK · 505 ETH' },
      { key: 3910, priority: 460, value: 'ASK · 275 ETH' },
      { key: 3940, priority: 290, value: 'ASK · 180 ETH' },
    ],
  },
  compact: {
    label: 'Compact Demo (10–90)',
    threshold: 50,
    items: [
      { key: 10, priority: 41, value: 'Tier 1' },
      { key: 20, priority: 77, value: 'Tier 2' },
      { key: 30, priority: 63, value: 'Tier 3' },
      { key: 40, priority: 92, value: 'Tier 4' },
      { key: 50, priority: 58, value: 'Pivot' },
      { key: 60, priority: 85, value: 'Tier 6' },
      { key: 70, priority: 34, value: 'Tier 7' },
      { key: 80, priority: 69, value: 'Tier 8' },
      { key: 90, priority: 48, value: 'Tier 9' },
    ],
  },
  sequential: {
    label: 'Sequential Stress (1..15)',
    threshold: 8,
    items: Array.from({ length: 15 }, (_, i) => ({
      key: i + 1,
      priority: null,
      value: `Level ${i + 1}`,
    })),
  },
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Compute collision-free in-order x/y coordinates for rendering a treap snapshot as SVG.
 */
function layoutTree(root, options = {}) {
  const {
    nodeWidth = 104,
    nodeHeight = 56,
    hGap = 18,
    vGap = 42,
    padX = 28,
    padY = 28,
  } = options;

  const nodes = [];
  const edges = [];
  let maxDepth = 0;
  let orderIndex = 0;

  const assign = (node) => {
    if (!node) return null;
    const leftLayout = assign(node.left);
    const x = padX + orderIndex * (nodeWidth + hGap) + nodeWidth / 2;
    const y = padY + node.depth * (nodeHeight + vGap) + nodeHeight / 2;
    orderIndex += 1;
    maxDepth = Math.max(maxDepth, node.depth);

    const layoutNode = {
      ...node,
      x,
      y,
      leftLayout,
      rightLayout: null,
    };
    const rightLayout = assign(node.right);
    layoutNode.rightLayout = rightLayout;

    nodes.push(layoutNode);
    if (leftLayout) edges.push({ from: layoutNode, to: leftLayout });
    if (rightLayout) edges.push({ from: layoutNode, to: rightLayout });
    return layoutNode;
  };

  assign(root);

  const width = Math.max(
    420,
    padX * 2 + Math.max(1, orderIndex) * (nodeWidth + hGap) - hGap
  );
  const height = Math.max(
    220,
    padY * 2 + (maxDepth + 1) * nodeHeight + maxDepth * vGap
  );

  return { nodes, edges, width, height, nodeWidth, nodeHeight };
}

function renderTreapSvg(container, rootSnapshot, opts = {}) {
  const {
    emptyMessage = 'Treap is empty — insert a key or load a preset.',
    highlightPath = new Set(),
    activeKey = null,
    splitThreshold = null,
    sideMode = null,
    compact = false,
    onNodeClick = null,
  } = opts;

  container.replaceChildren();
  if (!rootSnapshot) {
    const empty = document.createElement('div');
    empty.className = 'treap-empty';
    empty.textContent = emptyMessage;
    container.appendChild(empty);
    return;
  }

  const layout = layoutTree(rootSnapshot, compact
    ? { nodeWidth: 82, nodeHeight: 48, hGap: 12, vGap: 32, padX: 20, padY: 20 }
    : { nodeWidth: 108, nodeHeight: 58, hGap: 18, vGap: 44, padX: 30, padY: 28 }
  );

  const svg = createSvgEl('svg', {
    class: compact ? 'treap-svg treap-svg-compact' : 'treap-svg',
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    width: layout.width,
    height: layout.height,
    role: 'img',
    'aria-label': 'Randomized treap tree visualization',
  });

  // Draw optional split boundary vertical marker between < threshold and >= threshold
  if (splitThreshold !== null && Number.isFinite(splitThreshold)) {
    const leftNodes = layout.nodes.filter((n) => n.key < splitThreshold);
    const rightNodes = layout.nodes.filter((n) => n.key >= splitThreshold);
    if (leftNodes.length > 0 && rightNodes.length > 0) {
      const maxLeftX = Math.max(...leftNodes.map((n) => n.x));
      const minRightX = Math.min(...rightNodes.map((n) => n.x));
      const boundaryX = (maxLeftX + minRightX) / 2;

      const boundaryLine = createSvgEl('line', {
        x1: boundaryX,
        y1: 8,
        x2: boundaryX,
        y2: layout.height - 8,
        class: 'split-boundary-line',
      });
      const boundaryLabel = createSvgEl('text', {
        x: boundaryX,
        y: 18,
        'text-anchor': 'middle',
        class: 'split-boundary-label',
      });
      boundaryLabel.textContent = `SPLIT @ ${splitThreshold}`;
      svg.appendChild(boundaryLine);
      svg.appendChild(boundaryLabel);
    }
  }

  // Edges layer
  const edgeLayer = createSvgEl('g', { class: 'treap-edges' });
  for (const edge of layout.edges) {
    const onPath = highlightPath.has(edge.from.key) && highlightPath.has(edge.to.key);
    let edgeClass = 'treap-edge';
    if (onPath) {
      edgeClass += ' is-path';
    } else if (splitThreshold !== null && Number.isFinite(splitThreshold)) {
      const fromLeft = edge.from.key < splitThreshold;
      const toLeft = edge.to.key < splitThreshold;
      if (fromLeft !== toLeft) edgeClass += ' is-split-cross';
      else if (fromLeft) edgeClass += ' is-left-side';
      else edgeClass += ' is-right-side';
    } else if (sideMode === 'left') {
      edgeClass += ' is-left-side';
    } else if (sideMode === 'right') {
      edgeClass += ' is-right-side';
    }

    const x1 = edge.from.x;
    const y1 = edge.from.y + layout.nodeHeight / 2;
    const x2 = edge.to.x;
    const y2 = edge.to.y - layout.nodeHeight / 2;
    const midY = (y1 + y2) / 2;

    const path = createSvgEl('path', {
      d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
      class: edgeClass,
    });
    edgeLayer.appendChild(path);
  }
  svg.appendChild(edgeLayer);

  // Nodes layer
  const nodeLayer = createSvgEl('g', { class: 'treap-nodes' });
  for (const node of layout.nodes) {
    const classes = ['treap-node'];
    if (node.key === activeKey) classes.push('is-active');
    else if (highlightPath.has(node.key)) classes.push('is-path');

    if (splitThreshold !== null && Number.isFinite(splitThreshold)) {
      classes.push(node.key < splitThreshold ? 'is-left-side' : 'is-right-side');
    } else if (sideMode === 'left') {
      classes.push('is-left-side');
    } else if (sideMode === 'right') {
      classes.push('is-right-side');
    }

    const halfW = layout.nodeWidth / 2;
    const halfH = layout.nodeHeight / 2;
    const g = createSvgEl('g', {
      class: classes.join(' '),
      transform: `translate(${node.x - halfW}, ${node.y - halfH})`,
      tabindex: '0',
      role: 'button',
      'aria-label': `Key ${node.key}, Priority ${node.priority}, Subtree size ${node.size}`,
    });

    const card = createSvgEl('rect', {
      x: 0,
      y: 0,
      width: layout.nodeWidth,
      height: layout.nodeHeight,
      rx: compact ? 8 : 10,
      ry: compact ? 8 : 10,
      class: 'node-card',
    });
    g.appendChild(card);

    // Dual-badge header: Left = BST Key, Right = Heap Priority
    const badgeH = compact ? 22 : 26;
    const dividerX = layout.nodeWidth * 0.54;

    const keyBg = createSvgEl('rect', {
      x: 3,
      y: 3,
      width: dividerX - 4,
      height: badgeH,
      rx: 6,
      class: 'badge-key-bg',
    });
    const prioBg = createSvgEl('rect', {
      x: dividerX + 1,
      y: 3,
      width: layout.nodeWidth - dividerX - 4,
      height: badgeH,
      rx: 6,
      class: 'badge-prio-bg',
    });
    g.appendChild(keyBg);
    g.appendChild(prioBg);

    const keyText = createSvgEl('text', {
      x: 3 + (dividerX - 4) / 2,
      y: 3 + badgeH / 2 + 4,
      'text-anchor': 'middle',
      class: compact ? 'node-key-text compact' : 'node-key-text',
    });
    keyText.textContent = formatShortNumber(node.key);
    g.appendChild(keyText);

    const prioText = createSvgEl('text', {
      x: dividerX + 1 + (layout.nodeWidth - dividerX - 4) / 2,
      y: 3 + badgeH / 2 + 4,
      'text-anchor': 'middle',
      class: compact ? 'node-prio-text compact' : 'node-prio-text',
    });
    prioText.textContent = `p:${formatShortNumber(node.priority)}`;
    g.appendChild(prioText);

    // Bottom subtree size pill
    const pillW = compact ? 50 : 62;
    const pillH = compact ? 15 : 18;
    const pillX = (layout.nodeWidth - pillW) / 2;
    const pillY = layout.nodeHeight - pillH - (compact ? 4 : 5);
    const pillBg = createSvgEl('rect', {
      x: pillX,
      y: pillY,
      width: pillW,
      height: pillH,
      rx: pillH / 2,
      class: 'badge-size-bg',
    });
    const pillText = createSvgEl('text', {
      x: layout.nodeWidth / 2,
      y: pillY + pillH / 2 + 3.5,
      'text-anchor': 'middle',
      class: compact ? 'node-size-text compact' : 'node-size-text',
    });
    pillText.textContent = `sz: ${node.size}`;
    g.appendChild(pillBg);
    g.appendChild(pillText);

    if (onNodeClick) {
      g.addEventListener('click', () => onNodeClick(node));
      g.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          onNodeClick(node);
        }
      });
    }

    nodeLayer.appendChild(g);
  }
  svg.appendChild(nodeLayer);

  container.appendChild(svg);
}

function formatShortNumber(value) {
  if (Number.isInteger(value)) {
    if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
    if (Math.abs(value) >= 100_000) return `${Math.round(value / 1000)}k`;
    return String(value);
  }
  return Number(value.toFixed(2)).toString();
}

function mountVisualizer() {
  const els = {
    heapModeToggle: document.getElementById('heap-mode-toggle'),
    presetSelect: document.getElementById('preset-select'),
    loadPresetBtn: document.getElementById('load-preset-btn'),
    clearBtn: document.getElementById('clear-btn'),
    keyInput: document.getElementById('key-input'),
    priorityInput: document.getElementById('priority-input'),
    valueInput: document.getElementById('value-input'),
    insertBtn: document.getElementById('insert-btn'),
    eraseBtn: document.getElementById('erase-btn'),
    findBtn: document.getElementById('find-btn'),
    kthInput: document.getElementById('kth-input'),
    kthBtn: document.getElementById('kth-btn'),
    splitInput: document.getElementById('split-input'),
    splitBtn: document.getElementById('split-btn'),
    clearSplitBtn: document.getElementById('clear-split-btn'),
    mergeBtn: document.getElementById('merge-btn'),
    mainCanvas: document.getElementById('treap-canvas'),
    splitPanel: document.getElementById('split-panel'),
    leftCanvas: document.getElementById('split-left-canvas'),
    rightCanvas: document.getElementById('split-right-canvas'),
    leftMeta: document.getElementById('split-left-meta'),
    rightMeta: document.getElementById('split-right-meta'),
    roundtripBanner: document.getElementById('roundtrip-banner'),
    splitThresholdLabel: document.getElementById('split-threshold-label'),
    statSize: document.getElementById('stat-size'),
    statHeight: document.getElementById('stat-height'),
    statExpected: document.getElementById('stat-expected'),
    statHeapMode: document.getElementById('stat-heap-mode'),
    statInvariant: document.getElementById('stat-invariant'),
    statLastOp: document.getElementById('stat-last-op'),
    inspectorBody: document.getElementById('inspector-body'),
    statusBanner: document.getElementById('status-banner'),
    orderTableBody: document.getElementById('order-table-body'),
    opLog: document.getElementById('op-log'),
  };

  if (!els.mainCanvas) return;

  let seedCounter = 202601;
  let treap = new CryptoExchangeProTreap({
    heapMode: 'max',
    rng: createSeededRng(seedCounter),
    maxPriority: 999,
  });

  let activeSplit = null; // { left, right, threshold }
  let highlightPath = new Set();
  let activeKey = null;
  let logEntries = [];

  const pushLog = (tag, message) => {
    logEntries.unshift({ tag, message });
    if (logEntries.length > 14) logEntries.pop();
    els.opLog.replaceChildren(
      ...logEntries.map((item) => {
        const li = document.createElement('li');
        const badge = document.createElement('span');
        badge.className = `log-tag log-${item.tag}`;
        badge.textContent = item.tag.toUpperCase();
        const text = document.createElement('span');
        text.textContent = item.message;
        li.append(badge, text);
        return li;
      })
    );
  };

  const setStatus = (message, tone = 'info') => {
    els.statusBanner.textContent = message;
    els.statusBanner.dataset.tone = tone;
  };

  const inspectNode = (node) => {
    const rank = treap.rankOf(node.key);
    els.keyInput.value = String(node.key);
    els.priorityInput.value = String(node.priority);
    activeKey = node.key;
    highlightPath = new Set(treap.tracePath(node.key));

    els.inspectorBody.replaceChildren();
    const pairs = [
      ['BST Key', String(node.key)],
      ['Heap Priority', String(node.priority)],
      ['0-based Rank (k)', rank >= 0 ? `${rank} (${rank + 1}-th smallest)` : '—'],
      ['Subtree Size', String(node.size)],
      ['Depth', String(node.depth)],
      ['Left Child', node.left ? String(node.left.key) : 'null'],
      ['Right Child', node.right ? String(node.right.key) : 'null'],
      ['Payload', node.value !== undefined ? String(node.value) : '—'],
    ];
    for (const [label, val] of pairs) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = val;
      els.inspectorBody.append(dt, dd);
    }
    render();
  };

  const render = () => {
    const report = treap.validateInvariants();

    els.statSize.textContent = String(report.count);
    els.statHeight.textContent = String(report.height);
    els.statExpected.textContent = report.count ? `~${report.expectedHeight}` : '0';
    els.statHeapMode.textContent = report.heapMode.toUpperCase();
    els.statInvariant.textContent = report.valid ? 'VALID' : 'VIOLATION';
    els.statInvariant.dataset.valid = report.valid ? 'true' : 'false';
    els.statLastOp.textContent = `${treap.stats.lastOp} (${treap.stats.lastVisited} visited)`;

    renderTreapSvg(els.mainCanvas, treap.getSnapshot(), {
      highlightPath,
      activeKey,
      splitThreshold: activeSplit ? activeSplit.threshold : null,
      onNodeClick: inspectNode,
    });

    // Sorted order-statistic table
    const entries = treap.inOrder();
    els.orderTableBody.replaceChildren(
      ...entries.map((entry) => {
        const tr = document.createElement('tr');
        if (entry.key === activeKey) tr.classList.add('is-active-row');
        if (activeSplit) {
          tr.classList.add(entry.key < activeSplit.threshold ? 'is-left-row' : 'is-right-row');
        }
        const cells = [
          String(entry.rank),
          String(entry.key),
          String(entry.priority),
          String(entry.size),
          entry.value !== undefined ? String(entry.value) : '—',
        ];
        for (const text of cells) {
          const td = document.createElement('td');
          td.textContent = text;
          tr.appendChild(td);
        }
        tr.addEventListener('click', () => {
          const node = findSnapshotNode(treap.getSnapshot(), entry.key);
          if (node) inspectNode(node);
        });
        return tr;
      })
    );

    // Split preview panel
    if (activeSplit) {
      els.splitPanel.hidden = false;
      els.splitThresholdLabel.textContent = String(activeSplit.threshold);
      const lReport = activeSplit.left.validateInvariants();
      const rReport = activeSplit.right.validateInvariants();
      const lMin = activeSplit.left.min()?.key ?? '—';
      const lMax = activeSplit.left.max()?.key ?? '—';
      const rMin = activeSplit.right.min()?.key ?? '—';
      const rMax = activeSplit.right.max()?.key ?? '—';

      els.leftMeta.textContent = `${lReport.count} nodes · h=${lReport.height} · [${lMin}, ${lMax}] · ${lReport.valid ? 'OK' : 'ERR'}`;
      els.rightMeta.textContent = `${rReport.count} nodes · h=${rReport.height} · [${rMin}, ${rMax}] · ${rReport.valid ? 'OK' : 'ERR'}`;

      renderTreapSvg(els.leftCanvas, activeSplit.left.getSnapshot(), {
        emptyMessage: 'No keys < threshold',
        sideMode: 'left',
        compact: true,
      });
      renderTreapSvg(els.rightCanvas, activeSplit.right.getSnapshot(), {
        emptyMessage: 'No keys ≥ threshold',
        sideMode: 'right',
        compact: true,
      });
    } else {
      els.splitPanel.hidden = true;
    }
  };

  const findSnapshotNode = (node, key) => {
    if (!node) return null;
    if (node.key === key) return node;
    return key < node.key
      ? findSnapshotNode(node.left, key)
      : findSnapshotNode(node.right, key);
  };

  const parseNumberInput = (el, label) => {
    const raw = el.value.trim();
    if (raw === '') throw new Error(`Please enter a numeric ${label}.`);
    const num = Number(raw);
    if (!Number.isFinite(num)) throw new Error(`${label} must be a valid finite number.`);
    return num;
  };

  const loadPreset = (presetKey) => {
    const preset = PRESETS[presetKey] || PRESETS.btc;
    seedCounter += 1;
    treap = new CryptoExchangeProTreap({
      heapMode: els.heapModeToggle.value === 'min' ? 'min' : 'max',
      rng: createSeededRng(seedCounter),
      maxPriority: 999,
    });
    for (const item of preset.items) {
      treap.insert(item.key, item.priority, item.value);
    }
    els.splitInput.value = String(preset.threshold);
    els.kthInput.value = String(Math.floor(treap.size / 2));
    activeSplit = null;
    highlightPath = new Set();
    activeKey = null;
    els.roundtripBanner.hidden = true;
    setStatus(`Loaded ${preset.label} (${treap.size} nodes, ${treap.heapMode.toUpperCase()}-heap).`, 'ok');
    pushLog('preset', `${preset.label} (${treap.size} keys)`);
    render();
  };

  els.loadPresetBtn.addEventListener('click', () => loadPreset(els.presetSelect.value));
  els.presetSelect.addEventListener('change', () => loadPreset(els.presetSelect.value));

  els.heapModeToggle.addEventListener('change', () => {
    const nextMode = els.heapModeToggle.value === 'min' ? 'min' : 'max';
    const existing = treap.inOrder();
    treap = new CryptoExchangeProTreap({
      heapMode: nextMode,
      rng: createSeededRng(++seedCounter),
      maxPriority: 999,
    });
    for (const item of existing) {
      treap.insert(item.key, item.priority, item.value);
    }
    activeSplit = null;
    els.roundtripBanner.hidden = true;
    setStatus(`Rebuilt treap as ${nextMode.toUpperCase()}-heap (${treap.size} keys preserved).`, 'ok');
    pushLog('mode', `Switched heap orientation → ${nextMode.toUpperCase()}`);
    render();
  });

  els.clearBtn.addEventListener('click', () => {
    treap.clear();
    activeSplit = null;
    highlightPath = new Set();
    activeKey = null;
    els.roundtripBanner.hidden = true;
    els.inspectorBody.replaceChildren();
    setStatus('Treap cleared.', 'info');
    pushLog('clear', 'Removed all nodes');
    render();
  });

  els.insertBtn.addEventListener('click', () => {
    try {
      const key = parseNumberInput(els.keyInput, 'key');
      const rawPrio = els.priorityInput.value.trim();
      const prio = rawPrio === '' ? null : parseNumberInput(els.priorityInput, 'priority');
      const value = els.valueInput.value.trim() || undefined;
      const res = treap.insert(key, prio, value);
      activeKey = res.key;
      highlightPath = new Set(treap.tracePath(res.key));
      activeSplit = null;
      els.roundtripBanner.hidden = true;
      setStatus(
        `${res.updated ? 'Updated' : 'Inserted'} key ${res.key} with priority ${res.priority} (${res.visited} visited).`,
        'ok'
      );
      pushLog('insert', `key=${res.key}, p=${res.priority}${res.updated ? ' (updated)' : ''}`);
      render();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  els.eraseBtn.addEventListener('click', () => {
    try {
      const key = parseNumberInput(els.keyInput, 'key');
      const removed = treap.erase(key);
      if (removed) {
        activeKey = null;
        highlightPath = new Set();
        activeSplit = null;
        els.roundtripBanner.hidden = true;
        setStatus(`Erased key ${key}. Remaining nodes: ${treap.size}.`, 'ok');
        pushLog('erase', `Removed key=${key}`);
      } else {
        highlightPath = new Set(treap.tracePath(key));
        setStatus(`Key ${key} not found in treap.`, 'warn');
        pushLog('erase', `Miss on key=${key}`);
      }
      render();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  els.findBtn.addEventListener('click', () => {
    try {
      const key = parseNumberInput(els.keyInput, 'key');
      const found = treap.find(key);
      highlightPath = new Set(treap.tracePath(key));
      if (found) {
        activeKey = found.key;
        const rank = treap.rankOf(key);
        setStatus(`Found key ${found.key} (priority ${found.priority}, rank k=${rank}).`, 'ok');
        pushLog('find', `Hit key=${found.key} at rank k=${rank}`);
      } else {
        activeKey = null;
        setStatus(`Key ${key} not present (highlighted search path).`, 'warn');
        pushLog('find', `Miss key=${key}`);
      }
      render();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  els.kthBtn.addEventListener('click', () => {
    try {
      const k = parseNumberInput(els.kthInput, 'rank k');
      if (!Number.isInteger(k)) throw new Error('Rank k must be an integer (0-indexed).');
      const entry = treap.kthElement(k);
      if (entry) {
        activeKey = entry.key;
        highlightPath = new Set(treap.traceKthPath(k));
        setStatus(
          `k-th element (k=${k}, ${k + 1}-th smallest): key=${entry.key}, priority=${entry.priority}.`,
          'ok'
        );
        pushLog('kth', `k=${k} → key=${entry.key} (p=${entry.priority})`);
      } else {
        highlightPath = new Set();
        activeKey = null;
        setStatus(`Rank k=${k} is out of bounds for size ${treap.size}.`, 'warn');
        pushLog('kth', `Out of range k=${k} (size=${treap.size})`);
      }
      render();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  els.splitBtn.addEventListener('click', () => {
    try {
      const threshold = parseNumberInput(els.splitInput, 'split threshold');
      const { left, right, visited } = treap.split(threshold);
      activeSplit = { left, right, threshold };
      highlightPath = new Set();
      activeKey = null;
      els.roundtripBanner.hidden = true;
      setStatus(
        `Split at ${threshold}: Left (< ${threshold}) has ${left.size} nodes, Right (≥ ${threshold}) has ${right.size} nodes.`,
        'ok'
      );
      pushLog('split', `threshold=${threshold} → L=${left.size}, R=${right.size} (${visited} visited)`);
      render();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  els.clearSplitBtn.addEventListener('click', () => {
    activeSplit = null;
    els.roundtripBanner.hidden = true;
    setStatus('Split boundary cleared.', 'info');
    render();
  });

  els.mergeBtn.addEventListener('click', () => {
    if (!activeSplit) {
      setStatus('Run a split first to merge left & right subtrees.', 'warn');
      return;
    }
    try {
      const before = treap.inOrder().map((e) => `${e.key}:${e.priority}`);
      const merged = treap.merge(activeSplit.left, activeSplit.right);
      const after = merged.inOrder().map((e) => `${e.key}:${e.priority}`);
      const parity =
        before.length === after.length && before.every((item, idx) => item === after[idx]);
      const report = merged.validateInvariants();

      treap = merged;
      activeSplit = null;
      els.roundtripBanner.hidden = false;
      els.roundtripBanner.textContent = parity && report.valid
        ? `Roundtrip parity verified: ${after.length} keys matched exactly · BST OK · ${report.heapMode.toUpperCase()}-Heap OK · Sizes OK.`
        : `Roundtrip mismatch detected! Check invariants: ${report.violations.join('; ')}`;
      els.roundtripBanner.dataset.valid = parity && report.valid ? 'true' : 'false';
      setStatus('Merged Left + Right subtrees back into unified treap.', parity && report.valid ? 'ok' : 'error');
      pushLog('merge', `Roundtrip parity=${parity ? 'PASS' : 'FAIL'} (${after.length} keys)`);
      render();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  loadPreset('btc');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountVisualizer);
  } else {
    mountVisualizer();
  }
}
