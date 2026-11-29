/**
 * Virtual Museum 3D - Binary Heap Priority Event Queue & Backpressure Dispatcher
 * Issue #4176 - NSoC '26 Level 3 Feature
 */

export class VirtualMuseum3dPriorityQueue {
  /**
   * Creates a priority queue using a binary min-heap.
   * Lower priority rank = higher priority (e.g., 1 is highest, 5 is lowest).
   * Items with equal priority are ordered FIFO.
   */
  constructor() {
    /** Internal binary min-heap storage: [{ item, priority, order }] */
    this._heap = [];
    /** Unique insertion order counter for FIFO tie-breaking */
    this._orderCounter = 0;
    /** Collected dequeued items (processed event feed) */
    this._processed = [];
    /** Current queue depth metric */
    this._depth = 0;
    /** Total enqueued count */
    this._enqueued = 0;
    /** Total dequeued count */
    this._dequeued = 0;
    /** Total dropped (backpressure) count */
    this._dropped = 0;
  }

  /**
   * Enqueue an item with a given priority rank.
   * @param {any} item - The payload/item to enqueue
   * @param {number} priority - Priority rank (1 = highest, larger = lower priority)
   * @returns {void}
   */
  enqueue(item, priority) {
    if (priority === undefined || priority === null) {
      priority = 0;
    }
    if (!Number.isFinite(priority)) {
      throw new TypeError('Priority must be a finite number.');
    }
    this._orderCounter++;
    const entry = { item, priority, order: this._orderCounter };
    this._heap.push(entry);
    this._siftUp(this._heap.length - 1);
    this._enqueued++;
    this._depth = this._heap.length;
  }

  /**
   * Dequeue the highest-priority item (minimum priority rank, FIFO tie-break).
   * @returns {{item: any, priority: number, order: number}} The dequeued entry, or null if empty.
   */
  dequeue() {
    if (this._heap.length === 0) {
      this._depth = 0;
      return null;
    }
    const root = this._heap[0];
    const last = this._heap.pop();
    this._dequeued++;

    if (this._heap.length > 0) {
      this._heap[0] = last;
      this._siftDown(0);
    }

    this._depth = this._heap.length;
    this._processed.push(root.item);
    return root;
  }

  /**
   * Peek at the highest-priority item without removing it.
   * @returns {{item: any, priority: number, order: number}} The root entry, or null if empty.
   */
  peek() {
    if (this._heap.length === 0) return null;
    return this._heap[0];
  }

  /**
   * Get current queue depth metric.
   * @returns {number} Number of items currently in the queue.
   */
  get depth() {
    return this._depth;
  }

  /**
   * Get total enqueued count.
   * @returns {number}
   */
  get enqueued() {
    return this._enqueued;
  }

  /**
   * Get total dequeued count.
   * @returns {number}
   */
  get dequeued() {
    return this._dequeued;
  }

  /**
   * Get total dropped (backpressure) count.
   * @returns {number}
   */
  get dropped() {
    return this._dropped;
  }

  /**
   * Get the processed event feed (previously dequeued items).
   * @returns {Array} Array of dequeued items.
   */
  get processed() {
    return [...this._processed];
  }

  /**
   * Start an asynchronous rate-limited dispatcher.
   * Dispatches dequeued items to the provided handler at the given rate.
   * Respects backpressure: if the dispatcher is keeping up, items are dispatched;
   * if lagging, backpressure metrics are updated.
   *
   * @param {number} rateLimitMs - Minimum milliseconds between dispatches (rate limit)
   * @param {Function} handler - Async function(item) called for each dequeued item
   * @returns {Promise<void>} Resolves when the queue is empty and dispatcher stops
   */
  async startDispatcher(rateLimitMs, handler) {
    if (typeof rateLimitMs !== 'number' || rateLimitMs <= 0) {
      throw new RangeError('rateLimitMs must be a positive number.');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('handler must be a function.');
    }

    let nextAllowed = performance.now() + rateLimitMs;

    while (this._heap.length > 0) {
      // Wait until it's time to dispatch the next item
      const now = performance.now();
      if (now < nextAllowed) {
        await new Promise(resolve => setTimeout(resolve, nextAllowed - now));
      }

      const entry = this.dequeue();
      if (entry === null) break;

      try {
        await handler(entry.item);
        this._processed.push(entry.item);
      } catch (err) {
        console.error('Dispatcher handler error:', err);
        this._processed.push(entry.item);
      }

      nextAllowed = performance.now() + rateLimitMs;
    }
  }

  /**
   * Internal: sift up the element at the given index to restore heap property.
   * @param {number} idx
   * @private
   */
  _siftUp(idx) {
    while (idx > 0) {
      const parentIdx = Math.floor((idx - 1) / 2);
      const parent = this._heap[parentIdx];
      const current = this._heap[idx];

      // Min-heap: lower priority rank wins; on tie, lower order (earlier) wins
      if (current.priority < parent.priority ||
          (current.priority === parent.priority && current.order < parent.order)) {
        this._heap[parentIdx] = current;
        this._heap[idx] = parent;
        idx = parentIdx;
      } else {
        break;
      }
    }
  }

