/**
 * Biotech Genomics — Randomized Treap (BST + Min/Max-Heap) Balanced Index
 * Supports O(log n) expected insert, erase, split, merge, and k-th order queries
 * with exact subtree-size tracking and zero floating-point epsilon hazards.
 */

const VALID_HEAP_MODES = new Set(['max', 'min']);

const GENOMIC_COHORT = [
  { key: 140, priority: 42, label: 'HBB' },
  { key: 275, priority: 79, label: 'CFTR' },
  { key: 410, priority: 63, label: 'BRCA1' },
  { key: 520, priority: 94, label: 'TP53' },
  { key: 685, priority: 55, label: 'EGFR' },
  { key: 820, priority: 86, label: 'KRAS' },
  { key: 950, priority: 31, label: 'APOE' },
  { key: 1120, priority: 68, label: 'MYC' },
];

const EXTRA_LOCI = [
  'BRCA2', 'PIK3CA', 'PTEN', 'ALK', 'BRAF', 'NRAS', 'CDKN2A', 'ATM',
  'RB1', 'VHL', 'MLH1', 'MSH2', 'IDH1', 'ERBB2', 'NOTCH1', 'JAK2',
];

export class TreapNode {
  constructor(key, priority, label = null) {
    this.key = key;
    this.priority = priority;
    this.label = label;
    this.size = 1;
    this.left = null;
    this.right = null;
  }
}

export class BiotechGenomicsTreap {
  /**
   * @param {object} [options]
   * @param {'max' | 'min'} [options.heapMode='max'] Heap ordering mode on priority.
   * @param {() => number} [options.rng=Math.random] PRNG returning values in [0, 1).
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
  }

  get size() {
    return this._nodeSize(this.root);
  }

  get height() {
    return this._nodeHeight(this.root);
  }

  _nodeSize(node) {
    return node ? node.size : 0;
  }

  _nodeHeight(node) {
    if (!node) return 0;
    return 1 + Math.max(this._nodeHeight(node.left), this._nodeHeight(node.right));
  }

  _pull(node) {
    if (node) {
      node.size = 1 + this._nodeSize(node.left) + this._nodeSize(node.right);
    }
    return node;
  }

  _assertFiniteNumber(value, name) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(`${name} must be a finite number.`);
    }
  }

  _nextPriority() {
    const raw = this._rng();
    this._assertFiniteNumber(raw, 'rng() priority');
    return raw;
  }

  _leftTakesTop(left, right) {
    return this.heapMode === 'max'
      ? left.priority >= right.priority
      : left.priority <= right.priority;
  }

  /**
   * Internal strict split: partitions node into [keys < key, keys >= key].
   * Avoids floating-point epsilon subtraction bugs during duplicate insert/erase.
   */
  _splitLessThan(key, node) {
    if (!node) return [null, null];
    if (node.key < key) {
      const [rl, rr] = this._splitLessThan(key, node.right);
      node.right = rl;
      this._pull(node);
      return [node, rr];
    }
    const [ll, lr] = this._splitLessThan(key, node.left);
    node.left = lr;
    this._pull(node);
    return [ll, node];
  }

  /**
   * Splits `node` (defaults to `this.root`) into `[left, right]` in O(log n) expected time.
   * Every key in `left` satisfies `k <= key`; every key in `right` satisfies `k > key`.
   */
  split(key, node = this.root) {
    this._assertFiniteNumber(key, 'key');
    if (!node) return [null, null];
    if (node.key <= key) {
      const [rl, rr] = this.split(key, node.right);
      node.right = rl;
      this._pull(node);
      return [node, rr];
    }
    const [ll, lr] = this.split(key, node.left);
    node.left = lr;
    this._pull(node);
    return [ll, node];
  }

  /**
   * Merges two key-separated treaps (`max(left) < min(right)`) in O(log n) expected time.
   */
  merge(left, right) {
    if (!left) return right ?? null;
    if (!right) return left;
    if (this._leftTakesTop(left, right)) {
      left.right = this.merge(left.right, right);
      return this._pull(left);
    }
    right.left = this.merge(left, right.left);
    return this._pull(right);
  }

