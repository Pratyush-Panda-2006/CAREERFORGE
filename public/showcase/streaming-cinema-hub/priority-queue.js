/**
 * Streaming Cinema Hub (CINE-STREAM)
 * Binary Heap Priority Event Queue & Token-Bucket Backpressure Dispatcher
 * Issue #4210 - NSoC '26 Level 3 Core Engine
 */

export const MAX_PRIORITY_RANKS = Object.freeze({
  urgent: 4,
  high: 3,
  normal: 2,
  low: 1
});

export const MIN_PRIORITY_RANKS = Object.freeze({
  urgent: 1,
  high: 2,
  normal: 3,
  low: 4
});

export const MAX_RANK_LABELS = Object.freeze({
  4: 'Urgent',
  3: 'High',
  2: 'Normal',
  1: 'Low'
});

export const MIN_RANK_LABELS = Object.freeze({
  1: 'Urgent',
  2: 'High',
  3: 'Normal',
  4: 'Low'
});

/**
 * In-memory binary heap (min-heap / max-heap) priority queue with strict FIFO
 * tie-breaking, token-bucket dispatch pacing, and backpressure queue metrics.
 */
export class StreamingCinemaHubPriorityQueue {
  #heap = [];
  #seq = 0;
  #listeners = new Set();
  #history = [];
  #timer = null;
  #running = false;
  #inFlight = false;
  #dispatchEpoch = 0;
  #handler = null;
  #rateLimitMs = 250;
  #tokens = 1;
  #lastRefillAt = 0;
  #enqueuedCount = 0;
  #dispatchedCount = 0;
  #droppedCount = 0;
  #peakDepth = 0;
  #totalWaitMs = 0;
  #lastWaitMs = 0;

