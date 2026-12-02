import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { StreamingCinemaHubPriorityQueue } from './priority-queue.js';

function assertBinaryHeapInvariant(heap, mode) {
  for (let i = 1; i < heap.length; i += 1) {
    const parentIdx = (i - 1) >> 1;
    const parent = heap[parentIdx];
    const child = heap[i];

    if (parent.priority === child.priority) {
      assert.ok(
        parent.seq < child.seq,
        `FIFO invariant violated at parent[${parentIdx}].seq=${parent.seq} vs child[${i}].seq=${child.seq}`
      );
    } else if (mode === 'max') {
      assert.ok(
        parent.priority > child.priority,
        `Max-heap invariant violated at parent[${parentIdx}]=${parent.priority} vs child[${i}]=${child.priority}`
      );
    } else {
      assert.ok(
        parent.priority < child.priority,
        `Min-heap invariant violated at parent[${parentIdx}]=${parent.priority} vs child[${i}]=${child.priority}`
      );
    }
  }
}

describe('StreamingCinemaHubPriorityQueue', () => {
  it('preserves max-heap priority ordering across arbitrary insertions and peek()', () => {
    const pq = new StreamingCinemaHubPriorityQueue({ mode: 'max' });

    assert.equal(pq.isEmpty(), true);
    assert.equal(pq.size, 0);
    assert.equal(pq.peek(), null);
    assert.equal(pq.dequeue(), null);

    pq.enqueue('poster-prefetch', 'low');
    pq.enqueue('drm-key-rotation', 'urgent');
    pq.enqueue('reaction-batch', 'normal');
    pq.enqueue('bitrate-upscale', 'high');
    pq.enqueue('emergency-override', 10);

    assert.equal(pq.size, 5);
    assert.equal(pq.isEmpty(), false);
    assert.equal(pq.peek().item, 'emergency-override');
    assert.equal(pq.size, 5); // peek does not remove

    assertBinaryHeapInvariant(pq.getHeapSnapshot(), 'max');

    const drained = [];
    while (!pq.isEmpty()) {
      drained.push(pq.dequeue().item);
    }

    assert.deepEqual(drained, [
      'emergency-override',
      'drm-key-rotation',
      'bitrate-upscale',
      'reaction-batch',
      'poster-prefetch'
    ]);
    assert.equal(pq.peek(), null);
    assert.equal(pq.dequeue(), null);
  });

  it('preserves min-heap ordering for numeric scores and semantic rank names', () => {
    const numericMin = new StreamingCinemaHubPriorityQueue({ mode: 'min' });
    numericMin.enqueue('tier-5', 5);
    numericMin.enqueue('tier-1', 1);
    numericMin.enqueue('tier-3', 3);
    numericMin.enqueue('tier-2', 2);

    assertBinaryHeapInvariant(numericMin.getHeapSnapshot(), 'min');

    const numericOrder = [];
    while (!numericMin.isEmpty()) {
      numericOrder.push(numericMin.dequeue().item);
    }
    assert.deepEqual(numericOrder, ['tier-1', 'tier-2', 'tier-3', 'tier-5']);

    // Semantic ranks in min-heap mode map urgent -> 1 .. low -> 4
    const semanticMin = new StreamingCinemaHubPriorityQueue({ mode: 'min' });
    semanticMin.enqueue('low-job', 'low');
    semanticMin.enqueue('urgent-job', 'urgent');
    semanticMin.enqueue('normal-job', 'normal');
    semanticMin.enqueue('high-job', 'high');

    const semanticOrder = [];
    while (!semanticMin.isEmpty()) {
      semanticOrder.push(semanticMin.dequeue().item);
    }
    assert.deepEqual(semanticOrder, ['urgent-job', 'high-job', 'normal-job', 'low-job']);
  });

  it('maintains binary heap structural invariant across mixed enqueue/dequeue stress sequence', () => {
    const pq = new StreamingCinemaHubPriorityQueue({ mode: 'max' });

    for (let i = 0; i < 80; i += 1) {
      const priority = ((i * 37 + 13) % 9) + 1;
      pq.enqueue(`event-${i}`, priority);
      assertBinaryHeapInvariant(pq.getHeapSnapshot(), 'max');

      if (i % 4 === 3) {
        pq.dequeue();
        assertBinaryHeapInvariant(pq.getHeapSnapshot(), 'max');
      }
    }

    let prevPriority = Infinity;
    let prevSeq = -1;
    while (!pq.isEmpty()) {
      const next = pq.dequeue();
      assertBinaryHeapInvariant(pq.getHeapSnapshot(), 'max');
      if (next.priority === prevPriority) {
        assert.ok(next.seq > prevSeq);
      } else {
        assert.ok(next.priority < prevPriority);
      }
      prevPriority = next.priority;
      prevSeq = next.seq;
    }
  });

  it('preserves strict FIFO ordering on identical priorities even across sift swaps', () => {
    for (const mode of ['max', 'min']) {
      const pq = new StreamingCinemaHubPriorityQueue({ mode });
      const expectedNormal = [];

      for (let i = 1; i <= 15; i += 1) {
        const label = `normal-${i}`;
        pq.enqueue(label, 'normal');
        expectedNormal.push(label);
      }

      // Interleave higher and lower ranks to trigger bubble-up and sink-down across normal entries
      pq.enqueue('urgent-1', 'urgent');
      pq.enqueue('low-1', 'low');
      pq.enqueue('urgent-2', 'urgent');
      pq.enqueue('low-2', 'low');
      pq.enqueue('urgent-3', 'urgent');
      pq.enqueue('low-3', 'low');

      const out = [];
      while (!pq.isEmpty()) {
        out.push(pq.dequeue().item);
      }

      assert.deepEqual(out, [
        'urgent-1',
        'urgent-2',
        'urgent-3',
        ...expectedNormal,
        'low-1',
        'low-2',
        'low-3'
      ]);
    }
  });

  it('supports live setMode() re-heapification cleanly', () => {
    const pq = new StreamingCinemaHubPriorityQueue({ mode: 'max' });
    pq.enqueue('rank-1', 1);
    pq.enqueue('rank-4', 4);
    pq.enqueue('rank-2', 2);

    assert.equal(pq.peek().item, 'rank-4');
    pq.setMode('min');
    assertBinaryHeapInvariant(pq.getHeapSnapshot(), 'min');
    assert.equal(pq.peek().item, 'rank-1');

    // Semantic rank remapping keeps urgent on top while flipping numeric ranks
    const semanticPq = new StreamingCinemaHubPriorityQueue({ mode: 'max' });
    semanticPq.enqueue('bg-cache', 'low');
    semanticPq.enqueue('drm-alert', 'urgent');
    assert.equal(semanticPq.peek().priority, 4);
    semanticPq.setMode('min', true);
    assert.equal(semanticPq.peek().item, 'drm-alert');
    assert.equal(semanticPq.peek().priority, 1);
  });

  it('enforces backpressure capacity and computes wait & utilization metrics accurately', () => {
    let clockMs = 1000;
    const pq = new StreamingCinemaHubPriorityQueue({
      maxCapacity: 5,
      highWaterRatio: 0.75,
      now: () => clockMs
    });

    assert.equal(pq.getMetrics().backpressureLevel, 'nominal');

    assert.ok(pq.enqueue('ev-1', 'low'));
    assert.equal(pq.getMetrics().backpressureLevel, 'nominal');

    assert.ok(pq.enqueue('ev-2', 'normal'));
    assert.equal(pq.getMetrics().backpressureLevel, 'moderate'); // 2/5 = 40%

    assert.ok(pq.enqueue('ev-3', 'high'));
    assert.ok(pq.enqueue('ev-4', 'urgent')); // 4/5 = 80% >= 0.75
    assert.equal(pq.getMetrics().backpressureLevel, 'elevated');
    assert.equal(pq.getMetrics().backpressureActive, true);

    assert.ok(pq.enqueue('ev-5', 'normal')); // 5/5 = 100%
    assert.equal(pq.getMetrics().backpressureLevel, 'saturated');

    // Backpressure sheds excess event
    assert.equal(pq.enqueue('ev-overflow', 'urgent'), null);

    clockMs += 120;
    const first = pq.dequeue();
    assert.equal(first.item, 'ev-4');
    assert.equal(first.waitMs, 120);

    const metrics = pq.getMetrics();
    assert.equal(metrics.size, 4);
    assert.equal(metrics.peakDepth, 5);
    assert.equal(metrics.enqueuedCount, 5);
    assert.equal(metrics.dispatchedCount, 1);
    assert.equal(metrics.droppedCount, 1);
    assert.equal(metrics.avgWaitMs, 120);
    assert.equal(metrics.utilizationPct, 80);
    assert.deepEqual(metrics.priorityBreakdown, { urgent: 0, high: 1, normal: 2, low: 1 });
  });

  it('enforces rate-limited dequeue timing via token-bucket dispatcher', async () => {
    const pq = new StreamingCinemaHubPriorityQueue({ mode: 'max', bucketCapacity: 1 });
    pq.enqueue('low-1', 'low');
    pq.enqueue('urgent-1', 'urgent');
    pq.enqueue('high-1', 'high');
    pq.enqueue('high-2', 'high');

    const rateLimitMs = 45;
    const processed = [];
    const timestamps = [];

    await new Promise((resolve, reject) => {
      const guard = setTimeout(() => {
        pq.stopDispatcher();
        reject(new Error('Dispatcher timed out before draining queue'));
      }, 2500);

      pq.startDispatcher(rateLimitMs, async (entry) => {
        processed.push(entry.item);
        timestamps.push(Date.now());
        if (processed.length === 4) {
          clearTimeout(guard);
          pq.stopDispatcher();
          resolve();
        }
      });
    });

    assert.deepEqual(processed, ['urgent-1', 'high-1', 'high-2', 'low-1']);
    assert.equal(pq.size, 0);
    assert.equal(pq.isRunning(), false);

    // 4 items with bucketCapacity = 1 requires at least 3 refill intervals
    const elapsedMs = timestamps[timestamps.length - 1] - timestamps[0];
    assert.ok(
      elapsedMs >= rateLimitMs * 2.5,
      `Expected total elapsed >= ${rateLimitMs * 2.5}ms, got ${elapsedMs}ms`
    );

    // Every consecutive pair after burst token=1 must obey rateLimitMs (allowing minor OS timer jitter)
    for (let i = 1; i < timestamps.length; i += 1) {
      const delta = timestamps[i] - timestamps[i - 1];
      assert.ok(
        delta >= rateLimitMs * 0.75,
        `Dispatch interval #${i} was too fast (${delta}ms < ${rateLimitMs * 0.75}ms)`
      );
    }
  });

  it('supports token-bucket burst capacity and dynamic setRateLimit()', async () => {
    const pq = new StreamingCinemaHubPriorityQueue({ mode: 'max', bucketCapacity: 3 });
    pq.enqueue('b1', 'urgent');
    pq.enqueue('b2', 'high');
    pq.enqueue('b3', 'normal');
    pq.enqueue('b4', 'low');

    const processed = [];
    const timestamps = [];

    await new Promise((resolve, reject) => {
      const guard = setTimeout(() => {
        pq.stopDispatcher();
        reject(new Error('Burst dispatcher timed out'));
      }, 2000);

      const ctrl = pq.startDispatcher(70, (entry) => {
        processed.push(entry.item);
        timestamps.push(Date.now());
        if (processed.length === 3) {
          ctrl.setRateLimit(40);
        }
        if (processed.length === 4) {
          clearTimeout(guard);
          ctrl.stop();
          resolve();
        }
      });
    });

    assert.deepEqual(processed, ['b1', 'b2', 'b3', 'b4']);
    // First 3 burst tokens should drain rapidly; 4th waits for new rateLimitMs (40ms)
    const burstSpan = timestamps[2] - timestamps[0];
    const pacedGap = timestamps[3] - timestamps[2];
    assert.ok(burstSpan < 35, `Expected burst of 3 within <35ms, got ${burstSpan}ms`);
    assert.ok(pacedGap >= 30, `Expected 4th item to wait >=30ms, got ${pacedGap}ms`);
  });

  it('halts cleanly on controller.stop(), records handler errors, and wakes on idle enqueue', async () => {
    const pq = new StreamingCinemaHubPriorityQueue({ bucketCapacity: 1 });
    pq.enqueue('first', 'urgent');
    pq.enqueue('second', 'high');
    pq.enqueue('third', 'normal');

    const snapshot = pq.getSortedSnapshot();
    assert.deepEqual(snapshot.map((e) => e.item), ['first', 'second', 'third']);
    assert.equal(pq.size, 3);

    const handled = [];
    const ctrl = pq.startDispatcher(80, () => {
      handled.push('boom');
      ctrl.stop();
      throw new Error('simulated downstream failure');
    });

    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.deepEqual(handled, ['boom']);
    assert.equal(ctrl.isRunning(), false);
    assert.equal(pq.size, 2);
    assert.equal(pq.peek().item, 'second');
    assert.equal(pq.getHistory()[0].status, 'error');

    // Clear and test waking an active empty dispatcher immediately upon enqueue
    pq.clear();
    assert.equal(pq.size, 0);

    const woken = [];
    const wakePromise = new Promise((resolve, reject) => {
      const guard = setTimeout(() => {
        pq.stopDispatcher();
        reject(new Error('Idle wake timed out'));
      }, 1000);
      pq.startDispatcher(40, (entry) => {
        woken.push(entry.item);
        clearTimeout(guard);
        pq.stopDispatcher();
        resolve();
      });
    });

    setTimeout(() => {
      pq.enqueue('live-wake-event', 'urgent');
    }, 15);

    await wakePromise;
    assert.deepEqual(woken, ['live-wake-event']);

    // rateLimitMs = 0 drains queued items immediately in priority + FIFO order
    pq.enqueue('zero-low', 'low');
    pq.enqueue('zero-urgent-1', 'urgent');
    pq.enqueue('zero-urgent-2', 'urgent');
    const zeroOrder = [];
    await new Promise((resolve, reject) => {
      const guard = setTimeout(() => {
        pq.stopDispatcher();
        reject(new Error('Zero-rate dispatcher timed out'));
      }, 1000);
      pq.startDispatcher(0, (entry) => {
        zeroOrder.push(entry.item);
        if (zeroOrder.length === 3) {
          clearTimeout(guard);
          pq.stopDispatcher();
          resolve();
        }
      });
    });
    assert.deepEqual(zeroOrder, ['zero-urgent-1', 'zero-urgent-2', 'zero-low']);
  });

  it('validates arguments and manages subscriptions cleanly', () => {
    assert.throws(() => new StreamingCinemaHubPriorityQueue(null), TypeError);
    assert.throws(() => new StreamingCinemaHubPriorityQueue({ mode: 'median' }), RangeError);
    assert.throws(() => new StreamingCinemaHubPriorityQueue({ maxCapacity: 0 }), RangeError);
    assert.throws(() => new StreamingCinemaHubPriorityQueue({ highWaterRatio: 1.5 }), RangeError);
    assert.throws(() => new StreamingCinemaHubPriorityQueue({ bucketCapacity: 0 }), RangeError);
    assert.throws(() => new StreamingCinemaHubPriorityQueue({ now: 'clock' }), TypeError);

    const pq = new StreamingCinemaHubPriorityQueue();
    assert.throws(() => pq.enqueue('bad-str', 'critical-unknown'), TypeError);
    assert.throws(() => pq.enqueue('bad-nan', Number.NaN), TypeError);
    assert.throws(() => pq.enqueue('bad-inf', Infinity), TypeError);
    assert.throws(() => pq.setMode('invalid'), RangeError);
    assert.throws(() => pq.startDispatcher(-5, () => {}), RangeError);
    assert.throws(() => pq.startDispatcher(25, 'not-a-fn'), TypeError);
    assert.throws(() => pq.setRateLimit(-1), RangeError);

    let notifications = 0;
    const unsubscribe = pq.subscribe(() => {
      notifications += 1;
    });
    pq.enqueue('sub-event', 'high');
    assert.equal(notifications, 1);

    unsubscribe();
    pq.enqueue('unsub-event', 'low');
    assert.equal(notifications, 1);
  });
});
