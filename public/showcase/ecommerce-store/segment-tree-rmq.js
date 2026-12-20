/**
 * Nexus Store (E-Commerce Store) — Segment Tree Range Sum/Min/Max & Lazy Propagation Engine
 *
 * Implements an in-memory 1-indexed binary Segment Tree supporting O(log n)
 * range-add updates via lazy propagation and O(log n) range sum, range minimum (RMQ),
 * and range maximum queries, along with non-mutating tree-level inspection and
 * step-by-step traversal tracing for interactive visualization.
 */

export const SAMPLE_PRESETS = Object.freeze({
  classic: {
    label: 'Classic Benchmark (6)',
    values: [5, 2, 6, 1, 8, 3],
    defaultRange: [1, 4, 3],
  },
  inventory: {
    label: 'Warehouse SKU Stock (8)',
    values: [24, 8, 42, 15, 63, 4, 31, 19],
    defaultRange: [2, 6, 10],
  },
  flashsale: {
    label: 'Flash-Sale Price Tiers (12)',
    values: [120, 85, 140, 60, 95, 110, 75, 130, 50, 105, 90, 115],
    defaultRange: [3, 9, -15],
  },
  margins: {
    label: 'Net Margin Channels (7)',
    values: [12, -4, 9, -7, 15, 3, -2],
    defaultRange: [1, 5, 5],
  },
});

/**
 * Parse a comma or whitespace separated string of numeric values.
 * @param {string} rawText
 * @returns {{ values: number[], invalidTokens: string[] }}
 */
export function parseArrayInput(rawText) {
  if (typeof rawText !== 'string') {
    return { values: [], invalidTokens: [] };
  }
  const tokens = rawText
    .split(/[\s,;]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);

  const values = [];
  const invalidTokens = [];

  for (const token of tokens) {
    const parsed = Number(token);
    if (Number.isFinite(parsed)) {
      values.push(parsed);
    } else {
      invalidTokens.push(token);
    }
  }

  return { values, invalidTokens };
}

/**
 * Format numeric tree values for readable display.
 * @param {number} value
 * @returns {string}
 */
export function formatTreeMetric(value) {
  if (value === Infinity) return '∞';
  if (value === -Infinity) return '-∞';
  if (!Number.isFinite(value)) return '—';
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(4)));
}

export class EcommerceStoreSegmentTree {
  /**
   * @param {number[]} [arr=[]]
   * @param {{ traceEnabled?: boolean }} [options]
   */
  constructor(arr = [], options = {}) {
    this.n = 0;
    this.sum = [];
    this.min = [];
    this.max = [];
    this.lazy = [];
    this.bounds = [];
    this.maxNode = 0;
    this.traceEnabled = Boolean(options?.traceEnabled);
    this.lastTrace = null;
    this.stats = {
      operations: 0,
      totalPushes: 0,
      totalNodeVisits: 0,
    };

    if (arr && typeof arr[Symbol.iterator] === 'function') {
      const initial = Array.from(arr);
      if (initial.length > 0) {
        this.build(initial);
      }
    }
  }

  /**
   * Enable or disable O(log n) traversal trace recording.
   * @param {boolean} enabled
   */
  setTraceEnabled(enabled) {
    this.traceEnabled = Boolean(enabled);
  }

