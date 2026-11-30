import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SupplyChainLogisticsPriorityQueue,
  normalizePriority,
  getPriorityTier,
} from './priority-queue.js';

test('SupplyChainLogisticsPriorityQueue - preserves max-heap priority order across Urgent, High, Normal, and Low', () => {
  const queue = new SupplyChainLogisticsPriorityQueue({ mode: 'max' });

  // Enqueue in randomized out-of-order sequence
  queue.enqueue('Empty TEU repositioning', 'Low');
  queue.enqueue('Intermodal rail schedule', 'Normal');
  queue.enqueue('Cold-chain pharma temp breach', 'Urgent');
  queue.enqueue('Port of Singapore yard bottleneck', 'High');

  assert.equal(queue.size, 4);
  assert.equal(queue.peek(), 'Cold-chain pharma temp breach');

  // Dequeue sequence must strictly follow Urgent (4) -> High (3) -> Normal (2) -> Low (1)
  assert.equal(queue.dequeue(), 'Cold-chain pharma temp breach');
  assert.equal(queue.dequeue(), 'Port of Singapore yard bottleneck');
  assert.equal(queue.dequeue(), 'Intermodal rail schedule');
  assert.equal(queue.dequeue(), 'Empty TEU repositioning');
  assert.equal(queue.dequeue(), null);
  assert.equal(queue.isEmpty, true);
});

test('SupplyChainLogisticsPriorityQueue - supports min-heap mode and live mode switching', () => {
  const queue = new SupplyChainLogisticsPriorityQueue({ mode: 'min' });

  queue.enqueue('Vessel ETA update', 3);
  queue.enqueue('Collision hazard alert', 1);
  queue.enqueue('Depot equipment maintenance', 4);
  queue.enqueue('Express customs clearance', 2);

  // In min-heap mode, rank 1 is highest precedence
  assert.equal(queue.peek(), 'Collision hazard alert');
  assert.equal(queue.dequeue(), 'Collision hazard alert');
  assert.equal(queue.dequeue(), 'Express customs clearance');

  // Switch mode to max-heap and ensure re-heapification
  queue.setMode('max');
  assert.equal(queue.peek(), 'Depot equipment maintenance'); // rank 4 > rank 3
  assert.equal(queue.dequeue(), 'Depot equipment maintenance');
  assert.equal(queue.dequeue(), 'Vessel ETA update');
  assert.equal(queue.isEmpty, true);
});

test('SupplyChainLogisticsPriorityQueue - strictly preserves FIFO ordering for identical priorities', () => {
  const queue = new SupplyChainLogisticsPriorityQueue({ mode: 'max' });

  // Enqueue 3 Urgent, 3 High, and 3 Normal items
  queue.enqueue('Urgent-A', 'Urgent');
  queue.enqueue('Normal-A', 'Normal');
  queue.enqueue('High-A', 'High');
  queue.enqueue('Urgent-B', 'Urgent');
  queue.enqueue('High-B', 'High');
  queue.enqueue('Normal-B', 'Normal');
  queue.enqueue('Urgent-C', 'Urgent');
  queue.enqueue('High-C', 'High');
  queue.enqueue('Normal-C', 'Normal');

  const dequeuedOrder = [];
  while (!queue.isEmpty) {
    dequeuedOrder.push(queue.dequeue());
  }

  assert.deepEqual(dequeuedOrder, [
    'Urgent-A',
    'Urgent-B',
    'Urgent-C',
    'High-A',
    'High-B',
    'High-C',
    'Normal-A',
    'Normal-B',
    'Normal-C',
  ]);
});

