/**
 * FestivalHub — Binary Heap Priority Event Queue & Backpressure Dispatcher
 * Issue #4061 — NSoC '26 Level 3 Core Engine
 *
 * Implements:
 * - In-memory binary heap supporting max-heap (default) and min-heap ordering
 * - Strict FIFO stability for events with equal priority via monotonic sequence IDs
 * - Token-bucket rate-controlled async dispatcher
 * - Backpressure metrics (queue depth, utilization, high-water alerts, drop counts)
 */

const RANK_MAP_MAX = Object.freeze({
  urgent: 4,
  high: 3,
  normal: 2,
  low: 1,
});

const RANK_MAP_MIN = Object.freeze({
  urgent: 1,
  high: 2,
  normal: 3,
  low: 4,
});

export const PRIORITY_TIERS = Object.freeze({
  urgent: { label: 'Urgent', maxScore: 4, minScore: 1 },
  high: { label: 'High', maxScore: 3, minScore: 2 },
  normal: { label: 'Normal', maxScore: 2, minScore: 3 },
  low: { label: 'Low', maxScore: 1, minScore: 4 },
});

/**
 * Normalize a numeric score or named tier ('urgent'|'high'|'normal'|'low')
 * into a finite numeric priority.
 * @param {number|string} priority
 * @param {'max'|'min'} [mode='max']
 * @returns {number}
 */
export function normalizePriority(priority, mode = 'max') {
  if (typeof priority === 'string') {
    const key = priority.trim().toLowerCase();
    const map = mode === 'min' ? RANK_MAP_MIN : RANK_MAP_MAX;
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      return map[key];
    }
    throw new RangeError(
      `Unknown priority rank "${priority}". Expected a finite number or Urgent/High/Normal/Low.`,
    );
  }

  if (typeof priority !== 'number' || !Number.isFinite(priority)) {
    throw new TypeError('Priority must be a finite number or valid rank label.');
  }

  return priority;
}

/**
 * Map a numeric priority score to a display badge tier.
 * @param {number} priority
 * @param {'max'|'min'} [mode='max']
 * @returns {'urgent'|'high'|'normal'|'low'}
 */
export function getPriorityTier(priority, mode = 'max') {
  if (mode === 'min') {
    if (priority <= 1) return 'urgent';
    if (priority <= 2) return 'high';
    if (priority <= 3) return 'normal';
    return 'low';
  }
  if (priority >= 4) return 'urgent';
  if (priority >= 3) return 'high';
  if (priority >= 2) return 'normal';
  return 'low';
}

export class FestivalHubPriorityQueue {
  #heap = [];
  #mode;
  #maxCapacity;
  #highWaterMark;
  #throwOnOverflow;
  #bucketCapacity;
  #tokens;
  #lastRefillAt;
  #rateLimitMs = 500;
  #sequence = 0;

  #enqueuedCount = 0;
  #dequeuedCount = 0;
  #dispatchedCount = 0;
  #droppedCount = 0;
  #failedCount = 0;
  #peakDepth = 0;
  #totalWaitMs = 0;
  #waitSamples = 0;

  #handler = null;
  #running = false;
  #inFlight = false;
  #timerId = null;

  #now;
  #setTimer;
  #clearTimer;
  #listeners = new Set();

