/**
 * MICRO-IMPACT // Charity Microloans Rope Binary-Tree Text Editor Buffer
 * Stores leaf string chunks and cached subtree weight/length/height metadata
 * to execute O(log n) character indexing, split, concat, insert, delete, and
 * slice operations with Fibonacci-bound automatic rebalancing.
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
   * Internal nodes cache `weight === left.totalLength` and `totalLength === left + right`.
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

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export class CharityMicroloansRopeBuffer {
  /**
   * @param {string} [initial=''] Initial microfinance ledger or document text.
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
    if (!left) return right;
    if (!right) return left;

    // Coalesce adjacent small leaf chunks in O(1) to reduce node fragmentation.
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
    if (!node) return [null, null];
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
   * Splits this buffer non-destructively at `index` in O(log n) time,
   * returning `[leftBuffer, rightBuffer]`.
   */
  split(index) {
    const pos = clampPosition(index, this.length);
    const [leftRoot, rightRoot] = this.#splitNode(this.root, pos);
    const leftBuffer = CharityMicroloansRopeBuffer.#fromRoot(
      leftRoot,
      this.chunkSize,
      this.autoRebalance,
    );
    const rightBuffer = CharityMicroloansRopeBuffer.#fromRoot(
      rightRoot,
      this.chunkSize,
      this.autoRebalance,
    );
    leftBuffer.#maybeRebalance('split');
    rightBuffer.#maybeRebalance('split');
    return [leftBuffer, rightBuffer];
  }

  /**
   * Returns a new CharityMicroloansRopeBuffer representing `this + other`
   * in O(log n) time without mutating either operand.
   */
  concat(other) {
    const isRope = other instanceof CharityMicroloansRopeBuffer;
    const rightRoot = isRope
      ? (other.length > 0 ? other.root : null)
      : this.#buildFromString(other === null || other === undefined ? '' : String(other));
    const leftRoot = this.length > 0 ? this.root : null;
    const combinedRoot = this.#concatNodes(leftRoot, rightRoot);
    const resultChunkSize = isRope ? Math.max(this.chunkSize, other.chunkSize) : this.chunkSize;
    const result = CharityMicroloansRopeBuffer.#fromRoot(
      combinedRoot,
      resultChunkSize,
      this.autoRebalance,
    );
    result.#maybeRebalance('concat');
    return result;
  }

  static concat(leftBuffer, rightBuffer) {
    if (leftBuffer instanceof CharityMicroloansRopeBuffer) {
      return leftBuffer.concat(rightBuffer);
    }
    const rightOptions = rightBuffer instanceof CharityMicroloansRopeBuffer
      ? { chunkSize: rightBuffer.chunkSize, autoRebalance: rightBuffer.autoRebalance }
      : undefined;
    const base = new CharityMicroloansRopeBuffer(
      leftBuffer === null || leftBuffer === undefined ? '' : String(leftBuffer),
      rightOptions,
    );
    return base.concat(rightBuffer);
  }

  static #fromRoot(root, chunkSize, autoRebalance) {
    const instance = new CharityMicroloansRopeBuffer('', { chunkSize, autoRebalance });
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

  /** Returns pre-order node summaries with depth, weight, offset, and leaf chunk text. */
  getNodeSummary() {
    const nodes = [];
    const walk = (n, depth, offset, branch) => {
      if (!n) return;
      nodes.push({
        depth,
        branch,
        offset,
        weight: n.weight,
        totalLength: n.totalLength,
        height: n.height,
        isLeaf: n.isLeaf,
        text: n.isLeaf ? n.text : null,
      });
      if (!n.isLeaf) {
        walk(n.left, depth + 1, offset, 'L');
        walk(n.right, depth + 1, offset + n.weight, 'R');
      }
    };
    walk(this.root, 0, 0, 'ROOT');
    return nodes;
  }

  /** Returns a bounded hierarchical model for rendering the binary rope tree. */
  getTreeModel(maxNodes = MAX_RENDER_NODES) {
    let seen = 0;
    let truncated = false;
    const build = (node, depth, offset, branch) => {
      if (!node) return null;
      if (seen >= maxNodes) {
        truncated = true;
        return null;
      }
      seen += 1;
      const item = {
        branch,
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
        item.left = build(node.left, depth + 1, offset, 'L');
        item.right = build(node.right, depth + 1, offset + node.weight, 'R');
      }
      return item;
    };
    return {
      root: build(this.root, 0, 0, 'ROOT'),
      truncated,
      renderedNodes: seen,
    };
  }
}