  /**
   * Inserts a new key (or replaces an existing key's priority/label) in O(log n) expected time.
   */
  insert(key, priority = this._nextPriority(), label = undefined) {
    this._assertFiniteNumber(key, 'key');
    this._assertFiniteNumber(priority, 'priority');

    const [less, eqOrGreater] = this._splitLessThan(key, this.root);
    const [existing, greater] = this.split(key, eqOrGreater);
    const updated = existing !== null;
    const resolvedLabel = label === undefined
      ? (existing ? existing.label : null)
      : label;

    const node = new TreapNode(key, priority, resolvedLabel);
    this.root = this.merge(this.merge(less, node), greater);

    return {
      key,
      priority,
      label: resolvedLabel,
      size: this.size,
      updated,
    };
  }

  /**
   * Removes `key` if present in O(log n) expected time. Returns true if a node was removed.
   */
  erase(key) {
    this._assertFiniteNumber(key, 'key');
    const [less, eqOrGreater] = this._splitLessThan(key, this.root);
    const [target, greater] = this.split(key, eqOrGreater);
    this.root = this.merge(less, greater);
    return target !== null;
  }

  /**
   * Returns the 1-indexed k-th smallest key in O(log n) expected time, or null if out of range.
   */
  kthElement(k, node = this.root) {
    const match = this.kthNode(k, node);
    return match ? match.key : null;
  }

  /**
   * Returns metadata for the 1-indexed k-th smallest node, or null if out of range.
   */
  kthNode(k, node = this.root) {
    if (!node || typeof k !== 'number' || !Number.isInteger(k)) return null;
    if (k < 1 || k > this._nodeSize(node)) return null;

    let curr = node;
    let remaining = k;
    while (curr) {
      const leftSize = this._nodeSize(curr.left);
      if (remaining === leftSize + 1) {
        return {
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          label: curr.label,
          rank: k,
        };
      }
      if (remaining <= leftSize) {
        curr = curr.left;
      } else {
        remaining -= leftSize + 1;
        curr = curr.right;
      }
    }
    return null;
  }

  /**
   * Finds a node by key in O(log n) expected time.
   */
  find(key, node = this.root) {
    this._assertFiniteNumber(key, 'key');
    let curr = node;
    while (curr) {
      if (key === curr.key) {
        return {
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          label: curr.label,
        };
      }
      curr = key < curr.key ? curr.left : curr.right;
    }
    return null;
  }

  /**
   * Returns the 1-indexed sorted rank of `key`, or null if absent.
   */
  rankOf(key, node = this.root) {
    this._assertFiniteNumber(key, 'key');
    let curr = node;
    let rank = 0;
    while (curr) {
      if (key < curr.key) {
        curr = curr.left;
      } else if (key > curr.key) {
        rank += this._nodeSize(curr.left) + 1;
        curr = curr.right;
      } else {
        return rank + this._nodeSize(curr.left) + 1;
      }
    }
    return null;
  }

  /**
   * Non-destructive partition count preview for a split threshold `key`.
   */
  inspectSplit(key, node = this.root) {
    this._assertFiniteNumber(key, 'key');
    let leftCount = 0;
    let cutEdges = 0;
    let maxLeftKey = null;
    let minRightKey = null;

    const walk = (curr) => {
      if (!curr) return;
      const inLeft = curr.key <= key;
      if (inLeft) {
        leftCount += 1;
        if (maxLeftKey === null || curr.key > maxLeftKey) maxLeftKey = curr.key;
      } else if (minRightKey === null || curr.key < minRightKey) {
        minRightKey = curr.key;
      }
      if (curr.left && (curr.left.key <= key) !== inLeft) cutEdges += 1;
      if (curr.right && (curr.right.key <= key) !== inLeft) cutEdges += 1;
      walk(curr.left);
      walk(curr.right);
    };
    walk(node);

    const total = this._nodeSize(node);
    return {
      threshold: key,
      leftCount,
      rightCount: total - leftCount,
      cutEdges,
      maxLeftKey,
      minRightKey,
    };
  }

  /**
   * Returns sorted entries via in-order traversal.
   */
  inOrder(node = this.root, out = []) {
    if (!node) return out;
    this.inOrder(node.left, out);
    out.push({
      key: node.key,
      priority: node.priority,
      size: node.size,
      label: node.label,
    });
    this.inOrder(node.right, out);
    return out;
  }

  /**
   * Rebuilds the treap under a new heap ordering mode ('max' or 'min').
   */
  setHeapMode(mode) {
    if (!VALID_HEAP_MODES.has(mode)) {
      throw new RangeError(`Invalid heapMode "${mode}". Expected "max" or "min".`);
    }
    if (mode === this.heapMode) return;
    const entries = this.inOrder();
    this.heapMode = mode;
    this.root = null;
    for (const entry of entries) {
      this.insert(entry.key, entry.priority, entry.label);
    }
  }

