/**
 * PULSE-WOD // Fitness Crossfit Pro — Rope Binary-Tree Text Editor Buffer
 * Stores bounded leaf string chunks and cached subtree weight/length/height
 * metadata to execute O(log n) character indexing, split, concat, insert,
 * delete, and slice operations with Fibonacci-bound automatic rebalancing.
 */

const DEFAULT_CHUNK_SIZE = 16;
const MAX_RENDER_NODES = 127;

/**
 * Computes the maximum tree height permitted for `totalLength` under Boehm's
 * Fibonacci balance invariant (a rope of height h satisfies totalLength >= F_{h+2}).
 * @param {number} totalLength
 * @returns {number}
 */
export function fibonacciMaxHeight(totalLength) {
  if (totalLength <= 1) return 0;
  let prev = 1; // F_2
  let curr = 2; // F_3
  let height = 0;
  while (curr <= totalLength) {
    const next = prev + curr;
    prev = curr;
    curr = next;
    height += 1;
  }
  return height;
}

class RopeNode {
  /**
   * Immutable binary rope node.
   * Internal nodes cache `weight === left.totalLength` and
   * `totalLength === left.totalLength + right.totalLength`.
   */
  constructor(text = '', left = null, right = null) {
    if (left || right) {
      this.text = '';
      this.left = left;
      this.right = right;
      this.weight = left ? left.totalLength : 0;
      this.totalLength = this.weight + (right ? right.totalLength : 0);
      this.height = 1 + Math.max(left ? left.height : -1, right ? right.height : -1);
      this.leafCount = (left ? left.leafCount : 0) + (right ? right.leafCount : 0);
    } else {
      this.text = text;
      this.left = null;
      this.right = null;
      this.weight = text.length;
      this.totalLength = text.length;
      this.height = 0;
      this.leafCount = 1;
    }
  }

  get isLeaf() {
    return this.left === null && this.right === null;
  }
}

function normalizeSliceIndex(rawIndex, length) {
  if (rawIndex === undefined) return length;
  const num = Number(rawIndex);
  if (Number.isNaN(num)) return 0;
  const int = Math.trunc(num);
  if (int < 0) return Math.max(length + int, 0);
  return Math.min(int, length);
}

function clampPosition(rawIndex, length) {
  const num = Number(rawIndex);
  if (Number.isNaN(num)) return 0;
  if (num <= 0) return 0;
  if (num >= length) return length;
  return Math.trunc(num);
}

function createEl(tag, className, textContent) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (textContent !== undefined) el.textContent = textContent;
  return el;
}

export class FitnessCrossfitProRopeBuffer {
  /**
   * @param {string} [initial=''] Initial WOD log or document text.
   * @param {number|{chunkSize?: number, autoRebalance?: boolean}} [chunkSizeOrOptions=16]
   */
  constructor(initial = '', chunkSizeOrOptions = DEFAULT_CHUNK_SIZE) {
    let chunkSize = DEFAULT_CHUNK_SIZE;
    let autoRebalance = true;

    if (typeof chunkSizeOrOptions === 'object' && chunkSizeOrOptions !== null) {
      if (chunkSizeOrOptions.chunkSize !== undefined) {
        chunkSize = chunkSizeOrOptions.chunkSize;
      }
      if (chunkSizeOrOptions.autoRebalance !== undefined) {
        autoRebalance = Boolean(chunkSizeOrOptions.autoRebalance);
      }
    } else if (chunkSizeOrOptions !== undefined) {
      chunkSize = chunkSizeOrOptions;
    }

    const parsedChunk = Number(chunkSize);
    this.chunkSize = Number.isFinite(parsedChunk) && parsedChunk >= 1
      ? Math.trunc(parsedChunk)
      : DEFAULT_CHUNK_SIZE;
    this.autoRebalance = autoRebalance;
    this.rebalanceCount = 0;
    this.lastRebalance = null;
    this.lastOp = null;

    const initialStr = initial === null || initial === undefined ? '' : String(initial);
    this.root = this.#buildFromString(initialStr) || new RopeNode('');
  }

  /** Total character length of the buffer in O(1) time. */
  get length() {
    return this.root.totalLength;
  }

  /** Current height of the binary rope tree in O(1) time. */
  get height() {
    return this.root.height;
  }

  /** Maximum height permitted by Boehm's Fibonacci balance bound. */
  get fibonacciLimit() {
    return fibonacciMaxHeight(this.root.totalLength);
  }

  /** Whether the rope currently satisfies the Fibonacci balance invariant. */
  get isBalanced() {
    return this.root.height <= this.fibonacciLimit;
  }

