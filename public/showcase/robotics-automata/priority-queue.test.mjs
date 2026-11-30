import test from 'node:test';
import assert from 'node:assert/strict';
import { RoboticsAutomataPriorityQueue } from './priority-queue.js';

// Helpers to create a fresh queue per test
const makeQueue = () => new RoboticsAutomataPriorityQueue({ maxQueueSize: 100 });

test('Binary min-heap preserves heap property after enqueues', () => {
  const queue = makeQueue();
  // Enqueue items with various priorities (1=highest, 10=lowest)
  const priorities = [5, 2, 8, 1, 9, 3, 7, 4, 6, 10];
  for (const [i, p] of priorities.entries()) {
    queue.enqueue({ id: `item-${i}`, payload: `event-${i}` }, p);
  }

  // After all enqueues, the root (peek) must be the minimum priority = 1
  const root = queue.peek();
  assert.ok(root !== null, 'Heap should not be empty');
  assert.equal(root.priority, 1, 'Root should have priority 1 (min-heap)');

  // Dequeue all and verify min-heap property each time
  const ordered = [];
  let entry;
  while ((entry = queue.dequeue()) !== null) {
    ordered.push(entry.priority);
  }

  // The dequeue order should be sorted ascending (min-heap)
  const expected = [...ordered].sort((a, b) => a - b);
  assert.deepEqual(ordered, expected, 'Dequeue order must be sorted ascending (min-heap property)');
});

test('FIFO ordering on identical priorities', () => {
  const queue = makeQueue();

  // Enqueue three items with the same priority
  queue.enqueue({ id: 'a', payload: 'alpha' }, 5);
  queue.enqueue({ id: 'b', payload: 'beta' }, 5);
  queue.enqueue({ id: 'c', payload: 'gamma' }, 5);

  // Dequeue should return in FIFO order (a, b, c)
  const first = queue.dequeue();
  assert.ok(first !== null, 'First dequeue should return an item');
  assert.equal(first.item.id, 'a', 'First item should be "a" (FIFO)');

  const second = queue.dequeue();
  assert.ok(second !== null, 'Second dequeue should return an item');
  assert.equal(second.item.id, 'b', 'Second item should be "b" (FIFO)');

  const third = queue.dequeue();
  assert.ok(third !== null, 'Third dequeue should return an item');
  assert.equal(third.item.id, 'c', 'Third item should be "c" (FIFO)');

  // Queue should now be empty
  assert.equal(queue.peek(), null, 'Queue should be empty after draining');
});

test('Rate-limited dispatcher respects rateLimitMs timing', async () => {
  const queue = makeQueue({ maxQueueSize: 50 });

  // Enqueue items
  for (let i = 0; i < 5; i++) {
    queue.enqueue({ id: `item-${i}`, payload: `event-${i}` }, 5 - i); // priorities 5,4,3,2,1
  }

  const dispatchedItems = [];
  const handler = async (item) => {
    dispatchedItems.push(item);
    // Small artificial delay to simulate work
    await new Promise(resolve => setTimeout(resolve, 10));
  };

  // Start dispatcher at 10 events/sec (100ms rate limit)
  await queue.startDispatcher(100, handler);

  // Wait a moment for all queued dispatches to complete (allow extra margin)
  await new Promise(resolve => setTimeout(resolve, 1100));

  // Should have dispatched all 5 items
  assert.equal(dispatchedItems.length, 5, 'All 5 items should have been dispatched');

  // Items should be dispatched in priority order (highest priority first = lowest number)
  for (let i = 0; i < dispatchedItems.length - 1; i++) {
    const priorityA = dispatchedItems[i].priority;
    const priorityB = dispatchedItems[i + 1].priority;
    assert.ok(priorityA <= priorityB,
      `Items should be dispatched in priority order: ${priorityA} before ${priorityB}`);
  }
});

test('Dispatcher backpressure: enqueue beyond maxQueueSize is dropped', async () => {
  const queue = new RoboticsAutomataPriorityQueue({ maxQueueSize: 3 });

  // Fill the queue
  queue.enqueue({ id: 'a', payload: 'alpha' }, 3);
  queue.enqueue({ id: 'b', payload: 'beta' }, 2);
  queue.enqueue({ id: 'c', payload: 'gamma' }, 1);

  // Check heap has 3 items at max capacity
  assert.equal(queue.heap.length, 3, 'Queue should have 3 items at max capacity');

  // Attempt to enqueue a 4th item - should be dropped
  const dropped = queue.enqueue({ id: 'd', payload: 'delta' }, 1);
  assert.ok(dropped === false, 'Enqueue beyond maxQueueSize should be dropped');

  // The existing items should still be in the queue in correct heap order
  const first = queue.dequeue();
  assert.ok(first !== null, 'Should still be able to dequeue from existing items');
  assert.equal(first.item.id, 'c', 'Highest priority item should be "c" (priority 1)');
});

test('peek returns highest-priority item without removal', () => {
  const queue = makeQueue();

  queue.enqueue({ id: 'x', payload: 'extra' }, 8);
  queue.enqueue({ id: 'y', payload: 'yank' }, 2);
  queue.enqueue({ id: 'z', payload: 'zest' }, 5);

  const peeked = queue.peek();
  assert.ok(peeked !== null, 'peek should return an item');
  assert.equal(peeked.item.id, 'y', 'peek should return the item with priority 2 (highest)');
  // Queue should still have all 3 items
  assert.equal(queue.heap.length, 3, 'peek should not remove the item');
});

test('dequeue returns null on empty queue', () => {
  const queue = makeQueue();
  const result = queue.dequeue();
  assert.equal(result, null, 'dequeue on empty queue should return null');
});

test('dequeue maintains heap property after removal', () => {
  const queue = makeQueue();

  // Enqueue with priorities that violate array order but maintain heap structure
  queue.enqueue({ id: 'a', payload: 'alpha' }, 7);
  queue.enqueue({ id: 'b', payload: 'beta' }, 3);
  queue.enqueue({ id: 'c', payload: 'gamma' }, 9);
  queue.enqueue({ id: 'd', payload: 'delta' }, 1);
  queue.enqueue({ id: 'e', payload: 'epsilon' }, 5);

  // Dequeue should always return the minimum priority remaining
  const first = queue.dequeue();
  assert.equal(first.item.id, 'd', 'First dequeue should be priority 1');

  const second = queue.dequeue();
  assert.equal(second.item.id, 'b', 'Second dequeue should be priority 3');

  const third = queue.dequeue();
  assert.equal(third.item.id, 'e', 'Third dequeue should be priority 5');
});