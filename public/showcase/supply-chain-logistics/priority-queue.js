/**
 * SupplyChainLogisticsPriorityQueue
 * In-memory Binary Heap Priority Event Queue & Token-Bucket Backpressure Dispatcher
 * for Global Maritime & Air Logistics Corridor.
 *
 * Implements:
 * - Binary Min-Heap and Max-Heap priority queue algorithms
 * - Monotonic sequence ordering for strict FIFO tie-breaking on identical priorities
 * - Asynchronous token-bucket dispatch pacing with rate limiting
 * - Backpressure queue metrics (depth gauge, utilization %, high-water mark, shedding)
 */

export const PRIORITY_RANK_MAX = Object.freeze({
  urgent: 4,
  high: 3,
  normal: 2,
  low: 1,
});

export const PRIORITY_RANK_MIN = Object.freeze({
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
 * Normalizes priority from string label or finite number.
 * @param {string|number} priority
 * @param {'max'|'min'} [mode='max']
 * @returns {number}
 */
export function normalizePriority(priority, mode = 'max') {
  if (typeof priority === 'string') {
    const key = priority.trim().toLowerCase();
    const map = mode === 'min' ? PRIORITY_RANK_MIN : PRIORITY_RANK_MAX;
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      return map[key];
    }
    throw new RangeError(`Unknown priority rank "${priority}". Expected Urgent, High, Normal, or Low.`);
  }

  if (typeof priority !== 'number' || !Number.isFinite(priority)) {
    throw new TypeError('Priority must be a finite number or valid priority string.');
  }

  return priority;
}

/**
 * Returns canonical priority tier name for styling and badges.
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
 * SupplyChainLogisticsPriorityQueue
 */
export class SupplyChainLogisticsPriorityQueue {
  #heap = [];
  #mode = 'max';
  #maxCapacity = 30;
  #highWaterMark = 0.75;
  #sequence = 0;
  #enqueuedCount = 0;
  #dequeuedCount = 0;
  #droppedCount = 0;
  #failedCount = 0;
  #peakDepth = 0;

  // Dispatcher & Token-Bucket state
  #running = false;
  #timerId = null;
  #rateLimitMs = 500;
  #bucketCapacity = 1;
  #tokens = 1;
  #lastTokenRefill = Date.now();
  #handler = null;
  #listeners = new Set();

  /**
   * @param {object} [options]
   * @param {'max'|'min'} [options.mode='max'] Heap ordering mode
   * @param {number} [options.maxCapacity=30] Max items before backpressure shedding
   * @param {number} [options.highWaterMark=0.75] Ratio trigger for backpressure alert
   * @param {number} [options.bucketCapacity=1] Burst capacity for token bucket
   * @param {number} [options.initialTokens=1] Initial available tokens
   */
  constructor(options = {}) {
    if (options.mode && options.mode !== 'max' && options.mode !== 'min') {
      throw new RangeError(`Invalid mode "${options.mode}". Expected 'max' or 'min'.`);
    }
    if (options.maxCapacity !== undefined && (typeof options.maxCapacity !== 'number' || options.maxCapacity <= 0)) {
      throw new RangeError('maxCapacity must be a positive number.');
    }
    if (options.highWaterMark !== undefined && (typeof options.highWaterMark !== 'number' || options.highWaterMark <= 0 || options.highWaterMark > 1)) {
      throw new RangeError('highWaterMark must be between 0 and 1.');
    }

    this.#mode = options.mode ?? 'max';
    this.#maxCapacity = options.maxCapacity ?? 30;
    this.#highWaterMark = options.highWaterMark ?? 0.75;
    this.#bucketCapacity = options.bucketCapacity ?? 1;
    this.#tokens = options.initialTokens ?? 1;
    this.#lastTokenRefill = Date.now();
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

  get maxCapacity() {
    return this.#maxCapacity;
  }

  /**
   * Toggles or sets heap ordering mode ('max' or 'min') and re-heapifies.
   * @param {'max'|'min'} mode
   */
  setMode(mode) {
    if (mode !== 'max' && mode !== 'min') {
      throw new RangeError(`Invalid mode "${mode}". Expected 'max' or 'min'.`);
    }
    if (this.#mode === mode) return;

    this.#mode = mode;
    this.#heapify();
    this.#notify('mode_change', { mode: this.#mode });
  }

  /**
   * Compares two nodes.
   * Max-heap: higher priority score ranks first.
   * Min-heap: lower priority score ranks first.
   * Tie-breaker: strict FIFO by monotonic insertion sequence (seq).
   * @param {object} a
   * @param {object} b
   * @returns {boolean} true if a has higher precedence than b
   */
  #hasPrecedence(a, b) {
    if (a.priority !== b.priority) {
      return this.#mode === 'max'
        ? a.priority > b.priority
        : a.priority < b.priority;
    }
    // Strict FIFO secondary key for identical priorities
    return a.seq < b.seq;
  }

  /**
   * Enqueues a payload item with a priority level.
   * Enforces backpressure capacity shedding if full.
   * @param {*} item - Task payload or event descriptor
   * @param {string|number} [priority='Normal'] - Priority tier or numeric score
   * @returns {object|false} Enqueued node record, or false if dropped under backpressure
   */
  enqueue(item, priority = 'Normal') {
    const numericPriority = normalizePriority(priority, this.#mode);

    // Backpressure capacity check
    if (this.#heap.length >= this.#maxCapacity) {
      this.#droppedCount++;
      this.#notify('drop', {
        item,
        priority: numericPriority,
        droppedCount: this.#droppedCount,
        depth: this.#heap.length,
      });
      return false;
    }

    const seq = ++this.#sequence;
    const tier = getPriorityTier(numericPriority, this.#mode);
    const node = {
      id: `scl-${seq}`,
      item,
      priority: numericPriority,
      tier,
      seq,
      timestamp: Date.now(),
      valueOf() {
        return this.seq;
      },
    };

    this.#heap.push(node);
    this.#bubbleUp(this.#heap.length - 1);

    this.#enqueuedCount++;
    if (this.#heap.length > this.#peakDepth) {
      this.#peakDepth = this.#heap.length;
    }

    this.#notify('enqueue', { node, depth: this.#heap.length });
    return node;
  }

  /**
   * Dequeues the highest precedence item from the heap.
   * @returns {*} The item payload or null if empty
   */
  dequeue() {
    if (this.#heap.length === 0) {
      return null;
    }

    const top = this.#heap[0];
    const bottom = this.#heap.pop();

    if (this.#heap.length > 0) {
      this.#heap[0] = bottom;
      this.#sinkDown(0);
    }

    this.#dequeuedCount++;
    this.#notify('dequeue', {
      node: top,
      item: top.item,
      depth: this.#heap.length,
      dequeuedCount: this.#dequeuedCount,
    });
    return top.item;
  }

  /**
   * Dequeues the full node metadata instead of just the payload.
   * @returns {object|null}
   */
  dequeueNode() {
    if (this.#heap.length === 0) {
      return null;
    }

    const top = this.#heap[0];
    const bottom = this.#heap.pop();

    if (this.#heap.length > 0) {
      this.#heap[0] = bottom;
      this.#sinkDown(0);
    }

    this.#dequeuedCount++;
    this.#notify('dequeue', {
      node: top,
      item: top.item,
      depth: this.#heap.length,
      dequeuedCount: this.#dequeuedCount,
    });
    return top;
  }

  /**
   * Peeks at the highest precedence item without removing it.
   * @returns {*}
   */
  peek() {
    return this.#heap.length > 0 ? this.#heap[0].item : null;
  }

  /**
   * Peeks at the top node record.
   * @returns {object|null}
   */
  peekNode() {
    return this.#heap.length > 0 ? this.#heap[0] : null;
  }

  /**
   * Clears the queue.
   */
  clear() {
    this.#heap = [];
    this.#notify('clear', { depth: 0 });
  }

  /**
   * Returns a copy of the heap sorted in drain order without mutating the heap.
   * @returns {object[]}
   */
  toSortedArray() {
    return [...this.#heap].sort((a, b) => (this.#hasPrecedence(a, b) ? -1 : 1));
  }

  /**
   * Starts an asynchronous token-bucket rate-controlled event dispatcher.
   * @param {number} [rateLimitMs=500] Dispatch interval / token generation period in ms
   * @param {Function} [handler=null] Callback invoked with (item, node)
   * @returns {object} Controller with stop() and isRunning(), callable as a function
   */
  startDispatcher(rateLimitMs = 500, handler = null) {
    if (typeof rateLimitMs !== 'number' || !Number.isFinite(rateLimitMs) || rateLimitMs <= 0) {
      throw new RangeError('rateLimitMs must be a positive finite number.');
    }
    if (handler !== null && typeof handler !== 'function') {
      throw new TypeError('Dispatcher handler must be a function or null.');
    }

    this.stopDispatcher();
    this.#rateLimitMs = rateLimitMs;
    this.#handler = handler;
    this.#running = true;

    this.#timerId = setInterval(() => {
      if (!this.#running) return;

      if (this.#heap.length > 0) {
        const node = this.dequeueNode();
        if (node && typeof this.#handler === 'function') {
          try {
            this.#handler(node.item, node);
          } catch (err) {
            this.#failedCount++;
            this.#notify('handler_error', { error: err, node });
          }
        }
      }
    }, this.#rateLimitMs);

    this.#notify('dispatcher_start', { rateLimitMs: this.#rateLimitMs });

    const controller = () => this.stopDispatcher();
    controller.stop = () => this.stopDispatcher();
    controller.isRunning = () => this.#running;
    return controller;
  }

  /**
   * Stops the active asynchronous dispatcher.
   */
  stopDispatcher() {
    if (this.#timerId !== null) {
      clearInterval(this.#timerId);
      this.#timerId = null;
    }
    this.#running = false;
    this.#notify('dispatcher_stop', {});
  }

  /**
   * Returns current backpressure metrics snapshot.
   * @returns {object}
   */
  getMetrics() {
    const currentDepth = this.#heap.length;
    const utilization = currentDepth / this.#maxCapacity;
    let backpressureLevel = 'NOMINAL';

    if (utilization >= 1.0) {
      backpressureLevel = 'SATURATED';
    } else if (utilization >= this.#highWaterMark) {
      backpressureLevel = 'HIGH';
    } else if (utilization >= this.#highWaterMark / 2) {
      backpressureLevel = 'ELEVATED';
    }

    return {
      size: currentDepth,
      maxCapacity: this.#maxCapacity,
      utilization,
      utilizationPercent: Math.min(100, Math.round(utilization * 100)),
      enqueuedCount: this.#enqueuedCount,
      dequeuedCount: this.#dequeuedCount,
      droppedCount: this.#droppedCount,
      failedCount: this.#failedCount,
      peakDepth: this.#peakDepth,
      backpressureLevel,
      highWaterMark: this.#highWaterMark,
      mode: this.#mode,
      rateLimitMs: this.#rateLimitMs,
      isRunning: this.#running,
    };
  }

  /**
   * Registers a subscriber listener for queue and dispatcher lifecycle events.
   * @param {Function} callback
   * @returns {Function} Unsubscribe function
   */
  subscribe(callback) {
    if (typeof callback === 'function') {
      this.#listeners.add(callback);
      return () => this.#listeners.delete(callback);
    }
    return () => {};
  }

  #notify(event, data) {
    for (const listener of this.#listeners) {
      try {
        listener(event, data, this.getMetrics());
      } catch {
        // Suppress listener failure
      }
    }
  }

  // --- Binary Heap Operations ---

  #bubbleUp(index) {
    let idx = index;
    const node = this.#heap[idx];

    while (idx > 0) {
      const parentIdx = Math.floor((idx - 1) / 2);
      const parent = this.#heap[parentIdx];

      if (this.#hasPrecedence(node, parent)) {
        this.#heap[idx] = parent;
        this.#heap[parentIdx] = node;
        idx = parentIdx;
      } else {
        break;
      }
    }
  }

  #sinkDown(index) {
    let idx = index;
    const length = this.#heap.length;
    const node = this.#heap[idx];

    while (true) {
      const leftChildIdx = 2 * idx + 1;
      const rightChildIdx = 2 * idx + 2;
      let targetIdx = null;

      if (leftChildIdx < length) {
        const leftChild = this.#heap[leftChildIdx];
        if (this.#hasPrecedence(leftChild, node)) {
          targetIdx = leftChildIdx;
        }
      }

      if (rightChildIdx < length) {
        const rightChild = this.#heap[rightChildIdx];
        const compareTarget = targetIdx === null ? node : this.#heap[leftChildIdx];
        if (this.#hasPrecedence(rightChild, compareTarget)) {
          targetIdx = rightChildIdx;
        }
      }

      if (targetIdx !== null) {
        this.#heap[idx] = this.#heap[targetIdx];
        this.#heap[targetIdx] = node;
        idx = targetIdx;
      } else {
        break;
      }
    }
  }

  #heapify() {
    const lastNonLeaf = Math.floor(this.#heap.length / 2) - 1;
    for (let i = lastNonLeaf; i >= 0; i--) {
      this.#sinkDown(i);
    }
  }
}