  #buildBalancedFromLeaves(leaves, start = 0, end = leaves.length) {
    const count = end - start;
    if (count <= 0) return null;
    if (count === 1) return leaves[start];
    const mid = start + (count >> 1);
    const left = this.#buildBalancedFromLeaves(leaves, start, mid);
    const right = this.#buildBalancedFromLeaves(leaves, mid, end);
    return new RopeNode('', left, right);
  }

  #buildFromString(str) {
    if (!str || str.length === 0) return null;
    if (str.length <= this.chunkSize) return new RopeNode(str);

    const leaves = [];
    for (let i = 0; i < str.length; i += this.chunkSize) {
      leaves.push(new RopeNode(str.slice(i, i + this.chunkSize)));
    }
    return this.#buildBalancedFromLeaves(leaves);
  }

  #concatNodes(left, right) {
    if (!left || left.totalLength === 0) return right && right.totalLength > 0 ? right : null;
    if (!right || right.totalLength === 0) return left;

    // Coalesce adjacent small leaf chunks in O(1) to prevent fragmentation.
    if (left.isLeaf && right.isLeaf && left.totalLength + right.totalLength <= this.chunkSize) {
      return new RopeNode(left.text + right.text);
    }
    if (
      left.isLeaf &&
      !right.isLeaf &&
      right.left &&
      right.left.isLeaf &&
      left.totalLength + right.left.totalLength <= this.chunkSize
    ) {
      return new RopeNode('', new RopeNode(left.text + right.left.text), right.right);
    }
    if (
      !left.isLeaf &&
      right.isLeaf &&
      left.right &&
      left.right.isLeaf &&
      left.right.totalLength + right.totalLength <= this.chunkSize
    ) {
      return new RopeNode('', left.left, new RopeNode(left.right.text + right.text));
    }

    return new RopeNode('', left, right);
  }

  #splitNode(node, index) {
    if (!node || node.totalLength === 0) return [null, null];
    if (index <= 0) return [null, node];
    if (index >= node.totalLength) return [node, null];

    if (node.isLeaf) {
      const leftText = node.text.slice(0, index);
      const rightText = node.text.slice(index);
      return [
        leftText.length > 0 ? new RopeNode(leftText) : null,
        rightText.length > 0 ? new RopeNode(rightText) : null,
      ];
    }

    if (index === node.weight) {
      return [node.left, node.right];
    }

    if (index < node.weight) {
      const [ll, lr] = this.#splitNode(node.left, index);
      return [ll, this.#concatNodes(lr, node.right)];
    }

    const [rl, rr] = this.#splitNode(node.right, index - node.weight);
    return [this.#concatNodes(node.left, rl), rr];
  }

  #collectLeaves(node = this.root) {
    if (!node || node.totalLength === 0) return [];
    const leaves = [];
    const stack = [node];
    while (stack.length > 0) {
      const curr = stack.pop();
      if (curr.isLeaf) {
        if (curr.text.length > 0) leaves.push(curr);
      } else {
        if (curr.right) stack.push(curr.right);
        if (curr.left) stack.push(curr.left);
      }
    }
    return leaves;
  }

  #maybeRebalance(reason = 'auto') {
    if (!this.autoRebalance || this.isBalanced) {
      return false;
    }
    const result = this.rebalance(reason);
    return result.rebalanced;
  }

  /**
   * Rebuilds the rope from coalesced leaf chunks into a minimum-height balanced
   * binary tree, restoring strict O(log n) traversal bounds.
   */
  rebalance(reason = 'manual') {
    const beforeHeight = this.root.height;
    const beforeLeaves = this.root.leafCount;
    const rawLeaves = this.#collectLeaves(this.root);

    if (rawLeaves.length === 0) {
      this.root = new RopeNode('');
      return {
        rebalanced: false,
        reason,
        beforeHeight,
        afterHeight: 0,
        leavesBefore: beforeLeaves,
        leavesAfter: 1,
        fibLimit: 0,
      };
    }

    const mergedLeaves = [];
    let pending = rawLeaves[0].text;
    for (let i = 1; i < rawLeaves.length; i += 1) {
      const nextText = rawLeaves[i].text;
      if (pending.length + nextText.length <= this.chunkSize) {
        pending += nextText;
      } else {
        mergedLeaves.push(new RopeNode(pending));
        pending = nextText;
      }
    }
    if (pending.length > 0) {
      mergedLeaves.push(new RopeNode(pending));
    }

    const newRoot = this.#buildBalancedFromLeaves(mergedLeaves) || new RopeNode('');
    const changed = newRoot.height < beforeHeight || mergedLeaves.length < beforeLeaves;
    if (!changed) {
      return {
        rebalanced: false,
        reason,
        beforeHeight,
        afterHeight: beforeHeight,
        leavesBefore: beforeLeaves,
        leavesAfter: beforeLeaves,
        fibLimit: this.fibonacciLimit,
      };
    }

    this.root = newRoot;
    this.rebalanceCount += 1;
    this.lastRebalance = {
      reason,
      beforeHeight,
      afterHeight: this.root.height,
      leavesBefore: beforeLeaves,
      leavesAfter: this.root.leafCount,
      fibLimit: this.fibonacciLimit,
    };

    return {
      rebalanced: true,
      ...this.lastRebalance,
    };
  }

  /**
   * Returns the character at 0-based index `i` in O(log n) time via subtree weights.
   * Returns '' when `i` is out of bounds or not a finite number.
   */
  charAt(i) {
    if (typeof i !== 'number' || !Number.isFinite(i)) return '';
    const target = Math.trunc(i);
    if (target < 0 || target >= this.length) return '';

    let node = this.root;
    let idx = target;
    while (!node.isLeaf) {
      if (idx < node.weight) {
        node = node.left;
      } else {
        idx -= node.weight;
        node = node.right;
      }
    }
    return node.text[idx] ?? '';
  }

  /**
   * Executes O(log n) `charAt(i)` while recording visited node path keys for UI inspection.
   */
  traceCharAt(i) {
    if (typeof i !== 'number' || !Number.isFinite(i)) {
      return { char: '', index: i, found: false, pathKeys: [], hops: 0 };
    }
    const target = Math.trunc(i);
    if (target < 0 || target >= this.length) {
      return { char: '', index: target, found: false, pathKeys: [], hops: 0 };
    }

    let node = this.root;
    let idx = target;
    let pathKey = '0';
    const pathKeys = [pathKey];

    while (!node.isLeaf) {
      if (idx < node.weight) {
        node = node.left;
        pathKey += 'L';
      } else {
        idx -= node.weight;
        node = node.right;
        pathKey += 'R';
      }
      pathKeys.push(pathKey);
    }

    return {
      char: node.text[idx] ?? '',
      index: target,
      localIndex: idx,
      found: true,
      pathKeys,
      hops: pathKeys.length,
    };
  }

  /**
   * Splits this buffer non-destructively at `index` in O(log n) time,
   * returning `[leftBuffer, rightBuffer]`.
   */
  split(index) {
    const pos = clampPosition(index, this.length);
    const [leftRoot, rightRoot] = this.#splitNode(this.root, pos);
    const leftBuffer = FitnessCrossfitProRopeBuffer.#fromRoot(
      leftRoot,
      this.chunkSize,
      this.autoRebalance,
    );
    const rightBuffer = FitnessCrossfitProRopeBuffer.#fromRoot(
      rightRoot,
      this.chunkSize,
      this.autoRebalance,
    );
    leftBuffer.#maybeRebalance('split');
    rightBuffer.#maybeRebalance('split');
    return [leftBuffer, rightBuffer];
  }

  /**
   * Returns a new FitnessCrossfitProRopeBuffer representing `this + other`
   * in O(log n) time without mutating either operand.
   */
  concat(other) {
    const isRope = other instanceof FitnessCrossfitProRopeBuffer;
    const rightRoot = isRope
      ? (other.length > 0 ? other.root : null)
      : this.#buildFromString(other === null || other === undefined ? '' : String(other));
    const leftRoot = this.length > 0 ? this.root : null;
    const combinedRoot = this.#concatNodes(leftRoot, rightRoot);
    const resultChunkSize = isRope ? Math.max(this.chunkSize, other.chunkSize) : this.chunkSize;
    const result = FitnessCrossfitProRopeBuffer.#fromRoot(
      combinedRoot,
      resultChunkSize,
      this.autoRebalance,
    );
    result.#maybeRebalance('concat');
    return result;
  }

  static concat(leftBuffer, rightBuffer) {
    if (leftBuffer instanceof FitnessCrossfitProRopeBuffer) {
      return leftBuffer.concat(rightBuffer);
    }
    const rightOptions = rightBuffer instanceof FitnessCrossfitProRopeBuffer
      ? { chunkSize: rightBuffer.chunkSize, autoRebalance: rightBuffer.autoRebalance }
      : undefined;
    const base = new FitnessCrossfitProRopeBuffer(
      leftBuffer === null || leftBuffer === undefined ? '' : String(leftBuffer),
      rightOptions,
    );
    return base.concat(rightBuffer);
  }

  static #fromRoot(root, chunkSize, autoRebalance) {
    const instance = new FitnessCrossfitProRopeBuffer('', { chunkSize, autoRebalance });
    instance.root = root || new RopeNode('');
    return instance;
  }

  /**
   * Inserts `text` at `index` via O(log n) split and concatenation.
   */
  insert(index, text) {
    const str = text === null || text === undefined ? '' : String(text);
    if (str.length === 0) return this;

    const clamped = clampPosition(index, this.length);
    const [left, right] = this.#splitNode(this.root.totalLength > 0 ? this.root : null, clamped);
    const middle = this.#buildFromString(str);
    this.root = this.#concatNodes(this.#concatNodes(left, middle), right) || new RopeNode('');
    const rebalanced = this.#maybeRebalance('insert');
    this.lastOp = {
      type: 'insert',
      index: clamped,
      length: str.length,
      rebalanced,
    };
    return this;
  }

  /**
   * Deletes the half-open range `[start, end)` via O(log n) split and concatenation.
   */
  delete(start, end = this.length) {
    const len = this.length;
    if (len === 0) return this;

    const s = clampPosition(start, len);
    const e = Math.max(s, clampPosition(end, len));
    if (s >= e) return this;

    const [left, rest] = this.#splitNode(this.root, s);
    const [, right] = this.#splitNode(rest, e - s);
    this.root = this.#concatNodes(left, right) || new RopeNode('');
    const rebalanced = this.#maybeRebalance('delete');
    this.lastOp = {
      type: 'delete',
      start: s,
      end: e,
      rebalanced,
    };
    return this;
  }

  /**
   * Extracts `[start, end)` matching `String.prototype.slice` boundary semantics
   * in O(log n + sliceLength) time without allocating temporary tree nodes.
   */
  slice(start = 0, end = this.length) {
    const len = this.length;
    const s = normalizeSliceIndex(start, len);
    const e = normalizeSliceIndex(end, len);
    if (s >= e || len === 0) return '';

    const chunks = [];
    this.#collectRange(this.root, s, e, chunks);
    return chunks.join('');
  }

  #collectRange(node, start, end, chunks) {
    if (!node || start >= end) return;
    if (start === 0 && end === node.totalLength) {
      this.#collectAll(node, chunks);
      return;
    }
    if (node.isLeaf) {
      chunks.push(node.text.slice(start, end));
      return;
    }
    if (start < node.weight) {
      this.#collectRange(node.left, start, Math.min(end, node.weight), chunks);
    }
    if (end > node.weight) {
      this.#collectRange(
        node.right,
        Math.max(0, start - node.weight),
        end - node.weight,
        chunks,
      );
    }
  }

  #collectAll(node, chunks) {
    const stack = [node];
    while (stack.length > 0) {
      const curr = stack.pop();
      if (!curr) continue;
      if (curr.isLeaf) {
        if (curr.text.length > 0) chunks.push(curr.text);
      } else {
        if (curr.right) stack.push(curr.right);
        if (curr.left) stack.push(curr.left);
      }
    }
  }

  /** Collects the entire document text in O(n) time. */
  toString() {
    const chunks = [];
    this.#collectAll(this.root, chunks);
    return chunks.join('');
  }

  /** Returns structural metrics for telemetry cards and balance indicators. */
  getStats() {
    const leaves = this.#collectLeaves(this.root);
    const leafCount = this.length === 0 ? 1 : leaves.length;
    const internalCount = Math.max(0, leafCount - 1);
    const fibLimit = this.fibonacciLimit;
    return {
      length: this.length,
      height: this.height,
      fibLimit,
      isBalanced: this.isBalanced,
      chunkSize: this.chunkSize,
      leafCount,
      internalCount,
      totalNodes: leafCount + internalCount,
      rebalanceCount: this.rebalanceCount,
      lastRebalance: this.lastRebalance,
    };
  }

  /** Returns iterative pre-order node summaries with depth, weight, offset, and leaf text. */
  getNodeSummary() {
    const nodes = [];
    const stack = [{ node: this.root, depth: 0, offset: 0, branch: 'ROOT', pathKey: '0' }];
    while (stack.length > 0) {
      const { node, depth, offset, branch, pathKey } = stack.pop();
      if (!node) continue;
      nodes.push({
        depth,
        branch,
        pathKey,
        offset,
        weight: node.weight,
        totalLength: node.totalLength,
        height: node.height,
        isLeaf: node.isLeaf,
        text: node.isLeaf ? node.text : null,
      });
      if (!node.isLeaf) {
        stack.push({
          node: node.right,
          depth: depth + 1,
          offset: offset + node.weight,
          branch: 'R',
          pathKey: `${pathKey}R`,
        });
        stack.push({
          node: node.left,
          depth: depth + 1,
          offset,
          branch: 'L',
          pathKey: `${pathKey}L`,
        });
      }
    }
    return nodes;
  }

  /** Returns a bounded hierarchical model for rendering the binary rope tree. */
  getTreeModel(maxNodes = MAX_RENDER_NODES) {
    let seen = 0;
    let truncated = false;
    const build = (node, depth, offset, branch, pathKey) => {
      if (!node) return null;
      if (seen >= maxNodes) {
        truncated = true;
        return null;
      }
      seen += 1;
      const item = {
        branch,
        pathKey,
        depth,
        offset,
        weight: node.weight,
        totalLength: node.totalLength,
        height: node.height,
        isLeaf: node.isLeaf,
        text: node.isLeaf ? node.text : null,
        left: null,
        right: null,
      };
      if (!node.isLeaf) {
        item.left = build(node.left, depth + 1, offset, 'L', `${pathKey}L`);
        item.right = build(node.right, depth + 1, offset + node.weight, 'R', `${pathKey}R`);
      }
      return item;
    };
    return {
      root: build(this.root, 0, 0, 'ROOT', '0'),
      truncated,
      renderedNodes: seen,
    };
  }
}

