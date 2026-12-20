import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubLapStopwatch, formatStopwatchMs } from './stopwatch-lap-timer.js';

test('GamingEsportsHubLapStopwatch start, pause, resume, and reset', () => {
  let now = 500;
  const sw = new GamingEsportsHubLapStopwatch(() => now);
  sw.start();
  now += 2000;
  sw.pause();
  now += 3000;
  assert.equal(sw.getElapsedMs(), 2000);
  sw.reset();
  assert.equal(sw.getElapsedMs(), 0);
});

test('GamingEsportsHubLapStopwatch split deltas and stats', () => {
  let now = 0;
  const sw = new GamingEsportsHubLapStopwatch(() => now);
  sw.start();
  now = 1000;
  sw.recordLap();
  now = 1600;
  sw.recordLap();
  now = 3100;
  sw.recordLap();

  const stats = sw.getLapStats();
  assert.equal(stats.count, 3);
  assert.equal(stats.fastest.splitMs, 600);
  assert.equal(stats.slowest.splitMs, 1500);
  assert.equal(formatStopwatchMs(5005), '00:05.005');
});
