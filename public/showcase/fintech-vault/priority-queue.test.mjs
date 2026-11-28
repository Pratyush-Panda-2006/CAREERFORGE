import test from 'node:test';
import assert from 'node:assert/strict';
import { FintechVaultPriorityQueue, normalizePriority } from './priority-queue.js';

test('max-heap preserves priority ordering across out-of-order and interleaved operations', () => {
  const pq = new FintechVaultPriorityQueue({ mode: 'max' });

  pq.enqueue('low-1', 1);
  pq.enqueue('urgent-1', 4);
  pq.enqueue('normal-1', 2);
  pq.enqueue('high-1', 3);

  assert.equal(pq.size, 4);
  assert.equal(pq.peek(), 'urgent-1');
  assert.equal(pq.dequeue(), 'urgent-1');

  // Interleave another higher-priority item after partial drain
  pq.enqueue('critical-override', 10);
  pq.enqueue('zero-priority', 0);
  pq.enqueue('negative-priority', -5);

  const drained = [];
  while (!pq.isEmpty) {
    drained.push(pq.dequeue());
  }

  assert.deepEqual(drained, [
    'critical-override',
    'high-1',
    'normal-1',
    'low-1',
    'zero-priority',
    'negative-priority',
  ]);
  assert.equal(pq.peek(), null);
  assert.equal(pq.dequeue(), null);
});

test('min-heap mode dispatches lowest numeric priority rank first and supports live mode switching', () => {
  const pq = new FintechVaultPriorityQueue({ mode: 'min' });

  pq.enqueue('tier-4', 4);
  pq.enqueue('tier-1', 1);
  pq.enqueue('tier-3', 3);
  pq.enqueue('tier-2', 2);

  assert.equal(pq.peek(), 'tier-1');
  assert.equal(pq.dequeue(), 'tier-1');
  assert.equal(pq.dequeue(), 'tier-2');

  pq.setMode('max');
  assert.equal(pq.peek(), 'tier-4');
  assert.equal(pq.dequeue(), 'tier-4');
  assert.equal(pq.dequeue(), 'tier-3');
});

test('randomized stress sequence preserves binary heap property against sorted ground truth', () => {
  const pq = new FintechVaultPriorityQueue({ mode: 'max' });
  const reference = [];
  let seed = 1337;

  for (let i = 0; i < 200; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const priority = (seed % 50) - 10;
    const item = { id: i, priority };
    pq.enqueue(item, priority);
    reference.push({ item, priority, seq: i });

    if (i % 5 === 0 && pq.size > 1) {
      reference.sort((a, b) => (b.priority - a.priority) || (a.seq - b.seq));
      const expected = reference.shift().item;
      assert.deepEqual(pq.dequeue(), expected);
    }
  }

  reference.sort((a, b) => (b.priority - a.priority) || (a.seq - b.seq));
  const actual = [];
  while (!pq.isEmpty) {
    actual.push(pq.dequeue());
  }
  assert.deepEqual(actual, reference.map((r) => r.item));
});

test('FIFO ordering is strictly preserved for identical priorities', () => {
  const pq = new FintechVaultPriorityQueue({ mode: 'max' });

  pq.enqueue('normal-A', 2);
  pq.enqueue('urgent-A', 4);
  pq.enqueue('normal-B', 2);
  pq.enqueue('high-A', 3);
  pq.enqueue('urgent-B', 4);
  pq.enqueue('normal-C', 2);
  pq.enqueue('high-B', 3);
  pq.enqueue('urgent-C', 4);

  const order = [];
  while (!pq.isEmpty) {
    order.push(pq.dequeue());
  }

  assert.deepEqual(order, [
    'urgent-A',
    'urgent-B',
    'urgent-C',
    'high-A',
    'high-B',
    'normal-A',
    'normal-B',
    'normal-C',
  ]);
});

