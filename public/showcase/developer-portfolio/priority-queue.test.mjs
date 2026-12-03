import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DeveloperPortfolioPriorityQueue,
  normalizePriority,
  getPriorityTier,
} from './priority-queue.js';

function createMockClock() {
  let time = 0;
  let nextId = 1;
  const timers = new Map();

  return {
    now: () => time,
    setTimer: (fn, delay) => {
      const id = nextId++;
      timers.set(id, { fn, runAt: time + delay });
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
    pendingCount: () => timers.size,
    async advanceBy(ms) {
      const target = time + ms;
      while (true) {
        let earliest = null;
        for (const [id, entry] of timers.entries()) {
          if (entry.runAt <= target && (!earliest || entry.runAt < earliest.runAt)) {
            earliest = { id, ...entry };
          }
        }
        if (!earliest) break;
        time = earliest.runAt;
        timers.delete(earliest.id);
        earliest.fn();
        await Promise.resolve();
      }
      time = target;
    },
  };
}

test('max-heap preserves priority ordering across out-of-order and interleaved operations', () => {
  const pq = new DeveloperPortfolioPriorityQueue({ mode: 'max' });

  pq.enqueue('low-1', 1);
  pq.enqueue('urgent-1', 4);
  pq.enqueue('normal-1', 2);
  pq.enqueue('high-1', 3);

  assert.equal(pq.size, 4);
  assert.equal(pq.peek(), 'urgent-1');
  assert.equal(pq.peekEntry().priority, 4);
  assert.equal(pq.dequeue(), 'urgent-1');

  pq.enqueue('critical-override', 10);
  pq.enqueue('zero-priority', 0);
  pq.enqueue('negative-priority', -5);

  const snapshot = pq.getHeapSnapshot();
  assert.deepEqual(
    snapshot.map((entry) => entry.item),
    ['critical-override', 'high-1', 'normal-1', 'low-1', 'zero-priority', 'negative-priority'],
  );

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
  assert.equal(pq.peekEntry(), null);
  assert.equal(pq.dequeue(), null);
});

test('min-heap mode dispatches lowest numeric rank first and supports live mode switching', () => {
  const pq = new DeveloperPortfolioPriorityQueue({ mode: 'min' });

  pq.enqueue('tier-4', 4);
  pq.enqueue('tier-1', 1);
  pq.enqueue('tier-3', 3);
  pq.enqueue('tier-2', 2);

  assert.equal(pq.peek(), 'tier-1');
  assert.equal(pq.dequeue(), 'tier-1');
  assert.equal(pq.dequeue(), 'tier-2');

  pq.setMode('max');
  assert.equal(pq.mode, 'max');
  assert.equal(pq.peek(), 'tier-4');
  assert.equal(pq.dequeue(), 'tier-4');
  assert.equal(pq.dequeue(), 'tier-3');
});

test('randomized stress sequence preserves binary heap property against sorted ground truth', () => {
  const pq = new DeveloperPortfolioPriorityQueue({ mode: 'max' });
  const reference = [];
  let seed = 4071;

  for (let i = 0; i < 240; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const priority = (seed % 60) - 15;
    const item = { id: i, priority };
    pq.enqueue(item, priority);
    reference.push({ item, priority, seq: i });

    if (i % 4 === 0 && pq.size > 1) {
      reference.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
      const expected = reference.shift().item;
      assert.deepEqual(pq.dequeue(), expected);
    }
  }

  reference.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
  const actual = [];
  while (!pq.isEmpty) {
    actual.push(pq.dequeue());
  }
  assert.deepEqual(
    actual,
    reference.map((r) => r.item),
  );
});

test('FIFO ordering is strictly preserved for identical priorities', () => {
  const pq = new DeveloperPortfolioPriorityQueue({ mode: 'max' });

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

test('named priority ranks and validation guards behave accurately', () => {
  assert.equal(normalizePriority('Urgent', 'max'), 4);
  assert.equal(normalizePriority('high', 'max'), 3);
  assert.equal(normalizePriority('NORMAL', 'max'), 2);
  assert.equal(normalizePriority('low', 'max'), 1);

  assert.equal(normalizePriority('Urgent', 'min'), 1);
  assert.equal(normalizePriority('Low', 'min'), 4);
  assert.equal(getPriorityTier(4, 'max'), 'urgent');
  assert.equal(getPriorityTier(1, 'min'), 'urgent');

  const pq = new DeveloperPortfolioPriorityQueue();
  assert.throws(() => pq.enqueue('bad-nan', Number.NaN), TypeError);
  assert.throws(() => pq.enqueue('bad-inf', Infinity), TypeError);
  assert.throws(() => pq.enqueue('bad-label', 'CRITICAL_UNKNOWN'), RangeError);
  assert.throws(() => pq.setMode('invalid'), RangeError);
  assert.throws(() => pq.startDispatcher(0, () => {}), RangeError);
  assert.throws(() => pq.startDispatcher(50, 'not-a-fn'), TypeError);
  assert.throws(() => new DeveloperPortfolioPriorityQueue({ maxCapacity: 0 }), RangeError);
  assert.throws(() => new DeveloperPortfolioPriorityQueue({ highWaterMark: 1.5 }), RangeError);
});

test('backpressure thresholds, drop counters, and throwOnOverflow enforce bounded capacity', () => {
  const drops = [];
  const pq = new DeveloperPortfolioPriorityQueue({
    maxCapacity: 5,
    highWaterMark: 0.6,
    throwOnOverflow: false,
  });
  const unsub = pq.subscribe((event, detail) => {
    if (event === 'drop') drops.push(detail);
  });

  pq.enqueue('e1', 1);
  pq.enqueue('e2', 2);
  assert.equal(pq.getMetrics().backpressureLevel, 'NOMINAL');

  pq.enqueue('e3', 3); // 3/5 = 0.60 >= 0.60 -> ELEVATED
  assert.equal(pq.getMetrics().backpressureLevel, 'ELEVATED');

  pq.enqueue('e4', 4);
  pq.enqueue('e5', 4); // 5/5 = SATURATED
  assert.equal(pq.getMetrics().backpressureLevel, 'SATURATED');

  assert.equal(pq.enqueue('overflow-1', 4), false);
  assert.equal(drops.length, 1);
  assert.equal(pq.getMetrics().droppedCount, 1);
  assert.equal(pq.getMetrics().peakDepth, 5);

  unsub();

  assert.equal(pq.clear(), 5);
  assert.equal(pq.size, 0);
  pq.resetMetrics();
  assert.equal(pq.getMetrics().droppedCount, 0);
  assert.equal(pq.getMetrics().enqueuedCount, 0);

  const strictPq = new DeveloperPortfolioPriorityQueue({
    maxCapacity: 1,
    throwOnOverflow: true,
  });
  strictPq.enqueue('only-slot', 2);
  assert.throws(() => strictPq.enqueue('overflow-slot', 4), RangeError);
});

test('startDispatcher enforces token-bucket rate-limited dequeue timing with deterministic clock', async () => {
  const clock = createMockClock();
  const pq = new DeveloperPortfolioPriorityQueue({
    mode: 'max',
    initialTokens: 1,
    bucketCapacity: 1,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  const dispatched = [];
  pq.enqueue('low-task', 'Low');
  pq.enqueue('urgent-task', 'Urgent');
  pq.enqueue('high-task', 'High');
  pq.enqueue('normal-task', 'Normal');

  pq.startDispatcher(50, (item, meta) => {
    dispatched.push({ item, priority: meta.priority, at: clock.now() });
  });

  await clock.advanceBy(0);
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0].item, 'urgent-task');
  assert.equal(dispatched[0].at, 0);

  await clock.advanceBy(49);
  assert.equal(dispatched.length, 1);

  await clock.advanceBy(1);
  assert.equal(dispatched.length, 2);
  assert.equal(dispatched[1].item, 'high-task');
  assert.equal(dispatched[1].at, 50);

  pq.setDispatchRate(100);
  await clock.advanceBy(99);
  assert.equal(dispatched.length, 2);

  await clock.advanceBy(1);
  assert.equal(dispatched.length, 3);
  assert.equal(dispatched[2].item, 'normal-task');
  assert.equal(dispatched[2].at, 150);

  await clock.advanceBy(100);
  assert.equal(dispatched.length, 4);
  assert.equal(dispatched[3].item, 'low-task');
  assert.equal(dispatched[3].at, 250);

  assert.equal(pq.stopDispatcher(), true);
  assert.equal(pq.stopDispatcher(), false);
  assert.equal(clock.pendingCount(), 0);
});

test('startDispatcher enforces real-time rate-limited dequeue timing and isolates handler errors', async () => {
  const pq = new DeveloperPortfolioPriorityQueue({
    mode: 'max',
    initialTokens: 1,
    bucketCapacity: 1,
  });
  const rateLimitMs = 45;
  const dispatched = [];

  pq.enqueue('low-task', 'Low');
  pq.enqueue('urgent-task', 'Urgent');
  pq.enqueue('failing-high', 'High');
  pq.enqueue('normal-task', 'Normal');

  await new Promise((resolve, reject) => {
    const safetyTimer = setTimeout(() => {
      pq.stopDispatcher();
      reject(new Error('Dispatcher timed out before draining queue'));
    }, 2000);

    pq.startDispatcher(rateLimitMs, (item, meta) => {
      dispatched.push({ item, meta, at: performance.now() });
      if (item === 'failing-high') {
        throw new Error('simulated handler failure');
      }
      if (dispatched.length === 4) {
        clearTimeout(safetyTimer);
        pq.stopDispatcher();
        resolve();
      }
    });
  });

  assert.deepEqual(
    dispatched.map((d) => d.item),
    ['urgent-task', 'failing-high', 'normal-task', 'low-task'],
  );
  assert.equal(pq.getMetrics().failedCount, 1);
  assert.equal(pq.getMetrics().dequeuedCount, 4);

  for (let i = 1; i < dispatched.length; i++) {
    const gapMs = dispatched[i].at - dispatched[i - 1].at;
    assert.ok(
      gapMs >= rateLimitMs - 5,
      `Dispatch interval ${gapMs.toFixed(2)}ms was faster than rateLimitMs=${rateLimitMs}ms`,
    );
  }
});
