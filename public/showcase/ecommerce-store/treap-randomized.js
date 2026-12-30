/**
 * Nexus Store (E-Commerce Store) — Randomized Treap (BST + Min/Max-Heap) Index Engine
 *
 * Zero-dependency ES module implementing an in-memory balanced index combining:
 *   - Binary Search Tree (BST) ordering on `key`
 *   - Min/Max-Heap ordering on `priority` with deterministic key tie-breaking
 *   - Augmented subtree `size` for O(log n) expected k-th order statistics & ranks
 *   - Non-destructive O(log n) split(key) and disjoint merge(left, right)
 *   - Pure layout computation and safe DOM SVG visualizer (no raw HTML injection)
 */

/** @typedef {'max' | 'min'} HeapMode */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Node in the Randomized Treap storing BST key, heap priority, product label,
 * and augmented subtree node count.
 */
export class TreapNode {
  /**
   * @param {number|string} key
   * @param {number} priority
   * @param {string} [value='']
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
 * Deterministic Mulberry32 PRNG for reproducible tests and interactive demos.
 * @param {number} [seed=20267887]
 * @returns {() => number}
 */
export function createSeededRng(seed = 20267887) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Default strict total-order comparator (numeric-safe: 2 < 10). */
function defaultCompare(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Read subtree size safely for nullable nodes. */
function nodeSize(node) {
  return node ? node.size : 0;
}

/** Recompute augmented subtree size on a node from its children. */
function updateSize(node) {
  if (node) {
    node.size = 1 + nodeSize(node.left) + nodeSize(node.right);
  }
}

/** Deep-clone a subtree so callers and partitions never alias internal pointers. */
function cloneSubtree(node) {
  if (!node) return null;
  const copy = new TreapNode(node.key, node.priority, node.value);
  copy.left = cloneSubtree(node.left);
  copy.right = cloneSubtree(node.right);
  copy.size = node.size;
  return copy;
}

/** Deep-JSON-safe snapshot of a subtree. */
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

/**
 * Structurally compare two tree snapshots (exact keys, priorities, values, sizes, and shape).
 * @param {object|null} a
 * @param {object|null} b
 * @returns {boolean}
 */
export function snapshotsEqual(a, b) {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return (
    Object.is(a.key, b.key) &&
    Object.is(a.priority, b.priority) &&
    a.value === b.value &&
    a.size === b.size &&
    snapshotsEqual(a.left, b.left) &&
    snapshotsEqual(a.right, b.right)
  );
}

/** Convert a node to a detached plain entry object. */
function toEntry(node, extra = {}) {
  return {
    key: node.key,
    priority: node.priority,
    value: node.value,
    size: node.size,
    ...extra,
  };
}

/** Nexus Store sample catalog items (SKU key, demand heap priority, product title). */
export const ECOMMERCE_STORE_PRESETS = Object.freeze([
  { key: 420, priority: 95, value: 'CyberDeck Pro' },
  { key: 180, priority: 78, value: 'Nexus Neo 65%' },
  { key: 670, priority: 88, value: 'Horizon OLED 34"' },
  { key: 110, priority: 49, value: 'Keycap PBT Kit' },
  { key: 290, priority: 66, value: 'Pulse ANC Headset' },
  { key: 530, priority: 72, value: 'Apex UltraWide' },
  { key: 840, priority: 61, value: 'Studio Monitors' },
  { key: 350, priority: 44, value: 'USB-C Dock Mini' },
  { key: 760, priority: 32, value: 'Braided Coil Cable' },
]);

/** Extra catalog pool for "Insert Random Item" actions. */
const RANDOM_CATALOG_LABELS = Object.freeze([
  'Vortex Amp DAC',
  'Titan Monitor Arm',
  'Ergo Wrist Rest',
  'Tactile Switch Pack',
  'MagSafe Desk Hub',
  'Acoustic Foam Tile',
  'Thunderbolt 4 Lead',
  'Stream Mic Arm',
  'Desk Mat XL',
  'GaN Charger 140W',
  'Smart LED Bar',
  'NVMe Enclosure',
]);

/**
 * In-memory Randomized Treap combining BST ordering on `key` with Min/Max-Heap
 * ordering on `priority` and subtree-size augmentation for O(log n) order queries.
 *
 * Canonical Tie-Breaking: when two nodes share the same priority, the smaller key
 * has higher heap priority. This guarantees every distinct key set with assigned
 * priorities has a UNIQUE canonical tree topology, so `merge(split(T, x))` always
 * restores `T` identically — even with tied priorities.
 */
export class EcommerceStoreTreap {
  /**
   * @param {object} [options]
   * @param {HeapMode} [options.heapMode='max'] - 'max' (parent >= child) or 'min' (parent <= child).
   * @param {() => number} [options.rng=Math.random] - Uniform [0, 1) PRNG.
   * @param {(a: *, b: *) => number} [options.compare] - Strict total-order comparator.
   * @param {number} [options.priorityRange=10000] - Exclusive upper bound for generated integer priorities.
   */
  constructor(options = {}) {
    const {
      heapMode = 'max',
      rng = Math.random,
      compare = defaultCompare,
      priorityRange = 10000,
    } = options;

    if (heapMode !== 'max' && heapMode !== 'min') {
      throw new RangeError(`heapMode must be 'max' or 'min', received: ${String(heapMode)}`);
    }
    if (typeof rng !== 'function') {
      throw new TypeError('rng must be a function returning numbers in [0, 1)');
    }
    if (typeof compare !== 'function') {
      throw new TypeError('compare must be a comparator function');
    }
    if (typeof priorityRange !== 'number' || !Number.isFinite(priorityRange) || priorityRange <= 0) {
      throw new RangeError('priorityRange must be a positive finite number');
    }

    /** @type {HeapMode} */
    this.heapMode = heapMode;
    this._rng = rng;
    this._compare = compare;
    this._usesDefaultCompare = compare === defaultCompare;
    this._priorityRange = priorityRange;
    /** @type {TreapNode | null} */
    this.root = null;
    this.stats = {
      operations: 0,
      rotations: 0,
      splits: 0,
      merges: 0,
    };
    /** @type {Array<{key: *, priority: number, size: number, leftSize: number, action: string, detail: string}>} */
    this.lastTrace = [];
  }

  /** Total number of nodes stored in the treap. */
  get size() {
    return nodeSize(this.root);
  }

  /** True when the treap contains zero nodes. */
  get isEmpty() {
    return this.root === null;
  }

  /** Generate a random integer priority in [0, priorityRange). */
  _generatePriority() {
    return Math.floor(this._rng() * this._priorityRange);
  }

  /** Validate a key argument. */
  _validateKey(key) {
    if (key === undefined || key === null) {
      throw new TypeError('key must not be null or undefined');
    }
    if (this._usesDefaultCompare && typeof key === 'number' && Number.isNaN(key)) {
      throw new TypeError('key must not be NaN');
    }
  }

  /** Validate an explicitly supplied priority value. */
  _validatePriority(priority) {
    if (typeof priority !== 'number' || !Number.isFinite(priority)) {
      throw new TypeError('priority must be a finite number');
    }
  }

  /**
   * Determine whether node `a` should sit above node `b` according to heapMode
   * with canonical smaller-key tie-breaking.
   */
  _hasHigherPriority(a, b) {
    if (a.priority !== b.priority) {
      return this.heapMode === 'max' ? a.priority > b.priority : a.priority < b.priority;
    }
    return this._compare(a.key, b.key) < 0;
  }

  /** Right rotation promoting `node.left` above `node`. */
  _rotateRight(node) {
    const pivot = node.left;
    node.left = pivot.right;
    pivot.right = node;
    updateSize(node);
    updateSize(pivot);
    this.stats.rotations += 1;
    return pivot;
  }

  /** Left rotation promoting `node.right` above `node`. */
  _rotateLeft(node) {
    const pivot = node.right;
    node.right = pivot.left;
    pivot.left = node;
    updateSize(node);
    updateSize(pivot);
    this.stats.rotations += 1;
    return pivot;
  }

  /**
   * Insert a new `(key, priority, value)` entry or update an existing key.
   * Passing `undefined` or `null` for `priority` generates a random priority on
   * insert, or preserves the existing priority on update. Explicit `0` and
   * negative priorities are always respected verbatim.
   *
   * @param {number|string} key
   * @param {number} [priority]
   * @param {string} [value]
   * @returns {{inserted: boolean, updated: boolean, key: *, priority: number, value: string, size: number}}
   */
  insert(key, priority, value) {
    this._validateKey(key);
    const hasExplicitPriority = priority !== undefined && priority !== null;
    if (hasExplicitPriority) {
      this._validatePriority(priority);
    }

    const existing = this._findNode(key);
    const trace = [];
    this.stats.operations += 1;

    if (existing) {
      const nextPriority = hasExplicitPriority ? priority : existing.priority;
      const nextValue = value !== undefined ? String(value) : existing.value;
      const priorityChanged = !Object.is(nextPriority, existing.priority);

      if (!priorityChanged) {
        existing.value = nextValue;
        trace.push({
          key: existing.key,
          priority: existing.priority,
          size: existing.size,
          leftSize: nodeSize(existing.left),
          action: 'update',
          detail: `Updated label for key ${existing.key} (priority ${existing.priority} unchanged)`,
        });
        this.lastTrace = trace;
        return {
          inserted: false,
          updated: true,
          key: existing.key,
          priority: existing.priority,
          value: existing.value,
          size: this.size,
        };
      }

      // Erase and re-insert with new explicit priority to maintain canonical (priority, key) heap order
      this.root = this._eraseNode(this.root, key, trace);
      this.root = this._insertNode(this.root, key, nextPriority, nextValue, trace);
      this.lastTrace = trace;
      return {
        inserted: false,
        updated: true,
        key,
        priority: nextPriority,
        value: nextValue,
        size: this.size,
      };
    }

    const assignedPriority = hasExplicitPriority ? priority : this._generatePriority();
    const assignedValue = value !== undefined ? String(value) : '';
    this.root = this._insertNode(this.root, key, assignedPriority, assignedValue, trace);
    this.lastTrace = trace;
    return {
      inserted: true,
      updated: false,
      key,
      priority: assignedPriority,
      value: assignedValue,
      size: this.size,
    };
  }

  _insertNode(node, key, priority, value, trace) {
    if (!node) {
      const leaf = new TreapNode(key, priority, value);
      trace.push({
        key: leaf.key,
        priority: leaf.priority,
        size: 1,
        leftSize: 0,
        action: 'insert',
        detail: `Created node K:${key} P:${priority}`,
      });
      return leaf;
    }

    const cmp = this._compare(key, node.key);
    if (cmp < 0) {
      trace.push({
        key: node.key,
        priority: node.priority,
        size: node.size,
        leftSize: nodeSize(node.left),
        action: 'descend-left',
        detail: `${key} < ${node.key}: descend left`,
      });
      node.left = this._insertNode(node.left, key, priority, value, trace);
      if (this._hasHigherPriority(node.left, node)) {
        const promotedKey = node.left.key;
        const rotated = this._rotateRight(node);
        trace.push({
          key: promotedKey,
          priority: rotated.priority,
          size: rotated.size,
          leftSize: nodeSize(rotated.left),
          action: 'rotate-right',
          detail: `Rotate right to bubble K:${promotedKey} above K:${node.key}`,
        });
        return rotated;
      }
    } else if (cmp > 0) {
      trace.push({
        key: node.key,
        priority: node.priority,
        size: node.size,
        leftSize: nodeSize(node.left),
        action: 'descend-right',
        detail: `${key} > ${node.key}: descend right`,
      });
      node.right = this._insertNode(node.right, key, priority, value, trace);
      if (this._hasHigherPriority(node.right, node)) {
        const promotedKey = node.right.key;
        const rotated = this._rotateLeft(node);
        trace.push({
          key: promotedKey,
          priority: rotated.priority,
          size: rotated.size,
          leftSize: nodeSize(rotated.left),
          action: 'rotate-left',
          detail: `Rotate left to bubble K:${promotedKey} above K:${node.key}`,
        });
        return rotated;
      }
    }

    updateSize(node);
    return node;
  }

  /**
   * Remove `key` from the treap by rotating it down to a leaf along heap priority.
   * @param {number|string} key
   * @returns {boolean} True if key existed and was erased; false otherwise.
   */
  erase(key) {
    this._validateKey(key);
    this.stats.operations += 1;
    const trace = [];
    const before = this.size;
    this.root = this._eraseNode(this.root, key, trace);
    this.lastTrace = trace;
    return this.size < before;
  }

  _eraseNode(node, key, trace) {
    if (!node) {
      trace.push({
        key,
        priority: 0,
        size: 0,
        leftSize: 0,
        action: 'miss',
        detail: `Key ${key} not found`,
      });
      return null;
    }

    const cmp = this._compare(key, node.key);
    if (cmp < 0) {
      trace.push({
        key: node.key,
        priority: node.priority,
        size: node.size,
        leftSize: nodeSize(node.left),
        action: 'descend-left',
        detail: `${key} < ${node.key}: descend left`,
      });
      node.left = this._eraseNode(node.left, key, trace);
      updateSize(node);
      return node;
    }
    if (cmp > 0) {
      trace.push({
        key: node.key,
        priority: node.priority,
        size: node.size,
        leftSize: nodeSize(node.left),
        action: 'descend-right',
        detail: `${key} > ${node.key}: descend right`,
      });
      node.right = this._eraseNode(node.right, key, trace);
      updateSize(node);
      return node;
    }

    // Found target node
    if (!node.left && !node.right) {
      trace.push({
        key: node.key,
        priority: node.priority,
        size: node.size,
        leftSize: 0,
        action: 'erase',
        detail: `Removed leaf K:${node.key}`,
      });
      return null;
    }
    if (!node.left) {
      trace.push({
        key: node.key,
        priority: node.priority,
        size: node.size,
        leftSize: 0,
        action: 'erase',
        detail: `Replaced K:${node.key} with right child K:${node.right.key}`,
      });
      return node.right;
    }
    if (!node.right) {
      trace.push({
        key: node.key,
        priority: node.priority,
        size: node.size,
        leftSize: nodeSize(node.left),
        action: 'erase',
        detail: `Replaced K:${node.key} with left child K:${node.left.key}`,
      });
      return node.left;
    }

    if (this._hasHigherPriority(node.left, node.right)) {
      const promoted = this._rotateRight(node);
      trace.push({
        key: promoted.key,
        priority: promoted.priority,
        size: promoted.size,
        leftSize: nodeSize(promoted.left),
        action: 'rotate-right',
        detail: `Rotate right: promote K:${promoted.key} while pushing K:${node.key} down`,
      });
      promoted.right = this._eraseNode(promoted.right, key, trace);
      updateSize(promoted);
      return promoted;
    }

    const promoted = this._rotateLeft(node);
    trace.push({
      key: promoted.key,
      priority: promoted.priority,
      size: promoted.size,
      leftSize: nodeSize(promoted.left),
      action: 'rotate-left',
      detail: `Rotate left: promote K:${promoted.key} while pushing K:${node.key} down`,
    });
    promoted.left = this._eraseNode(promoted.left, key, trace);
    updateSize(promoted);
    return promoted;
  }

  /**
   * Non-destructive split around threshold `key`.
   * Returns `{ left, right }` as two independent `EcommerceStoreTreap` instances:
   *   - `left`: all entries with `entry.key <= key`
   *   - `right`: all entries with `entry.key > key`
   *
   * @param {number|string} key - Split boundary threshold.
   * @returns {{left: EcommerceStoreTreap, right: EcommerceStoreTreap, threshold: *}}
   */
  split(key) {
    this._validateKey(key);
    this.stats.operations += 1;
    this.stats.splits += 1;

    const clonedRoot = cloneSubtree(this.root);
    const trace = [];
    const [leftRoot, rightRoot] = this._splitNode(clonedRoot, key, trace);
    this.lastTrace = trace;

    const left = this._spawnEmpty();
    left.root = leftRoot;
    const right = this._spawnEmpty();
    right.root = rightRoot;

    return { left, right, threshold: key };
  }

  _splitNode(node, key, trace) {
    if (!node) return [null, null];

    if (this._compare(node.key, key) <= 0) {
      trace.push({
        key: node.key,
        priority: node.priority,
        size: node.size,
        leftSize: nodeSize(node.left),
        action: 'split-left',
        detail: `K:${node.key} <= ${key} -> route to LEFT, recurse right`,
      });
      const [rightLeft, rightRight] = this._splitNode(node.right, key, trace);
      node.right = rightLeft;
      updateSize(node);
      return [node, rightRight];
    }

    trace.push({
      key: node.key,
      priority: node.priority,
      size: node.size,
      leftSize: nodeSize(node.left),
      action: 'split-right',
      detail: `K:${node.key} > ${key} -> route to RIGHT, recurse left`,
    });
    const [leftLeft, leftRight] = this._splitNode(node.left, key, trace);
    node.left = leftRight;
    updateSize(node);
    return [leftLeft, node];
  }

  /**
   * Merge two key-disjoint treap partitions where every key in `left` is strictly
   * less than every key in `right`. Returns a new independent `EcommerceStoreTreap`
   * without mutating either input partition.
   *
   * @param {EcommerceStoreTreap|null} left
   * @param {EcommerceStoreTreap|null} right
   * @returns {EcommerceStoreTreap}
   */
  merge(left, right) {
    if (left !== null && !(left instanceof EcommerceStoreTreap)) {
      throw new TypeError('left partition must be an EcommerceStoreTreap or null');
    }
    if (right !== null && !(right instanceof EcommerceStoreTreap)) {
      throw new TypeError('right partition must be an EcommerceStoreTreap or null');
    }
    if (left && left.heapMode !== this.heapMode) {
      throw new RangeError(
        `Cannot merge left treap with heapMode '${left.heapMode}' into '${this.heapMode}' treap`
      );
    }
    if (right && right.heapMode !== this.heapMode) {
      throw new RangeError(
        `Cannot merge right treap with heapMode '${right.heapMode}' into '${this.heapMode}' treap`
      );
    }

    const leftMax = left ? left.max() : null;
    const rightMin = right ? right.min() : null;
    if (leftMax && rightMin && this._compare(leftMax.key, rightMin.key) >= 0) {
      throw new RangeError(
        `Cannot merge overlapping key ranges: max(left)=${leftMax.key} >= min(right)=${rightMin.key}`
      );
    }

    this.stats.operations += 1;
    this.stats.merges += 1;
    const trace = [];
    const mergedRoot = this._mergeNodes(
      left ? cloneSubtree(left.root) : null,
      right ? cloneSubtree(right.root) : null,
      trace
    );
    this.lastTrace = trace;

    const result = this._spawnEmpty();
    result.root = mergedRoot;
    return result;
  }

  _mergeNodes(left, right, trace) {
    if (!left) return right;
    if (!right) return left;

    if (this._hasHigherPriority(left, right)) {
      trace.push({
        key: left.key,
        priority: left.priority,
        size: left.size,
        leftSize: nodeSize(left.left),
        action: 'merge-left',
        detail: `Select LEFT K:${left.key} (P:${left.priority}) over RIGHT K:${right.key} (P:${right.priority})`,
      });
      left.right = this._mergeNodes(left.right, right, trace);
      updateSize(left);
      return left;
    }

    trace.push({
      key: right.key,
      priority: right.priority,
      size: right.size,
      leftSize: nodeSize(right.left),
      action: 'merge-right',
      detail: `Select RIGHT K:${right.key} (P:${right.priority}) over LEFT K:${left.key} (P:${left.priority})`,
    });
    right.left = this._mergeNodes(left, right.left, trace);
    updateSize(right);
    return right;
  }

  /**
   * Look up the k-th smallest entry using augmented subtree sizes in O(log n).
   * Defaults to 1-based indexing (`k = 1` is smallest, `k = size` is largest).
   * Pass `{ oneIndexed: false }` for 0-based indexing.
   *
   * @param {number} k
   * @param {{oneIndexed?: boolean}} [options]
   * @returns {{key: *, priority: number, value: string, size: number, rank: number} | null}
   */
  kthElement(k, options = {}) {
    const { oneIndexed = true } = options;
    this.stats.operations += 1;
    const trace = [];

    if (typeof k !== 'number' || !Number.isInteger(k)) {
      this.lastTrace = trace;
      return null;
    }

    const targetRank = oneIndexed ? k : k + 1;
    if (targetRank < 1 || targetRank > this.size) {
      this.lastTrace = trace;
      return null;
    }

    let remaining = targetRank;
    let curr = this.root;
    while (curr) {
      const leftCount = nodeSize(curr.left);
      const currRank = leftCount + 1;
      if (remaining === currRank) {
        trace.push({
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          leftSize: leftCount,
          action: 'match',
          detail: `Target rank ${remaining} === leftSize(${leftCount}) + 1 -> FOUND K:${curr.key}`,
        });
        this.lastTrace = trace;
        return toEntry(curr, { rank: targetRank });
      }
      if (remaining < currRank) {
        trace.push({
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          leftSize: leftCount,
          action: 'descend-left',
          detail: `Remaining ${remaining} <= leftSize(${leftCount}) -> go LEFT`,
        });
        curr = curr.left;
      } else {
        const nextRemaining = remaining - currRank;
        trace.push({
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          leftSize: leftCount,
          action: 'descend-right',
          detail: `Remaining ${remaining} > ${currRank} -> skip ${currRank}, go RIGHT (need ${nextRemaining})`,
        });
        remaining = nextRemaining;
        curr = curr.right;
      }
    }

    this.lastTrace = trace;
    return null;
  }

  /** Internal node lookup without mutating telemetry. */
  _findNode(key) {
    let curr = this.root;
    while (curr) {
      const cmp = this._compare(key, curr.key);
      if (cmp === 0) return curr;
      curr = cmp < 0 ? curr.left : curr.right;
    }
    return null;
  }

  /**
   * Find an entry by key and record the O(log n) search path.
   * @param {number|string} key
   * @returns {{key: *, priority: number, value: string, size: number} | null}
   */
  find(key) {
    this._validateKey(key);
    this.stats.operations += 1;
    const trace = [];
    let curr = this.root;
    while (curr) {
      const cmp = this._compare(key, curr.key);
      if (cmp === 0) {
        trace.push({
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          leftSize: nodeSize(curr.left),
          action: 'match',
          detail: `Found K:${curr.key} (P:${curr.priority}, sz:${curr.size})`,
        });
        this.lastTrace = trace;
        return toEntry(curr);
      }
      if (cmp < 0) {
        trace.push({
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          leftSize: nodeSize(curr.left),
          action: 'descend-left',
          detail: `${key} < ${curr.key}: go LEFT`,
        });
        curr = curr.left;
      } else {
        trace.push({
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          leftSize: nodeSize(curr.left),
          action: 'descend-right',
          detail: `${key} > ${curr.key}: go RIGHT`,
        });
        curr = curr.right;
      }
    }
    trace.push({
      key,
      priority: 0,
      size: 0,
      leftSize: 0,
      action: 'miss',
      detail: `Key ${key} not present in treap`,
    });
    this.lastTrace = trace;
    return null;
  }

  /** Return true if `key` is stored in the treap. */
  has(key) {
    this._validateKey(key);
    return this._findNode(key) !== null;
  }

  /**
   * Return the 1-based sorted rank of `key`, or -1 if absent.
   * @param {number|string} key
   * @returns {number}
   */
  rankOf(key) {
    this._validateKey(key);
    let rank = 0;
    let curr = this.root;
    while (curr) {
      const cmp = this._compare(key, curr.key);
      if (cmp === 0) {
        return rank + nodeSize(curr.left) + 1;
      }
      if (cmp < 0) {
        curr = curr.left;
      } else {
        rank += nodeSize(curr.left) + 1;
        curr = curr.right;
      }
    }
    return -1;
  }

  /** Return the entry with the smallest key, or null if empty. */
  min() {
    let curr = this.root;
    if (!curr) return null;
    while (curr.left) curr = curr.left;
    return toEntry(curr, { rank: 1 });
  }

  /** Return the entry with the largest key, or null if empty. */
  max() {
    let curr = this.root;
    if (!curr) return null;
    while (curr.right) curr = curr.right;
    return toEntry(curr, { rank: this.size });
  }

  /** Return all entries with `low <= key <= high` in ascending key order. */
  rangeQuery(low, high) {
    this._validateKey(low);
    this._validateKey(high);
    if (this._compare(low, high) > 0) return [];
    const results = [];
    const visit = (node) => {
      if (!node) return;
      if (this._compare(node.key, low) > 0) visit(node.left);
      if (this._compare(node.key, low) >= 0 && this._compare(node.key, high) <= 0) {
        results.push(toEntry(node));
      }
      if (this._compare(node.key, high) < 0) visit(node.right);
    };
    visit(this.root);
    return results;
  }

  /** Count entries strictly less than `bound` in O(log n) using subtree sizes. */
  _countLessThan(bound) {
    let count = 0;
    let curr = this.root;
    while (curr) {
      if (this._compare(curr.key, bound) < 0) {
        count += nodeSize(curr.left) + 1;
        curr = curr.right;
      } else {
        curr = curr.left;
      }
    }
    return count;
  }

  /** Count entries less than or equal to `bound` in O(log n) using subtree sizes. */
  _countAtMost(bound) {
    let count = 0;
    let curr = this.root;
    while (curr) {
      if (this._compare(curr.key, bound) <= 0) {
        count += nodeSize(curr.left) + 1;
        curr = curr.right;
      } else {
        curr = curr.left;
      }
    }
    return count;
  }

  /** Count entries with `low <= key <= high` in O(log n). */
  rangeCount(low, high) {
    this._validateKey(low);
    this._validateKey(high);
    if (this._compare(low, high) > 0) return 0;
    return this._countAtMost(high) - this._countLessThan(low);
  }

  /** Actual height of the tree (0 for empty, 1 for single node). */
  height() {
    const measure = (node) => (node ? 1 + Math.max(measure(node.left), measure(node.right)) : 0);
    return measure(this.root);
  }

  /** Theoretical expected height of a random treap (~2 * ln(n)). */
  expectedHeight() {
    const n = this.size;
    if (n <= 1) return n;
    return Number((2 * Math.log(n)).toFixed(2));
  }

  /** Sorted ascending array of detached node snapshots with 1-based rank. */
  inOrder() {
    const out = [];
    let rank = 0;
    const visit = (node) => {
      if (!node) return;
      visit(node.left);
      rank += 1;
      out.push(toEntry(node, { rank }));
      visit(node.right);
    };
    visit(this.root);
    return out;
  }

  /** Pre-order (root, left, right) traversal of detached node snapshots. */
  preOrder() {
    const out = [];
    const visit = (node) => {
      if (!node) return;
      out.push(toEntry(node));
      visit(node.left);
      visit(node.right);
    };
    visit(this.root);
    return out;
  }

  /** Remove all nodes from the treap. */
  clear() {
    this.root = null;
    this.lastTrace = [];
  }

  /** Return a deep independent clone preserving heapMode, comparator, and PRNG. */
  clone() {
    const copy = this._spawnEmpty();
    copy.root = cloneSubtree(this.root);
    return copy;
  }

  /** Create an empty treap with identical configuration. */
  _spawnEmpty() {
    return new EcommerceStoreTreap({
      heapMode: this.heapMode,
      rng: this._rng,
      compare: this._compare,
      priorityRange: this._priorityRange,
    });
  }

  /**
   * Switch between 'max' and 'min' heap ordering and rebuild the treap cleanly
   * while keeping all `(key, priority, value)` records.
   * @param {HeapMode} mode
   */
  setHeapMode(mode) {
    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError(`heapMode must be 'max' or 'min', received: ${String(mode)}`);
    }
    if (mode === this.heapMode) return;
    const entries = this.inOrder();
    this.heapMode = mode;
    this.root = null;
    for (const item of entries) {
      this.root = this._insertNode(this.root, item.key, item.priority, item.value, []);
    }
    this.lastTrace = [];
  }

  /** Return a deep JSON-safe structural snapshot of the tree. */
  toSnapshot() {
    return snapshotSubtree(this.root);
  }

  /**
   * Exhaustively verify BST ordering, heap priority ordering (for current heapMode),
   * augmented subtree sizes, and acyclicity.
   */
  validateInvariants() {
    const violations = [];
    const visited = new Set();
    let bstValid = true;
    let heapValid = true;
    let sizeValid = true;
    let acyclic = true;

    const check = (node, minBound, maxBound, hasMin, hasMax) => {
      if (!node) return { count: 0, height: 0 };

      if (visited.has(node)) {
        acyclic = false;
        violations.push(`Cycle detected at key ${String(node.key)}`);
        return { count: 0, height: 0 };
      }
      visited.add(node);

      if (hasMin && this._compare(node.key, minBound) <= 0) {
        bstValid = false;
        violations.push(`BST violation: key ${node.key} is not > lower bound ${minBound}`);
      }
      if (hasMax && this._compare(node.key, maxBound) >= 0) {
        bstValid = false;
        violations.push(`BST violation: key ${node.key} is not < upper bound ${maxBound}`);
      }

      if (node.left) {
        const leftHeapOk =
          this.heapMode === 'max'
            ? node.priority >= node.left.priority
            : node.priority <= node.left.priority;
        if (!leftHeapOk) {
          heapValid = false;
          violations.push(
            `Heap (${this.heapMode}) violation: parent ${node.key}(P:${node.priority}) vs left ${node.left.key}(P:${node.left.priority})`
          );
        }
      }

      if (node.right) {
        const rightHeapOk =
          this.heapMode === 'max'
            ? node.priority >= node.right.priority
            : node.priority <= node.right.priority;
        if (!rightHeapOk) {
          heapValid = false;
          violations.push(
            `Heap (${this.heapMode}) violation: parent ${node.key}(P:${node.priority}) vs right ${node.right.key}(P:${node.right.priority})`
          );
        }
      }

      const leftInfo = check(node.left, minBound, node.key, hasMin, true);
      const rightInfo = check(node.right, node.key, maxBound, true, hasMax);
      const expectedSize = 1 + leftInfo.count + rightInfo.count;

      if (node.size !== expectedSize) {
        sizeValid = false;
        violations.push(
          `Size violation at key ${node.key}: recorded ${node.size}, expected ${expectedSize}`
        );
      }

      return {
        count: expectedSize,
        height: 1 + Math.max(leftInfo.height, rightInfo.height),
      };
    };

    const result = check(this.root, undefined, undefined, false, false);
    return {
      valid: bstValid && heapValid && sizeValid && acyclic,
      bstValid,
      heapValid,
      sizeValid,
      acyclic,
      count: result.count,
      height: result.height,
      violations,
    };
  }

  /**
   * Pure coordinate layout engine using in-order x-spacing and depth y-spacing.
   * When `splitThreshold` is provided, annotates every node and edge with partition
   * (`'left'` for `<= threshold`, `'right'` for `> threshold`) and computes `splitX`.
   *
   * @param {object} [options]
   * @param {number} [options.xGap=124]
   * @param {number} [options.yGap=102]
   * @param {number} [options.paddingX=84]
   * @param {number} [options.paddingY=64]
   * @param {number|string|null} [options.splitThreshold=null]
   */
  computeLayout(options = {}) {
    const {
      xGap = 124,
      yGap = 102,
      paddingX = 84,
      paddingY = 64,
      splitThreshold = null,
    } = options;

    if (!this.root) {
      return {
        width: 560,
        height: 240,
        nodes: [],
        edges: [],
        splitX: null,
      };
    }

    const nodes = [];
    const edges = [];
    const hasSplit = splitThreshold !== null && splitThreshold !== undefined;
    let cursor = 0;
    let maxDepth = 0;

    const place = (node, depth, parentLayout = null, side = 'root') => {
      if (!node) return;
      if (depth > maxDepth) maxDepth = depth;

      place(node.left, depth + 1, null, 'left');
      cursor += 1;
      const rank = cursor;
      const x = paddingX + (rank - 1) * xGap;
      const y = paddingY + depth * yGap;
      const partition = hasSplit
        ? this._compare(node.key, splitThreshold) <= 0
          ? 'left'
          : 'right'
        : 'none';

      const item = {
        key: node.key,
        priority: node.priority,
        value: node.value,
        size: node.size,
        depth,
        rank,
        x,
        y,
        parentKey: parentLayout ? parentLayout.key : null,
        side,
        partition,
      };
      nodes.push(item);
      place(node.right, depth + 1, null, 'right');
      return item;
    };

    // Pass 1: assign x, y via in-order index
    place(this.root, 0);

    const byKey = new Map(nodes.map((n) => [n.key, n]));

    // Pass 2: link parentKey and emit edges cleanly
    const link = (node, parent = null, side = 'root') => {
      if (!node) return;
      const current = byKey.get(node.key);
      current.parentKey = parent ? parent.key : null;
      current.side = side;

      if (parent) {
        const parentLayout = byKey.get(parent.key);
        const crossesBoundary = hasSplit && parentLayout.partition !== current.partition;
        edges.push({
          fromKey: parentLayout.key,
          toKey: current.key,
          x1: parentLayout.x,
          y1: parentLayout.y,
          x2: current.x,
          y2: current.y,
          partition: crossesBoundary ? 'boundary' : current.partition,
          crossesBoundary,
        });
      }

      link(node.left, node, 'left');
      link(node.right, node, 'right');
    };
    link(this.root);

    let splitX = null;
    if (hasSplit) {
      const leftNodes = nodes.filter((n) => n.partition === 'left');
      const rightNodes = nodes.filter((n) => n.partition === 'right');
      if (leftNodes.length === 0) {
        splitX = rightNodes[0].x - xGap * 0.52;
      } else if (rightNodes.length === 0) {
        splitX = leftNodes[leftNodes.length - 1].x + xGap * 0.52;
      } else {
        const maxLeftX = leftNodes[leftNodes.length - 1].x;
        const minRightX = rightNodes[0].x;
        splitX = (maxLeftX + minRightX) / 2;
      }
    }

    const width = Math.max(560, paddingX * 2 + (nodes.length - 1) * xGap);
    const height = Math.max(240, paddingY * 2 + maxDepth * yGap + 24);

    return { width, height, nodes, edges, splitX };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser UI Controller (never runs in Node unit tests)                       */
/* -------------------------------------------------------------------------- */

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function truncateText(text, maxLen = 16) {
  if (!text) return '';
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

function renderTreapSvg(svgNode, treap, opts = {}) {
  const {
    splitThreshold = null,
    highlightKeys = new Set(),
    traceKeys = new Set(),
    traceEdges = new Set(),
    compact = false,
    emptyText = '',
  } = opts;

  const layout = treap.computeLayout({
    xGap: compact ? 106 : 126,
    yGap: compact ? 86 : 104,
    paddingX: compact ? 64 : 84,
    paddingY: compact ? 50 : 64,
    splitThreshold,
  });

  svgNode.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
  svgNode.setAttribute('width', String(layout.width));
  svgNode.setAttribute('height', String(layout.height));

  const frag = document.createDocumentFragment();

  if (layout.nodes.length === 0) {
    if (emptyText) {
      const label = svgEl('text', {
        x: layout.width / 2,
        y: layout.height / 2,
        class: 'svg-empty-label',
        'text-anchor': 'middle',
      });
      label.textContent = emptyText;
      frag.appendChild(label);
    }
    svgNode.replaceChildren(frag);
    return layout;
  }

  // Subtle shaded partition zones & split divider line
  if (layout.splitX !== null) {
    frag.appendChild(
      svgEl('rect', {
        x: 0,
        y: 0,
        width: Math.max(0, layout.splitX),
        height: layout.height,
        class: 'split-zone-left',
      })
    );
    frag.appendChild(
      svgEl('rect', {
        x: layout.splitX,
        y: 0,
        width: Math.max(0, layout.width - layout.splitX),
        height: layout.height,
        class: 'split-zone-right',
      })
    );
    frag.appendChild(
      svgEl('line', {
        x1: layout.splitX,
        y1: 12,
        x2: layout.splitX,
        y2: layout.height - 12,
        class: 'split-boundary-line',
      })
    );

    const badgeText = `split <= ${splitThreshold}  |  > ${splitThreshold}`;
    const badgeWidth = Math.max(150, badgeText.length * 7.2 + 24);
    const badgeX = Math.min(
      Math.max(layout.splitX - badgeWidth / 2, 10),
      layout.width - badgeWidth - 10
    );
    const badgeGroup = svgEl('g', { class: 'split-boundary-badge' });
    badgeGroup.appendChild(
      svgEl('rect', {
        x: badgeX,
        y: 10,
        width: badgeWidth,
        height: 22,
        rx: 11,
      })
    );
    const badgeLabel = svgEl('text', {
      x: badgeX + badgeWidth / 2,
      y: 25,
      'text-anchor': 'middle',
    });
    badgeLabel.textContent = badgeText;
    badgeGroup.appendChild(badgeLabel);
    frag.appendChild(badgeGroup);
  }

  // Edges layer
  const edgesGroup = svgEl('g', { class: 'treap-edges' });
  for (const edge of layout.edges) {
    const edgeKey = `${edge.fromKey}->${edge.toKey}`;
    const classes = ['treap-edge'];
    if (edge.crossesBoundary) classes.push('edge-boundary');
    else if (edge.partition === 'left') classes.push('edge-left');
    else if (edge.partition === 'right') classes.push('edge-right');
    if (traceEdges.has(edgeKey)) classes.push('edge-trace');

    edgesGroup.appendChild(
      svgEl('line', {
        x1: edge.x1,
        y1: edge.y1,
        x2: edge.x2,
        y2: edge.y2,
        class: classes.join(' '),
      })
    );
  }
  frag.appendChild(edgesGroup);

  // Dual-badge nodes layer (BST key badge + Heap priority badge + subtree size pill)
  const nodesGroup = svgEl('g', { class: 'treap-nodes' });
  const cardW = compact ? 96 : 112;
  const cardH = compact ? 52 : 60;
  const halfW = cardW / 2;
  const halfH = cardH / 2;

  for (const node of layout.nodes) {
    const classes = ['treap-node'];
    if (node.partition === 'left') classes.push('is-left');
    if (node.partition === 'right') classes.push('is-right');
    if (traceKeys.has(node.key)) classes.push('is-traced');
    if (highlightKeys.has(node.key)) classes.push('is-hit');
    if (node.depth === 0) classes.push('is-root');

    const g = svgEl('g', {
      class: classes.join(' '),
      transform: `translate(${node.x}, ${node.y})`,
      'data-key': String(node.key),
      tabindex: '0',
      role: 'button',
      'aria-label': `Key ${node.key}, Priority ${node.priority}, Subtree size ${node.size}${node.value ? `, ${node.value}` : ''}`,
    });

    // Outer node card
    g.appendChild(
      svgEl('rect', {
        x: -halfW,
        y: -halfH,
        width: cardW,
        height: cardH,
        rx: 12,
        class: 'node-card',
      })
    );

    // Dual-badge top strip: BST Key (left) | Heap Priority (right)
    const badgeH = compact ? 22 : 24;
    const badgeY = -halfH + 4;
    const gap = 3;
    const keyW = (cardW - 10 - gap) * 0.5;
    const priW = keyW;

    g.appendChild(
      svgEl('rect', {
        x: -halfW + 4,
        y: badgeY,
        width: keyW,
        height: badgeH,
        rx: 6,
        class: 'badge-key-bg',
      })
    );
    const keyText = svgEl('text', {
      x: -halfW + 4 + keyW / 2,
      y: badgeY + badgeH / 2 + 4,
      class: 'badge-key-text',
      'text-anchor': 'middle',
    });
    keyText.textContent = `K:${node.key}`;
    g.appendChild(keyText);

    g.appendChild(
      svgEl('rect', {
        x: -halfW + 4 + keyW + gap,
        y: badgeY,
        width: priW,
        height: badgeH,
        rx: 6,
        class: 'badge-pri-bg',
      })
    );
    const priText = svgEl('text', {
      x: -halfW + 4 + keyW + gap + priW / 2,
      y: badgeY + badgeH / 2 + 4,
      class: 'badge-pri-text',
      'text-anchor': 'middle',
    });
    priText.textContent = `P:${node.priority}`;
    g.appendChild(priText);

    // Value / rank subtitle
    const subText = svgEl('text', {
      x: 0,
      y: halfH - (compact ? 11 : 13),
      class: 'node-sub-text',
      'text-anchor': 'middle',
    });
    subText.textContent = node.value ? truncateText(node.value, compact ? 13 : 16) : `rank #${node.rank}`;
    g.appendChild(subText);

    // Subtree size pill floating on bottom-right corner
    const pillLabel = `sz:${node.size}`;
    const pillW = Math.max(36, pillLabel.length * 6.4 + 10);
    const pillH = 17;
    const pillX = halfW - pillW + 6;
    const pillY = halfH - pillH / 2 - 1;
    g.appendChild(
      svgEl('rect', {
        x: pillX,
        y: pillY,
        width: pillW,
        height: pillH,
        rx: 8.5,
        class: 'size-pill-bg',
      })
    );
    const pillText = svgEl('text', {
      x: pillX + pillW / 2,
      y: pillY + 12,
      class: 'size-pill-text',
      'text-anchor': 'middle',
    });
    pillText.textContent = pillLabel;
    g.appendChild(pillText);

    nodesGroup.appendChild(g);
  }
  frag.appendChild(nodesGroup);

  svgNode.replaceChildren(frag);
  return layout;
}

function initBrowserApp() {
  const root = document.querySelector('[data-treap-store]');
  if (!root) return;

  const treap = new EcommerceStoreTreap({
    heapMode: 'max',
    rng: createSeededRng(20267887),
    priorityRange: 100,
  });

  // State
  let activeSplit = null; // { threshold, left, right }
  let highlightKeys = new Set();
  let traceKeys = new Set();
  let traceEdges = new Set();
  let randomSeq = 1;
  const logEntries = [];

  // DOM handles
  const el = (id) => document.getElementById(id);
  const statusBanner = el('treap-status');
  const statusMsg = el('treap-status-msg');
  const keyInput = el('treap-key-input');
  const priorityInput = el('treap-priority-input');
  const valueInput = el('treap-value-input');
  const kthInput = el('treap-kth-input');
  const kthResult = el('treap-kth-result');
  const splitInput = el('treap-split-input');
  const splitSummary = el('treap-split-summary');
  const mergeBtn = el('treap-merge-btn');
  const clearSplitBtn = el('treap-clear-split-btn');
  const modeMaxBtn = el('treap-mode-max');
  const modeMinBtn = el('treap-mode-min');
  const mainSvg = el('treap-svg');
  const emptyState = el('treap-empty-state');
  const partitionStrip = el('treap-partition-strip');
  const leftMeta = el('treap-left-meta');
  const leftSvg = el('treap-left-svg');
  const rightMeta = el('treap-right-meta');
  const rightSvg = el('treap-right-svg');
  const inorderBody = el('treap-inorder-body');
  const inorderMeta = el('treap-inorder-meta');
  const logList = el('treap-log-list');
  const traceList = el('treap-trace-list');
  const traceMeta = el('treap-trace-meta');

  function setStatus(msg, tone = 'info') {
    if (statusBanner) statusBanner.dataset.tone = tone;
    if (statusMsg) statusMsg.textContent = msg;
  }

  function pushLog(action, message) {
    logEntries.unshift({ action, message, time: new Date().toLocaleTimeString() });
    if (logEntries.length > 24) logEntries.pop();
    if (!logList) return;
    const frag = document.createDocumentFragment();
    for (const entry of logEntries) {
      const li = document.createElement('li');
      const tag = document.createElement('span');
      tag.className = `log-tag tag-${entry.action}`;
      tag.textContent = entry.action.toUpperCase();
      const body = document.createElement('span');
      body.className = 'log-msg';
      body.textContent = entry.message;
      const time = document.createElement('span');
      time.className = 'log-time';
      time.textContent = entry.time;
      li.append(tag, body, time);
      frag.appendChild(li);
    }
    logList.replaceChildren(frag);
  }

  function computeTraceSets(trace) {
    traceKeys = new Set();
    traceEdges = new Set();
    const visited = [];
    for (const step of trace) {
      if (step.action !== 'miss') {
        traceKeys.add(step.key);
        if (visited.length > 0) {
          const prev = visited[visited.length - 1];
          if (prev !== step.key) {
            traceEdges.add(`${prev}->${step.key}`);
          }
        }
        visited.push(step.key);
      }
    }
  }

  function renderTrace(trace) {
    if (!traceList || !traceMeta) return;
    traceMeta.textContent = `${trace.length} step${trace.length === 1 ? '' : 's'}`;
    if (trace.length === 0) {
      const li = document.createElement('li');
      li.className = 'trace-empty';
      li.textContent = 'Run an insert, erase, find, k-th, split, or merge operation to view its execution trace.';
      traceList.replaceChildren(li);
      return;
    }
    const frag = document.createDocumentFragment();
    for (const step of trace) {
      const li = document.createElement('li');
      li.className = `trace-item action-${step.action}`;
      li.textContent = step.detail;
      frag.appendChild(li);
    }
    traceList.replaceChildren(frag);
  }

  function renderMetrics(report) {
    const n = treap.size;
    const h = treap.height();
    const expH = treap.expectedHeight();

    el('metric-nodes').textContent = `${n} Node${n === 1 ? '' : 's'}`;
    const minItem = treap.min();
    const maxItem = treap.max();
    el('metric-nodes-sub').textContent =
      minItem && maxItem ? `keys [${minItem.key} .. ${maxItem.key}]` : 'empty index';

    el('metric-height').textContent = `h = ${h}`;
    el('metric-height-sub').textContent =
      n === 0 ? 'expected 0' : `expected ~${expH} (2 ln n)`;

    el('metric-heap-mode').textContent = treap.heapMode === 'max' ? 'Max-Heap' : 'Min-Heap';
    el('metric-heap-mode-sub').textContent =
      treap.heapMode === 'max' ? 'parent.P >= child.P' : 'parent.P <= child.P';

    el('metric-invariants').textContent = report.valid ? 'ALL VALID' : 'VIOLATION';
    el('metric-invariants').dataset.state = report.valid ? 'ok' : 'err';
    el('metric-invariants-sub').textContent =
      `BST ${report.bstValid ? '✓' : '✗'} · Heap ${report.heapValid ? '✓' : '✗'} · Size ${report.sizeValid ? '✓' : '✗'}`;

    el('metric-ops').textContent = `${treap.stats.operations} Ops`;
    el('metric-ops-sub').textContent =
      `${treap.stats.rotations} rot · ${treap.stats.splits} split · ${treap.stats.merges} merge`;
  }

  function renderInorderTable() {
    if (!inorderBody || !inorderMeta) return;
    const rows = treap.inOrder();
    inorderMeta.textContent = `${rows.length} sorted entr${rows.length === 1 ? 'y' : 'ies'}`;
    if (rows.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.className = 'table-empty';
      td.textContent = 'No keys indexed. Insert a key or load the Nexus Store preset.';
      tr.appendChild(td);
      inorderBody.replaceChildren(tr);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const row of rows) {
      const tr = document.createElement('tr');
      tr.dataset.key = String(row.key);
      if (highlightKeys.has(row.key)) tr.classList.add('row-hit');
      if (activeSplit) {
        tr.classList.add(row.key <= activeSplit.threshold ? 'row-left' : 'row-right');
      }

      const cells = [
        `#${row.rank}`,
        String(row.key),
        String(row.priority),
        row.value || '—',
        String(row.size),
      ];
      for (const val of cells) {
        const td = document.createElement('td');
        td.textContent = val;
        tr.appendChild(td);
      }
      tr.addEventListener('click', () => {
        keyInput.value = String(row.key);
        priorityInput.value = String(row.priority);
        valueInput.value = row.value || '';
        highlightKeys = new Set([row.key]);
        setStatus(`Selected K:${row.key} (rank #${row.rank}, P:${row.priority}, sz:${row.size}).`, 'info');
        renderAll();
      });
      frag.appendChild(tr);
    }
    inorderBody.replaceChildren(frag);
  }

  function renderSplitPanel() {
    if (!partitionStrip) return;
    if (!activeSplit) {
      partitionStrip.hidden = true;
      mergeBtn.disabled = true;
      clearSplitBtn.disabled = true;
      splitSummary.textContent = 'No active split. Enter a threshold to partition into <= T and > T.';
      return;
    }

    const { threshold, left, right } = activeSplit;
    partitionStrip.hidden = false;
    mergeBtn.disabled = false;
    clearSplitBtn.disabled = false;

    const lMin = left.min();
    const lMax = left.max();
    const rMin = right.min();
    const rMax = right.max();

    leftMeta.textContent = `${left.size} node${left.size === 1 ? '' : 's'}${lMin && lMax ? ` · [${lMin.key} .. ${lMax.key}]` : ' · empty'}`;
    rightMeta.textContent = `${right.size} node${right.size === 1 ? '' : 's'}${rMin && rMax ? ` · [${rMin.key} .. ${rMax.key}]` : ' · empty'}`;
    splitSummary.textContent = `Active split at T=${threshold} — LEFT: ${left.size} (<= ${threshold}) · RIGHT: ${right.size} (> ${threshold})`;

    renderTreapSvg(leftSvg, left, {
      compact: true,
      highlightKeys,
      emptyText: `Empty (no keys <= ${threshold})`,
    });
    renderTreapSvg(rightSvg, right, {
      compact: true,
      highlightKeys,
      emptyText: `Empty (no keys > ${threshold})`,
    });
  }

  function renderAll() {
    const report = treap.validateInvariants();
    renderMetrics(report);

    modeMaxBtn.setAttribute('aria-pressed', String(treap.heapMode === 'max'));
    modeMinBtn.setAttribute('aria-pressed', String(treap.heapMode === 'min'));

    if (emptyState) {
      emptyState.hidden = !treap.isEmpty;
    }

    renderTreapSvg(mainSvg, treap, {
      splitThreshold: activeSplit ? activeSplit.threshold : null,
      highlightKeys,
      traceKeys,
      traceEdges,
    });

    // Click & keyboard handler on rendered nodes to pre-fill form inputs
    mainSvg.querySelectorAll('.treap-node').forEach((nodeEl) => {
      const focusNode = () => {
        const k = Number(nodeEl.getAttribute('data-key'));
        const entry = treap.find(k);
        if (!entry) return;
        keyInput.value = String(entry.key);
        priorityInput.value = String(entry.priority);
        valueInput.value = entry.value || '';
        highlightKeys = new Set([entry.key]);
        computeTraceSets(treap.lastTrace);
        renderTrace(treap.lastTrace);
        setStatus(`Focused K:${entry.key} (P:${entry.priority}, sz:${entry.size}).`, 'info');
        renderAll();
      };
      nodeEl.addEventListener('click', focusNode);
      nodeEl.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          focusNode();
        }
      });
    });

    renderSplitPanel();
    renderInorderTable();
    renderTrace(treap.lastTrace);
  }

  function parseNumericInput(inputEl, label, required = true) {
    const raw = inputEl.value.trim();
    if (raw === '') {
      if (!required) return undefined;
      throw new Error(`Please enter a numeric ${label}.`);
    }
    const num = Number(raw);
    if (!Number.isFinite(num)) {
      throw new Error(`${label} must be a finite number.`);
    }
    return num;
  }

  function loadPresets() {
    treap.clear();
    activeSplit = null;
    for (const item of ECOMMERCE_STORE_PRESETS) {
      treap.insert(item.key, item.priority, item.value);
    }
    highlightKeys = treap.root ? new Set([treap.root.key]) : new Set();
    traceKeys = new Set();
    traceEdges = new Set();
    if (splitInput) splitInput.value = '420';
    if (kthInput) kthInput.value = '4';
    pushLog('preset', `Loaded ${ECOMMERCE_STORE_PRESETS.length} Nexus Store SKU nodes.`);
    setStatus(`Loaded ${ECOMMERCE_STORE_PRESETS.length} catalog nodes in ${treap.heapMode}-heap mode.`, 'ok');
    renderAll();
  }

  // Event listeners
  el('treap-insert-btn')?.addEventListener('click', () => {
    try {
      const key = parseNumericInput(keyInput, 'key', true);
      const priority = parseNumericInput(priorityInput, 'priority', false);
      const label = valueInput.value.trim() || undefined;
      activeSplit = null;
      const res = treap.insert(key, priority, label);
      highlightKeys = new Set([res.key]);
      computeTraceSets(treap.lastTrace);
      const verb = res.inserted ? 'Inserted' : 'Updated';
      pushLog('insert', `${verb} K:${res.key} P:${res.priority}${res.value ? ` (${res.value})` : ''}`);
      setStatus(`${verb} K:${res.key} with priority ${res.priority}. Total nodes: ${res.size}.`, 'ok');
      renderAll();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  el('treap-find-btn')?.addEventListener('click', () => {
    try {
      const key = parseNumericInput(keyInput, 'key', true);
      const found = treap.find(key);
      computeTraceSets(treap.lastTrace);
      if (found) {
        const rank = treap.rankOf(key);
        highlightKeys = new Set([found.key]);
        pushLog('find', `Found K:${found.key} at rank #${rank} (P:${found.priority})`);
        setStatus(`Found K:${found.key} — P:${found.priority}, rank #${rank}, subtree sz:${found.size}.`, 'ok');
      } else {
        highlightKeys = new Set();
        pushLog('find', `Key ${key} not found.`);
        setStatus(`Key ${key} is not in the treap.`, 'warn');
      }
      renderAll();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  el('treap-erase-btn')?.addEventListener('click', () => {
    try {
      const key = parseNumericInput(keyInput, 'key', true);
      activeSplit = null;
      const removed = treap.erase(key);
      highlightKeys = new Set();
      computeTraceSets(treap.lastTrace);
      if (removed) {
        pushLog('erase', `Erased K:${key} (${treap.size} remaining)`);
        setStatus(`Erased key ${key} and re-balanced via heap rotations.`, 'ok');
      } else {
        pushLog('erase', `Erase missed: key ${key} absent`);
        setStatus(`Key ${key} was not present in the index.`, 'warn');
      }
      renderAll();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  el('treap-kth-btn')?.addEventListener('click', () => {
    try {
      const k = parseNumericInput(kthInput, 'rank k', true);
      const hit = treap.kthElement(k);
      computeTraceSets(treap.lastTrace);
      if (hit) {
        highlightKeys = new Set([hit.key]);
        kthResult.textContent = `Rank #${hit.rank} → K:${hit.key} · P:${hit.priority} · ${hit.value || '—'} (sz:${hit.size})`;
        pushLog('kth', `k=${k} -> K:${hit.key} (P:${hit.priority})`);
        setStatus(`k-th lookup (#${k}) matched K:${hit.key} in ${treap.lastTrace.length} step(s).`, 'ok');
      } else {
        highlightKeys = new Set();
        kthResult.textContent = `Rank #${k} out of range (valid: 1..${treap.size}).`;
        pushLog('kth', `k=${k} out of bounds (n=${treap.size})`);
        setStatus(`Rank k=${k} is invalid. Enter an integer from 1 to ${treap.size}.`, 'warn');
      }
      renderAll();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  el('treap-split-btn')?.addEventListener('click', () => {
    try {
      const threshold = parseNumericInput(splitInput, 'split threshold', true);
      activeSplit = treap.split(threshold);
      highlightKeys = new Set();
      computeTraceSets(treap.lastTrace);
      pushLog(
        'split',
        `Split at T=${threshold} -> Left(${activeSplit.left.size}), Right(${activeSplit.right.size})`
      );
      setStatus(
        `Split preview active at T=${threshold}: ${activeSplit.left.size} left (<= T), ${activeSplit.right.size} right (> T).`,
        'ok'
      );
      renderAll();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  mergeBtn?.addEventListener('click', () => {
    if (!activeSplit) return;
    try {
      const beforeSnap = treap.toSnapshot();
      const merged = treap.merge(activeSplit.left, activeSplit.right);
      const parityOk = snapshotsEqual(beforeSnap, merged.toSnapshot());
      const threshold = activeSplit.threshold;
      treap.root = merged.root;
      activeSplit = null;
      highlightKeys = new Set();
      computeTraceSets(treap.lastTrace);
      pushLog(
        'merge',
        `Merged partitions from T=${threshold} (roundtrip parity: ${parityOk ? 'EXACT' : 'DIFF'})`
      );
      setStatus(
        parityOk
          ? `Merged Left & Right partitions — exact structural roundtrip parity verified!`
          : 'Merged Left & Right partitions.',
        parityOk ? 'ok' : 'warn'
      );
      renderAll();
    } catch (err) {
      setStatus(err.message, 'error');
    }
  });

  clearSplitBtn?.addEventListener('click', () => {
    activeSplit = null;
    traceKeys = new Set();
    traceEdges = new Set();
    setStatus('Cleared split boundary highlight.', 'info');
    renderAll();
  });

  modeMaxBtn?.addEventListener('click', () => {
    if (treap.heapMode === 'max') return;
    activeSplit = null;
    treap.setHeapMode('max');
    highlightKeys = new Set();
    traceKeys = new Set();
    traceEdges = new Set();
    pushLog('mode', 'Rebuilt treap in Max-Heap mode (parent.P >= child.P)');
    setStatus('Switched to Max-Heap mode and re-verified invariants.', 'ok');
    renderAll();
  });

  modeMinBtn?.addEventListener('click', () => {
    if (treap.heapMode === 'min') return;
    activeSplit = null;
    treap.setHeapMode('min');
    highlightKeys = new Set();
    traceKeys = new Set();
    traceEdges = new Set();
    pushLog('mode', 'Rebuilt treap in Min-Heap mode (parent.P <= child.P)');
    setStatus('Switched to Min-Heap mode and re-verified invariants.', 'ok');
    renderAll();
  });

  el('treap-preset-btn')?.addEventListener('click', loadPresets);

  el('treap-random-btn')?.addEventListener('click', () => {
    activeSplit = null;
    let candidate = Math.floor(treap._rng() * 980) + 10;
    let guard = 0;
    while (treap.has(candidate) && guard < 30) {
      candidate = Math.floor(treap._rng() * 980) + 10;
      guard += 1;
    }
    const label = RANDOM_CATALOG_LABELS[randomSeq % RANDOM_CATALOG_LABELS.length];
    randomSeq += 1;
    const res = treap.insert(candidate, undefined, label);
    highlightKeys = new Set([res.key]);
    computeTraceSets(treap.lastTrace);
    pushLog('insert', `Random insert K:${res.key} P:${res.priority} (${res.value})`);
    setStatus(`Inserted random item K:${res.key} (P:${res.priority}).`, 'ok');
    renderAll();
  });

  el('treap-verify-btn')?.addEventListener('click', () => {
    const report = treap.validateInvariants();
    if (report.valid) {
      pushLog('verify', `Invariants PASS (n=${report.count}, h=${report.height}, mode=${treap.heapMode})`);
      setStatus(
        `All invariants passed: BST ✓, ${treap.heapMode}-Heap ✓, Subtree Sizes ✓, Acyclic ✓ (${report.count} nodes).`,
        'ok'
      );
    } else {
      pushLog('verify', `Invariants FAIL: ${report.violations[0]}`);
      setStatus(`Invariant violation: ${report.violations.join('; ')}`, 'error');
    }
    renderMetrics(report);
  });

  el('treap-clear-btn')?.addEventListener('click', () => {
    treap.clear();
    activeSplit = null;
    highlightKeys = new Set();
    traceKeys = new Set();
    traceEdges = new Set();
    kthResult.textContent = 'Enter a 1-based rank k to locate an element in O(log n).';
    pushLog('clear', 'Cleared all nodes from the treap.');
    setStatus('Treap cleared. Insert keys or load the catalog preset.', 'info');
    renderAll();
  });

  loadPresets();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBrowserApp, { once: true });
  } else {
    initBrowserApp();
  }
}
