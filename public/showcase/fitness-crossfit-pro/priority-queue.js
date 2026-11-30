/**
 * FitnessCrossfitPro Priority Queue & Backpressure Dispatcher
 * Binary min-heap implementation with token-bucket rate pacing
 * and backpressure queue metrics.
 */

export class FitnessCrossfitProPriorityQueue {
  /**
   * Creates a new priority queue.
   * @param {Object} options
   * @param {number} [options.capacity=Infinity] - Max queue size (backpressure)
   * @param {number} [options.initialPriority=0] - Default priority rank
   */
  constructor({ capacity = Infinity, initialPriority = 0 } = {}) {
    for (const [name, value] of [
      ['capacity', capacity],
    ]) {
      if (value !== Infinity && (!Number.isFinite(value) || value < 0)) {
        throw new RangeError(`${name} must be a non-negative number.`);
      }
    }
    this._capacity = capacity;
    this._initialPriority = initialPriority;
    this._heap = [];  // Array of { item, priority, timestamp, sequence }
    this._sequence = 0; // FIFO tiebreaker
    this._metrics = {
      enqueued: 0,
      dequeued: 0,
      peeked: 0,
      dropped: 0,
      averageWaitMs: 0,
      totalWaitMs: 0,
    };
  }

  /**
   * Returns the number of items in the queue.
   * @returns {number}
   */
  get size() {
    return this._heap.length;
  }

  /**
   * Returns whether the queue is empty.
   * @returns {boolean}
   */
  get isEmpty() {
    return this._heap.length === 0;
  }

  /**
   * Returns backpressure metrics.
   * @returns {Object}
   */
  getMetrics() {
    return {
      ...this._metrics,
      size: this.size,
      capacity: this._capacity,
    };
  }

  /**
   * Enqueue an item with a given priority rank.
   * Lower priority number = higher precedence (1 = Urgent).
   * @param {*} item - The payload item to enqueue
   * @param {number} priority - Priority rank (1=Urgent, 2=High, 3=Normal, 4=Low)
   * @returns {boolean} true if enqueued, false if backpressure dropped
   */
  enqueue(item, priority) {
    if (priority === undefined) priority = this._initialPriority;
    if (!Number.isInteger(priority) || priority < 1) {
      throw new RangeError('Priority must be an integer >= 1.');
    }

    // Backpressure: drop if at capacity
    if (this.size >= this._capacity && this._capacity !== Infinity) {
      this._metrics.dropped++;
      return false;
    }

    const timestamp = performance.now();
    const sequence = this._sequence++;

    this._heap.push({ item, priority, timestamp, sequence });
    this._bubbleUp(this._heap.length - 1);

    this._metrics.enqueued++;
    this._updateQueueDepthGauge();
    return true;
  }

  /**
   * Return the highest-priority item without removing it.
   * @returns {Object|null} { item, priority } or null if empty
   */
  peek() {
    if (this.isEmpty) return null;
    const top = this._heap[0];
    this._metrics.peeked++;
    return { item: top.item, priority: top.priority };
  }

  /**
   * Remove and return the highest-priority item.
   * @returns {Object|null} { item, priority } or null if empty
   */
  dequeue() {
    if (this.isEmpty) return null;

    const top = this._heap[0];
    const last = this._heap.pop();

    if (!this.isEmpty) {
      this._heap[0] = last;
      this._bubbleDown(0);
    }

    this._metrics.dequeued++;
    this._metrics.totalWaitMs += performance.now() - top.timestamp;
    this._updateQueueDepthGauge();
    return { item: top.item, priority: top.priority };
  }

