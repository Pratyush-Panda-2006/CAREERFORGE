/**
 * Robotics Automata - Binary Heap Priority Event Queue with Backpressure Dispatcher
 * Implements a binary min-heap where lower priority rank = higher urgency.
 */

export class RoboticsAutomataPriorityQueue {
  constructor(options = {}) {
    this.heap = [];                                  // Binary min-heap of { item, priority, seq }
    this.maxQueueSize = options.maxQueueSize !== undefined ? options.maxQueueSize : Infinity;
    this._sequenceCounter = 0;                       // FIFO tiebreaker for identical priorities
    this.dispatcherInterval = null;
    this.pendingDispatches = new Map(); // timer references
    this.enqueueCount = 0;
    this.dequeueCount = 0;
    this.dispatchCount = 0;
    this.droppedCount = 0;
    this.totalProcessingTime = 0;
  }

  /**
   * Enqueue an item with a priority rank.
   * Lower number = higher priority (1 = Urgent, higher numbers = lower priority).
   * @param {*} item - The event/payload item to enqueue
   * @param {number} priority - Priority rank (1 to 10, where 1 is highest)
   * @returns {boolean} true if enqueued, false if dropped due to max queue size
   */
  enqueue(item, priority) {
    if (priority < 1 || priority > 10) {
      throw new Error('Priority must be between 1 and 10');
    }

    // Enforce max queue size before enqueuing
    if (this.heap.length >= this.maxQueueSize) {
      this.droppedCount++;
      return false;
    }

    // Attach priority to the item so it's accessible after dispatch
    const prioritizedItem = { ...item, priority };
    const seq = this._sequenceCounter++;
    const entry = { item: prioritizedItem, priority, seq, id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` };
    this.heap.push(entry);
    this._siftUp(this.heap.length - 1);
    this.enqueueCount++;
    return true;
  }

  /**
   * Dequeue the highest-priority item (minimum priority number).
   * Removes and returns the item, or null if the queue is empty.
   * @returns {{item: *, priority: number, id: string} | null}
   */
  dequeue() {
    if (this.heap.length === 0) {
      return null;
    }

    // Swap root with last element
    const lastIdx = this.heap.length - 1;
    this._swap(0, lastIdx);

    const removed = this.heap.pop();
    this.dequeueCount++;

    // Sift down the new root if heap has remaining elements
    if (this.heap.length > 0) {
      this._siftDown(0);
    }

    return removed;
  }

  /**
   * Peek at the highest-priority item without removing it.
   * @returns {{item: *, priority: number, id: string} | null}
   */
  peek() {
    if (this.heap.length === 0) {
      return null;
    }
    return this.heap[0];
  }

  /**
   * Start the asynchronous rate-limited dispatch loop.
   * Uses a token-bucket pacing mechanism for backpressure control.
   * Dispatches items sequentially one at a time at the specified rate.
   * @param {number} rateLimitMs - Minimum milliseconds between dispatches (e.g., 100 = 10 events/sec)
   * @param {function} handler - Async handler function(item) to call for each dequeued item
   * @returns {Promise<void>} Resolves when dispatcher is stopped (heap is drained)
   */
  async startDispatcher(rateLimitMs, handler) {
    if (rateLimitMs <= 0) {
      throw new Error('rateLimitMs must be a positive number');
    }

    if (typeof handler !== 'function') {
      throw new Error('handler must be a function');
    }

    // Clear any existing dispatcher
    this.stopDispatcher();

    // Recursive async function for sequential dispatch
    const dispatchNext = async () => {
      if (this.heap.length === 0) {
        return; // Heap drained, resolve
      }

      const entry = this.dequeue();
      if (!entry) {
        return;
      }

      const startTime = performance.now();
      try {
        await handler(entry.item);
        this.dispatchCount++;
        const processingTime = performance.now() - startTime;
        this.totalProcessingTime += processingTime;
      } catch (error) {
        // Dispatch handler error - don't let it break the queue
        console.error('Dispatcher handler error:', error);
        // Re-enqueue the item so it's not lost
        this.enqueue(entry.item, entry.priority);
      }

      // Wait for the rate limit before dispatching the next item
      await new Promise(resolve => setTimeout(resolve, rateLimitMs));
      await dispatchNext();
    };

    await dispatchNext();
  }

  /**
   * Stop the dispatcher loop.
   */
  stopDispatcher() {
    if (this.dispatcherInterval) {
      clearInterval(this.dispatcherInterval);
      this.dispatcherInterval = null;
    }
    // Clear any pending timers
    for (const [id, timer] of this.pendingDispatches) {
      clearTimeout(timer);
    }
    this.pendingDispatches.clear();
  }

  /**
   * Get current queue depth/metrics.
   * @returns {object} Metrics object with queue state information
   */
  getMetrics() {
    const total = this.heap.length;
    const urgent = this.heap.filter(h => h.priority <= 2).length;
    const high = this.heap.filter(h => h.priority <= 5 && h.priority > 2).length;
    const normal = this.heap.filter(h => h.priority <= 7 && h.priority > 5).length;
    const low = this.heap.filter(h => h.priority > 7).length;

    const avgProcessingTime = this.dispatchCount > 0
      ? this.totalProcessingTime / this.dispatchCount
      : 0;

    return {
      totalPending: total,
      queueDepthPercent: total > 0 ? Math.min((total / this.maxQueueSize) * 100, 100) : 0,
      urgent,
      high,
      normal,
      low,
      avgProcessingTimeMs: Math.round(avgProcessingTime),
      enqueueCount: this.enqueueCount,
      dequeueCount: this.dequeueCount,
      dispatchCount: this.dispatchCount,
      droppedCount: this.droppedCount,
      utilization: this.dispatchCount > 0 ? Math.round((this.dispatchCount / Math.max(this.enqueueCount, 1)) * 100) : 0,
    };
  }

  /**
   * Internal: Sift up the element at the given index to maintain heap property.
   * @param {number} idx
   * @private
   */
  _siftUp(idx) {
    while (idx > 0) {
      const parentIdx = Math.floor((idx - 1) / 2);
      const curr = this.heap[idx];
      const parent = this.heap[parentIdx];
      if (curr.priority < parent.priority || (curr.priority === parent.priority && curr.seq < parent.seq)) {
        this._swap(idx, parentIdx);
        idx = parentIdx;
      } else {
        break;
      }
    }
  }

  /**
   * Internal: Sift down the element at the given index to maintain heap property.
   * @param {number} idx
   * @private
   */
  _siftDown(idx) {
    const lastIdx = this.heap.length - 1;

    while (true) {
      let smallest = idx;
      const leftIdx = 2 * idx + 1;
      const rightIdx = 2 * idx + 2;

      const compare = (a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return a.seq - b.seq;
      };

      if (leftIdx <= lastIdx && compare(this.heap[leftIdx], this.heap[smallest]) < 0) {
        smallest = leftIdx;
      }
      if (rightIdx <= lastIdx && compare(this.heap[rightIdx], this.heap[smallest]) < 0) {
        smallest = rightIdx;
      }

      if (smallest !== idx) {
        this._swap(idx, smallest);
        idx = smallest;
      } else {
        break;
      }
    }
  }

  /**
   * Internal: Swap two elements in the heap by index.
   * @param {number} i
   * @param {number} j
   * @private
   */
  _swap(i, j) {
    [this.heap[i], this.heap[j]] = [this.heap[j], this.heap[i]];
    // Update enqueueIndex references if needed
    // (indices are tracked internally, not stored on entries persistently)
  }
}