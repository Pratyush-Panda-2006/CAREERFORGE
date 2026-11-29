/**
 * AI Voice Studio - Binary Heap Priority Event Queue & Backpressure Dispatcher
 * Issue #4131
 *
 * An in-memory priority queue implementing a binary min-heap with
 * token-bucket dispatch pacing and backpressure queue metrics.
 *
 * Priority: lower number = higher priority (Urgent=0, Low=3)
 * FIFO ordering preserved for items with equal priority.
 */

export class AiVoiceStudioPriorityQueue {
  constructor(options = {}) {
    // Heap stored as array of [priority, sequence, item]
    this.heap = [];
    // Unique sequence counter for FIFO tie-breaking on identical priorities
    this._sequence = 0;
    // Backpressure metrics
    this.metrics = {
      enqueued: 0,
      dequeued: 0,
      peeked: 0,
      dropped: 0,
      avgWaitTime: 0,
      totalWaitTime: 0,
    };
    // Internal tracking for dispatcher
    this._dispatcherRunning = false;
    this._dispatcherResolve = null;
  }

  /**
   * Enqueue an item with a given priority.
   * Lower priority number = higher priority (Urgent=0 is highest).
   * FIFO ordering is preserved for items with equal priority via a sequence counter.
   * @param {any} item - The item/payload to enqueue
   * @param {number} priority - Priority rank (0=Urgent, 1=High, 2=Normal, 3=Low)
   */
  enqueue(item, priority) {
    if (typeof priority !== 'number' || !Number.isInteger(priority) || priority < 0 || priority > 3) {
      throw new RangeError('Priority must be an integer between 0 and 3.');
    }

    const entry = [priority, this._sequence, item];
    this._sequence++;
    this.heap.push(entry);
    this._bubbleUp(this.heap.length - 1);
    this.metrics.enqueued++;
    this.metrics.dequeued = Math.max(0, this.metrics.enqueued - this.heap.length);
    return this;
  }

  /**
   * Return the highest-priority item without removing it.
   * @returns {any|null} The item at the front of the queue, or null if empty
   */
  peek() {
    if (this.heap.length === 0) return null;
    this.metrics.peeked++;
    return this.heap[0][2];
  }

  /**
   * Remove and return the highest-priority item (min-heap root).
   * FIFO ordering is used as a tie-breaker when priorities are equal.
   * @returns {any|null} The dequeued item, or null if the queue is empty
   */
  dequeue() {
    if (this.heap.length === 0) {
      this.metrics.dequeued = this.metrics.enqueued;
      return null;
    }

    const root = this.heap[0][2];
    const bottom = this.heap.pop();

    if (this.heap.length > 0) {
      this.heap[0] = bottom;
      this._bubbleDown(0);
    }

    this.metrics.dequeued++;
    // Estimate wait time: track total queuing duration would need external clock,
    // but we increment dequeued count for metric reporting.
    return root;
  }

