import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyLapStopwatch, formatStopwatchMs } from './stopwatch-lap-timer.js';

test('TravelOdysseyLapStopwatch start, pause, resume, and reset', () => {
  let now = 200;
  const sw = new TravelOdysseyLapStopwatch(() => now);
  sw.start();
  now += 2500;
  sw.pause();
  now += 1000;
  assert.equal(sw.getElapsedMs(), 2500);
  sw.reset();
  assert.equal(sw.getElapsedMs(), 0);
});

test('TravelOdysseyLapStopwatch split deltas and stats', () => {
  let now = 0;
  const sw = new TravelOdysseyLapStopwatch(() => now);
  sw.start();
  now = 900;
  sw.recordLap();
  now = 1400;
  sw.recordLap();
  now = 2600;
  sw.recordLap();

  const stats = sw.getLapStats();
  assert.equal(stats.count, 3);
  assert.equal(stats.fastest.splitMs, 500);
  assert.equal(stats.slowest.splitMs, 1200);
  assert.equal(formatStopwatchMs(3661001), '61:01.001');
});
