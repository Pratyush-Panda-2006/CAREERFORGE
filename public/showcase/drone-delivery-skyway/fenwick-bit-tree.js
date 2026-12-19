/**
 * SKYWAY-EXPRESS // Fenwick Tree (Binary Indexed Tree) Prefix Sum & Point Update Engine
 *
 * Implements 1-based Fenwick Tree indexing invariants:
 * - O(n) linear-time construction via parent lowbit propagation
 * - O(log n) point updates: i += i & -i
 * - O(log n) prefix sum queries: i -= i & -i
 * - O(log n) range sum queries [L, R] = prefixSum(R) - prefixSum(L - 1)
 * - Lowbit responsibility metadata & bitmask range trace for interactive visualization
 */

const MAX_RENDER_CELLS = 64;

export const SKYWAY_BIT_PRESETS = Object.freeze({
  corridor: {
    label: 'Corridor Load (8)',
    values: [3, 2, -1, 6, 5, 4, -3, 3],
    updateIndex: 3,
    updateDelta: 4,
    prefixIndex: 6,
    rangeL: 2,
    rangeR: 6,
  },
  telemetry: {
    label: 'Sector Telemetry (12)',
    values: [14, 8, 19, 6, 11, 23, 5, 17, 9, 12, 7, 15],
    updateIndex: 5,
    updateDelta: 6,
    prefixIndex: 9,
    rangeL: 4,
    rangeR: 10,
  },
  energy: {
    label: 'Energy Grid (16)',
    values: [12, -4, 9, 15, -2, 8, 6, 11, -5, 14, 3, 7, -1, 10, 4, 16],
    updateIndex: 7,
    updateDelta: -5,
    prefixIndex: 13,
    rangeL: 5,
    rangeR: 14,
  },
  impulse: {
    label: 'Unit Impulse (8)',
    values: [1, 0, 0, 0, 0, 0, 0, 0],
    updateIndex: 1,
    updateDelta: 5,
    prefixIndex: 8,
    rangeL: 1,
    rangeR: 8,
  },
});

/**
 * Formats a positive integer into binary padded to `bitWidth` bits,
 * splitting into [prefix, lowbitChar, trailingZeros] so UI can highlight the lowest set bit.
 */
export function formatLowbitBinary(index, bitWidth = 4) {
  const width = Math.max(1, bitWidth);
  const full = index.toString(2).padStart(width, '0');
  const firstLowbitFromRight = full.lastIndexOf('1');
  if (firstLowbitFromRight === -1) {
    return { full, prefix: full, lowbitDigit: '', trailing: '' };
  }
  return {
    full,
    prefix: full.slice(0, firstLowbitFromRight),
    lowbitDigit: full[firstLowbitFromRight],
    trailing: full.slice(firstLowbitFromRight + 1),
  };
}

function normalizeZero(value) {
  return value === 0 ? 0 : value;
}

/**
 * Parses comma, semicolon, or whitespace-delimited numbers into an array of finite numbers.
 */
export function parseNumberList(rawText) {
  if (typeof rawText !== 'string') {
    return { ok: false, values: [], error: 'Array input must be a string.' };
  }
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: true, values: [], error: '' };
  }

  const tokens = trimmed.split(/[\s,;]+/).filter(Boolean);
  const values = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const num = Number(token);
    if (!Number.isFinite(num)) {
      return {
        ok: false,
        values: [],
        error: `Invalid numeric token "${token}" at position ${i + 1}.`,
      };
    }
    values.push(normalizeZero(num));
  }
  return { ok: true, values, error: '' };
}

/**
 * Formats numbers cleanly without IEEE-754 display noise for integer/decimal payloads.
 */
export function formatMetricNumber(value) {
  if (!Number.isFinite(value)) return '0';
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(4)));
}

export class DroneDeliverySkywayFenwickTree {
  /**
   * Constructs a 1-based Fenwick Tree either of a given size (zero-filled)
   * or immediately populated from an initial numeric array.
   * @param {number|number[]} [sizeOrArray=0]
   */
  constructor(sizeOrArray = 0) {
    if (Array.isArray(sizeOrArray)) {
      this.n = 0;
      this.tree = [0];
      this.values = [0];
      this.build(sizeOrArray);
      return;
    }

    if (!Number.isInteger(sizeOrArray) || sizeOrArray < 0) {
      throw new RangeError(`Fenwick Tree size must be a non-negative integer, received ${sizeOrArray}`);
    }

    this.n = sizeOrArray;
    this.tree = new Array(sizeOrArray + 1).fill(0);
    this.values = new Array(sizeOrArray + 1).fill(0);
  }

  /**
   * Computes lowest set bit value: i & -i.
   * @param {number} index 1-based positive integer index
   * @returns {number}
   */
  static lowbit(index) {
    if (!Number.isInteger(index) || index < 1) {
      throw new RangeError(`Lowbit requires a 1-based positive integer, received ${index}`);
    }
    return index & -index;
  }

  /**
   * Returns logical element count (excluding dummy 0 index).
   * @returns {number}
   */
  get size() {
    return this.n;
  }

