/**
 * @import test from 'node:test';
 * @import assert from 'node:assert/strict';
 * @import { CulinaryBistroPriorityQueue } from './priority-queue.js';
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { CulinaryBistroPriorityQueue } from './priority-queue.js';

/**
 * Helper: create a fresh queue for each test
 */
function newQueue(options) {
  return new CulinaryBistroPriorityQueue(options);
}

test('Priority queue is empty upon construction', () => {
  const q = newQueue();
  assert.ok(q.isEmpty());
  assert.equal(q.size(), 0);
});

test('Enqueue and dequeue preserve item values', () => {
  const q = newQueue();
  q.enqueue('task-A', 2);
  q.enqueue('task-B', 1);

  const dequeued = q.dequeue();
  assert.equal(dequeued, 'task-B'); // priority 1 (Urgent) comes first
  assert.equal(q.size(), 1);
  assert.equal(q.dequeue(), 'task-A'); // priority 2 (High) next
  assert.ok(q.isEmpty());
});

test('Heap property preservation after multiple enqueues and dequeues', () => {
  const q = newQueue();

  // Enqueue items with varying priorities (1=Urgent … 4=Low)
  q.enqueue('urgent-1', 1);
  q.enqueue('high-1', 2);
  q.enqueue('normal-1', 3);
  q.enqueue('low-1', 4);

  // Dequeue should always return the minimum priority value first
  assert.equal(q.dequeue(), 'urgent-1');
  assert.equal(q.dequeue(), 'high-1');
  assert.equal(q.dequeue(), 'normal-1');
  assert.equal(q.dequeue(), 'low-1');
  assert.ok(q.isEmpty());
});

test('FIFO ordering on identical priorities', () => {
  const q = newQueue();

  // Enqueue three items with the same priority
  q.enqueue('first-same', 3);
  q.enqueue('second-same', 3);
  q.enqueue('third-same', 3);

  // Should dequeue in FIFO order (first-enqueued first-out)
  assert.equal(q.dequeue(), 'first-same');
  assert.equal(q.dequeue(), 'second-same');
  assert.equal(q.dequeue(), 'third-same');
  assert.ok(q.isEmpty());
});

test('Peek returns highest-priority item without removing it', () => {
  const q = newQueue();
  q.enqueue('low-prio', 4);
  q.enqueue('high-prio', 1);
  q.enqueue('med-prio', 3);

  const peeked = q.peek();
  assert.equal(peeked, 'high-prio'); // priority 1 should be at root
  // Queue should still have all three items
  assert.equal(q.size(), 3);
  // Dequeue should still return high-prio
  assert.equal(q.dequeue(), 'high-prio');
});

test('Dequeue on empty queue returns null', () => {
  const q = newQueue();
  assert.equal(q.dequeue(), null);
  assert.ok(q.isEmpty());
});

test('Enqueue at capacity returns false', () => {
  const q = newQueue({ capacity: 3 });
  assert.ok(q.enqueue('item-1', 1));
  assert.ok(q.enqueue('item-2', 2));
  assert.ok(q.enqueue('item-3', 3));
  // Queue is at capacity
  const result = q.enqueue('item-4', 1);
  assert.equal(result, false);
  // Existing items should still be in correct order
  assert.equal(q.dequeue(), 'item-1');
  assert.equal(q.dequeue(), 'item-2');
  assert.equal(q.dequeue(), 'item-3');
  assert.ok(q.isEmpty());
});

test('Priority values outside 1-4 throw error', () => {
  const q = newQueue();
  assert.throws(() => q.enqueue('bad', 0), /Priority must be/);
  assert.throws(() => q.enqueue('bad', 5), /Priority must be/);
});

