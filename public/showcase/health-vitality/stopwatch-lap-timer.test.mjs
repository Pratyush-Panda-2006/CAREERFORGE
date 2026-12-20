import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityLapStopwatch, formatStopwatchMs } from './stopwatch-lap-timer.js';

test('HealthVitalityLapStopwatch start, pause, resume, and reset preserve elapsed time', () => {
  let now = 1000;
  const sw = new HealthVitalityLapStopwatch(() => now);

  assert.equal(sw.start(), true);
  now += 1500;
  assert.equal(sw.getElapsedMs(), 1500);

  assert.equal(sw.pause(), true);
  now += 5000;
  assert.equal(sw.getElapsedMs(), 1500);

  assert.equal(sw.start(), true);
  now += 500;
  assert.equal(sw.getElapsedMs(), 2000);

  sw.reset();
  assert.equal(sw.getElapsedMs(), 0);
  assert.equal(sw.laps.length, 0);
});

test('HealthVitalityLapStopwatch computes accurate split deltas and fastest/slowest stats', () => {
  let now = 0;
  const sw = new HealthVitalityLapStopwatch(() => now);
  sw.start();

  now = 1200;
  const lap1 = sw.recordLap();
  now = 2000;
  const lap2 = sw.recordLap();
  now = 3600;
  const lap3 = sw.recordLap();

  assert.equal(lap1.splitMs, 1200);
  assert.equal(lap2.splitMs, 800);
  assert.equal(lap3.splitMs, 1600);

  const stats = sw.getLapStats();
  assert.equal(stats.count, 3);
  assert.equal(stats.fastest.index, 2);
  assert.equal(stats.slowest.index, 3);
  assert.equal(stats.averageMs, 1200);
  assert.equal(formatStopwatchMs(61234), '01:01.234');
});