  clear() {
    this.root = null;
  }

  /**
   * Verifies strict BST ordering, heap priority ordering, and subtree sizes.
   */
  verifyInvariants(node = this.root) {
    const errors = [];
    const seen = new Set();

    const check = (curr, minKey, maxKey) => {
      if (!curr) return { count: 0, height: 0 };
      if (seen.has(curr)) {
        errors.push(`Cycle detected at key ${curr.key}`);
        return { count: 0, height: 0 };
      }
      seen.add(curr);

      if (minKey !== null && curr.key <= minKey) {
        errors.push(`BST violation: key ${curr.key} must be > ${minKey}`);
      }
      if (maxKey !== null && curr.key >= maxKey) {
        errors.push(`BST violation: key ${curr.key} must be < ${maxKey}`);
      }

      if (curr.left) {
        const heapOk = this.heapMode === 'max'
          ? curr.left.priority <= curr.priority
          : curr.left.priority >= curr.priority;
        if (!heapOk) {
          errors.push(`Heap violation (${this.heapMode}): left child ${curr.left.key} (p=${curr.left.priority}) vs parent ${curr.key} (p=${curr.priority})`);
        }
      }
      if (curr.right) {
        const heapOk = this.heapMode === 'max'
          ? curr.right.priority <= curr.priority
          : curr.right.priority >= curr.priority;
        if (!heapOk) {
          errors.push(`Heap violation (${this.heapMode}): right child ${curr.right.key} (p=${curr.right.priority}) vs parent ${curr.key} (p=${curr.priority})`);
        }
      }

      const leftInfo = check(curr.left, minKey, curr.key);
      const rightInfo = check(curr.right, curr.key, maxKey);
      const expectedSize = 1 + leftInfo.count + rightInfo.count;
      if (curr.size !== expectedSize) {
        errors.push(`Size mismatch at key ${curr.key}: stored=${curr.size}, expected=${expectedSize}`);
      }
      return {
        count: expectedSize,
        height: 1 + Math.max(leftInfo.height, rightInfo.height),
      };
    };

    const stats = check(node, null, null);
    return {
      valid: errors.length === 0,
      errors,
      nodeCount: stats.count,
      height: stats.height,
      heapMode: this.heapMode,
    };
  }

