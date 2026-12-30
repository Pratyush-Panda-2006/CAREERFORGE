import test from 'node:test';
import assert from 'node:assert/strict';
import { DeveloperPortfolioPriorityQueue } from './priority-queue.js';

test('max-heap dequeues largest priority first and preserves heap ordering', () => {
  const queue = new DeveloperPortfolioPriorityQueue();
  const priorities = [2, 5, 1, 4, 3, 5, 0];
  priorities.forEach((priority, index) => queue.enqueue(`event-${index}`, priority));
  assert.equal(queue.peek(), 'event-1');
  const result = [];
  while (queue.size) result.push(queue.dequeue());
  assert.deepEqual(result, ['event-1', 'event-5', 'event-3', 'event-4', 'event-0', 'event-2', 'event-6']);
  assert.equal(queue.dequeue(), undefined);
});

test('min-heap ordering is supported', () => {
  const queue = new DeveloperPortfolioPriorityQueue({ order: 'min' });
  queue.enqueue('middle', 2);
  queue.enqueue('last', 3);
  queue.enqueue('first', 1);
  assert.deepEqual([queue.dequeue(), queue.dequeue(), queue.dequeue()], ['first', 'middle', 'last']);
});

test('events with equal priority are dispatched FIFO', () => {
  const queue = new DeveloperPortfolioPriorityQueue();
  queue.enqueue('first', 7);
  queue.enqueue('second', 7);
  queue.enqueue('third', 7);
  assert.deepEqual([queue.dequeue(), queue.dequeue(), queue.dequeue()], ['first', 'second', 'third']);
});

test('bounded capacity rejects overflow and reports backpressure metrics', () => {
  const queue = new DeveloperPortfolioPriorityQueue({ maxQueueSize: 2 });
  assert.equal(queue.enqueue('a', 1), true);
  assert.equal(queue.enqueue('b', 2), true);
  assert.equal(queue.enqueue('c', 3), false);
  assert.deepEqual(queue.metrics, {
    enqueued: 2, dequeued: 0, dispatched: 0, failed: 0, dropped: 1,
    maxDepth: 2, depth: 2, capacity: 2, backpressure: true, dispatching: false,
  });
});

test('rate-limited dispatcher spaces dequeue timing and drains by priority', async () => {
  const queue = new DeveloperPortfolioPriorityQueue();
  queue.enqueue('normal', 2);
  queue.enqueue('urgent', 4);
  const calls = [];
  const times = [];
  const started = Date.now();
  const stop = queue.startDispatcher(35, async (item) => {
    calls.push(item);
    times.push(Date.now() - started);
  });
  await new Promise((resolve) => setTimeout(resolve, 105));
  stop();
  assert.deepEqual(calls, ['urgent', 'normal']);
  assert.ok(times[0] >= 25, `first dispatch happened after ${times[0]}ms`);
  assert.ok(times[1] - times[0] >= 25, `dispatches were only ${times[1] - times[0]}ms apart`);
  assert.equal(queue.metrics.dispatched, 2);
  assert.equal(queue.metrics.depth, 0);
});

test('dispatcher catches handler failures and can stop without losing remaining events', async () => {
  const queue = new DeveloperPortfolioPriorityQueue();
  queue.enqueue('bad', 2);
  queue.enqueue('pending', 1);
  let signalFailure;
  const firstFailure = new Promise((resolve) => { signalFailure = resolve; });
  const stop = queue.startDispatcher(20, () => {
    signalFailure();
    throw new Error('handler failed');
  });
  await firstFailure;
  await new Promise((resolve) => setImmediate(resolve));
  stop();
  assert.equal(queue.metrics.failed, 1);
  assert.equal(queue.dequeue(), 'pending');
});
