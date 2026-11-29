import test from 'node:test';
import assert from 'node:assert/strict';
import { VirtualMuseum3dPriorityQueue } from './priority-queue.js';

test('VirtualMuseum3dPriorityQueue - preserves min-heap property on enqueue and dequeue', () => {
  const q = new VirtualMuseum3dPriorityQueue();
  // Enqueue items with various priorities (1=highest, 5=lowest)
  q.enqueue('task-A', 3);
  q.enqueue('task-B', 1);
  q.enqueue('task-C', 5);
  q.enqueue('task-D', 2);

  // Dequeue should always return the lowest priority rank first
  const first = q.dequeue();
  assert.strictEqual(first.item, 'task-B', 'Priority 1 should be dequeued first');

  const second = q.dequeue();
  assert.strictEqual(second.item, 'task-D', 'Priority 2 should be dequeued second');

  const third = q.dequeue();
  assert.strictEqual(third.item, 'task-A', 'Priority 3 should be dequeued third');

  const fourth = q.dequeue();
  assert.strictEqual(fourth.item, 'task-C', 'Priority 5 should be dequeued last');

  // Queue should now be empty
  const empty = q.dequeue();
  assert.strictEqual(empty, null, 'Queue should be empty after all dequeues');
});

test('VirtualMuseum3dPriorityQueue - FIFO ordering on identical priorities', () => {
  const q = new VirtualMuseum3dPriorityQueue();
  q.enqueue('first', 3);
  q.enqueue('second', 3);
  q.enqueue('third', 3);

  const first = q.dequeue();
  assert.strictEqual(first.item, 'first', 'First enqueued should dequeue first among equal priorities');

  const second = q.dequeue();
  assert.strictEqual(second.item, 'second', 'Second enqueued should dequeue second');

  const third = q.dequeue();
  assert.strictEqual(third.item, 'third', 'Third enqueued should dequeue last');
});

test('VirtualMuseum3dPriorityQueue - peek returns highest-priority item without removal', () => {
  const q = new VirtualMuseum3dPriorityQueue();
  q.enqueue('task-high', 1);
  q.enqueue('task-low', 5);

  const peeked = q.peek();
  assert.strictEqual(peeked.item, 'task-high', 'Peek should return the highest-priority item');
  assert.strictEqual(q.dequeue().item, 'task-high', 'Dequeue after peek should still return the highest-priority item');
  // Queue should still have the low-priority item
  const remaining = q.dequeue();
  assert.strictEqual(remaining.item, 'task-low', 'The lower-priority item should remain');
});

test('VirtualMuseum3dPriorityQueue - startDispatcher respects rate limiting and processes items', async () => {
  const q = new VirtualMuseum3dPriorityQueue();
  const processed = [];

  // Enqueue items
  q.enqueue('item-A', 2);
  q.enqueue('item-B', 1);
  q.enqueue('item-C', 3);

  // Start dispatcher with 10ms rate limit
  await q.startDispatcher(10, async (item) => {
    processed.push(item);
  });

  // All three items should have been dispatched
  assert.strictEqual(processed.length, 3, 'All items should be processed by the dispatcher');
  // Order should be by priority: B(1), A(2), C(3)
  assert.strictEqual(processed[0], 'item-B', 'First dispatched should be priority 1');
  assert.strictEqual(processed[1], 'item-A', 'Second dispatched should be priority 2');
  assert.strictEqual(processed[2], 'item-C', 'Third dispatched should be priority 3');
});

test('VirtualMuseum3dPriorityQueue - startDispatcher works with higher rate limit', async () => {
  const q = new VirtualMuseum3dPriorityQueue();
  const processed = [];

  q.enqueue('fast', 1);
  q.enqueue('slow', 2);

  await q.startDispatcher(50, async (item) => {
    processed.push(item);
  });

  assert.strictEqual(processed.length, 2, 'Both items should be processed');
  assert.strictEqual(processed[0], 'fast', 'Priority 1 item should be first');
  assert.strictEqual(processed[1], 'slow', 'Priority 2 item should be second');
});

test('VirtualMuseum3dPriorityQueue - enqueue with invalid priority throws', () => {
  const q = new VirtualMuseum3dPriorityQueue();
  assert.throws(() => q.enqueue('bad', NaN), TypeError, 'Priority must be a finite number');
  assert.throws(() => q.enqueue('bad', Infinity), TypeError, 'Priority must be a finite number');
});

test('VirtualMuseum3dPriorityQueue - depth metric updates correctly', () => {
  const q = new VirtualMuseum3dPriorityQueue();

  assert.strictEqual(q.depth, 0, 'Initial depth should be 0');

  q.enqueue('a', 1);
  assert.strictEqual(q.depth, 1, 'Depth should be 1 after one enqueue');

  q.enqueue('b', 2);
  assert.strictEqual(q.depth, 2, 'Depth should be 2 after two enqueues');

  q.dequeue();
  assert.strictEqual(q.depth, 1, 'Depth should be 1 after one dequeue');

  q.dequeue();
  assert.strictEqual(q.depth, 0, 'Depth should be 0 after two dequeues');
});

test('VirtualMuseum3dPriorityQueue - processed feed is accessible after drain', async () => {
  const q = new VirtualMuseum3dPriorityQueue();
  const items = ['zeta', 'alpha', 'mu'];

  for (const it of items) {
    q.enqueue(it, 3); // same priority -> FIFO
  }

  const processed = q.processed;
  assert.strictEqual(processed.length, 0, 'Processed should be empty before drain');

  // Dequeue all
  for (const it of items) {
    q.dequeue();
  }

  const after = q.processed;
  assert.strictEqual(after.length, 3, 'Processed should have 3 items after drain');
  // FIFO order at same priority
  assert.strictEqual(after[0], 'zeta', 'First enqueued should be first in processed');
  assert.strictEqual(after[1], 'alpha', 'Second enqueued should be second in processed');
  assert.strictEqual(after[2], 'mu', 'Third enqueued should be third in processed');
});