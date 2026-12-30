/** Stable binary min/max heap with bounded capacity and paced async dispatch. */
export class EcommerceStorePriorityQueue {
  #heap = [];

  #sequence = 0;

  #timer = null;

  #running = false;

  #metrics = { enqueued: 0, dequeued: 0, dispatched: 0, failed: 0, dropped: 0, maxDepth: 0 };

  constructor({ order = 'max', maxQueueSize = Infinity } = {}) {
    if (!['min', 'max'].includes(order)) throw new TypeError('order must be "min" or "max".');
    if (!(maxQueueSize === Infinity || (Number.isInteger(maxQueueSize) && maxQueueSize > 0))) {
      throw new RangeError('maxQueueSize must be a positive integer or Infinity.');
    }
    this.order = order;
    this.maxQueueSize = maxQueueSize;
  }

  get size() { return this.#heap.length; }

  get metrics() {
    return Object.freeze({ ...this.#metrics, depth: this.size, capacity: this.maxQueueSize,
      backpressure: this.size >= this.maxQueueSize, dispatching: this.#running });
  }

  #before(left, right) {
    if (left.priority !== right.priority) return this.order === 'max'
      ? left.priority > right.priority : left.priority < right.priority;
    return left.sequence < right.sequence;
  }

  enqueue(item, priority = 0) {
    if (typeof priority !== 'number' || !Number.isFinite(priority)) throw new TypeError('priority must be finite.');
    if (this.size >= this.maxQueueSize) { this.#metrics.dropped += 1; return false; }
    const entry = { item, priority, sequence: this.#sequence++ };
    this.#heap.push(entry);
    let index = this.size - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (!this.#before(this.#heap[index], this.#heap[parent])) break;
      [this.#heap[index], this.#heap[parent]] = [this.#heap[parent], this.#heap[index]];
      index = parent;
    }
    this.#metrics.enqueued += 1;
    this.#metrics.maxDepth = Math.max(this.#metrics.maxDepth, this.size);
    return true;
  }

  peek() { return this.#heap[0]?.item; }

  dequeue() { return this.#removeTop()?.item; }

  #removeTop() {
    if (!this.size) return null;
    const first = this.#heap[0];
    const last = this.#heap.pop();
    if (this.size) {
      this.#heap[0] = last;
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        let best = index;
        if (left < this.size && this.#before(this.#heap[left], this.#heap[best])) best = left;
        if (right < this.size && this.#before(this.#heap[right], this.#heap[best])) best = right;
        if (best === index) break;
        [this.#heap[index], this.#heap[best]] = [this.#heap[best], this.#heap[index]];
        index = best;
      }
    }
    this.#metrics.dequeued += 1;
    return first;
  }

  startDispatcher(rateLimitMs, handler) {
    if (!Number.isFinite(rateLimitMs) || rateLimitMs < 0) throw new RangeError('rateLimitMs must be non-negative.');
    if (typeof handler !== 'function') throw new TypeError('handler must be a function.');
    if (this.#running) throw new Error('Dispatcher is already running.');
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
        const entry = this.#removeTop();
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
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const queue = new EcommerceStorePriorityQueue({ order: 'max', maxQueueSize: 24 });
  const priorityValues = { urgent: 4, high: 3, normal: 2, low: 1 };
  let stopDispatcher = null;
  let sequence = 0;
  const render = () => {
    const metrics = queue.metrics;
    $('depth').textContent = String(metrics.depth).padStart(2, '0');
    $('capacity').textContent = `/ ${metrics.capacity}`;
    $('queue-meter').style.width = `${metrics.depth / metrics.capacity * 100}%`;
    $('queue-meter').setAttribute('aria-valuenow', String(metrics.depth));
    $('queue-meter').classList.toggle('near-limit', metrics.backpressure);
    $('accepted').textContent = metrics.enqueued;
    $('processed').textContent = metrics.dispatched;
    $('rejected').textContent = metrics.dropped;
    $('peak-depth').textContent = metrics.maxDepth;
    $('queue-state').textContent = metrics.backpressure ? 'Capacity reached · new tasks are rejected' : 'Queue accepting work';
    $('queue-state').classList.toggle('warning', metrics.backpressure);
    $('dispatch').textContent = metrics.dispatching ? '■ Stop dispatcher' : '▶ Start dispatcher';
    $('dispatch').classList.toggle('active', metrics.dispatching);
  };
  const addEventCard = (task, info) => {
    const card = document.createElement('article');
    card.className = `event-card ${task.priorityName}`;
    const badge = document.createElement('span');
    badge.className = `priority-badge ${task.priorityName}`;
    badge.textContent = task.priorityName;
    const details = document.createElement('div');
    details.className = 'event-details';
    const title = document.createElement('strong');
    title.textContent = task.payload;
    const meta = document.createElement('small');
    meta.textContent = `Priority ${info.priority} · order ${info.sequence + 1} · ${new Date().toLocaleTimeString()}`;
    details.append(title, meta);
    const done = document.createElement('span');
    done.className = 'done-mark';
    done.textContent = '✓';
    card.append(badge, details, done);
    $('event-feed').prepend(card);
    while ($('event-feed').children.length > 12) $('event-feed').lastElementChild.remove();
  };
  $('task-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const payload = $('payload').value.trim();
    const priorityName = $('priority').value;
    if (!payload) return;
    if (queue.enqueue({ id: ++sequence, payload, priorityName }, priorityValues[priorityName])) {
      $('payload').value = '';
      $('form-status').textContent = `Task ${sequence} queued at ${priorityName} priority`;
      $('form-status').classList.remove('warning');
    } else {
      $('form-status').textContent = 'Queue is full. Let the dispatcher process tasks first.';
      $('form-status').classList.add('warning');
    }
    render();
  });
  $('dispatch-rate').addEventListener('input', () => {
    $('rate-value').textContent = `${$('dispatch-rate').value} ms`;
    if (stopDispatcher) {
      stopDispatcher();
      stopDispatcher = queue.startDispatcher(Number($('dispatch-rate').value), addEventCard);
    }
  });
  $('dispatch').addEventListener('click', () => {
    if (stopDispatcher) {
      stopDispatcher();
      stopDispatcher = null;
      $('worker-status').textContent = 'Paused · pending tasks retained';
    } else {
      stopDispatcher = queue.startDispatcher(Number($('dispatch-rate').value), addEventCard);
      $('worker-status').textContent = `Pacing one task every ${$('dispatch-rate').value} ms`;
    }
    render();
  });
  $('sample-tasks').addEventListener('click', () => {
    [['Restock limited-edition tote bags', 'normal'], ['Payment authorization failure', 'urgent'],
      ['Confirm warehouse pickup slot', 'high'], ['Refresh product image thumbnails', 'low'],
      ['Send order shipment notification', 'normal'], ['Review refund request', 'high']]
      .forEach(([payload, priorityName]) => queue.enqueue({ id: ++sequence, payload, priorityName }, priorityValues[priorityName]));
    $('form-status').textContent = 'Sample workload queued · urgent work dispatches first';
    render();
  });
  render();
}
