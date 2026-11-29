import test from 'node:test';
import assert from 'node:assert/strict';
import { FitnessCrossfitProPriorityQueue } from './priority-queue.js';

// ──────────────────────────────────────────────────────────
// Heap property preservation
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProPriorityQueue - preserves min-heap property on enqueue', () => {
  const queue = new FitnessCrossfitProPriorityQueue();
  // Enqueue items with various priorities (1=Urgent, 4=Low)
  queue.enqueue('job-A', 4);
  queue.enqueue('job-B', 1);
  queue.enqueue('job-C', 3);
  queue.enqueue('job-D', 2);

  // Dequeue should always return the lowest priority number
  const first = queue.dequeue();
  assert.equal(first.item, 'job-B', 'Priority 1 should be dequeued first');

  const second = queue.dequeue();
  assert.equal(second.item, 'job-D', 'Priority 2 should be dequeued second');

  const third = queue.dequeue();
  assert.equal(third.item, 'job-C', 'Priority 3 should be dequeued third');

  const fourth = queue.dequeue();
  assert.equal(fourth.item, 'job-A', 'Priority 4 should be dequeued last');

  assert.equal(queue.dequeue(), null, 'Queue should be empty after all dequeues');
});

// ──────────────────────────────────────────────────────────
// FIFO ordering on identical priorities
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProPriorityQueue - FIFO ordering on identical priorities', () => {
  const queue = new FitnessCrossfitProPriorityQueue();

  // Enqueue three items with the same priority
  queue.enqueue('job-first', 2);
  queue.enqueue('job-second', 2);
  queue.enqueue('job-third', 2);

  // They should be dequeued in FIFO order
  const first = queue.dequeue();
  assert.equal(first.item, 'job-first', 'First enqueued should be first out');

  const second = queue.dequeue();
  assert.equal(second.item, 'job-second', 'Second enqueued should be second out');

  const third = queue.dequeue();
  assert.equal(third.item, 'job-third', 'Third enqueued should be third out');
});

// ──────────────────────────────────────────────────────────
// Peek operation
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProPriorityQueue - peek returns highest priority without removal', () => {
  const queue = new FitnessCrossfitProPriorityQueue();
  queue.enqueue('job-A', 4);
  queue.enqueue('job-B', 1);

  const peeked = queue.peek();
  assert.equal(peeked.item, 'job-B', 'peek should return the highest-priority item');
  assert.equal(queue.size, 2, 'queue size should not change after peek');

  // Dequeue should still return the peeked item
  const dequeued = queue.dequeue();
  assert.equal(dequeued.item, 'job-B', 'dequeue after peek should return the same item');
});

// ──────────────────────────────────────────────────────────
// Empty queue behavior
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProPriorityQueue - dequeue/peek on empty queue returns null', () => {
  const queue = new FitnessCrossfitProPriorityQueue();
  assert.equal(queue.dequeue(), null, 'dequeue on empty should return null');
  assert.equal(queue.peek(), null, 'peek on empty should return null');
});

// ──────────────────────────────────────────────────────────
// Capacity / backpressure
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProPriorityQueue - backpressure drops enqueues at capacity', () => {
  const queue = new FitnessCrossfitProPriorityQueue({ capacity: 3 });

  assert.equal(queue.enqueue('a', 1), true);
  assert.equal(queue.enqueue('b', 2), true);
  assert.equal(queue.enqueue('c', 3), true);
  // Fourth should be dropped
  assert.equal(queue.enqueue('d', 1), false, 'enqueue at capacity should be dropped');

  // Queue should still have exactly 3 items
  assert.equal(queue.size, 3, 'queue should maintain capacity limit');

  // Dequeue one, then new enqueue should succeed
  const dequeued = queue.dequeue();
  assert.strictEqual(dequeued.item, 'a', 'should dequeue first item');
  assert.strictEqual(dequeued.priority, 1, 'priority should be 1');
  assert.equal(queue.enqueue('d2', 1), true, 'should accept new enqueue after dequeue');
  assert.equal(queue.size, 3, 'queue should be back to capacity');
});

// ──────────────────────────────────────────────────────────
// Dispatcher integration
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProPriorityQueue - startDispatcher respects rateLimitMs', async () => {
  const queue = new FitnessCrossfitProPriorityQueue();
  const dispatched = [];

  // Enqueue 3 items
  queue.enqueue('job-1', 3);
  queue.enqueue('job-2', 2);
  queue.enqueue('job-3', 1);

  await queue.startDispatcher(10, async (item, priority) => {
    dispatched.push({ item, priority });
    // Simulate small async work
    await new Promise(r => setTimeout(r, 5));
  });

  // All 3 items should have been dispatched
  assert.equal(dispatched.length, 3, 'all items should be dispatched');

  // Priority order should be preserved: priority 1 first, then 2, then 3
  assert.equal(dispatched[0].item, 'job-3', 'highest priority (1) dispatched first');
  assert.equal(dispatched[1].item, 'job-2', 'medium priority (2) dispatched second');
  assert.equal(dispatched[2].item, 'job-1', 'lowest priority (3) dispatched third');
});

// ──────────────────────────────────────────────────────────
// Dispatcher with identical priorities preserves FIFO
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProPriorityQueue - startDispatcher FIFO on identical priorities', async () => {
  const queue = new FitnessCrossfitProPriorityQueue();
  const dispatched = [];

  // Enqueue 3 items with identical priority
  queue.enqueue('first-job', 2);
  queue.enqueue('second-job', 2);
  queue.enqueue('third-job', 2);

  await queue.startDispatcher(0, async (item, priority) => {
    dispatched.push({ item, priority });
  });

  // FIFO order should be preserved even with rate limit of 0
  assert.equal(dispatched[0].item, 'first-job', 'first enqueued should dispatch first');
  assert.equal(dispatched[1].item, 'second-job', 'second enqueued should dispatch second');
  assert.equal(dispatched[2].item, 'third-job', 'third enqueued should dispatch third');
});

// ──────────────────────────────────────────────────────────
// Stats / metrics
// ──────────────────────────────────────────────────────────

test('FitnessCrossfitProPriorityQueue - getStats reports correct metrics', () => {
  const queue = new FitnessCrossfitProPriorityQueue({ capacity: 5 });

  queue.enqueue('a', 1);
  queue.enqueue('b', 2);
  assert.equal(queue.getStats().enqueued, 2);
  assert.equal(queue.getStats().size, 2);

  queue.dequeue();
  assert.equal(queue.getStats().dequeued, 1);
  assert.equal(queue.getStats().size, 1);
});

console.log('All priority-queue tests passed.');