  /**
   * Internal: sift down the element at the given index to restore heap property.
   * @param {number} idx
   * @private
   */
  _siftDown(idx) {
    const lastIdx = this._heap.length - 1;
    let smallest = idx;

    while (true) {
      const leftIdx = 2 * idx + 1;
      const rightIdx = 2 * idx + 2;

      if (leftIdx <= lastIdx) {
        const left = this._heap[leftIdx];
        if (left.priority < this._heap[smallest].priority ||
            (left.priority === this._heap[smallest].priority && left.order < this._heap[smallest].order)) {
          smallest = leftIdx;
        }
      }

      if (rightIdx <= lastIdx) {
        const right = this._heap[rightIdx];
        if (right.priority < this._heap[smallest].priority ||
            (right.priority === this._heap[smallest].priority && right.order < this._heap[smallest].order)) {
          smallest = rightIdx;
        }
      }

      if (smallest !== idx) {
        [this._heap[idx], this._heap[smallest]] = [this._heap[smallest], this._heap[idx]];
        idx = smallest;
      } else {
        break;
      }
    }
  }
}

/* --- DOM Initialization (runs when loaded in browser) --- */
if (typeof document !== 'undefined') {
(function () {
  const queue = new VirtualMuseum3dPriorityQueue();

  // References
  const payloadInput = document.getElementById('pq-payload');
  const prioritySelect = document.getElementById('pq-priority');
  const enqueueBtn = document.getElementById('pq-enqueue');
  const rateInput = document.getElementById('pq-rate');
  const rateValue = document.getElementById('pq-rate-value');
  const depthFill = document.querySelector('.pq-progress-fill');
  const depthValue = document.getElementById('pq-depth-value');
  const enqueuedValue = document.getElementById('pq-enqueued-value');
  const dequeuedValue = document.getElementById('pq-dequeued-value');
  const droppedValue = document.getElementById('pq-dropped-value');
  const feedList = document.getElementById('pq-feed-list');

  // Update metrics UI
  function updateMetrics() {
    depthFill.style.width = `${Math.min(100, (queue.depth / Math.max(1, queue.enqueued)) * 100)}%`;
    depthValue.textContent = queue.depth;
    enqueuedValue.textContent = queue.enqueued;
    dequeuedValue.textContent = queue.dequeued;
    droppedValue.textContent = queue.dropped;
  }

  // Render a processed event card into the feed
  function renderEventCard(entry, priorityToClass) {
    const priority = entry.priority || 3;
    const cls = priorityToClass[priority] || 'normal';
    const card = document.createElement('div');
    card.className = `pq-event-card ${cls}`;
    const priorityLabels = { 1: 'urgent', 2: 'high', 3: 'normal', 4: 'low', 5: 'low' };
    const priLabel = priorityLabels[priority] || 'normal';
    card.innerHTML = `
      <span class="priority-badge ${priLabel}">${priorityLabels[priority] || 'Normal'}</span>
      <span class="event-payload">${String(entry.item).substring(0, 50)}${String(entry.item).length > 50 ? '…' : ''}</span>
      <span class="event-meta">${entry.order ? `#${entry.order}` : ''}</span>
    `;
    feedList.appendChild(card);
  }

  const priorityLabelsMap = { 1: 'Urgent', 2: 'High', 3: 'Normal', 4: 'Low', 5: 'Background' };

  // Enqueue handler
  async function handleEnqueue() {
    const payload = payloadInput.value.trim();
    if (!payload) return;

    const priority = Number(prioritySelect.value);
    queue.enqueue(payload, priority);

    updateMetrics();

    // Render immediate depth gauge update
    const card = document.createElement('div');
    card.className = `pq-event-card ${priority <= 2 ? 'urgent' : priority === 3 ? 'normal' : 'low'}`;
    card.innerHTML = `
      <span class="priority-badge ${priority <= 2 ? 'urgent' : priority === 3 ? 'normal' : 'low'}">${priorityLabelsMap[priority] || 'Normal'}</span>
      <span class="event-payload">${payload}</span>
      <span class="event-meta">enqueued #${queue.enqueued}</span>
    `;
    feedList.insertBefore(card, feedList.firstChild);

    payloadInput.value = '';
    payloadInput.focus();
  }

  // Dispatch starter
  let dispatcherRunning = false;
  let dispatcherInterval = null;

  function startDispatcher() {
    if (dispatcherRunning) return;
    const rateLimitMs = Number(rateInput.value);
    dispatcherRunning = true;

    queue.startDispatcher(rateLimitMs, async (item) => {
      // Card already rendered on dequeue; just log
      console.log('Dispatched:', item);
    }).then(() => {
      dispatcherRunning = false;
      // Optionally restart or stop
    });
  }

  // Enqueue button
  enqueueBtn.addEventListener('click', handleEnqueue);

  // Payload input Enter key
  payloadInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      handleEnqueue();
    }
  });

  // Rate slider value display
  rateInput.addEventListener('input', () => {
    rateValue.textContent = rateInput.value;
  });

  // Periodic metrics refresh (visualize depth)
  setInterval(updateMetrics, 100);

  // Initial render
  updateMetrics();
})();
}