/* --- Interactive UI Controller (Browser Only) --- */

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const DEFAULT_WOD_LOG =
      'WOD-FRAN // 21-15-9 THRUSTERS@43KG + PULLUPS // CAP:08:00 // RX-STANDARD';

    const outEl = document.getElementById('rope-output');
    const treeEl = document.getElementById('rope-tree');
    const chunkStripEl = document.getElementById('chunk-strip');
    const rebalanceIndicatorEl = document.getElementById('rebalance-indicator');
    const rebalanceBannerEl = document.getElementById('rebalance-banner');
    const queryResultEl = document.getElementById('query-result');

    const statLengthEl = document.getElementById('stat-length');
    const statHeightEl = document.getElementById('stat-height');
    const statLeavesEl = document.getElementById('stat-leaves');
    const statRebalancesEl = document.getElementById('stat-rebalances');

    const insIdxEl = document.getElementById('ins-idx');
    const insTextEl = document.getElementById('ins-text');
    const insBtn = document.getElementById('ins-btn');

    const delStartEl = document.getElementById('del-start');
    const delEndEl = document.getElementById('del-end');
    const delBtn = document.getElementById('del-btn');

    const sliceStartEl = document.getElementById('slice-start');
    const sliceEndEl = document.getElementById('slice-end');
    const sliceBtn = document.getElementById('slice-btn');
    const charIdxEl = document.getElementById('char-idx');
    const charBtn = document.getElementById('char-btn');

    const splitIdxEl = document.getElementById('split-idx');
    const splitBtn = document.getElementById('split-btn');
    const concatTextEl = document.getElementById('concat-text');
    const concatBtn = document.getElementById('concat-btn');

    const chunkSizeEl = document.getElementById('chunk-size-select');
    const autoRebalanceEl = document.getElementById('auto-rebalance-toggle');
    const rebalanceBtn = document.getElementById('rebalance-btn');
    const skewDemoBtn = document.getElementById('skew-demo-btn');
    const resetBtn = document.getElementById('reset-btn');

    if (!outEl || !treeEl) return;

    let rope = new FitnessCrossfitProRopeBuffer(DEFAULT_WOD_LOG, {
      chunkSize: Number(chunkSizeEl?.value || 12),
      autoRebalance: autoRebalanceEl ? autoRebalanceEl.checked : true,
    });
    let highlightRebalanced = false;
    let activePathKeys = new Set();
    let flashTimer = null;

    function clearRebalanceFlash() {
      if (flashTimer) {
        clearTimeout(flashTimer);
        flashTimer = null;
      }
      highlightRebalanced = false;
    }

    function triggerRebalanceFlash() {
      highlightRebalanced = true;
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        flashTimer = null;
        highlightRebalanced = false;
        renderRebalanceState(rope.getStats());
      }, 1400);
    }

    function buildTreeElement(node, fibLimit) {
      if (!node) return null;

      const branchEl = createEl('div', `rope-branch rope-branch--${node.branch.toLowerCase()}`);

      if (node.isLeaf) {
        const endOffset = node.offset + node.totalLength;
        const card = createEl('div', 'rope-node rope-node--leaf');
        if (node.depth > fibLimit && node.totalLength > 0) card.classList.add('rope-node--skewed');
        if (highlightRebalanced) card.classList.add('rope-node--rebalanced');
        if (activePathKeys.has(node.pathKey)) card.classList.add('rope-node--active-path');
        card.title = `Leaf Chunk [${node.offset}..${endOffset})`;

        const meta = createEl('div', 'rope-node__meta');
        meta.append(
          createEl('span', 'node-kind-tag', 'LEAF'),
          createEl('span', 'node-weight-pill', `W=${node.weight}`),
        );

        const chunkCode = createEl('code', 'rope-node__chunk', JSON.stringify(node.text));
        const rangeDiv = createEl('div', 'rope-node__range', `[${node.offset}..${endOffset}) · d=${node.depth}`);
        card.append(meta, chunkCode, rangeDiv);
        branchEl.append(card);
        return branchEl;
      }

      const isOverDepth = node.depth + node.height > fibLimit && node.totalLength > 1;
      const card = createEl('div', 'rope-node rope-node--internal');
      if (isOverDepth) card.classList.add('rope-node--skewed');
      if (highlightRebalanced) card.classList.add('rope-node--rebalanced');
      if (activePathKeys.has(node.pathKey)) card.classList.add('rope-node--active-path');
      card.title = `Internal Weight Node: Left Weight=${node.weight}, Subtree Sum=${node.totalLength}`;

      const meta = createEl('div', 'rope-node__meta');
      meta.append(
        createEl('span', 'node-kind-tag', 'INTERNAL'),
        createEl('span', 'node-weight-pill', `W=${node.weight}`),
      );
      const statsDiv = createEl(
        'div',
        'rope-node__stats',
        `Σ=${node.totalLength} · h=${node.height} · d=${node.depth}`,
      );
      card.append(meta, statsDiv);

      const childrenWrap = createEl('div', 'rope-children');

      const leftSlot = createEl('div', 'rope-child-slot');
      leftSlot.append(createEl('span', 'branch-tag branch-tag--left', `L (<${node.weight})`));
      const leftChild = buildTreeElement(node.left, fibLimit);
      if (leftChild) leftSlot.append(leftChild);

      const rightSlot = createEl('div', 'rope-child-slot');
      rightSlot.append(createEl('span', 'branch-tag branch-tag--right', `R (≥${node.weight})`));
      const rightChild = buildTreeElement(node.right, fibLimit);
      if (rightChild) rightSlot.append(rightChild);

      childrenWrap.append(leftSlot, rightSlot);
      branchEl.append(card, childrenWrap);
      return branchEl;
    }

    function renderRebalanceState(stats) {
      if (rebalanceIndicatorEl) {
        rebalanceIndicatorEl.classList.remove('is-balanced', 'is-skewed', 'is-rebalanced');
        if (highlightRebalanced) {
          rebalanceIndicatorEl.classList.add('is-rebalanced');
          rebalanceIndicatorEl.textContent = `Rebalanced · h=${stats.height}/${stats.fibLimit}`;
        } else if (stats.isBalanced) {
          rebalanceIndicatorEl.classList.add('is-balanced');
          rebalanceIndicatorEl.textContent = `Balanced · h=${stats.height} ≤ Fib(${stats.fibLimit})`;
        } else {
          rebalanceIndicatorEl.classList.add('is-skewed');
          rebalanceIndicatorEl.textContent = `Skew Detected · h=${stats.height} > Fib(${stats.fibLimit})`;
        }
      }

      if (rebalanceBannerEl) {
        rebalanceBannerEl.classList.remove('is-balanced', 'is-skewed', 'is-rebalanced');
        if (highlightRebalanced && stats.lastRebalance) {
          rebalanceBannerEl.classList.add('is-rebalanced');
          const { beforeHeight, afterHeight, leavesBefore, leavesAfter, reason } = stats.lastRebalance;
          rebalanceBannerEl.textContent =
            `Fibonacci rebalance (${reason}): height ${beforeHeight} → ${afterHeight}, leaves ${leavesBefore} → ${leavesAfter}.`;
        } else if (!stats.isBalanced) {
          rebalanceBannerEl.classList.add('is-skewed');
          rebalanceBannerEl.textContent =
            `Tree height (${stats.height}) exceeds Fibonacci limit (${stats.fibLimit}). Click "Rebalance Now" to restore O(log n) depth.`;
        } else {
          rebalanceBannerEl.classList.add('is-balanced');
          rebalanceBannerEl.textContent =
            `Fibonacci invariant satisfied (height ${stats.height} ≤ limit ${stats.fibLimit}). Chunk capacity: ${stats.chunkSize} chars.`;
        }
      }
    }

    function render(flashRebalance = false) {
      const stats = rope.getStats();
      if (flashRebalance) {
        triggerRebalanceFlash();
      } else {
        clearRebalanceFlash();
      }

      outEl.textContent = rope.toString() || '(empty buffer)';

      if (statLengthEl) statLengthEl.textContent = String(stats.length);
      if (statHeightEl) statHeightEl.textContent = `${stats.height} / ${stats.fibLimit}`;
      if (statLeavesEl) statLeavesEl.textContent = `${stats.leafCount}L · ${stats.internalCount}I`;
      if (statRebalancesEl) statRebalancesEl.textContent = String(stats.rebalanceCount);

      renderRebalanceState(stats);

      if (chunkStripEl) {
        const leaves = rope.getNodeSummary().filter((n) => n.isLeaf);
        const pills = leaves.map((leaf, i) => {
          const pill = createEl('span', 'chunk-pill');
          pill.title = `Leaf #${i + 1} [${leaf.offset}..${leaf.offset + leaf.totalLength})`;
          pill.append(
            createEl('span', 'chunk-pill__idx', `#${i + 1}`),
            createEl('code', '', JSON.stringify(leaf.text)),
            createEl('span', 'chunk-pill__len', `w=${leaf.weight}`),
          );
          return pill;
        });
        chunkStripEl.replaceChildren(...pills);
      }

      const treeModel = rope.getTreeModel();
      const treeFrag = [];
      const rootNodeEl = buildTreeElement(treeModel.root, stats.fibLimit);
      if (rootNodeEl) treeFrag.push(rootNodeEl);
      if (treeModel.truncated) {
        treeFrag.push(
          createEl(
            'p',
            'tree-truncated-note',
            `Showing first ${treeModel.renderedNodes} nodes (${stats.totalNodes} total).`,
          ),
        );
      }
      treeEl.replaceChildren(...treeFrag);
    }

    insBtn?.addEventListener('click', () => {
      activePathKeys.clear();
      const idx = Number(insIdxEl?.value ?? 0);
      const txt = insTextEl?.value ?? '';
      if (txt.length === 0) {
        if (queryResultEl) queryResultEl.textContent = 'Enter non-empty text to insert.';
        return;
      }
      const prevCount = rope.rebalanceCount;
      rope.insert(idx, txt);
      const didRebalance = rope.rebalanceCount > prevCount;
      if (queryResultEl) {
        const appliedIdx = rope.lastOp?.index ?? 0;
        queryResultEl.textContent = `insert(${appliedIdx}, ${JSON.stringify(txt)}) → length=${rope.length}.`;
      }
      render(didRebalance);
    });

    delBtn?.addEventListener('click', () => {
      activePathKeys.clear();
      const start = Number(delStartEl?.value ?? 0);
      const end = Number(delEndEl?.value ?? 0);
      const beforeLen = rope.length;
      const prevCount = rope.rebalanceCount;
      rope.delete(start, end);
      const removed = beforeLen - rope.length;
      const didRebalance = rope.rebalanceCount > prevCount;
      if (queryResultEl) {
        queryResultEl.textContent = `delete(${start}, ${end}) → removed ${removed} char(s), length=${rope.length}.`;
      }
      render(didRebalance);
    });

    sliceBtn?.addEventListener('click', () => {
      activePathKeys.clear();
      const start = sliceStartEl?.value === '' ? 0 : Number(sliceStartEl.value);
      const end = sliceEndEl?.value === '' ? undefined : Number(sliceEndEl.value);
      const result = rope.slice(start, end);
      if (queryResultEl) {
        queryResultEl.textContent = `slice(${start}, ${end ?? rope.length}) => ${JSON.stringify(result)}`;
      }
      render(false);
    });

    charBtn?.addEventListener('click', () => {
      const idx = Number(charIdxEl?.value ?? 0);
      const trace = rope.traceCharAt(idx);
      activePathKeys = new Set(trace.pathKeys);
      if (queryResultEl) {
        queryResultEl.textContent = trace.found
          ? `charAt(${trace.index}) => ${JSON.stringify(trace.char)} (${trace.hops} tree hop(s) via weights)`
          : `charAt(${idx}) => "" (out of bounds)`;
      }
      render(false);
    });

    splitBtn?.addEventListener('click', () => {
      activePathKeys.clear();
      const idx = Number(splitIdxEl?.value ?? 0);
      const [left, right] = rope.split(idx);
      if (queryResultEl) {
        queryResultEl.textContent =
          `split(${idx}) => Left(${left.length} chars, ${left.getStats().leafCount}L) ${JSON.stringify(left.toString())} | ` +
          `Right(${right.length} chars, ${right.getStats().leafCount}L) ${JSON.stringify(right.toString())}`;
      }
      render(false);
    });

    concatBtn?.addEventListener('click', () => {
      activePathKeys.clear();
      const suffix = concatTextEl?.value ?? '';
      if (suffix.length === 0) {
        if (queryResultEl) queryResultEl.textContent = 'Enter suffix text to concatenate.';
        return;
      }
      const prevCount = rope.rebalanceCount;
      const merged = rope.concat(new FitnessCrossfitProRopeBuffer(suffix, {
        chunkSize: rope.chunkSize,
        autoRebalance: rope.autoRebalance,
      }));
      const concatRebalanced = merged.rebalanceCount > 0;
      merged.rebalanceCount += prevCount;
      rope = merged;
      if (queryResultEl) {
        queryResultEl.textContent = `concat(${JSON.stringify(suffix)}) → total length=${rope.length}.`;
      }
      render(concatRebalanced);
    });

    chunkSizeEl?.addEventListener('change', () => {
      activePathKeys.clear();
      const currentText = rope.toString();
      rope = new FitnessCrossfitProRopeBuffer(currentText, {
        chunkSize: Number(chunkSizeEl.value || 12),
        autoRebalance: autoRebalanceEl ? autoRebalanceEl.checked : true,
      });
      if (queryResultEl) {
        queryResultEl.textContent = `Rebuilt rope with chunkSize=${rope.chunkSize}.`;
      }
      render(true);
    });

    autoRebalanceEl?.addEventListener('change', () => {
      rope.autoRebalance = autoRebalanceEl.checked;
      let didRebalance = false;
      if (rope.autoRebalance && !rope.isBalanced) {
        didRebalance = rope.rebalance('auto-enabled').rebalanced;
      }
      if (queryResultEl) {
        queryResultEl.textContent = `Auto-Rebalance ${rope.autoRebalance ? 'enabled' : 'disabled'}.`;
      }
      render(didRebalance);
    });

    rebalanceBtn?.addEventListener('click', () => {
      activePathKeys.clear();
      const res = rope.rebalance('manual');
      if (queryResultEl) {
        queryResultEl.textContent = res.rebalanced
          ? `Rebalanced: height ${res.beforeHeight} → ${res.afterHeight}, leaves ${res.leavesBefore} → ${res.leavesAfter}.`
          : `Tree already balanced and coalesced (height=${res.afterHeight}, Fib limit=${res.fibLimit}).`;
      }
      render(res.rebalanced);
    });

    skewDemoBtn?.addEventListener('click', () => {
      activePathKeys.clear();
      rope.autoRebalance = false;
      if (autoRebalanceEl) autoRebalanceEl.checked = false;

      // Insert full chunkSize segments at index 0 to prevent leaf coalescing and induce height skew.
      const segmentLen = Math.max(2, rope.chunkSize);
      for (let i = 1; i <= 26 && (i <= 14 || rope.isBalanced); i += 1) {
        const tag = `[R${String(i).padStart(2, '0')}:EMOM]`;
        const chunk = tag.length >= segmentLen
          ? tag.slice(0, segmentLen)
          : tag.padEnd(segmentLen, '-');
        rope.insert(0, chunk);
      }
      const stats = rope.getStats();
      if (queryResultEl) {
        queryResultEl.textContent =
          `Simulated skewed front inserts (autoRebalance=OFF): height=${stats.height}, Fib limit=${stats.fibLimit}. Click "Rebalance Now" to compact.`;
      }
      render(false);
    });

    resetBtn?.addEventListener('click', () => {
      activePathKeys.clear();
      rope = new FitnessCrossfitProRopeBuffer(DEFAULT_WOD_LOG, {
        chunkSize: Number(chunkSizeEl?.value || 12),
        autoRebalance: autoRebalanceEl ? autoRebalanceEl.checked : true,
      });
      if (queryResultEl) {
        queryResultEl.textContent = 'Reset buffer to default Fitness Crossfit Pro WOD ledger.';
      }
      render(false);
    });

    render(false);
  });
}
