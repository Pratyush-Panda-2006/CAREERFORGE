import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FestivalHubPriorityQueue,
  normalizePriority,
  getPriorityTier,
} from './priority-queue.js';

function assertMaxHeapInvariant(rawHeap) {
  for (let i = 0; i < rawHeap.length; i++) {
    const left = i * 2 + 1;
    const right = i * 2 + 2;
    if (left < rawHeap.length) {
      const validLeft =
        rawHeap[i].priority > rawHeap[left].priority ||
        (rawHeap[i].priority === rawHeap[left].priority &&
          rawHeap[i].seq < rawHeap[left].seq);
      assert.equal(validLeft, true, `Max-heap invariant violated at parent ${i} -> left ${left}`);
    }
    if (right < rawHeap.length) {
      const validRight =
        rawHeap[i].priority > rawHeap[right].priority ||
        (rawHeap[i].priority === rawHeap[right].priority &&
          rawHeap[i].seq < rawHeap[right].seq);
      assert.equal(validRight, true, `Max-heap invariant violated at parent ${i} -> right ${right}`);
    }
  }
}

function assertMinHeapInvariant(rawHeap) {
  for (let i = 0; i < rawHeap.length; i++) {
    const left = i * 2 + 1;
    const right = i * 2 + 2;
    if (left < rawHeap.length) {
      const validLeft =
        rawHeap[i].priority < rawHeap[left].priority ||
        (rawHeap[i].priority === rawHeap[left].priority &&
          rawHeap[i].seq < rawHeap[left].seq);
      assert.equal(validLeft, true, `Min-heap invariant violated at parent ${i} -> left ${left}`);
    }
    if (right < rawHeap.length) {
      const validRight =
        rawHeap[i].priority < rawHeap[right].priority ||
        (rawHeap[i].priority === rawHeap[right].priority &&
          rawHeap[i].seq < rawHeap[right].seq);
      assert.equal(validRight, true, `Min-heap invariant violated at parent ${i} -> right ${right}`);
    }
  }
}

test('Heap property preservation in max-heap and min-heap modes across interleaved operations', () => {
  const maxQueue = new FestivalHubPriorityQueue({ mode: 'max' });
  const inputs = [
    ['low-task', 1],
    ['urgent-task', 10],
    ['normal-task', 5],
    ['high-task', 8],
    ['critical-task', 15],
    ['mid-task', 4],
    ['sub-task', 2],
  ];

  for (const [item, prio] of inputs) {
    maxQueue.enqueue(item, prio);
    assertMaxHeapInvariant(maxQueue.getRawHeap());
  }

  assert.equal(maxQueue.peek(), 'critical-task');
  assert.equal(maxQueue.size, 7);

  const drainedMax = [];
  while (!maxQueue.isEmpty) {
    drainedMax.push(maxQueue.dequeue());
    assertMaxHeapInvariant(maxQueue.getRawHeap());
  }

  assert.deepEqual(drainedMax, [
    'critical-task',
    'urgent-task',
    'high-task',
    'normal-task',
    'mid-task',
    'sub-task',
    'low-task',
  ]);
  assert.equal(maxQueue.dequeue(), null);
  assert.equal(maxQueue.peek(), null);

  // Min-heap mode preserves smallest-priority-first invariant
  const minQueue = new FestivalHubPriorityQueue({ mode: 'min' });
  for (const [item, prio] of inputs) {
    minQueue.enqueue(item, prio);
    assertMinHeapInvariant(minQueue.getRawHeap());
  }

  assert.equal(minQueue.peek(), 'low-task');
  const drainedMin = [];
  while (!minQueue.isEmpty) {
    drainedMin.push(minQueue.dequeue());
    assertMinHeapInvariant(minQueue.getRawHeap());
  }

  assert.deepEqual(drainedMin, [
    'low-task',
    'sub-task',
    'mid-task',
    'normal-task',
    'high-task',
    'urgent-task',
    'critical-task',
  ]);
});

