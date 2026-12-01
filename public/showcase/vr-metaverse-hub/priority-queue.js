/**
 * VR Metaverse Hub - Binary Heap Priority Event Queue & Backpressure Dispatcher
 * Issue #4184 - NSoC '26 Level 3 Feature
 *
 * Implements an in-memory priority queue using binary max-heap (or min-heap),
 * strict FIFO tie-breaking for equal priority items, token-bucket dispatch pacing,
 * and real-time backpressure queue telemetry.
 */

export const PRIORITY_MAP = Object.freeze({
  urgent: 4,
  high: 3,
  normal: 2,
  low: 1
});

export const PRIORITY_LABELS = Object.freeze({
  4: 'Urgent',
  3: 'High',
  2: 'Normal',
  1: 'Low'
});

export class VrMetaverseHubPriorityQueue {
  #heap = [];
  #sequence = 0;
  #listeners = new Set();
  #history = [];
  #dispatcherTimer = null;
  #isDispatching = false;
  #rateLimitMs = 250;
  #tokens = 1;
  #bucketCapacity = 1;
  #lastRefillAt = 0;
  #enqueuedCount = 0;
  #dispatchedCount = 0;
  #droppedCount = 0;
  #peakDepth = 0;
  #totalWaitMs = 0;
  #mode = 'max';
  #maxCapacity = 32;
  #highWaterMark = 24;

  /**
   * @param {Object} [options]
   * @param {'max'|'min'} [options.mode='max'] - Binary heap ordering mode ('max' prioritizes higher numeric rank)
   * @param {number} [options.maxCapacity=32] - Maximum queue depth before backpressure drops incoming events
   * @param {number} [options.highWaterMark=24] - Queue depth threshold activating elevated backpressure status
   * @param {number} [options.bucketCapacity=1] - Token bucket capacity for burst handling
   * @param {number} [options.maxHistory=50] - Maximum processed event items retained in history
   * @param {() => number} [options.now] - Clock function returning timestamp in milliseconds
   */
  constructor(options = {}) {
    const mode = options.mode ?? 'max';
    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError('Heap mode must be "max" or "min".');
    }

    const maxCapacity = options.maxCapacity ?? 32;
    if (maxCapacity !== Infinity && (!Number.isInteger(maxCapacity) || maxCapacity < 1)) {
      throw new RangeError('maxCapacity must be a positive integer or Infinity.');
    }

    const highWaterMark = options.highWaterMark ?? Math.min(24, Math.floor(maxCapacity * 0.75));
    if (!Number.isFinite(highWaterMark) || highWaterMark < 1) {
      throw new RangeError('highWaterMark must be a positive number >= 1.');
    }

    const bucketCapacity = options.bucketCapacity ?? 1;
    if (!Number.isFinite(bucketCapacity) || bucketCapacity < 1) {
      throw new RangeError('bucketCapacity must be a finite number >= 1.');
    }

    const now = options.now ?? (() => Date.now());
    if (typeof now !== 'function') {
      throw new TypeError('now option must be a function.');
    }

