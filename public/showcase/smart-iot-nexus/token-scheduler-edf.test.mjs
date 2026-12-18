import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartIotNexusEdfScheduler } from './token-scheduler-edf.js';

test('SmartIotNexusEdfScheduler schedules feasible task sets with zero misses and detects overload misses', () => {
  const ok = new SmartIotNexusEdfScheduler();
  ok.addPeriodicTask('T1', 1, 4);
  ok.addPeriodicTask('T2', 2, 5);
  assert.ok(ok.computeUtilization() <= 1.0);
  ok.simulate(20);
  assert.equal(ok.getMissedDeadlines().length, 0);

  const overload = new SmartIotNexusEdfScheduler();
  overload.addPeriodicTask('A', 3, 4);
  overload.addPeriodicTask('B', 2, 4);
  assert.ok(overload.computeUtilization() > 1.0);
  overload.simulate(12);
  assert.ok(overload.getMissedDeadlines().length > 0);
});