  getMetrics(node = this.root) {
    const size = this._nodeSize(node);
    const height = this._nodeHeight(node);
    const expectedHeight = size === 0 ? 0 : Number((2 * Math.log(size + 1)).toFixed(2));
    return {
      size,
      height,
      expectedHeight,
      heapMode: this.heapMode,
      rootKey: node ? node.key : null,
      rootPriority: node ? node.priority : null,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Browser Visualizer & Interactive Controls                                  */
/* -------------------------------------------------------------------------- */

if (typeof document !== 'undefined') {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const NODE_W = 112;
  const NODE_H = 54;
  const STEP_X = 130;
  const STEP_Y = 88;
  const PAD_X = 48;
  const PAD_Y = 40;
  const MAX_LOG = 8;

  const treap = new BiotechGenomicsTreap({ heapMode: 'max' });
  let splitState = null; // { threshold, leftRoot, rightRoot }
  let highlightThreshold = null;
  let activeKthKey = null;
  let randomSeedCounter = 0;
  const logs = [];

  const $ = (id) => document.getElementById(id);

  const formatNum = (val) => {
    if (val === null || val === undefined) return '—';
    return Number.isInteger(val) ? String(val) : Number(val.toFixed(3)).toString();
  };

  const randomIntPriority = () => Math.floor(Math.random() * 99) + 1;

  const pushLog = (op, detail, tone = 'info') => {
    logs.unshift({ op, detail, tone, time: new Date().toLocaleTimeString([], { hour12: false }) });
    if (logs.length > MAX_LOG) logs.pop();
    const listEl = $('op-log');
    if (!listEl) return;
    listEl.replaceChildren(...logs.map((entry) => {
      const li = document.createElement('li');
      li.className = `log-item tone-${entry.tone}`;
      const badge = document.createElement('span');
      badge.className = 'log-op';
      badge.textContent = entry.op;
      const msg = document.createElement('span');
      msg.className = 'log-msg';
      msg.textContent = entry.detail;
      const ts = document.createElement('span');
      ts.className = 'log-time';
      ts.textContent = entry.time;
      li.append(badge, msg, ts);
      return li;
    }));
  };

  const setStatus = (message, tone = 'info') => {
    const banner = $('status-banner');
    if (!banner) return;
    banner.textContent = message;
    banner.dataset.tone = tone;
  };

  const seedCohort = () => {
    splitState = null;
    highlightThreshold = 520;
    activeKthKey = null;
    treap.clear();
    for (const item of GENOMIC_COHORT) {
      treap.insert(item.key, item.priority, item.label);
    }
    if ($('split-threshold')) $('split-threshold').value = '520';
    if ($('kth-result')) $('kth-result').textContent = 'Select rank k to query';
    pushLog('seed', `Loaded ${GENOMIC_COHORT.length} genomic loci (kb coords)`, 'ok');
    setStatus('Seeded 8 genomic loci coordinates. Try Insert, k-th Lookup, or Split at 520.');
  };

  const ensureMerged = () => {
    if (!splitState) return;
    treap.root = treap.merge(splitState.leftRoot, splitState.rightRoot);
    splitState = null;
    pushLog('merge', 'Auto-merged split partitions before mutation', 'info');
  };

  const computeLayout = (root) => {
    const nodes = [];
    const edges = [];
    let col = 0;
    let maxDepth = 0;

    const visit = (curr, depth) => {
      if (!curr) return null;
      if (depth > maxDepth) maxDepth = depth;
      const leftPos = visit(curr.left, depth + 1);
      const x = PAD_X + col * STEP_X + NODE_W / 2;
      const y = PAD_Y + depth * STEP_Y + NODE_H / 2;
      const idx = col;
      col += 1;
      const entry = { node: curr, x, y, idx, depth };
      nodes.push(entry);
      const rightPos = visit(curr.right, depth + 1);
      if (leftPos) edges.push({ from: entry, to: leftPos });
      if (rightPos) edges.push({ from: entry, to: rightPos });
      return entry;
    };

    visit(root, 0);
    const width = Math.max(320, PAD_X * 2 + Math.max(0, col - 1) * STEP_X + NODE_W);
    const height = Math.max(180, PAD_Y * 2 + maxDepth * STEP_Y + NODE_H + 18);
    return { nodes, edges, width, height };
  };

  const createTreePane = (root, { title, subtitle, threshold, sideRole = 'unified' }) => {
    const pane = document.createElement('div');
    pane.className = `tree-pane pane-${sideRole}`;

    const head = document.createElement('div');
    head.className = 'tree-pane-head';
    const titleEl = document.createElement('span');
    titleEl.className = 'tree-pane-title';
    titleEl.textContent = title;
    const subEl = document.createElement('span');
    subEl.className = 'tree-pane-sub';
    subEl.textContent = subtitle;
    head.append(titleEl, subEl);
    pane.appendChild(head);

    if (!root) {
      const empty = document.createElement('div');
      empty.className = 'tree-empty';
      empty.textContent = 'Empty treap (null)';
      pane.appendChild(empty);
      return pane;
    }

    const layout = computeLayout(root);
    const scroll = document.createElement('div');
    scroll.className = 'tree-scroll';

    const canvas = document.createElement('div');
    canvas.className = 'tree-canvas';
    canvas.style.width = `${layout.width}px`;
    canvas.style.height = `${layout.height}px`;

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'tree-edges');
    svg.setAttribute('width', String(layout.width));
    svg.setAttribute('height', String(layout.height));
    svg.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);

    for (const edge of layout.edges) {
      const line = document.createElementNS(SVG_NS, 'path');
      const midY = (edge.from.y + edge.to.y) / 2;
      const d = `M ${edge.from.x} ${edge.from.y + NODE_H / 2 - 4} C ${edge.from.x} ${midY}, ${edge.to.x} ${midY}, ${edge.to.x} ${edge.to.y - NODE_H / 2 + 4}`;
      line.setAttribute('d', d);
      const isCut = threshold !== null
        && sideRole === 'unified'
        && (edge.from.node.key <= threshold) !== (edge.to.node.key <= threshold);
      line.setAttribute('class', isCut ? 'treap-edge is-cut-edge' : 'treap-edge');
      svg.appendChild(line);
    }

    if (threshold !== null && sideRole === 'unified') {
      let lastLeft = null;
      let firstRight = null;
      for (const item of layout.nodes) {
        if (item.node.key <= threshold) lastLeft = item;
        else if (firstRight === null) firstRight = item;
      }

      let boundaryX = null;
      if (lastLeft && firstRight) {
        boundaryX = (lastLeft.x + firstRight.x) / 2;
      } else if (lastLeft) {
        boundaryX = lastLeft.x + NODE_W / 2 + 12;
      } else if (firstRight) {
        boundaryX = firstRight.x - NODE_W / 2 - 12;
      }

      if (boundaryX !== null) {
        const divider = document.createElementNS(SVG_NS, 'line');
        divider.setAttribute('x1', String(boundaryX));
        divider.setAttribute('y1', '6');
        divider.setAttribute('x2', String(boundaryX));
        divider.setAttribute('y2', String(layout.height - 6));
        divider.setAttribute('class', 'split-boundary-line');
        svg.appendChild(divider);

        const tag = document.createElement('div');
        tag.className = 'split-boundary-tag';
        const tagX = Math.max(54, Math.min(layout.width - 54, boundaryX));
        tag.style.left = `${tagX}px`;
        tag.textContent = `split ≤ ${formatNum(threshold)}`;
        canvas.appendChild(tag);
      }
    }

    canvas.appendChild(svg);

    for (const item of layout.nodes) {
      const { node, x, y, depth } = item;
      const btn = document.createElement('button');
      btn.type = 'button';
      const classes = ['treap-node'];
      if (depth === 0) classes.push('is-root');
      if (sideRole === 'left') {
        classes.push('is-split-left');
      } else if (sideRole === 'right') {
        classes.push('is-split-right');
      } else if (threshold !== null) {
        classes.push(node.key <= threshold ? 'is-split-left' : 'is-split-right');
      }
      if (activeKthKey === node.key) classes.push('is-kth-hit');

      btn.className = classes.join(' ');
      btn.style.left = `${x - NODE_W / 2}px`;
      btn.style.top = `${y - NODE_H / 2}px`;
      btn.setAttribute(
        'aria-label',
        `Key ${formatNum(node.key)}, priority ${formatNum(node.priority)}, subtree size ${node.size}${node.label ? `, locus ${node.label}` : ''}`
      );

      if (node.label) {
        const locus = document.createElement('span');
        locus.className = 'node-locus-tag';
        locus.textContent = node.label;
        btn.appendChild(locus);
      }

      const dual = document.createElement('div');
      dual.className = 'node-dual-badge';

      const keyBadge = document.createElement('span');
      keyBadge.className = 'badge-key';
      keyBadge.title = 'BST Key (kb coordinate)';
      keyBadge.textContent = formatNum(node.key);

      const prioBadge = document.createElement('span');
      prioBadge.className = 'badge-priority';
      prioBadge.title = `Heap Priority (${treap.heapMode})`;
      prioBadge.textContent = `P${formatNum(node.priority)}`;

      dual.append(keyBadge, prioBadge);

      const sizePill = document.createElement('span');
      sizePill.className = 'node-size-pill';
      sizePill.title = 'Subtree node count';
      sizePill.textContent = `sz:${node.size}`;

      btn.append(dual, sizePill);
      btn.addEventListener('click', () => {
        if ($('insert-key')) $('insert-key').value = String(node.key);
        if ($('erase-key')) $('erase-key').value = String(node.key);
        if ($('insert-priority')) $('insert-priority').value = String(node.priority);
        if ($('insert-label')) $('insert-label').value = node.label ?? '';
        const rank = treap.rankOf(node.key, root);
        setStatus(
          `Selected locus ${node.label ? `${node.label} ` : ''}key=${formatNum(node.key)}, priority=${formatNum(node.priority)}, subtree=${node.size}${rank ? `, rank=${rank}` : ''}.`
        );
      });

      canvas.appendChild(btn);
    }

    scroll.appendChild(canvas);
    pane.appendChild(scroll);
    return pane;
  };

  const renderInOrderStrip = () => {
    const strip = $('inorder-strip');
    if (!strip) return;

    const nodes = [];
    if (splitState) {
      const leftList = treap.inOrder(splitState.leftRoot);
      const rightList = treap.inOrder(splitState.rightRoot);

      for (const n of leftList) nodes.push(makeStripItem(n, 'left'));
      const divider = document.createElement('div');
      divider.className = 'strip-divider';
      divider.textContent = `| ${formatNum(splitState.threshold)} |`;
      nodes.push(divider);
      for (const n of rightList) nodes.push(makeStripItem(n, 'right'));
    } else {
      const list = treap.inOrder();
      if (list.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'strip-empty';
        empty.textContent = 'No keys indexed yet.';
        strip.replaceChildren(empty);
        return;
      }

      let dividerPlaced = false;
      for (const n of list) {
        if (highlightThreshold !== null && !dividerPlaced && n.key > highlightThreshold) {
          const divider = document.createElement('div');
          divider.className = 'strip-divider';
          divider.textContent = `| ${formatNum(highlightThreshold)} |`;
          nodes.push(divider);
          dividerPlaced = true;
        }
        const side = highlightThreshold === null
          ? 'none'
          : (n.key <= highlightThreshold ? 'left' : 'right');
        nodes.push(makeStripItem(n, side));
      }
      if (highlightThreshold !== null && !dividerPlaced) {
        const divider = document.createElement('div');
        divider.className = 'strip-divider';
        divider.textContent = `| ${formatNum(highlightThreshold)} |`;
        nodes.push(divider);
      }
    }

    strip.replaceChildren(...nodes);
  };

  const makeStripItem = (node, side) => {
    const item = document.createElement('div');
    const cls = ['strip-chip'];
    if (side === 'left') cls.push('is-split-left');
    if (side === 'right') cls.push('is-split-right');
    if (activeKthKey === node.key) cls.push('is-kth-hit');
    item.className = cls.join(' ');

    const k = document.createElement('span');
    k.className = 'strip-key';
    k.textContent = formatNum(node.key);
    const p = document.createElement('span');
    p.className = 'strip-prio';
    p.textContent = `p:${formatNum(node.priority)}`;
    const s = document.createElement('span');
    s.className = 'strip-sz';
    s.textContent = `sz:${node.size}`;
    item.append(k, p, s);
    return item;
  };

  const render = () => {
    const wrapper = $('viz-wrapper');
    const invariantPill = $('invariant-pill');
    const mergeBtn = $('btn-merge');

    if (splitState) {
      wrapper.classList.add('is-split-mode');
      const leftCheck = treap.verifyInvariants(splitState.leftRoot);
      const rightCheck = treap.verifyInvariants(splitState.rightRoot);
      const allValid = leftCheck.valid && rightCheck.valid;
      const totalSize = leftCheck.nodeCount + rightCheck.nodeCount;
      const maxH = Math.max(leftCheck.height, rightCheck.height);

      if ($('metric-size')) $('metric-size').textContent = String(totalSize);
      if ($('metric-height')) $('metric-height').textContent = String(maxH);
      if ($('metric-expected')) {
        $('metric-expected').textContent = totalSize === 0 ? '0' : (2 * Math.log(totalSize + 1)).toFixed(2);
      }
      if ($('metric-partition')) {
        $('metric-partition').textContent = `L:${leftCheck.nodeCount} | R:${rightCheck.nodeCount}`;
      }
      if (invariantPill) {
        invariantPill.textContent = allValid
          ? `Split Valid · BST + ${treap.heapMode === 'max' ? 'Max' : 'Min'}-Heap`
          : 'Invariant Error';
        invariantPill.dataset.state = allValid ? 'valid' : 'invalid';
      }
      if (mergeBtn) mergeBtn.disabled = false;

      wrapper.replaceChildren(
        createTreePane(splitState.leftRoot, {
          title: `Left Treap (key ≤ ${formatNum(splitState.threshold)})`,
          subtitle: `${leftCheck.nodeCount} nodes · h=${leftCheck.height}`,
          threshold: splitState.threshold,
          sideRole: 'left',
        }),
        createTreePane(splitState.rightRoot, {
          title: `Right Treap (key > ${formatNum(splitState.threshold)})`,
          subtitle: `${rightCheck.nodeCount} nodes · h=${rightCheck.height}`,
          threshold: splitState.threshold,
          sideRole: 'right',
        })
      );
    } else {
      wrapper.classList.remove('is-split-mode');
      const metrics = treap.getMetrics();
      const check = treap.verifyInvariants();

      if ($('metric-size')) $('metric-size').textContent = String(metrics.size);
      if ($('metric-height')) $('metric-height').textContent = String(metrics.height);
      if ($('metric-expected')) $('metric-expected').textContent = String(metrics.expectedHeight);

      if ($('metric-partition')) {
        if (highlightThreshold !== null) {
          const info = treap.inspectSplit(highlightThreshold);
          $('metric-partition').textContent = `L:${info.leftCount} | R:${info.rightCount}`;
        } else {
          $('metric-partition').textContent = 'Unified';
        }
      }

      if (invariantPill) {
        invariantPill.textContent = check.valid
          ? `BST + ${treap.heapMode === 'max' ? 'Max' : 'Min'}-Heap Valid`
          : `Invariant Error (${check.errors.length})`;
        invariantPill.dataset.state = check.valid ? 'valid' : 'invalid';
      }
      if (mergeBtn) mergeBtn.disabled = true;

      const subtitle = highlightThreshold !== null
        ? `Boundary preview at T = ${formatNum(highlightThreshold)} (${treap.inspectSplit(highlightThreshold).cutEdges} cut edge(s))`
        : `${metrics.size} nodes · click any node to inspect`;

      wrapper.replaceChildren(
        createTreePane(treap.root, {
          title: 'Balanced Priority-Heap Treap',
          subtitle,
          threshold: highlightThreshold,
          sideRole: 'unified',
        })
      );
    }

    renderInOrderStrip();
  };

  // Event Wiring
  $('btn-roll-priority')?.addEventListener('click', () => {
    if ($('insert-priority')) $('insert-priority').value = String(randomIntPriority());
  });

  $('btn-insert')?.addEventListener('click', () => {
    const rawKey = $('insert-key').value.trim();
    const rawPrio = $('insert-priority').value.trim();
    const rawLabel = $('insert-label').value.trim();
    if (rawKey === '') {
      setStatus('Enter a numeric coordinate key to insert.', 'warn');
      return;
    }
    const key = Number(rawKey);
    const priority = rawPrio === '' ? randomIntPriority() : Number(rawPrio);
    if (!Number.isFinite(key) || !Number.isFinite(priority)) {
      setStatus('Key and priority must be finite numbers.', 'error');
      return;
    }
    ensureMerged();
    const label = rawLabel === '' ? undefined : rawLabel;
    const result = treap.insert(key, priority, label);
    activeKthKey = key;
    const verb = result.updated ? 'Updated' : 'Inserted';
    pushLog('insert', `${verb} key=${formatNum(key)}, priority=${formatNum(priority)}${result.label ? ` (${result.label})` : ''}`, 'ok');
    setStatus(`${verb} key ${formatNum(key)} with priority ${formatNum(priority)}. Tree size: ${result.size}.`, 'ok');
    render();
  });

  $('btn-erase')?.addEventListener('click', () => {
    const rawKey = $('erase-key').value.trim();
    if (rawKey === '') {
      setStatus('Enter a numeric key to delete.', 'warn');
      return;
    }
    const key = Number(rawKey);
    if (!Number.isFinite(key)) {
      setStatus('Delete key must be a finite number.', 'error');
      return;
    }
    ensureMerged();
    const removed = treap.erase(key);
    if (activeKthKey === key) activeKthKey = null;
    if (removed) {
      pushLog('erase', `Removed key=${formatNum(key)}`, 'ok');
      setStatus(`Deleted key ${formatNum(key)}. Remaining nodes: ${treap.size}.`, 'ok');
    } else {
      pushLog('erase', `Key ${formatNum(key)} not found`, 'warn');
      setStatus(`Key ${formatNum(key)} was not present in the treap.`, 'warn');
    }
    render();
  });

  $('btn-kth')?.addEventListener('click', () => {
    const rawK = $('kth-input').value.trim();
    const k = Number(rawK);
    if (rawK === '' || !Number.isInteger(k)) {
      setStatus('Rank k must be an integer between 1 and n.', 'warn');
      if ($('kth-result')) $('kth-result').textContent = 'Invalid rank k';
      return;
    }
    ensureMerged();
    const found = treap.kthNode(k);
    if (!found) {
      activeKthKey = null;
      if ($('kth-result')) $('kth-result').textContent = `Out of range (1..${treap.size})`;
      pushLog('kthElement', `k=${k} out of range (n=${treap.size})`, 'warn');
      setStatus(`Rank ${k} is out of range for tree size ${treap.size}.`, 'warn');
    } else {
      activeKthKey = found.key;
      const summary = `k=${k} → key ${formatNum(found.key)} (P${formatNum(found.priority)}, sz:${found.size}${found.label ? `, ${found.label}` : ''})`;
      if ($('kth-result')) $('kth-result').textContent = summary;
      pushLog('kthElement', summary, 'ok');
      setStatus(`Order statistic query matched: ${summary}.`, 'ok');
    }
    render();
  });

  $('btn-preview-split')?.addEventListener('click', () => {
    const raw = $('split-threshold').value.trim();
    const threshold = Number(raw);
    if (raw === '' || !Number.isFinite(threshold)) {
      setStatus('Enter a valid finite split threshold T.', 'warn');
      return;
    }
    if (splitState) ensureMerged();
    highlightThreshold = threshold;
    const info = treap.inspectSplit(threshold);
    pushLog('inspectSplit', `T=${formatNum(threshold)} → L:${info.leftCount}, R:${info.rightCount}, cuts:${info.cutEdges}`, 'info');
    setStatus(`Boundary highlighted at T=${formatNum(threshold)} (${info.leftCount} ≤ T, ${info.rightCount} > T, ${info.cutEdges} cut edge(s)).`, 'info');
    render();
  });

  $('btn-split')?.addEventListener('click', () => {
    const raw = $('split-threshold').value.trim();
    const threshold = Number(raw);
    if (raw === '' || !Number.isFinite(threshold)) {
      setStatus('Enter a valid finite split threshold T.', 'warn');
      return;
    }
    if (splitState) ensureMerged();
    const [leftRoot, rightRoot] = treap.split(threshold);
    treap.root = null;
    splitState = { threshold, leftRoot, rightRoot };
    highlightThreshold = threshold;
    activeKthKey = null;
    const lSize = treap._nodeSize(leftRoot);
    const rSize = treap._nodeSize(rightRoot);
    pushLog('split', `Split at T=${formatNum(threshold)} → Left(${lSize}) | Right(${rSize})`, 'ok');
    setStatus(`Executed split(${formatNum(threshold)}): Left has ${lSize} node(s), Right has ${rSize} node(s). Click Merge Back to rejoin.`, 'ok');
    render();
  });

  $('btn-merge')?.addEventListener('click', () => {
    if (!splitState) return;
    const { threshold, leftRoot, rightRoot } = splitState;
    treap.root = treap.merge(leftRoot, rightRoot);
    splitState = null;
    pushLog('merge', `Re-merged partitions across T=${formatNum(threshold)} (n=${treap.size})`, 'ok');
    setStatus(`Merged Left and Right treaps back into a unified index of ${treap.size} node(s).`, 'ok');
    render();
  });

  $('btn-clear-split')?.addEventListener('click', () => {
    if (splitState) {
      treap.root = treap.merge(splitState.leftRoot, splitState.rightRoot);
      splitState = null;
      pushLog('merge', 'Cleared split view and merged back', 'info');
    }
    highlightThreshold = null;
    activeKthKey = null;
    setStatus('Cleared split boundary highlight and selection.', 'info');
    render();
  });

  $('heap-mode-select')?.addEventListener('change', (event) => {
    const nextMode = event.target.value;
    ensureMerged();
    treap.setHeapMode(nextMode);
    pushLog('heapMode', `Rebuilt treap as ${nextMode === 'max' ? 'Max-Heap' : 'Min-Heap'}`, 'ok');
    setStatus(`Switched heap invariant to ${nextMode === 'max' ? 'Max-Heap (parent ≥ child)' : 'Min-Heap (parent ≤ child)'}.`, 'ok');
    render();
  });

  $('btn-seed')?.addEventListener('click', () => {
    seedCohort();
    render();
  });

  $('btn-random-batch')?.addEventListener('click', () => {
    ensureMerged();
    const inserted = [];
    for (let i = 0; i < 5; i += 1) {
      let key = Math.floor(Math.random() * 1400) + 10;
      let attempts = 0;
      while (treap.find(key) !== null && attempts < 20) {
        key += 13;
        attempts += 1;
      }
      const priority = randomIntPriority();
      const label = EXTRA_LOCI[randomSeedCounter % EXTRA_LOCI.length];
      randomSeedCounter += 1;
      treap.insert(key, priority, label);
      inserted.push(key);
    }
    pushLog('batch', `Inserted +5 random loci: [${inserted.join(', ')}]`, 'ok');
    setStatus(`Added 5 random genomic loci. Tree size: ${treap.size}, height: ${treap.height}.`, 'ok');
    render();
  });

  $('btn-clear')?.addEventListener('click', () => {
    splitState = null;
    highlightThreshold = null;
    activeKthKey = null;
    treap.clear();
    if ($('kth-result')) $('kth-result').textContent = 'Tree is empty';
    pushLog('clear', 'Cleared all nodes from treap', 'warn');
    setStatus('Treap cleared. Insert keys or click Seed Cohort to populate.', 'warn');
    render();
  });

  seedCohort();
  render();
}