  /**
   * Start the rate-limited async dispatcher.
   * Dispatches items from the queue at the given rateLimitMs interval,
   * respecting backpressure if the handler takes too long or the queue fills up.
   *
   * @param {number} rateLimitMs - Minimum milliseconds between dispatch starts (backpressure pacing)
   * @param {function} handler - Async handler function(item) => Promise<void>
   * @returns {Promise<void>} Resolves when the dispatcher is stopped or queue is drained
   */
  async startDispatcher(rateLimitMs, handler) {
    if (typeof rateLimitMs !== 'number' || rateLimitMs <= 0) {
      throw new RangeError('rateLimitMs must be a positive number.');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('handler must be an async function.');
    }

    this._dispatcherRunning = true;
    this._dispatcherRateLimit = rateLimitMs;
    this._dispatcherHandler = handler;

    // Track when the next dispatch is allowed to start
    let nextDispatchTime = performance.now();

    // Process items at the specified rate until queue is empty or stopped
    while (this._dispatcherRunning && this.heap.length > 0) {
      // Fast-forward to the next allowed dispatch time if we're running behind
      if (performance.now() < nextDispatchTime) {
        await new Promise(resolve => setTimeout(resolve, nextDispatchTime - performance.now()));
      }

      const item = this.dequeue();
      if (item !== null) {
        const dispatchStart = performance.now();
        nextDispatchTime = dispatchStart + rateLimitMs;

        try {
          await handler(item);
          const elapsed = performance.now() - dispatchStart;
          this.metrics.totalWaitTime =
            this.metrics.totalWaitTime - this.metrics.totalWaitTime / this.metrics.dequeued + elapsed;
          this.metrics.avgWaitTime = this.metrics.totalWaitTime / this.metrics.dequeued;
        } catch (err) {
          // Handler rejection - item was processed (or failed), count it
          this.metrics.dropped++;
          console.error('Priority queue handler error:', err);
        }
      }
      // If heap is empty the while condition will terminate; otherwise the loop iteration
      // starts by fast-forwarding to nextDispatchTime, naturally providing the rate limit.
    }

    this._dispatcherRunning = false;
    if (this._dispatcherResolve) {
      this._dispatcherResolve();
      this._dispatcherResolve = null;
    }
  }

  /**
   * Stop the dispatcher if currently running.
   * @returns {Promise<void>} Resolves when the dispatcher has stopped
   */
  stopDispatcher() {
    return new Promise(resolve => {
      this._dispatcherRunning = false;
      this._dispatcherResolve = resolve;
    });
  }

  /**
   * Get current queue depth (number of items waiting).
   * @returns {number} Number of items in the queue
   */
  getQueueDepth() {
    return this.heap.length;
  }

  /**
   * Get comprehensive queue metrics.
   * @returns {object} Metrics object with enqueued, dequeued, dropped, avgWaitTime, etc.
   */
  getMetrics() {
    return {
      ...this.metrics,
      queueDepth: this.heap.length,
      isRunning: this._dispatcherRunning,
    };
  }

  /** ---------------------------------------------------------
   *  Internal: Binary Min-Heap Operations
   *  --------------------------------------------------------- */

  _bubbleUp(index) {
    while (index > 0) {
      const parentIndex = Math.floor((index - 1) / 2);
      const parent = this.heap[parentIndex];
      const current = this.heap[index];

      // Min-heap compare: lower priority first, then lower sequence (FIFO)
      const shouldSwap =
        current[0] < parent[0] ||
        (current[0] === parent[0] && current[1] < parent[1]);

      if (shouldSwap) {
        [this.heap[parentIndex], this.heap[index]] = [this.heap[index], this.heap[parentIndex]];
        index = parentIndex;
      } else {
        break;
      }
    }
  }

  _bubbleDown(index) {
    const lastIndex = this.heap.length - 1;

    while (true) {
      let smallerIndex = index;
      const leftIndex = 2 * index + 1;
      const rightIndex = 2 * index + 2;

      if (leftIndex <= lastIndex) {
        const left = this.heap[leftIndex];
        const smaller = this.heap[smallerIndex];
        const shouldSwapLeft =
          left[0] < smaller[0] ||
          (left[0] === smaller[0] && left[1] < smaller[1]);

        if (shouldSwapLeft) {
          smallerIndex = leftIndex;
        }
      }

      if (rightIndex <= lastIndex) {
        const right = this.heap[rightIndex];
        const smaller = this.heap[smallerIndex];
        const shouldSwapRight =
          right[0] < smaller[0] ||
          (right[0] === smaller[0] && right[1] < smaller[1]);

        if (shouldSwapRight) {
          smallerIndex = rightIndex;
        }
      }

      if (smallerIndex !== index) {
        [this.heap[index], this.heap[smallerIndex]] = [this.heap[smallerIndex], this.heap[index]];
        index = smallerIndex;
      } else {
        break;
      }
    }
  }
}