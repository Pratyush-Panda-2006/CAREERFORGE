/**
 * Podcast Audio Stream — Randomized Treap (BST + Min/Max-Heap) Balanced Index
 *
 * Indexes podcast episode cue timestamps (seconds) with randomized heap
 * priorities to deliver expected O(log n) insert, erase, split, merge, and
 * 1-indexed k-th order statistic queries with exact subtree-size tracking.
 *
 * Note on split(key): mutates child pointers of `node` (defaults to `this.root`)
 * and returns `[left, right]` with `left <= key` and `right > key`. Callers
 * splitting `this.root` should re-assign `this.root = this.merge(left, right)`
 * when restoring the unified tree.
 */

const VALID_HEAP_MODES = new Set(['max', 'min']);
const MAX_RANDOM_PRIORITY = 99999;
const MAX_UI_RANDOM_PRIORITY = 99;
const MAX_LOG_ENTRIES = 10;
const MAX_EPISODE_SEC = 2880;
const SVG_NS = 'http://www.w3.org/2000/svg';

export const DEMO_MARKERS = Object.freeze([
  Object.freeze({ key: 45, priority: 44, label: 'Cold Open' }),
  Object.freeze({ key: 190, priority: 78, label: 'Host Intro' }),
  Object.freeze({ key: 420, priority: 61, label: 'AI Agents' }),
  Object.freeze({ key: 680, priority: 95, label: 'Memory Stack' }),
  Object.freeze({ key: 960, priority: 52, label: 'Voice Latency' }),
  Object.freeze({ key: 1320, priority: 86, label: 'Benchmark Q&A' }),
  Object.freeze({ key: 1680, priority: 33, label: 'Sponsor Read' }),
  Object.freeze({ key: 2040, priority: 69, label: 'Outro Wrap' }),
]);

const EXTRA_MARKER_LABELS = Object.freeze([
  'Soundcheck', 'Guest Bio', 'Model Evals', 'Edge Audio', 'Open Source',
  'DSP Pipeline', 'Live Demo', 'Scaling Tip', 'Listener Q1', 'Listener Q2',
  'Tooling Pick', 'Safety Note', 'Latency Fix', 'Release Plan', 'Bonus Clip',
]);

/**
 * Formats a timestamp in seconds into a compact clock string (`mm:ss` or `h:mm:ss`).
 * @param {number} seconds
 * @returns {string}
 */