  /**
   * Builds the Fenwick Tree in O(n) time from a 0-based JavaScript array.
   * Internally stores 1-based indices [1..n] with sentinel index 0 kept at 0.
   * @param {number[]} arr
   * @returns {DroneDeliverySkywayFenwickTree}
   */
  build(arr) {
    if (!Array.isArray(arr)) {
      throw new TypeError('Fenwick Tree build(arr) requires an Array of finite numbers.');
    }

    const len = arr.length;
    const nextValues = new Array(len + 1).fill(0);
    const nextTree = new Array(len + 1).fill(0);

    for (let i = 1; i <= len; i += 1) {
      const raw = arr[i - 1];
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        throw new TypeError(`Array element at index ${i - 1} must be a finite number.`);
      }
      const value = normalizeZero(raw);
      nextValues[i] = value;
      nextTree[i] = normalizeZero(nextTree[i] + value);
      const parent = i + (i & -i);
      if (parent <= len) {
        nextTree[parent] = normalizeZero(nextTree[parent] + nextTree[i]);
      }
    }

    this.n = len;
    this.values = nextValues;
    this.tree = nextTree;
    return this;
  }

  /**
   * Validates that `index` lies within 1-based bounds [1, this.n].
   * @param {number} index
   */
  #assertValidIndex(index) {
    if (!Number.isInteger(index) || index < 1 || index > this.n) {
      throw new RangeError(`Fenwick index ${index} out of bounds [1, ${this.n}]`);
    }
  }

  /**
   * Applies an additive delta at 1-based `index` in O(log n) time.
   * Propagates upward across responsible BIT nodes via `i += i & -i`.
   * @param {number} index 1-based index in [1, n]
   * @param {number} delta Finite additive delta
   * @returns {DroneDeliverySkywayFenwickTree}
   */
  update(index, delta) {
    this.#assertValidIndex(index);
    if (typeof delta !== 'number' || !Number.isFinite(delta)) {
      throw new TypeError(`Fenwick update delta must be a finite number, received ${delta}`);
    }

    const cleanDelta = normalizeZero(delta);
    this.values[index] = normalizeZero(this.values[index] + cleanDelta);
    for (let i = index; i <= this.n; i += i & -i) {
      this.tree[i] = normalizeZero(this.tree[i] + cleanDelta);
    }
    return this;
  }

  /**
   * Computes prefix sum over 1-based range [1, index] in O(log n) time.
   * Returns 0 for index <= 0; clamps index > n to n.
   * @param {number} index 1-based inclusive upper bound
   * @returns {number}
   */
  prefixSum(index) {
    if (!Number.isInteger(index)) {
      throw new RangeError(`Fenwick prefixSum index must be an integer, received ${index}`);
    }
    if (index <= 0 || this.n === 0) {
      return 0;
    }

    const bounded = Math.min(index, this.n);
    let sum = 0;
    for (let i = bounded; i > 0; i -= i & -i) {
      sum += this.tree[i];
    }
    return normalizeZero(sum);
  }

  /**
   * Computes inclusive range sum over 1-based interval [l, r] in O(log n) time.
   * Returns 0 when the tree is empty, l > r, or the interval lies outside [1, n].
   * @param {number} l 1-based left bound (inclusive)
   * @param {number} r 1-based right bound (inclusive)
   * @returns {number}
   */
  rangeSum(l, r) {
    if (!Number.isInteger(l) || !Number.isInteger(r)) {
      throw new RangeError(`Fenwick rangeSum bounds [${l}, ${r}] must be integers`);
    }
    if (this.n === 0 || l > r || r < 1 || l > this.n) {
      return 0;
    }

    const left = Math.max(1, l);
    const right = Math.min(this.n, r);
    if (left > right) {
      return 0;
    }
    return normalizeZero(this.prefixSum(right) - this.prefixSum(left - 1));
  }

  /**
   * Returns the stored raw element value at 1-based `index`.
   * @param {number} index
   * @returns {number}
   */
  pointValue(index) {
    this.#assertValidIndex(index);
    return this.values[index];
  }

  /**
   * Sets the element at 1-based `index` to `targetValue` via `update(index, targetValue - current)`.
   * @param {number} index
   * @param {number} targetValue
   * @returns {DroneDeliverySkywayFenwickTree}
   */
  setValue(index, targetValue) {
    this.#assertValidIndex(index);
    if (typeof targetValue !== 'number' || !Number.isFinite(targetValue)) {
      throw new TypeError(`Fenwick setValue target must be a finite number, received ${targetValue}`);
    }
    const delta = targetValue - this.values[index];
    return this.update(index, delta);
  }

  /**
   * Returns total sum across all elements [1, n].
   * @returns {number}
   */
  totalSum() {
    return this.prefixSum(this.n);
  }

  /**
   * Returns a shallow copy of the logical 0-based values array [A[1], ..., A[n]].
   * @returns {number[]}
   */
  getValues() {
    return this.values.slice(1);
  }

  /**
   * Returns a shallow copy of the internal 1-based BIT array (with tree[0] === 0).
   * @returns {number[]}
   */
  getTree() {
    return this.tree.slice();
  }

  /**
   * Returns lowbit responsibility descriptors for every 1-based BIT slot [1..n].
   * @returns {Array<object>}
   */
  getCellDescriptors() {
    if (this.n === 0) return [];
    const bitWidth = Math.max(1, this.n.toString(2).length);
    const childrenMap = new Map();
    for (let i = 1; i <= this.n; i += 1) {
      childrenMap.set(i, []);
    }

    for (let i = 1; i <= this.n; i += 1) {
      const parent = i + (i & -i);
      if (parent <= this.n) {
        childrenMap.get(parent).push(i);
      }
    }

    const descriptors = [];
    for (let i = 1; i <= this.n; i += 1) {
      const lowbit = i & -i;
      const rangeStart = i - lowbit + 1;
      const parent = i + lowbit <= this.n ? i + lowbit : null;
      descriptors.push({
        index: i,
        bitWidth,
        binary: i.toString(2).padStart(bitWidth, '0'),
        lowbit,
        lowbitBinary: lowbit.toString(2).padStart(bitWidth, '0'),
        rangeStart,
        rangeEnd: i,
        bitValue: this.tree[i],
        rawValue: this.values[i],
        parent,
        children: childrenMap.get(i),
      });
    }
    return descriptors;
  }

  /**
   * Returns the ordered sequence of 1-based BIT cells visited when updating `index`.
   * @param {number} index
   * @param {number} [delta=0]
   * @returns {object}
   */
  getUpdateTrace(index, delta = 0) {
    this.#assertValidIndex(index);
    if (typeof delta !== 'number' || !Number.isFinite(delta)) {
      throw new TypeError(`Fenwick update delta must be a finite number, received ${delta}`);
    }

    const bitWidth = Math.max(1, this.n.toString(2).length);
    const steps = [];
    const touchedIndices = [];
    let stepNum = 1;

    for (let i = index; i <= this.n; i += i & -i) {
      const lowbit = i & -i;
      const nextIndex = i + lowbit <= this.n ? i + lowbit : null;
      steps.push({
        step: stepNum,
        index: i,
        binary: i.toString(2).padStart(bitWidth, '0'),
        lowbit,
        lowbitBinary: lowbit.toString(2).padStart(bitWidth, '0'),
        rangeStart: i - lowbit + 1,
        rangeEnd: i,
        currentBitValue: this.tree[i],
        projectedBitValue: this.tree[i] + delta,
        nextIndex,
      });
      touchedIndices.push(i);
      stepNum += 1;
    }

    return {
      index,
      delta,
      steps,
      touchedIndices,
    };
  }

  /**
   * Executes `update(index, delta)` and returns the step-by-step before/after mutation trace.
   * @param {number} index
   * @param {number} delta
   * @returns {object}
   */
  applyUpdateWithTrace(index, delta) {
    const beforeRaw = this.pointValue(index);
    const trace = this.getUpdateTrace(index, delta);
    const steps = trace.steps.map((s) => ({
      ...s,
      beforeBitValue: s.currentBitValue,
      afterBitValue: s.projectedBitValue,
    }));
    this.update(index, delta);
    return {
      index,
      delta,
      beforeRawValue: beforeRaw,
      afterRawValue: this.values[index],
      steps,
      touchedIndices: trace.touchedIndices,
    };
  }

  /**
   * Computes prefix sum trace over [1, index] showing each BIT node peeled via `i -= i & -i`.
   * @param {number} index
   * @returns {object}
   */
  getPrefixTrace(index) {
    if (!Number.isInteger(index)) {
      throw new RangeError(`Fenwick prefix trace index must be an integer, received ${index}`);
    }

    const boundedIndex = index <= 0 || this.n === 0 ? 0 : Math.min(index, this.n);
    const bitWidth = Math.max(1, this.n.toString(2).length);
    const steps = [];
    const touchedIndices = [];
    let runningSum = 0;
    let stepNum = 1;

    for (let i = boundedIndex; i > 0; i -= i & -i) {
      const lowbit = i & -i;
      const contribution = this.tree[i];
      runningSum += contribution;
      const nextIndex = i - lowbit;
      steps.push({
        step: stepNum,
        index: i,
        binary: i.toString(2).padStart(bitWidth, '0'),
        lowbit,
        lowbitBinary: lowbit.toString(2).padStart(bitWidth, '0'),
        rangeStart: i - lowbit + 1,
        rangeEnd: i,
        contribution,
        runningSum,
        nextIndex: nextIndex > 0 ? nextIndex : null,
      });
      touchedIndices.push(i);
      stepNum += 1;
    }

    return {
      requestedIndex: index,
      boundedIndex,
      sum: runningSum,
      steps,
      touchedIndices,
    };
  }

  /**
   * Computes range sum trace for [l, r] decomposing into prefixSum(R) - prefixSum(L - 1).
   * Identifies additive, subtractive, and common cancelled BIT nodes.
   * @param {number} l
   * @param {number} r
   * @returns {object}
   */
  getRangeTrace(l, r) {
    if (!Number.isInteger(l) || !Number.isInteger(r)) {
      throw new RangeError(`Fenwick range trace bounds [${l}, ${r}] must be integers`);
    }

    const empty = this.n === 0 || l > r || r < 1 || l > this.n;
    if (empty) {
      return {
        l,
        r,
        leftClamped: l,
        rightClamped: r,
        isEmpty: true,
        rangeSum: 0,
        rightTrace: this.getPrefixTrace(0),
        leftMinusOneTrace: this.getPrefixTrace(0),
        addIndices: [],
        subtractIndices: [],
        cancelledIndices: [],
      };
    }

    const leftClamped = Math.max(1, l);
    const rightClamped = Math.min(this.n, r);
    const rightTrace = this.getPrefixTrace(rightClamped);
    const leftMinusOneTrace = this.getPrefixTrace(leftClamped - 1);

    const addSet = new Set(rightTrace.touchedIndices);
    const subSet = new Set(leftMinusOneTrace.touchedIndices);
    const cancelledIndices = rightTrace.touchedIndices.filter((idx) => subSet.has(idx));
    const cancelSet = new Set(cancelledIndices);

    return {
      l,
      r,
      leftClamped,
      rightClamped,
      isEmpty: false,
      rangeSum: rightTrace.sum - leftMinusOneTrace.sum,
      rightTrace,
      leftMinusOneTrace,
      addIndices: rightTrace.touchedIndices.filter((idx) => !cancelSet.has(idx)),
      subtractIndices: leftMinusOneTrace.touchedIndices.filter((idx) => !cancelSet.has(idx)),
      cancelledIndices,
    };
  }
}

