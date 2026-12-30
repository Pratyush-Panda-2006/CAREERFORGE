/**
 * Cybersecurity Sentinel — Randomized Treap (BST + Min/Max-Heap) Index Engine
 *
 * Self-contained ES module implementing an in-memory order-statistic Treap
 * supporting expected O(log n) insert, erase, split, merge, rank, range count,
 * and k-th order statistic queries, plus a zero-dependency SVG visualizer UI.
 *
 * Strictly isolated to public/showcase/cybersecurity-sentinel/treap-randomized.js.
 */

export const SENTINEL_THREAT_PRESETS = Object.freeze([
  Object.freeze({ key: 443, priority: 96, value: 'TLS 1.3 Gateway · HTTPS' }),
  Object.freeze({ key: 22, priority: 84, value: 'SSH Bastion · Auth Audit' }),
  Object.freeze({ key: 80, priority: 61, value: 'HTTP Edge · WAF Filter' }),
  Object.freeze({ key: 53, priority: 78, value: 'DNS Resolver · Sinkhole' }),
  Object.freeze({ key: 3389, priority: 92, value: 'RDP Honeypot · Alerting' }),
  Object.freeze({ key: 8080, priority: 54, value: 'API Proxy · Rate Guard' }),
  Object.freeze({ key: 6443, priority: 89, value: 'K8s Control · RBAC Lock' }),
  Object.freeze({ key: 5432, priority: 71, value: 'SIEM Postgres · Vault' }),
  Object.freeze({ key: 9200, priority: 66, value: 'Log Indexer · Hot Tier' }),
]);

const DEFAULT_MAX_PRIORITY = 999;

/**
 * Deterministic Mulberry32 PRNG for reproducible tests and interactive seeding.
 * Returns numbers strictly in [0, 1).
 */
export function createSeededRng(seed = 0x51e7c0de) {
  let state = Number(seed) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Single node in the Randomized Treap.
 */
export class TreapNode {
  constructor(key, priority, value = '') {
    this.key = key;
    this.priority = priority;
    this.value = value;
    this.left = null;
    this.right = null;
    this.size = 1;
  }
}

function getSize(node) {
  return node ? node.size : 0;
}

function pullSize(node) {
  if (!node) return null;
  node.size = 1 + getSize(node.left) + getSize(node.right);
  return node;
}

function cloneSubtree(node) {
  if (!node) return null;
  const copy = new TreapNode(node.key, node.priority, node.value);
  copy.left = cloneSubtree(node.left);
  copy.right = cloneSubtree(node.right);
  copy.size = node.size;
  return copy;
}

function assertFiniteNumber(val, label) {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new TypeError(`${label} must be a finite number (received ${String(val)}).`);
  }
}

function normalizeHeapMode(mode) {
  if (mode === 'min' || mode === 'max') return mode;
  throw new TypeError(`heapMode must be "max" or "min" (received ${String(mode)}).`);
}

function extractRoot(input, label) {
  if (input === null || input === undefined) return null;
  if (input instanceof CybersecuritySentinelTreap) return input.root;
  if (input instanceof TreapNode) return input;
  throw new TypeError(`${label} must be a CybersecuritySentinelTreap, TreapNode, or null.`);
}

function findMinNode(node) {
  let curr = node;
  while (curr && curr.left) curr = curr.left;
  return curr;
}

function findMaxNode(node) {
  let curr = node;
  while (curr && curr.right) curr = curr.right;
  return curr;
}

function snapshotNode(node, rank = undefined) {
  if (!node) return null;
  const snap = {
    key: node.key,
    priority: node.priority,
    value: node.value,
    size: node.size,
  };
  if (rank !== undefined) {
    snap.rank = rank;
  }
  return snap;
}

function computeSubtreeHeight(node) {
  if (!node) return 0;
  return 1 + Math.max(computeSubtreeHeight(node.left), computeSubtreeHeight(node.right));
}

/**
 * In-memory Randomized Treap (BST on key + Min/Max-Heap on priority)
 * augmented with subtree sizes for O(log n) order statistics.
 */
export class CybersecuritySentinelTreap {
  /**
   * @param {object} [options]
   * @param {'max'|'min'} [options.heapMode='max'] Heap ordering rule for priorities.
   * @param {() => number} [options.rng] Optional PRNG returning values in [0, 1).
   * @param {number} [options.seed] Optional numeric seed (used if rng is not provided).
   * @param {number} [options.maxPriority=999] Exclusive upper bound for auto-generated integer priorities (1..maxPriority).
   */
  constructor(options = {}) {
    this.heapMode = normalizeHeapMode(options.heapMode ?? 'max');
    if (typeof options.rng === 'function') {
      this._rng = options.rng;
    } else if (options.seed !== undefined) {
      this._rng = createSeededRng(options.seed);
    } else {
      this._rng = Math.random;
    }
    this._maxPriority =
      Number.isInteger(options.maxPriority) && options.maxPriority > 0
        ? options.maxPriority
        : DEFAULT_MAX_PRIORITY;
    this.root = null;
    this._ops = 0;
    this._lastRotationCount = 0;
  }

  /** Total number of nodes in the treap. */
  get size() {
    return getSize(this.root);
  }

  /** Whether the treap currently holds no nodes. */
  get isEmpty() {
    return this.root === null;
  }

  /** Total mutating operations performed since construction or clear. */
  get operationCount() {
    return this._ops;
  }

  /** Number of heap-restoring rotations performed in the most recent insert/erase. */
  get lastRotationCount() {
    return this._lastRotationCount;
  }

  /**
   * Returns true if priority `a` should sit strictly above priority `b`
   * (or above-or-equal when `allowEqual` is true).
   */
  _hasHigherPriority(a, b, allowEqual = false) {
    if (this.heapMode === 'max') {
      return allowEqual ? a >= b : a > b;
    }
    return allowEqual ? a <= b : a < b;
  }

