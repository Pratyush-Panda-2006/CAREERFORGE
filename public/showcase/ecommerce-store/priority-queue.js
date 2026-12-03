/**
 * E-Commerce Store — Binary Heap Priority Event Queue & Backpressure Dispatcher
 *
 * Implements:
 * - Binary max-heap / min-heap with O(log n) enqueue/dequeue and O(1) peek
 * - Strict FIFO ordering for identical priorities via monotonic sequence numbers
 * - Asynchronous token-bucket rate-controlled dispatcher
 * - Bounded-capacity backpressure metrics (utilization, high-water mark, shedding)
 */

const RANK_SCORES_MAX = Object.freeze({
  urgent: 4,
  high: 3,
  normal: 2,
  low: 1,
});

const RANK_SCORES_MIN = Object.freeze({
  urgent: 1,
  high: 2,
  normal: 3,
  low: 4,
});

export const PRIORITY_TIERS = Object.freeze(['urgent', 'high', 'normal', 'low']);

export const PRIORITY_LABELS = Object.freeze({
  urgent: 'Urgent',
  high: 'High',
  normal: 'Normal',
  low: 'Low',
});

/**
 * Normalize a numeric score or named tier ("Urgent", "High", "Normal", "Low")
 * into a finite number compatible with the active heap mode.
 *
 * @param {number|string} priority
 * @param {'max'|'min'} [mode='max']
 * @returns {number}
 */
export function normalizePriority(priority, mode = 'max') {
  if (mode !== 'max' && mode !== 'min') {
    throw new RangeError(`Invalid heap mode "${mode}". Expected "max" or "min".`);
  }

  if (typeof priority === 'string') {
    const key = priority.trim().toLowerCase();
    const map = mode === 'min' ? RANK_SCORES_MIN : RANK_SCORES_MAX;
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      return map[key];
    }
    throw new RangeError(
      `Unknown priority rank "${priority}". Expected a finite number or Urgent/High/Normal/Low.`
    );
  }

  if (typeof priority !== 'number' || !Number.isFinite(priority)) {
    throw new TypeError('Priority must be a finite number or valid priority label.');
  }

  return priority;
}

/**
 * Resolve a numeric priority score to a display tier badge.
 *
 * @param {number} score
 * @param {'max'|'min'} [mode='max']
 * @returns {'urgent'|'high'|'normal'|'low'}
 */
export function getPriorityTier(score, mode = 'max') {
  if (mode === 'min') {
    if (score <= 1) return 'urgent';
    if (score <= 2) return 'high';
    if (score <= 3) return 'normal';
    return 'low';
  }
  if (score >= 4) return 'urgent';
  if (score >= 3) return 'high';
  if (score >= 2) return 'normal';
  return 'low';
}

/**
 * Binary heap priority event queue with token-bucket rate-controlled dispatcher
 * and backpressure telemetry.
 */
export class EcommerceStorePriorityQueue {
  #heap = [];
  #mode;
  #maxCapacity;
  #highWaterMark;
  #throwOnOverflow;
  #bucketCapacity;
  #tokens;
  #lastRefillAt;
  #rateLimitMs = 400;
  #sequence = 0;

  #enqueuedCount = 0;
  #dequeuedCount = 0;
  #droppedCount = 0;
  #failedCount = 0;
  #peakDepth = 0;
  #totalWaitMs = 0;
  #waitSamples = 0;

  #handler = null;
  #running = false;
  #processing = false;
  #timerId = null;

  #now;
  #setTimer;
  #clearTimer;
  #listeners = new Set();

