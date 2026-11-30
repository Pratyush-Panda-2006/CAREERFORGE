export class WeatherRadarAtlasPriorityQueue {
  constructor() {
    this.heap = []; // array of { item, priority, enqueuedAt }
    this.counter = 0; // tie-breaker for FIFO on identical priorities
  }

  /**
   * Enqueue an item with a given priority rank.
   * Priority: 1 = Urgent (highest), 2 = High, 3 = Normal, 4 = Low (lowest).
   * @param {any} item - The event payload to enqueue
   * @param {number} priority - Priority rank (1-4)
   */
  enqueue(item, priority) {
    if (priority < 1 || priority > 4 || !Number.isInteger(priority)) {
      throw new RangeError('Priority must be an integer between 1 and 4.');
    }
    this.counter++;
    this.heap.push({ item, priority, order: this.counter });
    this._siftUp(this.heap.length - 1);
  }

  /**
   * Return the highest-priority item without removing it.
   * @returns {{item, priority}} | null
   */
  peek() {
    if (this.heap.length === 0) return null;
    return { item: this.heap[0].item, priority: this.heap[0].priority };
  }

  /**
   * Remove and return the highest-priority item (min-heap: lowest number).
   * @returns {{item, priority}} | null
   */
  dequeue() {
    if (this.heap.length === 0) return null;
    const top = this.heap[0];
    const last = this.heap.pop();
    if (this.heap.length > 0) {
      this.heap[0] = last;
      this._siftDown(0);
    }
    return { item: top.item, priority: top.priority };
  }

  /**
   * Internal: sift up to restore min-heap property.
   * @param {number} idx
   */
  _siftUp(idx) {
    while (idx > 0) {
      const parentIdx = Math.floor((idx - 1) / 2);
      const { priority: p, order: o } = this.heap[idx];
      const { priority: pParent, order: oParent } = this.heap[parentIdx];
      // Min-heap: lower priority number = higher priority.
      // If equal priority, lower order (earlier) goes first for FIFO.
      if (p < pParent || (p === pParent && o < oParent)) {
        [this.heap[parentIdx], this.heap[idx]] = [this.heap[idx], this.heap[parentIdx]];
        idx = parentIdx;
      } else {
        break;
      }
    }
  }

  /**
   * Internal: sift down to restore min-heap property.
   * @param {number} idx
   */
  _siftDown(idx) {
    const n = this.heap.length;
    while (true) {
      let smallest = idx;
      const left = 2 * idx + 1;
      const right = 2 * idx + 2;

      if (left < n) {
        const { priority: pl, order: ol } = this.heap[left];
        const { priority: ps, order: os } = this.heap[smallest];
        if (pl < ps || (pl === ps && ol < os)) smallest = left;
      }
      if (right < n) {
        const { priority: pr, order: or } = this.heap[right];
        const { priority: ps, order: os } = this.heap[smallest];
        if (pr < ps || (pr === ps && or < os)) smallest = right;
      }
      if (smallest !== idx) {
        [this.heap[idx], this.heap[smallest]] = [this.heap[smallest], this.heap[idx]];
        idx = smallest;
      } else {
        break;
      }
    }
  }

  /**
   * Start the asynchronous rate-controlled event dispatcher.
   * Dispatches events from the queue at the given rate limit (ms per event).
   * @param {number} rateLimitMs - Minimum time between dispatches (ms)
   * @param {function} handler - Async handler(item, priority) to call for each event
   * @returns {Promise<void>}
   */
  async startDispatcher(rateLimitMs, handler) {
    if (rateLimitMs <= 0 || !Number.isInteger(rateLimitMs)) {
      throw new RangeError('rateLimitMs must be a positive integer.');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('handler must be a function.');
    }

    while (this.heap.length > 0) {
      const { item, priority } = this.dequeue();
      await handler(item, priority);
      // Backpressure pacing: enforce minimum rate limit between dispatches
      await new Promise((resolve) => setTimeout(resolve, rateLimitMs));
    }
  }
}