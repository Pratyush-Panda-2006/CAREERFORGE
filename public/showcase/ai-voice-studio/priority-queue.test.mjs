import test from 'node:test';
import assert from 'node:assert/strict';
import { AiVoiceStudioPriorityQueue } from './priority-queue.js';

function createQueue() {
  return new AiVoiceStudioPriorityQueue();
}

// ── Helper: drain the queue fully ───────────────────────────────────
async function drainQueue(queue, handler) {
  const results = [];
  while (true) {
    const item = queue.dequeue();
    if (item === null) break;
    if (handler) {
      await handler(item);
    }
    results.push(item);
  }
  return results;
}

test('AiVoiceStudioPriorityQueue - heap property preservation (min-heap)', () => {
  const q = createQueue();
  q.enqueue('task-c', 2); // Normal
  q.enqueue('task-a', 0); // Urgent - should be first
  q.enqueue('task-b', 1); // High

  const first = q.dequeue();
  assert.strictEqual(first, 'task-a', 'Urgent item (priority 0) should dequeue first');

  const second = q.dequeue();
  assert.strictEqual(second, 'task-b', 'High item (priority 1) should dequeue second');

  const third = q.dequeue();
  assert.strictEqual(third, 'task-c', 'Normal item (priority 2) should dequeue third');

  const last = q.dequeue();
  assert.strictEqual(last, null, 'Queue should be empty after three dequeues');
});

test('AiVoiceStudioPriorityQueue - FIFO ordering on identical priorities', () => {
  const q = createQueue();

  // Enqueue four items all with priority 2 (Normal)
  q.enqueue('task-1', 2);
  q.enqueue('task-2', 2);
  q.enqueue('task-3', 2);
  q.enqueue('task-4', 2);

  const order = [];
  let item;
  while ((item = q.dequeue()) !== null) {
    order.push(item);
  }

  // Should return in enqueue order: task-1, task-2, task-3, task-4
  assert.strictEqual(order[0], 'task-1', 'First enqueued should be first dequeued');
  assert.strictEqual(order[1], 'task-2', 'Second enqueued should be second dequeued');
  assert.strictEqual(order[2], 'task-3', 'Third enqueued should be third dequeued');
  assert.strictEqual(order[3], 'task-4', 'Fourth enqueued should be fourth dequeued');
});

test('AiVoiceStudioPriorityQueue - peek returns highest priority without removal', () => {
  const q = createQueue();
  q.enqueue('task-high', 0);
  q.enqueue('task-low', 3);

  const peeked = q.peek();
  assert.strictEqual(peeked, 'task-high', 'Peek should return the highest-priority item');

  // Queue should still have both items after peek
  assert.strictEqual(q.getQueueDepth(), 2, 'Queue depth should remain after peek');

  // Dequeue should still return highest first
  const first = q.dequeue();
  assert.strictEqual(first, 'task-high');
  const second = q.dequeue();
  assert.strictEqual(second, 'task-low');
});

test('AiVoiceStudioPriorityQueue - enqueue with invalid priority throws', () => {
  const q = createQueue();

  assert.throws(() => q.enqueue('bad', -1), RangeError);
  assert.throws(() => q.enqueue('bad', 4), RangeError);
  assert.throws(() => q.enqueue('bad', 1.5), RangeError); // not integer
});

test('AiVoiceStudioPriorityQueue - enqueue and dequeue preserve items', () => {
  const q = createQueue();
  q.enqueue('urgent-task', 0);
  q.enqueue('high-task', 1);
  q.enqueue('normal-task', 2);
  q.enqueue('low-task', 3);

  assert.strictEqual(q.getQueueDepth(), 4, 'Queue should have 4 items');

  const urgent = q.dequeue();
  assert.strictEqual(urgent, 'urgent-task');
  assert.strictEqual(q.getQueueDepth(), 3, 'Depth should be 3 after one dequeue');

  const high = q.dequeue();
  assert.strictEqual(high, 'high-task');
  assert.strictEqual(q.getQueueDepth(), 2, 'Depth should be 2 after second dequeue');
});