  /**
   * @param {object} [options]
   * @param {'max'|'min'} [options.mode='max']
   * @param {number} [options.maxCapacity=Infinity]
   * @param {number} [options.highWaterMark=0.75]
   * @param {boolean} [options.throwOnOverflow=false]
   * @param {number} [options.bucketCapacity=1]
   * @param {number} [options.initialTokens=1]
   * @param {() => number} [options.now]
   * @param {(fn: Function, delayMs: number) => any} [options.setTimer]
   * @param {(id: any) => void} [options.clearTimer]
   */
  constructor(options = {}) {
    const {
      mode = 'max',
      maxCapacity = Infinity,
      highWaterMark = 0.75,
      throwOnOverflow = false,
      bucketCapacity = 1,
      initialTokens = 1,
      now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
      setTimer = (fn, delayMs) => setTimeout(fn, delayMs),
      clearTimer = (id) => clearTimeout(id),
    } = options;

    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError(`Invalid heap mode "${mode}". Expected "max" or "min".`);
    }
    if (maxCapacity !== Infinity && (!Number.isInteger(maxCapacity) || maxCapacity < 1)) {
      throw new RangeError('maxCapacity must be a positive integer or Infinity.');
    }
    if (typeof highWaterMark !== 'number' || !Number.isFinite(highWaterMark) || highWaterMark <= 0 || highWaterMark > 1) {
      throw new RangeError('highWaterMark must be a number in (0, 1].');
    }
    if (typeof bucketCapacity !== 'number' || !Number.isFinite(bucketCapacity) || bucketCapacity < 1) {
      throw new RangeError('bucketCapacity must be a finite number >= 1.');
    }
    if (typeof initialTokens !== 'number' || !Number.isFinite(initialTokens) || initialTokens < 0) {
      throw new RangeError('initialTokens must be a finite number >= 0.');
    }