  /**
   * Build (or rebuild) the segment tree from an iterable of finite numbers.
   * @param {Iterable<number>} arr
   * @returns {EcommerceStoreSegmentTree}
   */
  build(arr = []) {
    const raw = arr && typeof arr[Symbol.iterator] === 'function' ? Array.from(arr) : [];
    const values = raw.map((item) => {
      const num = typeof item === 'number' ? item : Number(item);
      if (!Number.isFinite(num)) {
        throw new TypeError(`Segment tree values must be finite numbers, received: ${String(item)}`);
      }
      return num;
    });

    this.n = values.length;
    this.maxNode = 0;

    if (this.n === 0) {
      this.sum = [];
      this.min = [];
      this.max = [];
      this.lazy = [];
      this.bounds = [];
      this.#recordSimpleTrace('build', 0, -1, 0, { n: 0 });
      return this;
    }

    const capacity = 4 * this.n;
    this.sum = new Array(capacity).fill(0);
    this.min = new Array(capacity).fill(Infinity);
    this.max = new Array(capacity).fill(-Infinity);
    this.lazy = new Array(capacity).fill(0);
    this.bounds = new Array(capacity).fill(null);

    const buildNode = (node, start, end) => {
      if (node > this.maxNode) {
        this.maxNode = node;
      }
      this.bounds[node] = { start, end };

      if (start === end) {
        const val = values[start];
        this.sum[node] = val;
        this.min[node] = val;
        this.max[node] = val;
        return;
      }

      const mid = Math.floor((start + end) / 2);
      buildNode(node * 2, start, mid);
      buildNode(node * 2 + 1, mid + 1, end);
      this.#pull(node);
    };

    buildNode(1, 0, this.n - 1);
    this.stats.operations += 1;
    this.#recordSimpleTrace('build', 0, this.n - 1, 0, {
      sum: this.sum[1],
      min: this.min[1],
      max: this.max[1],
    });
    return this;
  }

  /**
   * Check whether [l, r] is a valid 0-indexed closed interval within [0, n - 1].
   * @param {number} l
   * @param {number} r
   * @returns {boolean}
   */
  #isValidRange(l, r) {
    return (
      this.n > 0 &&
      Number.isInteger(l) &&
      Number.isInteger(r) &&
      l >= 0 &&
      r < this.n &&
      l <= r
    );
  }

  /**
   * Pull aggregate metrics from children into parent node.
   * @param {number} node
   */
  #pull(node) {
    const left = node * 2;
    const right = node * 2 + 1;
    this.sum[node] = this.sum[left] + this.sum[right];
    this.min[node] = Math.min(this.min[left], this.min[right]);
    this.max[node] = Math.max(this.max[left], this.max[right]);
  }

  /**
   * Apply an additive delta to a single tree node and defer propagation if internal.
   * @param {number} node
   * @param {number} start
   * @param {number} end
   * @param {number} delta
   */
  #applyDelta(node, start, end, delta) {
    this.sum[node] += delta * (end - start + 1);
    this.min[node] += delta;
    this.max[node] += delta;
    if (start !== end) {
      this.lazy[node] += delta;
    }
  }

  /**
   * Push a pending lazy tag from an internal node to its two children.
   * @param {number} node
   * @param {number} start
   * @param {number} end
   * @param {object[] | null} traceSteps
   */
  #push(node, start, end, traceSteps = null) {
    const pending = this.lazy[node];
    if (pending === 0 || start === end) {
      return;
    }

    const mid = Math.floor((start + end) / 2);
    const left = node * 2;
    const right = node * 2 + 1;

    this.#applyDelta(left, start, mid, pending);
    this.#applyDelta(right, mid + 1, end, pending);
    this.lazy[node] = 0;
    this.stats.totalPushes += 1;

    if (traceSteps) {
      traceSteps.push({
        node,
        start,
        end,
        action: 'push',
        pushedDelta: pending,
        leftChild: left,
        rightChild: right,
      });
    }
  }

  /**
   * Add `delta` to every element in [l, r] using lazy propagation in O(log n).
   * @param {number} l
   * @param {number} r
   * @param {number} delta
   * @returns {boolean} True when a valid update was applied
   */
  rangeUpdate(l, r, delta) {
    if (!this.#isValidRange(l, r) || typeof delta !== 'number' || !Number.isFinite(delta)) {
      this.#recordSimpleTrace('rangeUpdate', l, r, delta, { valid: false });
      return false;
    }

    if (delta === 0) {
      this.stats.operations += 1;
      this.#recordSimpleTrace('rangeUpdate', l, r, 0, { valid: true, noOp: true });
      return true;
    }

    const traceSteps = this.traceEnabled ? [] : null;

    const updateNode = (node, start, end) => {
      this.stats.totalNodeVisits += 1;

      if (l <= start && end <= r) {
        const lazyBefore = this.lazy[node];
        this.#applyDelta(node, start, end, delta);
        if (traceSteps) {
          traceSteps.push({
            node,
            start,
            end,
            action: 'cover',
            delta,
            lazyBefore,
            lazyAfter: this.lazy[node],
            sum: this.sum[node],
            min: this.min[node],
            max: this.max[node],
          });
        }
        return;
      }

      this.#push(node, start, end, traceSteps);
      if (traceSteps) {
        traceSteps.push({
          node,
          start,
          end,
          action: 'split',
        });
      }

      const mid = Math.floor((start + end) / 2);
      if (l <= mid) updateNode(node * 2, start, mid);
      if (r > mid) updateNode(node * 2 + 1, mid + 1, end);
      this.#pull(node);
    };

    updateNode(1, 0, this.n - 1);
    this.stats.operations += 1;

    if (traceSteps) {
      this.lastTrace = this.#buildTraceSummary('rangeUpdate', l, r, delta, true, traceSteps);
    }

    return true;
  }

  /**
   * Add `delta` to a single element at `index`.
   * @param {number} index
   * @param {number} delta
   * @returns {boolean}
   */
  pointUpdate(index, delta) {
    return this.rangeUpdate(index, index, delta);
  }

  /**
   * Execute an O(log n) range query in 'sum', 'min', 'max', or 'all' mode.
   * @param {number} l
   * @param {number} r
   * @param {'sum'|'min'|'max'|'all'} mode
   * @param {string} opName
   * @returns {number | { sum: number, min: number, max: number, count: number, valid: boolean }}
   */
  #query(l, r, mode, opName) {
    if (!this.#isValidRange(l, r)) {
      const fallback =
        mode === 'sum'
          ? 0
          : mode === 'min'
            ? Infinity
            : mode === 'max'
              ? -Infinity
              : { sum: 0, min: Infinity, max: -Infinity, count: 0, valid: false };
      this.#recordSimpleTrace(opName, l, r, 0, fallback);
      return fallback;
    }

    const traceSteps = this.traceEnabled ? [] : null;

    const queryNode = (node, start, end) => {
      this.stats.totalNodeVisits += 1;

      if (l <= start && end <= r) {
        if (traceSteps) {
          traceSteps.push({
            node,
            start,
            end,
            action: 'cover',
            sum: this.sum[node],
            min: this.min[node],
            max: this.max[node],
          });
        }
        if (mode === 'sum') return this.sum[node];
        if (mode === 'min') return this.min[node];
        if (mode === 'max') return this.max[node];
        return {
          sum: this.sum[node],
          min: this.min[node],
          max: this.max[node],
        };
      }

      this.#push(node, start, end, traceSteps);
      if (traceSteps) {
        traceSteps.push({
          node,
          start,
          end,
          action: 'split',
        });
      }

      const mid = Math.floor((start + end) / 2);

      if (mode === 'sum') {
        let total = 0;
        if (l <= mid) total += queryNode(node * 2, start, mid);
        if (r > mid) total += queryNode(node * 2 + 1, mid + 1, end);
        return total;
      }

      if (mode === 'min') {
        let best = Infinity;
        if (l <= mid) best = Math.min(best, queryNode(node * 2, start, mid));
        if (r > mid) best = Math.min(best, queryNode(node * 2 + 1, mid + 1, end));
        return best;
      }

      if (mode === 'max') {
        let best = -Infinity;
        if (l <= mid) best = Math.max(best, queryNode(node * 2, start, mid));
        if (r > mid) best = Math.max(best, queryNode(node * 2 + 1, mid + 1, end));
        return best;
      }

      let sum = 0;
      let min = Infinity;
      let max = -Infinity;
      if (l <= mid) {
        const leftRes = queryNode(node * 2, start, mid);
        sum += leftRes.sum;
        min = Math.min(min, leftRes.min);
        max = Math.max(max, leftRes.max);
      }
      if (r > mid) {
        const rightRes = queryNode(node * 2 + 1, mid + 1, end);
        sum += rightRes.sum;
        min = Math.min(min, rightRes.min);
        max = Math.max(max, rightRes.max);
      }
      return { sum, min, max };
    };

    const rawResult = queryNode(1, 0, this.n - 1);
    this.stats.operations += 1;

    const finalResult =
      mode === 'all'
        ? {
            sum: rawResult.sum,
            min: rawResult.min,
            max: rawResult.max,
            count: r - l + 1,
            valid: true,
          }
        : rawResult;

    if (traceSteps) {
      this.lastTrace = this.#buildTraceSummary(opName, l, r, 0, finalResult, traceSteps);
    }

    return finalResult;
  }

  /**
   * Compute range sum on [l, r] in O(log n).
   * @param {number} l
   * @param {number} r
   * @returns {number}
   */
  querySum(l, r) {
    return this.#query(l, r, 'sum', 'querySum');
  }

  /**
   * Compute range minimum (RMQ) on [l, r] in O(log n).
   * @param {number} l
   * @param {number} r
   * @returns {number}
   */
  queryMin(l, r) {
    return this.#query(l, r, 'min', 'queryMin');
  }

  /**
   * Compute range maximum on [l, r] in O(log n).
   * @param {number} l
   * @param {number} r
   * @returns {number}
   */
  queryMax(l, r) {
    return this.#query(l, r, 'max', 'queryMax');
  }

  /**
   * Compute sum, min, and max simultaneously on [l, r] in a single O(log n) traversal.
   * @param {number} l
   * @param {number} r
   * @returns {{ sum: number, min: number, max: number, count: number, valid: boolean }}
   */
  queryRange(l, r) {
    return this.#query(l, r, 'all', 'queryRange');
  }

  /**
   * Push all pending lazy tags down to leaves (useful for inspecting propagation completion).
   * @returns {number} Number of nodes whose lazy tags were pushed
   */
  flushLazy() {
    if (this.n === 0) return 0;
    const traceSteps = this.traceEnabled ? [] : null;
    let pushedCount = 0;

    const flushNode = (node, start, end) => {
      if (start === end) return;
      if (this.lazy[node] !== 0) {
        pushedCount += 1;
        this.#push(node, start, end, traceSteps);
      }
      const mid = Math.floor((start + end) / 2);
      flushNode(node * 2, start, mid);
      flushNode(node * 2 + 1, mid + 1, end);
    };

    flushNode(1, 0, this.n - 1);
    this.stats.operations += 1;

    if (traceSteps) {
      this.lastTrace = this.#buildTraceSummary('flushLazy', 0, this.n - 1, 0, pushedCount, traceSteps);
    }

    return pushedCount;
  }

  /**
   * Reconstruct effective array values [0 .. n - 1] WITHOUT mutating pending lazy tags.
   * @returns {number[]}
   */
  getEffectiveArray() {
    if (this.n === 0) return [];
    const output = new Array(this.n).fill(0);

    const walk = (node, start, end, accLazy) => {
      if (start === end) {
        output[start] = this.sum[node] + accLazy + this.lazy[node];
        return;
      }
      const nextLazy = accLazy + this.lazy[node];
      const mid = Math.floor((start + end) / 2);
      walk(node * 2, start, mid, nextLazy);
      walk(node * 2 + 1, mid + 1, end, nextLazy);
    };

    walk(1, 0, this.n - 1, 0);
    return output;
  }

  /**
   * Return per-index pending lazy delta accumulated from ancestors (non-mutating).
   * @returns {number[]}
   */
  getPendingIndexDeltas() {
    if (this.n === 0) return [];
    const pending = new Array(this.n).fill(0);

    const walk = (node, start, end, accLazy) => {
      if (start === end) {
        pending[start] = accLazy + this.lazy[node];
        return;
      }
      const nextLazy = accLazy + this.lazy[node];
      const mid = Math.floor((start + end) / 2);
      walk(node * 2, start, mid, nextLazy);
      walk(node * 2 + 1, mid + 1, end, nextLazy);
    };

    walk(1, 0, this.n - 1, 0);
    return pending;
  }

  /**
   * Return active tree nodes grouped by depth level for hierarchical visualization.
   * Does NOT push or mutate pending lazy tags.
   * @returns {Array<{ depth: number, nodes: Array<object> }>}
   */
  getTreeLevels() {
    if (this.n === 0) return [];

    const levels = [];
    const queue = [{ node: 1, depth: 0, inheritedLazy: 0, parent: null }];

    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const { node, depth, inheritedLazy, parent } = queue[cursor];
      const bound = this.bounds[node];
      if (!bound) continue;

      if (!levels[depth]) {
        levels[depth] = { depth, nodes: [] };
      }

      const isLeaf = bound.start === bound.end;
      const leftChild = !isLeaf && this.bounds[node * 2] ? node * 2 : null;
      const rightChild = !isLeaf && this.bounds[node * 2 + 1] ? node * 2 + 1 : null;

      levels[depth].nodes.push({
        node,
        depth,
        parent,
        start: bound.start,
        end: bound.end,
        length: bound.end - bound.start + 1,
        isLeaf,
        sum: this.sum[node],
        min: this.min[node],
        max: this.max[node],
        lazy: this.lazy[node],
        inheritedLazy,
        effectiveSum: this.sum[node] + inheritedLazy * (bound.end - bound.start + 1),
        leftChild,
        rightChild,
      });

      if (!isLeaf) {
        const nextInherited = inheritedLazy + this.lazy[node];
        if (leftChild) {
          queue.push({ node: leftChild, depth: depth + 1, inheritedLazy: nextInherited, parent: node });
        }
        if (rightChild) {
          queue.push({ node: rightChild, depth: depth + 1, inheritedLazy: nextInherited, parent: node });
        }
      }
    }

    return levels;
  }

  /**
   * Compute structural and lazy telemetry for dashboard cards.
   * @returns {{ n: number, activeNodes: number, height: number, pendingLazyNodes: number, totalLazyMagnitude: number, operations: number, totalPushes: number, totalNodeVisits: number }}
   */
  getStats() {
    const levels = this.getTreeLevels();
    let activeNodes = 0;
    let pendingLazyNodes = 0;
    let totalLazyMagnitude = 0;

    for (const lvl of levels) {
      for (const item of lvl.nodes) {
        activeNodes += 1;
        if (item.lazy !== 0) {
          pendingLazyNodes += 1;
          totalLazyMagnitude += Math.abs(item.lazy);
        }
      }
    }

    return {
      n: this.n,
      activeNodes,
      height: levels.length,
      pendingLazyNodes,
      totalLazyMagnitude,
      operations: this.stats.operations,
      totalPushes: this.stats.totalPushes,
      totalNodeVisits: this.stats.totalNodeVisits,
    };
  }

  #recordSimpleTrace(op, l, r, delta, result) {
    if (!this.traceEnabled) return;
    this.lastTrace = {
      op,
      l,
      r,
      delta,
      result,
      steps: [],
      coverNodes: [],
      pushNodes: [],
      splitNodes: [],
      visitedNodes: [],
    };
  }

  #buildTraceSummary(op, l, r, delta, result, steps) {
    const coverNodes = [];
    const pushNodes = [];
    const splitNodes = [];
    const visitedSet = new Set();

    for (const step of steps) {
      visitedSet.add(step.node);
      if (step.action === 'cover') coverNodes.push(step.node);
      else if (step.action === 'push') pushNodes.push(step.node);
      else if (step.action === 'split') splitNodes.push(step.node);
    }

    return {
      op,
      l,
      r,
      delta,
      result,
      steps,
      coverNodes,
      pushNodes,
      splitNodes,
      visitedNodes: Array.from(visitedSet),
    };
  }
}

