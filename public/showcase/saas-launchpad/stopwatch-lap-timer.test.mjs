import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadLapStopwatch, formatMs } from './stopwatch-lap-timer.js';

test('SaasLaunchpadLapStopwatch tracks start/pause/lap/reset and stats', () => {
  let t = 0;
  const sw = new SaasLaunchpadLapStopwatch(() => t);
  sw.start();
  t = 1200;
  const l1 = sw.recordLap();
  assert.equal(l1.split, 1200);
  t = 2000;
  const l2 = sw.recordLap();
  assert.equal(l2.split, 800);
  t = 3500;
  sw.pause();
  const l3 = sw.recordLap();
  assert.equal(l3.split, 1500);

  const stats = sw.getLapStats();
  assert.equal(stats.count, 3);
  assert.equal(stats.fastest.index, 2);
  assert.equal(stats.slowest.index, 3);
  assert.equal(formatMs(1234), '00:01.234');
  assert.ok(sw.toCSV().includes('lap,split_ms,delta_ms,total_ms'));

  sw.reset();
  assert.equal(sw.getLapStats().count, 0);
});