    this.#mode = mode;
    this.#maxCapacity = maxCapacity;
    this.#highWaterMark = highWaterMark;
    this.#throwOnOverflow = Boolean(throwOnOverflow);
    this.#bucketCapacity = bucketCapacity;
    this.#tokens = Math.min(bucketCapacity, initialTokens);
    this.#now = now;
    this.#setTimer = setTimer;
    this.#clearTimer = clearTimer;
    this.#lastRefillAt = this.#now();
  }

  get size() {
    return this.#heap.length;
  }

  get isEmpty() {
    return this.#heap.length === 0;
  }

  get mode() {
    return this.#mode;
  }

  get isRunning() {
    return this.#running;
  }

  get rateLimitMs() {
    return this.#rateLimitMs;
  }

  get maxCapacity() {
    return this.#maxCapacity;
  }

  /**
   * Subscribe to queue lifecycle events ('enqueue', 'dequeue', 'drop', 'error',
   * 'dispatcher', 'rate', 'mode', 'capacity', 'clear', 'metrics').
   *
   * @param {(event: string, payload: any) => void} listener
   * @returns {() => void} unsubscribe callback
   */
  on(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Event listener must be a function.');
    }
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Switch between 'max' and 'min' heap ordering and re-heapify in O(n).
   *
   * @param {'max'|'min'} mode
   */
  setMode(mode) {
    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError(`Invalid heap mode "${mode}". Expected "max" or "min".`);
    }
    if (this.#mode === mode) return;
    this.#mode = mode;
    for (let i = Math.floor(this.#heap.length / 2) - 1; i >= 0; i--) {
      this.#siftDown(i);
    }
    this.#emit('mode', { mode });
  }

  /**
   * Update queue capacity limit at runtime for backpressure testing.
   *
   * @param {number} maxCapacity
   */
  setMaxCapacity(maxCapacity) {
    if (maxCapacity !== Infinity && (!Number.isInteger(maxCapacity) || maxCapacity < 1)) {
      throw new RangeError('maxCapacity must be a positive integer or Infinity.');
    }
    this.#maxCapacity = maxCapacity;
    this.#emit('capacity', { maxCapacity });
  }

  /**
   * Insert an item with a numeric or named priority into the binary heap.
   * Returns new queue length, or false if shed under backpressure.
   *
   * @param {*} item
   * @param {number|string} [priority=0]
   * @returns {number|false}
   */
  enqueue(item, priority = 0) {
    const score = normalizePriority(priority, this.#mode);

    if (this.#heap.length >= this.#maxCapacity) {
      this.#droppedCount += 1;
      const dropInfo = {
        item,
        priority: score,
        tier: getPriorityTier(score, this.#mode),
        reason: 'BACKPRESSURE_SATURATED',
        timestamp: Date.now(),
      };
      this.#emit('drop', dropInfo);
      if (this.#throwOnOverflow) {
        throw new RangeError(`Queue capacity (${this.#maxCapacity}) saturated; backpressure dropped event.`);
      }
      return false;
    }

    const seq = ++this.#sequence;
    const entry = {
      id: `NX-${String(seq).padStart(4, '0')}`,
      item,
      priority: score,
      tier: getPriorityTier(score, this.#mode),
      seq,
      enqueuedAt: this.#now(),
      timestamp: Date.now(),
    };

    this.#heap.push(entry);
    this.#siftUp(this.#heap.length - 1);

    this.#enqueuedCount += 1;
    if (this.#heap.length > this.#peakDepth) {
      this.#peakDepth = this.#heap.length;
    }

    this.#emit('enqueue', { entry: { ...entry } });

    if (this.#running && !this.#processing) {
      this.#scheduleNext();
    }

    return this.#heap.length;
  }

  /**
   * Remove and return the highest-priority item (FIFO on ties), or null if empty.
   *
   * @returns {*}
   */
  dequeue() {
    const entry = this.#popEntry();
    if (!entry) return null;
    const waitMs = Math.max(0, this.#now() - entry.enqueuedAt);
    this.#emit('dequeue', {
      entry: { ...entry },
      waitMs,
      remaining: this.#heap.length,
    });
    return entry.item;
  }

  /**
   * Inspect the next item to be dispatched without removing it, or null if empty.
   *
   * @returns {*}
   */
  peek() {
    return this.#heap.length > 0 ? this.#heap[0].item : null;
  }

  /**
   * Inspect the root entry metadata without removing it, or null if empty.
   *
   * @returns {object|null}
   */
  peekEntry() {
    return this.#heap.length > 0 ? { ...this.#heap[0] } : null;
  }

  /**
   * Return a non-mutating snapshot of queued entries sorted in dispatch order.
   *
   * @returns {Array<object>}
   */
  getHeapSnapshot() {
    return this.#heap
      .map((entry) => ({ ...entry }))
      .sort((a, b) => this.#compare(a, b));
  }

  /**
   * Return a non-mutating copy of the internal binary heap array in heap-index order.
   *
   * @returns {Array<object>}
   */
  getRawHeap() {
    return this.#heap.map((entry, index) => ({ ...entry, heapIndex: index }));
  }

  /**
   * Clear all pending events from the heap and cancel any armed dispatch timer.
   *
   * @returns {number} count of removed items
   */
  clear() {
    const cleared = this.#heap.length;
    this.#heap = [];
    if (this.#timerId !== null) {
      this.#clearTimer(this.#timerId);
      this.#timerId = null;
    }
    this.#emit('clear', { cleared });
    return cleared;
  }

  /**
   * Reset cumulative telemetry counters while keeping queued items intact.
   */
  resetMetrics() {
    this.#enqueuedCount = 0;
    this.#dequeuedCount = 0;
    this.#droppedCount = 0;
    this.#failedCount = 0;
    this.#peakDepth = this.#heap.length;
    this.#totalWaitMs = 0;
    this.#waitSamples = 0;
    this.#emit('metrics', this.getMetrics());
  }

  /**
   * Start the asynchronous token-bucket rate-controlled event dispatcher.
   *
   * @param {number} rateLimitMs Minimum interval between dispatches in milliseconds
   * @param {(item: *, meta: object) => any} handler Async or sync consumer callback
   * @returns {this}
   */
  startDispatcher(rateLimitMs, handler) {
    if (typeof rateLimitMs !== 'number' || !Number.isFinite(rateLimitMs) || rateLimitMs <= 0) {
      throw new RangeError('rateLimitMs must be a finite number greater than 0.');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('Dispatcher handler must be a function.');
    }

    if (this.#running) {
      this.stopDispatcher();
    }

    this.#rateLimitMs = rateLimitMs;
    this.#handler = handler;
    this.#running = true;
    this.#lastRefillAt = this.#now();

    this.#emit('dispatcher', { running: true, rateLimitMs: this.#rateLimitMs });
    this.#scheduleNext();
    return this;
  }

  /**
   * Update dispatch rate interval dynamically without losing queued events.
   *
   * @param {number} rateLimitMs
   */
  setDispatchRate(rateLimitMs) {
    if (typeof rateLimitMs !== 'number' || !Number.isFinite(rateLimitMs) || rateLimitMs <= 0) {
      throw new RangeError('rateLimitMs must be a finite number greater than 0.');
    }
    this.#refillTokens();
    this.#rateLimitMs = rateLimitMs;
    if (this.#running && this.#timerId !== null) {
      this.#clearTimer(this.#timerId);
      this.#timerId = null;
      this.#scheduleNext();
    }
    this.#emit('rate', { rateLimitMs: this.#rateLimitMs });
  }

  /**
   * Stop the dispatcher and cancel any pending timer.
   *
   * @returns {boolean} true if dispatcher was running or had an active timer
   */
  stopDispatcher() {
    if (!this.#running && this.#timerId === null) {
      return false;
    }
    this.#running = false;
    if (this.#timerId !== null) {
      this.#clearTimer(this.#timerId);
      this.#timerId = null;
    }
    this.#emit('dispatcher', { running: false, rateLimitMs: this.#rateLimitMs });
    return true;
  }

  /**
   * Compute live queue depth, token-bucket state, and backpressure metrics.
   *
   * @returns {object}
   */
  getMetrics() {
    this.#refillTokens();
    const depth = this.#heap.length;
    const isBounded = this.#maxCapacity !== Infinity;
    const utilization = isBounded ? Math.min(1, depth / this.#maxCapacity) : 0;

    let backpressureLevel = 'NOMINAL';
    if (isBounded && depth >= this.#maxCapacity) {
      backpressureLevel = 'SATURATED';
    } else if (isBounded && utilization >= this.#highWaterMark) {
      backpressureLevel = 'ELEVATED';
    }

    return {
      depth,
      maxCapacity: this.#maxCapacity,
      utilization,
      utilizationPct: Math.round(utilization * 100),
      backpressureLevel,
      enqueuedCount: this.#enqueuedCount,
      dequeuedCount: this.#dequeuedCount,
      droppedCount: this.#droppedCount,
      failedCount: this.#failedCount,
      peakDepth: this.#peakDepth,
      avgWaitMs: this.#waitSamples > 0 ? Math.round((this.#totalWaitMs / this.#waitSamples) * 100) / 100 : 0,
      tokens: Math.round(this.#tokens * 1000) / 1000,
      bucketCapacity: this.#bucketCapacity,
      rateLimitMs: this.#rateLimitMs,
      running: this.#running,
      mode: this.#mode,
    };
  }

  // -------------------- Heap Internals --------------------

  #compare(a, b) {
    if (a.priority !== b.priority) {
      return this.#mode === 'max' ? b.priority - a.priority : a.priority - b.priority;
    }
    return a.seq - b.seq;
  }

  #swap(i, j) {
    const tmp = this.#heap[i];
    this.#heap[i] = this.#heap[j];
    this.#heap[j] = tmp;
  }

  #siftUp(index) {
    let idx = index;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.#compare(this.#heap[idx], this.#heap[parent]) < 0) {
        this.#swap(idx, parent);
        idx = parent;
      } else {
        break;
      }
    }
  }

  #siftDown(index) {
    let idx = index;
    const len = this.#heap.length;
    while (true) {
      const left = idx * 2 + 1;
      const right = left + 1;
      let best = idx;

      if (left < len && this.#compare(this.#heap[left], this.#heap[best]) < 0) {
        best = left;
      }
      if (right < len && this.#compare(this.#heap[right], this.#heap[best]) < 0) {
        best = right;
      }
      if (best === idx) break;

      this.#swap(idx, best);
      idx = best;
    }
  }

  #popEntry() {
    if (this.#heap.length === 0) return null;
    const top = this.#heap[0];
    const last = this.#heap.pop();
    if (this.#heap.length > 0) {
      this.#heap[0] = last;
      this.#siftDown(0);
    }

    const waitMs = Math.max(0, this.#now() - top.enqueuedAt);
    this.#dequeuedCount += 1;
    this.#totalWaitMs += waitMs;
    this.#waitSamples += 1;

    return top;
  }

  // -------------------- Token Bucket & Dispatcher --------------------

  #refillTokens() {
    const now = Math.max(this.#now(), this.#lastRefillAt);
    const elapsed = now - this.#lastRefillAt;
    if (elapsed > 0 && this.#rateLimitMs > 0) {
      this.#tokens = Math.min(this.#bucketCapacity, this.#tokens + elapsed / this.#rateLimitMs);
      this.#lastRefillAt = now;
    }
    return this.#tokens;
  }

  #msUntilNextToken() {
    this.#refillTokens();
    if (this.#tokens >= 1) return 0;
    const deficit = 1 - this.#tokens;
    return Math.max(1, Math.ceil(deficit * this.#rateLimitMs));
  }

  #scheduleNext() {
    if (!this.#running || this.#processing || this.#heap.length === 0 || this.#timerId !== null) {
      return;
    }
    const delayMs = this.#msUntilNextToken();
    this.#timerId = this.#setTimer(() => {
      this.#timerId = null;
      void this.#dispatchNext();
    }, delayMs);
  }

  async #dispatchNext() {
    if (!this.#running || this.#processing || this.#heap.length === 0) {
      return;
    }

    // Guard against timer jitter firing slightly before a full token accrues
    this.#refillTokens();
    if (this.#tokens < 1) {
      this.#scheduleNext();
      return;
    }

    const entry = this.#popEntry();
    if (!entry) return;

    this.#tokens -= 1;
    this.#processing = true;

    const dispatchedAt = this.#now();
    const waitMs = Math.max(0, dispatchedAt - entry.enqueuedAt);
    const meta = {
      id: entry.id,
      priority: entry.priority,
      tier: entry.tier,
      seq: entry.seq,
      waitMs,
      remaining: this.#heap.length,
      dispatchedAt,
    };

    try {
      await this.#handler(entry.item, meta);
      this.#emit('dequeue', { entry: { ...entry }, waitMs, remaining: this.#heap.length });
    } catch (error) {
      this.#failedCount += 1;
      this.#emit('error', { entry: { ...entry }, error, waitMs });
    } finally {
      this.#processing = false;
      if (this.#running && this.#heap.length > 0) {
        this.#scheduleNext();
      }
    }
  }

  #emit(event, payload) {
    for (const listener of this.#listeners) {
      try {
        listener(event, payload);
      } catch {
        // Isolate observer errors from queue mechanics
      }
    }
  }
}

