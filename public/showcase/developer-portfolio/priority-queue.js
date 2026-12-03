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

export const PRIORITY_LABELS = Object.freeze({
  4: 'Urgent',
  3: 'High',
  2: 'Normal',
  1: 'Low',
});

/**
 * Normalize numeric or named priority ranks into finite numeric scores.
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
    throw new TypeError('Priority must be a finite number or valid priority label.');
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

/**
 * In-memory binary heap priority queue with strict FIFO tie-breaking,
 * token-bucket rate-controlled dispatcher, and backpressure queue metrics.
 */
export class DeveloperPortfolioPriorityQueue {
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
  #droppedCount = 0;
  #failedCount = 0;
  #peakDepth = 0;
  #totalWaitMs = 0;
  #waitSamples = 0;

  #handler = null;
  #running = false;
  #processing = false;
  #timerId = null;
  #dispatcherGen = 0;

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
   * @param {(fn: Function, delay: number) => any} [options.setTimer]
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
      setTimer = (fn, delay) => setTimeout(fn, delay),
      clearTimer = (id) => clearTimeout(id),
    } = options;

    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError(`Invalid heap mode "${mode}". Expected "max" or "min".`);
    }
    if (maxCapacity !== Infinity && (!Number.isInteger(maxCapacity) || maxCapacity < 1)) {
      throw new RangeError('maxCapacity must be a positive integer or Infinity.');
    }
    if (
      typeof highWaterMark !== 'number' ||
      !Number.isFinite(highWaterMark) ||
      highWaterMark <= 0 ||
      highWaterMark > 1
    ) {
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

  /**
   * Switch heap ordering mode ('max' or 'min') and re-heapify existing entries in O(n).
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
   * Insert an item into the priority queue.
   * Returns the new queue size when accepted, or false when dropped under backpressure.
   * @param {*} item
   * @param {number|string} [priority=0]
   * @returns {number|false}
   */
  enqueue(item, priority = 0) {
    const score = normalizePriority(priority, this.#mode);

    if (this.#heap.length >= this.#maxCapacity) {
      this.#droppedCount += 1;
      const errMsg = `Queue capacity (${this.#maxCapacity}) saturated; backpressure dropped event.`;
      this.#emit('drop', { item, priority: score, reason: 'BACKPRESSURE_SATURATED' });
      if (this.#throwOnOverflow) {
        throw new RangeError(errMsg);
      }
      return false;
    }

    const seq = ++this.#sequence;
    const entry = {
      id: `EV-${String(seq).padStart(4, '0')}`,
      item,
      priority: score,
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
   * Inspect the highest-priority internal entry metadata without removing it.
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
   * Clear all pending items from the heap.
   * @returns {number} Count of cleared items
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
   * Reset cumulative metrics counters.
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
   * @param {number} rateLimitMs
   * @param {(item: *, meta: object) => any} handler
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

    this.#dispatcherGen += 1;
    this.#rateLimitMs = rateLimitMs;
    this.#handler = handler;
    this.#running = true;
    this.#lastRefillAt = this.#now();

    this.#emit('dispatcher', { running: true, rateLimitMs: this.#rateLimitMs });
    this.#scheduleNext();
    return this;
  }

  /**
   * Update dispatch pacing interval while preserving queue and dispatcher state.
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
   * Stop the rate-controlled dispatcher and cancel any pending timer.
   * @returns {boolean}
   */
  stopDispatcher() {
    if (!this.#running && this.#timerId === null) {
      return false;
    }
    this.#dispatcherGen += 1;
    this.#running = false;
    if (this.#timerId !== null) {
      this.#clearTimer(this.#timerId);
      this.#timerId = null;
    }
    this.#emit('dispatcher', { running: false, rateLimitMs: this.#rateLimitMs });
    return true;
  }

  /**
   * Subscribe to queue and dispatcher lifecycle updates.
   * @param {(event: string, detail: any, metrics: object) => void} listener
   * @returns {() => void}
   */
  subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Subscriber listener must be a function.');
    }
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Compute current backpressure and token-bucket telemetry metrics.
   * @returns {object}
   */
  getMetrics() {
    this.#refillTokens();
    const depth = this.#heap.length;
    const isBounded = Number.isFinite(this.#maxCapacity);
    const utilization = isBounded ? depth / this.#maxCapacity : 0;

    let backpressureLevel = 'NOMINAL';
    if (isBounded) {
      if (depth >= this.#maxCapacity) {
        backpressureLevel = 'SATURATED';
      } else if (utilization >= 0.9) {
        backpressureLevel = 'CRITICAL';
      } else if (utilization >= this.#highWaterMark) {
        backpressureLevel = 'ELEVATED';
      }
    }

    return {
      depth,
      maxCapacity: this.#maxCapacity,
      utilization,
      mode: this.#mode,
      backpressureLevel,
      enqueuedCount: this.#enqueuedCount,
      dequeuedCount: this.#dequeuedCount,
      droppedCount: this.#droppedCount,
      failedCount: this.#failedCount,
      peakDepth: this.#peakDepth,
      tokens: Number(this.#tokens.toFixed(3)),
      bucketCapacity: this.#bucketCapacity,
      rateLimitMs: this.#rateLimitMs,
      throughputPerSec: Number((1000 / this.#rateLimitMs).toFixed(2)),
      dispatcherRunning: this.#running,
      avgWaitMs: this.#waitSamples > 0 ? Number((this.#totalWaitMs / this.#waitSamples).toFixed(2)) : 0,
    };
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

    const waitMs = Math.max(0, this.#now() - top.enqueuedAt);
    this.#dequeuedCount += 1;
    this.#totalWaitMs += waitMs;
    this.#waitSamples += 1;

    const result = { ...top, waitMs };
    this.#emit('dequeue', { entry: result });
    return result;
  }

  #compare(a, b) {
    if (a.priority !== b.priority) {
      return this.#mode === 'min' ? a.priority - b.priority : b.priority - a.priority;
    }
    return a.seq - b.seq;
  }

  #siftUp(index) {
    let idx = index;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.#compare(this.#heap[idx], this.#heap[parent]) < 0) {
        [this.#heap[idx], this.#heap[parent]] = [this.#heap[parent], this.#heap[idx]];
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
      const left = 2 * idx + 1;
      const right = 2 * idx + 2;
      let best = idx;

      if (left < len && this.#compare(this.#heap[left], this.#heap[best]) < 0) {
        best = left;
      }
      if (right < len && this.#compare(this.#heap[right], this.#heap[best]) < 0) {
        best = right;
      }
      if (best === idx) {
        break;
      }
      [this.#heap[idx], this.#heap[best]] = [this.#heap[best], this.#heap[idx]];
      idx = best;
    }
  }

  #refillTokens() {
    const current = this.#now();
    const elapsed = Math.max(0, current - this.#lastRefillAt);
    if (elapsed > 0) {
      this.#tokens = Math.min(this.#bucketCapacity, this.#tokens + elapsed / this.#rateLimitMs);
      this.#lastRefillAt = current;
    }
  }

  #scheduleNext() {
    if (!this.#running || this.#processing || this.#timerId !== null || this.#heap.length === 0) {
      return;
    }
    this.#refillTokens();
    const delay =
      this.#tokens >= 1 ? 0 : Math.max(1, Math.ceil((1 - this.#tokens) * this.#rateLimitMs));

    const gen = this.#dispatcherGen;
    this.#timerId = this.#setTimer(() => {
      if (gen !== this.#dispatcherGen) return;
      this.#timerId = null;
      void this.#tick(gen);
    }, delay);
  }

  async #tick(gen) {
    if (gen !== this.#dispatcherGen || !this.#running || this.#processing || this.#heap.length === 0) {
      return;
    }

    this.#refillTokens();
    if (this.#tokens < 1) {
      this.#scheduleNext();
      return;
    }

    this.#processing = true;
    const entry = this.#popEntry();
    if (!entry) {
      this.#processing = false;
      return;
    }

    this.#tokens = Math.max(0, this.#tokens - 1);
    const dispatchedAt = Date.now();
    const meta = {
      id: entry.id,
      priority: entry.priority,
      tier: getPriorityTier(entry.priority, this.#mode),
      seq: entry.seq,
      waitMs: entry.waitMs,
      dispatchedAt,
      remainingDepth: this.#heap.length,
    };

    try {
      await this.#handler(entry.item, meta);
      this.#emit('dispatched', { entry, meta });
    } catch (error) {
      this.#failedCount += 1;
      this.#emit('error', { entry, meta, error });
    } finally {
      this.#processing = false;
      if (gen === this.#dispatcherGen && this.#running && this.#heap.length > 0) {
        this.#scheduleNext();
      }
    }
  }

  #emit(event, detail) {
    if (this.#listeners.size === 0) return;
    const metrics = this.getMetrics();
    for (const listener of this.#listeners) {
      try {
        listener(event, detail, metrics);
      } catch {
        // Isolate subscriber errors from queue integrity.
      }
    }
  }
}

/* ==========================================================
   Browser Showcase Controller
   ========================================================== */

const PRESET_EVENTS = [
  { payload: 'KERNEL_PANIC_DUMP — eBPF ring-buffer overflow on eth0', priority: 4 },
  { payload: 'WASM_SANDBOX_OOM — Runtime worker #04 heap limit reached', priority: 4 },
  { payload: 'MESH_ROUTE_REBUILD — Raft leader election term #19', priority: 3 },
  { payload: 'CRATE_BUILD_FAIL — cargo test --release linkage error', priority: 3 },
  { payload: 'TELEMETRY_FLUSH — Prometheus scrape window 15s', priority: 2 },
  { payload: 'CI_ARTIFACT_SYNC — Docker layer cache push sha256:9f2a', priority: 2 },
  { payload: 'DEPENDENCY_AUDIT — cargo-audit advisory DB refresh', priority: 1 },
  { payload: 'PORTFOLIO_SNAPSHOT — Static edge CDN warm-up', priority: 1 },
];

function formatPriorityBadge(priority, mode) {
  const tier = getPriorityTier(priority, mode);
  const label = tier.charAt(0).toUpperCase() + tier.slice(1);
  return { tier, label };
}

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function mountPriorityQueueShowcase() {
  const root = document.querySelector('[data-priority-queue-app]');
  if (!root) return;

  const MAX_CAPACITY = 20;
  const FEED_LIMIT = 24;

  const queue = new DeveloperPortfolioPriorityQueue({
    mode: 'max',
    maxCapacity: MAX_CAPACITY,
    highWaterMark: 0.7,
    bucketCapacity: 1,
    initialTokens: 1,
  });

  const el = {
    form: document.getElementById('enqueueForm'),
    payloadInput: document.getElementById('eventPayload'),
    prioritySelect: document.getElementById('priorityRank'),
    burstBtn: document.getElementById('burstBtn'),
    clearQueueBtn: document.getElementById('clearQueueBtn'),
    toggleDispatcherBtn: document.getElementById('toggleDispatcherBtn'),
    modeMaxBtn: document.getElementById('modeMaxBtn'),
    modeMinBtn: document.getElementById('modeMinBtn'),
    rateSlider: document.getElementById('dispatchRateSlider'),
    rateDisplay: document.getElementById('rateDisplay'),
    throughputDisplay: document.getElementById('throughputDisplay'),
    dispatcherBadge: document.getElementById('dispatcherStatusBadge'),
    backpressureBadge: document.getElementById('backpressureBadge'),
    depthRatio: document.getElementById('depthRatio'),
    depthPercent: document.getElementById('depthPercent'),
    depthBar: document.getElementById('depthProgressBar'),
    depthTrack: document.getElementById('depthProgressTrack'),
    tokenBar: document.getElementById('tokenProgressBar'),
    tokenValue: document.getElementById('tokenValue'),
    metricEnqueued: document.getElementById('metricEnqueued'),
    metricDispatched: document.getElementById('metricDispatched'),
    metricDropped: document.getElementById('metricDropped'),
    metricPeak: document.getElementById('metricPeak'),
    metricWait: document.getElementById('metricWait'),
    queuedList: document.getElementById('queuedList'),
    queuedCount: document.getElementById('queuedCount'),
    processedFeed: document.getElementById('processedFeed'),
    processedCount: document.getElementById('processedCount'),
    statusNotice: document.getElementById('statusNotice'),
    presetChips: document.querySelectorAll('[data-preset-index]'),
  };

  const processedEvents = [];

  function setNotice(message, isAlert = false) {
    el.statusNotice.textContent = message;
    el.statusNotice.dataset.alert = isAlert ? 'true' : 'false';
  }

  function renderMetrics(metrics) {
    const pct = Math.min(100, Math.round(metrics.utilization * 100));
    el.depthRatio.textContent = `${metrics.depth} / ${metrics.maxCapacity}`;
    el.depthPercent.textContent = `${pct}%`;
    el.depthBar.style.width = `${pct}%`;
    el.depthBar.dataset.level = metrics.backpressureLevel.toLowerCase();
    if (el.depthTrack) {
      el.depthTrack.setAttribute('aria-valuenow', String(metrics.depth));
      el.depthTrack.setAttribute('aria-valuemax', String(metrics.maxCapacity));
    }

    el.backpressureBadge.textContent = metrics.backpressureLevel;
    el.backpressureBadge.dataset.level = metrics.backpressureLevel.toLowerCase();

    const tokenPct = Math.min(100, Math.round((metrics.tokens / metrics.bucketCapacity) * 100));
    el.tokenBar.style.width = `${tokenPct}%`;
    el.tokenValue.textContent = `${metrics.tokens.toFixed(2)} / ${metrics.bucketCapacity}`;

    el.metricEnqueued.textContent = String(metrics.enqueuedCount);
    el.metricDispatched.textContent = String(metrics.dequeuedCount);
    el.metricDropped.textContent = String(metrics.droppedCount);
    el.metricPeak.textContent = String(metrics.peakDepth);
    el.metricWait.textContent = `${metrics.avgWaitMs.toFixed(1)} ms`;

    el.dispatcherBadge.textContent = metrics.dispatcherRunning
      ? 'DISPATCHER ACTIVE'
      : 'DISPATCHER PAUSED';
    el.dispatcherBadge.dataset.state = metrics.dispatcherRunning ? 'active' : 'paused';
    el.toggleDispatcherBtn.textContent = metrics.dispatcherRunning
      ? 'Pause Dispatcher'
      : 'Resume Dispatcher';
  }

  function renderQueuedHeap() {
    const snapshot = queue.getHeapSnapshot();
    el.queuedCount.textContent = String(snapshot.length);
    el.queuedList.textContent = '';

    if (snapshot.length === 0) {
      el.queuedList.appendChild(
        createEl('li', 'empty-state', 'Heap empty — enqueue events to observe O(log n) priority ordering.'),
      );
      return;
    }

    const fragment = document.createDocumentFragment();
    snapshot.forEach((entry, idx) => {
      const { tier, label } = formatPriorityBadge(entry.priority, queue.mode);
      const li = createEl('li', 'heap-item');
      li.dataset.tier = tier;

      const rank = createEl('span', 'heap-rank', `#${idx + 1}`);
      const badge = createEl('span', `priority-badge badge-${tier}`, `${label} (${entry.priority})`);
      const payload = createEl('span', 'heap-payload', String(entry.item));
      const seq = createEl('span', 'heap-seq', entry.id);

      li.append(rank, badge, payload, seq);
      fragment.appendChild(li);
    });
    el.queuedList.appendChild(fragment);
  }

  function renderProcessedFeed() {
    el.processedCount.textContent = String(processedEvents.length);
    el.processedFeed.textContent = '';

    if (processedEvents.length === 0) {
      el.processedFeed.appendChild(
        createEl('li', 'empty-state', 'Awaiting rate-controlled dispatches…'),
      );
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const ev of processedEvents) {
      const timeStr = new Date(ev.dispatchedAt).toLocaleTimeString([], {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const li = createEl('li', `event-card card-tier-${ev.tier}`);
      const head = createEl('div', 'event-card-head');
      const badge = createEl('span', `priority-badge badge-${ev.tier}`, `${ev.label} (${ev.priority})`);
      const meta = createEl('span', 'event-meta', `${ev.id} · wait ${ev.waitMs.toFixed(0)} ms · ${timeStr}`);
      head.append(badge, meta);

      const payload = createEl('p', 'event-payload', String(ev.item));
      li.append(head, payload);
      fragment.appendChild(li);
    }
    el.processedFeed.appendChild(fragment);
  }

  function refreshUI() {
    renderMetrics(queue.getMetrics());
    renderQueuedHeap();
    renderProcessedFeed();
  }

  function startLoop() {
    const rateMs = Number(el.rateSlider.value);
    queue.startDispatcher(rateMs, (item, meta) => {
      const { tier, label } = formatPriorityBadge(meta.priority, queue.mode);
      processedEvents.unshift({
        id: meta.id,
        item,
        priority: meta.priority,
        tier,
        label,
        waitMs: meta.waitMs,
        dispatchedAt: meta.dispatchedAt,
      });
      if (processedEvents.length > FEED_LIMIT) {
        processedEvents.length = FEED_LIMIT;
      }
    });
  }

  queue.subscribe((event, detail, metrics) => {
    renderMetrics(metrics);
    if (event === 'enqueue' || event === 'dequeue' || event === 'clear' || event === 'mode') {
      renderQueuedHeap();
    }
    if (event === 'dispatched') {
      renderProcessedFeed();
    }
    if (event === 'drop') {
      setNotice(
        `Backpressure active (${metrics.depth}/${metrics.maxCapacity}): dropped "${detail.item}".`,
        true,
      );
    }
  });

  el.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const payload = el.payloadInput.value.trim();
    if (!payload) {
      setNotice('Enter an event payload before enqueuing.', true);
      return;
    }
    const rawScore = Number(el.prioritySelect.value);
    const priority = queue.mode === 'min' ? 5 - rawScore : rawScore;
    const accepted = queue.enqueue(payload, priority);
    if (accepted !== false) {
      el.payloadInput.value = '';
      const { label } = formatPriorityBadge(priority, queue.mode);
      setNotice(`Enqueued [${label}] event at heap depth ${accepted}/${MAX_CAPACITY}.`);
    }
  });

  el.burstBtn.addEventListener('click', () => {
    let acceptedCount = 0;
    let droppedCount = 0;
    for (let i = 0; i < 10; i++) {
      const sample = PRESET_EVENTS[i % PRESET_EVENTS.length];
      const priority = queue.mode === 'min' ? 5 - sample.priority : sample.priority;
      const res = queue.enqueue(`${sample.payload} [B${i + 1}]`, priority);
      if (res === false) droppedCount += 1;
      else acceptedCount += 1;
    }
    if (droppedCount > 0) {
      setNotice(
        `Burst queued ${acceptedCount} events; backpressure shed ${droppedCount} overflow events.`,
        true,
      );
    } else {
      setNotice(`Burst queued ${acceptedCount} mixed-priority events.`);
    }
  });

  el.clearQueueBtn.addEventListener('click', () => {
    const count = queue.clear();
    setNotice(`Cleared ${count} pending event(s) from heap.`);
  });

  el.toggleDispatcherBtn.addEventListener('click', () => {
    if (queue.isRunning) {
      queue.stopDispatcher();
      setNotice('Dispatcher paused. New events will accumulate in the heap.');
    } else {
      startLoop();
      setNotice(`Dispatcher resumed at ${el.rateSlider.value} ms/event.`);
    }
  });

  function updateMode(mode) {
    queue.setMode(mode);
    el.modeMaxBtn.classList.toggle('is-active', mode === 'max');
    el.modeMinBtn.classList.toggle('is-active', mode === 'min');
    el.modeMaxBtn.setAttribute('aria-pressed', String(mode === 'max'));
    el.modeMinBtn.setAttribute('aria-pressed', String(mode === 'min'));
    setNotice(
      mode === 'max'
        ? 'Switched to Max-Heap (higher numeric score dispatches first).'
        : 'Switched to Min-Heap (lower numeric rank dispatches first).',
    );
  }

  el.modeMaxBtn.addEventListener('click', () => updateMode('max'));
  el.modeMinBtn.addEventListener('click', () => updateMode('min'));

  el.rateSlider.addEventListener('input', () => {
    const ms = Number(el.rateSlider.value);
    el.rateDisplay.textContent = `${ms} ms`;
    el.throughputDisplay.textContent = `${(1000 / ms).toFixed(2)} ev/s`;
    queue.setDispatchRate(ms);
  });

  el.presetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const idx = Number(chip.dataset.presetIndex);
      const preset = PRESET_EVENTS[idx];
      if (!preset) return;
      el.payloadInput.value = preset.payload;
      el.prioritySelect.value = String(preset.priority);
    });
  });

  // Periodic UI token refill refresh so the token bar animates smoothly
  setInterval(() => {
    renderMetrics(queue.getMetrics());
  }, 120);

  // Seed initial sample events and launch dispatcher
  startLoop();
  queue.enqueue('TELEMETRY_FLUSH — eBPF packet counter snapshot', 2);
  queue.enqueue('KERNEL_PANIC_DUMP — Ring-buffer saturation alert', 4);
  queue.enqueue('PORTFOLIO_SNAPSHOT — Static edge cache warmup', 1);
  queue.enqueue('MESH_ROUTE_REBUILD — Raft leader heartbeat sync', 3);
  refreshUI();
}

if (typeof document !== 'undefined') {
  mountPriorityQueueShowcase();
}