test('startDispatcher enforces rate-limited dequeue timing and priority order', async () => {
  const pq = new FintechVaultPriorityQueue({ mode: 'max', initialTokens: 1, bucketCapacity: 1 });
  const rateLimitMs = 45;
  const dispatched = [];

  pq.enqueue('low-task', 'Low');
  pq.enqueue('urgent-task', 'Urgent');
  pq.enqueue('high-task', 'High');
  pq.enqueue('normal-task', 'Normal');

  await new Promise((resolve, reject) => {
    const safetyTimer = setTimeout(() => {
      pq.stopDispatcher();
      reject(new Error('Dispatcher timed out before draining queue'));
    }, 2000);

    pq.startDispatcher(rateLimitMs, (item, meta) => {
      dispatched.push({ item, meta, at: performance.now() });
      if (dispatched.length === 4) {
        clearTimeout(safetyTimer);
        pq.stopDispatcher();
        resolve();
      }
    });
  });

  assert.deepEqual(
    dispatched.map((d) => d.item),
    ['urgent-task', 'high-task', 'normal-task', 'low-task'],
  );

  // Verify token-bucket pacing intervals between consecutive dispatches
  for (let i = 1; i < dispatched.length; i++) {
    const gapMs = dispatched[i].at - dispatched[i - 1].at;
    assert.ok(
      gapMs >= rateLimitMs - 2,
      `Dispatch interval ${gapMs.toFixed(2)}ms was faster than rateLimitMs=${rateLimitMs}ms`,
    );
  }

  const totalSpan = dispatched[dispatched.length - 1].at - dispatched[0].at;
  assert.ok(
    totalSpan >= rateLimitMs * 3 - 5,
    `Total span ${totalSpan.toFixed(2)}ms was less than expected 3 intervals (${rateLimitMs * 3}ms)`,
  );
  assert.equal(pq.isRunning, false);
  assert.equal(pq.size, 0);
});

test('backpressure capacity limits, metrics, and error resilience behave deterministically', async () => {
  const pq = new FintechVaultPriorityQueue({ maxCapacity: 3, highWaterMark: 0.66 });

  assert.equal(pq.enqueue('e1', 1), 1);
  assert.equal(pq.getMetrics().backpressureLevel, 'NOMINAL');

  assert.equal(pq.enqueue('e2', 2), 2);
  assert.equal(pq.getMetrics().backpressureLevel, 'ELEVATED');

  assert.equal(pq.enqueue('e3', 3), 3);
  assert.equal(pq.getMetrics().backpressureLevel, 'SATURATED');

  // 4th event is shed under backpressure
  assert.equal(pq.enqueue('e4', 4), false);

  const metrics = pq.getMetrics();
  assert.equal(metrics.enqueuedCount, 3);
  assert.equal(metrics.droppedCount, 1);
  assert.equal(metrics.peakDepth, 3);

  // Dispatcher continues even if a handler throws on one event
  const processed = [];
  await new Promise((resolve) => {
    pq.startDispatcher(15, (item) => {
      if (item === 'e2') {
        throw new Error('simulated handler fault');
      }
      processed.push(item);
      if (pq.isEmpty) {
        pq.stopDispatcher();
        resolve();
      }
    });
  });

  assert.deepEqual(processed, ['e3', 'e1']);
  assert.equal(pq.getMetrics().failedCount, 1);
  assert.equal(pq.getMetrics().dequeuedCount, 3);
});

test('validates priority inputs, constructor options, and dispatcher parameters', () => {
  assert.equal(normalizePriority('urgent', 'max'), 4);
  assert.equal(normalizePriority('urgent', 'min'), 1);
  assert.throws(() => normalizePriority(NaN), TypeError);
  assert.throws(() => normalizePriority(Infinity), TypeError);
  assert.throws(() => normalizePriority('invalid-tier'), RangeError);

  assert.throws(() => new FintechVaultPriorityQueue({ mode: 'invalid' }), RangeError);
  assert.throws(() => new FintechVaultPriorityQueue({ maxCapacity: 0 }), RangeError);

  const pq = new FintechVaultPriorityQueue();
  assert.throws(() => pq.startDispatcher(0, () => {}), RangeError);
  assert.throws(() => pq.startDispatcher(-10, () => {}), RangeError);
  assert.throws(() => pq.startDispatcher(50, 'not-a-fn'), TypeError);
});
