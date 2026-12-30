/**
 * Randomized Treap (BST + Min/Max-Heap) Balanced Index for Smart IoT Nexus.
 *
 * Maintains:
 * - Strict BST order by numeric `key` (left.key < node.key < right.key)
 * - Heap order by numeric `priority` (max-heap by default; optional min-heap)
 * - Augmented subtree `size` for O(log n) expected k-th order statistics
 */

export class TreapNode {
  constructor(key, priority) {
    this.key = key;
    this.priority = priority;
    this.size = 1;
    this.left = null;
    this.right = null;
  }
}

export class SmartIotNexusTreap {
  /**
   * @param {{ heapType?: 'max' | 'min' }} [options]
   */
  constructor(options = {}) {
    this.heapType = options && options.heapType === 'min' ? 'min' : 'max';
    this.root = null;
  }

  /** Total number of nodes currently in the treap. */
  get size() {
    return this._sz(this.root);
  }

  _sz(node) {
    return node ? node.size : 0;
  }

  _pull(node) {
    if (node) {
      node.size = 1 + this._sz(node.left) + this._sz(node.right);
    }
    return node;
  }

  #assertFiniteNumber(value, label) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(`${label} must be a finite number`);
    }
  }

  #higherPriority(left, right) {
    return this.heapType === 'min'
      ? left.priority <= right.priority
      : left.priority >= right.priority;
  }

  #splitInclusive(key, node) {
    if (!node) return [null, null];
    if (node.key <= key) {
      const [rl, rr] = this.#splitInclusive(key, node.right);
      node.right = rl;
      this._pull(node);
      return [node, rr];
    }
    const [ll, lr] = this.#splitInclusive(key, node.left);
    node.left = lr;
    this._pull(node);
    return [ll, node];
  }

  #splitLess(key, node) {
    if (!node) return [null, null];
    if (node.key < key) {
      const [rl, rr] = this.#splitLess(key, node.right);
      node.right = rl;
      this._pull(node);
      return [node, rr];
    }
    const [ll, lr] = this.#splitLess(key, node.left);
    node.left = lr;
    this._pull(node);
    return [ll, node];
  }

  /**
   * Splits `node` (defaults to `this.root`) into `[left, right]` where all keys
   * in `left` are `<= key` and all keys in `right` are `> key`.
   * Expected time: O(log n).
   */
  split(key, node = this.root) {
    this.#assertFiniteNumber(key, 'key');
    return this.#splitInclusive(key, node);
  }

  /**
   * Merges two valid treap roots assuming every key in `left` is strictly less
   * than every key in `right`.
   * Expected time: O(log n).
   */
  merge(left, right) {
    if (!left || !right) return left || right;
    if (this.#higherPriority(left, right)) {
      left.right = this.merge(left.right, right);
      return this._pull(left);
    }
    right.left = this.merge(left, right.left);
    return this._pull(right);
  }

  /**
   * Inserts a node with `key` and `priority` (defaults to `Math.random()`).
   * If `key` already exists, replaces the node cleanly without epsilon rounding.
   * Expected time: O(log n).
   */
  insert(key, priority = Math.random()) {
    this.#assertFiniteNumber(key, 'key');
    this.#assertFiniteNumber(priority, 'priority');
    const [le, gt] = this.#splitInclusive(key, this.root);
    const [lt] = this.#splitLess(key, le);
    const node = new TreapNode(key, priority);
    this.root = this.merge(this.merge(lt, node), gt);
    return node;
  }

  /**
   * Removes `key` if present. Returns `true` if a node was erased, else `false`.
   * Expected time: O(log n).
   */
  erase(key) {
    if (typeof key !== 'number' || !Number.isFinite(key)) return false;
    const [le, gt] = this.#splitInclusive(key, this.root);
    const [lt, eq] = this.#splitLess(key, le);
    this.root = this.merge(lt, gt);
    return eq !== null;
  }

  /**
   * Returns the 1-indexed k-th smallest key in `node` (defaults to `this.root`),
   * or `null` when `k` is out of range or not an integer.
   * Expected time: O(log n).
   */
  kthElement(k, node = this.root) {
    if (!node || !Number.isInteger(k) || k < 1 || k > this._sz(node)) {
      return null;
    }
    let curr = node;
    let remaining = k;
    while (curr) {
      const leftSize = this._sz(curr.left);
      if (remaining === leftSize + 1) return curr.key;
      if (remaining <= leftSize) {
        curr = curr.left;
      } else {
        remaining -= leftSize + 1;
        curr = curr.right;
      }
    }
    return null;
  }

  /** Finds and returns the node matching `key`, or `null`. */
  find(key, node = this.root) {
    if (typeof key !== 'number' || !Number.isFinite(key)) return null;
    let curr = node;
    while (curr) {
      if (key === curr.key) return curr;
      curr = key < curr.key ? curr.left : curr.right;
    }
    return null;
  }

  /** Returns whether `key` exists in the treap. */
  contains(key) {
    return this.find(key) !== null;
  }

  /** Removes all nodes from the treap. */
  clear() {
    this.root = null;
  }

  /** Returns the height of `node` (0 for empty tree, 1 for single node). */
  height(node = this.root) {
    if (!node) return 0;
    return 1 + Math.max(this.height(node.left), this.height(node.right));
  }

  /** Rebuilds the treap under `'max'` or `'min'` heap ordering. */
  setHeapType(heapType) {
    const nextType = heapType === 'min' ? 'min' : 'max';
    if (nextType === this.heapType) return;
    const entries = this.inOrder();
    this.heapType = nextType;
    this.root = null;
    for (const entry of entries) {
      this.insert(entry.key, entry.priority);
    }
  }

  /** Returns sorted in-order snapshot entries `{ key, priority, size }`. */
  inOrder(node = this.root, out = []) {
    if (!node) return out;
    this.inOrder(node.left, out);
    out.push({ key: node.key, priority: node.priority, size: node.size });
    this.inOrder(node.right, out);
    return out;
  }

  /**
   * Validates strict BST ordering, heap ordering, and augmented subtree sizes.
   */
  validateInvariants(node = this.root) {
    let bstOk = true;
    let heapOk = true;
    let sizeOk = true;
    let reason = null;

    const visit = (curr, minKey, maxKey) => {
      if (!curr) return 0;

      if (curr.key <= minKey || curr.key >= maxKey) {
        bstOk = false;
        reason ||= `BST violation at key ${curr.key}`;
      }

      if (curr.left) {
        const leftHeapValid = this.heapType === 'min'
          ? curr.left.priority >= curr.priority
          : curr.left.priority <= curr.priority;
        if (!leftHeapValid) {
          heapOk = false;
          reason ||= `Heap (${this.heapType}) violation between ${curr.key} and left child ${curr.left.key}`;
        }
      }

      if (curr.right) {
        const rightHeapValid = this.heapType === 'min'
          ? curr.right.priority >= curr.priority
          : curr.right.priority <= curr.priority;
        if (!rightHeapValid) {
          heapOk = false;
          reason ||= `Heap (${this.heapType}) violation between ${curr.key} and right child ${curr.right.key}`;
        }
      }

      const leftCount = visit(curr.left, minKey, curr.key);
      const rightCount = visit(curr.right, curr.key, maxKey);
      const expectedSize = 1 + leftCount + rightCount;
      if (curr.size !== expectedSize) {
        sizeOk = false;
        reason ||= `Size mismatch at key ${curr.key}: got ${curr.size}, expected ${expectedSize}`;
      }
      return expectedSize;
    };

    const count = visit(node, -Infinity, Infinity);
    return {
      valid: bstOk && heapOk && sizeOk,
      count,
      bstOk,
      heapOk,
      sizeOk,
      reason,
    };
  }

  /**
   * Computes non-overlapping in-order coordinates for visual tree rendering.
   */
  getTreeLayout(node = this.root, options = {}) {
    const colGap = options.colGap ?? 152;
    const rowGap = options.rowGap ?? 112;
    const padX = options.padX ?? 84;
    const padY = options.padY ?? 56;

    const nodes = [];
    const edges = [];
    let xIndex = 0;
    let maxDepth = 0;

    const place = (curr, depth) => {
      if (!curr) return null;
      const leftItem = place(curr.left, depth + 1);
      const x = padX + xIndex * colGap;
      const y = padY + depth * rowGap;
      const item = {
        key: curr.key,
        priority: curr.priority,
        size: curr.size,
        depth,
        xIndex,
        x,
        y,
        isRoot: depth === 0,
      };
      nodes.push(item);
      xIndex += 1;
      if (depth > maxDepth) maxDepth = depth;
      const rightItem = place(curr.right, depth + 1);

      if (leftItem) {
        edges.push({
          fromKey: item.key,
          toKey: leftItem.key,
          x1: item.x,
          y1: item.y,
          x2: leftItem.x,
          y2: leftItem.y,
          side: 'left',
        });
      }
      if (rightItem) {
        edges.push({
          fromKey: item.key,
          toKey: rightItem.key,
          x1: item.x,
          y1: item.y,
          x2: rightItem.x,
          y2: rightItem.y,
          side: 'right',
        });
      }
      return item;
    };

    place(node, 0);

    const rawWidth = nodes.length > 0 ? padX * 2 + (nodes.length - 1) * colGap : 420;
    const width = Math.max(420, rawWidth);
    const offsetX = (width - rawWidth) / 2;
    if (offsetX > 0) {
      for (const n of nodes) n.x += offsetX;
      for (const e of edges) {
        e.x1 += offsetX;
        e.x2 += offsetX;
      }
    }
    const height = nodes.length > 0 ? padY * 2 + maxDepth * rowGap : 190;

    return { nodes, edges, width, height, maxDepth: nodes.length > 0 ? maxDepth + 1 : 0 };
  }
}

