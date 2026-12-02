import test from 'node:test';
import assert from 'node:assert/strict';
import { WeatherRadarAtlasPriorityQueue } from './priority-queue.js';

// ──────────────────────────────────────────────
// Heap property preservation
// ──────────────────────────────────────────────
test('WeatherRadarAtlasPriorityQueue - preserves min-heap property on enqueue and dequeue', () => {
  const q = new WeatherRadarAtlasPriorityQueue();
  // Enqueue items with various priorities (1=urgent, 4=low)
  q.enqueue('event-d', 4);
  q.enqueue('event-b', 2);
  q.enqueue('event-c', 3);
  q.enqueue('event-a', 1);
  q.enqueue('event-e', 4);

  // Dequeue should always return the lowest priority number (highest urgency)
  const first = q.dequeue();
  assert.strictEqual(first.item, 'event-a', 'dequeue should return priority 1 item');

  const second = q.dequeue();
  assert.strictEqual(second.item, 'event-b', 'dequeue should return priority 2 item next');

  const third = q.dequeue();
  assert.strictEqual(third.item, 'event-c', 'dequeue should return priority 3 item next');

  const fourth = q.dequeue();
  assert.strictEqual(fourth.item, 'event-d', 'dequeue should return priority 4 item next');

  const fifth = q.dequeue();
  assert.strictEqual(fifth.item, 'event-e', 'dequeue should return the last item');

  // Queue should be empty now
  const empty = q.dequeue();
  assert.strictEqual(empty, null, 'dequeue on empty queue should return null');
});

// ──────────────────────────────────────────────
// FIFO ordering on identical priorities
// ──────────────────────────────────────────────
test('WeatherRadarAtlasPriorityQueue - FIFO ordering on identical priorities', () => {
  const q = new WeatherRadarAtlasPriorityQueue();

  // Enqueue three items with the same priority
  q.enqueue('first', 3);
  q.enqueue('second', 3);
  q.enqueue('third', 3);

  // They should dequeue in the same order they were enqueued (FIFO)
  const a = q.dequeue();
  assert.strictEqual(a.item, 'first', 'first enqueued should dequeue first');

  const b = q.dequeue();
  assert.strictEqual(b.item, 'second', 'second enqueued should dequeue second');

  const c = q.dequeue();
  assert.strictEqual(c.item, 'third', 'third enqueued should dequeue third');
});

// ──────────────────────────────────────────────
// Peek operation
// ──────────────────────────────────────────────
test('WeatherRadarAtlasPriorityQueue - peek returns top item without removal', () => {
  const q = new WeatherRadarAtlasPriorityQueue();
  q.enqueue('urgent-event', 1);
  q.enqueue('normal-event', 3);

  const peeked = q.peek();
  assert.strictEqual(peeked.item, 'urgent-event', 'peek should return the highest-priority item');
  assert.strictEqual(q.heap.length, 2, 'peek should not remove the item');

  // After dequeue, peek should return the next
  q.dequeue();
  const peeked2 = q.peek();
  assert.strictEqual(peeked2.item, 'normal-event', 'peek after dequeue should return remaining item');
});

// ──────────────────────────────────────────────
// Rate-limited dequeue timing
// ──────────────────────────────────────────────
test('WeatherRadarAtlasPriorityQueue - startDispatcher respects rate limit timing', async () => {
  const q = new WeatherRadarAtlasPriorityQueue();

  // Enqueue 3 events
  q.enqueue('event-1', 1);
  q.enqueue('event-2', 2);
  q.enqueue('event-3', 3);

  const timestamps = [];

  // Handler that records the time each event is processed
  const handler = async (item, priority) => {
    timestamps.push({ item, priority, time: Date.now() });
  };

  const rateLimitMs = 10; // 10ms between dispatches

  await q.startDispatcher(rateLimitMs, handler);

  // We processed 3 events, so there should be 3 timestamp entries
  assert.strictEqual(timestamps.length, 3, 'should process all enqueued events');

  // The gap between first and last should be at least 2 * rateLimitMs
  // (gap between event 1→2 and 2→3)
  const firstTime = timestamps[0].time;
  const lastTime = timestamps[timestamps.length - 1].time;
  const minExpectedGap = 2 * rateLimitMs; // 2 gaps for 3 events
  assert(
    lastTime - firstTime >= minExpectedGap,
    `elapsed time ${lastTime - firstTime}ms should be >= ${minExpectedGap}ms for ${timestamps.length} events at ${rateLimitMs}ms rate`
  );
});

test('WeatherRadarAtlasPriorityQueue - startDispatcher with empty queue resolves quickly', async () => {
  const q = new WeatherRadarAtlasPriorityQueue();

  const timestamps = [];

  const handler = async (item, priority) => {
    timestamps.push({ item, priority, time: Date.now() });
  };

  const rateLimitMs = 50;

  // Starting with an empty queue should immediately resolve
  await q.startDispatcher(rateLimitMs, handler);

  // Should have processed zero events
  assert.strictEqual(timestamps.length, 0, 'empty queue should process no events');
});