import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyEdfScheduler } from './token-scheduler-edf.js';

test('TravelOdysseyEdfScheduler is schedulable when U <= 1.0 with zero misses', () => {
  const edf = new TravelOdysseyEdfScheduler();
  edf.addPeriodicTask('T1', 1, 4);
  edf.addPeriodicTask('T2', 2, 6);
  edf.addPeriodicTask('T3', 1, 3);

  assert.ok(edf.computeUtilization() <= 1.0);
  edf.simulate(24);
  assert.equal(edf.getMissedDeadlines().length, 0);
});

test('TravelOdysseyEdfScheduler preempts on tighter deadline arrival and detects overload misses', () => {
  const edf = new TravelOdysseyEdfScheduler();
  edf.addPeriodicTask('A', 3, 4);
  edf.addPeriodicTask('B', 2, 5);

  assert.ok(edf.computeUtilization() > 1.0);
  const timeline = edf.simulate(20);
  assert.ok(timeline.some((slice) => slice.preempted));
  assert.ok(edf.getMissedDeadlines().length > 0);
});