test('setMode re-heapifies existing entries in-place without losing items', () => {
  const queue = new FestivalHubPriorityQueue({ mode: 'max' });
  queue.enqueue('p1', 1);
  queue.enqueue('p9', 9);
  queue.enqueue('p4', 4);
  queue.enqueue('p7', 7);

  assert.equal(queue.peek(), 'p9');
  queue.setMode('min');
  assertMinHeapInvariant(queue.getRawHeap());
  assert.equal(queue.peek(), 'p1');

  const out = [];
  while (!queue.isEmpty) {
    out.push(queue.dequeue());
  }
  assert.deepEqual(out, ['p1', 'p4', 'p7', 'p9']);
});

test('FIFO ordering is strictly preserved for identical priorities', () => {
  const queue = new FestivalHubPriorityQueue({ mode: 'max' });

  queue.enqueue('normal-1', 'normal');
  queue.enqueue('urgent-1', 'urgent');
  queue.enqueue('normal-2', 'normal');
  queue.enqueue('high-1', 'high');
  queue.enqueue('normal-3', 'normal');
  queue.enqueue('urgent-2', 'urgent');
  queue.enqueue('low-1', 'low');
  queue.enqueue('high-2', 'high');
  queue.enqueue('normal-4', 'normal');
  queue.enqueue('low-2', 'low');

  const order = [];
  while (!queue.isEmpty) {
    order.push(queue.dequeue());
  }

  assert.deepEqual(order, [
    'urgent-1',
    'urgent-2',
    'high-1',
    'high-2',
    'normal-1',
    'normal-2',
    'normal-3',
    'normal-4',
    'low-1',
    'low-2',
  ]);

  // Verify FIFO tie-breaking in min-heap mode as well
  const minTieQueue = new FestivalHubPriorityQueue({ mode: 'min' });
  for (let i = 1; i <= 12; i++) {
    minTieQueue.enqueue(`same-${i}`, 5);
  }
  const minOrder = [];
  while (!minTieQueue.isEmpty) {
    minOrder.push(minTieQueue.dequeue());
  }
  assert.deepEqual(
    minOrder,
    Array.from({ length: 12 }, (_, idx) => `same-${idx + 1}`),
  );
});

test('Rate-limited dispatcher enforces token-bucket dequeue pacing and priority order', async () => {
  const rateLimitMs = 45;
  const queue = new FestivalHubPriorityQueue({
    mode: 'max',
    bucketCapacity: 1,
    initialTokens: 1,
  });

  const dispatched = [];
  const timestamps = [];

  queue.enqueue('low-cue', 'low');
  queue.enqueue('urgent-cue', 'urgent');
  queue.enqueue('high-cue', 'high');
  queue.enqueue('normal-cue', 'normal');

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      queue.stopDispatcher();
      reject(new Error('Timed out waiting for rate-limited dispatcher'));
    }, 2000);

    const unsubscribe = queue.subscribe((event) => {
      if (event === 'dispatch' && dispatched.length === 4) {
        clearTimeout(timeout);
        unsubscribe();
        queue.stopDispatcher();
        resolve();
      }
    });

    queue.startDispatcher(rateLimitMs, async (item, meta) => {
      dispatched.push({ item, tier: meta.tier, remaining: meta.remainingDepth });
      timestamps.push(performance.now());
    });
  });

  assert.deepEqual(
    dispatched.map((d) => d.item),
    ['urgent-cue', 'high-cue', 'normal-cue', 'low-cue'],
  );

  // Verify intervals between subsequent token-paced dispatches respect rateLimitMs
  // Allow slight timer jitter margin (-10ms) on CI/macOS event loops
  for (let i = 1; i < timestamps.length; i++) {
    const gap = timestamps[i] - timestamps[i - 1];
    assert.ok(
      gap >= rateLimitMs - 10,
      `Expected dispatch gap >= ${rateLimitMs - 10}ms, got ${gap.toFixed(2)}ms`,
    );
  }

  const metrics = queue.getMetrics();
  assert.equal(metrics.dispatchedCount, 4);
  assert.equal(metrics.depth, 0);
  assert.equal(metrics.running, false);
});