/* --- Interactive UI Controller (Browser Only) --- */

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const DEFAULT_LOAN_LEDGER =
      'LOAN-KE-408 // PRINCIPAL:$2500 // RATE:4.5% // TERM:12M // BORROWER:AMARA-COOP // STATUS:ACTIVE';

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

    let rope = new CharityMicroloansRopeBuffer(DEFAULT_LOAN_LEDGER, {
      chunkSize: Number(chunkSizeEl?.value || 12),
      autoRebalance: autoRebalanceEl ? autoRebalanceEl.checked : true,
    });
    let highlightRebalanced = false;
    let flashTimer = null;

    function triggerRebalanceFlash() {
      highlightRebalanced = true;
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        highlightRebalanced = false;
        renderRebalanceState(rope.getStats());
      }, 1400);
    }

    function renderTreeNode(node, fibLimit) {
      if (!node) return '';
      if (node.isLeaf) {
        const endOffset = node.offset + node.totalLength;
        const leafClasses = [
          'rope-node',
          'rope-node--leaf',
          node.depth > fibLimit && node.totalLength > 0 ? 'rope-node--skewed' : '',
          highlightRebalanced ? 'rope-node--rebalanced' : '',
        ].filter(Boolean).join(' ');
        return `
          <div class="rope-branch rope-branch--${node.branch.toLowerCase()}">
            <div class="${leafClasses}" title="Leaf Chunk [${node.offset}..${endOffset})">
              <div class="rope-node__meta">
                <span class="node-kind-tag">LEAF</span>
                <span class="node-weight-pill">W=${node.weight}</span>
              </div>
              <code class="rope-node__chunk">${escapeHtml(JSON.stringify(node.text))}</code>
              <div class="rope-node__range">[${node.offset}..${endOffset}) · d=${node.depth}</div>
            </div>
          </div>
        `;
      }

      const isOverDepth = node.depth + node.height > fibLimit && node.totalLength > 1;
      const nodeClasses = [
        'rope-node',
        'rope-node--internal',
        isOverDepth ? 'rope-node--skewed' : '',
        highlightRebalanced ? 'rope-node--rebalanced' : '',
      ].filter(Boolean).join(' ');

      return `
        <div class="rope-branch rope-branch--${node.branch.toLowerCase()}">
          <div class="${nodeClasses}" title="Internal Weight Node: Left Weight=${node.weight}, Subtree Sum=${node.totalLength}">
            <div class="rope-node__meta">
              <span class="node-kind-tag">INTERNAL</span>
              <span class="node-weight-pill">W=${node.weight}</span>
            </div>
            <div class="rope-node__stats">Σ=${node.totalLength} · h=${node.height} · d=${node.depth}</div>
          </div>
          <div class="rope-children">
            <div class="rope-child-slot">
              <span class="branch-tag branch-tag--left">L (&lt;${node.weight})</span>
              ${renderTreeNode(node.left, fibLimit)}
            </div>
            <div class="rope-child-slot">
              <span class="branch-tag branch-tag--right">R (&ge;${node.weight})</span>
              ${renderTreeNode(node.right, fibLimit)}
            </div>
          </div>
        </div>
      `;
    }

    function renderRebalanceState(stats) {
      if (rebalanceIndicatorEl) {
        rebalanceIndicatorEl.classList.remove(
          'is-balanced',
          'is-skewed',
          'is-rebalanced',
        );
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
            `Tree height (${stats.height}) exceeds Fibonacci threshold (${stats.fibLimit}). Click "Rebalance Now" to restore O(log n) depth.`;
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
      }

      outEl.textContent = rope.toString() || '(empty buffer)';

      if (statLengthEl) statLengthEl.textContent = String(stats.length);
      if (statHeightEl) statHeightEl.textContent = `${stats.height} / ${stats.fibLimit}`;
      if (statLeavesEl) statLeavesEl.textContent = `${stats.leafCount}L · ${stats.internalCount}I`;
      if (statRebalancesEl) statRebalancesEl.textContent = String(stats.rebalanceCount);

      renderRebalanceState(stats);

      const summary = rope.getNodeSummary().filter((n) => n.isLeaf);
      if (chunkStripEl) {
        chunkStripEl.innerHTML = summary
          .map((leaf, i) => `
            <span class="chunk-pill" title="Leaf #${i + 1} [${leaf.offset}..${leaf.offset + leaf.totalLength})">
              <span class="chunk-pill__idx">#${i + 1}</span>
              <code>${escapeHtml(JSON.stringify(leaf.text))}</code>
              <span class="chunk-pill__len">w=${leaf.weight}</span>
            </span>
          `)
          .join('');
      }

      const treeModel = rope.getTreeModel();
      const treeHtml = renderTreeNode(treeModel.root, stats.fibLimit);
      treeEl.innerHTML = treeModel.truncated
        ? `${treeHtml}<p class="tree-truncated-note">Showing first ${treeModel.renderedNodes} nodes (${stats.totalNodes} total).</p>`
        : treeHtml;
    }

    insBtn?.addEventListener('click', () => {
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
        queryResultEl.textContent = `Inserted ${txt.length} char(s) at index ${appliedIdx}.`;
      }
      render(didRebalance);
    });

    delBtn?.addEventListener('click', () => {
      const start = Number(delStartEl?.value ?? 0);
      const end = Number(delEndEl?.value ?? 0);
      const beforeLen = rope.length;
      const prevCount = rope.rebalanceCount;
      rope.delete(start, end);
      const removed = beforeLen - rope.length;
      const didRebalance = rope.rebalanceCount > prevCount;
      if (queryResultEl) {
        queryResultEl.textContent = `Deleted ${removed} char(s) in range [${start}, ${end}).`;
      }
      render(didRebalance);
    });

    sliceBtn?.addEventListener('click', () => {
      const start = sliceStartEl?.value === '' ? 0 : Number(sliceStartEl.value);
      const end = sliceEndEl?.value === '' ? undefined : Number(sliceEndEl.value);
      const result = rope.slice(start, end);
      if (queryResultEl) {
        queryResultEl.textContent = `slice(${start}, ${end ?? rope.length}) => ${JSON.stringify(result)}`;
      }
    });

    charBtn?.addEventListener('click', () => {
      const idx = Number(charIdxEl?.value ?? 0);
      const ch = rope.charAt(idx);
      if (queryResultEl) {
        queryResultEl.textContent = `charAt(${idx}) => ${ch ? JSON.stringify(ch) : '"" (out of bounds)'}`;
      }
    });

    splitBtn?.addEventListener('click', () => {
      const idx = Number(splitIdxEl?.value ?? 0);
      const [leftBuf, rightBuf] = rope.split(idx);
      if (queryResultEl) {
        queryResultEl.textContent =
          `split(${idx}) => Left(len=${leftBuf.length}): ${JSON.stringify(leftBuf.toString())} | Right(len=${rightBuf.length}): ${JSON.stringify(rightBuf.toString())}`;
      }
    });

    concatBtn?.addEventListener('click', () => {
      const suffix = concatTextEl?.value ?? '';
      if (suffix.length === 0) {
        if (queryResultEl) queryResultEl.textContent = 'Enter a non-empty suffix clause to concatenate.';
        return;
      }
      const prevCount = rope.rebalanceCount;
      const suffixBuf = new CharityMicroloansRopeBuffer(suffix, {
        chunkSize: rope.chunkSize,
        autoRebalance: rope.autoRebalance,
      });
      const combined = rope.concat(suffixBuf);
      const didRebalance = combined.rebalanceCount > 0;
      combined.rebalanceCount += prevCount;
      rope = combined;
      if (queryResultEl) {
        queryResultEl.textContent = `Concatenated suffix (${suffix.length} chars) via O(log n) concat.`;
      }
      render(didRebalance);
    });

    rebalanceBtn?.addEventListener('click', () => {
      const res = rope.rebalance('manual');
      if (queryResultEl) {
        queryResultEl.textContent = res.rebalanced
          ? `Rebalanced: height ${res.beforeHeight} -> ${res.afterHeight}, leaves ${res.leavesBefore} -> ${res.leavesAfter}.`
          : `Already optimally balanced (height ${res.afterHeight}, ${res.leavesAfter} leaves).`;
      }
      render(res.rebalanced);
    });

    skewDemoBtn?.addEventListener('click', () => {
      rope.autoRebalance = false;
      if (autoRebalanceEl) autoRebalanceEl.checked = false;
      const tags = [
        '[TR-01]',
        '[KE-408]',
        '[KYC-OK]',
        '[DISB+5]',
        '[APR-45]',
        '[COOP-A]',
        '[TR-02]',
        '[ESCROW]',
        '[REPAY1]',
        '[IMPACT]',
      ];
      for (const tag of tags) {
        rope.insert(0, tag);
      }
      if (queryResultEl) {
        queryResultEl.textContent =
          `Prepended ${tags.length} ledger tags with auto-rebalance OFF (height=${rope.height} vs Fib limit=${rope.fibonacciLimit}). Click "Rebalance Now" to flatten.`;
      }
      render(false);
    });

    chunkSizeEl?.addEventListener('change', () => {
      const text = rope.toString();
      rope = new CharityMicroloansRopeBuffer(text, {
        chunkSize: Number(chunkSizeEl.value),
        autoRebalance: autoRebalanceEl ? autoRebalanceEl.checked : true,
      });
      if (queryResultEl) {
        queryResultEl.textContent = `Rebuilt buffer with chunkSize = ${rope.chunkSize}.`;
      }
      render(true);
    });

    autoRebalanceEl?.addEventListener('change', () => {
      rope.autoRebalance = autoRebalanceEl.checked;
      let didRebalance = false;
      if (rope.autoRebalance && !rope.isBalanced) {
        didRebalance = rope.rebalance('auto-enabled').rebalanced;
      }
      render(didRebalance);
    });

    resetBtn?.addEventListener('click', () => {
      rope = new CharityMicroloansRopeBuffer(DEFAULT_LOAN_LEDGER, {
        chunkSize: Number(chunkSizeEl?.value || 12),
        autoRebalance: autoRebalanceEl ? autoRebalanceEl.checked : true,
      });
      if (queryResultEl) {
        queryResultEl.textContent = 'Reset microfinance covenant buffer to initial loan ledger.';
      }
      render(false);
    });

    render(false);
  });
}