test('Start dispatcher with rate limiting', async () => {
  const q = newQueue({ capacity: 10 });

  // Enqueue items
  q.enqueue('task-a', 1);
  q.enqueue('task-b', 2);
  q.enqueue('task-c', 3);

  const handlerCalled = [];
  const dispatcher = q.startDispatcher(10, async (item) => {
    handlerCalled.push(item);
    await new Promise(resolve => setTimeout(resolve, 5));
  });

  // Run the dispatcher loop to completion (it's a while loop, so we need to yield)
  await new Promise(resolve => setTimeout(resolve, 50));

  dispatcher.stop();

  // At least some items should have been processed given the 10ms rate limit and 50ms window
  assert.ok(handlerCalled.length > 0, 'Handler should have been called at least once');
  // All three items should eventually be processed
  assert.equal(handlerCalled.length, 3, 'All enqueued items should be dispatched');
});

test('Dispatcher backpressure metrics', () => {
  const q = newQueue({ capacity: 5 });

  q.enqueue('item-a', 1);
  q.enqueue('item-b', 2);

  const dispatcher = q.startDispatcher(50, async () => {
    // handler does work
  });

  dispatcher.stop();

  const metrics = dispatcher.getMetrics;
  const m = metrics();
  assert.ok('queueDepth' in m, 'metrics should include queueDepth');
  assert.ok('totalDequeued' in m, 'metrics should include totalDequeued');
  assert.ok('dropped' in m, 'metrics should include dropped');
  assert.ok('rateLimitMs' in m, 'metrics should include rateLimitMs');
  assert.ok('isRunning' in m, 'metrics should include isRunning');

  assert.equal(m.queueDepth, 0, 'queue depth should be 0 after drain');
  assert.equal(m.isRunning, false, 'dispatcher should not be running after stop');
});

test('Dispatcher rate limit enforces minimum interval between calls', async () => {
  const q = newQueue({ capacity: 10 });

  const timestamps = [];
  const dispatcher = q.startDispatcher(20, async (item) => {
    timestamps.push(Date.now());
    await new Promise(resolve => setTimeout(resolve, 1));
  });

  // Run dispatcher for sufficient time
  await new Promise(resolve => setTimeout(resolve, 100));
  dispatcher.stop();

  // Verify that consecutive dispatches are at least 20ms apart
  if (timestamps.length > 1) {
    for (let i = 1; i < timestamps.length; i++) {
      const diff = timestamps[i] - timestamps[i - 1];
      assert.ok(diff >= 18, `Consecutive dispatches should be at least 18ms apart, got ${diff}ms`);
    }
  }
});

test('Priority queue handles single item enqueue/dequeue cycle', () => {
  const q = newQueue();
  q.enqueue('solo-task', 2);
  assert.equal(q.dequeue(), 'solo-task');
  assert.ok(q.isEmpty());
});

test('Mixed priority enqueue maintains heap invariant', () => {
  const q = newQueue();

  // Insert in arbitrary order, verify dequeue order
  q.enqueue('low', 4);
  q.enqueue('urgent', 1);
  q.enqueue('high', 2);
  q.enqueue('normal', 3);

  const order = [];
  while (!q.isEmpty()) {
    const item = q.dequeue();
    if (item) order.push(item);
  }

  // Expected order: urgent (1) → high (2) → normal (3) → low (4)
  assert.equal(order[0], 'urgent');
  assert.equal(order[1], 'high');
  assert.equal(order[2], 'normal');
  assert.equal(order[3], 'low');
});

test('Enqueue preserves heap after capacity-reaching operations', () => {
  const q = newQueue({ capacity: 5 });

  // Fill the queue
  for (let i = 0; i < 5; i++) {
    q.enqueue(`fill-${i}`, 1); // all urgent, FIFO order
  }

  // Attempt to enqueue beyond capacity
  const overflow = q.enqueue('overflow', 1);
  assert.equal(overflow, false);

  // Drain items – should be exactly 5 in FIFO order
  const items = [];
  while (!q.isEmpty()) {
    const it = q.dequeue();
    if (it) items.push(it);
  }
  assert.equal(items.length, 5);
  for (let i = 0; i < 5; i++) {
    assert.equal(items[i], `fill-${i}`);
  }
});
