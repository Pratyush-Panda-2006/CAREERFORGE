/**
 * Culinary Bistro - Binary Heap Priority Event Queue with Backpressure Dispatcher
 * 
 * Implements a binary min-heap where lower numeric priority values
 * represent higher urgency (Urgent=1, High=2, Normal=3, Low=4).
 * FIFO ordering is preserved for items with equal priority via a
 * monotonically increasing insertion counter.
 */

export class CulinaryBistroPriorityQueue {
  /**
   * Constructs a priority queue with optional initial capacity.
   * @param {Object} options
   * @param {number} [options.capacity=Infinity] - Maximum queue size (0 = unbounded)
   */
  constructor(options = {}) {
    this.capacity = options.capacity !== undefined ? Math.max(0, options.capacity) : Infinity;
    this.heap = [];               // array of { priority, item, insertedAt } (0-based heap)
    this.counter = 0;             // tie-breaker counter for FIFO on equal priorities
  }

  /**
   * Returns the number of items in the queue.
   * @returns {number}
   */
  size() {
    return this.heap.length;
  }

  /**
   * Returns true if the queue is empty.
   * @returns {boolean}
   */
  isEmpty() {
    return this.heap.length === 0;
  }

  /** 0-based heap: parent of i = Math.floor((i-1)/2) */
  _parent(i) { return Math.floor((i - 1) / 2); }
  _left(i) { return i * 2 + 1; }
  _right(i) { return i * 2 + 2; }

  /** Compare two heap entries: lower priority value comes first; on tie, earlier inserted wins. */
  _less(a, b) {
    if (a.priority !== b.priority) return a.priority < b.priority;
    return a.insertedAt < b.insertedAt;
  }

  /** Bubble-up (sift-up) to restore min-heap after enqueue. */
  _siftUp(i) {
    while (i > 0 && this._less(this.heap[i], this.heap[this._parent(i)])) {
      const p = this._parent(i);
      [this.heap[i], this.heap[p]] = [this.heap[p], this.heap[i]];
      i = p;
    }
  }

  /** Sift-down to restore min-heap after dequeue. */
  _siftDown(i) {
    const n = this.heap.length - 1;
    while (this._left(i) <= n) {
      let smallest = i;
      const left = this._left(i);
      const right = this._right(i);

      if (this._less(this.heap[left], this.heap[smallest])) smallest = left;
      if (right <= n && this._less(this.heap[right], this.heap[smallest])) smallest = right;

      if (smallest !== i) {
        [this.heap[i], this.heap[smallest]] = [this.heap[smallest], this.heap[i]];
        i = smallest;
      } else {
        break;
      }
    }
  }

  /**
   * Enqueue an item with a given priority.
   * Lower priority number = higher urgency (Urgent=1, High=2, Normal=3, Low=4).
   * @param {*} item - The payload item to enqueue
   * @param {number} priority - Numeric priority (1=Urgent … 4=Low)
   * @returns {boolean} true if enqueued, false if queue at capacity
   */
  enqueue(item, priority) {
    if (priority < 1 || priority > 4) {
      throw new Error(`Priority must be an integer between 1 and 4. Got: ${priority}`);
    }

    if (this.heap.length >= this.capacity && this.capacity > 0) {
      return false; // at capacity
    }

    this.counter += 1;
    const entry = { priority, item, insertedAt: this.counter };
    this.heap.push(entry);
    this._siftUp(this.heap.length - 1);
    return true;
  }

  /**
   * Dequeue the highest-priority item (minimum priority value).
   * Returns the item payload, or null if the queue is empty.
   * @returns {*} The dequeued item, or null
   */
  dequeue() {
    if (this.heap.length === 0) return null;

    const root = this.heap[0];
    const last = this.heap.pop();

    if (this.heap.length > 0) {
      this.heap[0] = last;
      this._siftDown(0);
    }

    return root.item;
  }

  /**
   * Peek at the highest-priority item without removing it.
   * Returns the item payload, or null if the queue is empty.
   * @returns {*}
   */
  peek() {
    if (this.heap.length === 0) return null;
    return this.heap[0].item;
  }

  /**
   * Start an asynchronous rate-limited dispatcher.
   * Uses a token-bucket pacing mechanism with backpressure queue metrics.
   * @param {number} rateLimitMs - Minimum milliseconds between handler invocations
   * @param {function} handler - Async handler(item) to invoke for each dequeued item
   * @returns {Object} Dispatch controller with stop() method and metrics getter.
   *   stop() returns a Promise that resolves when the dispatcher has fully drained.
   * @example
   *  const controller = queue.startDispatcher(200, async (item) => {
   *    await processItem(item);
   *  });
   *  await controller.stop();
   */
  startDispatcher(rateLimitMs, handler) {
    if (rateLimitMs <= 0) {
      throw new Error('rateLimitMs must be a positive number');
    }
    if (typeof handler !== 'function') {
      throw new Error('handler must be a function');
    }

    let running = true;
    let lastDispatch = 0;
    let dropped = 0;
    let totalDequeued = 0;

    // Capture queue reference via 'this' since startDispatcher is a class method
    const q = this;

    // Recursive setTimeout-based loop for clean stop behaviour
    function loop() {
      if (!running || q.heap.length === 0) {
        // Drain any remaining items (handler called fire-and-forget;
        // totalDequeued/dropped counted immediately for metrics)
        while (q.heap.length > 0) {
          const item = q.dequeue();
          if (!item) break;
          lastDispatch = Date.now();
          try {
            handler(item); // fire-and-forge; caller handles its own async
            totalDequeued += 1;
          } catch (err) {
            dropped += 1;
            console.error('Priority queue handler error:', err);
          }
        }
        return; // loop fully stopped
      }

      const now = Date.now();
      const item = q.dequeue();
      if (!item) {
        setTimeout(loop, 10);
        return;
      }

      // Enforce minimum rate between dispatches
      if (lastDispatch > 0) {
        const elapsed = now - lastDispatch;
        if (elapsed < rateLimitMs) {
          setTimeout(loop, rateLimitMs - elapsed);
          return;
        }
      }

      lastDispatch = Date.now();

      try {
        handler(item).then(
          () => { totalDequeued += 1; },
          () => { dropped += 1; } // backpressure: handler rejection
        );
      } catch (err) {
        dropped += 1;
        console.error('Priority queue handler error:', err);
      }

      // Schedule next dispatch after rate limit
      setTimeout(loop, rateLimitMs);
    }

    // Start the loop
    loop();

    return {
      /**
       * Stop the dispatcher loop and drain remaining items immediately.
       * Handler is called fire-and-forget; remaining items are counted
       * as totalDequeued even if the async handler hasn't completed yet.
       * @returns {Promise} Resolves when the dispatcher has fully stopped.
       */
      stop() {
        running = false;
        // Drain remaining items fire-and-forget so the queue empties synchronously
        while (q.heap.length > 0) {
          const item = q.dequeue();
          if (!item) break;
          lastDispatch = Date.now();
          try {
            handler(item); // fire-and-forget
            totalDequeued += 1;
          } catch (err) {
            dropped += 1;
            console.error('Priority queue handler error:', err);
          }
        }
        return Promise.resolve();
      },

      /** @returns {Object} Current backpressure metrics. */
      getMetrics() {
        return {
          queueDepth: q.heap.length,
          totalDequeued,
          dropped,
          rateLimitMs,
          isRunning: running
        };
      }
    };
  }
}

/**
 * Helper to bind method context while preserving 'this' for the instance.
 * @param {Function} fn
 * @param {Object} ctx
 * @returns {Function}
*/
const bindContext = (fn, ctx) => () => fn.call(ctx);