    this.#mode = mode;
    this.#maxCapacity = maxCapacity;
    this.#highWaterMark = highWaterMark;
    this.#bucketCapacity = bucketCapacity;
    this.#tokens = bucketCapacity;
    this.maxHistory = Number.isInteger(options.maxHistory) && options.maxHistory > 0 ? options.maxHistory : 50;
    this._now = now;
    this.#lastRefillAt = this._now();
  }

  get mode() {
    return this.#mode;
  }

  get maxCapacity() {
    return this.#maxCapacity;
  }

  get highWaterMark() {
    return this.#highWaterMark;
  }

  get bucketCapacity() {
    return this.#bucketCapacity;
  }

  get size() {
    return this.#heap.length;
  }

  /**
   * Compatibility size method
   * @returns {number}
   */
  sizeMethod() {
    return this.#heap.length;
  }

  get depth() {
    return this.#heap.length;
  }

  isEmpty() {
    return this.#heap.length === 0;
  }

  /**
   * Resolves a priority value (string or number) to a normalized priority number and label.
   * @param {number|string} [priority='normal']
   * @returns {{ value: number, label: string }}
   */
  static resolvePriority(priority = 'normal') {
    if (typeof priority === 'string') {
      const normalized = priority.trim().toLowerCase();
      const mapped = PRIORITY_MAP[normalized];
      if (mapped === undefined) {
        throw new TypeError(`Unknown priority rank string: "${priority}". Allowed: urgent, high, normal, low.`);
      }
      return {
        value: mapped,
        label: PRIORITY_LABELS[mapped] || 'Normal'
      };
    }

    if (typeof priority === 'number') {
      if (!Number.isFinite(priority)) {
        throw new TypeError('Priority number must be a finite number.');
      }
      const rounded = Math.round(priority);
      return {
        value: priority,
        label: PRIORITY_LABELS[rounded] || `P${priority}`
      };
    }

    throw new TypeError(`Invalid priority type: expected number or string, received ${typeof priority}.`);
  }

  /**
   * Enqueues an item into the binary heap with a given priority.
   * Preserves strict FIFO ordering on identical priorities.
   * Enforces backpressure capacity: drops items if queue is saturated at maxCapacity.
   *
   * @param {*} item - Task payload
   * @param {number|string} [priority='normal'] - Priority rank or numeric weight
   * @returns {Object|null} The enqueued entry, or null if dropped by backpressure
   */
  enqueue(item, priority = 'normal') {
    if (this.#heap.length >= this.#maxCapacity) {
      this.#droppedCount += 1;
      const dropEvent = {
        item,
        priority,
        droppedAt: this._now(),
        metrics: this.getMetrics()
      };
      this.#emit('backpressure_drop', dropEvent);
      return null;
    }

    const resolved = VrMetaverseHubPriorityQueue.resolvePriority(priority);
    this.#sequence += 1;

    const entry = {
      id: `vr-evt-${this.#sequence}`,
      item,
      priority: resolved.value,
      rank: resolved.label,
      order: this.#sequence,
      createdAt: this._now(),
      dispatchedAt: null,
      waitMs: 0
    };

    this.#heap.push(entry);
    this.#siftUp(this.#heap.length - 1);

    this.#enqueuedCount += 1;
    if (this.#heap.length > this.#peakDepth) {
      this.#peakDepth = this.#heap.length;
    }

    this.#emit('enqueue', { entry, metrics: this.getMetrics() });
    return entry;
  }

  /**
   * Dequeues the highest-priority item (or lowest in min-heap mode).
   * FIFO tie-breaking is strictly preserved on identical priorities.
   *
   * @returns {Object|null} The dequeued entry object, or null if empty
   */
  dequeue() {
    if (this.#heap.length === 0) {
      return null;
    }

    const root = this.#heap[0];
    const last = this.#heap.pop();

    if (this.#heap.length > 0) {
      this.#heap[0] = last;
      this.#siftDown(0);
    }

    const now = this._now();
    root.dispatchedAt = now;
    root.waitMs = Math.max(0, now - root.createdAt);
    this.#totalWaitMs += root.waitMs;
    this.#dispatchedCount += 1;

    this.#history.unshift(root);
    if (this.#history.length > this.maxHistory) {
      this.#history.pop();
    }

    this.#emit('dequeue', { entry: root, metrics: this.getMetrics() });
    return root;
  }

  /**
   * Peeks at the highest-priority item without removing it.
   *
   * @returns {Object|null} The top entry, or null if empty
   */
  peek() {
    if (this.#heap.length === 0) {
      return null;
    }
    return { ...this.#heap[0] };
  }

  /**
   * Clears all items currently in the heap.
   */
  clear() {
    this.#heap = [];
    this.#emit('clear', { metrics: this.getMetrics() });
  }

  /**
   * Switches heap mode between 'max' and 'min' and re-heapifies in O(n).
   * @param {'max'|'min'} nextMode
   */
  setMode(nextMode) {
    if (nextMode !== 'max' && nextMode !== 'min') {
      throw new RangeError('Mode must be "max" or "min".');
    }
    if (this.#mode === nextMode) {
      return;
    }
    this.#mode = nextMode;
    // Re-heapify all non-leaf nodes downwards
    for (let i = Math.floor(this.#heap.length / 2) - 1; i >= 0; i--) {
      this.#siftDown(i);
    }
    this.#emit('mode_change', { mode: this.#mode, metrics: this.getMetrics() });
  }

  /**
   * Returns a copy of the heap items sorted by priority order without mutating internal heap.
   * @returns {Array<Object>}
   */
  getSortedSnapshot() {
    const clone = [...this.#heap];
    clone.sort((a, b) => (this.#compare(a, b) ? -1 : 1));
    return clone.map((entry) => ({ ...entry }));
  }

  /**
   * Returns a clone of the internal heap array.
   * @returns {Array<Object>}
   */
  toArray() {
    return this.#heap.map((entry) => ({ ...entry }));
  }

  /**
   * Returns recent processed event history entries.
   * @returns {Array<Object>}
   */
  getHistory() {
    return [...this.#history];
  }

  /**
   * Computes comprehensive backpressure and queue metrics.
   * @returns {Object}
   */
  getMetrics() {
    const depth = this.#heap.length;
    const refCapacity = Number.isFinite(this.#maxCapacity) ? this.#maxCapacity : this.#highWaterMark;
    const utilization = Math.min(1, depth / refCapacity);

    let backpressureLevel = 'nominal';
    if (depth >= this.#maxCapacity) {
      backpressureLevel = 'saturated';
    } else if (depth >= this.#highWaterMark) {
      backpressureLevel = 'elevated';
    }

    const avgWaitMs = this.#dispatchedCount > 0 ? Math.round(this.#totalWaitMs / this.#dispatchedCount) : 0;

    return {
      depth,
      size: depth,
      maxCapacity: this.#maxCapacity,
      highWaterMark: this.#highWaterMark,
      enqueuedCount: this.#enqueuedCount,
      dispatchedCount: this.#dispatchedCount,
      droppedCount: this.#droppedCount,
      peakDepth: this.#peakDepth,
      avgWaitMs,
      totalWaitMs: this.#totalWaitMs,
      utilization,
      backpressureLevel,
      tokens: Number(this.#tokens.toFixed(2)),
      bucketCapacity: this.#bucketCapacity,
      isDispatching: this.#isDispatching,
      rateLimitMs: this.#rateLimitMs,
      mode: this.#mode
    };
  }

  /**
   * Starts an asynchronous rate-controlled event dispatcher with token-bucket pacing.
   *
   * @param {number} rateLimitMs - Interval in milliseconds between token refills / dispatches
   * @param {Function} handler - Callback invoked with (entry) or async handler
   * @param {Object} [options]
   * @param {number} [options.bucketCapacity] - Optional token bucket capacity override
   * @param {number} [options.initialTokens] - Starting token count
   * @returns {{ stop: Function, isRunning: Function }} Controller handle
   */
  startDispatcher(rateLimitMs, handler, options = {}) {
    if (typeof rateLimitMs !== 'number' || !Number.isFinite(rateLimitMs) || rateLimitMs <= 0) {
      throw new RangeError('rateLimitMs must be a positive finite number.');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('Dispatcher handler must be a function.');
    }

    this.stopDispatcher();

    this.#rateLimitMs = rateLimitMs;
    if (options.bucketCapacity !== undefined) {
      const cap = Number(options.bucketCapacity);
      if (Number.isFinite(cap) && cap >= 1) {
        this.#bucketCapacity = cap;
      }
    }

    this.#tokens = options.initialTokens !== undefined && Number.isFinite(Number(options.initialTokens))
      ? Math.min(this.#bucketCapacity, Math.max(0, Number(options.initialTokens)))
      : this.#bucketCapacity;

    this.#lastRefillAt = this._now();
    this.#isDispatching = true;

    const tickInterval = Math.max(10, Math.min(50, Math.floor(rateLimitMs / 2)));

    const tick = async () => {
      if (!this.#isDispatching) {
        return;
      }

      const now = this._now();
      const elapsed = now - this.#lastRefillAt;

      // Refill tokens according to elapsed time and rateLimitMs
      if (elapsed > 0) {
        const tokensToAdd = elapsed / this.#rateLimitMs;
        this.#tokens = Math.min(this.#bucketCapacity, this.#tokens + tokensToAdd);
        this.#lastRefillAt = now;
      }

      // If at least one token is available and queue has elements, dispatch
      while (this.#isDispatching && this.#tokens >= 1 && this.#heap.length > 0) {
        this.#tokens -= 1;
        const entry = this.dequeue();
        if (entry) {
          try {
            await handler(entry, entry.item);
          } catch (err) {
            console.error('Dispatcher handler threw error:', err);
          }
        }
      }

      this.#emit('metrics_tick', { metrics: this.getMetrics() });
    };

    this.#dispatcherTimer = setInterval(tick, tickInterval);
    this.#emit('dispatcher_start', { rateLimitMs: this.#rateLimitMs, metrics: this.getMetrics() });

    return {
      stop: () => this.stopDispatcher(),
      isRunning: () => this.#isDispatching
    };
  }

  /**
   * Stops the active dispatcher timer.
   */
  stopDispatcher() {
    if (this.#dispatcherTimer !== null) {
      clearInterval(this.#dispatcherTimer);
      this.#dispatcherTimer = null;
    }
    this.#isDispatching = false;
    this.#emit('dispatcher_stop', { metrics: this.getMetrics() });
  }

  /**
   * Subscribes a listener callback to queue lifecycle events.
   * @param {Function} callback
   * @returns {() => void} Unsubscribe function
   */
  subscribe(callback) {
    if (typeof callback === 'function') {
      this.#listeners.add(callback);
      return () => this.#listeners.delete(callback);
    }
    return () => {};
  }

  #emit(event, data) {
    for (const listener of this.#listeners) {
      try {
        listener(event, data);
      } catch (err) {
        console.error('Priority queue listener error:', err);
      }
    }
  }

  /**
   * Returns true if node `a` has higher scheduling precedence than node `b`.
   * For equal priorities, the lower insertion order (FIFO) wins.
   */
  #compare(a, b) {
    if (a.priority !== b.priority) {
      return this.#mode === 'max' ? a.priority > b.priority : a.priority < b.priority;
    }
    // Strict FIFO tie-breaker: smaller insertion sequence order wins
    return a.order < b.order;
  }

  #siftUp(index) {
    let currentIdx = index;
    while (currentIdx > 0) {
      const parentIdx = Math.floor((currentIdx - 1) / 2);
      if (this.#compare(this.#heap[currentIdx], this.#heap[parentIdx])) {
        const temp = this.#heap[currentIdx];
        this.#heap[currentIdx] = this.#heap[parentIdx];
        this.#heap[parentIdx] = temp;
        currentIdx = parentIdx;
      } else {
        break;
      }
    }
  }

  #siftDown(index) {
    let currentIdx = index;
    const length = this.#heap.length;

    while (true) {
      const leftIdx = 2 * currentIdx + 1;
      const rightIdx = 2 * currentIdx + 2;
      let targetIdx = currentIdx;

      if (leftIdx < length && this.#compare(this.#heap[leftIdx], this.#heap[targetIdx])) {
        targetIdx = leftIdx;
      }

      if (rightIdx < length && this.#compare(this.#heap[rightIdx], this.#heap[targetIdx])) {
        targetIdx = rightIdx;
      }

      if (targetIdx !== currentIdx) {
        const temp = this.#heap[currentIdx];
        this.#heap[currentIdx] = this.#heap[targetIdx];
        this.#heap[targetIdx] = temp;
        currentIdx = targetIdx;
      } else {
        break;
      }
    }
  }
}

/* --- Browser Interactive Controller --- */
if (typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    const queue = new VrMetaverseHubPriorityQueue({
      mode: 'max',
      maxCapacity: 30,
      highWaterMark: 22,
      bucketCapacity: 2
    });

    const alertBanner = document.getElementById('backpressure-alert');
    const depthLabel = document.getElementById('queue-depth-label');
    const bpBadge = document.getElementById('backpressure-badge');
    const depthBar = document.getElementById('queue-depth-bar');
    const tokenLabel = document.getElementById('token-label');
    const tokenBar = document.getElementById('token-bucket-bar');

    const metricEnqueued = document.getElementById('metric-enqueued');
    const metricDispatched = document.getElementById('metric-dispatched');
    const metricDropped = document.getElementById('metric-dropped');
    const metricWait = document.getElementById('metric-wait');

    const enqueueForm = document.getElementById('enqueue-form');
    const payloadInput = document.getElementById('event-payload');
    const prioritySelect = document.getElementById('event-priority');
    const presetSelect = document.getElementById('preset-select');
    const burstBtn = document.getElementById('burst-btn');
    const clearBtn = document.getElementById('clear-queue-btn');

    const rateSlider = document.getElementById('rate-slider');
    const rateValue = document.getElementById('rate-value');
    const toggleDispatcherBtn = document.getElementById('toggle-dispatcher-btn');
    const manualDequeueBtn = document.getElementById('manual-dequeue-btn');

    const heapPreviewList = document.getElementById('heap-preview-list');
    const processedFeedList = document.getElementById('processed-feed-list');

    let currentRateMs = Number(rateSlider?.value || 350);

    const updateUI = () => {
      const m = queue.getMetrics();

      if (depthLabel) {
        const pct = Math.round(m.utilization * 100);
        depthLabel.textContent = `${m.depth} / ${m.maxCapacity} (${pct}%)`;
      }

      if (bpBadge) {
        bpBadge.className = `bp-status bp-${m.backpressureLevel}`;
        bpBadge.textContent = m.backpressureLevel.toUpperCase();
      }

      if (depthBar) {
        const pct = Math.min(100, Math.round((m.depth / m.maxCapacity) * 100));
        depthBar.style.width = `${pct}%`;
        depthBar.setAttribute('data-level', m.backpressureLevel);
      }

      if (tokenLabel && tokenBar) {
        tokenLabel.textContent = `${m.tokens.toFixed(1)} / ${m.bucketCapacity} tokens`;
        const tokenPct = Math.min(100, Math.round((m.tokens / m.bucketCapacity) * 100));
        tokenBar.style.width = `${tokenPct}%`;
      }

      if (metricEnqueued) metricEnqueued.textContent = m.enqueuedCount;
      if (metricDispatched) metricDispatched.textContent = m.dispatchedCount;
      if (metricDropped) metricDropped.textContent = m.droppedCount;
      if (metricWait) metricWait.textContent = `${m.avgWaitMs} ms`;

      if (alertBanner) {
        if (m.backpressureLevel === 'saturated') {
          alertBanner.hidden = false;
          alertBanner.textContent = `⚠️ BACKPRESSURE SATURATION DETECTED: Queue at capacity (${m.depth}/${m.maxCapacity}). New events dropped!`;
        } else if (m.droppedCount > 0 && m.backpressureLevel === 'elevated') {
          alertBanner.hidden = false;
          alertBanner.textContent = `⚠️ Backpressure Elevated: Queue depth near high-water mark (${m.depth}/${m.maxCapacity}). Pacing dispatcher.`;
        } else {
          alertBanner.hidden = true;
        }
      }

      renderHeapPreview();
    };

    const renderHeapPreview = () => {
      if (!heapPreviewList) return;
      const snapshot = queue.getSortedSnapshot();
      heapPreviewList.innerHTML = '';

      if (snapshot.length === 0) {
        heapPreviewList.innerHTML = '<li class="empty-state">No events pending in binary heap.</li>';
        return;
      }

      snapshot.slice(0, 15).forEach((entry, idx) => {
        const li = document.createElement('li');
        li.className = 'stream-item';
        const rankKey = String(entry.rank).toLowerCase();
        li.innerHTML = `
          <div class="stream-main">
            <span class="stream-pos">#${idx + 1}</span>
            <span class="priority-badge ${rankKey}">${entry.rank}</span>
            <span class="stream-payload">${escapeHtml(String(entry.item))}</span>
          </div>
          <span class="stream-meta">${entry.id} (P${entry.priority})</span>
        `;
        heapPreviewList.appendChild(li);
      });
    };

    const renderProcessedCard = (entry) => {
      if (!processedFeedList) return;

      const empty = processedFeedList.querySelector('.empty-state');
      if (empty) empty.remove();

      const li = document.createElement('li');
      li.className = 'stream-item processed-card';
      const rankKey = String(entry.rank).toLowerCase();
      li.innerHTML = `
        <div class="stream-main">
          <span class="priority-badge ${rankKey}">${entry.rank}</span>
          <span class="stream-payload">${escapeHtml(String(entry.item))}</span>
        </div>
        <div class="stream-details">
          <span class="stream-meta">${entry.id}</span>
          <span class="stream-meta latency-tag">⚡ ${entry.waitMs}ms wait</span>
        </div>
      `;

      processedFeedList.insertBefore(li, processedFeedList.firstChild);

      // Keep maximum 20 visible in UI feed
      while (processedFeedList.children.length > 20) {
        processedFeedList.removeChild(processedFeedList.lastChild);
      }
    };

    const escapeHtml = (str) =>
      str.replace(/[&<>'"]/g, (tag) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
      }[tag] || tag));

    // Subscribe queue updates to UI
    queue.subscribe((evt, data) => {
      if (evt === 'dequeue' && data.entry) {
        renderProcessedCard(data.entry);
      }
      updateUI();
    });

    // Enqueue form submission
    enqueueForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const payload = payloadInput?.value.trim();
      if (!payload) return;
      const priority = prioritySelect?.value || 'normal';
      queue.enqueue(payload, priority);
      if (payloadInput) {
        payloadInput.value = '';
        payloadInput.focus();
      }
    });

    // Preset select quick fill
    presetSelect?.addEventListener('change', () => {
      if (!presetSelect.value) return;
      const [text, prio] = presetSelect.value.split('|');
      if (payloadInput) payloadInput.value = text;
      if (prioritySelect) prioritySelect.value = prio;
      presetSelect.selectedIndex = 0;
    });

    // Simulate Burst (+6 tasks)
    burstBtn?.addEventListener('click', () => {
      const burstTasks = [
        ['Urgent Kinematic Frame Sync', 'urgent'],
        ['Spatial Raycast Audio Reflection', 'high'],
        ['Physics Collision Boundary Tick', 'high'],
        ['Avatar Eye-Tracking Pupil Gaze', 'normal'],
        ['Haptic Rumble Waveform Packet', 'urgent'],
        ['LOD Octree Background Prefetch', 'low']
      ];
      burstTasks.forEach(([task, prio]) => queue.enqueue(task, prio));
    });

    // Clear Heap
    clearBtn?.addEventListener('click', () => {
      queue.clear();
    });

    // Rate slider input
    rateSlider?.addEventListener('input', () => {
      currentRateMs = Number(rateSlider.value);
      if (rateValue) rateValue.textContent = `${currentRateMs} ms`;
      if (dispatcherController?.isRunning()) {
        dispatcherController = queue.startDispatcher(currentRateMs, async () => {
          // Processed through dequeue subscriber
        });
      }
    });

    // Manual Dequeue button
    manualDequeueBtn?.addEventListener('click', () => {
      queue.dequeue();
    });

    // Toggle dispatcher button
    let dispatcherController = queue.startDispatcher(currentRateMs, async () => {
      // Async event handling handled via subscription
    });

    toggleDispatcherBtn?.addEventListener('click', () => {
      if (dispatcherController.isRunning()) {
        dispatcherController.stop();
        toggleDispatcherBtn.textContent = 'Resume Dispatcher';
        toggleDispatcherBtn.classList.remove('btn-running');
        toggleDispatcherBtn.classList.add('btn-paused');
      } else {
        dispatcherController = queue.startDispatcher(currentRateMs, async () => {});
        toggleDispatcherBtn.textContent = 'Pause Dispatcher';
        toggleDispatcherBtn.classList.remove('btn-paused');
        toggleDispatcherBtn.classList.add('btn-running');
      }
      updateUI();
    });

    // Initial render
    updateUI();
  });
}
