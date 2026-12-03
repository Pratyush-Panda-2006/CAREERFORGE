import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EcommerceStorePriorityQueue,
  normalizePriority,
  getPriorityTier,
} from './priority-queue.js';

function assertHeapInvariant(pq) {
  const raw = pq.getRawHeap();
  const mode = pq.mode;
  for (let i = 0; i < raw.length; i++) {
    const left = i * 2 + 1;
    const right = left + 1;
    for (const childIdx of [left, right]) {
      if (childIdx >= raw.length) continue;
      const p = raw[i];
      const c = raw[childIdx];
      if (p.priority === c.priority) {
        assert.ok(
          p.seq < c.seq,
          `FIFO heap invariant violated at parent=${i} (seq=${p.seq}) -> child=${childIdx} (seq=${c.seq})`
        );
      } else if (mode === 'max') {
        assert.ok(
          p.priority > c.priority,
          `Max-heap invariant violated at parent=${i} (p=${p.priority}) -> child=${childIdx} (p=${c.priority})`
        );
      } else {
        assert.ok(
          p.priority < c.priority,
          `Min-heap invariant violated at parent=${i} (p=${p.priority}) -> child=${childIdx} (p=${c.priority})`
        );
      }
    }
  }
}

test('preserves binary max-heap property across interleaved enqueue and dequeue operations', () => {
  const pq = new EcommerceStorePriorityQueue({ mode: 'max' });

  pq.enqueue('low-event', 1);
  pq.enqueue('urgent-event', 4);
  pq.enqueue('normal-event', 2);
  pq.enqueue('high-event', 3);
  assertHeapInvariant(pq);

  assert.equal(pq.size, 4);
  assert.equal(pq.peek(), 'urgent-event');
  assert.equal(pq.dequeue(), 'urgent-event');
  assertHeapInvariant(pq);

  pq.enqueue('vip-override', 10);
  pq.enqueue('zero-rank', 0);
  pq.enqueue('deferred-negative', -3);
  assertHeapInvariant(pq);

  const drained = [];
  while (!pq.isEmpty) {
    drained.push(pq.dequeue());
    assertHeapInvariant(pq);
  }

  assert.deepEqual(drained, [
    'vip-override',
    'high-event',
    'normal-event',
    'low-event',
    'zero-rank',
    'deferred-negative',
  ]);
  assert.equal(pq.peek(), null);
  assert.equal(pq.dequeue(), null);
});

test('supports min-heap mode and O(n) live heap mode switching', () => {
  const pq = new EcommerceStorePriorityQueue({ mode: 'min' });

  pq.enqueue('tier-4', 4);
  pq.enqueue('tier-1', 1);
  pq.enqueue('tier-3', 3);
  pq.enqueue('tier-2', 2);
  assertHeapInvariant(pq);

  assert.equal(pq.peek(), 'tier-1');
  assert.equal(pq.dequeue(), 'tier-1');
  assert.equal(pq.dequeue(), 'tier-2');

  pq.setMode('max');
  assertHeapInvariant(pq);
  assert.equal(pq.peek(), 'tier-4');
  assert.equal(pq.dequeue(), 'tier-4');
  assert.equal(pq.dequeue(), 'tier-3');
});

test('randomized stress operations preserve heap invariant against sorted reference', () => {
  const pq = new EcommerceStorePriorityQueue({ mode: 'max' });
  const reference = [];
  let seed = 424242;

  for (let i = 0; i < 250; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const priority = (seed % 40) - 10;
    const item = { id: i, priority };
    pq.enqueue(item, priority);
    reference.push({ item, priority, seq: i });
    assertHeapInvariant(pq);

    if (i % 4 === 0 && pq.size > 1) {
      reference.sort((a, b) => (b.priority - a.priority) || (a.seq - b.seq));
      const expected = reference.shift().item;
      assert.deepEqual(pq.dequeue(), expected);
      assertHeapInvariant(pq);
    }
  }

  reference.sort((a, b) => (b.priority - a.priority) || (a.seq - b.seq));
  const actual = [];
  while (!pq.isEmpty) {
    actual.push(pq.dequeue());
  }
  assert.deepEqual(actual, reference.map((r) => r.item));
});

test('preserves strict FIFO ordering on identical priorities across heap swaps', () => {
  const pq = new EcommerceStorePriorityQueue({ mode: 'max' });

  for (let i = 1; i <= 15; i++) {
    pq.enqueue(`normal-${i}`, 'Normal');
  }
  pq.enqueue('urgent-1', 'Urgent');
  pq.enqueue('high-1', 'High');
  pq.enqueue('urgent-2', 'Urgent');
  pq.enqueue('high-2', 'High');
  pq.enqueue('normal-16', 'Normal');
  assertHeapInvariant(pq);

  const drained = [];
  while (!pq.isEmpty) {
    drained.push(pq.dequeue());
  }

  assert.deepEqual(drained, [
    'urgent-1',
    'urgent-2',
    'high-1',
    'high-2',
    ...Array.from({ length: 16 }, (_, idx) => `normal-${idx + 1}`),
  ]);
});