  /**
   * @param {object} [options]
   * @param {'max'|'min'} [options.mode='max'] - Heap ordering mode.
   * @param {number} [options.maxCapacity=Infinity] - Max queue size before backpressure drop.
   * @param {number} [options.highWaterMark=0.75] - Utilization ratio (0..1] triggering elevated backpressure.
   * @param {boolean} [options.throwOnOverflow=false] - Throw RangeError on capacity overflow instead of returning false.
   * @param {number} [options.bucketCapacity=1] - Token bucket burst capacity (>= 1).
   * @param {number} [options.initialTokens=1] - Initial tokens in bucket (clamped to bucketCapacity).
   * @param {() => number} [options.now] - Monotonic clock returning milliseconds.
   * @param {(fn: Function, ms: number) => any} [options.setTimer] - Timer scheduler.
   * @param {(id: any) => void} [options.clearTimer] - Timer canceller.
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
      setTimer = (fn, ms) => setTimeout(fn, ms),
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
    if (typeof now !== 'function') {
      throw new TypeError('now option must be a function.');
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

  get maxCapacity() {
    return this.#maxCapacity;
  }

  get isRunning() {
    return this.#running;
  }

  /**
   * Switch heap mode ('max' or 'min') and re-heapify in O(n) time.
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
   * Enqueue an item with a numeric or named priority rank.
   * Returns new queue length on acceptance, or false if dropped by backpressure.
   * @param {*} item
   * @param {number|string} [priority=0]
   * @returns {number|false}
   */
  enqueue(item, priority = 0) {
    const score = normalizePriority(priority, this.#mode);

    if (this.#heap.length >= this.#maxCapacity) {
      this.#droppedCount += 1;
      const reason = 'BACKPRESSURE_SATURATED';
      this.#emit('drop', { item, priority: score, reason });
      if (this.#throwOnOverflow) {
        throw new RangeError(`Queue capacity (${this.#maxCapacity}) saturated; event dropped.`);
      }
      return false;
    }

    const seq = ++this.#sequence;
    const entry = {
      id: `FH-${String(seq).padStart(4, '0')}`,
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

    if (this.#running && !this.#inFlight && this.#timerId === null) {
      this.#scheduleNext();
    }

    return this.#heap.length;
  }

  /**
   * Remove and return the highest-priority item (FIFO on equal priority), or null if empty.
   * @returns {*}
   */
  dequeue() {
    const entry = this.#popEntry();
    return entry ? entry.item : null;
  }

  /**
   * Inspect the highest-priority item without removing it, or null if empty.
   * @returns {*}
   */
  peek() {
    return this.#heap.length > 0 ? this.#heap[0].item : null;
  }

  /**
   * Inspect the highest-priority internal entry metadata without mutating the heap.
   * @returns {object|null}
   */
  peekEntry() {
    return this.#heap.length > 0 ? { ...this.#heap[0] } : null;
  }

  /**
   * Return a non-mutating snapshot of queued entries sorted in dispatch order.
   * @returns {Array<object>}
   */
  getHeapSnapshot() {
    return this.#heap
      .map((entry) => ({ ...entry }))
      .sort((a, b) => this.#compare(a, b));
  }

  /**
   * Return raw heap array copy (useful for verifying heap tree invariant in tests).
   * @returns {Array<object>}
   */
  getRawHeap() {
    return this.#heap.map((entry) => ({ ...entry }));
  }

  /**
   * Remove all pending items from the heap.
   * @returns {number} Number of cleared items.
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
   * Reset cumulative telemetry counters.
   */
  resetMetrics() {
    this.#enqueuedCount = 0;
    this.#dequeuedCount = 0;
    this.#dispatchedCount = 0;
    this.#droppedCount = 0;
    this.#failedCount = 0;
    this.#peakDepth = this.#heap.length;
    this.#totalWaitMs = 0;
    this.#waitSamples = 0;
    this.#emit('metrics', this.getMetrics());
  }

  /**
   * Start the asynchronous token-bucket rate-controlled dispatcher.
   * @param {number} rateLimitMs - Interval in milliseconds per replenished token.
   * @param {(item: *, meta: object) => any} handler - Async or sync event processor.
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
   * Dynamically adjust dispatch pacing interval while keeping queue and token state.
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
   * Stop the rate-controlled dispatcher and cancel pending timers.
   * @returns {boolean}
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
   * Subscribe to queue and dispatcher events.
   * @param {(event: string, detail: any, metrics: object) => void} listener
   * @returns {() => void} Unsubscribe callback.
   */
  subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Listener must be a function.');
    }
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Compute current backpressure, token-bucket, and throughput metrics.
   * @returns {object}
   */
  getMetrics() {
    this.#refillTokens();
    const depth = this.#heap.length;
    const isFiniteCap = Number.isFinite(this.#maxCapacity);
    const utilization = isFiniteCap ? depth / this.#maxCapacity : 0;

    let backpressureLevel = 'nominal';
    if (isFiniteCap) {
      if (depth >= this.#maxCapacity) {
        backpressureLevel = 'saturated';
      } else if (utilization >= 0.9) {
        backpressureLevel = 'critical';
      } else if (utilization >= this.#highWaterMark) {
        backpressureLevel = 'elevated';
      }
    }

    return {
      depth,
      maxCapacity: this.#maxCapacity,
      utilization,
      utilizationPercent: isFiniteCap ? Math.round(utilization * 100) : 0,
      backpressureLevel,
      highWaterMark: this.#highWaterMark,
      mode: this.#mode,
      running: this.#running,
      rateLimitMs: this.#rateLimitMs,
      dispatchRatePerSec: Number((1000 / this.#rateLimitMs).toFixed(2)),
      tokens: Number(this.#tokens.toFixed(3)),
      bucketCapacity: this.#bucketCapacity,
      enqueuedCount: this.#enqueuedCount,
      dequeuedCount: this.#dequeuedCount,
      dispatchedCount: this.#dispatchedCount,
      droppedCount: this.#droppedCount,
      failedCount: this.#failedCount,
      peakDepth: this.#peakDepth,
      avgWaitMs: this.#waitSamples > 0 ? Math.round(this.#totalWaitMs / this.#waitSamples) : 0,
    };
  }

  /**
   * Stop dispatcher, clear queue, and detach all subscribers.
   */
  destroy() {
    this.stopDispatcher();
    this.#heap = [];
    this.#listeners.clear();
  }

  // ---------- Private Binary Heap Operations ----------

  #compare(a, b) {
    if (a.priority !== b.priority) {
      if (this.#mode === 'max') {
        return a.priority > b.priority ? -1 : 1;
      }
      return a.priority < b.priority ? -1 : 1;
    }
    return a.seq - b.seq;
  }

  #siftUp(index) {
    let idx = index;
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      if (this.#compare(this.#heap[idx], this.#heap[parentIdx]) < 0) {
        const tmp = this.#heap[idx];
        this.#heap[idx] = this.#heap[parentIdx];
        this.#heap[parentIdx] = tmp;
        idx = parentIdx;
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

      const tmp = this.#heap[idx];
      this.#heap[idx] = this.#heap[best];
      this.#heap[best] = tmp;
      idx = best;
    }
  }

  #popEntry() {
    if (this.#heap.length === 0) {
      return null;
    }
    const top = this.#heap[0];
    const last = this.#heap.pop();
    if (this.#heap.length > 0) {
      this.#heap[0] = last;
      this.#siftDown(0);
    }

    this.#dequeuedCount += 1;
    const waitMs = Math.max(0, this.#now() - top.enqueuedAt);
    this.#totalWaitMs += waitMs;
    this.#waitSamples += 1;

    this.#emit('dequeue', { entry: { ...top }, waitMs });
    return top;
  }

  // ---------- Private Token-Bucket Dispatcher ----------

  #refillTokens() {
    const current = this.#now();
    const elapsed = Math.max(0, current - this.#lastRefillAt);
    if (elapsed > 0) {
      const replenished = elapsed / this.#rateLimitMs;
      this.#tokens = Math.min(this.#bucketCapacity, this.#tokens + replenished);
      this.#lastRefillAt = current;
    }
    return this.#tokens;
  }

  #scheduleNext() {
    if (!this.#running || this.#inFlight || this.#heap.length === 0) {
      return;
    }
    if (this.#timerId !== null) {
      return;
    }

    this.#refillTokens();
    const delayMs = this.#tokens >= 1
      ? 0
      : Math.max(1, Math.ceil((1 - this.#tokens) * this.#rateLimitMs));

    this.#timerId = this.#setTimer(() => {
      this.#timerId = null;
      void this.#dispatchStep();
    }, delayMs);
  }

  async #dispatchStep() {
    if (!this.#running || this.#inFlight || this.#heap.length === 0) {
      return;
    }

    this.#refillTokens();
    if (this.#tokens < 1) {
      this.#scheduleNext();
      return;
    }

    this.#tokens -= 1;
    const entry = this.#popEntry();
    if (!entry) {
      return;
    }

    this.#inFlight = true;
    const dispatchedAt = this.#now();
    const waitMs = Math.max(0, dispatchedAt - entry.enqueuedAt);

    const meta = {
      id: entry.id,
      priority: entry.priority,
      tier: entry.tier,
      seq: entry.seq,
      enqueuedAt: entry.enqueuedAt,
      dispatchedAt,
      waitMs,
      remainingDepth: this.#heap.length,
    };

    try {
      await this.#handler(entry.item, meta);
      this.#dispatchedCount += 1;
      this.#emit('dispatch', { entry: { ...entry }, meta });
    } catch (error) {
      this.#failedCount += 1;
      this.#emit('error', { entry: { ...entry }, meta, error });
    } finally {
      this.#inFlight = false;
      if (this.#running && this.#heap.length > 0) {
        this.#scheduleNext();
      }
    }
  }

  #emit(event, detail) {
    if (this.#listeners.size === 0) return;
    const snapshot = this.getMetrics();
    for (const listener of this.#listeners) {
      try {
        listener(event, detail, snapshot);
      } catch {
        // Isolate subscriber errors from core engine execution
      }
    }
  }
}

// ---------- Browser Showcase UI Controller (No-op in Node.js) ----------

const FESTIVAL_PRESETS = [
  { payload: 'PYRO_SAFETY_CUTOFF // MAIN STAGE NORTH', priority: 'urgent' },
  { payload: 'DMX_LASER_SYNC_DRIFT // CYBER DOME', priority: 'high' },
  { payload: 'VIP_NFC_WRISTBAND_CHECKIN // GATE B', priority: 'normal' },
  { payload: 'MERCH_POS_HEARTBEAT // PAVILION 04', priority: 'low' },
  { payload: 'CROWD_DENSITY_SPIKE // STAGE DELTA', priority: 'urgent' },
  { payload: 'AUDIO_STEM_BUFFER_RELOAD // SYNTH BOOTH', priority: 'high' },
  { payload: 'SHUTTLE_ARRIVAL_BEACON // BAY 02', priority: 'normal' },
  { payload: 'AMBIENT_TEMP_ARCHIVE // ZONE WEST', priority: 'low' },
];

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function initFestivalPriorityQueueUI() {
  if (typeof document === 'undefined') return;
  const root = document.querySelector('[data-priority-queue-app]');
  if (!root) return;

  const form = document.getElementById('enqueueForm');
  const payloadInput = document.getElementById('eventPayload');
  const prioritySelect = document.getElementById('priorityRank');
  const modeMaxBtn = document.getElementById('modeMaxBtn');
  const modeMinBtn = document.getElementById('modeMinBtn');
  const burstBtn = document.getElementById('burstBtn');
  const toggleDispatcherBtn = document.getElementById('toggleDispatcherBtn');
  const clearQueueBtn = document.getElementById('clearQueueBtn');
  const rateSlider = document.getElementById('dispatchRateSlider');

  const dispatcherStatusBadge = document.getElementById('dispatcherStatusBadge');
  const backpressureBadge = document.getElementById('backpressureBadge');
  const throughputDisplay = document.getElementById('throughputDisplay');
  const rateDisplay = document.getElementById('rateDisplay');
  const depthRatio = document.getElementById('depthRatio');
  const depthPercent = document.getElementById('depthPercent');
  const depthProgressBar = document.getElementById('depthProgressBar');
  const tokenValue = document.getElementById('tokenValue');
  const tokenProgressBar = document.getElementById('tokenProgressBar');

  const metricEnqueued = document.getElementById('metricEnqueued');
  const metricDispatched = document.getElementById('metricDispatched');
  const metricDropped = document.getElementById('metricDropped');
  const metricPeakDepth = document.getElementById('metricPeakDepth');
  const metricAvgWait = document.getElementById('metricAvgWait');

  const heapList = document.getElementById('heapQueueList');
  const heapCountBadge = document.getElementById('heapCountBadge');
  const feedList = document.getElementById('processedFeedList');
  const feedCountBadge = document.getElementById('feedCountBadge');
  const alertBanner = document.getElementById('backpressureAlert');

  const MAX_CAPACITY = 20;
  const MAX_FEED_ITEMS = 40;
  const feedItems = [];

  const queue = new FestivalHubPriorityQueue({
    mode: 'max',
    maxCapacity: MAX_CAPACITY,
    highWaterMark: 0.75,
    bucketCapacity: 2,
    initialTokens: 2,
  });

  const handleDispatch = async (item, meta) => {
    feedItems.unshift({
      id: meta.id,
      payload: typeof item === 'string' ? item : JSON.stringify(item),
      priority: meta.priority,
      tier: meta.tier,
      waitMs: Math.round(meta.waitMs),
      status: 'dispatched',
      timeLabel: new Date().toLocaleTimeString([], {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    });
    if (feedItems.length > MAX_FEED_ITEMS) {
      feedItems.length = MAX_FEED_ITEMS;
    }
  };

  function syncModeButtons() {
    const isMax = queue.mode === 'max';
    modeMaxBtn.classList.toggle('is-active', isMax);
    modeMinBtn.classList.toggle('is-active', !isMax);
    modeMaxBtn.setAttribute('aria-pressed', String(isMax));
    modeMinBtn.setAttribute('aria-pressed', String(!isMax));
  }

  function renderMetrics(metrics) {
    const pct = metrics.utilizationPercent;
    depthRatio.textContent = `${metrics.depth} / ${metrics.maxCapacity}`;
    depthPercent.textContent = `${pct}%`;
    depthProgressBar.style.width = `${pct}%`;
    depthProgressBar.dataset.level = metrics.backpressureLevel;

    const tokenPct = Math.min(100, Math.round((metrics.tokens / metrics.bucketCapacity) * 100));
    tokenValue.textContent = `${metrics.tokens.toFixed(2)} / ${metrics.bucketCapacity}`;
    tokenProgressBar.style.width = `${tokenPct}%`;

    rateDisplay.textContent = `${metrics.rateLimitMs} ms`;
    throughputDisplay.textContent = `${metrics.dispatchRatePerSec.toFixed(2)} ev/s`;

    backpressureBadge.textContent = metrics.backpressureLevel.toUpperCase();
    backpressureBadge.dataset.level = metrics.backpressureLevel;

    dispatcherStatusBadge.textContent = metrics.running ? 'DISPATCHER ACTIVE' : 'DISPATCHER PAUSED';
    dispatcherStatusBadge.dataset.state = metrics.running ? 'active' : 'paused';
    toggleDispatcherBtn.textContent = metrics.running ? 'Pause Dispatcher' : 'Resume Dispatcher';

    metricEnqueued.textContent = String(metrics.enqueuedCount);
    metricDispatched.textContent = String(metrics.dispatchedCount);
    metricDropped.textContent = String(metrics.droppedCount);
    metricPeakDepth.textContent = String(metrics.peakDepth);
    metricAvgWait.textContent = `${metrics.avgWaitMs} ms`;

    if (metrics.backpressureLevel === 'saturated') {
      alertBanner.hidden = false;
      alertBanner.textContent =
        `BACKPRESSURE SATURATED: Queue at ${metrics.depth}/${metrics.maxCapacity}. Incoming events are being shed.`;
    } else if (metrics.backpressureLevel === 'critical' || metrics.backpressureLevel === 'elevated') {
      alertBanner.hidden = false;
      alertBanner.textContent =
        `BACKPRESSURE ${metrics.backpressureLevel.toUpperCase()}: Depth at ${pct}% (${metrics.depth}/${metrics.maxCapacity}). Consider lowering dispatch interval.`;
    } else {
      alertBanner.hidden = true;
    }
  }

  function renderHeap() {
    const snapshot = queue.getHeapSnapshot();
    heapCountBadge.textContent = `${snapshot.length} queued`;

    if (snapshot.length === 0) {
      heapList.innerHTML =
        '<li class="empty-state">Heap is empty — enqueue an event or fire a burst wave.</li>';
      return;
    }

    heapList.innerHTML = snapshot
      .map((entry, idx) => {
        const tier = entry.tier;
        const label = tier.charAt(0).toUpperCase() + tier.slice(1);
        const payload = typeof entry.item === 'string' ? entry.item : JSON.stringify(entry.item);
        return `
          <li class="heap-item">
            <span class="heap-pos">#${idx + 1}</span>
            <span class="priority-badge priority-${tier}">${label} (${entry.priority})</span>
            <span class="heap-payload">${escapeHtml(payload)}</span>
            <span class="heap-seq">${entry.id}</span>
          </li>
        `;
      })
      .join('');
  }

  function renderFeed() {
    feedCountBadge.textContent = `${feedItems.length} events`;

    if (feedItems.length === 0) {
      feedList.innerHTML =
        '<li class="empty-state">Awaiting dispatched festival events...</li>';
      return;
    }

    feedList.innerHTML = feedItems
      .map((ev) => {
        const label = ev.tier.charAt(0).toUpperCase() + ev.tier.slice(1);
        const isDropped = ev.status === 'dropped';
        return `
          <li class="feed-card ${isDropped ? 'is-dropped' : 'is-dispatched'}">
            <div class="feed-card-top">
              <span class="priority-badge priority-${ev.tier}">${label} (${ev.priority})</span>
              <span class="feed-meta">${ev.id} · ${isDropped ? 'DROPPED (OVERFLOW)' : `waited ${ev.waitMs}ms`} · ${ev.timeLabel}</span>
            </div>
            <p class="feed-payload">${escapeHtml(ev.payload)}</p>
          </li>
        `;
      })
      .join('');
  }

  function renderAll(metrics = queue.getMetrics()) {
    syncModeButtons();
    renderMetrics(metrics);
    renderHeap();
    renderFeed();
  }

  queue.subscribe((event, detail, metrics) => {
    if (event === 'drop') {
      const tier = getPriorityTier(detail.priority, queue.mode);
      feedItems.unshift({
        id: 'SHED',
        payload: typeof detail.item === 'string' ? detail.item : JSON.stringify(detail.item),
        priority: detail.priority,
        tier,
        waitMs: 0,
        status: 'dropped',
        timeLabel: new Date().toLocaleTimeString([], {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      });
      if (feedItems.length > MAX_FEED_ITEMS) {
        feedItems.length = MAX_FEED_ITEMS;
      }
    }
    renderAll(metrics);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const payload = payloadInput.value.trim();
    if (!payload) return;
    queue.enqueue(payload, prioritySelect.value);
    payloadInput.value = '';
    payloadInput.focus();
  });

  root.querySelectorAll('[data-preset-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-preset-index'));
      const preset = FESTIVAL_PRESETS[idx];
      if (preset) {
        queue.enqueue(preset.payload, preset.priority);
      }
    });
  });

  modeMaxBtn.addEventListener('click', () => queue.setMode('max'));
  modeMinBtn.addEventListener('click', () => queue.setMode('min'));

  burstBtn.addEventListener('click', () => {
    for (let i = 0; i < 10; i++) {
      const preset = FESTIVAL_PRESETS[(i * 3 + Math.floor(Math.random() * 4)) % FESTIVAL_PRESETS.length];
      queue.enqueue(`${preset.payload} #${Math.floor(100 + Math.random() * 900)}`, preset.priority);
    }
  });

  toggleDispatcherBtn.addEventListener('click', () => {
    if (queue.isRunning) {
      queue.stopDispatcher();
    } else {
      queue.startDispatcher(Number(rateSlider.value), handleDispatch);
    }
  });

  clearQueueBtn.addEventListener('click', () => {
    queue.clear();
  });

  rateSlider.addEventListener('input', () => {
    queue.setDispatchRate(Number(rateSlider.value));
  });

  // Periodic UI token refill refresh so token bar reflects continuous refill smoothly
  setInterval(() => {
    renderMetrics(queue.getMetrics());
  }, 120);

  // Seed initial demo events and start dispatcher
  queue.startDispatcher(Number(rateSlider.value), handleDispatch);
  queue.enqueue('STAGE_ALPHA_LIGHTING_INIT', 'high');
  queue.enqueue('GATE_SCANNER_SYNC_01', 'normal');
  queue.enqueue('TELEMETRY_ARCHIVE_FLUSH', 'low');
  renderAll();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFestivalPriorityQueueUI);
  } else {
    initFestivalPriorityQueueUI();
  }
}