/* ============================================================================
 * Interactive Browser UI Controller
 * ========================================================================== */

function formatDeltaBadge(val) {
  if (val > 0) return `+${formatTreeMetric(val)}`;
  return formatTreeMetric(val);
}

function createEl(tag, className, textContent) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (textContent !== undefined) el.textContent = String(textContent);
  return el;
}

function initSegmentTreeUI() {
  const root = document.querySelector('[data-segment-tree-store]');
  if (!root) return;

  const tree = new EcommerceStoreSegmentTree([], { traceEnabled: true });

  const el = {
    arrInput: document.getElementById('st-array-input'),
    presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
    randomBtn: document.getElementById('st-random-btn'),
    buildBtn: document.getElementById('st-build-btn'),
    lInput: document.getElementById('st-l-input'),
    rInput: document.getElementById('st-r-input'),
    deltaInput: document.getElementById('st-delta-input'),
    rangeUpdateBtn: document.getElementById('st-range-update-btn'),
    pointUpdateBtn: document.getElementById('st-point-update-btn'),
    queryAllBtn: document.getElementById('st-query-all-btn'),
    querySumBtn: document.getElementById('st-query-sum-btn'),
    queryMinBtn: document.getElementById('st-query-min-btn'),
    queryMaxBtn: document.getElementById('st-query-max-btn'),
    flushLazyBtn: document.getElementById('st-flush-lazy-btn'),
    statusBanner: document.getElementById('st-status-banner'),
    statusMsg: document.getElementById('st-status-msg'),
    metricSize: document.getElementById('metric-size'),
    metricSizeSub: document.getElementById('metric-size-sub'),
    metricLazy: document.getElementById('metric-lazy'),
    metricLazySub: document.getElementById('metric-lazy-sub'),
    metricQuery: document.getElementById('metric-query'),
    metricQuerySub: document.getElementById('metric-query-sub'),
    metricOps: document.getElementById('metric-ops'),
    metricOpsSub: document.getElementById('metric-ops-sub'),
    arrayStrip: document.getElementById('st-array-strip'),
    treeCanvas: document.getElementById('st-tree-levels'),
    traceList: document.getElementById('st-trace-list'),
    historyList: document.getElementById('st-history-list'),
  };

  let selectionCursor = 'L';
  let lastQueryDisplay = {
    headline: '—',
    sub: 'Run a range query on [L, R]',
  };
  const opHistory = [];

  const setStatus = (message, tone = 'info') => {
    el.statusBanner.dataset.tone = tone;
    el.statusMsg.textContent = message;
  };

  const clampInputsToSize = (preferredRange) => {
    const maxIdx = Math.max(0, tree.n - 1);
    el.lInput.max = String(maxIdx);
    el.rInput.max = String(maxIdx);
    if (preferredRange) {
      el.lInput.value = String(Math.min(preferredRange[0], maxIdx));
      el.rInput.value = String(Math.min(preferredRange[1], maxIdx));
      if (preferredRange.length >= 3) {
        el.deltaInput.value = String(preferredRange[2]);
      }
      return;
    }
    const curL = Number(el.lInput.value);
    const curR = Number(el.rInput.value);
    if (!Number.isInteger(curL) || curL < 0 || curL > maxIdx) el.lInput.value = '0';
    if (!Number.isInteger(curR) || curR < 0 || curR > maxIdx) {
      el.rInput.value = String(maxIdx);
    }
  };

  const readRangeInputs = () => ({
    l: Number(el.lInput.value),
    r: Number(el.rInput.value),
    delta: Number(el.deltaInput.value),
  });

  const validateRangeInputs = (l, r) => {
    if (tree.n === 0) {
      setStatus('Tree is empty. Enter comma-separated numbers and click Build Tree.', 'warn');
      return false;
    }
    if (!Number.isInteger(l) || !Number.isInteger(r) || l < 0 || r >= tree.n || l > r) {
      setStatus(`Invalid range [${l}, ${r}]. Indices must satisfy 0 ≤ L ≤ R ≤ ${tree.n - 1}.`, 'error');
      return false;
    }
    return true;
  };

  const pushHistory = (badge, detail) => {
    opHistory.unshift({ badge, detail });
    if (opHistory.length > 14) opHistory.pop();
  };

  const renderSummaryCards = () => {
    const stats = tree.getStats();
    el.metricSize.textContent = `${stats.n} Elements`;
    el.metricSizeSub.textContent = `${stats.activeNodes} tree nodes · depth ${stats.height}`;

    el.metricLazy.textContent = `${stats.pendingLazyNodes} Pending`;
    el.metricLazySub.textContent =
      stats.pendingLazyNodes > 0
        ? `Σ|lazy| = ${formatTreeMetric(stats.totalLazyMagnitude)} awaiting push`
        : 'All lazy tags flushed to subtrees';

    el.metricQuery.textContent = lastQueryDisplay.headline;
    el.metricQuerySub.textContent = lastQueryDisplay.sub;

    el.metricOps.textContent = `${stats.operations} Ops`;
    el.metricOpsSub.textContent = `${stats.totalNodeVisits} visits · ${stats.totalPushes} lazy pushes`;
  };

  const renderArrayStrip = () => {
    el.arrayStrip.innerHTML = '';
    if (tree.n === 0) {
      el.arrayStrip.appendChild(createEl('div', 'empty-note', 'Empty array (n = 0).'));
      return;
    }

    const effective = tree.getEffectiveArray();
    const pendingByIndex = tree.getPendingIndexDeltas();
    const { l, r } = readRangeInputs();

    effective.forEach((val, idx) => {
      const inRange = Number.isInteger(l) && Number.isInteger(r) && idx >= l && idx <= r;
      const cell = createEl('button', `array-cell${inRange ? ' is-in-range' : ''}`);
      cell.type = 'button';
      cell.dataset.index = String(idx);
      cell.title = `Index ${idx} — click to assign L/R range bounds`;

      const idxLabel = createEl('span', 'cell-idx', `[${idx}]`);
      const valLabel = createEl('strong', 'cell-val', formatTreeMetric(val));
      cell.append(idxLabel, valLabel);

      if (pendingByIndex[idx] !== 0) {
        const pendingTag = createEl(
          'span',
          'cell-pending',
          `deferred ${formatDeltaBadge(pendingByIndex[idx])}`,
        );
        cell.appendChild(pendingTag);
      }

      cell.addEventListener('click', () => {
        if (selectionCursor === 'L') {
          el.lInput.value = String(idx);
          if (Number(el.rInput.value) < idx) {
            el.rInput.value = String(idx);
          }
          selectionCursor = 'R';
        } else {
          const curL = Number(el.lInput.value);
          if (idx < curL) {
            el.rInput.value = String(curL);
            el.lInput.value = String(idx);
          } else {
            el.rInput.value = String(idx);
          }
          selectionCursor = 'L';
        }
        renderArrayStrip();
      });

      el.arrayStrip.appendChild(cell);
    });
  };

  const renderTreeLevels = () => {
    el.treeCanvas.innerHTML = '';
    const levels = tree.getTreeLevels();

    if (levels.length === 0) {
      el.treeCanvas.appendChild(
        createEl('div', 'empty-note', 'Build a non-empty array to inspect segment tree levels.'),
      );
      return;
    }

    const trace = tree.lastTrace;
    const coverSet = new Set(trace?.coverNodes || []);
    const pushSet = new Set(trace?.pushNodes || []);
    const splitSet = new Set(trace?.splitNodes || []);
    const isUpdateOp = trace?.op === 'rangeUpdate';

    levels.forEach((levelGroup) => {
      const row = createEl('section', 'tree-level-row');
      row.setAttribute('aria-label', `Tree depth level ${levelGroup.depth}`);

      const levelHead = createEl('div', 'level-label');
      levelHead.append(
        createEl('span', 'level-depth', `L${levelGroup.depth}`),
        createEl('small', 'level-count', `${levelGroup.nodes.length} node${levelGroup.nodes.length > 1 ? 's' : ''}`),
      );

      const nodesWrap = createEl('div', 'level-nodes');

      levelGroup.nodes.forEach((nodeInfo) => {
        const classes = ['tree-node-card'];
        if (nodeInfo.isLeaf) classes.push('is-leaf');
        if (nodeInfo.lazy !== 0) classes.push('has-lazy');
        if (nodeInfo.inheritedLazy !== 0) classes.push('has-ancestor-lazy');

        let traceBadgeText = '';
        if (coverSet.has(nodeInfo.node)) {
          classes.push(isUpdateOp ? 'trace-updated' : 'trace-cover');
          traceBadgeText = isUpdateOp ? 'UPDATED' : 'COVER HIT';
        } else if (pushSet.has(nodeInfo.node)) {
          classes.push('trace-push');
          traceBadgeText = 'PUSHED';
        } else if (splitSet.has(nodeInfo.node)) {
          classes.push('trace-split');
          traceBadgeText = 'SPLIT';
        }

        const card = createEl('article', classes.join(' '));
        card.dataset.nodeId = String(nodeInfo.node);

        const topBar = createEl('div', 'node-top');
        const idSpan = createEl('span', 'node-id', `#${nodeInfo.node}`);
        const rangeSpan = createEl(
          'span',
          'node-range',
          nodeInfo.isLeaf ? `[${nodeInfo.start}]` : `[${nodeInfo.start}..${nodeInfo.end}]`,
        );
        topBar.append(idSpan, rangeSpan);

        const badgesWrap = createEl('div', 'node-badges');
        if (nodeInfo.lazy !== 0) {
          badgesWrap.appendChild(
            createEl('span', 'lazy-badge', `LAZY ${formatDeltaBadge(nodeInfo.lazy)}`),
          );
        }
        if (traceBadgeText) {
          badgesWrap.appendChild(createEl('span', 'trace-badge', traceBadgeText));
        }

        const metricsGrid = createEl('div', 'node-metrics');
        const addMetric = (k, v) => {
          const cell = createEl('div', 'node-metric');
          cell.append(createEl('span', 'nm-label', k), createEl('strong', 'nm-val', formatTreeMetric(v)));
          metricsGrid.appendChild(cell);
        };
        addMetric('SUM', nodeInfo.sum);
        addMetric('MIN', nodeInfo.min);
        addMetric('MAX', nodeInfo.max);

        const footer = createEl('div', 'node-foot');
        if (!nodeInfo.isLeaf) {
          footer.textContent = `L:#${nodeInfo.leftChild} · R:#${nodeInfo.rightChild}`;
        } else {
          footer.textContent =
            nodeInfo.inheritedLazy !== 0
              ? `leaf · eff ${formatTreeMetric(nodeInfo.sum + nodeInfo.inheritedLazy)}`
              : 'leaf node';
        }

        card.append(topBar);
        if (badgesWrap.childElementCount > 0) {
          card.append(badgesWrap);
        }
        card.append(metricsGrid, footer);
        nodesWrap.appendChild(card);
      });

      row.append(levelHead, nodesWrap);
      el.treeCanvas.appendChild(row);
    });
  };

  const renderTraceAndHistory = () => {
    el.traceList.innerHTML = '';
    const trace = tree.lastTrace;
    if (!trace || trace.steps.length === 0) {
      const note =
        trace?.op === 'build'
          ? `Built segment tree for n=${tree.n} elements (${tree.getStats().activeNodes} active nodes).`
          : 'Run an update or query to trace O(log n) traversal and lazy pushdowns.';
      el.traceList.appendChild(createEl('li', 'trace-empty', note));
    } else {
      trace.steps.forEach((step, idx) => {
        const li = createEl('li', `trace-item action-${step.action}`);
        const rangeText = step.start === step.end ? `[${step.start}]` : `[${step.start}..${step.end}]`;
        let desc = '';
        if (step.action === 'cover') {
          desc =
            trace.op === 'rangeUpdate'
              ? `Applied Δ=${formatDeltaBadge(step.delta)} at #${step.node} ${rangeText} → sum=${formatTreeMetric(step.sum)}, min=${formatTreeMetric(step.min)}, max=${formatTreeMetric(step.max)}${step.lazyAfter ? ` (lazy=${formatDeltaBadge(step.lazyAfter)})` : ''}`
              : `Exact cover hit at #${step.node} ${rangeText} → sum=${formatTreeMetric(step.sum)}, min=${formatTreeMetric(step.min)}, max=${formatTreeMetric(step.max)}`;
        } else if (step.action === 'push') {
          desc = `Lazy push ${formatDeltaBadge(step.pushedDelta)} from #${step.node} ${rangeText} → children #${step.leftChild} & #${step.rightChild}`;
        } else {
          desc = `Partial overlap at #${step.node} ${rangeText} → descend to children`;
        }
        li.append(
          createEl('span', 'trace-step-num', String(idx + 1).padStart(2, '0')),
          createEl('span', 'trace-step-tag', step.action.toUpperCase()),
          createEl('span', 'trace-step-text', desc),
        );
        el.traceList.appendChild(li);
      });
    }

    el.historyList.innerHTML = '';
    if (opHistory.length === 0) {
      el.historyList.appendChild(createEl('li', 'trace-empty', 'No operations executed yet.'));
    } else {
      opHistory.forEach((entry) => {
        const li = createEl('li', 'history-item');
        li.append(
          createEl('span', 'history-badge', entry.badge),
          createEl('span', 'history-detail', entry.detail),
        );
        el.historyList.appendChild(li);
      });
    }
  };

  const renderAll = () => {
    renderSummaryCards();
    renderArrayStrip();
    renderTreeLevels();
    renderTraceAndHistory();
  };

  const handleBuild = (preferredRange = null) => {
    const { values, invalidTokens } = parseArrayInput(el.arrInput.value);
    if (invalidTokens.length > 0) {
      setStatus(`Invalid numeric token(s): ${invalidTokens.join(', ')}.`, 'error');
      return;
    }
    if (values.length > 64) {
      setStatus('Interactive tree visualizer supports up to 64 elements at once for legible rendering.', 'warn');
      return;
    }
    tree.build(values);
    clampInputsToSize(preferredRange);
    const { l, r } = readRangeInputs();
    if (tree.n > 0 && l <= r) {
      const summary = tree.queryRange(l, r);
      lastQueryDisplay = {
        headline: `Σ ${formatTreeMetric(summary.sum)} · ↓ ${formatTreeMetric(summary.min)} · ↑ ${formatTreeMetric(summary.max)}`,
        sub: `Initial range [${l}, ${r}] (${summary.count} elements)`,
      };
    } else {
      lastQueryDisplay = { headline: '—', sub: 'Empty tree' };
    }
    pushHistory('BUILD', `n=${tree.n} [${values.join(', ')}]`);
    setStatus(`Built segment tree with ${tree.n} elements (${tree.getStats().activeNodes} tree nodes).`, 'ok');
    renderAll();
  };

  el.presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = SAMPLE_PRESETS[btn.dataset.preset];
      if (!preset) return;
      el.arrInput.value = preset.values.join(', ');
      handleBuild(preset.defaultRange);
    });
  });

  el.randomBtn?.addEventListener('click', () => {
    const len = 8;
    const generated = Array.from({ length: len }, () => Math.floor(Math.random() * 45) + 1);
    el.arrInput.value = generated.join(', ');
    handleBuild([1, 5, 4]);
  });

  el.buildBtn?.addEventListener('click', () => handleBuild());
  el.arrInput?.addEventListener('keydown', (evt) => {
    if (evt.key === 'Enter') {
      evt.preventDefault();
      handleBuild();
    }
  });

  el.lInput?.addEventListener('input', renderArrayStrip);
  el.rInput?.addEventListener('input', renderArrayStrip);

  el.rangeUpdateBtn?.addEventListener('click', () => {
    const { l, r, delta } = readRangeInputs();
    if (!validateRangeInputs(l, r)) return;
    if (!Number.isFinite(delta)) {
      setStatus('Delta must be a finite number.', 'error');
      return;
    }
    tree.rangeUpdate(l, r, delta);
    pushHistory('UPDATE', `rangeUpdate(${l}, ${r}, ${formatDeltaBadge(delta)})`);
    setStatus(
      `Applied lazy range update ${formatDeltaBadge(delta)} across [${l}, ${r}] in ${tree.lastTrace?.visitedNodes.length || 0} node visits.`,
      'ok',
    );
    renderAll();
  });

  el.pointUpdateBtn?.addEventListener('click', () => {
    const { l, delta } = readRangeInputs();
    if (!validateRangeInputs(l, l)) return;
    if (!Number.isFinite(delta)) {
      setStatus('Delta must be a finite number.', 'error');
      return;
    }
    tree.pointUpdate(l, delta);
    el.rInput.value = String(l);
    pushHistory('POINT', `pointUpdate(${l}, ${formatDeltaBadge(delta)})`);
    setStatus(`Applied point update ${formatDeltaBadge(delta)} at index [${l}].`, 'ok');
    renderAll();
  });

  el.queryAllBtn?.addEventListener('click', () => {
    const { l, r } = readRangeInputs();
    if (!validateRangeInputs(l, r)) return;
    const res = tree.queryRange(l, r);
    lastQueryDisplay = {
      headline: `Σ ${formatTreeMetric(res.sum)} · ↓ ${formatTreeMetric(res.min)} · ↑ ${formatTreeMetric(res.max)}`,
      sub: `Range [${l}, ${r}] (${res.count} elements)`,
    };
    pushHistory('QUERY ALL', `[${l}, ${r}] → sum=${res.sum}, min=${res.min}, max=${res.max}`);
    setStatus(`Query [${l}, ${r}] → Sum=${formatTreeMetric(res.sum)}, Min=${formatTreeMetric(res.min)}, Max=${formatTreeMetric(res.max)}.`, 'info');
    renderAll();
  });

  el.querySumBtn?.addEventListener('click', () => {
    const { l, r } = readRangeInputs();
    if (!validateRangeInputs(l, r)) return;
    const val = tree.querySum(l, r);
    lastQueryDisplay = {
      headline: `Sum = ${formatTreeMetric(val)}`,
      sub: `querySum(${l}, ${r})`,
    };
    pushHistory('SUM', `querySum(${l}, ${r}) = ${val}`);
    setStatus(`querySum(${l}, ${r}) = ${formatTreeMetric(val)}`, 'info');
    renderAll();
  });

  el.queryMinBtn?.addEventListener('click', () => {
    const { l, r } = readRangeInputs();
    if (!validateRangeInputs(l, r)) return;
    const val = tree.queryMin(l, r);
    lastQueryDisplay = {
      headline: `Min = ${formatTreeMetric(val)}`,
      sub: `queryMin(${l}, ${r})`,
    };
    pushHistory('MIN', `queryMin(${l}, ${r}) = ${val}`);
    setStatus(`queryMin(${l}, ${r}) = ${formatTreeMetric(val)}`, 'info');
    renderAll();
  });

  el.queryMaxBtn?.addEventListener('click', () => {
    const { l, r } = readRangeInputs();
    if (!validateRangeInputs(l, r)) return;
    const val = tree.queryMax(l, r);
    lastQueryDisplay = {
      headline: `Max = ${formatTreeMetric(val)}`,
      sub: `queryMax(${l}, ${r})`,
    };
    pushHistory('MAX', `queryMax(${l}, ${r}) = ${val}`);
    setStatus(`queryMax(${l}, ${r}) = ${formatTreeMetric(val)}`, 'info');
    renderAll();
  });

  el.flushLazyBtn?.addEventListener('click', () => {
    if (tree.n === 0) return;
    const pushed = tree.flushLazy();
    pushHistory('FLUSH', `Flushed ${pushed} pending lazy node(s)`);
    setStatus(
      pushed > 0
        ? `Flushed ${pushed} pending lazy node(s) down to leaf nodes.`
        : 'No pending lazy tags to flush.',
      'ok',
    );
    renderAll();
  });

  handleBuild(SAMPLE_PRESETS.classic.defaultRange);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSegmentTreeUI);
  } else {
    initSegmentTreeUI();
  }
}