const SAMPLE_SENSORS = [
  { key: 410, priority: 0.92 },
  { key: 205, priority: 0.78 },
  { key: 640, priority: 0.84 },
  { key: 120, priority: 0.45 },
  { key: 315, priority: 0.61 },
  { key: 525, priority: 0.56 },
  { key: 780, priority: 0.39 },
  { key: 260, priority: 0.24 },
];

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function formatPriority(p) {
  return Number.isInteger(p) ? p.toFixed(2) : p.toFixed(3);
}

function formatKey(k) {
  if (Math.abs(k) >= 1e6 || (k !== 0 && Math.abs(k) < 1e-4)) {
    return k.toExponential(2);
  }
  return Number.isInteger(k) ? String(k) : Number(k.toFixed(4)).toString();
}

if (typeof document !== 'undefined') {
  const treap = new SmartIotNexusTreap({ heapType: 'max' });
  let splitState = null; // { threshold, left, right } when actively split
  let activeKey = null;
  let kthResult = null; // { k, key }

  const $ = (id) => document.getElementById(id);

  const keyInput = $('key-in');
  const prioInput = $('prio-in');
  const kthInput = $('kth-in');
  const splitInput = $('split-in');
  const btnInsert = $('btn-insert');
  const btnErase = $('btn-erase');
  const btnKth = $('btn-kth');
  const btnSplit = $('btn-split');
  const btnMerge = $('btn-merge');
  const btnSeed = $('btn-seed');
  const btnShuffle = $('btn-shuffle');
  const btnClear = $('btn-clear');
  const heapMaxBtn = $('heap-max-btn');
  const heapMinBtn = $('heap-min-btn');
  const statusEl = $('status-bar');
  const kthOutEl = $('kth-out');
  const stageEl = $('tree-stage');
  const ribbonEl = $('inorder-ribbon');
  const logEl = $('op-log');

  const statNodes = $('stat-nodes');
  const statHeight = $('stat-height');
  const statRoot = $('stat-root');
  const statHeap = $('stat-heap');
  const statValid = $('stat-valid');
  const boundarySummary = $('boundary-summary');

  const pushLog = (message, tone = 'info') => {
    if (!logEl) return;
    const item = document.createElement('li');
    item.className = `log-item tone-${tone}`;
    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = new Date().toLocaleTimeString([], { hour12: false });
    const text = document.createElement('span');
    text.textContent = message;
    item.append(time, text);
    logEl.prepend(item);
    while (logEl.children.length > 8) {
      logEl.lastElementChild.remove();
    }
  };

  const getPreviewThreshold = () => {
    if (!splitInput || splitInput.value.trim() === '') return null;
    const num = Number(splitInput.value);
    return Number.isFinite(num) ? num : null;
  };

  const seedSamples = () => {
    splitState = null;
    kthResult = null;
    activeKey = null;
    treap.clear();
    for (const s of SAMPLE_SENSORS) {
      treap.insert(s.key, s.priority);
    }
  };

  const buildTreeCanvas = (rootNode, opts = {}) => {
    const {
      label = '',
      tone = 'unified',
      threshold = null,
      showBoundaryLine = false,
      emptyText = 'Treap is empty — insert a sensor key or seed samples.',
    } = opts;

    const panel = document.createElement('div');
    panel.className = `partition-box partition-${tone}`;

    if (label) {
      const header = document.createElement('div');
      header.className = 'partition-header';
      const title = document.createElement('span');
      title.className = 'partition-title';
      title.textContent = label;
      const count = document.createElement('span');
      count.className = 'pill-size';
      count.textContent = `nodes: ${treap._sz(rootNode)} · h: ${treap.height(rootNode)}`;
      header.append(title, count);
      panel.append(header);
    }

    const scroll = document.createElement('div');
    scroll.className = 'tree-scroll';

    if (!rootNode) {
      const empty = document.createElement('div');
      empty.className = 'tree-empty';
      empty.textContent = emptyText;
      scroll.append(empty);
      panel.append(scroll);
      return panel;
    }

    const layout = treap.getTreeLayout(rootNode);
    const canvas = document.createElement('div');
    canvas.className = 'tree-canvas';
    canvas.style.width = `${layout.width}px`;
    canvas.style.height = `${layout.height}px`;

    const svg = createSvgEl('svg', {
      class: 'tree-edges',
      width: layout.width,
      height: layout.height,
      viewBox: `0 0 ${layout.width} ${layout.height}`,
      'aria-hidden': 'true',
    });

    const nodeByKey = new Map(layout.nodes.map((n) => [n.key, n]));

    // Draw split boundary vertical cutline between <= threshold and > threshold
    if (showBoundaryLine && threshold !== null) {
      let maxLeft = null;
      let minRight = null;
      for (const n of layout.nodes) {
        if (n.key <= threshold) {
          if (!maxLeft || n.x > maxLeft.x) maxLeft = n;
        } else if (!minRight || n.x < minRight.x) {
          minRight = n;
        }
      }

      let cutX = null;
      if (maxLeft && minRight) {
        cutX = (maxLeft.x + minRight.x) / 2;
      } else if (!maxLeft && minRight) {
        cutX = Math.max(20, minRight.x - 68);
      } else if (maxLeft && !minRight) {
        cutX = Math.min(layout.width - 20, maxLeft.x + 68);
      }

      if (cutX !== null) {
        const line = createSvgEl('line', {
          x1: cutX,
          y1: 10,
          x2: cutX,
          y2: layout.height - 10,
          class: 'split-cutline',
        });
        svg.append(line);

        const tag = createSvgEl('text', {
          x: cutX,
          y: 18,
          'text-anchor': 'middle',
          class: 'split-cutline-label',
        });
        tag.textContent = `split @ ${formatKey(threshold)}`;
        svg.append(tag);
      }
    }

    for (const edge of layout.edges) {
      const fromNode = nodeByKey.get(edge.fromKey);
      const toNode = nodeByKey.get(edge.toKey);
      const crossesBoundary =
        showBoundaryLine &&
        threshold !== null &&
        fromNode &&
        toNode &&
        (fromNode.key <= threshold) !== (toNode.key <= threshold);

      const line = createSvgEl('line', {
        x1: edge.x1,
        y1: edge.y1,
        x2: edge.x2,
        y2: edge.y2,
        class: `tree-edge edge-${edge.side}${crossesBoundary ? ' edge-cross-split' : ''}`,
      });
      svg.append(line);
    }

    canvas.append(svg);

    for (const n of layout.nodes) {
      const card = document.createElement('div');
      card.className = 'treap-node';
      card.style.left = `${n.x}px`;
      card.style.top = `${n.y}px`;
      card.setAttribute('data-key', String(n.key));
      card.setAttribute(
        'title',
        `Key: ${n.key} | Priority: ${formatPriority(n.priority)} | Subtree Size: ${n.size} | Depth: ${n.depth}`
      );

      if (n.isRoot) card.classList.add('is-root');
      if (tone === 'left') {
        card.classList.add('is-left');
      } else if (tone === 'right') {
        card.classList.add('is-right');
      } else if (threshold !== null) {
        card.classList.add(n.key <= threshold ? 'is-left' : 'is-right');
      }
      if (activeKey === n.key) card.classList.add('is-active');
      if (kthResult && kthResult.key === n.key) card.classList.add('is-kth');

      const dual = document.createElement('div');
      dual.className = 'dual-badges';

      const keyBadge = document.createElement('span');
      keyBadge.className = 'badge-key';
      keyBadge.textContent = `K:${formatKey(n.key)}`;

      const prioBadge = document.createElement('span');
      prioBadge.className = 'badge-prio';
      prioBadge.textContent = `P:${formatPriority(n.priority)}`;

      dual.append(keyBadge, prioBadge);

      const meta = document.createElement('div');
      meta.className = 'node-meta';

      const sizePill = document.createElement('span');
      sizePill.className = 'pill-size';
      sizePill.textContent = `sz:${n.size}`;
      meta.append(sizePill);

      if (tone === 'left' || (threshold !== null && tone === 'unified' && n.key <= threshold)) {
        const part = document.createElement('span');
        part.className = 'part-tag tag-left';
        part.textContent = 'L';
        meta.append(part);
      } else if (tone === 'right' || (threshold !== null && tone === 'unified' && n.key > threshold)) {
        const part = document.createElement('span');
        part.className = 'part-tag tag-right';
        part.textContent = 'R';
        meta.append(part);
      }

      if (n.isRoot) {
        const rootTag = document.createElement('span');
        rootTag.className = 'part-tag tag-root';
        rootTag.textContent = 'ROOT';
        meta.append(rootTag);
      }

      card.append(dual, meta);
      canvas.append(card);
    }

    scroll.append(canvas);
    panel.append(scroll);
    return panel;
  };

  const renderRibbon = (entries, threshold, kthInfo) => {
    if (!ribbonEl) return;
    if (entries.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'ribbon-empty';
      empty.textContent = 'No keys indexed.';
      ribbonEl.replaceChildren(empty);
      return;
    }

    const items = [];
    let dividerPlaced = false;

    entries.forEach((entry, idx) => {
      if (threshold !== null && !dividerPlaced && entry.key > threshold) {
        const div = document.createElement('span');
        div.className = 'ribbon-divider';
        div.textContent = `│ ${formatKey(threshold)}`;
        items.push(div);
        dividerPlaced = true;
      }

      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'ribbon-chip';
      if (threshold !== null) {
        chip.classList.add(entry.key <= threshold ? 'is-left' : 'is-right');
      }
      if (kthInfo && kthInfo.key === entry.key) chip.classList.add('is-kth');
      if (activeKey === entry.key) chip.classList.add('is-active');
      chip.title = `Rank #${idx + 1} · Key ${entry.key} · Priority ${formatPriority(entry.priority)} · Subtree ${entry.size} — click to load key`;

      const rankSpan = document.createElement('span');
      rankSpan.className = 'chip-rank';
      rankSpan.textContent = `#${idx + 1}`;
      const valSpan = document.createElement('span');
      valSpan.textContent = formatKey(entry.key);
      chip.append(rankSpan, valSpan);

      chip.addEventListener('click', () => {
        if (keyInput) keyInput.value = String(entry.key);
        if (kthInput) kthInput.value = String(idx + 1);
      });
      items.push(chip);
    });

    if (threshold !== null && !dividerPlaced) {
      const div = document.createElement('span');
      div.className = 'ribbon-divider';
      div.textContent = `│ ${formatKey(threshold)}`;
      items.push(div);
    }

    ribbonEl.replaceChildren(...items);
  };

  const render = (message = '') => {
    const isSplit = splitState !== null;
    const threshold = isSplit ? splitState.threshold : getPreviewThreshold();

    if (btnInsert) btnInsert.disabled = isSplit;
    if (btnErase) btnErase.disabled = isSplit;
    if (btnKth) btnKth.disabled = isSplit;
    if (btnSplit) btnSplit.disabled = isSplit || treap.size === 0;
    if (btnMerge) btnMerge.disabled = !isSplit;
    if (btnShuffle) btnShuffle.disabled = isSplit || treap.size === 0;
    if (heapMaxBtn) heapMaxBtn.classList.toggle('is-selected', treap.heapType === 'max');
    if (heapMinBtn) heapMinBtn.classList.toggle('is-selected', treap.heapType === 'min');

    if (heapMaxBtn) heapMaxBtn.setAttribute('aria-pressed', String(treap.heapType === 'max'));
    if (heapMinBtn) heapMinBtn.setAttribute('aria-pressed', String(treap.heapType === 'min'));

    if (isSplit) {
      const leftCheck = treap.validateInvariants(splitState.left);
      const rightCheck = treap.validateInvariants(splitState.right);
      const total = leftCheck.count + rightCheck.count;
      const maxH = Math.max(treap.height(splitState.left), treap.height(splitState.right));
      const allValid = leftCheck.valid && rightCheck.valid;

      if (statNodes) statNodes.textContent = `${total} (${leftCheck.count} | ${rightCheck.count})`;
      if (statHeight) statHeight.textContent = `${maxH}`;
      if (statRoot) statRoot.textContent = 'SPLIT';
      if (statHeap) statHeap.textContent = treap.heapType === 'max' ? 'MAX-HEAP' : 'MIN-HEAP';
      if (statValid) {
        statValid.textContent = allValid ? 'VALID' : 'ERROR';
        statValid.className = `stat-val ${allValid ? 'tone-ok' : 'tone-err'}`;
      }
      if (boundarySummary) {
        boundarySummary.textContent = `Split executed at threshold ${formatKey(splitState.threshold)}: Left has ${leftCheck.count} node(s) (≤ T), Right has ${rightCheck.count} node(s) (> T).`;
      }

      if (stageEl) {
        const grid = document.createElement('div');
        grid.className = 'split-grid';
        const leftPanel = buildTreeCanvas(splitState.left, {
          label: `Left Treap (keys ≤ ${formatKey(splitState.threshold)})`,
          tone: 'left',
          threshold: splitState.threshold,
          emptyText: 'No keys ≤ threshold.',
        });
        const boundary = document.createElement('div');
        boundary.className = 'split-boundary-bar';
        const bText = document.createElement('span');
        bText.textContent = `T = ${formatKey(splitState.threshold)}`;
        boundary.append(bText);
        const rightPanel = buildTreeCanvas(splitState.right, {
          label: `Right Treap (keys > ${formatKey(splitState.threshold)})`,
          tone: 'right',
          threshold: splitState.threshold,
          emptyText: 'No keys > threshold.',
        });
        grid.append(leftPanel, boundary, rightPanel);
        stageEl.replaceChildren(grid);
      }

      const combined = [...treap.inOrder(splitState.left), ...treap.inOrder(splitState.right)];
      renderRibbon(combined, splitState.threshold, null);
    } else {
      const check = treap.validateInvariants();
      const h = treap.height();
      const ideal = check.count > 0 ? Math.ceil(Math.log2(check.count + 1)) : 0;

      if (statNodes) statNodes.textContent = String(check.count);
      if (statHeight) statHeight.textContent = check.count > 0 ? `${h} (ideal ≥ ${ideal})` : '0';
      if (statRoot) {
        statRoot.textContent = treap.root
          ? `${formatKey(treap.root.key)} / ${formatPriority(treap.root.priority)}`
          : '—';
      }
      if (statHeap) statHeap.textContent = treap.heapType === 'max' ? 'MAX-HEAP' : 'MIN-HEAP';
      if (statValid) {
        statValid.textContent = check.valid ? 'VALID' : 'ERROR';
        statValid.className = `stat-val ${check.valid ? 'tone-ok' : 'tone-err'}`;
      }

      const entries = treap.inOrder();
      if (boundarySummary) {
        if (threshold === null) {
          boundarySummary.textContent = 'Enter a split threshold to highlight L (≤ T) and R (> T) partitions.';
        } else {
          const leftCount = entries.filter((e) => e.key <= threshold).length;
          const rightCount = entries.length - leftCount;
          boundarySummary.textContent = `Preview boundary @ ${formatKey(threshold)} → Left (≤ T): ${leftCount} · Right (> T): ${rightCount}`;
        }
      }

      if (stageEl) {
        stageEl.replaceChildren(
          buildTreeCanvas(treap.root, {
            tone: 'unified',
            threshold,
            showBoundaryLine: threshold !== null,
          })
        );
      }
      renderRibbon(entries, threshold, kthResult);
    }

    if (kthOutEl) {
      kthOutEl.textContent =
        kthResult && kthResult.key !== null
          ? `k=${kthResult.k} → ${formatKey(kthResult.key)}`
          : 'k-th: —';
    }

    if (statusEl && message) {
      statusEl.textContent = message;
    }
  };

  const handleInsert = () => {
    if (splitState) {
      render('Treap is split — click Merge Back before inserting.');
      return;
    }
    const rawKey = keyInput?.value.trim() ?? '';
    const key = Number(rawKey);
    if (rawKey === '' || !Number.isFinite(key)) {
      render('Please enter a valid finite numeric key.');
      return;
    }

    const rawPrio = prioInput?.value.trim() ?? '';
    let priority;
    if (rawPrio === '') {
      priority = Number(Math.random().toFixed(4));
    } else {
      priority = Number(rawPrio);
      if (!Number.isFinite(priority)) {
        render('Priority must be a finite number (or leave blank for random).');
        return;
      }
    }

    const existed = treap.contains(key);
    treap.insert(key, priority);
    activeKey = key;
    kthResult = null;
    const msg = existed
      ? `Updated key ${formatKey(key)} with priority ${formatPriority(priority)}.`
      : `Inserted key ${formatKey(key)} with priority ${formatPriority(priority)}.`;
    pushLog(msg, 'ok');
    render(msg);
  };

  const handleErase = () => {
    if (splitState) {
      render('Treap is split — click Merge Back before erasing.');
      return;
    }
    const rawKey = keyInput?.value.trim() ?? '';
    const key = Number(rawKey);
    if (rawKey === '' || !Number.isFinite(key)) {
      render('Please enter a valid numeric key to erase.');
      return;
    }
    const removed = treap.erase(key);
    if (removed) {
      if (activeKey === key) activeKey = null;
      if (kthResult && kthResult.key === key) kthResult = null;
      const msg = `Erased key ${formatKey(key)} and rebalanced via merge.`;
      pushLog(msg, 'warn');
      render(msg);
    } else {
      const msg = `Key ${formatKey(key)} not found in treap.`;
      pushLog(msg, 'info');
      render(msg);
    }
  };

  const handleKth = () => {
    if (splitState) {
      render('Merge partitions back to query global k-th order statistic.');
      return;
    }
    const k = Number(kthInput?.value);
    if (!Number.isInteger(k) || k < 1 || k > treap.size) {
      kthResult = null;
      const msg = `Rank k=${kthInput?.value || '?'} is out of bounds (valid range: 1..${treap.size || 0}).`;
      pushLog(msg, 'warn');
      render(msg);
      return;
    }
    const val = treap.kthElement(k);
    kthResult = { k, key: val };
    activeKey = null;
    const msg = `Order statistic k=${k} resolved to key ${formatKey(val)} in O(log n).`;
    pushLog(msg, 'ok');
    render(msg);
  };

  const handleSplit = () => {
    if (splitState || treap.size === 0) return;
    const threshold = getPreviewThreshold();
    if (threshold === null) {
      render('Enter a finite numeric split threshold first.');
      return;
    }
    const [left, right] = treap.split(threshold);
    splitState = { threshold, left, right };
    kthResult = null;
    activeKey = null;
    const msg = `Split treap at threshold ${formatKey(threshold)} → Left: ${treap._sz(left)}, Right: ${treap._sz(right)}.`;
    pushLog(msg, 'accent');
    render(msg);
  };

  const handleMerge = () => {
    if (!splitState) return;
    const threshold = splitState.threshold;
    treap.root = treap.merge(splitState.left, splitState.right);
    splitState = null;
    const msg = `Merged Left and Right partitions around ${formatKey(threshold)} → ${treap.size} total nodes.`;
    pushLog(msg, 'ok');
    render(msg);
  };

  const handleHeapMode = (mode) => {
    if (treap.heapType === mode) return;
    if (splitState) {
      treap.root = treap.merge(splitState.left, splitState.right);
      splitState = null;
    }
    treap.setHeapType(mode);
    const msg = `Switched heap ordering to ${mode.toUpperCase()}-HEAP and rebuilt priorities.`;
    pushLog(msg, 'accent');
    render(msg);
  };

  btnInsert?.addEventListener('click', handleInsert);
  btnErase?.addEventListener('click', handleErase);
  btnKth?.addEventListener('click', handleKth);
  btnSplit?.addEventListener('click', handleSplit);
  btnMerge?.addEventListener('click', handleMerge);
  heapMaxBtn?.addEventListener('click', () => handleHeapMode('max'));
  heapMinBtn?.addEventListener('click', () => handleHeapMode('min'));

  keyInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleInsert();
  });
  kthInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleKth();
  });
  splitInput?.addEventListener('input', () => {
    if (!splitState) render();
  });
  splitInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !splitState) handleSplit();
  });

  btnSeed?.addEventListener('click', () => {
    seedSamples();
    if (splitInput) splitInput.value = '400';
    const msg = `Loaded ${SAMPLE_SENSORS.length} Smart IoT sensor node keys.`;
    pushLog(msg, 'info');
    render(msg);
  });

  btnShuffle?.addEventListener('click', () => {
    if (splitState || treap.size === 0) return;
    const keys = treap.inOrder().map((e) => e.key);
    treap.clear();
    for (const k of keys) {
      treap.insert(k, Number(Math.random().toFixed(4)));
    }
    kthResult = null;
    const msg = `Re-randomized priorities for ${keys.length} nodes (BST order preserved).`;
    pushLog(msg, 'accent');
    render(msg);
  });

  btnClear?.addEventListener('click', () => {
    splitState = null;
    activeKey = null;
    kthResult = null;
    treap.clear();
    const msg = 'Cleared all nodes from treap index.';
    pushLog(msg, 'warn');
    render(msg);
  });

  seedSamples();
  pushLog('Initialized Smart IoT Nexus randomized treap with 8 sensor keys.', 'info');
  render('Ready — BST + Max-Heap invariants verified. Adjust threshold to preview or execute split/merge.');
}
