import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VrMetaverseHubPriorityQueue,
  PRIORITY_MAP,
  PRIORITY_LABELS
} from './priority-queue.js';

describe('VrMetaverseHubPriorityQueue', () => {
  it('preserves binary max-heap priority ordering across arbitrary insertions', () => {
    const queue = new VrMetaverseHubPriorityQueue({ mode: 'max' });

    queue.enqueue('Foveated LOD Texture', 'low');
    queue.enqueue('WebXR Render Abort Guard', 'urgent');
    queue.enqueue('Inverse Kinematics Pose', 'normal');
    queue.enqueue('Spatial Audio Raycast', 'high');
    queue.enqueue('Custom Out-of-band Tick', 10);

    assert.equal(queue.size, 5);
    assert.equal(queue.isEmpty(), false);

    // Peak highest priority item
    const peeked = queue.peek();
    assert.equal(peeked.item, 'Custom Out-of-band Tick');
    assert.equal(peeked.priority, 10);
    assert.equal(queue.size, 5, 'Peek must not alter queue size');

    // Dequeue sequence: 10 -> Urgent(4) -> High(3) -> Normal(2) -> Low(1)
    const dequeued = [];
    while (!queue.isEmpty()) {
      dequeued.push(queue.dequeue().item);
    }

    assert.deepEqual(dequeued, [
      'Custom Out-of-band Tick',
      'WebXR Render Abort Guard',
      'Spatial Audio Raycast',
      'Inverse Kinematics Pose',
      'Foveated LOD Texture'
    ]);

    assert.equal(queue.isEmpty(), true);
    assert.equal(queue.dequeue(), null);
    assert.equal(queue.peek(), null);
  });

  it('supports binary min-heap ordering when configured with mode="min"', () => {
    const queue = new VrMetaverseHubPriorityQueue({ mode: 'min' });

    queue.enqueue('Event-4', 4);
    queue.enqueue('Event-1', 1);
    queue.enqueue('Event-3', 3);
    queue.enqueue('Event-2', 2);

    assert.equal(queue.peek().item, 'Event-1');

    const dequeued = [];
    while (!queue.isEmpty()) {
      dequeued.push(queue.dequeue().item);
    }

    assert.deepEqual(dequeued, ['Event-1', 'Event-2', 'Event-3', 'Event-4']);
  });

  it('preserves strict FIFO ordering for events with identical priorities', () => {
    const queue = new VrMetaverseHubPriorityQueue({ mode: 'max' });

    // Enqueue 6 items all with identical priority rank ('high')
    const highTasks = ['High-Alpha', 'High-Beta', 'High-Gamma', 'High-Delta', 'High-Epsilon', 'High-Zeta'];
    highTasks.forEach((task) => queue.enqueue(task, 'high'));

    // Interleave with urgent and low events to force multiple heap sift-up and sink-down operations
    queue.enqueue('Urgent-First', 'urgent');
    queue.enqueue('Urgent-Second', 'urgent');
    queue.enqueue('Low-First', 'low');
    queue.enqueue('Low-Second', 'low');

    const drainSequence = [];
    while (!queue.isEmpty()) {
      drainSequence.push(queue.dequeue().item);
    }

    assert.deepEqual(drainSequence, [
      'Urgent-First',
      'Urgent-Second',
      ...highTasks,
      'Low-First',
      'Low-Second'
    ]);
  });

  it('enforces backpressure capacity and tracks queue metrics accurately', () => {
    const queue = new VrMetaverseHubPriorityQueue({
      maxCapacity: 3,
      highWaterMark: 2
    });

    assert.equal(queue.getMetrics().backpressureLevel, 'nominal');

    const e1 = queue.enqueue('Task-1', 'normal');
    assert.ok(e1);
    assert.equal(queue.getMetrics().backpressureLevel, 'nominal');

    const e2 = queue.enqueue('Task-2', 'high');
    assert.ok(e2);
    assert.equal(queue.getMetrics().backpressureLevel, 'elevated');

    const e3 = queue.enqueue('Task-3', 'urgent');
    assert.ok(e3);
    assert.equal(queue.getMetrics().backpressureLevel, 'saturated');
    assert.equal(queue.size, 3);

    // Queue is now at capacity: e4 should be dropped due to backpressure
    const e4 = queue.enqueue('Task-4-Overflow', 'urgent');
    assert.equal(e4, null, 'Enqueuing beyond maxCapacity must drop event');

    const metrics = queue.getMetrics();
    assert.equal(metrics.depth, 3);
    assert.equal(metrics.enqueuedCount, 3);
    assert.equal(metrics.droppedCount, 1);
    assert.equal(metrics.backpressureLevel, 'saturated');
  });

  it('enforces rate-limited dequeue timing via token-bucket dispatcher', async () => {
    const queue = new VrMetaverseHubPriorityQueue({
      mode: 'max',
      bucketCapacity: 1
    });

    queue.enqueue('Low Task', 'low');
    queue.enqueue('Urgent Task', 'urgent');
    queue.enqueue('High Task A', 'high');
    queue.enqueue('High Task B', 'high');

    const rateLimitMs = 40;
    const dispatched = [];
    const timestamps = [];

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        queue.stopDispatcher();
        reject(new Error('Dispatcher timed out waiting for queue drain'));
      }, 2500);

      queue.startDispatcher(rateLimitMs, async (entry) => {
        dispatched.push(entry.item);
        timestamps.push(Date.now());
        if (dispatched.length === 4) {
          clearTimeout(timeout);
          queue.stopDispatcher();
          resolve();
        }
      });
    });

    // Verify correct priority & FIFO ordering
    assert.deepEqual(dispatched, [
      'Urgent Task',
      'High Task A',
      'High Task B',
      'Low Task'
    ]);
    assert.equal(queue.size, 0);

    // Timing check: 4 items at 40ms interval with bucket capacity 1 takes at least ~80-120ms
    const totalElapsed = timestamps[timestamps.length - 1] - timestamps[0];
    assert.ok(
      totalElapsed >= rateLimitMs * 2,
      `Expected totalElapsed >= ${rateLimitMs * 2}ms, got ${totalElapsed}ms`
    );
  });

  it('halts dispatching cleanly on stopDispatcher() and preserves state', async () => {
    const queue = new VrMetaverseHubPriorityQueue({ bucketCapacity: 1 });
    queue.enqueue('First Event', 'urgent');
    queue.enqueue('Second Event', 'high');
    queue.enqueue('Third Event', 'normal');

    const dispatched = [];
    const controller = queue.startDispatcher(60, (entry) => {
      dispatched.push(entry.item);
      queue.stopDispatcher();
    });

    assert.equal(controller.isRunning(), true);

    await new Promise((resolve) => setTimeout(resolve, 120));

    assert.equal(controller.isRunning(), false);
    assert.deepEqual(dispatched, ['First Event']);
    assert.equal(queue.size, 2);
    assert.equal(queue.peek().item, 'Second Event');
  });

  it('provides non-mutating getSortedSnapshot and toArray', () => {
    const queue = new VrMetaverseHubPriorityQueue();
    queue.enqueue('Task-C', 1);
    queue.enqueue('Task-A', 4);
    queue.enqueue('Task-B', 3);

    const snapshot = queue.getSortedSnapshot();
    assert.deepEqual(
      snapshot.map((e) => e.item),
      ['Task-A', 'Task-B', 'Task-C']
    );

    // Original queue size and contents are unmodified
    assert.equal(queue.size, 3);
    assert.equal(queue.peek().item, 'Task-A');

    const arr = queue.toArray();
    assert.equal(arr.length, 3);
  });

  it('supports clear() and reset of heap', () => {
    const queue = new VrMetaverseHubPriorityQueue();
    queue.enqueue('Item-1', 'normal');
    queue.enqueue('Item-2', 'urgent');
    assert.equal(queue.size, 2);

    queue.clear();
    assert.equal(queue.size, 0);
    assert.equal(queue.isEmpty(), true);
    assert.equal(queue.peek(), null);
    assert.equal(queue.dequeue(), null);
  });

  it('validates constructor options, priority ranks, and dispatcher inputs', () => {
    assert.throws(() => new VrMetaverseHubPriorityQueue({ mode: 'invalid' }), RangeError);
    assert.throws(() => new VrMetaverseHubPriorityQueue({ maxCapacity: -1 }), RangeError);
    assert.throws(() => new VrMetaverseHubPriorityQueue({ highWaterMark: 0 }), RangeError);
    assert.throws(() => new VrMetaverseHubPriorityQueue({ bucketCapacity: -5 }), RangeError);
    assert.throws(() => new VrMetaverseHubPriorityQueue({ now: 'not-a-fn' }), TypeError);

    const queue = new VrMetaverseHubPriorityQueue();
    assert.throws(() => queue.enqueue('Item', 'non-existent-rank'), TypeError);
    assert.throws(() => queue.enqueue('Item', Number.NaN), TypeError);
    assert.throws(() => queue.startDispatcher(-10, () => {}), RangeError);
    assert.throws(() => queue.startDispatcher(100, null), TypeError);
  });

  it('supports setMode() dynamic re-heapification', () => {
    const queue = new VrMetaverseHubPriorityQueue({ mode: 'max' });
    queue.enqueue('Item-Low', 1);
    queue.enqueue('Item-High', 5);
    queue.enqueue('Item-Mid', 3);

    assert.equal(queue.peek().item, 'Item-High');

    // Switch to min-heap mode
    queue.setMode('min');
    assert.equal(queue.mode, 'min');
    assert.equal(queue.peek().item, 'Item-Low');

    assert.equal(queue.dequeue().item, 'Item-Low');
    assert.equal(queue.dequeue().item, 'Item-Mid');
    assert.equal(queue.dequeue().item, 'Item-High');
  });
});