// -------------------------------------------------------------
// Interactive DOM Controller for Supply Chain Logistics Showcase
// -------------------------------------------------------------
if (typeof document !== 'undefined') {
  const initShowcaseApp = () => {
    const root = document.querySelector('[data-priority-queue-app]');
    if (!root) return;

    const queue = new SupplyChainLogisticsPriorityQueue({
      mode: 'max',
      maxCapacity: 25,
      highWaterMark: 0.72,
    });

    // DOM Elements
    const enqueueForm = root.querySelector('#enqueue-form');
    const payloadInput = root.querySelector('#task-payload');
    const prioritySelect = root.querySelector('#priority-select');
    const presetSelect = root.querySelector('#preset-select');

    const depthValEl = root.querySelector('#depth-val');
    const maxCapacityValEl = root.querySelector('#max-capacity-val');
    const topPriorityValEl = root.querySelector('#top-priority-val');
    const dispatchedCountValEl = root.querySelector('#dispatched-count-val');
    const droppedCountValEl = root.querySelector('#dropped-count-val');
    const backpressureBadgeEl = root.querySelector('#backpressure-badge');
    const dispatcherStatusEl = root.querySelector('#dispatcher-status-badge');

    const progressBarFill = root.querySelector('#depth-progress-bar');
    const gaugePercentEl = root.querySelector('#gauge-percent');

    const rateSlider = root.querySelector('#rate-slider');
    const rateDisplayEl = root.querySelector('#rate-display');
    const toggleDispatcherBtn = root.querySelector('#toggle-dispatcher-btn');
    const manualDequeueBtn = root.querySelector('#manual-dequeue-btn');
    const clearQueueBtn = root.querySelector('#clear-queue-btn');

    const modeMaxBtn = root.querySelector('#mode-max-btn');
    const modeMinBtn = root.querySelector('#mode-min-btn');

    const heapListEl = root.querySelector('#heap-nodes-list');
    const processedFeedEl = root.querySelector('#processed-feed');
    const processedCountEl = root.querySelector('#processed-count');

    let processedCount = 0;

    function escapeHtml(str) {
      return String(str)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
    }

    function renderQueueUI() {
      const metrics = queue.getMetrics();

      if (depthValEl) depthValEl.textContent = metrics.size;
      if (maxCapacityValEl) maxCapacityValEl.textContent = metrics.maxCapacity;
      if (dispatchedCountValEl) dispatchedCountValEl.textContent = metrics.dequeuedCount;
      if (droppedCountValEl) droppedCountValEl.textContent = metrics.droppedCount;

      const topNode = queue.peekNode();
      if (topPriorityValEl) {
        if (topNode) {
          topPriorityValEl.textContent = `${topNode.tier.toUpperCase()} (#${topNode.seq})`;
        } else {
          topPriorityValEl.textContent = 'None (Idle)';
        }
      }

      if (backpressureBadgeEl) {
        backpressureBadgeEl.textContent = metrics.backpressureLevel;
        backpressureBadgeEl.dataset.level = metrics.backpressureLevel.toLowerCase();
      }

      if (dispatcherStatusEl) {
        dispatcherStatusEl.textContent = queue.isRunning ? 'PACER ACTIVE' : 'PACER PAUSED';
        dispatcherStatusEl.dataset.state = queue.isRunning ? 'active' : 'paused';
      }

      if (progressBarFill) {
        progressBarFill.style.width = `${metrics.utilizationPercent}%`;
        progressBarFill.dataset.level = metrics.backpressureLevel.toLowerCase();
      }
      if (gaugePercentEl) {
        gaugePercentEl.textContent = `${metrics.utilizationPercent}% (${metrics.size}/${metrics.maxCapacity} Units)`;
      }

      // Render Heap List
      if (heapListEl) {
        const sortedItems = queue.toSortedArray();
        if (sortedItems.length === 0) {
          heapListEl.innerHTML = '<p class="empty-state">No freight events in corridor queue. Heap is clear.</p>';
        } else {
          heapListEl.innerHTML = sortedItems
            .map(
              (n) => `
            <div class="heap-node-card heap-node-card--${n.tier}">
              <div class="node-meta">
                <span class="priority-badge priority-badge--${n.tier}">${n.tier.toUpperCase()}</span>
                <span class="node-seq">ID #${n.seq}</span>
                <span class="node-score">Rank: ${n.priority}</span>
              </div>
              <p class="node-payload">${escapeHtml(n.item)}</p>
            </div>
          `
            )
            .join('');
        }
      }
    }

    function appendFeedCard(item, node) {
      if (!processedFeedEl) return;

      processedCount++;
      if (processedCountEl) processedCountEl.textContent = `${processedCount} dispatched`;

      const emptyEl = processedFeedEl.querySelector('.empty-state');
      if (emptyEl) emptyEl.remove();

      const timeStr = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const card = document.createElement('article');
      card.className = `feed-card feed-card--enter feed-card--${node.tier}`;
      card.innerHTML = `
        <div class="feed-card__header">
          <span class="priority-badge priority-badge--${node.tier}">${node.tier.toUpperCase()}</span>
          <span class="feed-seq">Event #${node.seq}</span>
          <time class="feed-time">${timeStr}</time>
        </div>
        <p class="feed-card__payload">${escapeHtml(item)}</p>
      `;

      processedFeedEl.prepend(card);

      // Keep maximum 15 items in feed to avoid memory bloat
      while (processedFeedEl.children.length > 15) {
        processedFeedEl.removeChild(processedFeedEl.lastChild);
      }
    }

    // Subscribe to state notifications
    queue.subscribe(() => {
      renderQueueUI();
    });

    // Enqueue Form Submission
    if (enqueueForm) {
      enqueueForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const payload = payloadInput?.value.trim();
        const priority = prioritySelect?.value || 'Normal';
        if (!payload) return;

        const result = queue.enqueue(payload, priority);
        if (result === false) {
          alert('Queue capacity saturated! Backpressure shedding dropped this event.');
        } else if (payloadInput) {
          payloadInput.value = '';
          payloadInput.focus();
        }
        renderQueueUI();
      });
    }

    // Quick Presets
    if (presetSelect) {
      presetSelect.addEventListener('change', () => {
        const val = presetSelect.value;
        if (!val) return;
        const [text, priority] = val.split('|');
        if (payloadInput) payloadInput.value = text;
        if (prioritySelect) prioritySelect.value = priority;
      });
    }

    // Dispatcher Pacing Rate Slider
    function updateDispatcherRate() {
      const ms = Number(rateSlider?.value || 600);
      if (rateDisplayEl) rateDisplayEl.textContent = `${ms} ms / event`;
      if (queue.isRunning) {
        queue.startDispatcher(ms, (item, node) => {
          appendFeedCard(item, node);
        });
      }
      renderQueueUI();
    }

    if (rateSlider) {
      rateSlider.addEventListener('input', updateDispatcherRate);
    }

    // Toggle Dispatcher
    if (toggleDispatcherBtn) {
      toggleDispatcherBtn.addEventListener('click', () => {
        if (queue.isRunning) {
          queue.stopDispatcher();
          toggleDispatcherBtn.textContent = '▶ Resume Pacer';
          toggleDispatcherBtn.classList.remove('active');
        } else {
          const ms = Number(rateSlider?.value || 600);
          queue.startDispatcher(ms, (item, node) => {
            appendFeedCard(item, node);
          });
          toggleDispatcherBtn.textContent = '⏸ Pause Pacer';
          toggleDispatcherBtn.classList.add('active');
        }
        renderQueueUI();
      });
    }

    // Manual Dequeue
    if (manualDequeueBtn) {
      manualDequeueBtn.addEventListener('click', () => {
        const node = queue.dequeueNode();
        if (node) {
          appendFeedCard(node.item, node);
        }
        renderQueueUI();
      });
    }

    // Clear Queue
    if (clearQueueBtn) {
      clearQueueBtn.addEventListener('click', () => {
        queue.clear();
        renderQueueUI();
      });
    }

    // Heap Mode Switcher
    if (modeMaxBtn && modeMinBtn) {
      modeMaxBtn.addEventListener('click', () => {
        queue.setMode('max');
        modeMaxBtn.classList.add('is-active');
        modeMinBtn.classList.remove('is-active');
        renderQueueUI();
      });

      modeMinBtn.addEventListener('click', () => {
        queue.setMode('min');
        modeMinBtn.classList.add('is-active');
        modeMaxBtn.classList.remove('is-active');
        renderQueueUI();
      });
    }

    // Seed Initial Events
    const seedCorridorEvents = [
      { item: 'EMERGENCY: Cold-Chain Reefer Temp Spike (+6°C) — Container MSCU-9021', priority: 'Urgent' },
      { item: 'CRITICAL: Port of Singapore Berth Collision Hazard Alert — M/V Polaris', priority: 'Urgent' },
      { item: 'CUSTOMS HOLD: Expedited Air Cargo Manifest Check — Flight FX-302', priority: 'High' },
      { item: 'PORT CONGESTION: Terminal 4 Yard Crane Queue Reaches 42 Trucks', priority: 'High' },
      { item: 'INTERMODAL ROUTING: Rail Handover Manifest Scheduled — Corridor West', priority: 'Normal' },
      { item: 'ROUTINE: Empty TEU Container Repositioning to Rotterdam Depot', priority: 'Low' },
    ];

    seedCorridorEvents.forEach((ev) => queue.enqueue(ev.item, ev.priority));

    // Start Dispatcher Initially
    const initialRate = Number(rateSlider?.value || 600);
    queue.startDispatcher(initialRate, (item, node) => {
      appendFeedCard(item, node);
    });

    renderQueueUI();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initShowcaseApp);
  } else {
    initShowcaseApp();
  }
}