  /**
   * Start the asynchronous rate-limited dispatch dispatcher.
   * Paces handler execution using a token-bucket at the given rate.
   * Backpressure: if enough time has passed since last dispatch,
   * the next item is dispatched immediately (catch-up).
   *
   * @param {number} rateLimitMs - Minimum milliseconds between dispatches
   * @param {Function} handler - Async handler(item, priority) to call for each item
   * @returns {Promise<void>}
   */
  async startDispatcher(rateLimitMs, handler) {
    if (!Number.isFinite(rateLimitMs) || rateLimitMs < 0) {
      throw new RangeError('rateLimitMs must be a non-negative number.');
    }
    if (rateLimitMs === 0) {
      // 0 means no pacing; dispatch immediately without waiting
      // Still need to handle the waitTime logic correctly
    }
    if (typeof handler !== 'function') {
      throw new TypeError('handler must be a function.');
    }

    let lastDispatchTime = performance.now();

    while (!this.isEmpty) {
      const now = performance.now();
      const waitTime = Math.max(0, lastDispatchTime + rateLimitMs - now);

      if (waitTime > 0) {
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }

      const dequeued = this.dequeue();
      if (!dequeued) break;

      const item = dequeued.item;
      const priority = dequeued.priority;

      try {
        await handler(item, priority);
      } catch (err) {
        console.error('Priority queue dispatch handler error:', err);
      }

      lastDispatchTime = performance.now();
    }
  }

  /**
   * Get the current backpressure/metrics summary.
   * @returns {Object}
   */
  getStats() {
    return {
      size: this.size,
      capacity: this._capacity,
      enqueued: this._metrics.enqueued,
      dequeued: this._metrics.dequeued,
      peeked: this._metrics.peeked,
      dropped: this._metrics.dropped,
      averageWaitMs:
        this._metrics.dequeued > 0
          ? this._metrics.totalWaitMs / this._metrics.dequeued
          : 0,
    };
  }

  // ---- Internal binary heap helpers (min-heap: lower priority number = higher precedence) ----

  _bubbleUp(index) {
    const heap = this._heap;
    const element = heap[index];

    while (index > 0) {
      const parentIndex = Math.floor((index - 1) / 2);
      const parent = heap[parentIndex];

      // Min-heap comparison: lower priority number wins
      // Tiebreak: lower sequence (earlier enqueue) wins
      const shouldSwap =
        element.priority < parent.priority ||
        (element.priority === parent.priority && element.sequence < parent.sequence);

      if (shouldSwap) {
        heap[index] = parent;
        index = parentIndex;
      } else {
        break;
      }
    }
    heap[index] = element;
  }

  _bubbleDown(index) {
    const heap = this._heap;
    const length = heap.length;

    while (true) {
      let smallest = index;
      const leftChildIndex = 2 * index + 1;
      const rightChildIndex = 2 * index + 2;

      if (leftChildIndex < length) {
        const left = heap[leftChildIndex];
        // Left has higher priority if: lower priority number, or same priority with earlier sequence
        const leftHasHigherPriority =
          left.priority < heap[smallest].priority ||
          (left.priority === heap[smallest].priority && left.sequence < heap[smallest].sequence);

        if (leftHasHigherPriority) {
          smallest = leftChildIndex;
        }
      }

      if (rightChildIndex < length) {
        const right = heap[rightChildIndex];
        // Right has higher priority than current smallest if: lower priority number, or same priority with earlier sequence
        const rightHasHigherPriority =
          right.priority < heap[smallest].priority ||
          (right.priority === heap[smallest].priority && right.sequence < heap[smallest].sequence);

        if (rightHasHigherPriority) {
          smallest = rightChildIndex;
        }
      }

      if (smallest !== index) {
        [heap[index], heap[smallest]] = [heap[smallest], heap[index]];
        index = smallest;
      } else {
        break;
      }
    }
  }

  _updateQueueDepthGauge() {
    const gaugeUpdate = this._gaugeUpdate;
    if (gaugeUpdate) {
      gaugeUpdate(this.size);
    }
  }
}

// Attach gauge update hook from outside the class
// Used by the HTML controller to update the UI depth gauge
Object.assign(FitnessCrossfitProPriorityQueue.prototype, {
  _gaugeUpdate: null,
});