test('SupplyChainLogisticsPriorityQueue - peek, size, and clear mechanics', () => {
  const queue = new SupplyChainLogisticsPriorityQueue();
  assert.equal(queue.peek(), null);
  assert.equal(queue.size, 0);
  assert.equal(queue.isEmpty, true);

  const node1 = queue.enqueue('Berth assignment', 'Normal');
  assert.equal(queue.size, 1);
  assert.equal(queue.peek(), 'Berth assignment');
  assert.equal(queue.isEmpty, false);
  assert.equal(node1.tier, 'normal');

  queue.enqueue('Mayday maritime distress', 'Urgent');
  assert.equal(queue.size, 2);
  assert.equal(queue.peek(), 'Mayday maritime distress');

  queue.clear();
  assert.equal(queue.size, 0);
  assert.equal(queue.isEmpty, true);
  assert.equal(queue.peek(), null);
});

test('SupplyChainLogisticsPriorityQueue - rate-limited dispatcher timing and clean shutdown', async () => {
  const queue = new SupplyChainLogisticsPriorityQueue({ mode: 'max', bucketCapacity: 1, initialTokens: 1 });
  const rateLimitMs = 35;
  const processed = [];

  queue.enqueue('Task-Low', 'Low');
  queue.enqueue('Task-Urgent', 'Urgent');
  queue.enqueue('Task-High', 'High');
  queue.enqueue('Task-Normal', 'Normal');

  const dispatcher = queue.startDispatcher(rateLimitMs, (item, node) => {
    processed.push({ item, tier: node.tier, at: performance.now() });
  });

  assert.equal(dispatcher.isRunning(), true);
  assert.equal(queue.isRunning, true);

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      dispatcher.stop();
      reject(new Error('Dispatcher timed out waiting for queue to drain'));
    }, 2000);

    const checkInterval = setInterval(() => {
      if (queue.isEmpty) {
        clearInterval(checkInterval);
        clearTimeout(timeout);
        dispatcher.stop();
        resolve();
      }
    }, 15);
  });

  assert.equal(dispatcher.isRunning(), false);
  assert.equal(queue.isRunning, false);

  // Verifies drain order strictly matched priority
  assert.deepEqual(
    processed.map((p) => p.item),
    ['Task-Urgent', 'Task-High', 'Task-Normal', 'Task-Low']
  );

  // Verifies pacing intervals between consecutive dispatches
  for (let i = 1; i < processed.length; i++) {
    const delta = processed[i].at - processed[i - 1].at;
    assert.ok(
      delta >= rateLimitMs - 5,
      `Dispatch interval was too fast: ${delta.toFixed(2)}ms vs expected ~${rateLimitMs}ms`
    );
  }
});

test('SupplyChainLogisticsPriorityQueue - backpressure shedding, capacity metrics, and error resilience', () => {
  const maxCapacity = 4;
  const queue = new SupplyChainLogisticsPriorityQueue({
    maxCapacity,
    highWaterMark: 0.75,
  });

  assert.equal(queue.getMetrics().backpressureLevel, 'NOMINAL');

  // Fill queue
  assert.ok(queue.enqueue('Cargo-1', 1));
  assert.ok(queue.enqueue('Cargo-2', 2));
  assert.equal(queue.getMetrics().backpressureLevel, 'ELEVATED');

  assert.ok(queue.enqueue('Cargo-3', 3));
  assert.equal(queue.getMetrics().backpressureLevel, 'HIGH');

  assert.ok(queue.enqueue('Cargo-4', 4));
  assert.equal(queue.getMetrics().backpressureLevel, 'SATURATED');

  // Overflow event is rejected/shed
  const dropped = queue.enqueue('Cargo-5-Overflow', 'Urgent');
  assert.equal(dropped, false);

  const metrics = queue.getMetrics();
  assert.equal(metrics.size, 4);
  assert.equal(metrics.enqueuedCount, 4);
  assert.equal(metrics.droppedCount, 1);
  assert.equal(metrics.peakDepth, 4);
  assert.equal(metrics.utilizationPercent, 100);
});

