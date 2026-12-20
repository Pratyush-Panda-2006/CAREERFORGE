import test from 'node:test';
import assert from 'node:assert/strict';
import { RoboticsAutomataEdfScheduler } from './token-scheduler-edf.js';

test('RoboticsAutomataEdfScheduler schedules feasible U <= 1.0 without misses and detects overload misses', () => {
  const ok = new RoboticsAutomataEdfScheduler();
  ok.addPeriodicTask('A', 1, 4);
  ok.addPeriodicTask('B', 2, 5);
  assert.ok(ok.computeUtilization() <= 1.0);
  const tl = ok.simulate(20);
  assert.equal(tl.length, 20);
  assert.equal(ok.getMissedDeadlines().length, 0);

  const overload = new RoboticsAutomataEdfScheduler();
  overload.addPeriodicTask('X', 3, 4);
  overload.addPeriodicTask('Y', 3, 5);
  assert.ok(overload.computeUtilization() > 1.0);
  overload.simulate(20);
  assert.ok(overload.getMissedDeadlines().length > 0);
});
