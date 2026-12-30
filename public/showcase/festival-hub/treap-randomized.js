/**
 * Festival Hub (Pulse Wave 2026) — Randomized Treap Balanced Index
 *
 * Self-contained in-memory Treap (BST on key + Min/Max-Heap on priority)
 * supporting expected O(log n) insert, erase, split, merge, rank, rangeCount,
 * and 1-indexed k-th order statistic queries with exact subtree-size tracking.
 *
 * Uses iterative spine-based split, merge, and invariant verification to avoid
 * call-stack overflow even under adversarial deterministic priorities, and uses
 * exact `<` / `<=` partitioning to eliminate floating-point epsilon hazards.
 */

const VALID_HEAP_MODES = new Set(['max', 'min']);
const MAX_RANDOM_PRIORITY = 99999;
const MAX_LOG_ENTRIES = 28;
const SVG_NS = 'http://www.w3.org/2000/svg';

export const FESTIVAL_PRESET = Object.freeze([
  Object.freeze({ key: 104, priority: 44, label: 'GATE-A' }),
  Object.freeze({ key: 218, priority: 82, label: 'MAIN-VIP' }),
  Object.freeze({ key: 340, priority: 58, label: 'BASS-02' }),
  Object.freeze({ key: 475, priority: 96, label: 'APEX-DJ' }),
  Object.freeze({ key: 590, priority: 37, label: 'LASER-X' }),
  Object.freeze({ key: 712, priority: 88, label: 'PULSE-01' }),
  Object.freeze({ key: 845, priority: 65, label: 'ECHO-09' }),
  Object.freeze({ key: 960, priority: 29, label: 'NEON-Z' }),
]);

const EXTRA_SLOT_LABELS = Object.freeze([
  'SUB-03', 'WAVE-4', 'SYNTH-7', 'DOME-E', 'VIP-08', 'DECK-2',
  'VOID-5', 'GLOW-1', 'RIFT-6', 'AMP-11', 'FLUX-9', 'BEAT-3',
  'CORE-8', 'KICK-4', 'DROP-7', 'ZONE-C',
]);

function normalizeNumber(value) {
  return value === 0 ? 0 : value;
}

function assertFiniteNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number.`);
  }
  return normalizeNumber(value);
}

function minKeyOf(node) {
  let curr = node;
  while (curr.left) curr = curr.left;
  return curr.key;
}

function maxKeyOf(node) {
  let curr = node;
  while (curr.right) curr = curr.right;
  return curr.key;
}

function computeHeight(node) {
  if (!node) return 0;
  let maxDepth = 0;
  const stack = [{ node, depth: 1 }];
  const visited = new Set();
  while (stack.length > 0) {
    const { node: curr, depth } = stack.pop();
    if (visited.has(curr)) continue;
    visited.add(curr);
    if (depth > maxDepth) maxDepth = depth;
    if (curr.left) stack.push({ node: curr.left, depth: depth + 1 });
    if (curr.right) stack.push({ node: curr.right, depth: depth + 1 });
  }
  return maxDepth;
}

export class TreapNode {
  /**
   * @param {number} key
   * @param {number} priority
   * @param {string | null} [label=null]
   */
  constructor(key, priority, label = null) {
    this.key = normalizeNumber(key);
    this.priority = normalizeNumber(priority);
    this.label = label;
    this.size = 1;
    this.left = null;
    this.right = null;
  }
}

export class FestivalHubTreap {
  /**
   * @param {object} [options]
   * @param {'max' | 'min'} [options.heapMode='max'] Heap priority ordering.
   * @param {() => number} [options.rng=Math.random] PRNG returning finite numbers.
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
    this.stats = {
      inserts: 0,
      updates: 0,
      erases: 0,
      splits: 0,
      merges: 0,
      kthQueries: 0,
      finds: 0,
    };
  }

  get size() {
    return this._nodeSize(this.root);
  }

  get height() {
    return computeHeight(this.root);
  }

  _nodeSize(node) {
    return node ? node.size : 0;
  }

  _pull(node) {
    if (node) {
      node.size = 1 + this._nodeSize(node.left) + this._nodeSize(node.right);
    }
    return node;
  }

  _nextPriority() {
    const raw = assertFiniteNumber(this._rng(), 'rng() priority');
    if (raw >= 0 && raw < 1) {
      return Math.floor(raw * MAX_RANDOM_PRIORITY) + 1;
    }
    return raw;
  }

  _leftTakesTop(left, right) {
    return this.heapMode === 'max'
      ? left.priority >= right.priority
      : left.priority <= right.priority;
  }

  _heapOrderHolds(parentPriority, childPriority) {
    return this.heapMode === 'max'
      ? parentPriority >= childPriority
      : parentPriority <= childPriority;
  }

  /**
   * Iterative spine split partitioning `node` into `[matching, nonMatching]`
   * where every key satisfying `goesLeft(key)` lands in the left treap.
   */
  _splitByPredicate(node, goesLeft) {
    if (!node) return [null, null];

    const leftSpine = [];
    const rightSpine = [];
    let curr = node;

    while (curr) {
      if (goesLeft(curr.key)) {
        leftSpine.push(curr);
        curr = curr.right;
      } else {
        rightSpine.push(curr);
        curr = curr.left;
      }
    }

    let leftRoot = null;
    for (let i = leftSpine.length - 1; i >= 0; i -= 1) {
      const parent = leftSpine[i];
      parent.right = leftRoot;
      this._pull(parent);
      leftRoot = parent;
    }

    let rightRoot = null;
    for (let i = rightSpine.length - 1; i >= 0; i -= 1) {
      const parent = rightSpine[i];
      parent.left = rightRoot;
      this._pull(parent);
      rightRoot = parent;
    }

    return [leftRoot, rightRoot];
  }

  _splitLessThan(key, node) {
    return this._splitByPredicate(node, (k) => k < key);
  }

  _splitLessOrEqual(key, node) {
    return this._splitByPredicate(node, (k) => k <= key);
  }

  _mergeUnchecked(left, right) {
    if (!left) return right ?? null;
    if (!right) return left;

    const frames = [];
    let l = left;
    let r = right;

    while (l && r) {
      if (this._leftTakesTop(l, r)) {
        frames.push({ node: l, side: 'right' });
        l = l.right;
      } else {
        frames.push({ node: r, side: 'left' });
        r = r.left;
      }
    }

    let merged = l ?? r;
    for (let i = frames.length - 1; i >= 0; i -= 1) {
      const frame = frames[i];
      if (frame.side === 'right') {
        frame.node.right = merged;
      } else {
        frame.node.left = merged;
      }
      this._pull(frame.node);
      merged = frame.node;
    }
    return merged;
  }

  /**
   * Splits `node` (defaults to `this.root`) in expected O(log n) time into
   * `[left, right]` with `left <= key` and `right > key`.
   *
   * When splitting `this.root`, ownership transfers to the returned pair and
   * `this.root` is cleared to `null` until re-merged or reassigned.
   */
  split(key, node = this.root) {
    const cleanKey = assertFiniteNumber(key, 'key');
    const isRootSplit = node === this.root;
    const [left, right] = this._splitLessOrEqual(cleanKey, node ?? null);
    if (isRootSplit) {
      this.root = null;
    }
    this.stats.splits += 1;
    return [left, right];
  }

  /**
   * Merges two strictly key-ordered treaps (`max(left) < min(right)`) in
   * expected O(log n) time, preserving heap order and exact subtree sizes.
   */
  merge(left, right) {
    if (!left) return right ?? null;
    if (!right) return left;
    if (left === right) {
      throw new RangeError('Cannot merge a treap with itself.');
    }
    if (maxKeyOf(left) >= minKeyOf(right)) {
      throw new RangeError(
        'Cannot merge treaps: every key in left must be strictly less than every key in right.',
      );
    }
    this.stats.merges += 1;
    return this._mergeUnchecked(left, right);
  }

  /**
   * Inserts a key (or updates an existing key's priority/label) in expected
   * O(log n) time.
   */
  insert(key, priority = undefined, label = undefined) {
    const cleanKey = assertFiniteNumber(key, 'key');
    const cleanPriority =
      priority === undefined || priority === null
        ? this._nextPriority()
        : assertFiniteNumber(priority, 'priority');

    const [less, eqOrGreater] = this._splitLessThan(cleanKey, this.root);
    const [existing, greater] = this._splitLessOrEqual(cleanKey, eqOrGreater);
    const updated = existing !== null;
    const resolvedLabel =
      label === undefined || label === null
        ? existing
          ? existing.label
          : null
        : String(label).trim() || null;

    const node = new TreapNode(cleanKey, cleanPriority, resolvedLabel);
    this.root = this._mergeUnchecked(this._mergeUnchecked(less, node), greater);

    if (updated) {
      this.stats.updates += 1;
    } else {
      this.stats.inserts += 1;
    }

    return {
      key: node.key,
      priority: node.priority,
      label: node.label,
      size: this.size,
      updated,
    };
  }

  /**
   * Deletes `key` if present in expected O(log n) time.
   * Returns `true` if removed, `false` otherwise.
   */
  erase(key) {
    const cleanKey = assertFiniteNumber(key, 'key');
    const [less, eqOrGreater] = this._splitLessThan(cleanKey, this.root);
    const [target, greater] = this._splitLessOrEqual(cleanKey, eqOrGreater);
    this.root = this._mergeUnchecked(less, greater);
    if (target !== null) {
      this.stats.erases += 1;
      return true;
    }
    return false;
  }

  /**
   * Returns the 1-indexed k-th smallest key in expected O(log n) time,
   * or `null` when `k` is out of bounds or not an integer.
   */
  kthElement(k, node = this.root) {
    const found = this.kthNode(k, node);
    return found ? found.key : null;
  }

  /**
   * Returns metadata for the 1-indexed k-th smallest node, or `null`.
   */
  kthNode(k, node = this.root) {
    return this.traceKth(k, node).match;
  }

  /**
   * Executes a 1-indexed k-th order lookup while recording visited keys.
   */
  traceKth(k, node = this.root) {
    this.stats.kthQueries += 1;
    const pathKeys = [];
    if (!node || typeof k !== 'number' || !Number.isInteger(k)) {
      return { match: null, pathKeys };
    }
    if (k < 1 || k > this._nodeSize(node)) {
      return { match: null, pathKeys };
    }

    let curr = node;
    let remaining = k;
    while (curr) {
      pathKeys.push(curr.key);
      const leftSize = this._nodeSize(curr.left);
      if (remaining === leftSize + 1) {
        return {
          match: {
            key: curr.key,
            priority: curr.priority,
            size: curr.size,
            label: curr.label,
            rank: k,
          },
          pathKeys,
        };
      }
      if (remaining <= leftSize) {
        curr = curr.left;
      } else {
        remaining -= leftSize + 1;
        curr = curr.right;
      }
    }
    return { match: null, pathKeys };
  }

  /**
   * Finds a node by key in expected O(log n) time.
   */
  find(key, node = this.root) {
    return this.traceFind(key, node).match;
  }

  /**
   * Executes a BST key lookup while recording visited keys.
   */
  traceFind(key, node = this.root) {
    const cleanKey = assertFiniteNumber(key, 'key');
    this.stats.finds += 1;
    const pathKeys = [];
    let curr = node;
    while (curr) {
      pathKeys.push(curr.key);
      if (cleanKey === curr.key) {
        return {
          match: {
            key: curr.key,
            priority: curr.priority,
            size: curr.size,
            label: curr.label,
          },
          pathKeys,
        };
      }
      curr = cleanKey < curr.key ? curr.left : curr.right;
    }
    return { match: null, pathKeys };
  }

  /**
   * Returns the 1-indexed sorted rank of `key`, or `-1` if absent.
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
    return -1;
  }

  _countByPredicate(goesRight, node = this.root) {
    let curr = node;
    let count = 0;
    while (curr) {
      if (goesRight(curr.key)) {
        count += this._nodeSize(curr.left) + 1;
        curr = curr.right;
      } else {
        curr = curr.left;
      }
    }
    return count;
  }

  /**
   * Counts keys inside the closed interval `[minKey, maxKey]` in O(log n).
   */
  rangeCount(minKey, maxKey, node = this.root) {
    const lo = assertFiniteNumber(minKey, 'minKey');
    const hi = assertFiniteNumber(maxKey, 'maxKey');
    if (lo > hi) return 0;
    const upToHi = this._countByPredicate((k) => k <= hi, node);
    const belowLo = this._countByPredicate((k) => k < lo, node);
    return upToHi - belowLo;
  }

  /**
   * Non-mutating preview of a split at `key` (`left <= key`, `right > key`).
   */
  inspectSplit(key, node = this.root) {
    const cleanKey = assertFiniteNumber(key, 'key');
    const entries = this.inOrder(node);
    const leftEntries = [];
    const rightEntries = [];
    for (const entry of entries) {
      if (entry.key <= cleanKey) {
        leftEntries.push(entry);
      } else {
        rightEntries.push(entry);
      }
    }
    return {
      threshold: cleanKey,
      leftCount: leftEntries.length,
      rightCount: rightEntries.length,
      leftMax: leftEntries.length > 0 ? leftEntries[leftEntries.length - 1].key : null,
      rightMin: rightEntries.length > 0 ? rightEntries[0].key : null,
      leftKeys: leftEntries.map((e) => e.key),
      rightKeys: rightEntries.map((e) => e.key),
    };
  }

  /**
   * Switches between `'max'` and `'min'` heap ordering and re-balances all
   * existing entries without changing keys, priorities, or labels.
   */
  setHeapMode(mode) {
    if (!VALID_HEAP_MODES.has(mode)) {
      throw new RangeError(`Invalid heapMode "${mode}". Expected "max" or "min".`);
    }
    if (this.heapMode === mode) return this.heapMode;
    const entries = this.inOrder(this.root);
    this.heapMode = mode;
    let rebuilt = null;
    for (const entry of entries) {
      rebuilt = this._mergeUnchecked(rebuilt, new TreapNode(entry.key, entry.priority, entry.label));
    }
    this.root = rebuilt;
    return this.heapMode;
  }

  /**
   * Removes all nodes from the treap.
   */
  clear() {
    this.root = null;
  }

  /**
   * Iterative in-order traversal returning sorted node snapshots.
   */
  inOrder(node = this.root) {
    const result = [];
    const stack = [];
    let curr = node;
    while (curr || stack.length > 0) {
      while (curr) {
        stack.push(curr);
        curr = curr.left;
      }
      curr = stack.pop();
      result.push({
        key: curr.key,
        priority: curr.priority,
        size: curr.size,
        label: curr.label,
      });
      curr = curr.right;
    }
    return result;
  }

  /**
   * Iteratively validates BST ordering, Min/Max-Heap ordering, exact subtree
   * sizes, and acyclicity.
   */
  verifyInvariants(node = this.root) {
    const errors = [];
    if (!node) {
      return { valid: true, errors, nodeCount: 0, height: 0, expectedHeight: 0 };
    }

    const visited = new Set();
    const order = [];
    const stack = [{ node, min: -Infinity, max: Infinity, parentPriority: null, depth: 1 }];
    let maxDepth = 0;

    while (stack.length > 0) {
      const frame = stack.pop();
      const curr = frame.node;
      if (visited.has(curr)) {
        errors.push(`Cycle detected at key ${curr.key}`);
        continue;
      }
      visited.add(curr);
      order.push(curr);
      if (frame.depth > maxDepth) maxDepth = frame.depth;

      if (!(curr.key > frame.min && curr.key < frame.max)) {
        errors.push(
          `BST violation at key ${curr.key}: expected (${frame.min}, ${frame.max})`,
        );
      }

      if (frame.parentPriority !== null && !this._heapOrderHolds(frame.parentPriority, curr.priority)) {
        errors.push(
          `${this.heapMode}-heap violation at key ${curr.key}: parent ${frame.parentPriority} vs child ${curr.priority}`,
        );
      }

      if (curr.right) {
        stack.push({
          node: curr.right,
          min: curr.key,
          max: frame.max,
          parentPriority: curr.priority,
          depth: frame.depth + 1,
        });
      }
      if (curr.left) {
        stack.push({
          node: curr.left,
          min: frame.min,
          max: curr.key,
          parentPriority: curr.priority,
          depth: frame.depth + 1,
        });
      }
    }

    const computedSizes = new Map();
    for (let i = order.length - 1; i >= 0; i -= 1) {
      const curr = order[i];
      const leftSize = curr.left ? (computedSizes.get(curr.left) ?? 0) : 0;
      const rightSize = curr.right ? (computedSizes.get(curr.right) ?? 0) : 0;
      const expectedSize = 1 + leftSize + rightSize;
      computedSizes.set(curr, expectedSize);
      if (curr.size !== expectedSize) {
        errors.push(
          `Subtree size mismatch at key ${curr.key}: stored ${curr.size}, actual ${expectedSize}`,
        );
      }
    }

    const nodeCount = order.length;
    const expectedHeight = nodeCount > 1 ? Math.round(2 * Math.log(nodeCount) * 10) / 10 : nodeCount;

    return {
      valid: errors.length === 0,
      errors,
      nodeCount,
      height: maxDepth,
      expectedHeight,
    };
  }
}

/* ============================================================================
 * Interactive Pulse Wave 2026 Visualizer (Browser-Only)
 * ============================================================================ */

function formatKey(value) {
  let text;
  if (Number.isInteger(value) && Math.abs(value) < 1e7) {
    text = String(value);
  } else {
    text = Number(value.toPrecision(5)).toString();
  }
  return text.length > 7 ? `${text.slice(0, 6)}…` : text;
}

function formatPriority(value) {
  const text = Number.isInteger(value) ? String(value) : value.toFixed(1);
  return text.length > 7 ? `${text.slice(0, 6)}…` : text;
}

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

function computeTreeLayout(root) {
  if (!root) {
    return { nodes: [], edges: [], width: 420, height: 180, nodeByKey: new Map() };
  }

  const NODE_W = 136;
  const NODE_H = 68;
  const SLOT_X = 154;
  const LEVEL_Y = 102;
  const PAD_X = 48;
  const PAD_Y = 52;

  const nodes = [];
  const edges = [];
  const nodeByKey = new Map();
  let xCursor = 0;
  let maxDepth = 0;

  const assign = (node, depth, parent) => {
    if (!node) return null;
    if (depth > maxDepth) maxDepth = depth;
    const leftEntry = assign(node.left, depth + 1, node);
    const x = PAD_X + NODE_W / 2 + xCursor * SLOT_X;
    const y = PAD_Y + NODE_H / 2 + depth * LEVEL_Y;
    const rank = xCursor + 1;
    xCursor += 1;

    const entry = { node, x, y, depth, rank, parent };
    nodes.push(entry);
    nodeByKey.set(node.key, entry);

    const rightEntry = assign(node.right, depth + 1, node);
    if (leftEntry) edges.push({ from: entry, to: leftEntry, side: 'left' });
    if (rightEntry) edges.push({ from: entry, to: rightEntry, side: 'right' });
    return entry;
  };

  assign(root, 0, null);

  const width = Math.max(420, PAD_X * 2 + Math.max(1, xCursor - 1) * SLOT_X + NODE_W);
  const height = Math.max(200, PAD_Y * 2 + maxDepth * LEVEL_Y + NODE_H);
  return { nodes, edges, width, height, nodeByKey, nodeW: NODE_W, nodeH: NODE_H, slotX: SLOT_X };
}

function initFestivalHubTreapUI() {
  const treap = new FestivalHubTreap({ heapMode: 'max' });

  const state = {
    splitActive: false,
    splitThreshold: null,
    splitLeft: null,
    splitRight: null,
    previewThreshold: null,
    highlightKey: null,
    highlightRank: null,
    highlightKind: null, // 'kth' | 'find' | 'insert'
    pathKeys: new Set(),
    extraLabelIdx: 0,
  };

  const dom = {
    modeToggle: document.getElementById('heap-mode-toggle'),
    invariantPill: document.getElementById('invariant-pill'),
    statSize: document.getElementById('stat-size'),
    statHeight: document.getElementById('stat-height'),
    statIdealHeight: document.getElementById('stat-ideal-height'),
    statRoot: document.getElementById('stat-root'),
    statOps: document.getElementById('stat-ops'),
    insertForm: document.getElementById('insert-form'),
    inputKey: document.getElementById('input-key'),
    inputPriority: document.getElementById('input-priority'),
    inputLabel: document.getElementById('input-label'),
    btnInsertRandom: document.getElementById('btn-insert-random'),
    targetForm: document.getElementById('target-form'),
    inputTargetKey: document.getElementById('input-target-key'),
    btnErase: document.getElementById('btn-erase'),
    btnFind: document.getElementById('btn-find'),
    kthForm: document.getElementById('kth-form'),
    inputKth: document.getElementById('input-kth'),
    kthResult: document.getElementById('kth-result'),
    splitForm: document.getElementById('split-form'),
    inputSplitKey: document.getElementById('input-split-key'),
    btnPreviewSplit: document.getElementById('btn-preview-split'),
    btnSplit: document.getElementById('btn-split'),
    btnMerge: document.getElementById('btn-merge'),
    btnClearPreview: document.getElementById('btn-clear-preview'),
    btnLoadPreset: document.getElementById('btn-load-preset'),
    btnStress: document.getElementById('btn-stress'),
    btnVerify: document.getElementById('btn-verify'),
    btnClear: document.getElementById('btn-clear'),
    vizModeLabel: document.getElementById('viz-mode-label'),
    vizContainer: document.getElementById('viz-container'),
    rangeSummary: document.getElementById('range-summary'),
    inorderStrip: document.getElementById('inorder-strip'),
    opLog: document.getElementById('op-log'),
  };

  if (!dom.vizContainer) return;

  function logEvent(message, tone = 'info') {
    const item = htmlEl('li', `log-entry log-${tone}`);
    const ts = new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    item.appendChild(htmlEl('span', 'log-time', ts));
    item.appendChild(htmlEl('span', 'log-msg', message));
    dom.opLog.prepend(item);
    while (dom.opLog.children.length > MAX_LOG_ENTRIES) {
      dom.opLog.lastElementChild.remove();
    }
  }

  function clearHighlight() {
    state.highlightKey = null;
    state.highlightRank = null;
    state.highlightKind = null;
    state.pathKeys.clear();
  }

  function ensureMerged(silent = false) {
    if (!state.splitActive) return;
    treap.root = treap.merge(state.splitLeft, state.splitRight);
    const oldT = state.splitThreshold;
    state.splitActive = false;
    state.splitLeft = null;
    state.splitRight = null;
    state.splitThreshold = null;
    if (!silent) {
      logEvent(`Auto-merged partitions from T = ${formatKey(oldT)} before mutating.`, 'info');
    }
  }

  function parseOptionalNumber(input) {
    const raw = input.value.trim();
    if (raw === '') return null;
    const num = Number(raw);
    return Number.isFinite(num) ? normalizeNumber(num) : NaN;
  }

  function nextExtraLabel() {
    const label = EXTRA_SLOT_LABELS[state.extraLabelIdx % EXTRA_SLOT_LABELS.length];
    state.extraLabelIdx += 1;
    return label;
  }

  function buildTreapSvg(root, roleLabel) {
    const layout = computeTreeLayout(root);
    if (!root) {
      const empty = htmlEl('div', 'treap-empty', `Empty ${roleLabel}`);
      return empty;
    }

    const svg = svgEl('svg', {
      class: 'treap-svg',
      viewBox: `0 0 ${layout.width} ${layout.height}`,
      width: layout.width,
      height: layout.height,
      role: 'img',
      'aria-label': `${roleLabel} with ${root.size} nodes`,
    });

    // Optional split-boundary curtain in unified preview mode
    if (roleLabel === 'unified' && state.previewThreshold !== null) {
      const t = state.previewThreshold;
      let maxLeftX = -Infinity;
      let minRightX = Infinity;
      let minX = Infinity;
      let maxX = -Infinity;

      for (const entry of layout.nodes) {
        if (entry.x < minX) minX = entry.x;
        if (entry.x > maxX) maxX = entry.x;
        if (entry.node.key <= t && entry.x > maxLeftX) maxLeftX = entry.x;
        if (entry.node.key > t && entry.x < minRightX) minRightX = entry.x;
      }

      let boundaryX;
      if (maxLeftX === -Infinity) {
        boundaryX = Math.max(12, minX - layout.slotX / 2);
      } else if (minRightX === Infinity) {
        boundaryX = Math.min(layout.width - 12, maxX + layout.slotX / 2);
      } else {
        boundaryX = (maxLeftX + minRightX) / 2;
      }

      svg.appendChild(svgEl('rect', {
        class: 'split-zone-left',
        x: 0,
        y: 0,
        width: Math.max(0, boundaryX),
        height: layout.height,
      }));
      svg.appendChild(svgEl('rect', {
        class: 'split-zone-right',
        x: boundaryX,
        y: 0,
        width: Math.max(0, layout.width - boundaryX),
        height: layout.height,
      }));
      svg.appendChild(svgEl('line', {
        class: 'split-curtain-line',
        x1: boundaryX,
        y1: 10,
        x2: boundaryX,
        y2: layout.height - 10,
      }));

      const badgeWidth = 104;
      const badgeX = Math.max(8, Math.min(layout.width - badgeWidth - 8, boundaryX - badgeWidth / 2));
      svg.appendChild(svgEl('rect', {
        class: 'split-curtain-pill',
        x: badgeX,
        y: 8,
        width: badgeWidth,
        height: 20,
        rx: 10,
      }));
      const pillText = svgEl('text', {
        class: 'split-curtain-text',
        x: badgeX + badgeWidth / 2,
        y: 22,
        'text-anchor': 'middle',
      });
      pillText.textContent = `T = ${formatKey(t)}`;
      svg.appendChild(pillText);
    }

    // Draw edges behind nodes
    const edgeGroup = svgEl('g', { class: 'treap-edges' });
    for (const edge of layout.edges) {
      const midY = (edge.from.y + edge.to.y) / 2;
      const d = `M ${edge.from.x} ${edge.from.y + 34} C ${edge.from.x} ${midY}, ${edge.to.x} ${midY}, ${edge.to.x} ${edge.to.y - 34}`;
      const isOnPath = state.pathKeys.has(edge.from.node.key) && state.pathKeys.has(edge.to.node.key);
      const crossesSplit =
        roleLabel === 'unified' &&
        state.previewThreshold !== null &&
        ((edge.from.node.key <= state.previewThreshold) !== (edge.to.node.key <= state.previewThreshold));

      const classes = ['treap-edge'];
      if (isOnPath) classes.push('is-path');
      if (crossesSplit) classes.push('is-cut');
      edgeGroup.appendChild(svgEl('path', { class: classes.join(' '), d }));
    }
    svg.appendChild(edgeGroup);

    // Draw dual-badge nodes
    const nodeGroup = svgEl('g', { class: 'treap-nodes' });
    for (const entry of layout.nodes) {
      const { node, x, y, rank } = entry;
      const classes = ['treap-node'];

      if (roleLabel === 'left') {
        classes.push('is-left-partition');
      } else if (roleLabel === 'right') {
        classes.push('is-right-partition');
      } else if (state.previewThreshold !== null) {
        classes.push(node.key <= state.previewThreshold ? 'is-left-partition' : 'is-right-partition');
      }

      if (state.pathKeys.has(node.key)) {
        classes.push('is-path');
      }
      if (state.highlightKey === node.key) {
        classes.push(`is-highlighted-${state.highlightKind || 'find'}`);
      }

      const labelText = node.label ? node.label.slice(0, 8) : `R#${rank}`;
      const g = svgEl('g', {
        class: classes.join(' '),
        transform: `translate(${x}, ${y})`,
        tabindex: '0',
        role: 'button',
        'data-key': String(node.key),
        'aria-label': `Key ${node.key}, Priority ${node.priority}, Subtree size ${node.size}, Label ${node.label || 'none'}`,
      });

      const title = svgEl('title');
      title.textContent = `Key: ${node.key} | Priority: ${node.priority} | Subtree: ${node.size}${node.label ? ` | ${node.label}` : ''}`;
      g.appendChild(title);

      g.appendChild(svgEl('rect', {
        class: 'node-card',
        x: -68,
        y: -34,
        width: 136,
        height: 68,
        rx: 10,
      }));

      // Top metadata row: Label + Subtree Size pill
      const meta = svgEl('text', {
        class: 'node-label',
        x: -58,
        y: -15,
      });
      meta.textContent = labelText;
      g.appendChild(meta);

      g.appendChild(svgEl('rect', {
        class: 'node-size-pill',
        x: 12,
        y: -27,
        width: 48,
        height: 17,
        rx: 8.5,
      }));
      const sizeText = svgEl('text', {
        class: 'node-size-text',
        x: 36,
        y: -15,
        'text-anchor': 'middle',
      });
      sizeText.textContent = `sz ${node.size}`;
      g.appendChild(sizeText);

      // Divider
      g.appendChild(svgEl('line', {
        class: 'node-divider',
        x1: -60,
        y1: -6,
        x2: 60,
        y2: -6,
      }));

      // Dual badge: BST Key
      g.appendChild(svgEl('rect', {
        class: 'badge-key-bg',
        x: -60,
        y: 0,
        width: 57,
        height: 26,
        rx: 6,
      }));
      const keyTag = svgEl('text', { class: 'badge-tag badge-key-tag', x: -53, y: 11 });
      keyTag.textContent = 'K';
      g.appendChild(keyTag);
      const keyVal = svgEl('text', {
        class: 'badge-val',
        x: -31,
        y: 20,
        'text-anchor': 'middle',
      });
      keyVal.textContent = formatKey(node.key);
      g.appendChild(keyVal);

      // Dual badge: Heap Priority
      g.appendChild(svgEl('rect', {
        class: 'badge-prio-bg',
        x: 3,
        y: 0,
        width: 57,
        height: 26,
        rx: 6,
      }));
      const prioTag = svgEl('text', { class: 'badge-tag badge-prio-tag', x: 10, y: 11 });
      prioTag.textContent = 'P';
      g.appendChild(prioTag);
      const prioVal = svgEl('text', {
        class: 'badge-val',
        x: 32,
        y: 20,
        'text-anchor': 'middle',
      });
      prioVal.textContent = formatPriority(node.priority);
      g.appendChild(prioVal);

      if (state.highlightKey === node.key && state.highlightKind === 'kth' && state.highlightRank !== null) {
        g.appendChild(svgEl('rect', {
          class: 'node-rank-flag',
          x: -62,
          y: -47,
          width: 44,
          height: 15,
          rx: 7.5,
        }));
        const flagText = svgEl('text', {
          class: 'node-rank-flag-text',
          x: -40,
          y: -36,
          'text-anchor': 'middle',
        });
        flagText.textContent = `#${state.highlightRank}`;
        g.appendChild(flagText);
      }

      const selectNode = () => {
        dom.inputKey.value = String(node.key);
        dom.inputPriority.value = String(node.priority);
        dom.inputLabel.value = node.label || '';
        dom.inputTargetKey.value = String(node.key);
        dom.inputSplitKey.value = String(node.key);
        logEvent(`Selected node K=${formatKey(node.key)}, P=${formatPriority(node.priority)}, sz=${node.size}.`, 'info');
      };

      g.addEventListener('click', selectNode);
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectNode();
        }
      });

      nodeGroup.appendChild(g);
    }
    svg.appendChild(nodeGroup);

    return svg;
  }

  function renderPane(title, subtitle, root, roleLabel) {
    const pane = htmlEl('div', `treap-pane treap-pane-${roleLabel}`);
    const header = htmlEl('div', 'treap-pane-header');
    header.appendChild(htmlEl('span', 'treap-pane-title', title));
    header.appendChild(htmlEl('span', 'treap-pane-meta', subtitle));
    pane.appendChild(header);

    const scroller = htmlEl('div', 'treap-canvas-scroll');
    scroller.appendChild(buildTreapSvg(root, roleLabel));
    pane.appendChild(scroller);
    return pane;
  }

  function renderInOrderStrip() {
    dom.inorderStrip.textContent = '';

    const activeThreshold = state.splitActive ? state.splitThreshold : state.previewThreshold;
    const entries = state.splitActive
      ? [...treap.inOrder(state.splitLeft), ...treap.inOrder(state.splitRight)]
      : treap.inOrder();

    if (entries.length === 0) {
      dom.inorderStrip.appendChild(htmlEl('span', 'strip-empty', 'No indexed keys yet — insert a node or load preset.'));
      return;
    }

    let insertedDivider = false;
    entries.forEach((entry, idx) => {
      if (activeThreshold !== null && !insertedDivider && entry.key > activeThreshold) {
        dom.inorderStrip.appendChild(htmlEl('span', 'strip-split-marker', `| T=${formatKey(activeThreshold)} |`));
        insertedDivider = true;
      }

      const chip = htmlEl('button', 'strip-chip');
      chip.type = 'button';
      if (activeThreshold !== null) {
        chip.classList.add(entry.key <= activeThreshold ? 'is-left' : 'is-right');
      }
      if (state.highlightKey === entry.key) {
        chip.classList.add('is-active');
      }

      chip.appendChild(htmlEl('span', 'chip-rank', `#${idx + 1}`));
      chip.appendChild(htmlEl('strong', 'chip-key', formatKey(entry.key)));
      chip.appendChild(htmlEl('span', 'chip-prio', `p:${formatPriority(entry.priority)}`));

      chip.addEventListener('click', () => {
        dom.inputKth.value = String(idx + 1);
        dom.inputTargetKey.value = String(entry.key);
        dom.inputSplitKey.value = String(entry.key);
      });

      dom.inorderStrip.appendChild(chip);
    });

    if (activeThreshold !== null && !insertedDivider) {
      dom.inorderStrip.appendChild(htmlEl('span', 'strip-split-marker', `| T=${formatKey(activeThreshold)} |`));
    }
  }

  function render() {
    const modeLabel = treap.heapMode.toUpperCase();
    dom.modeToggle.textContent = `Heap: ${modeLabel}`;
    dom.modeToggle.setAttribute('aria-pressed', String(treap.heapMode === 'min'));
    dom.btnMerge.disabled = !state.splitActive;

    const totalOps =
      treap.stats.inserts +
      treap.stats.updates +
      treap.stats.erases +
      treap.stats.splits +
      treap.stats.merges +
      treap.stats.kthQueries +
      treap.stats.finds;
    dom.statOps.textContent = String(totalOps);

    dom.vizContainer.textContent = '';

    if (state.splitActive) {
      const leftCheck = treap.verifyInvariants(state.splitLeft);
      const rightCheck = treap.verifyInvariants(state.splitRight);
      const totalNodes = leftCheck.nodeCount + rightCheck.nodeCount;
      const combinedHeight = Math.max(leftCheck.height, rightCheck.height);
      const idealHeight = totalNodes > 0 ? Math.ceil(Math.log2(totalNodes + 1)) : 0;
      const expectedHeight = totalNodes > 1 ? (2 * Math.log(totalNodes)).toFixed(1) : String(totalNodes);

      dom.statSize.textContent = String(totalNodes);
      dom.statHeight.textContent = String(combinedHeight);
      dom.statIdealHeight.textContent = `Ideal ${idealHeight} · E≈${expectedHeight}`;
      dom.statRoot.textContent = `Split (${leftCheck.nodeCount} | ${rightCheck.nodeCount})`;

      const valid = leftCheck.valid && rightCheck.valid;
      dom.invariantPill.textContent = valid ? `SPLIT ACTIVE · ${modeLabel}-HEAP OK` : 'INVARIANT ERROR';
      dom.invariantPill.className = `invariant-pill ${valid ? 'is-split' : 'is-error'}`;

      dom.vizModeLabel.textContent = `Split Active: L ≤ ${formatKey(state.splitThreshold)} | R > ${formatKey(state.splitThreshold)}`;
      dom.rangeSummary.textContent = `Left (≤ ${formatKey(state.splitThreshold)}): ${leftCheck.nodeCount} · Right (> ${formatKey(state.splitThreshold)}): ${rightCheck.nodeCount}`;

      dom.vizContainer.className = 'viz-container is-split-layout';
      dom.vizContainer.appendChild(
        renderPane(
          `Left Partition (≤ ${formatKey(state.splitThreshold)})`,
          `${leftCheck.nodeCount} nodes · h=${leftCheck.height}`,
          state.splitLeft,
          'left',
        ),
      );
      dom.vizContainer.appendChild(
        htmlEl('div', 'split-divider-bar', `SPLIT T = ${formatKey(state.splitThreshold)}`),
      );
      dom.vizContainer.appendChild(
        renderPane(
          `Right Partition (> ${formatKey(state.splitThreshold)})`,
          `${rightCheck.nodeCount} nodes · h=${rightCheck.height}`,
          state.splitRight,
          'right',
        ),
      );
    } else {
      const check = treap.verifyInvariants();
      const idealHeight = check.nodeCount > 0 ? Math.ceil(Math.log2(check.nodeCount + 1)) : 0;
      const expectedHeight = check.nodeCount > 1 ? (2 * Math.log(check.nodeCount)).toFixed(1) : String(check.nodeCount);

      dom.statSize.textContent = String(check.nodeCount);
      dom.statHeight.textContent = String(check.height);
      dom.statIdealHeight.textContent = `Ideal ${idealHeight} · E≈${expectedHeight}`;
      dom.statRoot.textContent = treap.root
        ? `${formatKey(treap.root.key)} / ${formatPriority(treap.root.priority)}`
        : '—';

      dom.invariantPill.textContent = check.valid ? `BST + ${modeLabel}-HEAP OK` : 'INVARIANT ERROR';
      dom.invariantPill.className = `invariant-pill ${check.valid ? 'is-valid' : 'is-error'}`;

      if (state.previewThreshold !== null) {
        const preview = treap.inspectSplit(state.previewThreshold);
        dom.vizModeLabel.textContent = `Split Preview: T = ${formatKey(state.previewThreshold)}`;
        dom.rangeSummary.textContent = `Left (≤ ${formatKey(state.previewThreshold)}): ${preview.leftCount} · Right (> ${formatKey(state.previewThreshold)}): ${preview.rightCount}`;
      } else {
        dom.vizModeLabel.textContent = `Unified ${modeLabel}-Heap Treap`;
        dom.rangeSummary.textContent = `Nodes: ${check.nodeCount} · Expected O(log n) height`;
      }

      dom.vizContainer.className = 'viz-container';
      dom.vizContainer.appendChild(
        renderPane(
          'Festival Hub Treap Index',
          `${check.nodeCount} nodes · h=${check.height}`,
          treap.root,
          'unified',
        ),
      );
    }

    renderInOrderStrip();
  }

  function loadPreset(announce = true) {
    state.splitActive = false;
    state.splitLeft = null;
    state.splitRight = null;
    state.splitThreshold = null;
    state.previewThreshold = null;
    clearHighlight();
    treap.clear();
    FESTIVAL_PRESET.forEach((item) => treap.insert(item.key, item.priority, item.label));
    dom.kthResult.textContent = 'Select rank k (1–8) to query order statistic.';
    if (announce) {
      logEvent(`Loaded ${FESTIVAL_PRESET.length} Pulse Wave 2026 stage-slot entries.`, 'success');
    }
    render();
  }

  // Event bindings
  dom.modeToggle.addEventListener('click', () => {
    ensureMerged(true);
    clearHighlight();
    const next = treap.heapMode === 'max' ? 'min' : 'max';
    treap.setHeapMode(next);
    logEvent(`Switched heap discipline to ${next.toUpperCase()}-HEAP and rebalanced.`, 'info');
    render();
  });

  dom.insertForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = parseOptionalNumber(dom.inputKey);
    if (key === null || Number.isNaN(key)) {
      logEvent('Insert aborted: enter a valid finite numeric key.', 'warn');
      return;
    }
    const priority = parseOptionalNumber(dom.inputPriority);
    if (Number.isNaN(priority)) {
      logEvent('Insert aborted: priority must be blank (random) or a finite number.', 'warn');
      return;
    }
    const label = dom.inputLabel.value.trim() || undefined;
    ensureMerged();
    const res = treap.insert(key, priority === null ? undefined : priority, label);
    clearHighlight();
    state.highlightKey = res.key;
    state.highlightKind = 'insert';
    logEvent(
      `${res.updated ? 'Updated' : 'Inserted'} K=${formatKey(res.key)}, P=${formatPriority(res.priority)}${res.label ? ` (${res.label})` : ''}.`,
      'success',
    );
    dom.inputKey.value = '';
    dom.inputPriority.value = '';
    dom.inputLabel.value = '';
    render();
  });

  dom.btnInsertRandom.addEventListener('click', () => {
    ensureMerged();
    let candidate = Math.floor(Math.random() * 980) + 10;
    let attempts = 0;
    while (treap.find(candidate) && attempts < 20) {
      candidate = Math.floor(Math.random() * 980) + 10;
      attempts += 1;
    }
    const prio = Math.floor(Math.random() * 99) + 1;
    const label = nextExtraLabel();
    const res = treap.insert(candidate, prio, label);
    clearHighlight();
    state.highlightKey = res.key;
    state.highlightKind = 'insert';
    logEvent(`Random insert K=${res.key}, P=${res.priority} (${label}).`, 'success');
    render();
  });

  dom.targetForm.addEventListener('submit', (e) => {
    e.preventDefault();
    dom.btnFind.click();
  });

  dom.btnErase.addEventListener('click', () => {
    const key = parseOptionalNumber(dom.inputTargetKey);
    if (key === null || Number.isNaN(key)) {
      logEvent('Erase aborted: enter a valid finite target key.', 'warn');
      return;
    }
    ensureMerged();
    const removed = treap.erase(key);
    clearHighlight();
    if (removed) {
      logEvent(`Erased K=${formatKey(key)} via split + merge.`, 'success');
    } else {
      logEvent(`Key K=${formatKey(key)} not found in treap.`, 'warn');
    }
    render();
  });

  dom.btnFind.addEventListener('click', () => {
    const key = parseOptionalNumber(dom.inputTargetKey);
    if (key === null || Number.isNaN(key)) {
      logEvent('Find aborted: enter a valid finite target key.', 'warn');
      return;
    }
    ensureMerged();
    const trace = treap.traceFind(key);
    clearHighlight();
    trace.pathKeys.forEach((pk) => state.pathKeys.add(pk));
    if (trace.match) {
      const rank = treap.rankOf(key);
      state.highlightKey = trace.match.key;
      state.highlightKind = 'find';
      logEvent(
        `Found K=${formatKey(trace.match.key)} (rank #${rank}, P=${formatPriority(trace.match.priority)}, steps=${trace.pathKeys.length}).`,
        'success',
      );
    } else {
      logEvent(`Key K=${formatKey(key)} absent (searched ${trace.pathKeys.length} node(s)).`, 'warn');
    }
    render();
  });

  dom.kthForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const k = parseOptionalNumber(dom.inputKth);
    if (k === null || !Number.isInteger(k)) {
      dom.kthResult.textContent = 'Enter a positive integer rank k.';
      logEvent('k-th lookup aborted: k must be an integer.', 'warn');
      return;
    }
    ensureMerged();
    const trace = treap.traceKth(k);
    clearHighlight();
    trace.pathKeys.forEach((pk) => state.pathKeys.add(pk));
    if (trace.match) {
      state.highlightKey = trace.match.key;
      state.highlightRank = trace.match.rank;
      state.highlightKind = 'kth';
      dom.kthResult.textContent = `#${k} → K=${formatKey(trace.match.key)} · P=${formatPriority(trace.match.priority)}${trace.match.label ? ` · ${trace.match.label}` : ''} (sz=${trace.match.size})`;
      logEvent(`k-th lookup #${k} returned K=${formatKey(trace.match.key)} in ${trace.pathKeys.length} step(s).`, 'success');
    } else {
      dom.kthResult.textContent = `Out of range (valid: 1–${treap.size}).`;
      logEvent(`k-th lookup #${k} out of bounds for size ${treap.size}.`, 'warn');
    }
    render();
  });

  dom.splitForm.addEventListener('submit', (e) => {
    e.preventDefault();
    dom.btnSplit.click();
  });

  dom.btnPreviewSplit.addEventListener('click', () => {
    const threshold = parseOptionalNumber(dom.inputSplitKey);
    if (threshold === null || Number.isNaN(threshold)) {
      logEvent('Split preview aborted: enter a valid threshold T.', 'warn');
      return;
    }
    if (state.splitActive) {
      ensureMerged(true);
    }
    state.previewThreshold = threshold;
    const preview = treap.inspectSplit(threshold);
    logEvent(
      `Preview split at T=${formatKey(threshold)}: Left=${preview.leftCount} (≤T), Right=${preview.rightCount} (>T).`,
      'info',
    );
    render();
  });

  dom.btnSplit.addEventListener('click', () => {
    const threshold = parseOptionalNumber(dom.inputSplitKey);
    if (threshold === null || Number.isNaN(threshold)) {
      logEvent('Split aborted: enter a valid threshold T.', 'warn');
      return;
    }
    if (state.splitActive) {
      ensureMerged(true);
    }
    clearHighlight();
    state.previewThreshold = null;
    const [left, right] = treap.split(threshold);
    state.splitActive = true;
    state.splitThreshold = threshold;
    state.splitLeft = left;
    state.splitRight = right;
    logEvent(
      `Split treap at T=${formatKey(threshold)} → Left(${left ? left.size : 0}) & Right(${right ? right.size : 0}).`,
      'success',
    );
    render();
  });

  dom.btnMerge.addEventListener('click', () => {
    if (!state.splitActive) return;
    const threshold = state.splitThreshold;
    treap.root = treap.merge(state.splitLeft, state.splitRight);
    state.splitActive = false;
    state.splitLeft = null;
    state.splitRight = null;
    state.splitThreshold = null;
    logEvent(`Merged Left & Right (from T=${formatKey(threshold)}) — parity restored (${treap.size} nodes).`, 'success');
    render();
  });

  dom.btnClearPreview.addEventListener('click', () => {
    state.previewThreshold = null;
    clearHighlight();
    logEvent('Cleared split preview and highlights.', 'info');
    render();
  });

  dom.btnLoadPreset.addEventListener('click', () => loadPreset(true));

  dom.btnStress.addEventListener('click', () => {
    ensureMerged();
    clearHighlight();
    let inserted = 0;
    for (let i = 0; i < 8; i += 1) {
      const k = Math.floor(Math.random() * 980) + 10;
      const p = Math.floor(Math.random() * 99) + 1;
      const res = treap.insert(k, p, nextExtraLabel());
      if (!res.updated) inserted += 1;
    }
    logEvent(`Stress burst complete: +${inserted} unique node(s) inserted (total ${treap.size}).`, 'success');
    render();
  });

  dom.btnVerify.addEventListener('click', () => {
    if (state.splitActive) {
      const lCheck = treap.verifyInvariants(state.splitLeft);
      const rCheck = treap.verifyInvariants(state.splitRight);
      const ok = lCheck.valid && rCheck.valid;
      logEvent(
        ok
          ? `Invariant audit PASS on both partitions (${lCheck.nodeCount} + ${rCheck.nodeCount} nodes).`
          : `Invariant audit FAIL: ${[...lCheck.errors, ...rCheck.errors].join('; ')}`,
        ok ? 'success' : 'warn',
      );
    } else {
      const check = treap.verifyInvariants();
      logEvent(
        check.valid
          ? `Invariant audit PASS: BST, ${treap.heapMode}-heap, and subtree sizes verified across ${check.nodeCount} node(s).`
          : `Invariant audit FAIL: ${check.errors.join('; ')}`,
        check.valid ? 'success' : 'warn',
      );
    }
    render();
  });

  dom.btnClear.addEventListener('click', () => {
    state.splitActive = false;
    state.splitLeft = null;
    state.splitRight = null;
    state.splitThreshold = null;
    state.previewThreshold = null;
    clearHighlight();
    treap.clear();
    dom.kthResult.textContent = 'Treap cleared. Insert nodes or load preset.';
    logEvent('Cleared all treap nodes.', 'info');
    render();
  });

  loadPreset(false);
  logEvent('Initialized Pulse Wave 2026 Randomized Treap Index (max-heap).', 'info');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFestivalHubTreapUI);
  } else {
    initFestivalHubTreapUI();
  }
}
