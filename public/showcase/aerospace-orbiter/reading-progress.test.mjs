import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AerospaceOrbiterReadingTracker } from './reading-progress.js';

const tracker = new AerospaceOrbiterReadingTracker();

test('computes reading time and handles empty text', () => {
  assert.deepEqual(tracker.computeReadTime(''), { words: 0, minutes: 0 });
  const result = tracker.computeReadTime(Array(450).fill('telemetry').join(' '), 200);
  assert.deepEqual(result, { words: 450, minutes: 3 });
});

test('clamps scroll progress between 0 and 100 and estimates remaining minutes', () => {
  assert.equal(tracker.updateScrollProgress(0, 1000), 0);
  assert.equal(tracker.updateScrollProgress(500, 1000), 50);
  assert.equal(tracker.updateScrollProgress(1500, 1000), 100);
  assert.equal(tracker.updateScrollProgress(0, 0), 0);
  assert.equal(tracker.getRemainingMinutes(4, 50), 2);
});