  /**
   * @param {Object} [options]
   * @param {'max'|'min'} [options.mode='max'] - Heap ordering mode ('max' or 'min').
   * @param {number} [options.maxCapacity=Infinity] - Maximum queue depth before backpressure drops new events.
   * @param {number} [options.highWaterRatio=0.75] - Utilization threshold in (0, 1] for elevated backpressure.
   * @param {number} [options.bucketCapacity=1] - Token bucket burst capacity (>= 1).
   * @param {number} [options.maxHistory=50] - Maximum processed event entries retained in feed history.
   * @param {() => number} [options.now] - Clock provider returning milliseconds.
   */
  constructor(options = {}) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('options must be an object.');
    }

    const mode = options.mode ?? 'max';
    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError('Heap mode must be "max" or "min".');
    }

    const maxCapacity = options.maxCapacity ?? Infinity;
    if (maxCapacity !== Infinity && (!Number.isInteger(maxCapacity) || maxCapacity < 1)) {
      throw new RangeError('maxCapacity must be a positive integer or Infinity.');
    }

    const highWaterRatio = options.highWaterRatio ?? 0.75;
    if (!Number.isFinite(highWaterRatio) || highWaterRatio <= 0 || highWaterRatio > 1) {
      throw new RangeError('highWaterRatio must be a finite number in (0, 1].');
    }

    const bucketCapacity = options.bucketCapacity ?? 1;
    if (!Number.isFinite(bucketCapacity) || bucketCapacity < 1) {
      throw new RangeError('bucketCapacity must be a finite number >= 1.');
    }

    const maxHistory = options.maxHistory ?? 50;
    if (!Number.isInteger(maxHistory) || maxHistory < 1) {
      throw new RangeError('maxHistory must be a positive integer.');
    }

    const now = options.now ?? (() => Date.now());
    if (typeof now !== 'function') {
      throw new TypeError('now option must be a function.');
    }

    this.mode = mode;
    this.maxCapacity = maxCapacity;
    this.highWaterRatio = highWaterRatio;
    this.bucketCapacity = bucketCapacity;
    this.maxHistory = maxHistory;
    this._now = now;
    this.#tokens = bucketCapacity;
    this.#lastRefillAt = this._now();
  }

  /**
   * Resolves a numeric priority or semantic rank name ('urgent' | 'high' | 'normal' | 'low').
   * @param {number|string} [priority='normal']
   * @param {'max'|'min'} [mode='max']
   * @returns {{ value: number, label: string }}
   */
  static resolvePriority(priority = 'normal', mode = 'max') {
    const rankMap = mode === 'min' ? MIN_PRIORITY_RANKS : MAX_PRIORITY_RANKS;
    const labelMap = mode === 'min' ? MIN_RANK_LABELS : MAX_RANK_LABELS;

    if (typeof priority === 'number') {
      if (!Number.isFinite(priority)) {
        throw new TypeError('Numeric priority must be finite.');
      }
      return {
        value: priority,
        label: labelMap[priority] || `P${priority}`
      };
    }

    if (typeof priority === 'string') {
      const normalized = priority.trim().toLowerCase();
      if (normalized in rankMap) {
        const value = rankMap[normalized];
        return {
          value,
          label: labelMap[value]
        };
      }
      const parsed = Number(normalized);
      if (normalized !== '' && Number.isFinite(parsed)) {
        return {
          value: parsed,
          label: labelMap[parsed] || `P${parsed}`
        };
      }
    }

    throw new TypeError(`Unsupported priority rank: ${String(priority)}`);
  }

  /**
   * Current number of items queued in the binary heap.
   * @returns {number}
   */
  get size() {
    return this.#heap.length;
  }

  /**
   * Returns true when no items are queued.
   * @returns {boolean}
   */
  isEmpty() {
    return this.#heap.length === 0;
  }

  /**
   * Returns true while the asynchronous dispatcher loop is active.
   * @returns {boolean}
   */
  isRunning() {
    return this.#running;
  }

  /**
   * Switches between 'max' and 'min' binary heap ordering and re-heapifies in O(n).
   * @param {'max'|'min'} mode
   * @param {boolean} [remapSemanticRanks=false] - Remap standard 1..4 ranks so Urgent stays highest priority
   * @returns {'max'|'min'}
   */
  setMode(mode, remapSemanticRanks = false) {
    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError('Heap mode must be "max" or "min".');
    }
    if (this.mode === mode) {
      return this.mode;
    }
    this.mode = mode;
    if (remapSemanticRanks) {
      const rankMap = mode === 'min' ? MIN_PRIORITY_RANKS : MAX_PRIORITY_RANKS;
      for (const node of this.#heap) {
        const key = String(node.priorityLabel || '').toLowerCase();
        if (key in rankMap) {
          node.priority = rankMap[key];
        }
      }
    }
    this.#heapify();
    this.#emit();
    return this.mode;
  }

  /**
   * Enqueues an item with a priority rank or numeric score.
   * Rejects and increments droppedCount when queue reaches maxCapacity.
   * @param {*} item
   * @param {number|string} [priority='normal']
   * @returns {object|null} Enqueued entry copy or null if dropped by backpressure
   */
  enqueue(item, priority = 'normal') {
    const { value, label } = StreamingCinemaHubPriorityQueue.resolvePriority(priority, this.mode);

    if (this.#heap.length >= this.maxCapacity) {
      this.#droppedCount += 1;
      this.#emit();
      return null;
    }

    const entry = {
      id: `cine-evt-${this.#seq + 1}`,
      item,
      priority: value,
      priorityLabel: label,
      seq: this.#seq++,
      enqueuedAt: this._now()
    };

    this.#heap.push(entry);
    this.#bubbleUp(this.#heap.length - 1);
    this.#enqueuedCount += 1;
    if (this.#heap.length > this.#peakDepth) {
      this.#peakDepth = this.#heap.length;
    }

    this.#emit();

    if (this.#running && !this.#inFlight && this.#heap.length === 1) {
      this.#rescheduleNextTick(this.#msUntilNextToken(this._now()));
    }

    return { ...entry };
  }

  /**
   * Returns the highest-priority entry without removing it, or null if empty.
   * @returns {object|null}
   */
  peek() {
    if (this.#heap.length === 0) {
      return null;
    }
    return { ...this.#heap[0] };
  }

  /**
   * Removes and returns the highest-priority entry (FIFO for equal priorities), or null if empty.
   * @returns {object|null}
   */
  dequeue() {
    if (this.#heap.length === 0) {
      return null;
    }

    const root = this.#heap[0];
    const last = this.#heap.pop();
    if (this.#heap.length > 0 && last) {
      this.#heap[0] = last;
      this.#sinkDown(0);
    }

    const dispatchedAt = this._now();
    const waitMs = Math.max(0, dispatchedAt - root.enqueuedAt);
    this.#dispatchedCount += 1;
    this.#totalWaitMs += waitMs;
    this.#lastWaitMs = waitMs;

    const result = {
      ...root,
      dispatchedAt,
      waitMs
    };

    this.#emit();
    return result;
  }

  /**
   * Records an external or manual dispatch entry into the processed feed history.
   * @param {object} entry
   * @param {'dispatched'|'error'} [status='dispatched']
   * @param {string} [errorMessage]
   */
  recordDispatch(entry, status = 'dispatched', errorMessage = undefined) {
    if (!entry) return;
    const record = errorMessage
      ? { ...entry, status, error: errorMessage }
      : { ...entry, status };
    this.#recordHistory(record);
    this.#emit();
  }

  /**
   * Starts the asynchronous token-bucket rate-controlled event dispatcher.
   * @param {number} [rateLimitMs=250] - Milliseconds per token refill
   * @param {(entry: object) => any} handler - Callback invoked for each dispatched entry
   * @returns {{ stop: () => void, isRunning: () => boolean, setRateLimit: (ms: number) => void }}
   */
  startDispatcher(rateLimitMs = 250, handler) {
    if (!Number.isFinite(rateLimitMs) || rateLimitMs < 0) {
      throw new RangeError('rateLimitMs must be a finite number >= 0.');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('handler must be a function.');
    }

    this.stopDispatcher();
    this.#dispatchEpoch += 1;
    this.#rateLimitMs = rateLimitMs;
    this.#handler = handler;
    this.#running = true;
    this.#tokens = Math.min(this.bucketCapacity, Math.max(1, this.#tokens));
    this.#lastRefillAt = this._now();

    this.#scheduleNextTick(0);
    this.#emit();

    return {
      stop: () => this.stopDispatcher(),
      isRunning: () => this.isRunning(),
      setRateLimit: (ms) => this.setRateLimit(ms)
    };
  }

  /**
   * Updates the token-bucket refill interval dynamically while preserving tokens.
   * @param {number} rateLimitMs
   */
  setRateLimit(rateLimitMs) {
    if (!Number.isFinite(rateLimitMs) || rateLimitMs < 0) {
      throw new RangeError('rateLimitMs must be a finite number >= 0.');
    }

    this.#refillTokens(this._now());
    this.#rateLimitMs = rateLimitMs;

    if (this.#running && !this.#inFlight) {
      const delayMs = this.isEmpty()
        ? this.#idlePollDelayMs()
        : this.#msUntilNextToken(this._now());
      this.#rescheduleNextTick(delayMs);
    }

    this.#emit();
  }

  /**
   * Stops the active dispatcher loop cleanly.
   */
  stopDispatcher() {
    this.#running = false;
    this.#dispatchEpoch += 1;
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    this.#emit();
  }

  /**
   * Clears all queued items in the heap while preserving cumulative counters.
   */
  clear() {
    this.#heap = [];
    this.#emit();
  }

  /**
   * Returns a shallow copy of the raw internal binary heap array (root at index 0).
   * @returns {object[]}
   */
  getHeapSnapshot() {
    return this.#heap.map((entry) => ({ ...entry }));
  }

  /**
   * Returns a priority-ordered copy of currently queued items without mutating the heap.
   * @returns {object[]}
   */
  getSortedSnapshot() {
    return [...this.#heap]
      .sort((a, b) => this.#compare(a, b))
      .map((entry) => ({ ...entry }));
  }

  /**
   * Returns recent processed event history entries (newest first).
   * @returns {object[]}
   */
  getHistory() {
    return this.#history.map((entry) => ({ ...entry }));
  }

  /**
   * Returns live queue depth, token-bucket state, and backpressure metrics.
   * @returns {object}
   */
  getMetrics() {
    const size = this.#heap.length;
    const isBounded = Number.isFinite(this.maxCapacity);
    const utilization = isBounded ? size / this.maxCapacity : 0;

    let backpressureLevel = 'nominal';
    if (isBounded) {
      if (utilization >= 1) {
        backpressureLevel = 'saturated';
      } else if (utilization >= this.highWaterRatio) {
        backpressureLevel = 'elevated';
      } else if (utilization >= 0.4) {
        backpressureLevel = 'moderate';
      }
    }

    this.#refillTokens(this._now());

    const priorityBreakdown = { urgent: 0, high: 0, normal: 0, low: 0 };
    for (const node of this.#heap) {
      const key = String(node.priorityLabel || '').toLowerCase();
      if (key in priorityBreakdown) {
        priorityBreakdown[key] += 1;
      }
    }

    return {
      mode: this.mode,
      size,
      maxCapacity: this.maxCapacity,
      utilization,
      utilizationPct: Math.min(100, Math.round(utilization * 100)),
      backpressureLevel,
      backpressureActive: backpressureLevel === 'elevated' || backpressureLevel === 'saturated',
      enqueuedCount: this.#enqueuedCount,
      dispatchedCount: this.#dispatchedCount,
      droppedCount: this.#droppedCount,
      peakDepth: this.#peakDepth,
      tokens: Number(this.#tokens.toFixed(2)),
      bucketCapacity: this.bucketCapacity,
      rateLimitMs: this.#rateLimitMs,
      running: this.#running,
      avgWaitMs: this.#dispatchedCount > 0 ? Math.round(this.#totalWaitMs / this.#dispatchedCount) : 0,
      lastWaitMs: this.#lastWaitMs,
      priorityBreakdown
    };
  }

  /**
   * Subscribes a listener to queue state snapshots.
   * @param {(snapshot: { metrics: object, heap: object[], queued: object[], history: object[] }) => void} listener
   * @returns {() => void} Unsubscribe callback
   */
  subscribe(listener) {
    if (typeof listener !== 'function') {
      return () => {};
    }
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  // --- Internal Binary Heap & Token-Bucket Mechanics ---

  #compare(a, b) {
    if (a.priority !== b.priority) {
      if (this.mode === 'max') {
        return a.priority > b.priority ? -1 : 1;
      }
      return a.priority < b.priority ? -1 : 1;
    }
    if (a.seq === b.seq) return 0;
    return a.seq < b.seq ? -1 : 1;
  }

  #hasHigherPriority(a, b) {
    return this.#compare(a, b) < 0;
  }

  #swap(i, j) {
    const tmp = this.#heap[i];
    this.#heap[i] = this.#heap[j];
    this.#heap[j] = tmp;
  }

  #bubbleUp(index) {
    let idx = index;
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      if (this.#hasHigherPriority(this.#heap[idx], this.#heap[parentIdx])) {
        this.#swap(idx, parentIdx);
        idx = parentIdx;
      } else {
        break;
      }
    }
  }

  #sinkDown(index) {
    let idx = index;
    const len = this.#heap.length;

    while (true) {
      const leftIdx = 2 * idx + 1;
      const rightIdx = 2 * idx + 2;
      let bestIdx = idx;

      if (leftIdx < len && this.#hasHigherPriority(this.#heap[leftIdx], this.#heap[bestIdx])) {
        bestIdx = leftIdx;
      }
      if (rightIdx < len && this.#hasHigherPriority(this.#heap[rightIdx], this.#heap[bestIdx])) {
        bestIdx = rightIdx;
      }

      if (bestIdx === idx) {
        break;
      }

      this.#swap(idx, bestIdx);
      idx = bestIdx;
    }
  }

  #heapify() {
    for (let i = Math.floor(this.#heap.length / 2) - 1; i >= 0; i -= 1) {
      this.#sinkDown(i);
    }
  }

  #refillTokens(nowMs) {
    if (this.#rateLimitMs <= 0) {
      this.#tokens = this.bucketCapacity;
      this.#lastRefillAt = nowMs;
      return;
    }

    const elapsed = Math.max(0, nowMs - this.#lastRefillAt);
    if (elapsed > 0) {
      const added = elapsed / this.#rateLimitMs;
      this.#tokens = Math.min(this.bucketCapacity, this.#tokens + added);
      this.#lastRefillAt = nowMs;
    }
  }

  #msUntilNextToken(nowMs) {
    if (this.#rateLimitMs <= 0) {
      return 0;
    }
    this.#refillTokens(nowMs);
    if (this.#tokens >= 1) {
      return 0;
    }
    return Math.max(1, Math.ceil((1 - this.#tokens) * this.#rateLimitMs));
  }

  #idlePollDelayMs() {
    return this.#rateLimitMs === 0 ? 10 : Math.max(20, Math.min(this.#rateLimitMs, 100));
  }

  #rescheduleNextTick(delayMs) {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    this.#scheduleNextTick(delayMs);
  }

  #scheduleNextTick(delayMs) {
    if (!this.#running || this.#timer !== null) {
      return;
    }
    const epoch = this.#dispatchEpoch;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.#drainStep(epoch);
    }, delayMs);
  }

  async #drainStep(epoch) {
    if (!this.#running || this.#inFlight || epoch !== this.#dispatchEpoch) {
      return;
    }

    if (this.isEmpty()) {
      this.#refillTokens(this._now());
      this.#scheduleNextTick(this.#idlePollDelayMs());
      return;
    }

    const waitForToken = this.#msUntilNextToken(this._now());
    if (waitForToken > 0) {
      this.#scheduleNextTick(waitForToken);
      return;
    }

    this.#tokens = Math.max(0, this.#tokens - 1);
    const entry = this.dequeue();
    if (!entry) {
      this.#scheduleNextTick(this.#idlePollDelayMs());
      return;
    }

    this.#inFlight = true;
    try {
      await this.#handler(entry);
      this.#recordHistory({ ...entry, status: 'dispatched' });
    } catch (error) {
      this.#recordHistory({
        ...entry,
        status: 'error',
        error: error instanceof Error ? error.message : String(error)
      });
    } finally {
      this.#inFlight = false;
      this.#emit();
      if (this.#running && epoch === this.#dispatchEpoch) {
        const nextDelay = this.isEmpty()
          ? this.#idlePollDelayMs()
          : this.#msUntilNextToken(this._now());
        this.#scheduleNextTick(nextDelay);
      }
    }
  }

  #recordHistory(record) {
    this.#history.unshift(record);
    if (this.#history.length > this.maxHistory) {
      this.#history.length = this.maxHistory;
    }
  }

  #emit() {
    if (this.#listeners.size === 0) {
      return;
    }
    const snapshot = {
      metrics: this.getMetrics(),
      heap: this.getHeapSnapshot(),
      queued: this.getSortedSnapshot(),
      history: this.getHistory()
    };
    for (const listener of this.#listeners) {
      try {
        listener(snapshot);
      } catch (err) {
        console.error('StreamingCinemaHubPriorityQueue listener error:', err);
      }
    }
  }
}