test('startDispatcher enforces token-bucket rate-limited dequeue timing and priority order', async () => {
  const pq = new EcommerceStorePriorityQueue({
    mode: 'max',
    bucketCapacity: 1,
    initialTokens: 1,
  });
  const rateLimitMs = 45;
  const dispatched = [];

  pq.enqueue('low-task', 'Low');
  pq.enqueue('urgent-task', 'Urgent');
  pq.enqueue('high-task', 'High');
  pq.enqueue('normal-task', 'Normal');

  await new Promise((resolve, reject) => {
    const safetyTimeout = setTimeout(() => {
      pq.stopDispatcher();
      reject(new Error('Dispatcher timed out before draining all 4 tasks'));
    }, 2000);

    pq.startDispatcher(rateLimitMs, (item, meta) => {
      dispatched.push({ item, meta, at: performance.now() });
      if (dispatched.length === 4) {
        clearTimeout(safetyTimeout);
        pq.stopDispatcher();
        resolve();
      }
    });
  });

  assert.deepEqual(
    dispatched.map((d) => d.item),
    ['urgent-task', 'high-task', 'normal-task', 'low-task']
  );

  for (let i = 1; i < dispatched.length; i++) {
    const interval = dispatched[i].at - dispatched[i - 1].at;
    assert.ok(
      interval >= rateLimitMs - 1,
      `Expected interval >= ${rateLimitMs}ms, observed ${interval.toFixed(2)}ms`
    );
  }

  const totalSpan = dispatched[dispatched.length - 1].at - dispatched[0].at;
  assert.ok(
    totalSpan >= rateLimitMs * 3 - 2,
    `Expected total span >= ${rateLimitMs * 3}ms, observed ${totalSpan.toFixed(2)}ms`
  );
  assert.equal(pq.isRunning, false);
  assert.equal(pq.size, 0);
});

test('backpressure metrics, shedding, and handler fault resilience behave deterministically', async () => {
  const pq = new EcommerceStorePriorityQueue({
    maxCapacity: 3,
    highWaterMark: 0.66,
  });

  assert.equal(pq.enqueue('evt-1', 1), 1);
  assert.equal(pq.getMetrics().backpressureLevel, 'NOMINAL');

  assert.equal(pq.enqueue('evt-2', 2), 2);
  assert.equal(pq.getMetrics().backpressureLevel, 'ELEVATED');

  assert.equal(pq.enqueue('evt-3', 3), 3);
  assert.equal(pq.getMetrics().backpressureLevel, 'SATURATED');

  // Saturated queue sheds 4th event
  assert.equal(pq.enqueue('evt-4', 4), false);

  const metrics = pq.getMetrics();
  assert.equal(metrics.enqueuedCount, 3);
  assert.equal(metrics.droppedCount, 1);
  assert.equal(metrics.peakDepth, 3);
  assert.equal(metrics.utilizationPct, 100);

  const processed = [];
  await new Promise((resolve, reject) => {
    const safety = setTimeout(() => {
      pq.stopDispatcher();
      reject(new Error('Dispatcher stalled after handler error'));
    }, 1500);

    pq.startDispatcher(15, async (item) => {
      if (item === 'evt-2') {
        throw new Error('Simulated downstream webhook timeout');
      }
      processed.push(item);
      if (pq.isEmpty) {
        clearTimeout(safety);
        pq.stopDispatcher();
        resolve();
      }
    });
  });

  assert.deepEqual(processed, ['evt-3', 'evt-1']);
  assert.equal(pq.getMetrics().failedCount, 1);
  assert.equal(pq.getMetrics().dequeuedCount, 3);
});

test('validates priority inputs, throwOnOverflow, and dispatcher parameters', () => {
  assert.equal(normalizePriority('urgent', 'max'), 4);
  assert.equal(normalizePriority('URGENT', 'min'), 1);
  assert.equal(getPriorityTier(4, 'max'), 'urgent');
  assert.equal(getPriorityTier(1, 'min'), 'urgent');

  assert.throws(() => normalizePriority(NaN), TypeError);
  assert.throws(() => normalizePriority(Infinity), TypeError);
  assert.throws(() => normalizePriority('critical-unknown'), RangeError);

  assert.throws(() => new EcommerceStorePriorityQueue({ mode: 'fifo' }), RangeError);
  assert.throws(() => new EcommerceStorePriorityQueue({ maxCapacity: 0 }), RangeError);

  const strictQueue = new EcommerceStorePriorityQueue({ maxCapacity: 1, throwOnOverflow: true });
  assert.equal(strictQueue.enqueue('a', 1), 1);
  assert.throws(() => strictQueue.enqueue('b', 2), RangeError);

  assert.throws(() => strictQueue.startDispatcher(0, () => {}), RangeError);
  assert.throws(() => strictQueue.startDispatcher(-50, () => {}), RangeError);
  assert.throws(() => strictQueue.startDispatcher(25, null), TypeError);
});