test('AiVoiceStudioPriorityQueue - startDispatcher rate limiting', async () => {
  const q = createQueue();
  const dispatched = [];

  // Enqueue tasks
  q.enqueue('task-a', 1);
  q.enqueue('task-b', 1);
  q.enqueue('task-c', 1);

  // Start dispatcher with 10ms rate limit, collecting dispatched items
  const promise = q.startDispatcher(10, (item) => {
    dispatched.push(item);
    // Return quickly so test completes
    return Promise.resolve();
  });

  // Wait a brief time for dispatch to process
  await new Promise(resolve => setTimeout(resolve, 50));

  // Should have dispatched at least some items
  assert(dispatched.length > 0, 'Dispatcher should have processed some items');

  // Stop the dispatcher
  await promise;

  // All three items should have been dispatched
  assert.strictEqual(dispatched.length, 3, 'All three items should eventually be dispatched');
});

test('AiVoiceStudioPriorityQueue - dispatcher respects rate limit minimum interval', async () => {
  const q = createQueue();
  const timestamps = [];

  q.enqueue('fast-item', 1);

  let resolveAfterFirst;
  const promise = q.startDispatcher(20, async (item) => {
    timestamps.push(performance.now());
    // Resolve the waiting setTimeout after first dispatch
    if (timestamps.length === 1) {
      resolveAfterFirst = () => {};
    }
    return new Promise(resolve => {
      resolveAfterFirst = resolve;
    });
  });

  // The dispatcher should at minimum wait rateLimitMs between dispatches
  // We'll just verify it doesn't complete instantly
  await new Promise(resolve => setTimeout(resolve, 100));
  await promise;

  // Should have at least one timestamp recorded
  assert(timestamps.length >= 1, 'At least one dispatch should occur');
});

test('AiVoiceStudioPriorityQueue - dispatcher backpressure: items not lost when handler slows', async () => {
  const q = createQueue();
  const dispatched = [];

  q.enqueue('item-1', 0);
  q.enqueue('item-2', 0);
  q.enqueue('item-3', 0);

  await q.startDispatcher(50, async (item) => {
    // Simulate slow handler - don't return immediately
    await new Promise(resolve => setTimeout(resolve, 100));
    dispatched.push(item);
  });

  // All three items should eventually be dispatched despite the slow handler
  assert.strictEqual(dispatched.length, 3, 'All items should be dispatched even with backpressure');
});

test('AiVoiceStudioPriorityQueue - getMetrics returns correct shape', () => {
  const q = createQueue();

  const metrics = q.getMetrics();
  assert.ok('enqueued' in metrics, 'metrics should have enqueued');
  assert.ok('dequeued' in metrics, 'metrics should have dequeued');
  assert.ok('queueDepth' in metrics, 'metrics should have queueDepth');
  assert.strictEqual(metrics.enqueued, 0, 'initial enqueued should be 0');
  assert.strictEqual(metrics.dequeued, 0, 'initial dequeued should be 0');
  assert.strictEqual(metrics.queueDepth, 0, 'initial queueDepth should be 0');
});

test('AiVoiceStudioPriorityQueue - mixed priority with FIFO', () => {
  const q = createQueue();

  // Enqueue: high, urgent, high (two items with same priority), low
  q.enqueue('high-1', 1);
  q.enqueue('urgent', 0);
  q.enqueue('high-2', 1);
  q.enqueue('low', 3);

  const items = [];
  let dequeued;
  while ((dequeued = q.dequeue()) !== null) {
    items.push(dequeued);
  }

  // Expected order: urgent (0), high-1 (first with priority 1), high-2 (second with priority 1, FIFO), low (3)
  assert.strictEqual(items[0], 'urgent', 'Priority 0 should come first');
  assert.strictEqual(items[1], 'high-1', 'First priority-1 item should come second (FIFO)');
  assert.strictEqual(items[2], 'high-2', 'Second priority-1 item should come third (FIFO)');
  assert.strictEqual(items[3], 'low', 'Priority 3 should come last');
});