export function formatTimestamp(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '—';
  const roundedTenths = Math.round(Math.abs(seconds) * 10);
  const sign = seconds < 0 && roundedTenths > 0 ? '-' : '';
  const whole = Math.floor(roundedTenths / 10);
  const tenths = roundedTenths % 10;
  const hrs = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  const secText = tenths > 0
    ? `${String(secs).padStart(2, '0')}.${tenths}`
    : String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${sign}${hrs}:${String(mins).padStart(2, '0')}:${secText}`;
  }
  return `${sign}${String(mins).padStart(2, '0')}:${secText}`;
}

export class TreapNode {
  /**
   * @param {number} key Numeric BST key (e.g., episode timestamp in seconds).
   * @param {number} priority Heap priority value.
   * @param {string | null} [label=null] Optional cue-point label.
   */
  constructor(key, priority, label = null) {
    this.key = key;
    this.priority = priority;
    this.label = label;
    this.size = 1;
    this.left = null;
    this.right = null;
  }
}

export class PodcastAudioStreamTreap {
  /**
   * @param {object} [options]
   * @param {'max' | 'min'} [options.heapMode='max'] Heap ordering discipline.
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
    return value === 0 ? 0 : value;
  }

  _nextPriority() {
    const raw = this._assertFiniteNumber(this._rng(), 'rng() priority');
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

  /**
   * Strict split partitioning `node` into `[keys < key, keys >= key]`.
   * Avoids epsilon subtraction bugs during duplicate insert and erase.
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
   * Splits `node` (defaults to `this.root`) into `[left, right]` in expected O(log n).
   * Every key in `left` satisfies `k <= key`; every key in `right` satisfies `k > key`.
   * @param {number} key
   * @param {TreapNode | null} [node=this.root]
   * @returns {[TreapNode | null, TreapNode | null]}
   */
  split(key, node = this.root) {
    const splitKey = this._assertFiniteNumber(key, 'key');
    if (!node) return [null, null];
    if (node.key <= splitKey) {
      const [rl, rr] = this.split(splitKey, node.right);
      node.right = rl;
      this._pull(node);
      return [node, rr];
    }
    const [ll, lr] = this.split(splitKey, node.left);
    node.left = lr;
    this._pull(node);
    return [ll, node];
  }

  /**
   * Merges two key-separated treaps (`max(left) < min(right)`) in expected O(log n).
   * @param {TreapNode | null} left
   * @param {TreapNode | null} right
   * @returns {TreapNode | null}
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
   * Inserts a key (or replaces an existing key's priority/label) in expected O(log n).
   * @param {number} key
   * @param {number} [priority]
   * @param {string | null} [label]
   */
  insert(key, priority = this._nextPriority(), label = undefined) {
    const cleanKey = this._assertFiniteNumber(key, 'key');
    const cleanPriority = this._assertFiniteNumber(priority, 'priority');

    const [less, eqOrGreater] = this._splitLessThan(cleanKey, this.root);
    const [existing, greater] = this.split(cleanKey, eqOrGreater);
    const updated = existing !== null;
    let resolvedLabel;
    if (label === undefined) {
      resolvedLabel = existing ? existing.label : null;
    } else if (label === null) {
      resolvedLabel = null;
    } else {
      resolvedLabel = String(label).trim() || null;
    }

    const node = new TreapNode(cleanKey, cleanPriority, resolvedLabel);
    this.root = this.merge(this.merge(less, node), greater);

    return {
      key: cleanKey,
      priority: cleanPriority,
      label: resolvedLabel,
      size: this.size,
      updated,
    };
  }

  /**
   * Removes `key` if present in expected O(log n). Returns true if deleted.
   * @param {number} key
   * @returns {boolean}
   */
  erase(key) {
    const cleanKey = this._assertFiniteNumber(key, 'key');
    const [less, eqOrGreater] = this._splitLessThan(cleanKey, this.root);
    const [target, greater] = this.split(cleanKey, eqOrGreater);
    this.root = this.merge(less, greater);
    return target !== null;
  }

  /**
   * Returns the 1-indexed k-th smallest key in expected O(log n), or null if out of range.
   * @param {number} k
   * @param {TreapNode | null} [node=this.root]
   * @returns {number | null}
   */
  kthElement(k, node = this.root) {
    const match = this.kthNode(k, node);
    return match ? match.key : null;
  }

  /**
   * Returns metadata for the 1-indexed k-th smallest node, or null if out of range.
   * @param {number} k
   * @param {TreapNode | null} [node=this.root]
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
   * Finds a node by exact key in expected O(log n).
   * @param {number} key
   * @param {TreapNode | null} [node=this.root]
   */
  find(key, node = this.root) {
    const cleanKey = this._assertFiniteNumber(key, 'key');
    let curr = node;
    while (curr) {
      if (cleanKey === curr.key) {
        return {
          key: curr.key,
          priority: curr.priority,
          size: curr.size,
          label: curr.label,
        };
      }
      curr = cleanKey < curr.key ? curr.left : curr.right;
    }
    return null;
  }

  /**
   * Returns the 1-indexed sorted rank of `key`, or null if absent.
   * @param {number} key
   * @param {TreapNode | null} [node=this.root]
   * @returns {number | null}
   */
  rankOf(key, node = this.root) {
    const cleanKey = this._assertFiniteNumber(key, 'key');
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
    return null;
  }

  /**
   * Non-destructive preview of partition counts and cut edges for split threshold `key`.
   * @param {number} key
   * @param {TreapNode | null} [node=this.root]
   */
  inspectSplit(key, node = this.root) {
    const threshold = this._assertFiniteNumber(key, 'key');
    let leftCount = 0;
    let cutEdges = 0;
    let maxLeftKey = null;
    let minRightKey = null;

    const walk = (curr) => {
      if (!curr) return;
      const inLeft = curr.key <= threshold;
      if (inLeft) {
        leftCount += 1;
        if (maxLeftKey === null || curr.key > maxLeftKey) maxLeftKey = curr.key;
      } else if (minRightKey === null || curr.key < minRightKey) {
        minRightKey = curr.key;
      }
      if (curr.left && (curr.left.key <= threshold) !== inLeft) cutEdges += 1;
      if (curr.right && (curr.right.key <= threshold) !== inLeft) cutEdges += 1;
      walk(curr.left);
      walk(curr.right);
    };
    walk(node);

    const total = this._nodeSize(node);
    return {
      threshold,
      leftCount,
      rightCount: total - leftCount,
      cutEdges,
      maxLeftKey,
      minRightKey,
    };
  }

  /**
   * Returns entries in ascending BST key order.
   * @param {TreapNode | null} [node=this.root]
   * @param {Array<{key: number, priority: number, size: number, label: string | null}>} [out=[]]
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
   * Rebuilds the treap under a new heap discipline (`'max'` or `'min'`).
   * @param {'max' | 'min'} mode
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

  /** Removes all nodes from the treap. */
  clear() {
    this.root = null;
  }

  /**
   * Verifies no cycles, finite numeric fields, strict BST order, heap order, and subtree sizes.
   * @param {TreapNode | null} [node=this.root]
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

      if (typeof curr.key !== 'number' || !Number.isFinite(curr.key)) {
        errors.push(`Invalid key value: ${String(curr.key)}`);
      }
      if (typeof curr.priority !== 'number' || !Number.isFinite(curr.priority)) {
        errors.push(`Invalid priority at key ${curr.key}: ${String(curr.priority)}`);
      }

      if (minKey !== null && curr.key <= minKey) {
        errors.push(`BST violation: key ${curr.key} must be > ${minKey}`);
      }
      if (maxKey !== null && curr.key >= maxKey) {
        errors.push(`BST violation: key ${curr.key} must be < ${maxKey}`);
      }

      if (curr.left) {
        const leftOk = this.heapMode === 'max'
          ? curr.left.priority <= curr.priority
          : curr.left.priority >= curr.priority;
        if (!leftOk) {
          errors.push(`Heap violation (${this.heapMode}): left ${curr.left.key} (p=${curr.left.priority}) vs parent ${curr.key} (p=${curr.priority})`);
        }
      }
      if (curr.right) {
        const rightOk = this.heapMode === 'max'
          ? curr.right.priority <= curr.priority
          : curr.right.priority >= curr.priority;
        if (!rightOk) {
          errors.push(`Heap violation (${this.heapMode}): right ${curr.right.key} (p=${curr.right.priority}) vs parent ${curr.key} (p=${curr.priority})`);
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

  /**
   * Returns summary metrics for display or diagnostics.
   * @param {TreapNode | null} [node=this.root]
   */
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

function initPodcastTreapApp() {
  const NODE_W = 128;
  const NODE_H = 60;
  const STEP_X = 148;
  const STEP_Y = 98;
  const PAD_X = 52;
  const PAD_Y = 44;

  const treap = new PodcastAudioStreamTreap({ heapMode: 'max' });
  let splitState = null; // { threshold, leftRoot, rightRoot }
  let highlightThreshold = null;
  let activeKthKey = null;
  let randomLabelIdx = 0;
  const logs = [];

  const $ = (id) => document.getElementById(id);

  const formatNum = (val) => {
    if (val === null || val === undefined) return '—';
    return Number.isInteger(val) ? String(val) : Number(val.toFixed(3)).toString();
  };

  const rollUiPriority = () => Math.floor(Math.random() * MAX_UI_RANDOM_PRIORITY) + 1;

  const parseFiniteInput = (el, fieldName) => {
    if (!el || el.value.trim() === '') {
      throw new RangeError(`Enter a valid numeric value for ${fieldName}.`);
    }
    const parsed = Number(el.value);
    if (!Number.isFinite(parsed)) {
      throw new RangeError(`${fieldName} must be a finite number.`);
    }
    return parsed === 0 ? 0 : parsed;
  };

  const setStatus = (message, tone = 'info') => {
    const banner = $('status-banner');
    if (!banner) return;
    banner.textContent = message;
    banner.dataset.tone = tone;
  };

  const pushLog = (op, detail, tone = 'info') => {
    const time = new Date().toLocaleTimeString([], { hour12: false });
    logs.unshift({ op, detail, tone, time });
    if (logs.length > MAX_LOG_ENTRIES) logs.pop();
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

  const ensureMerged = (silent = false) => {
    if (!splitState) return;
    treap.root = treap.merge(splitState.leftRoot, splitState.rightRoot);
    splitState = null;
    if (!silent) {
      pushLog('merge', 'Auto-merged split partitions before mutation', 'info');
    }
  };

  const seedMarkers = () => {
    splitState = null;
    highlightThreshold = 680;
    activeKthKey = null;
    treap.clear();
    for (const marker of DEMO_MARKERS) {
      treap.insert(marker.key, marker.priority, marker.label);
    }
    if ($('split-threshold')) $('split-threshold').value = '680';
    if ($('kth-result')) $('kth-result').textContent = 'Select rank k (1..n) to query order statistic';
    pushLog('seed', `Loaded ${DEMO_MARKERS.length} episode cue markers (Ep #142)`, 'ok');
    setStatus('Seeded 8 episode timestamps. Try Insert, k-th Lookup, Highlight, or Split at 680s (11:20).', 'ok');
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
      col += 1;
      const entry = { node: curr, x, y, depth };
      nodes.push(entry);
      const rightPos = visit(curr.right, depth + 1);
      if (leftPos) edges.push({ from: entry, to: leftPos });
      if (rightPos) edges.push({ from: entry, to: rightPos });
      return entry;
    };

    visit(root, 0);
    const width = Math.max(340, PAD_X * 2 + Math.max(0, col - 1) * STEP_X + NODE_W);
    const height = Math.max(196, PAD_Y * 2 + maxDepth * STEP_Y + NODE_H + 26);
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
      empty.textContent = 'Empty treap partition (null)';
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
    svg.setAttribute('aria-hidden', 'true');

    for (const edge of layout.edges) {
      const path = document.createElementNS(SVG_NS, 'path');
      const midY = (edge.from.y + edge.to.y) / 2;
      const d = `M ${edge.from.x} ${edge.from.y + NODE_H / 2 - 2} C ${edge.from.x} ${midY}, ${edge.to.x} ${midY}, ${edge.to.x} ${edge.to.y - NODE_H / 2 + 2}`;
      path.setAttribute('d', d);
      const isCut = threshold !== null
        && sideRole === 'unified'
        && (edge.from.node.key <= threshold) !== (edge.to.node.key <= threshold);
      path.setAttribute('class', isCut ? 'treap-edge is-cut-edge' : 'treap-edge');
      svg.appendChild(path);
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
        divider.setAttribute('y1', '8');
        divider.setAttribute('x2', String(boundaryX));
        divider.setAttribute('y2', String(layout.height - 8));
        divider.setAttribute('class', 'split-boundary-line');
        svg.appendChild(divider);

        const tag = document.createElement('div');
        tag.className = 'split-boundary-tag';
        const tagX = Math.max(66, Math.min(layout.width - 66, boundaryX));
        tag.style.left = `${tagX}px`;
        tag.textContent = `split ≤ ${formatNum(threshold)}s`;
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
        `Cue key ${formatNum(node.key)} seconds (${formatTimestamp(node.key)}), priority ${formatNum(node.priority)}, subtree size ${node.size}${node.label ? `, chapter ${node.label}` : ''}`
      );

      if (depth === 0) {
        const rootTag = document.createElement('span');
        rootTag.className = 'node-root-tag';
        rootTag.textContent = 'ROOT';
        btn.appendChild(rootTag);
      }

      if (node.label) {
        const cueTag = document.createElement('span');
        cueTag.className = 'node-cue-tag';
        cueTag.textContent = node.label;
        btn.appendChild(cueTag);
      }

      const dual = document.createElement('div');
      dual.className = 'node-dual-badge';

      const keyBadge = document.createElement('span');
      keyBadge.className = 'badge-key';
      keyBadge.title = `BST Key: ${formatNum(node.key)}s (${formatTimestamp(node.key)})`;
      keyBadge.textContent = `${formatNum(node.key)}s`;

      const prioBadge = document.createElement('span');
      prioBadge.className = 'badge-priority';
      prioBadge.title = `Heap Priority (${treap.heapMode}-heap)`;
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
          `Selected ${node.label ? `"${node.label}" ` : ''}key=${formatNum(node.key)}s (${formatTimestamp(node.key)}), priority=${formatNum(node.priority)}, subtree=${node.size}${rank ? `, rank=${rank}` : ''}.`,
          'info'
        );
      });

      canvas.appendChild(btn);
    }

    scroll.appendChild(canvas);
    pane.appendChild(scroll);
    return pane;
  };

  const makeStripChip = (node, side) => {
    const item = document.createElement('div');
    const cls = ['strip-chip'];
    if (side === 'left') cls.push('is-split-left');
    if (side === 'right') cls.push('is-split-right');
    if (activeKthKey === node.key) cls.push('is-kth-hit');
    item.className = cls.join(' ');

    const keyEl = document.createElement('span');
    keyEl.className = 'strip-key';
    keyEl.textContent = `${formatNum(node.key)}s`;
    const prioEl = document.createElement('span');
    prioEl.className = 'strip-prio';
    prioEl.textContent = `P${formatNum(node.priority)}`;
    const sizeEl = document.createElement('span');
    sizeEl.className = 'strip-sz';
    sizeEl.textContent = `sz:${node.size}`;
    item.append(keyEl, prioEl, sizeEl);
    return item;
  };

  const renderInOrderStrip = () => {
    const strip = $('inorder-strip');
    if (!strip) return;

    const items = [];
    if (splitState) {
      const leftList = treap.inOrder(splitState.leftRoot);
      const rightList = treap.inOrder(splitState.rightRoot);
      for (const n of leftList) items.push(makeStripChip(n, 'left'));
      const divider = document.createElement('div');
      divider.className = 'strip-divider';
      divider.textContent = `| ${formatNum(splitState.threshold)}s |`;
      items.push(divider);
      for (const n of rightList) items.push(makeStripChip(n, 'right'));
    } else {
      const list = treap.inOrder();
      if (list.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'strip-empty';
        empty.textContent = 'No episode cue markers indexed yet.';
        strip.replaceChildren(empty);
        return;
      }

      let dividerPlaced = false;
      for (const n of list) {
        if (highlightThreshold !== null && !dividerPlaced && n.key > highlightThreshold) {
          const divider = document.createElement('div');
          divider.className = 'strip-divider';
          divider.textContent = `| ${formatNum(highlightThreshold)}s |`;
          items.push(divider);
          dividerPlaced = true;
        }
        const side = highlightThreshold === null
          ? 'none'
          : (n.key <= highlightThreshold ? 'left' : 'right');
        items.push(makeStripChip(n, side));
      }
      if (highlightThreshold !== null && !dividerPlaced) {
        const divider = document.createElement('div');
        divider.className = 'strip-divider';
        divider.textContent = `| ${formatNum(highlightThreshold)}s |`;
        items.push(divider);
      }
    }

    strip.replaceChildren(...items);
  };

  const render = () => {
    const wrapper = $('viz-wrapper');
    const invariantPill = $('invariant-pill');
    const mergeBtn = $('btn-merge');
    if (!wrapper) return;

    const heapLabel = treap.heapMode === 'max' ? 'Max-Heap' : 'Min-Heap';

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
          ? `Split Valid · BST + ${heapLabel}`
          : 'Invariant Error';
        invariantPill.dataset.state = allValid ? 'valid' : 'invalid';
      }
      if (mergeBtn) mergeBtn.disabled = false;

      wrapper.replaceChildren(
        createTreePane(splitState.leftRoot, {
          title: `Left Partition (key ≤ ${formatNum(splitState.threshold)}s)`,
          subtitle: `${leftCheck.nodeCount} nodes · h=${leftCheck.height}`,
          threshold: splitState.threshold,
          sideRole: 'left',
        }),
        createTreePane(splitState.rightRoot, {
          title: `Right Partition (key > ${formatNum(splitState.threshold)}s)`,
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
          ? `BST + ${heapLabel} Valid`
          : 'Invariant Error';
        invariantPill.dataset.state = check.valid ? 'valid' : 'invalid';
      }
      if (mergeBtn) mergeBtn.disabled = true;

      const subtitle = highlightThreshold !== null
        ? (() => {
            const info = treap.inspectSplit(highlightThreshold);
            return `${check.nodeCount} nodes · h=${check.height} · ${info.cutEdges} cut edge${info.cutEdges === 1 ? '' : 's'}`;
          })()
        : `${check.nodeCount} nodes · h=${check.height}`;

      wrapper.replaceChildren(
        createTreePane(treap.root, {
          title: `Episode Cue Treap (${heapLabel})`,
          subtitle,
          threshold: highlightThreshold,
          sideRole: 'unified',
        })
      );
    }

    renderInOrderStrip();
  };

  const handleInsert = () => {
    try {
      const key = parseFiniteInput($('insert-key'), 'Timestamp Key');
      const prioEl = $('insert-priority');
      const priority = prioEl && prioEl.value.trim() !== ''
        ? parseFiniteInput(prioEl, 'Priority')
        : rollUiPriority();
      const labelEl = $('insert-label');
      const rawLabel = labelEl ? labelEl.value.trim() : '';
      const labelArg = rawLabel === '' ? undefined : rawLabel;

      ensureMerged();
      const result = treap.insert(key, priority, labelArg);
      activeKthKey = result.key;
      const action = result.updated ? 'update' : 'insert';
      const msg = `${result.updated ? 'Updated' : 'Inserted'} ${formatNum(result.key)}s (${formatTimestamp(result.key)}) · P${formatNum(result.priority)}${result.label ? ` · "${result.label}"` : ''}`;
      pushLog(action, msg, 'ok');
      setStatus(msg, 'ok');
      render();
    } catch (err) {
      pushLog('error', err.message, 'error');
      setStatus(err.message, 'error');
    }
  };

  const handleErase = () => {
    try {
      const key = parseFiniteInput($('erase-key'), 'Erase Key');
      ensureMerged();
      const removed = treap.erase(key);
      if (activeKthKey === key) activeKthKey = null;
      if (removed) {
        const msg = `Erased cue marker ${formatNum(key)}s (${formatTimestamp(key)}). Size is now ${treap.size}.`;
        pushLog('erase', msg, 'ok');
        setStatus(msg, 'ok');
      } else {
        const msg = `Key ${formatNum(key)}s was not found in the treap.`;
        pushLog('erase', msg, 'warn');
        setStatus(msg, 'warn');
      }
      render();
    } catch (err) {
      pushLog('error', err.message, 'error');
      setStatus(err.message, 'error');
    }
  };

  const handleKth = () => {
    if (splitState) {
      const msg = 'Merge split partitions first to run a global k-th order lookup.';
      if ($('kth-result')) $('kth-result').textContent = msg;
      pushLog('kth', msg, 'warn');
      setStatus(msg, 'warn');
      return;
    }
    try {
      const k = parseFiniteInput($('kth-input'), 'Rank k');
      if (!Number.isInteger(k) || k < 1 || k > treap.size) {
        activeKthKey = null;
        const msg = treap.size === 0
          ? 'Treap is empty — insert cue markers first.'
          : `Rank k must be an integer between 1 and ${treap.size}.`;
        if ($('kth-result')) $('kth-result').textContent = msg;
        pushLog('kth', msg, 'warn');
        setStatus(msg, 'warn');
        render();
        return;
      }

      const match = treap.kthNode(k);
      activeKthKey = match ? match.key : null;
      const msg = `k=${k} → ${formatNum(match.key)}s (${formatTimestamp(match.key)}) · P${formatNum(match.priority)} · sz:${match.size}${match.label ? ` · "${match.label}"` : ''}`;
      if ($('kth-result')) $('kth-result').textContent = msg;
      pushLog('kth', msg, 'ok');
      setStatus(msg, 'ok');
      render();
    } catch (err) {
      pushLog('error', err.message, 'error');
      setStatus(err.message, 'error');
    }
  };

  const handlePreviewSplit = () => {
    try {
      const threshold = parseFiniteInput($('split-threshold'), 'Split Threshold');
      if (splitState) {
        ensureMerged(true);
      }
      highlightThreshold = threshold;
      const info = treap.inspectSplit(threshold);
      const msg = `Highlighting split ≤ ${formatNum(threshold)}s (${formatTimestamp(threshold)}): L=${info.leftCount}, R=${info.rightCount}, cut edges=${info.cutEdges}.`;
      pushLog('preview', msg, 'info');
      setStatus(msg, 'info');
      render();
    } catch (err) {
      pushLog('error', err.message, 'error');
      setStatus(err.message, 'error');
    }
  };

  const handleSplit = () => {
    try {
      const threshold = parseFiniteInput($('split-threshold'), 'Split Threshold');
      if (splitState) ensureMerged(true);
      const [leftRoot, rightRoot] = treap.split(threshold);
      treap.root = null;
      splitState = { threshold, leftRoot, rightRoot };
      highlightThreshold = threshold;
      const leftCount = treap.verifyInvariants(leftRoot).nodeCount;
      const rightCount = treap.verifyInvariants(rightRoot).nodeCount;
      const msg = `Split at ${formatNum(threshold)}s (${formatTimestamp(threshold)}): Left=${leftCount} nodes, Right=${rightCount} nodes.`;
      pushLog('split', msg, 'ok');
      setStatus(msg, 'ok');
      render();
    } catch (err) {
      pushLog('error', err.message, 'error');
      setStatus(err.message, 'error');
    }
  };

  const handleMerge = () => {
    if (!splitState) {
      setStatus('Tree is already unified — split it first to test merge.', 'info');
      return;
    }
    const t = splitState.threshold;
    treap.root = treap.merge(splitState.leftRoot, splitState.rightRoot);
    splitState = null;
    const msg = `Merged partitions from split T=${formatNum(t)}s back into unified treap (${treap.size} nodes).`;
    pushLog('merge', msg, 'ok');
    setStatus(msg, 'ok');
    render();
  };

  const handleResetView = () => {
    if (splitState) {
      treap.root = treap.merge(splitState.leftRoot, splitState.rightRoot);
      splitState = null;
    }
    highlightThreshold = null;
    activeKthKey = null;
    const msg = 'Cleared split highlight and k-th selection.';
    pushLog('reset', msg, 'info');
    setStatus(msg, 'info');
    render();
  };

  const handleHeapMode = () => {
    const select = $('heap-mode-select');
    if (!select) return;
    ensureMerged();
    treap.setHeapMode(select.value);
    const label = select.value === 'max' ? 'Max-Heap' : 'Min-Heap';
    const msg = `Rebuilt treap in ${label} priority order (${treap.size} nodes).`;
    pushLog('mode', msg, 'ok');
    setStatus(msg, 'ok');
    render();
  };

  const handleRandomBatch = () => {
    ensureMerged();
    const existing = new Set(treap.inOrder().map((n) => n.key));
    const added = [];
    for (let i = 0; i < 5; i += 1) {
      let candidate = 15 + Math.floor(Math.random() * (MAX_EPISODE_SEC - 30));
      let guard = 0;
      while (existing.has(candidate) && guard < 40) {
        candidate = 15 + Math.floor(Math.random() * (MAX_EPISODE_SEC - 30));
        guard += 1;
      }
      existing.add(candidate);
      const prio = rollUiPriority();
      const label = EXTRA_MARKER_LABELS[randomLabelIdx % EXTRA_MARKER_LABELS.length];
      randomLabelIdx += 1;
      treap.insert(candidate, prio, label);
      added.push(`${candidate}s`);
    }
    const msg = `Inserted 5 random episode markers: ${added.join(', ')}.`;
    pushLog('batch', msg, 'ok');
    setStatus(msg, 'ok');
    render();
  };

  const handleClear = () => {
    splitState = null;
    highlightThreshold = null;
    activeKthKey = null;
    treap.clear();
    if ($('kth-result')) $('kth-result').textContent = 'Treap cleared — insert markers to query';
    pushLog('clear', 'Cleared all cue markers from the index', 'warn');
    setStatus('Treap cleared. Insert new keys or seed Episode #142 markers.', 'warn');
    render();
  };

  const bindEnter = (inputId, handler) => {
    $(inputId)?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        handler();
      }
    });
  };

  $('btn-insert')?.addEventListener('click', handleInsert);
  $('btn-roll-priority')?.addEventListener('click', () => {
    if ($('insert-priority')) $('insert-priority').value = String(rollUiPriority());
  });
  $('btn-erase')?.addEventListener('click', handleErase);
  $('btn-kth')?.addEventListener('click', handleKth);
  $('btn-preview-split')?.addEventListener('click', handlePreviewSplit);
  $('btn-split')?.addEventListener('click', handleSplit);
  $('btn-merge')?.addEventListener('click', handleMerge);
  $('btn-clear-split')?.addEventListener('click', handleResetView);
  $('heap-mode-select')?.addEventListener('change', handleHeapMode);
  $('btn-seed')?.addEventListener('click', () => {
    seedMarkers();
    render();
  });
  $('btn-random-batch')?.addEventListener('click', handleRandomBatch);
  $('btn-clear')?.addEventListener('click', handleClear);

  bindEnter('insert-key', handleInsert);
  bindEnter('insert-priority', handleInsert);
  bindEnter('insert-label', handleInsert);
  bindEnter('erase-key', handleErase);
  bindEnter('kth-input', handleKth);
  bindEnter('split-threshold', handlePreviewSplit);

  seedMarkers();
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPodcastTreapApp, { once: true });
  } else {
    initPodcastTreapApp();
  }
}