// Browser DOM controller (no-op in Node/test environments)
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.StreamingCinemaHubPriorityQueue = StreamingCinemaHubPriorityQueue;

  const initCinemaPriorityQueueLab = () => {
    const root = document.querySelector('[data-cinema-queue-lab]');
    if (!root) return;

    const queue = new StreamingCinemaHubPriorityQueue({
      mode: 'max',
      maxCapacity: 24,
      highWaterRatio: 0.75,
      bucketCapacity: 2
    });

    const form = document.getElementById('enqueue-form');
    const payloadInput = document.getElementById('event-payload');
    const prioritySelect = document.getElementById('event-priority');
    const presetSelect = document.getElementById('preset-select');
    const modeSelect = document.getElementById('heap-mode-select');

    const burstBtn = document.getElementById('burst-btn');
    const stepDequeueBtn = document.getElementById('step-dequeue-btn');
    const toggleBtn = document.getElementById('toggle-dispatcher-btn');
    const clearBtn = document.getElementById('clear-queue-btn');

    const rateSlider = document.getElementById('rate-slider');
    const rateValueEl = document.getElementById('rate-value');

    const depthBarEl = document.getElementById('queue-depth-bar');
    const depthLabelEl = document.getElementById('queue-depth-label');
    const bpBadgeEl = document.getElementById('backpressure-badge');
    const tokenBarEl = document.getElementById('token-bucket-bar');
    const tokenLabelEl = document.getElementById('token-label');

    const metricEnqueuedEl = document.getElementById('metric-enqueued');
    const metricDispatchedEl = document.getElementById('metric-dispatched');
    const metricDroppedEl = document.getElementById('metric-dropped');
    const metricWaitEl = document.getElementById('metric-wait');

    const heapCountEl = document.getElementById('heap-count-badge');
    const feedCountEl = document.getElementById('feed-count-badge');
    const heapListEl = document.getElementById('heap-preview-list');
    const feedListEl = document.getElementById('processed-feed-list');
    const alertBannerEl = document.getElementById('backpressure-alert');

    let alertTimer = null;

    const showAlert = (message) => {
      if (!alertBannerEl) return;
      alertBannerEl.textContent = message;
      alertBannerEl.hidden = false;
      if (alertTimer) clearTimeout(alertTimer);
      alertTimer = setTimeout(() => {
        alertBannerEl.hidden = true;
      }, 2800);
    };

    const formatTime = (ms) => {
      return new Date(ms).toLocaleTimeString([], {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
    };

    const makePriorityBadge = (label) => {
      const badge = document.createElement('span');
      const normalized = String(label || 'Normal').toLowerCase();
      const validClass = ['urgent', 'high', 'normal', 'low'].includes(normalized)
        ? normalized
        : 'normal';
      badge.className = `priority-badge badge-${validClass}`;
      badge.textContent = label || 'Normal';
      return badge;
    };

    const updatePrioritySelectLabels = (mode) => {
      if (!prioritySelect) return;
      const labels = mode === 'min'
        ? { urgent: 'Urgent (Rank 1)', high: 'High (Rank 2)', normal: 'Normal (Rank 3)', low: 'Low (Rank 4)' }
        : { urgent: 'Urgent (Rank 4)', high: 'High (Rank 3)', normal: 'Normal (Rank 2)', low: 'Low (Rank 1)' };
      for (const option of prioritySelect.options) {
        if (option.value in labels) {
          option.textContent = labels[option.value];
        }
      }
    };

    const render = ({ metrics, heap, history }) => {
      if (depthBarEl) {
        depthBarEl.style.width = `${metrics.utilizationPct}%`;
        depthBarEl.dataset.level = metrics.backpressureLevel;
        depthBarEl.setAttribute?.('aria-valuenow', String(metrics.utilizationPct));
      }
      if (depthLabelEl) {
        depthLabelEl.textContent = `${metrics.size} / ${metrics.maxCapacity} (${metrics.utilizationPct}%) · Peak ${metrics.peakDepth}`;
      }
      if (bpBadgeEl) {
        bpBadgeEl.textContent = metrics.backpressureLevel.toUpperCase();
        bpBadgeEl.className = `bp-status bp-${metrics.backpressureLevel}`;
      }
      if (tokenBarEl) {
        const tokenPct = Math.min(100, Math.round((metrics.tokens / metrics.bucketCapacity) * 100));
        tokenBarEl.style.width = `${tokenPct}%`;
      }
      if (tokenLabelEl) {
        tokenLabelEl.textContent = `${metrics.tokens} / ${metrics.bucketCapacity} tokens`;
      }

      if (metricEnqueuedEl) metricEnqueuedEl.textContent = String(metrics.enqueuedCount);
      if (metricDispatchedEl) metricDispatchedEl.textContent = String(metrics.dispatchedCount);
      if (metricDroppedEl) metricDroppedEl.textContent = String(metrics.droppedCount);
      if (metricWaitEl) metricWaitEl.textContent = `${metrics.avgWaitMs} ms`;

      if (toggleBtn) {
        toggleBtn.textContent = metrics.running ? 'Pause Dispatcher' : 'Resume Dispatcher';
        toggleBtn.dataset.running = String(metrics.running);
      }

      if (heapCountEl) {
        heapCountEl.textContent = `${metrics.size} queued (${metrics.mode.toUpperCase()}-HEAP)`;
      }
      if (feedCountEl) {
        feedCountEl.textContent = `${history.length} processed`;
      }

      if (heapListEl) {
        heapListEl.replaceChildren();
        if (heap.length === 0) {
          const empty = document.createElement('li');
          empty.className = 'empty-state';
          empty.textContent = 'Heap is idle. Enqueue cinema stream events to inspect binary heap array ordering.';
          heapListEl.appendChild(empty);
        } else {
          heap.forEach((entry, idx) => {
            const li = document.createElement('li');
            li.className = idx === 0 ? 'heap-item heap-root' : 'heap-item';

            const left = document.createElement('div');
            left.className = 'item-main';

            const idxTag = document.createElement('span');
            idxTag.className = 'seq-tag';
            idxTag.textContent = idx === 0 ? `[0 · ROOT]` : `[${idx}]`;

            const seqTag = document.createElement('span');
            seqTag.className = 'seq-tag';
            seqTag.textContent = `P${entry.priority} · #${entry.seq + 1}`;

            const payload = document.createElement('span');
            payload.className = 'item-payload';
            payload.textContent = typeof entry.item === 'string' ? entry.item : JSON.stringify(entry.item);

            left.append(idxTag, makePriorityBadge(entry.priorityLabel), seqTag, payload);

            const time = document.createElement('span');
            time.className = 'item-time';
            time.textContent = formatTime(entry.enqueuedAt);

            li.append(left, time);
            heapListEl.appendChild(li);
          });
        }
      }

      if (feedListEl) {
        feedListEl.replaceChildren();
        if (history.length === 0) {
          const empty = document.createElement('li');
          empty.className = 'empty-state';
          empty.textContent = 'Dispatched cinema telemetry events will stream here in priority order.';
          feedListEl.appendChild(empty);
        } else {
          history.slice(0, 25).forEach((entry) => {
            const card = document.createElement('li');
            const norm = String(entry.priorityLabel || 'normal').toLowerCase();
            card.className = `feed-card feed-${['urgent', 'high', 'normal', 'low'].includes(norm) ? norm : 'normal'}`;

            const header = document.createElement('div');
            header.className = 'feed-card-header';

            const meta = document.createElement('div');
            meta.className = 'item-main';

            const idTag = document.createElement('span');
            idTag.className = 'seq-tag';
            idTag.textContent = entry.id;

            meta.append(makePriorityBadge(entry.priorityLabel), idTag);

            const stats = document.createElement('span');
            stats.className = 'item-time';
            stats.textContent = `${formatTime(entry.dispatchedAt)} · wait ${entry.waitMs}ms`;

            header.append(meta, stats);

            const body = document.createElement('p');
            body.className = 'feed-payload';
            body.textContent = typeof entry.item === 'string' ? entry.item : JSON.stringify(entry.item);

            card.append(header, body);
            feedListEl.appendChild(card);
          });
        }
      }
    };

    queue.subscribe(render);

    const dispatchHandler = async () => {};

    const initialRate = rateSlider ? Number(rateSlider.value) : 450;
    if (rateValueEl) rateValueEl.textContent = `${initialRate} ms / event`;
    updatePrioritySelectLabels(queue.mode);
    queue.startDispatcher(initialRate, dispatchHandler);

    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const payload = payloadInput ? payloadInput.value.trim() : '';
        const priority = prioritySelect ? prioritySelect.value : 'normal';
        if (!payload) {
          showAlert('Enter an event payload before enqueuing.');
          return;
        }
        const accepted = queue.enqueue(payload, priority);
        if (!accepted) {
          showAlert('Backpressure engaged: queue at max capacity (event shed).');
        } else if (payloadInput) {
          payloadInput.value = '';
          payloadInput.focus();
        }
      });
    }

    if (presetSelect) {
      presetSelect.addEventListener('change', () => {
        const raw = presetSelect.value;
        if (!raw) return;
        const [text, rank] = raw.split('|');
        if (payloadInput) payloadInput.value = text;
        if (prioritySelect && rank) prioritySelect.value = rank;
      });
    }

    if (modeSelect) {
      modeSelect.addEventListener('change', () => {
        const nextMode = modeSelect.value === 'min' ? 'min' : 'max';
        queue.setMode(nextMode, true);
        updatePrioritySelectLabels(nextMode);
      });
    }

    if (burstBtn) {
      burstBtn.addEventListener('click', () => {
        const burstEvents = [
          ['DRM Key Rotation Emergency — Auditorium 4K-A', 'urgent'],
          ['Watch Party Frame Sync Drift (>280ms) — Room #19', 'urgent'],
          ['Adaptive Bitrate Switch 1080p -> 4K HDR', 'high'],
          ['Live Director Q&A Audio Channel Cue', 'high'],
          ['Audience Reaction Emoji Sync Batch', 'normal'],
          ['Poster Sprite Cache Warmup — Indie Vault', 'low']
        ];
        let dropped = 0;
        for (const [msg, prio] of burstEvents) {
          if (!queue.enqueue(msg, prio)) {
            dropped += 1;
          }
        }
        if (dropped > 0) {
          showAlert(`Backpressure dropped ${dropped} burst event(s) due to queue saturation.`);
        }
      });
    }

    if (stepDequeueBtn) {
      stepDequeueBtn.addEventListener('click', () => {
        const entry = queue.dequeue();
        if (!entry) {
          showAlert('Queue is empty — nothing to dequeue.');
          return;
        }
        queue.recordDispatch(entry, 'dispatched');
      });
    }

    if (rateSlider) {
      rateSlider.addEventListener('input', () => {
        const ms = Number(rateSlider.value);
        if (rateValueEl) rateValueEl.textContent = `${ms} ms / event`;
        queue.setRateLimit(ms);
      });
    }

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        if (queue.isRunning()) {
          queue.stopDispatcher();
        } else {
          const ms = rateSlider ? Number(rateSlider.value) : 450;
          queue.startDispatcher(ms, dispatchHandler);
        }
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        queue.clear();
      });
    }

    // Seed initial cinema showcase events
    queue.enqueue('Subtitle WebVTT Track Sync — Indie Premiere #07', 'normal');
    queue.enqueue('4K HDR Keyframe Buffer Underrun Alert — Stream Node 2', 'urgent');
    queue.enqueue('Watch Party Host Playback Seek Broadcast', 'high');
    queue.enqueue('Background Poster Sprite Thumbnail Prefetch', 'low');
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCinemaPriorityQueueLab);
  } else {
    initCinemaPriorityQueueLab();
  }
}
