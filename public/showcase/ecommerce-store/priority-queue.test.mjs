import test from 'node:test';
import assert from 'node:assert/strict';
import { EcommerceStorePriorityQueue } from './priority-queue.js';

test('max-heap orders larger priorities first and maintains the heap after removals', () => {
  const queue = new EcommerceStorePriorityQueue();
  [2, 5, 1, 4, 3, 5, 0].forEach((priority, index) => queue.enqueue(`task-${index}`, priority));
  assert.equal(queue.peek(), 'task-1');
  const tasks = [];
  while (queue.size) tasks.push(queue.dequeue());
  assert.deepEqual(tasks, ['task-1', 'task-5', 'task-3', 'task-4', 'task-0', 'task-2', 'task-6']);
  assert.equal(queue.dequeue(), undefined);
});

test('min-heap mode orders smaller priorities first', () => {
  const queue = new EcommerceStorePriorityQueue({ order: 'min' });
  queue.enqueue('medium', 2);
  queue.enqueue('low', 1);
  queue.enqueue('high', 3);
  assert.deepEqual([queue.dequeue(), queue.dequeue(), queue.dequeue()], ['low', 'medium', 'high']);
});

test('identical priorities dequeue in FIFO order', () => {
  const queue = new EcommerceStorePriorityQueue();
  ['first', 'second', 'third'].forEach((value) => queue.enqueue(value, 8));
  assert.deepEqual([queue.dequeue(), queue.dequeue(), queue.dequeue()], ['first', 'second', 'third']);
});

test('capacity limit rejects overflow and exposes queue backpressure metrics', () => {
  const queue = new EcommerceStorePriorityQueue({ maxQueueSize: 2 });
  assert.equal(queue.enqueue('a', 1), true);
  assert.equal(queue.enqueue('b', 2), true);
  assert.equal(queue.enqueue('c', 3), false);
  assert.equal(queue.metrics.backpressure, true);
  assert.equal(queue.metrics.depth, 2);
  assert.equal(queue.metrics.dropped, 1);
  assert.equal(queue.metrics.maxDepth, 2);
});

test('rate-limited dispatcher waits between events and respects heap priority', async () => {
  const queue = new EcommerceStorePriorityQueue();
  queue.enqueue('standard order', 2);
  queue.enqueue('fraud alert', 4);
  const items = [];
  const times = [];
  const start = Date.now();
  const stop = queue.startDispatcher(35, async (item) => { items.push(item); times.push(Date.now() - start); });
  await new Promise((resolve) => setTimeout(resolve, 105));
  stop();
  assert.deepEqual(items, ['fraud alert', 'standard order']);
  assert.ok(times[0] >= 25);
  assert.ok(times[1] - times[0] >= 25);
  assert.equal(queue.metrics.dispatched, 2);
});

test('dispatcher records handler errors while preserving later queue items', async () => {
  const queue = new EcommerceStorePriorityQueue();
  queue.enqueue('broken handler item', 2);
  queue.enqueue('still queued', 1);
  let notify;
  const failed = new Promise((resolve) => { notify = resolve; });
  const stop = queue.startDispatcher(20, () => { notify(); throw new Error('failure'); });
  await failed;
  await new Promise((resolve) => setImmediate(resolve));
  stop();
  assert.equal(queue.metrics.failed, 1);
  assert.equal(queue.dequeue(), 'still queued');
});