function createBitBinaryBadge(doc, index, bitWidth) {
  const { prefix, lowbitDigit, trailing } = formatLowbitBinary(index, bitWidth);
  const wrap = doc.createElement('span');
  wrap.className = 'bit-binary';

  if (prefix) {
    const preSpan = doc.createElement('span');
    preSpan.className = 'bit-binary__rest';
    preSpan.textContent = prefix;
    wrap.append(preSpan);
  }
  if (lowbitDigit) {
    const lowSpan = doc.createElement('span');
    lowSpan.className = 'bit-binary__lowbit';
    lowSpan.textContent = lowbitDigit;
    wrap.append(lowSpan);
  }
  if (trailing) {
    const trailSpan = doc.createElement('span');
    trailSpan.className = 'bit-binary__rest';
    trailSpan.textContent = trailing;
    wrap.append(trailSpan);
  }

  return wrap;
}

/**
 * Mounts the interactive Fenwick Tree workbench onto `doc`.
 * Separated cleanly from the pure engine so Node tests can validate UI behavior with a mock DOM.
 * @param {Document} doc
 * @returns {DroneDeliverySkywayFenwickTree|null}
 */
export function mountFenwickTreeApp(doc) {
  const arrInput = doc.getElementById('arr-input');
  const buildBtn = doc.getElementById('build-btn');
  const resetBtn = doc.getElementById('reset-btn');
  const clearBtn = doc.getElementById('clear-btn');

  const updIdxInput = doc.getElementById('upd-idx');
  const updDeltaInput = doc.getElementById('upd-delta');
  const updBtn = doc.getElementById('upd-btn');

  const prefixIdxInput = doc.getElementById('prefix-idx');
  const prefixBtn = doc.getElementById('prefix-btn');

  const queryLInput = doc.getElementById('q-l');
  const queryRInput = doc.getElementById('q-r');
  const queryBtn = doc.getElementById('query-btn');

  const statusEl = doc.getElementById('bit-status');
  const metricSizeEl = doc.getElementById('metric-size');
  const metricTotalEl = doc.getElementById('metric-total');
  const metricLowbitEl = doc.getElementById('metric-lowbit');
  const metricDepthEl = doc.getElementById('metric-depth');
  const metricResultEl = doc.getElementById('metric-result');

  const rawArrayGrid = doc.getElementById('raw-array-grid');
  const bitGrid = doc.getElementById('bit-grid');
  const bitmaskBars = doc.getElementById('bitmask-bars');
  const bitmaskScale = doc.getElementById('bitmask-scale');
  const traceSummary = doc.getElementById('trace-summary');
  const traceList = doc.getElementById('trace-list');
  const overflowNotice = doc.getElementById('overflow-notice');

  if (!arrInput || !bitGrid || !statusEl) {
    return null;
  }

  const presetButtons = Array.from(doc.querySelectorAll('[data-preset]'));
  const bit = new DroneDeliverySkywayFenwickTree();

  let activeMode = 'build'; // 'build' | 'update' | 'prefix' | 'range'
  let updateSet = new Set();
  let addSet = new Set();
  let subSet = new Set();
  let cancelSet = new Set();
  let rawRange = null; // { start, end }
  let selectedIndex = null;
  let lastResultText = 'Ready';
  let lastOpsDepth = 0;
  let traceSteps = [];
  let traceHeadline = 'Build initialized. Select Point Add, Prefix Sum, or Range Sum to trace O(log n) lowbit jumps.';
  let currentPresetKey = 'corridor';

  const setStatus = (message, isError = false) => {
    statusEl.textContent = message;
    statusEl.className = isError ? 'status-line is-error' : 'status-line';
  };

  const syncPresetButtons = (activeKey) => {
    for (const btn of presetButtons) {
      btn.classList.toggle('is-active', btn.dataset.preset === activeKey);
    }
  };

  const syncBoundsAttributes = () => {
    const maxAttr = bit.n > 0 ? String(bit.n) : '1';
    if (updIdxInput) updIdxInput.max = maxAttr;
    if (prefixIdxInput) prefixIdxInput.max = maxAttr;
    if (queryLInput) queryLInput.max = maxAttr;
    if (queryRInput) queryRInput.max = maxAttr;
  };

  const resolveCellStateClass = (index) => {
    const classes = [];
    if (updateSet.has(index)) classes.push('is-update-path');
    if (cancelSet.has(index)) classes.push('is-query-cancel');
    else if (addSet.has(index)) classes.push('is-query-add');
    else if (subSet.has(index)) classes.push('is-query-sub');
    if (selectedIndex === index) classes.push('is-selected');
    return classes.join(' ');
  };

  const renderMetrics = () => {
    const maxSpan = bit.n > 0 ? 1 << Math.floor(Math.log2(bit.n)) : 0;
    if (metricSizeEl) metricSizeEl.textContent = String(bit.n);
    if (metricTotalEl) metricTotalEl.textContent = formatMetricNumber(bit.totalSum());
    if (metricLowbitEl) metricLowbitEl.textContent = bit.n > 0 ? `${maxSpan} (1..${maxSpan})` : '0';
    if (metricDepthEl) metricDepthEl.textContent = `${lastOpsDepth} node${lastOpsDepth === 1 ? '' : 's'}`;
    if (metricResultEl) metricResultEl.textContent = lastResultText;
  };

  const inspectCell = (cell) => {
    selectedIndex = cell.index;
    if (updIdxInput) updIdxInput.value = String(cell.index);
    if (prefixIdxInput) prefixIdxInput.value = String(cell.index);
    const trace = bit.getUpdateTrace(cell.index, 0);
    activeMode = 'inspect';
    updateSet = new Set(trace.touchedIndices);
    addSet = new Set();
    subSet = new Set();
    cancelSet = new Set();
    rawRange = { start: cell.rangeStart, end: cell.rangeEnd };
    lastOpsDepth = trace.touchedIndices.length;
    lastResultText = `BIT[${cell.index}] = ${formatMetricNumber(cell.bitValue)}`;
    traceHeadline = `Inspecting #${cell.index}: BIT[${cell.index}] covers [${cell.rangeStart}..${cell.rangeEnd}] (lowbit=${cell.lowbit}); updates propagate via [${trace.touchedIndices.join(' -> ')}].`;
    traceSteps = trace.steps.map((s) => ({
      tag: 'PROP',
      tagClass: 'is-update',
      text: `BIT[${s.index}] (${s.binary}) lowbit=${s.lowbit} covers [${s.rangeStart}..${s.rangeEnd}] = ${formatMetricNumber(s.currentBitValue)}`,
    }));
    setStatus(`Selected index #${cell.index} (lowbit=${cell.lowbit}, span [${cell.rangeStart}..${cell.rangeEnd}]).`);
    renderAll();
  };

  const renderRawArray = (descriptors) => {
    if (!rawArrayGrid) return;
    rawArrayGrid.replaceChildren();

    if (descriptors.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = 'Array is empty (n = 0). Enter comma-separated numbers and click Build BIT.';
      rawArrayGrid.append(empty);
      return;
    }

    const fragment = doc.createDocumentFragment();
    for (const cell of descriptors) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'raw-cell';
      btn.dataset.index = String(cell.index);

      if (selectedIndex === cell.index) btn.classList.add('is-selected');
      if (activeMode === 'update' && selectedIndex === cell.index) btn.classList.add('is-updated');
      if (rawRange && cell.index >= rawRange.start && cell.index <= rawRange.end) {
        btn.classList.add('is-in-range');
      }

      const idxLabel = doc.createElement('span');
      idxLabel.className = 'raw-cell__idx';
      idxLabel.textContent = `A[${cell.index}]`;

      const valLabel = doc.createElement('strong');
      valLabel.className = 'raw-cell__val';
      valLabel.textContent = formatMetricNumber(cell.rawValue);

      btn.append(idxLabel, valLabel);
      btn.addEventListener('click', () => inspectCell(cell));

      fragment.append(btn);
    }
    rawArrayGrid.append(fragment);
  };

  const renderBitCells = (descriptors) => {
    bitGrid.replaceChildren();
    if (descriptors.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = 'No BIT slots allocated. Index 0 acts as the internal dummy sentinel.';
      bitGrid.append(empty);
      return;
    }

    const fragment = doc.createDocumentFragment();
    for (const cell of descriptors) {
      const card = doc.createElement('button');
      card.type = 'button';
      const stateCls = resolveCellStateClass(cell.index);
      card.className = stateCls ? `bit-cell ${stateCls}` : 'bit-cell';
      card.dataset.index = String(cell.index);

      const topRow = doc.createElement('div');
      topRow.className = 'bit-cell__top';

      const idxEl = doc.createElement('span');
      idxEl.className = 'bit-cell__index';
      idxEl.textContent = `#${cell.index}`;

      const lowbitChip = doc.createElement('span');
      lowbitChip.className = 'bit-cell__lowbit';
      lowbitChip.textContent = `lb=${cell.lowbit}`;

      topRow.append(idxEl, lowbitChip);

      const valEl = doc.createElement('div');
      valEl.className = 'bit-cell__value';
      valEl.textContent = formatMetricNumber(cell.bitValue);

      const metaRow = doc.createElement('div');
      metaRow.className = 'bit-cell__meta';
      metaRow.append(createBitBinaryBadge(doc, cell.index, cell.bitWidth));

      const spanEl = doc.createElement('span');
      spanEl.className = 'bit-cell__span';
      spanEl.textContent = `[${cell.rangeStart}..${cell.rangeEnd}]`;

      metaRow.append(spanEl);

      let roleBadge = null;
      if (cancelSet.has(cell.index)) {
        roleBadge = 'CANCELLED (+ & -)';
      } else if (addSet.has(cell.index)) {
        roleBadge = '+ADD';
      } else if (subSet.has(cell.index)) {
        roleBadge = '-SUB';
      } else if (updateSet.has(cell.index)) {
        roleBadge = 'UPDATE';
      }

      card.append(topRow, valEl, metaRow);
      if (roleBadge) {
        const tag = doc.createElement('div');
        tag.className = 'bit-cell__role';
        tag.textContent = roleBadge;
        card.append(tag);
      }

      card.addEventListener('click', () => inspectCell(cell));
      fragment.append(card);
    }
    bitGrid.append(fragment);
  };

  const renderBitmaskBars = (descriptors) => {
    if (!bitmaskBars) return;
    bitmaskBars.replaceChildren();
    if (bitmaskScale) bitmaskScale.replaceChildren();

    if (descriptors.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = 'Build a non-empty array to inspect bitmask responsibility range bars.';
      bitmaskBars.append(empty);
      return;
    }

    const totalCols = descriptors.length;
    if (bitmaskScale) {
      const scaleFrag = doc.createDocumentFragment();
      for (let col = 1; col <= totalCols; col += 1) {
        const tick = doc.createElement('span');
        tick.className = 'scale-tick';
        tick.textContent = String(col);
        scaleFrag.append(tick);
      }
      bitmaskScale.append(scaleFrag);
    }

    const fragment = doc.createDocumentFragment();
    for (const cell of descriptors) {
      const row = doc.createElement('div');
      const stateCls = resolveCellStateClass(cell.index);
      row.className = stateCls ? `bitmask-row ${stateCls}` : 'bitmask-row';
      row.dataset.index = String(cell.index);

      const labelCol = doc.createElement('div');
      labelCol.className = 'bitmask-label';

      const idxText = doc.createElement('strong');
      idxText.textContent = `#${cell.index}`;

      const binNode = createBitBinaryBadge(doc, cell.index, cell.bitWidth);
      labelCol.append(idxText, binNode);

      const track = doc.createElement('div');
      track.className = 'bitmask-track';

      const bar = doc.createElement('div');
      bar.className = stateCls ? `bitmask-bar ${stateCls}` : 'bitmask-bar';
      const leftPct = ((cell.rangeStart - 1) / totalCols) * 100;
      const widthPct = (cell.lowbit / totalCols) * 100;
      bar.style.left = `${leftPct.toFixed(4)}%`;
      bar.style.width = `${widthPct.toFixed(4)}%`;

      const barLabel = doc.createElement('span');
      barLabel.className = 'bitmask-bar__text';
      barLabel.textContent = `[${cell.rangeStart}..${cell.rangeEnd}] = ${formatMetricNumber(cell.bitValue)}`;
      bar.append(barLabel);

      track.append(bar);

      const sumCol = doc.createElement('div');
      sumCol.className = 'bitmask-sum';
      sumCol.textContent = `lb ${cell.lowbit}`;

      row.append(labelCol, track, sumCol);
      fragment.append(row);
    }
    bitmaskBars.append(fragment);
  };

  const renderTrace = () => {
    if (traceSummary) {
      traceSummary.textContent = traceHeadline;
    }
    if (!traceList) return;
    traceList.replaceChildren();

    if (traceSteps.length === 0) {
      const item = doc.createElement('li');
      item.className = 'trace-empty';
      item.textContent = 'No active BIT traversal steps yet.';
      traceList.append(item);
      return;
    }

    const fragment = doc.createDocumentFragment();
    for (const step of traceSteps) {
      const li = doc.createElement('li');
      li.className = 'trace-item';

      const badge = doc.createElement('span');
      badge.className = `trace-tag ${step.tagClass}`;
      badge.textContent = step.tag;

      const body = doc.createElement('span');
      body.className = 'trace-text';
      body.textContent = step.text;

      li.append(badge, body);
      fragment.append(li);
    }
    traceList.append(fragment);
  };

  const renderAll = () => {
    const allDescriptors = bit.getCellDescriptors();
    const visibleDescriptors = allDescriptors.slice(0, MAX_RENDER_CELLS);

    if (overflowNotice) {
      if (allDescriptors.length > MAX_RENDER_CELLS) {
        overflowNotice.hidden = false;
        overflowNotice.textContent = `Showing first ${MAX_RENDER_CELLS} of ${allDescriptors.length} BIT cells to keep visualizer layout responsive (full engine supports all ${allDescriptors.length}).`;
      } else {
        overflowNotice.hidden = true;
        overflowNotice.textContent = '';
      }
    }

    syncBoundsAttributes();
    renderMetrics();
    renderRawArray(visibleDescriptors);
    renderBitCells(visibleDescriptors);
    renderBitmaskBars(visibleDescriptors);
    renderTrace();
  };

  const handleBuild = (customMessage = '') => {
    const parsed = parseNumberList(arrInput.value);
    if (!parsed.ok) {
      setStatus(parsed.error, true);
      return;
    }

    bit.build(parsed.values);
    activeMode = 'build';
    updateSet = new Set();
    addSet = new Set();
    subSet = new Set();
    cancelSet = new Set();
    rawRange = null;
    selectedIndex = null;
    lastOpsDepth = 0;
    lastResultText = `n = ${bit.n}`;
    traceHeadline = `Built 1-based Fenwick Tree of size n = ${bit.n} in O(n) via parent lowbit propagation (tree[0] = 0 sentinel).`;
    traceSteps = bit.getCellDescriptors().slice(0, 8).map((d) => ({
      tag: 'INIT',
      tagClass: 'is-init',
      text: `BIT[${d.index}] (${d.binary}) covers [${d.rangeStart}..${d.rangeEnd}] (lowbit=${d.lowbit}) -> ${formatMetricNumber(d.bitValue)}`,
    }));

    setStatus(customMessage || `Built 1-based Fenwick Tree with ${bit.n} sector${bit.n === 1 ? '' : 's'}. Total sum = ${formatMetricNumber(bit.totalSum())}.`);
    renderAll();
  };

  const parseRequiredNumber = (inputEl) => {
    const raw = String(inputEl?.value ?? '').trim();
    if (!raw) return Number.NaN;
    return Number(raw);
  };

  const handlePointUpdate = () => {
    if (bit.n === 0) {
      setStatus('Cannot update an empty Fenwick Tree. Build a non-empty array first.', true);
      return;
    }
    const idx = parseRequiredNumber(updIdxInput);
    const delta = parseRequiredNumber(updDeltaInput);

    if (!Number.isInteger(idx) || idx < 1 || idx > bit.n) {
      setStatus(`Point update index must be a 1-based integer in [1, ${bit.n}].`, true);
      return;
    }
    if (!Number.isFinite(delta)) {
      setStatus('Point update delta must be a finite number.', true);
      return;
    }

    const trace = bit.applyUpdateWithTrace(idx, delta);
    activeMode = 'update';
    updateSet = new Set(trace.touchedIndices);
    addSet = new Set();
    subSet = new Set();
    cancelSet = new Set();
    rawRange = { start: idx, end: idx };
    selectedIndex = idx;
    lastOpsDepth = trace.steps.length;
    const signDelta = delta >= 0 ? `+${formatMetricNumber(delta)}` : formatMetricNumber(delta);
    lastResultText = `A[${idx}] = ${formatMetricNumber(trace.afterRawValue)}`;
    traceHeadline = `Point Add update(${idx}, ${signDelta}): walked i += (i & -i) across ${trace.steps.length} BIT node(s) [${trace.touchedIndices.join(' -> ')}].`;
    traceSteps = trace.steps.map((s) => ({
      tag: `STEP ${s.step}`,
      tagClass: 'is-update',
      text: `i=${s.index} (${s.binary}, lowbit=${s.lowbit}, span [${s.rangeStart}..${s.rangeEnd}]): ${formatMetricNumber(s.beforeBitValue)} -> ${formatMetricNumber(s.afterBitValue)}${s.nextIndex ? ` | next i=${s.nextIndex}` : ' | root reached'}`,
    }));

    setStatus(`Added ${signDelta} at 1-based index #${idx} (A[${idx}] = ${formatMetricNumber(trace.afterRawValue)}).`);
    renderAll();
  };

  const handlePrefixQuery = () => {
    if (bit.n === 0) {
      setStatus('Tree is empty (n = 0). prefixSum(0) = 0.', false);
      return;
    }
    const idx = parseRequiredNumber(prefixIdxInput);
    if (!Number.isInteger(idx)) {
      setStatus('Prefix index K must be an integer.', true);
      return;
    }

    const trace = bit.getPrefixTrace(idx);
    activeMode = 'prefix';
    updateSet = new Set();
    addSet = new Set(trace.touchedIndices);
    subSet = new Set();
    cancelSet = new Set();
    rawRange = trace.boundedIndex > 0 ? { start: 1, end: trace.boundedIndex } : null;
    selectedIndex = trace.boundedIndex > 0 ? trace.boundedIndex : null;
    lastOpsDepth = trace.steps.length;
    lastResultText = formatMetricNumber(trace.sum);
    traceHeadline = trace.boundedIndex === 0
      ? `prefixSum(${idx}) = 0 (1-based empty prefix [1..0]).`
      : `prefixSum(${idx}) = ${formatMetricNumber(trace.sum)} by stripping lowbits i -= (i & -i): [${trace.touchedIndices.join(' -> ')}].`;
    traceSteps = trace.steps.map((s) => ({
      tag: `+BIT[${s.index}]`,
      tagClass: 'is-add',
      text: `i=${s.index} (${s.binary}, lowbit=${s.lowbit}, span [${s.rangeStart}..${s.rangeEnd}]): +${formatMetricNumber(s.contribution)} -> running sum ${formatMetricNumber(s.runningSum)}`,
    }));

    setStatus(`prefixSum(${idx}) = ${formatMetricNumber(trace.sum)} (${trace.steps.length} BIT node${trace.steps.length === 1 ? '' : 's'} read).`);
    renderAll();
  };

  const handleRangeQuery = () => {
    const l = parseRequiredNumber(queryLInput);
    const r = parseRequiredNumber(queryRInput);
    if (!Number.isInteger(l) || !Number.isInteger(r)) {
      setStatus('Range bounds L and R must be integers.', true);
      return;
    }

    const trace = bit.getRangeTrace(l, r);
    activeMode = 'range';
    updateSet = new Set();
    addSet = new Set(trace.addIndices);
    subSet = new Set(trace.subtractIndices);
    cancelSet = new Set(trace.cancelledIndices);
    rawRange = trace.isEmpty ? null : { start: trace.leftClamped, end: trace.rightClamped };
    selectedIndex = null;
    lastOpsDepth = trace.rightTrace.steps.length + trace.leftMinusOneTrace.steps.length;
    lastResultText = formatMetricNumber(trace.rangeSum);

    if (trace.isEmpty) {
      traceHeadline = `rangeSum(${l}, ${r}) = 0 (empty or out-of-bounds interval for n = ${bit.n}).`;
      traceSteps = [];
      setStatus(`rangeSum(${l}, ${r}) = 0 (empty interval).`);
    } else {
      traceHeadline = `rangeSum(${l}, ${r}) = prefixSum(${trace.rightClamped}) (${formatMetricNumber(trace.rightTrace.sum)}) - prefixSum(${trace.leftClamped - 1}) (${formatMetricNumber(trace.leftMinusOneTrace.sum)}) = ${formatMetricNumber(trace.rangeSum)}.`;
      const cancelSetLocal = new Set(trace.cancelledIndices);
      traceSteps = [
        ...trace.rightTrace.steps.map((s) => ({
          tag: cancelSetLocal.has(s.index) ? 'CANCEL' : `+BIT[${s.index}]`,
          tagClass: cancelSetLocal.has(s.index) ? 'is-cancel' : 'is-add',
          text: `R-chain i=${s.index} (${s.binary}, [${s.rangeStart}..${s.rangeEnd}]): +${formatMetricNumber(s.contribution)}${cancelSetLocal.has(s.index) ? ' (cancels with L-1 chain)' : ''}`,
        })),
        ...trace.leftMinusOneTrace.steps.map((s) => ({
          tag: cancelSetLocal.has(s.index) ? 'CANCEL' : `-BIT[${s.index}]`,
          tagClass: cancelSetLocal.has(s.index) ? 'is-cancel' : 'is-sub',
          text: `(L-1)-chain i=${s.index} (${s.binary}, [${s.rangeStart}..${s.rangeEnd}]): -${formatMetricNumber(s.contribution)}${cancelSetLocal.has(s.index) ? ' (cancels with R chain)' : ''}`,
        })),
      ];
      setStatus(`rangeSum(${l}, ${r}) = ${formatMetricNumber(trace.rangeSum)}.`);
    }

    renderAll();
  };

  const loadPreset = (presetKey) => {
    const preset = SKYWAY_BIT_PRESETS[presetKey];
    if (!preset) return;
    currentPresetKey = presetKey;
    arrInput.value = preset.values.join(', ');
    if (updIdxInput) updIdxInput.value = String(preset.updateIndex);
    if (updDeltaInput) updDeltaInput.value = String(preset.updateDelta);
    if (prefixIdxInput) prefixIdxInput.value = String(preset.prefixIndex);
    if (queryLInput) queryLInput.value = String(preset.rangeL);
    if (queryRInput) queryRInput.value = String(preset.rangeR);
    syncPresetButtons(presetKey);
    handleBuild(`Loaded "${preset.label}" preset (${preset.values.length} sectors).`);
  };

  buildBtn?.addEventListener('click', () => handleBuild());
  updBtn?.addEventListener('click', handlePointUpdate);
  prefixBtn?.addEventListener('click', handlePrefixQuery);
  queryBtn?.addEventListener('click', handleRangeQuery);

  resetBtn?.addEventListener('click', () => loadPreset(currentPresetKey));
  clearBtn?.addEventListener('click', () => {
    arrInput.value = '';
    handleBuild('Cleared Fenwick Tree (n = 0).');
  });

  for (const btn of presetButtons) {
    btn.addEventListener('click', () => {
      loadPreset(btn.dataset.preset);
    });
  }

  if (!arrInput.value.trim()) {
    loadPreset('corridor');
  } else {
    syncPresetButtons(currentPresetKey);
    handleBuild();
  }

  return bit;
}

if (typeof document !== 'undefined') {
  mountFenwickTreeApp(document);
}