test('Dispatcher supports dynamic rate updates, burst tokens, and handler error resilience', async () => {
  const queue = new FestivalHubPriorityQueue({
    mode: 'max',
    bucketCapacity: 2,
    initialTokens: 2,
  });

  const processed = [];
  const errors = [];

  queue.enqueue('event-a', 4);
  queue.enqueue('event-b-fail', 3);
  queue.enqueue('event-c', 2);

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      queue.stopDispatcher();
      reject(new Error('Timed out in burst/error resilience test'));
    }, 1500);

    const unsubscribe = queue.subscribe((event, detail) => {
      if (event === 'error') {
        errors.push(detail.error.message);
      }
      if (event === 'dispatch' && processed.length === 2) {
        clearTimeout(timeout);
        unsubscribe();
        queue.stopDispatcher();
        resolve();
      }
    });

    queue.startDispatcher(80, async (item) => {
      if (item === 'event-b-fail') {
        throw new Error('simulated stage cue failure');
      }
      processed.push(item);
      if (item === 'event-a') {
        queue.setDispatchRate(25);
      }
    });
  });

  assert.deepEqual(processed, ['event-a', 'event-c']);
  assert.deepEqual(errors, ['simulated stage cue failure']);
  assert.equal(queue.getMetrics().rateLimitMs, 25);
  assert.equal(queue.getMetrics().failedCount, 1);
  assert.equal(queue.getMetrics().dispatchedCount, 2);
});

test('Backpressure metrics track utilization, high-water transitions, and capacity drops', () => {
  const queue = new FestivalHubPriorityQueue({
    mode: 'max',
    maxCapacity: 4,
    highWaterMark: 0.75,
  });

  assert.equal(queue.getMetrics().backpressureLevel, 'nominal');

  assert.equal(queue.enqueue('ev-1', 1), 1);
  assert.equal(queue.enqueue('ev-2', 2), 2);
  assert.equal(queue.getMetrics().backpressureLevel, 'nominal');

  assert.equal(queue.enqueue('ev-3', 3), 3);
  assert.equal(queue.getMetrics().utilization, 0.75);
  assert.equal(queue.getMetrics().backpressureLevel, 'elevated');

  assert.equal(queue.enqueue('ev-4', 4), 4);
  assert.equal(queue.getMetrics().backpressureLevel, 'saturated');

  // 5th enqueue is shed under backpressure
  assert.equal(queue.enqueue('ev-5-dropped', 4), false);

  const metrics = queue.getMetrics();
  assert.equal(metrics.droppedCount, 1);
  assert.equal(metrics.enqueuedCount, 4);
  assert.equal(metrics.peakDepth, 4);

  // Strict overflow mode throws RangeError
  const strictQueue = new FestivalHubPriorityQueue({
    maxCapacity: 1,
    throwOnOverflow: true,
  });
  strictQueue.enqueue('only-item', 'high');
  assert.throws(() => strictQueue.enqueue('overflow-item', 'urgent'), RangeError);
});

test('Priority normalization and validation reject invalid inputs', () => {
  assert.equal(normalizePriority('Urgent', 'max'), 4);
  assert.equal(normalizePriority('urgent', 'min'), 1);
  assert.equal(getPriorityTier(4, 'max'), 'urgent');
  assert.equal(getPriorityTier(1, 'min'), 'urgent');

  assert.throws(() => normalizePriority('unknown-tier'), RangeError);
  assert.throws(() => normalizePriority(Number.NaN), TypeError);
  assert.throws(() => new FestivalHubPriorityQueue({ mode: 'invalid' }), RangeError);
  assert.throws(() => new FestivalHubPriorityQueue({ maxCapacity: 0 }), RangeError);

  const queue = new FestivalHubPriorityQueue();
  assert.throws(() => queue.startDispatcher(0, () => {}), RangeError);
  assert.throws(() => queue.startDispatcher(100, 'not-a-fn'), TypeError);
});
