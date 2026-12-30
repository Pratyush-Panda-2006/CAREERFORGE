import test from 'node:test';
import assert from 'node:assert/strict';
import { FestivalHubPriorityQueue } from './priority-queue.js';

test('max heap returns entries by descending priority and preserves heap property', () => {
  const queue = new FestivalHubPriorityQueue();
  [2, 5, 1, 4, 3, 5, 0].forEach((priority, index) => queue.enqueue(`task-${index}`, priority));
  assert.equal(queue.peek(), 'task-1');
  const result = [];
  while (queue.size) result.push(queue.dequeue());
  assert.deepEqual(result, ['task-1', 'task-5', 'task-3', 'task-4', 'task-0', 'task-2', 'task-6']);
  assert.equal(queue.dequeue(), undefined);
});

test('min heap returns lowest priority first', () => {
  const queue = new FestivalHubPriorityQueue({ order: 'min' });
  queue.enqueue('middle', 2);
  queue.enqueue('last', 3);
  queue.enqueue('first', 1);
  assert.deepEqual([queue.dequeue(), queue.dequeue(), queue.dequeue()], ['first', 'middle', 'last']);
});

test('equal priority tasks keep FIFO ordering', () => {
  const queue = new FestivalHubPriorityQueue();
  queue.enqueue('first', 4);
  queue.enqueue('second', 4);
  queue.enqueue('third', 4);
  assert.deepEqual([queue.dequeue(), queue.dequeue(), queue.dequeue()], ['first', 'second', 'third']);
});

test('bounded queue rejects additional events and tracks backpressure', () => {
  const queue = new FestivalHubPriorityQueue({ maxQueueSize: 2 });
  assert.equal(queue.enqueue('a', 1), true);
  assert.equal(queue.enqueue('b', 2), true);
  assert.equal(queue.enqueue('c', 3), false);
  assert.equal(queue.metrics.backpressure, true);
  assert.equal(queue.metrics.depth, 2);
  assert.equal(queue.metrics.dropped, 1);
  assert.equal(queue.metrics.maxDepth, 2);
});

test('dispatcher honors the minimum rate interval while dequeuing by priority', async () => {
  const queue = new FestivalHubPriorityQueue();
  queue.enqueue('normal', 2);
  queue.enqueue('urgent', 4);
  const calls = [];
  const times = [];
  const started = Date.now();
  const stop = queue.startDispatcher(35, async (item) => { calls.push(item); times.push(Date.now() - started); });
  await new Promise((resolve) => setTimeout(resolve, 105));
  stop();
  assert.deepEqual(calls, ['urgent', 'normal']);
  assert.ok(times[0] >= 25);
  assert.ok(times[1] - times[0] >= 25);
  assert.equal(queue.metrics.dispatched, 2);
});

test('handler failures are counted and queue remains usable', async () => {
  const queue = new FestivalHubPriorityQueue();
  queue.enqueue('failure', 2);
  queue.enqueue('remaining', 1);
  let notifyFailure;
  const failed = new Promise((resolve) => { notifyFailure = resolve; });
  const stop = queue.startDispatcher(20, () => { notifyFailure(); throw new Error('handler error'); });
  await failed;
  await new Promise((resolve) => setImmediate(resolve));
  stop();
  assert.equal(queue.metrics.failed, 1);
  assert.equal(queue.dequeue(), 'remaining');
});