test('SupplyChainLogisticsPriorityQueue - randomized stress sequence validates heap against sorted ground truth', () => {
  const queue = new SupplyChainLogisticsPriorityQueue({ maxCapacity: 500, mode: 'max' });
  const reference = [];
  let seed = 42;

  // Pseudo-random generator (LCG)
  for (let i = 0; i < 150; i++) {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    const priority = (seed % 20) - 5;
    const item = `Freight-Unit-${i}`;

    queue.enqueue(item, priority);
    reference.push({ item, priority, seq: i + 1 });

    // Interleave dequeue occasionally
    if (i % 6 === 0 && queue.size > 2) {
      reference.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
      const expected = reference.shift().item;
      assert.equal(queue.dequeue(), expected);
    }
  }

  // Drain remaining items and verify match
  reference.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
  const actual = [];
  while (!queue.isEmpty) {
    actual.push(queue.dequeue());
  }

  assert.deepEqual(actual, reference.map((r) => r.item));
});

test('SupplyChainLogisticsPriorityQueue - dispatcher error resilience continues despite handler errors', async () => {
  const queue = new SupplyChainLogisticsPriorityQueue();
  queue.enqueue('OK-1', 'High');
  queue.enqueue('FAIL-2', 'Urgent');
  queue.enqueue('OK-3', 'Normal');

  const processed = [];
  await new Promise((resolve) => {
    const controller = queue.startDispatcher(20, (item) => {
      if (item === 'FAIL-2') {
        throw new Error('Simulation fault');
      }
      processed.push(item);
      if (queue.isEmpty) {
        controller.stop();
        resolve();
      }
    });
  });

  assert.deepEqual(processed, ['OK-1', 'OK-3']);
  const metrics = queue.getMetrics();
  assert.equal(metrics.failedCount, 1);
  assert.equal(metrics.dequeuedCount, 3);
});

test('SupplyChainLogisticsPriorityQueue - toSortedArray is non-mutating', () => {
  const queue = new SupplyChainLogisticsPriorityQueue();
  queue.enqueue('Item-1', 'Low');
  queue.enqueue('Item-2', 'Urgent');
  queue.enqueue('Item-3', 'Normal');

  const sorted = queue.toSortedArray();
  assert.equal(sorted.length, 3);
  assert.equal(sorted[0].item, 'Item-2');
  assert.equal(sorted[1].item, 'Item-3');
  assert.equal(sorted[2].item, 'Item-1');

  // Verify heap remains intact
  assert.equal(queue.size, 3);
  assert.equal(queue.peek(), 'Item-2');
});

test('SupplyChainLogisticsPriorityQueue - input validation and helper normalization', () => {
  assert.equal(normalizePriority('urgent', 'max'), 4);
  assert.equal(normalizePriority('Urgent', 'min'), 1);
  assert.equal(normalizePriority('high', 'max'), 3);
  assert.equal(normalizePriority('normal', 'max'), 2);
  assert.equal(normalizePriority('low', 'max'), 1);
  assert.equal(normalizePriority(10), 10);

  assert.throws(() => normalizePriority(NaN), TypeError);
  assert.throws(() => normalizePriority('unknown-priority'), RangeError);
  assert.throws(() => new SupplyChainLogisticsPriorityQueue({ mode: 'invalid' }), RangeError);
  assert.throws(() => new SupplyChainLogisticsPriorityQueue({ maxCapacity: -1 }), RangeError);
  assert.throws(() => new SupplyChainLogisticsPriorityQueue({ highWaterMark: 1.5 }), RangeError);

  const queue = new SupplyChainLogisticsPriorityQueue();
  assert.throws(() => queue.startDispatcher(0), RangeError);
  assert.throws(() => queue.startDispatcher(500, 'not-a-function'), TypeError);

  assert.equal(getPriorityTier(4, 'max'), 'urgent');
  assert.equal(getPriorityTier(3, 'max'), 'high');
  assert.equal(getPriorityTier(2, 'max'), 'normal');
  assert.equal(getPriorityTier(1, 'max'), 'low');
});
