/** Stable binary heap priority queue with an optional rate-controlled dispatcher. */
export class DeveloperPortfolioPriorityQueue {
  #heap = [];

  #sequence = 0;

  #timer = null;

  #running = false;

  #metrics = { enqueued: 0, dequeued: 0, dispatched: 0, failed: 0, dropped: 0, maxDepth: 0 };

  constructor({ order = 'max', maxQueueSize = Infinity } = {}) {
    if (!['min', 'max'].includes(order)) throw new TypeError('Heap order must be "min" or "max".');
    if (!(maxQueueSize === Infinity || (Number.isInteger(maxQueueSize) && maxQueueSize > 0))) {
      throw new RangeError('maxQueueSize must be a positive integer or Infinity.');
    }
    this.order = order;
    this.maxQueueSize = maxQueueSize;
  }

  get size() {
    return this.#heap.length;
  }

  get metrics() {
    return Object.freeze({
      ...this.#metrics,
      depth: this.size,
      capacity: this.maxQueueSize,
      backpressure: this.size >= this.maxQueueSize,
      dispatching: this.#running,
    });
  }

  #comesBefore(left, right) {
    if (left.priority !== right.priority) {
      return this.order === 'max' ? left.priority > right.priority : left.priority < right.priority;
    }
    return left.sequence < right.sequence;
  }

  enqueue(item, priority = 0) {
    if (typeof priority !== 'number' || !Number.isFinite(priority)) {
      throw new TypeError('Priority must be a finite number.');
    }
    if (this.size >= this.maxQueueSize) {
      this.#metrics.dropped += 1;
      return false;
    }
    const entry = { item, priority, sequence: this.#sequence++ };
    this.#heap.push(entry);
    let index = this.size - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (!this.#comesBefore(this.#heap[index], this.#heap[parent])) break;
      [this.#heap[index], this.#heap[parent]] = [this.#heap[parent], this.#heap[index]];
      index = parent;
    }
    this.#metrics.enqueued += 1;
    this.#metrics.maxDepth = Math.max(this.#metrics.maxDepth, this.size);
    return true;
  }

  peek() {
    return this.#heap[0]?.item;
  }

  dequeue() {
    if (this.size === 0) return undefined;
    const first = this.#heap[0];
    const last = this.#heap.pop();
    if (this.size > 0) {
      this.#heap[0] = last;
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        let best = index;
        if (left < this.size && this.#comesBefore(this.#heap[left], this.#heap[best])) best = left;
        if (right < this.size && this.#comesBefore(this.#heap[right], this.#heap[best])) best = right;
        if (best === index) break;
        [this.#heap[index], this.#heap[best]] = [this.#heap[best], this.#heap[index]];
        index = best;
      }
    }
    this.#metrics.dequeued += 1;
    return first.item;
  }

  /**
   * Dispatches one queued item at a time, waiting at least rateLimitMs between
   * handler starts. Returns an idempotent stop function for the dispatcher.
   */
  startDispatcher(rateLimitMs, handler) {
    if (!Number.isFinite(rateLimitMs) || rateLimitMs < 0) {
      throw new RangeError('rateLimitMs must be a non-negative number.');
    }
    if (typeof handler !== 'function') throw new TypeError('Dispatcher handler must be a function.');
    if (this.#running) throw new Error('A dispatcher is already running.');

    this.#running = true;
    let stopped = false;
    const stop = () => {
      stopped = true;
      this.#running = false;
      if (this.#timer !== null) clearTimeout(this.#timer);
      this.#timer = null;
    };
    const schedule = () => {
      if (stopped) return;
      this.#timer = setTimeout(async () => {
        this.#timer = null;
        if (stopped) return;
        const entry = this.#takeEntry();
        if (entry) {
          try {
            await handler(entry.item, Object.freeze({ priority: entry.priority, sequence: entry.sequence }));
            this.#metrics.dispatched += 1;
          } catch {
            this.#metrics.failed += 1;
          }
        }
        schedule();
      }, rateLimitMs);
    };
    schedule();
    return stop;
  }

  #takeEntry() {
    if (this.size === 0) return null;
    const first = this.#heap[0];
    const last = this.#heap.pop();
    if (this.size > 0) {
      this.#heap[0] = last;
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        let best = index;
        if (left < this.size && this.#comesBefore(this.#heap[left], this.#heap[best])) best = left;
        if (right < this.size && this.#comesBefore(this.#heap[right], this.#heap[best])) best = right;
        if (best === index) break;
        [this.#heap[index], this.#heap[best]] = [this.#heap[best], this.#heap[index]];
        index = best;
      }
    }
    this.#metrics.dequeued += 1;
    return first;
  }
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const queue = new DeveloperPortfolioPriorityQueue({ order: 'max', maxQueueSize: 24 });
  const priorities = { urgent: 4, high: 3, normal: 2, low: 1 };
  let stopDispatcher = null;
  let eventNumber = 0;

  const render = () => {
    const stats = queue.metrics;
    $('queue-depth').textContent = String(stats.depth).padStart(2, '0');
    $('queue-capacity').textContent = `/${stats.capacity}`;
    $('queue-meter').style.width = `${Math.min(100, (stats.depth / stats.capacity) * 100)}%`;
    $('queue-meter').setAttribute('aria-valuenow', String(stats.depth));
    $('queue-meter').classList.toggle('near-capacity', stats.depth / stats.capacity >= .75);
    $('metric-enqueued').textContent = String(stats.enqueued);
    $('metric-dispatched').textContent = String(stats.dispatched);
    $('metric-dropped').textContent = String(stats.dropped);
    $('metric-high-water').textContent = String(stats.maxDepth);
    $('queue-state').textContent = stats.backpressure ? 'Queue at capacity · new events rejected' : 'Dispatcher buffer ready';
    $('queue-state').classList.toggle('warning', stats.backpressure);
    $('start-dispatch').textContent = stats.dispatching ? 'Stop dispatcher' : 'Start dispatcher';
    $('start-dispatch').classList.toggle('active', stats.dispatching);
  };

  const addFeedItem = (item, metadata) => {
    const card = document.createElement('article');
    card.className = `feed-card ${item.priorityName}`;
    const badge = document.createElement('span');
    badge.className = `priority-badge ${item.priorityName}`;
    badge.textContent = item.priorityName;
    const body = document.createElement('div');
    body.className = 'feed-copy';
    const title = document.createElement('strong');
    title.textContent = item.payload;
    const info = document.createElement('small');
    info.textContent = `Priority ${metadata.priority} · sequence ${metadata.sequence + 1} · ${new Date().toLocaleTimeString()}`;
    body.append(title, info);
    const check = document.createElement('span');
    check.className = 'feed-check';
    check.textContent = '✓';
    card.append(badge, body, check);
    $('event-feed').prepend(card);
    while ($('event-feed').children.length > 12) $('event-feed').lastElementChild.remove();
  };

  $('enqueue-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const payload = $('payload').value.trim();
    const priorityName = $('priority').value;
    if (!payload) return;
    const accepted = queue.enqueue({ id: `event-${++eventNumber}`, payload, priorityName }, priorities[priorityName]);
    if (accepted) {
      $('payload').value = '';
      $('enqueue-status').textContent = `Queued event ${eventNumber} · ${priorityName} priority`;
    } else {
      $('enqueue-status').textContent = 'Queue is full. Wait for dispatch before adding more events.';
      $('enqueue-status').classList.add('warning');
    }
    render();
  });

  $('start-dispatch').addEventListener('click', () => {
    if (stopDispatcher) {
      stopDispatcher();
      stopDispatcher = null;
      $('dispatcher-status').textContent = 'Dispatcher paused · queued events retained';
    } else {
      stopDispatcher = queue.startDispatcher(Number($('dispatch-rate').value), addFeedItem);
      $('dispatcher-status').textContent = `Dispatching every ${$('dispatch-rate').value} ms`;
    }
    render();
  });
  $('dispatch-rate').addEventListener('input', () => {
    $('dispatch-rate-value').textContent = `${$('dispatch-rate').value} ms`;
    if (stopDispatcher) {
      stopDispatcher();
      stopDispatcher = queue.startDispatcher(Number($('dispatch-rate').value), addFeedItem);
      $('dispatcher-status').textContent = `Dispatching every ${$('dispatch-rate').value} ms`;
    }
  });
  $('enqueue-sample').addEventListener('click', () => {
    const examples = [
      ['Rebuild API reference index', 'normal'], ['Ship version 2.4.1 docs', 'urgent'],
      ['Refresh sidebar search cache', 'low'], ['Review OAuth migration note', 'high'],
      ['Generate SDK snippets', 'normal'], ['Publish incident follow-up', 'high'],
    ];
    examples.forEach(([payload, priorityName]) => queue.enqueue({ id: `event-${++eventNumber}`, payload, priorityName }, priorities[priorityName]));
    $('enqueue-status').textContent = 'Sample workload enqueued · priority order is active';
    $('enqueue-status').classList.remove('warning');
    render();
  });
  render();
}