// -------------------- Browser Showcase Controller --------------------

const SAMPLE_EVENTS = Object.freeze([
  { payload: 'Order #NX-9041 — Payment Authorization', tier: 'urgent' },
  { payload: 'Cart #CK-218 — Fraud Risk Scoring', tier: 'urgent' },
  { payload: 'SKU #KB-77 — Inventory Reservation Lock', tier: 'high' },
  { payload: 'Shipment #SH-512 — Courier Label Dispatch', tier: 'high' },
  { payload: 'Webhook #WH-309 — Merchant Sync Callback', tier: 'normal' },
  { payload: 'Receipt #RC-882 — Transactional Email Queue', tier: 'normal' },
  { payload: 'Telemetry #TM-114 — Search Clickstream Flush', tier: 'low' },
  { payload: 'Catalog #CT-049 — Cold Cache Revalidation', tier: 'low' },
]);

/**
 * Mount interactive showcase controls when running inside a browser document.
 *
 * @param {Document} doc
 * @returns {{ queue: EcommerceStorePriorityQueue, destroy: () => void } | null}
 */
export function initPriorityQueueUI(doc) {
  if (!doc) return null;

  const form = doc.getElementById('enqueueForm');
  const payloadInput = doc.getElementById('payloadInput');
  const prioritySelect = doc.getElementById('prioritySelect');
  const rateSlider = doc.getElementById('rateSlider');
  const rateValue = doc.getElementById('rateValue');
  const ratePerSec = doc.getElementById('ratePerSec');
  const capacitySlider = doc.getElementById('capacitySlider');
  const capacityValue = doc.getElementById('capacityValue');
  const modeToggleBtn = doc.getElementById('modeToggleBtn');
  const toggleDispatcherBtn = doc.getElementById('toggleDispatcherBtn');
  const stepDequeueBtn = doc.getElementById('stepDequeueBtn');
  const burstBtn = doc.getElementById('burstBtn');
  const clearQueueBtn = doc.getElementById('clearQueueBtn');
  const presetButtons = doc.querySelectorAll('[data-preset-tier]');

  const gaugeFill = doc.getElementById('queueDepthFill');
  const gaugeText = doc.getElementById('queueDepthText');
  const backpressureBadge = doc.getElementById('backpressureBadge');
  const tokenBarFill = doc.getElementById('tokenBarFill');
  const tokenText = doc.getElementById('tokenText');
  const dispatcherStatusBadge = doc.getElementById('dispatcherStatusBadge');

  const metricDepth = doc.getElementById('metricDepth');
  const metricEnqueued = doc.getElementById('metricEnqueued');
  const metricDispatched = doc.getElementById('metricDispatched');
  const metricDropped = doc.getElementById('metricDropped');
  const metricPeak = doc.getElementById('metricPeak');
  const metricAvgWait = doc.getElementById('metricAvgWait');

  const heapList = doc.getElementById('heapQueueList');
  const peekBanner = doc.getElementById('peekBanner');
  const eventFeed = doc.getElementById('processedFeed');

  if (!form || !heapList || !eventFeed) return null;

  const initialRate = Number(rateSlider?.value || 450);
  const initialCapacity = Number(capacitySlider?.value || 16);

  const pq = new EcommerceStorePriorityQueue({
    mode: 'max',
    maxCapacity: initialCapacity,
    highWaterMark: 0.75,
    bucketCapacity: 1,
    initialTokens: 1,
  });

  const feedEntries = [];
  const MAX_FEED_ITEMS = 40;
  let tokenAnimFrame = null;

  function formatTierLabel(tier) {
    return PRIORITY_LABELS[tier] || 'Normal';
  }

  function createBadge(tier) {
    const span = doc.createElement('span');
    span.className = `priority-badge badge-${tier}`;
    span.textContent = formatTierLabel(tier);
    return span;
  }

  function pushFeedCard({ id, payload, tier, priority, status, waitMs, timestamp }) {
    feedEntries.unshift({ id, payload, tier, priority, status, waitMs, timestamp });
    if (feedEntries.length > MAX_FEED_ITEMS) {
      feedEntries.length = MAX_FEED_ITEMS;
    }
    renderFeed();
  }

  function renderFeed() {
    eventFeed.textContent = '';
    if (feedEntries.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No dispatched or shed events yet. Enqueue a task or trigger a burst.';
      eventFeed.appendChild(empty);
      return;
    }

    for (const item of feedEntries) {
      const card = doc.createElement('article');
      card.className = `feed-card status-${item.status.toLowerCase()}`;

      const topRow = doc.createElement('div');
      topRow.className = 'feed-card-top';

      const leftGroup = doc.createElement('div');
      leftGroup.className = 'feed-card-meta';
      leftGroup.appendChild(createBadge(item.tier));

      const idEl = doc.createElement('span');
      idEl.className = 'mono-id';
      idEl.textContent = item.id;
      leftGroup.appendChild(idEl);

      const statusTag = doc.createElement('span');
      statusTag.className = `feed-status status-pill-${item.status.toLowerCase()}`;
      statusTag.textContent = item.status;

      topRow.appendChild(leftGroup);
      topRow.appendChild(statusTag);

      const body = doc.createElement('p');
      body.className = 'feed-card-payload';
      body.textContent = item.payload;

      const footer = doc.createElement('div');
      footer.className = 'feed-card-footer';
      const timeStr = new Date(item.timestamp).toLocaleTimeString([], {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      footer.textContent =
        item.status === 'DISPATCHED'
          ? `Rank ${item.priority} • Wait ${item.waitMs.toFixed(1)} ms • ${timeStr}`
          : `Rank ${item.priority} • Shed at capacity • ${timeStr}`;

      card.appendChild(topRow);
      card.appendChild(body);
      card.appendChild(footer);
      eventFeed.appendChild(card);
    }
  }

  function renderHeap() {
    const snapshot = pq.getHeapSnapshot();
    const top = snapshot[0] || null;

    if (peekBanner) {
      peekBanner.textContent = '';
      if (top) {
        const label = doc.createElement('span');
        label.className = 'peek-label';
        label.textContent = 'NEXT (PEEK): ';
        const text = doc.createElement('span');
        text.className = 'peek-payload';
        text.textContent = `${top.id} — ${String(top.item)}`;
        peekBanner.appendChild(label);
        peekBanner.appendChild(createBadge(top.tier));
        peekBanner.appendChild(text);
      } else {
        peekBanner.textContent = 'Heap is empty — awaiting incoming storefront events.';
      }
    }

    heapList.textContent = '';
    if (snapshot.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Binary heap buffer is idle (0 queued events).';
      heapList.appendChild(empty);
      return;
    }

    snapshot.forEach((entry, index) => {
      const row = doc.createElement('div');
      row.className = index === 0 ? 'heap-item is-root' : 'heap-item';

      const rankWrap = doc.createElement('div');
      rankWrap.className = 'heap-item-left';

      const pos = doc.createElement('span');
      pos.className = 'heap-pos';
      pos.textContent = `#${index + 1}`;

      const payload = doc.createElement('span');
      payload.className = 'heap-payload';
      payload.textContent = String(entry.item);

      rankWrap.appendChild(pos);
      rankWrap.appendChild(createBadge(entry.tier));
      rankWrap.appendChild(payload);

      const meta = doc.createElement('span');
      meta.className = 'heap-seq';
      meta.textContent = `${entry.id} (p=${entry.priority})`;

      row.appendChild(rankWrap);
      row.appendChild(meta);
      heapList.appendChild(row);
    });
  }

  function renderMetrics() {
    const m = pq.getMetrics();

    if (gaugeFill) {
      gaugeFill.style.width = `${m.utilizationPct}%`;
      gaugeFill.dataset.level = m.backpressureLevel.toLowerCase();
    }
    if (gaugeText) {
      gaugeText.textContent = `${m.depth} / ${m.maxCapacity} (${m.utilizationPct}%)`;
    }
    if (backpressureBadge) {
      backpressureBadge.textContent = m.backpressureLevel;
      backpressureBadge.className = `bp-badge bp-${m.backpressureLevel.toLowerCase()}`;
    }

    const tokenPct = Math.min(100, Math.round((m.tokens / m.bucketCapacity) * 100));
    if (tokenBarFill) {
      tokenBarFill.style.width = `${tokenPct}%`;
    }
    if (tokenText) {
      tokenText.textContent = `${m.tokens.toFixed(2)} / ${m.bucketCapacity} tokens`;
    }

    if (dispatcherStatusBadge) {
      dispatcherStatusBadge.textContent = m.running ? 'RUNNING' : 'PAUSED';
      dispatcherStatusBadge.className = m.running ? 'status-chip active' : 'status-chip paused';
    }
    if (toggleDispatcherBtn) {
      toggleDispatcherBtn.textContent = m.running ? 'Pause Dispatcher' : 'Start Dispatcher';
    }
    if (modeToggleBtn) {
      modeToggleBtn.textContent = m.mode === 'max' ? 'Mode: Max-Heap' : 'Mode: Min-Heap';
    }

    if (metricDepth) metricDepth.textContent = String(m.depth);
    if (metricEnqueued) metricEnqueued.textContent = String(m.enqueuedCount);
    if (metricDispatched) metricDispatched.textContent = String(m.dequeuedCount);
    if (metricDropped) metricDropped.textContent = String(m.droppedCount);
    if (metricPeak) metricPeak.textContent = String(m.peakDepth);
    if (metricAvgWait) metricAvgWait.textContent = `${m.avgWaitMs.toFixed(1)} ms`;
  }

  function refreshAll() {
    renderMetrics();
    renderHeap();
  }

  function updateRateDisplay(ms) {
    if (rateValue) rateValue.textContent = `${ms} ms`;
    if (ratePerSec) {
      const eps = 1000 / ms;
      ratePerSec.textContent = `${eps.toFixed(eps >= 10 ? 0 : 1)} events/sec`;
    }
  }

  const handleDispatch = (item, meta) => {
    pushFeedCard({
      id: meta.id,
      payload: String(item),
      tier: meta.tier,
      priority: meta.priority,
      status: 'DISPATCHED',
      waitMs: meta.waitMs,
      timestamp: Date.now(),
    });
  };

  const unsubscribe = pq.on((event, data) => {
    if (event === 'drop') {
      pushFeedCard({
        id: 'SHED',
        payload: String(data.item),
        tier: data.tier,
        priority: data.priority,
        status: 'DROPPED',
        waitMs: 0,
        timestamp: data.timestamp,
      });
    }
    refreshAll();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const rawPayload = payloadInput?.value.trim() || `Store Event #${Math.floor(Math.random() * 900 + 100)}`;
    const tier = prioritySelect?.value || 'Normal';
    pq.enqueue(rawPayload, tier);
    if (payloadInput) {
      payloadInput.value = '';
      payloadInput.focus();
    }
  });

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const tier = btn.getAttribute('data-preset-tier') || 'normal';
      const payload = btn.getAttribute('data-preset-payload') || 'Storefront Event';
      pq.enqueue(payload, tier);
    });
  });

  rateSlider?.addEventListener('input', () => {
    const ms = Number(rateSlider.value);
    updateRateDisplay(ms);
    pq.setDispatchRate(ms);
  });

  capacitySlider?.addEventListener('input', () => {
    const cap = Number(capacitySlider.value);
    if (capacityValue) capacityValue.textContent = String(cap);
    pq.setMaxCapacity(cap);
  });

  modeToggleBtn?.addEventListener('click', () => {
    pq.setMode(pq.mode === 'max' ? 'min' : 'max');
  });

  toggleDispatcherBtn?.addEventListener('click', () => {
    if (pq.isRunning) {
      pq.stopDispatcher();
    } else {
      pq.startDispatcher(Number(rateSlider?.value || 450), handleDispatch);
    }
  });

  stepDequeueBtn?.addEventListener('click', () => {
    const entry = pq.peekEntry();
    const item = pq.dequeue();
    if (item !== null && entry) {
      pushFeedCard({
        id: entry.id,
        payload: String(item),
        tier: entry.tier,
        priority: entry.priority,
        status: 'DISPATCHED',
        waitMs: Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - entry.enqueuedAt),
        timestamp: Date.now(),
      });
    }
  });

  burstBtn?.addEventListener('click', () => {
    for (let i = 0; i < 12; i++) {
      const sample = SAMPLE_EVENTS[i % SAMPLE_EVENTS.length];
      pq.enqueue(`${sample.payload} (${i + 1})`, sample.tier);
    }
  });

  clearQueueBtn?.addEventListener('click', () => {
    pq.clear();
  });

  // Seed initial events and start dispatcher
  updateRateDisplay(initialRate);
  if (capacityValue) capacityValue.textContent = String(initialCapacity);
  pq.enqueue('Order #NX-1001 — Express Checkout Settlement', 'urgent');
  pq.enqueue('Inventory #SKU-44 — Flash Sale Stock Lock', 'high');
  pq.enqueue('Webhook #WH-210 — Fulfillment ERP Sync', 'normal');
  pq.enqueue('Analytics #EV-088 — Funnel Telemetry Batch', 'low');
  pq.startDispatcher(initialRate, handleDispatch);

  const pollInterval = setInterval(() => {
    if (pq.isRunning) {
      renderMetrics();
    }
  }, 120);

  refreshAll();
  renderFeed();

  return {
    queue: pq,
    destroy() {
      clearInterval(pollInterval);
      if (tokenAnimFrame !== null) cancelAnimationFrame(tokenAnimFrame);
      pq.stopDispatcher();
      unsubscribe();
    },
  };
}

if (typeof document !== 'undefined') {
  initPriorityQueueUI(document);
}
