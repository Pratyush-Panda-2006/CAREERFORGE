/** Stable min/max binary heap with bounded capacity and paced async dispatch. */
export class FestivalHubPriorityQueue {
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

  dequeue() {
    const entry = this.#takeEntry();
    return entry?.item;
  }

  #takeEntry() {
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
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const queue = new FestivalHubPriorityQueue({ order: 'max', maxQueueSize: 24 });
  const ranks = { urgent: 4, high: 3, normal: 2, low: 1 };
  let stopDispatch = null;
  let eventNumber = 0;
  const render = () => {
    const metrics = queue.metrics;
    $('depth').textContent = String(metrics.depth).padStart(2, '0');
    $('capacity').textContent = `/ ${metrics.capacity}`;
    $('depth-meter').style.width = `${metrics.depth / metrics.capacity * 100}%`;
    $('depth-meter').setAttribute('aria-valuenow', String(metrics.depth));
    $('depth-meter').classList.toggle('near-full', metrics.backpressure);
    $('accepted').textContent = metrics.enqueued;
    $('dispatched').textContent = metrics.dispatched;
    $('rejected').textContent = metrics.dropped;
    $('high-water').textContent = metrics.maxDepth;
    $('queue-status').textContent = metrics.backpressure ? 'Queue full · incoming events are rejected' : 'Ready for incoming events';
    $('queue-status').classList.toggle('warning', metrics.backpressure);
    $('dispatch-toggle').textContent = metrics.dispatching ? '■ Pause dispatcher' : '▶ Start dispatcher';
    $('dispatch-toggle').classList.toggle('active', metrics.dispatching);
  };
  const addFeedCard = (item, details) => {
    const card = document.createElement('article');
    card.className = `event-card ${item.rank}`;
    const badge = document.createElement('span');
    badge.className = `priority-badge ${item.rank}`;
    badge.textContent = item.rank;
    const copy = document.createElement('div');
    copy.className = 'event-copy';
    const title = document.createElement('strong');
    title.textContent = item.payload;
    const meta = document.createElement('small');
    meta.textContent = `Priority ${details.priority} · event ${item.id} · ${new Date().toLocaleTimeString()}`;
    copy.append(title, meta);
    const check = document.createElement('span');
    check.className = 'event-check';
    check.textContent = '✓';
    card.append(badge, copy, check);
    $('event-feed').prepend(card);
    while ($('event-feed').children.length > 12) $('event-feed').lastElementChild.remove();
  };
  $('enqueue-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const payload = $('payload').value.trim();
    const rank = $('priority').value;
    if (!payload) return;
    if (queue.enqueue({ id: ++eventNumber, payload, rank }, ranks[rank])) {
      $('payload').value = '';
      $('enqueue-status').textContent = `Event ${eventNumber} queued at ${rank} priority`;
      $('enqueue-status').classList.remove('warning');
    } else {
      $('enqueue-status').textContent = 'Capacity reached. Wait for an event to dispatch.';
      $('enqueue-status').classList.add('warning');
    }
    render();
  });
  $('rate').addEventListener('input', () => {
    $('rate-label').textContent = `${$('rate').value} ms`;
    if (stopDispatch) {
      stopDispatch();
      stopDispatch = queue.startDispatcher(Number($('rate').value), addFeedCard);
    }
  });
  $('dispatch-toggle').addEventListener('click', () => {
    if (stopDispatch) {
      stopDispatch();
      stopDispatch = null;
      $('dispatcher-state').textContent = 'Paused · queued events are retained';
    } else {
      stopDispatch = queue.startDispatcher(Number($('rate').value), addFeedCard);
      $('dispatcher-state').textContent = `Pacing at one event every ${$('rate').value} ms`;
    }
    render();
  });
  $('sample-burst').addEventListener('click', () => {
    [['Publish festival schedule update', 'normal'], ['Resolve ticket payment outage', 'urgent'],
      ['Review venue access checklist', 'high'], ['Refresh artist profile images', 'low'],
      ['Send attendee arrival reminder', 'normal'], ['Verify sponsor landing links', 'high']]
      .forEach(([payload, rank]) => queue.enqueue({ id: ++eventNumber, payload, rank }, ranks[rank]));
    $('enqueue-status').textContent = 'Sample event burst added to the priority heap';
    render();
  });
  render();
}