  /** Generates a random integer priority in [1, maxPriority]. */
  _generatePriority() {
    const raw = this._rng();
    const clamped = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999) : Math.random();
    return 1 + Math.floor(clamped * this._maxPriority);
  }

  /** Re-seeds the internal PRNG deterministically. */
  reseed(seed) {
    this._rng = createSeededRng(seed);
  }

  /**
   * Switches between Max-Heap and Min-Heap ordering and rebuilds the heap
   * structure while preserving every existing key, priority, and value.
   */
  setHeapMode(mode) {
    const normalized = normalizeHeapMode(mode);
    if (normalized === this.heapMode) return this;
    const entries = this.inOrder();
    this.heapMode = normalized;
    this.root = null;
    for (const entry of entries) {
      this.insert(entry.key, entry.priority, entry.value);
    }
    return this;
  }

  /** Creates a deep, independent clone preserving shape, keys, priorities, and values. */
  clone() {
    const copy = new CybersecuritySentinelTreap({
      heapMode: this.heapMode,
      rng: this._rng,
      maxPriority: this._maxPriority,
    });
    copy.root = cloneSubtree(this.root);
    return copy;
  }

  /** Empties the treap. */
  clear() {
    this.root = null;
    this._ops = 0;
    this._lastRotationCount = 0;
    return this;
  }

  _rotateRight(y) {
    const x = y.left;
    y.left = x.right;
    x.right = y;
    pullSize(y);
    pullSize(x);
    this._lastRotationCount += 1;
    return x;
  }

  _rotateLeft(x) {
    const y = x.right;
    x.right = y.left;
    y.left = x;
    pullSize(x);
    pullSize(y);
    this._lastRotationCount += 1;
    return y;
  }

  /**
   * Splits `node` into `[left, right]` without mutating callers (callers clone first).
   * - inclusive = false: left has keys < threshold, right has keys >= threshold
   * - inclusive = true:  left has keys <= threshold, right has keys > threshold
   */
  _splitNode(node, threshold, inclusive) {
    if (!node) return [null, null];
    const goRight = inclusive ? node.key <= threshold : node.key < threshold;
    if (goRight) {
      const [rightLeft, rightRight] = this._splitNode(node.right, threshold, inclusive);
      node.right = rightLeft;
      pullSize(node);
      return [node, rightRight];
    }
    const [leftLeft, leftRight] = this._splitNode(node.left, threshold, inclusive);
    node.left = leftRight;
    pullSize(node);
    return [leftLeft, node];
  }

  /**
   * Merges two key-ordered subtrees where every key in `left` < every key in `right`.
   */
  _mergeNodes(left, right) {
    if (!left) return right;
    if (!right) return left;
    if (this._hasHigherPriority(left.priority, right.priority, true)) {
      left.right = this._mergeNodes(left.right, right);
      return pullSize(left);
    }
    right.left = this._mergeNodes(left, right.left);
    return pullSize(right);
  }

  /**
   * Inserts a new key or updates an existing key's priority (and optional value).
   * Explicit `0` and negative finite priorities are respected.
   *
   * @param {number} key Finite numeric BST key.
   * @param {number|null|undefined} [priority] Optional finite numeric heap priority (auto-random if omitted).
   * @param {string} [value] Optional label/payload.
   * @returns {{ inserted: boolean, updated: boolean, node: object, rotations: number }}
   */
  insert(key, priority = undefined, value = undefined) {
    assertFiniteNumber(key, 'key');
    const resolvedPriority =
      priority === undefined || priority === null || priority === ''
        ? this._generatePriority()
        : priority;
    assertFiniteNumber(resolvedPriority, 'priority');

    this._lastRotationCount = 0;
    let inserted = false;
    let updated = false;
    let targetNode = null;

    const insertRec = (node) => {
      if (!node) {
        inserted = true;
        targetNode = new TreapNode(key, resolvedPriority, value ?? '');
        return targetNode;
      }
      if (key === node.key) {
        updated = true;
        node.priority = resolvedPriority;
        if (value !== undefined) {
          node.value = value;
        }
        targetNode = node;
        return node;
      }
      if (key < node.key) {
        node.left = insertRec(node.left);
        if (node.left && this._hasHigherPriority(node.left.priority, node.priority)) {
          node = this._rotateRight(node);
        }
      } else {
        node.right = insertRec(node.right);
        if (node.right && this._hasHigherPriority(node.right.priority, node.priority)) {
          node = this._rotateLeft(node);
        }
      }
      return pullSize(node);
    };

    // If updating an existing key changes priority, handle via delete + re-insert
    // so the node can bubble both UP and DOWN to preserve the heap invariant.
    if (this._findRaw(key)) {
      const existing = this._findRaw(key);
      const nextValue = value !== undefined ? value : existing.value;
      updated = true;
      this.root = this._eraseRaw(this.root, key).node;
      const reinsert = (node) => {
        if (!node) {
          targetNode = new TreapNode(key, resolvedPriority, nextValue);
          return targetNode;
        }
        if (key < node.key) {
          node.left = reinsert(node.left);
          if (node.left && this._hasHigherPriority(node.left.priority, node.priority)) {
            node = this._rotateRight(node);
          }
        } else {
          node.right = reinsert(node.right);
          if (node.right && this._hasHigherPriority(node.right.priority, node.priority)) {
            node = this._rotateLeft(node);
          }
        }
        return pullSize(node);
      };
      this.root = reinsert(this.root);
    } else {
      this.root = insertRec(this.root);
    }

    this._ops += 1;
    return {
      inserted,
      updated,
      node: snapshotNode(targetNode),
      rotations: this._lastRotationCount,
    };
  }

  _eraseRaw(node, key) {
    if (!node) return { node: null, removed: false };
    if (key < node.key) {
      const res = this._eraseRaw(node.left, key);
      node.left = res.node;
      return { node: pullSize(node), removed: res.removed };
    }
    if (key > node.key) {
      const res = this._eraseRaw(node.right, key);
      node.right = res.node;
      return { node: pullSize(node), removed: res.removed };
    }
    // Found target node: rotate down until a leaf/single child and splice out.
    if (!node.left && !node.right) {
      return { node: null, removed: true };
    }
    if (!node.left) {
      return { node: node.right, removed: true };
    }
    if (!node.right) {
      return { node: node.left, removed: true };
    }
    if (this._hasHigherPriority(node.left.priority, node.right.priority, true)) {
      const rotated = this._rotateRight(node);
      const res = this._eraseRaw(rotated.right, key);
      rotated.right = res.node;
      return { node: pullSize(rotated), removed: true };
    }
    const rotated = this._rotateLeft(node);
    const res = this._eraseRaw(rotated.left, key);
    rotated.left = res.node;
    return { node: pullSize(rotated), removed: true };
  }

  /**
   * Deletes the node matching `key` while preserving BST and heap invariants.
   *
   * @param {number} key Finite numeric key to remove.
   * @returns {boolean} True if the key existed and was removed, false otherwise.
   */
  erase(key) {
    assertFiniteNumber(key, 'key');
    this._lastRotationCount = 0;
    const { node, removed } = this._eraseRaw(this.root, key);
    this.root = node;
    if (removed) {
      this._ops += 1;
    }
    return removed;
  }

  /**
   * Non-destructively splits this treap around `key` into two independent treaps.
   * Default (`inclusive: false`): `left` contains keys < `key`, `right` contains keys >= `key`.
   * With `inclusive: true`: `left` contains keys <= `key`, `right` contains keys > `key`.
   *
   * @param {number} key Split threshold.
   * @param {object} [options]
   * @param {boolean} [options.inclusive=false] Put keys equal to `key` in the left treap.
   * @returns {{ left: CybersecuritySentinelTreap, right: CybersecuritySentinelTreap, threshold: number, inclusive: boolean }}
   */
  split(key, options = {}) {
    assertFiniteNumber(key, 'split key');
    const inclusive = Boolean(options.inclusive);
    const clonedRoot = cloneSubtree(this.root);
    const [leftRoot, rightRoot] = this._splitNode(clonedRoot, key, inclusive);

    const left = new CybersecuritySentinelTreap({
      heapMode: this.heapMode,
      rng: this._rng,
      maxPriority: this._maxPriority,
    });
    const right = new CybersecuritySentinelTreap({
      heapMode: this.heapMode,
      rng: this._rng,
      maxPriority: this._maxPriority,
    });
    left.root = leftRoot;
    right.root = rightRoot;

    return { left, right, threshold: key, inclusive };
  }

  /**
   * Non-destructively merges two key-ordered treaps (`max(left) < min(right)`).
   * Accepts `CybersecuritySentinelTreap` instances, `TreapNode` roots, or `null`.
   *
   * @param {CybersecuritySentinelTreap|TreapNode|null} left
   * @param {CybersecuritySentinelTreap|TreapNode|null} right
   * @returns {CybersecuritySentinelTreap}
   */
  merge(left, right) {
    if (
      left instanceof CybersecuritySentinelTreap &&
      right instanceof CybersecuritySentinelTreap &&
      left.heapMode !== right.heapMode
    ) {
      throw new RangeError(
        `Cannot merge treaps with mismatched heapMode ("${left.heapMode}" vs "${right.heapMode}").`
      );
    }

    const leftRootRaw = extractRoot(left, 'left');
    const rightRootRaw = extractRoot(right, 'right');

    const maxLeft = findMaxNode(leftRootRaw);
    const minRight = findMinNode(rightRootRaw);
    if (maxLeft && minRight && maxLeft.key >= minRight.key) {
      throw new RangeError(
        `Cannot merge: max(left)=${maxLeft.key} must be strictly less than min(right)=${minRight.key}.`
      );
    }

    const merged = new CybersecuritySentinelTreap({
      heapMode: this.heapMode,
      rng: this._rng,
      maxPriority: this._maxPriority,
    });
    merged.root = this._mergeNodes(cloneSubtree(leftRootRaw), cloneSubtree(rightRootRaw));
    return merged;
  }

  /** Static convenience wrapper for merging two treaps with matching heap mode. */
  static merge(left, right, options = {}) {
    const mode =
      options.heapMode ??
      (left instanceof CybersecuritySentinelTreap
        ? left.heapMode
        : right instanceof CybersecuritySentinelTreap
          ? right.heapMode
          : 'max');
    const helper = new CybersecuritySentinelTreap({ ...options, heapMode: mode });
    return helper.merge(left, right);
  }

  _findRaw(key) {
    let curr = this.root;
    while (curr) {
      if (key === curr.key) return curr;
      curr = key < curr.key ? curr.left : curr.right;
    }
    return null;
  }

  /** Finds a node by BST key, returning a safe snapshot or `null`. */
  find(key) {
    assertFiniteNumber(key, 'key');
    return snapshotNode(this._findRaw(key));
  }

  /** Checks whether `key` exists in the treap. */
  has(key) {
    assertFiniteNumber(key, 'key');
    return this._findRaw(key) !== null;
  }

  /**
   * Expected O(log n) k-th order statistic lookup using augmented subtree sizes.
   * Defaults to 0-indexed (`0 .. size - 1`). Pass `{ oneIndexed: true }` for `1 .. size`.
   *
   * @param {number} k Rank to query.
   * @param {object} [options]
   * @param {boolean} [options.oneIndexed=false]
   * @returns {{ key: number, priority: number, value: string, size: number, rank: number } | null}
   */
  kthElement(k, options = {}) {
    if (typeof k !== 'number' || !Number.isInteger(k)) return null;
    const oneIndexed = Boolean(options.oneIndexed);
    const target = oneIndexed ? k - 1 : k;
    if (target < 0 || target >= this.size) return null;

    let curr = this.root;
    let remaining = target;
    while (curr) {
      const leftSize = getSize(curr.left);
      if (remaining === leftSize) {
        return snapshotNode(curr, oneIndexed ? target + 1 : target);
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

  /** Returns the 0-based sorted rank of `key`, or `-1` if absent. */
  rankOf(key) {
    assertFiniteNumber(key, 'key');
    let curr = this.root;
    let rank = 0;
    while (curr) {
      if (key === curr.key) {
        return rank + getSize(curr.left);
      }
      if (key < curr.key) {
        curr = curr.left;
      } else {
        rank += getSize(curr.left) + 1;
        curr = curr.right;
      }
    }
    return -1;
  }

  /** Counts nodes whose keys fall within the closed interval `[low, high]`. */
  rangeCount(low, high) {
    assertFiniteNumber(low, 'low');
    assertFiniteNumber(high, 'high');
    if (low > high) return 0;

    const countLessThan = (node, bound) => {
      let total = 0;
      let curr = node;
      while (curr) {
        if (curr.key < bound) {
          total += getSize(curr.left) + 1;
          curr = curr.right;
        } else {
          curr = curr.left;
        }
      }
      return total;
    };

    const countLessOrEqual = (node, bound) => {
      let total = 0;
      let curr = node;
      while (curr) {
        if (curr.key <= bound) {
          total += getSize(curr.left) + 1;
          curr = curr.right;
        } else {
          curr = curr.left;
        }
      }
      return total;
    };

    return countLessOrEqual(this.root, high) - countLessThan(this.root, low);
  }

  /** Returns snapshot of minimum-key node, or `null` if empty. */
  min() {
    return snapshotNode(findMinNode(this.root));
  }

  /** Returns snapshot of maximum-key node, or `null` if empty. */
  max() {
    return snapshotNode(findMaxNode(this.root));
  }

  /** Returns current tree height (0 for empty, 1 for single root). */
  height() {
    return computeSubtreeHeight(this.root);
  }

  /** Theoretical expected height approximation (~2 * ln(n)) for randomized treaps. */
  expectedHeight() {
    const n = this.size;
    if (n === 0) return 0;
    if (n === 1) return 1;
    return Number((2 * Math.log(n)).toFixed(2));
  }

  /** Returns all entries sorted strictly ascending by BST key. */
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

  /** Assigns fresh random priorities to every existing key and rebuilds the treap. */
  randomizePriorities() {
    const entries = this.inOrder();
    this.root = null;
    for (const entry of entries) {
      this.insert(entry.key, this._generatePriority(), entry.value);
    }
    return this;
  }

  /**
   * Verifies every structural invariant:
   * - Acyclicity
   * - Strict BST ordering (left.key < node.key < right.key)
   * - Heap ordering (parent priority >= or <= child priority per heapMode)
   * - Exact subtree size augmentation
   */
  validateInvariants() {
    const violations = [];
    const visited = new Set();
    let bstValid = true;
    let heapValid = true;
    let sizeValid = true;
    let acyclic = true;

    const check = (node, minBound, maxBound, parent) => {
      if (!node) return 0;
      if (visited.has(node)) {
        acyclic = false;
        violations.push(`Cycle detected at key ${node.key}.`);
        return 0;
      }
      visited.add(node);

      if (node.key <= minBound || node.key >= maxBound) {
        bstValid = false;
        violations.push(`BST violation at key ${node.key} (bounds: (${minBound}, ${maxBound})).`);
      }

      if (parent && !this._hasHigherPriority(parent.priority, node.priority, true)) {
        heapValid = false;
        violations.push(
          `Heap (${this.heapMode}) violation: parent (${parent.key}, p=${parent.priority}) vs child (${node.key}, p=${node.priority}).`
        );
      }

      const leftCount = check(node.left, minBound, node.key, node);
      const rightCount = check(node.right, node.key, maxBound, node);
      const expectedSize = 1 + leftCount + rightCount;

      if (node.size !== expectedSize) {
        sizeValid = false;
        violations.push(
          `Subtree size mismatch at key ${node.key}: stored ${node.size}, expected ${expectedSize}.`
        );
      }

      return expectedSize;
    };

    const count = check(this.root, -Infinity, Infinity, null);
    return {
      valid: bstValid && heapValid && sizeValid && acyclic && violations.length === 0,
      bstValid,
      heapValid,
      sizeValid,
      acyclic,
      count,
      height: this.height(),
      heapMode: this.heapMode,
      violations,
    };
  }

  /** Summary telemetry for dashboards and diagnostics. */
  getStats() {
    const h = this.height();
    const expected = this.expectedHeight();
    const invariants = this.validateInvariants();
    return {
      size: this.size,
      height: h,
      expectedHeight: expected,
      balanceRatio: expected > 0 ? Number((h / expected).toFixed(2)) : 0,
      heapMode: this.heapMode,
      rootKey: this.root ? this.root.key : null,
      rootPriority: this.root ? this.root.priority : null,
      minKey: this.min()?.key ?? null,
      maxKey: this.max()?.key ?? null,
      operations: this._ops,
      lastRotations: this._lastRotationCount,
      invariantsValid: invariants.valid,
    };
  }

  /**
   * Computes deterministic 2D layout coordinates for SVG tree rendering.
   */
  computeLayout(options = {}) {
    const xSpacing = options.xSpacing ?? 116;
    const ySpacing = options.ySpacing ?? 108;
    const padX = options.padX ?? 76;
    const padY = options.padY ?? 64;

    const nodes = [];
    const edges = [];
    let index = 0;
    let maxDepth = 0;

    const assign = (node, depth, parentId = null) => {
      if (!node) return;
      if (depth > maxDepth) maxDepth = depth;
      assign(node.left, depth + 1, node.key);
      const x = padX + index * xSpacing;
      const y = padY + depth * ySpacing;
      index += 1;
      const item = {
        id: node.key,
        key: node.key,
        priority: node.priority,
        value: node.value,
        size: node.size,
        depth,
        x,
        y,
        parentId,
        rank: index - 1,
      };
      nodes.push(item);
      if (node.left) edges.push({ from: node.key, to: node.left.key, side: 'L' });
      if (node.right) edges.push({ from: node.key, to: node.right.key, side: 'R' });
      assign(node.right, depth + 1, node.key);
    };

    assign(this.root, 0, null);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const resolvedEdges = edges
      .map((edge) => {
        const from = byId.get(edge.from);
        const to = byId.get(edge.to);
        if (!from || !to) return null;
        return { ...edge, x1: from.x, y1: from.y, x2: to.x, y2: to.y };
      })
      .filter(Boolean);

    const width = Math.max(520, nodes.length > 0 ? padX * 2 + (nodes.length - 1) * xSpacing : 520);
    const height = Math.max(240, nodes.length > 0 ? padY * 2 + maxDepth * ySpacing : 240);
    return { nodes, edges: resolvedEdges, width, height, depth: maxDepth + (nodes.length ? 1 : 0) };
  }
}

/* ==========================================================================
   Browser Visualizer Controller (guarded so Node.js tests import cleanly)
   ========================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function truncateLabel(text, max = 14) {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function renderTreapSvg(container, treap, options = {}) {
  container.replaceChildren();
  const {
    highlightKey = null,
    highlightTone = 'emerald',
    splitThreshold = null,
    splitInclusive = false,
    partitionRole = null, // 'left' | 'right' | null
    emptyText = 'Treap index is empty. Insert a key or load a Sentinel preset.',
  } = options;

  if (treap.isEmpty) {
    const empty = document.createElement('div');
    empty.className = 'viz-empty';
    empty.textContent = emptyText;
    container.appendChild(empty);
    return;
  }

  const layout = treap.computeLayout({
    xSpacing: partitionRole ? 108 : 118,
    ySpacing: partitionRole ? 102 : 112,
    padX: 74,
    padY: 62,
  });

  const svg = createSvgEl('svg', {
    class: 'treap-svg',
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    width: layout.width,
    height: layout.height,
    role: 'img',
    'aria-label': `Randomized ${treap.heapMode}-heap treap with ${treap.size} nodes`,
  });

  // Optional split boundary guide on single-tree preview when threshold is active
  if (splitThreshold !== null && Number.isFinite(splitThreshold) && !partitionRole) {
    const sorted = layout.nodes;
    let boundaryX = null;
    for (let i = 0; i < sorted.length; i++) {
      const goesLeft = splitInclusive
        ? sorted[i].key <= splitThreshold
        : sorted[i].key < splitThreshold;
      if (!goesLeft) {
        boundaryX = i === 0 ? sorted[0].x - 62 : (sorted[i - 1].x + sorted[i].x) / 2;
        break;
      }
    }
    if (boundaryX === null && sorted.length > 0) {
      boundaryX = sorted[sorted.length - 1].x + 62;
    }

    if (boundaryX !== null) {
      svg.appendChild(
        createSvgEl('rect', {
          class: 'split-zone split-zone--left',
          x: 0,
          y: 0,
          width: Math.max(0, boundaryX),
          height: layout.height,
        })
      );
      svg.appendChild(
        createSvgEl('rect', {
          class: 'split-zone split-zone--right',
          x: boundaryX,
          y: 0,
          width: Math.max(0, layout.width - boundaryX),
          height: layout.height,
        })
      );
      svg.appendChild(
        createSvgEl('line', {
          class: 'split-boundary-line',
          x1: boundaryX,
          y1: 14,
          x2: boundaryX,
          y2: layout.height - 14,
        })
      );
      const pillText = `SPLIT ${splitInclusive ? '≤' : '<'} ${splitThreshold}`;
      const labelW = Math.max(104, pillText.length * 7.6 + 18);
      const labelX = Math.min(Math.max(8, boundaryX - labelW / 2), layout.width - labelW - 8);
      svg.appendChild(
        createSvgEl('rect', {
          class: 'split-boundary-pill',
          x: labelX,
          y: 8,
          width: labelW,
          height: 22,
          rx: 11,
        })
      );
      const txt = createSvgEl('text', {
        class: 'split-boundary-text',
        x: labelX + labelW / 2,
        y: 22.5,
        'text-anchor': 'middle',
      });
      txt.textContent = pillText;
      svg.appendChild(txt);
    }
  }

  // Edges
  const edgeLayer = createSvgEl('g', { class: 'treap-edges' });
  for (const edge of layout.edges) {
    const line = createSvgEl('line', {
      class: 'treap-edge',
      x1: edge.x1,
      y1: edge.y1 + 22,
      x2: edge.x2,
      y2: edge.y2 - 22,
    });
    edgeLayer.appendChild(line);

    const mx = (edge.x1 + edge.x2) / 2 + (edge.side === 'L' ? -9 : 9);
    const my = (edge.y1 + edge.y2) / 2;
    const tag = createSvgEl('text', {
      class: 'treap-edge-label',
      x: mx,
      y: my,
      'text-anchor': 'middle',
    });
    tag.textContent = edge.side;
    edgeLayer.appendChild(tag);
  }
  svg.appendChild(edgeLayer);

  // Dual-badge nodes (BST key + Heap priority + Subtree size pill)
  const nodeLayer = createSvgEl('g', { class: 'treap-nodes' });
  const nodeW = 94;
  const nodeH = 44;

  for (const node of layout.nodes) {
    const isHit = highlightKey !== null && node.key === highlightKey;
    const isSplitLeft =
      splitThreshold !== null &&
      !partitionRole &&
      (splitInclusive ? node.key <= splitThreshold : node.key < splitThreshold);
    const isSplitRight = splitThreshold !== null && !partitionRole && !isSplitLeft;

    const classes = ['treap-node'];
    if (node.depth === 0) classes.push('treap-node--root');
    if (partitionRole === 'left' || isSplitLeft) classes.push('treap-node--left');
    if (partitionRole === 'right' || isSplitRight) classes.push('treap-node--right');
    if (isHit) classes.push('treap-node--highlight', `treap-node--${highlightTone}`);

    const g = createSvgEl('g', {
      class: classes.join(' '),
      transform: `translate(${node.x}, ${node.y})`,
      'data-key': node.key,
    });

    const title = createSvgEl('title');
    title.textContent = `Key: ${node.key} | Priority: ${node.priority} | Subtree size: ${node.size} | Rank: ${node.rank}${node.value ? ` | ${node.value}` : ''}`;
    g.appendChild(title);

    // Outer card shell
    g.appendChild(
      createSvgEl('rect', {
        class: 'node-card',
        x: -nodeW / 2,
        y: -nodeH / 2,
        width: nodeW,
        height: nodeH,
        rx: 10,
      })
    );

    // Left badge: BST Key
    g.appendChild(
      createSvgEl('rect', {
        class: 'node-badge-key',
        x: -nodeW / 2 + 2,
        y: -nodeH / 2 + 2,
        width: nodeW / 2 - 3,
        height: nodeH - 4,
        rx: 8,
      })
    );

    // Right badge: Heap Priority
    g.appendChild(
      createSvgEl('rect', {
        class: 'node-badge-prio',
        x: 1,
        y: -nodeH / 2 + 2,
        width: nodeW / 2 - 3,
        height: nodeH - 4,
        rx: 8,
      })
    );

    const kCaption = createSvgEl('text', {
      class: 'node-caption',
      x: -nodeW / 4,
      y: -7,
      'text-anchor': 'middle',
    });
    kCaption.textContent = 'KEY';
    g.appendChild(kCaption);

    const kValue = createSvgEl('text', {
      class: 'node-value node-value--key',
      x: -nodeW / 4,
      y: 12,
      'text-anchor': 'middle',
    });
    kValue.textContent = String(node.key);
    g.appendChild(kValue);

    const pCaption = createSvgEl('text', {
      class: 'node-caption',
      x: nodeW / 4,
      y: -7,
      'text-anchor': 'middle',
    });
    pCaption.textContent = 'PRIO';
    g.appendChild(pCaption);

    const pValue = createSvgEl('text', {
      class: 'node-value node-value--prio',
      x: nodeW / 4,
      y: 12,
      'text-anchor': 'middle',
    });
    pValue.textContent = String(node.priority);
    g.appendChild(pValue);

    // Subtree size pill floating at top-right corner
    const sizeText = `sz:${node.size}`;
    const pillW = Math.max(36, sizeText.length * 6.5 + 10);
    g.appendChild(
      createSvgEl('rect', {
        class: 'node-size-pill',
        x: nodeW / 2 - pillW + 4,
        y: -nodeH / 2 - 11,
        width: pillW,
        height: 17,
        rx: 8.5,
      })
    );
    const szTxt = createSvgEl('text', {
      class: 'node-size-text',
      x: nodeW / 2 - pillW / 2 + 4,
      y: -nodeH / 2 + 1,
      'text-anchor': 'middle',
    });
    szTxt.textContent = sizeText;
    g.appendChild(szTxt);

    // Optional label below node
    if (node.value) {
      const label = createSvgEl('text', {
        class: 'node-sublabel',
        x: 0,
        y: nodeH / 2 + 15,
        'text-anchor': 'middle',
      });
      label.textContent = truncateLabel(node.value, 16);
      g.appendChild(label);
    }

    nodeLayer.appendChild(g);
  }

  svg.appendChild(nodeLayer);
  container.appendChild(svg);
}

function mountSentinelTreapApp() {
  const rootEl = document.getElementById('treap-app');
  if (!rootEl) return;

  const treap = new CybersecuritySentinelTreap({ heapMode: 'max', seed: 7972 });
  for (const preset of SENTINEL_THREAT_PRESETS) {
    treap.insert(preset.key, preset.priority, preset.value);
  }

  let splitState = null; // { left, right, threshold, inclusive }
  let activeHighlightKey = null;
  let activeHighlightTone = 'emerald';
  let previewThreshold = null;
  let previewInclusive = false;

  const el = {
    heapMaxBtn: document.getElementById('heap-max-btn'),
    heapMinBtn: document.getElementById('heap-min-btn'),
    insertForm: document.getElementById('insert-form'),
    keyInput: document.getElementById('key-input'),
    priorityInput: document.getElementById('priority-input'),
    labelInput: document.getElementById('label-input'),
    findBtn: document.getElementById('find-btn'),
    eraseBtn: document.getElementById('erase-btn'),
    kthForm: document.getElementById('kth-form'),
    kthInput: document.getElementById('kth-input'),
    kthIndexing: document.getElementById('kth-indexing'),
    kthResult: document.getElementById('kth-result'),
    splitForm: document.getElementById('split-form'),
    splitInput: document.getElementById('split-input'),
    splitInclusive: document.getElementById('split-inclusive'),
    mergeBtn: document.getElementById('merge-btn'),
    clearSplitBtn: document.getElementById('clear-split-btn'),
    loadPresetBtn: document.getElementById('load-preset-btn'),
    randomizeBtn: document.getElementById('randomize-btn'),
    clearBtn: document.getElementById('clear-btn'),
    statusMsg: document.getElementById('status-message'),
    invariantBadge: document.getElementById('invariant-badge'),
    metricSize: document.getElementById('metric-size'),
    metricHeight: document.getElementById('metric-height'),
    metricExpected: document.getElementById('metric-expected'),
    metricRoot: document.getElementById('metric-root'),
    metricRotations: document.getElementById('metric-rotations'),
    singleStage: document.getElementById('single-viz-stage'),
    singleCanvas: document.getElementById('treap-canvas'),
    splitStage: document.getElementById('split-viz-stage'),
    splitLeftCanvas: document.getElementById('split-left-canvas'),
    splitRightCanvas: document.getElementById('split-right-canvas'),
    splitLeftTitle: document.getElementById('split-left-title'),
    splitRightTitle: document.getElementById('split-right-title'),
    splitSummary: document.getElementById('split-summary'),
    inOrderBody: document.getElementById('inorder-body'),
    opLog: document.getElementById('op-log'),
  };

  function pushLog(message, tone = 'info') {
    if (!el.opLog) return;
    const li = document.createElement('li');
    li.className = `log-item log-item--${tone}`;
    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = new Date().toLocaleTimeString([], { hour12: false });
    const text = document.createElement('span');
    text.textContent = message;
    li.append(time, text);
    el.opLog.prepend(li);
    while (el.opLog.children.length > 24) {
      el.opLog.lastElementChild.remove();
    }
  }

  function setStatus(message, tone = 'info') {
    if (!el.statusMsg) return;
    el.statusMsg.textContent = message;
    el.statusMsg.dataset.tone = tone;
  }

  function parseOptionalNumber(inputEl) {
    const raw = inputEl.value.trim();
    if (raw === '') return undefined;
    const num = Number(raw);
    return Number.isFinite(num) ? num : NaN;
  }

  function renderAll() {
    const stats = treap.getStats();
    const report = treap.validateInvariants();

    el.heapMaxBtn?.classList.toggle('mode-btn--active', treap.heapMode === 'max');
    el.heapMinBtn?.classList.toggle('mode-btn--active', treap.heapMode === 'min');
    el.heapMaxBtn?.setAttribute('aria-pressed', String(treap.heapMode === 'max'));
    el.heapMinBtn?.setAttribute('aria-pressed', String(treap.heapMode === 'min'));

    if (el.metricSize) el.metricSize.textContent = String(stats.size);
    if (el.metricHeight) el.metricHeight.textContent = String(stats.height);
    if (el.metricExpected) el.metricExpected.textContent = stats.expectedHeight.toFixed(2);
    if (el.metricRoot) {
      el.metricRoot.textContent =
        stats.rootKey !== null ? `${stats.rootKey} (p=${stats.rootPriority})` : '—';
    }
    if (el.metricRotations) el.metricRotations.textContent = String(stats.lastRotations);

    if (el.invariantBadge) {
      el.invariantBadge.textContent = report.valid
        ? `BST + ${treap.heapMode.toUpperCase()}-HEAP + SIZE VALID`
        : `INVARIANT ERROR (${report.violations.length})`;
      el.invariantBadge.className = report.valid
        ? 'invariant-badge invariant-badge--valid'
        : 'invariant-badge invariant-badge--invalid';
    }

    const inSplit = splitState !== null;
    if (el.mergeBtn) el.mergeBtn.disabled = !inSplit;
    if (el.clearSplitBtn) el.clearSplitBtn.disabled = !inSplit;
    if (el.singleStage) el.singleStage.hidden = inSplit;
    if (el.splitStage) el.splitStage.hidden = !inSplit;

    if (inSplit) {
      const opLeft = splitState.inclusive ? '≤' : '<';
      const opRight = splitState.inclusive ? '>' : '≥';
      if (el.splitLeftTitle) {
        el.splitLeftTitle.textContent = `Left Partition (key ${opLeft} ${splitState.threshold}) · n=${splitState.left.size}`;
      }
      if (el.splitRightTitle) {
        el.splitRightTitle.textContent = `Right Partition (key ${opRight} ${splitState.threshold}) · n=${splitState.right.size}`;
      }
      if (el.splitSummary) {
        el.splitSummary.textContent = `Roundtrip ready: ${splitState.left.size} + ${splitState.right.size} = ${splitState.left.size + splitState.right.size} nodes (original n=${treap.size}).`;
      }
      renderTreapSvg(el.splitLeftCanvas, splitState.left, {
        partitionRole: 'left',
        highlightKey: activeHighlightKey,
        highlightTone: activeHighlightTone,
        emptyText: `No keys ${opLeft} ${splitState.threshold}`,
      });
      renderTreapSvg(el.splitRightCanvas, splitState.right, {
        partitionRole: 'right',
        highlightKey: activeHighlightKey,
        highlightTone: activeHighlightTone,
        emptyText: `No keys ${opRight} ${splitState.threshold}`,
      });
    } else if (el.singleCanvas) {
      renderTreapSvg(el.singleCanvas, treap, {
        highlightKey: activeHighlightKey,
        highlightTone: activeHighlightTone,
        splitThreshold: previewThreshold,
        splitInclusive: previewInclusive,
      });
    }

    // Sorted In-Order table
    if (el.inOrderBody) {
      el.inOrderBody.replaceChildren();
      const rows = treap.inOrder();
      if (rows.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 5;
        td.className = 'empty-cell';
        td.textContent = 'No indexed nodes.';
        tr.appendChild(td);
        el.inOrderBody.appendChild(tr);
      } else {
        rows.forEach((row, idx) => {
          const tr = document.createElement('tr');
          if (row.key === activeHighlightKey) tr.className = 'row-highlight';
          const cells = [
            String(idx),
            String(row.key),
            String(row.priority),
            String(row.size),
            row.value || '—',
          ];
          for (const text of cells) {
            const td = document.createElement('td');
            td.textContent = text;
            tr.appendChild(td);
          }
          el.inOrderBody.appendChild(tr);
        });
      }
    }
  }

  function exitSplitMode() {
    splitState = null;
  }

  el.heapMaxBtn?.addEventListener('click', () => {
    if (treap.heapMode === 'max') return;
    exitSplitMode();
    treap.setHeapMode('max');
    setStatus('Switched to Max-Heap ordering (parent priority ≥ child priority).', 'info');
    pushLog('Heap mode switched to MAX-HEAP.', 'info');
    renderAll();
  });

  el.heapMinBtn?.addEventListener('click', () => {
    if (treap.heapMode === 'min') return;
    exitSplitMode();
    treap.setHeapMode('min');
    setStatus('Switched to Min-Heap ordering (parent priority ≤ child priority).', 'info');
    pushLog('Heap mode switched to MIN-HEAP.', 'info');
    renderAll();
  });

  el.insertForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = parseOptionalNumber(el.keyInput);
    const priority = parseOptionalNumber(el.priorityInput);
    if (!Number.isFinite(key)) {
      setStatus('Enter a valid finite numeric BST key.', 'error');
      return;
    }
    if (priority !== undefined && !Number.isFinite(priority)) {
      setStatus('Priority must be blank (auto) or a finite number.', 'error');
      return;
    }
    const labelRaw = el.labelInput.value.trim();
    const value = labelRaw !== '' ? labelRaw : undefined;
    exitSplitMode();
    const res = treap.insert(key, priority, value);
    activeHighlightKey = key;
    activeHighlightTone = res.updated ? 'amber' : 'emerald';
    const action = res.updated ? 'Updated' : 'Inserted';
    const msg = `${action} key ${res.node.key} with priority ${res.node.priority} (${res.rotations} rotation${res.rotations === 1 ? '' : 's'}).`;
    setStatus(msg, 'success');
    pushLog(msg, 'success');
    renderAll();
  });

  el.findBtn?.addEventListener('click', () => {
    const key = parseOptionalNumber(el.keyInput);
    if (!Number.isFinite(key)) {
      setStatus('Enter a valid finite numeric key to find.', 'error');
      return;
    }
    const found = treap.find(key);
    if (!found) {
      activeHighlightKey = null;
      setStatus(`Key ${key} not found in index.`, 'warn');
      pushLog(`Find(${key}) → miss.`, 'warn');
    } else {
      const rank = treap.rankOf(key);
      activeHighlightKey = found.key;
      activeHighlightTone = 'sky';
      const msg = `Found key ${found.key}: priority=${found.priority}, subtree size=${found.size}, rank=${rank}.`;
      setStatus(msg, 'success');
      pushLog(`Find(${key}) → hit (rank ${rank}).`, 'info');
    }
    renderAll();
  });

  el.eraseBtn?.addEventListener('click', () => {
    const key = parseOptionalNumber(el.keyInput);
    if (!Number.isFinite(key)) {
      setStatus('Enter a valid finite numeric key to erase.', 'error');
      return;
    }
    exitSplitMode();
    const removed = treap.erase(key);
    activeHighlightKey = null;
    if (removed) {
      const msg = `Erased key ${key} (${treap.lastRotationCount} rotation${treap.lastRotationCount === 1 ? '' : 's'}).`;
      setStatus(msg, 'success');
      pushLog(msg, 'warn');
    } else {
      const msg = `Key ${key} was not present in the treap.`;
      setStatus(msg, 'warn');
      pushLog(msg, 'warn');
    }
    renderAll();
  });

  el.kthForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const k = Number(el.kthInput.value.trim());
    const oneIndexed = el.kthIndexing?.value === '1';
    if (!Number.isInteger(k)) {
      el.kthResult.textContent = 'Invalid integer k';
      setStatus('Rank k must be an integer.', 'error');
      return;
    }
    const node = treap.kthElement(k, { oneIndexed });
    if (!node) {
      activeHighlightKey = null;
      el.kthResult.textContent = 'Out of bounds';
      setStatus(
        `Rank k=${k} (${oneIndexed ? '1' : '0'}-indexed) is out of bounds for n=${treap.size}.`,
        'warn'
      );
      pushLog(`kthElement(${k}) → null.`, 'warn');
    } else {
      activeHighlightKey = node.key;
      activeHighlightTone = 'amber';
      el.kthResult.textContent = `key=${node.key} · p=${node.priority} · sz=${node.size}`;
      const msg = `k-th query (${k}, ${oneIndexed ? '1' : '0'}-idx) → key ${node.key}, priority ${node.priority}${node.value ? ` (${node.value})` : ''}.`;
      setStatus(msg, 'success');
      pushLog(msg, 'info');
    }
    renderAll();
  });

  const updateSplitPreview = () => {
    const val = parseOptionalNumber(el.splitInput);
    previewThreshold = Number.isFinite(val) ? val : null;
    previewInclusive = Boolean(el.splitInclusive?.checked);
    if (!splitState) renderAll();
  };

  el.splitInput?.addEventListener('input', updateSplitPreview);
  el.splitInclusive?.addEventListener('change', updateSplitPreview);

  el.splitForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const threshold = parseOptionalNumber(el.splitInput);
    if (!Number.isFinite(threshold)) {
      setStatus('Enter a valid finite split threshold.', 'error');
      return;
    }
    const inclusive = Boolean(el.splitInclusive?.checked);
    splitState = treap.split(threshold, { inclusive });
    previewThreshold = threshold;
    previewInclusive = inclusive;
    const msg = `Split @ ${threshold} (${inclusive ? 'inclusive ≤' : 'exclusive <'}): L=${splitState.left.size} nodes, R=${splitState.right.size} nodes.`;
    setStatus(msg, 'success');
    pushLog(msg, 'info');
    renderAll();
  });

  el.mergeBtn?.addEventListener('click', () => {
    if (!splitState) return;
    const merged = treap.merge(splitState.left, splitState.right);
    const sameOrder =
      JSON.stringify(merged.inOrder()) === JSON.stringify(treap.inOrder());
    treap.root = merged.root;
    splitState = null;
    const msg = `Merged L + R back into unified treap (n=${treap.size}, roundtrip parity: ${sameOrder ? 'EXACT' : 'MISMATCH'}).`;
    setStatus(msg, sameOrder ? 'success' : 'error');
    pushLog(msg, sameOrder ? 'success' : 'error');
    renderAll();
  });

  el.clearSplitBtn?.addEventListener('click', () => {
    exitSplitMode();
    setStatus('Exited split partition view.', 'info');
    renderAll();
  });

  el.loadPresetBtn?.addEventListener('click', () => {
    exitSplitMode();
    treap.clear();
    for (const preset of SENTINEL_THREAT_PRESETS) {
      treap.insert(preset.key, preset.priority, preset.value);
    }
    activeHighlightKey = null;
    previewThreshold = 443;
    if (el.splitInput) el.splitInput.value = '443';
    setStatus(`Loaded ${SENTINEL_THREAT_PRESETS.length} Sentinel port/service preset entries.`, 'success');
    pushLog(`Preset loaded (${SENTINEL_THREAT_PRESETS.length} nodes).`, 'info');
    renderAll();
  });

  el.randomizeBtn?.addEventListener('click', () => {
    exitSplitMode();
    treap.randomizePriorities();
    activeHighlightKey = null;
    const msg = `Re-randomized all priorities (new root: ${treap.root?.key ?? '—'}, height: ${treap.height()}).`;
    setStatus(msg, 'info');
    pushLog(msg, 'info');
    renderAll();
  });

  el.clearBtn?.addEventListener('click', () => {
    exitSplitMode();
    treap.clear();
    activeHighlightKey = null;
    previewThreshold = null;
    if (el.kthResult) el.kthResult.textContent = '—';
    setStatus('Cleared treap index.', 'warn');
    pushLog('Index cleared.', 'warn');
    renderAll();
  });

  previewThreshold = parseOptionalNumber(el.splitInput) ?? null;
  previewInclusive = Boolean(el.splitInclusive?.checked);
  pushLog(`Initialized ${treap.heapMode.toUpperCase()}-HEAP treap with ${treap.size} Sentinel presets.`, 'success');
  renderAll();
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountSentinelTreapApp, { once: true });
  } else {
    mountSentinelTreapApp();
  }
}
