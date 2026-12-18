import test from 'node:test';
import assert from 'node:assert/strict';
import { GamingEsportsHubEdfScheduler } from './token-scheduler-edf.js';

test('GamingEsportsHubEdfScheduler schedulable when U <= 1.0 without misses', () => {
  const edf = new GamingEsportsHubEdfScheduler();
  edf.addPeriodicTask('T1', 1, 4);
  edf.addPeriodicTask('T2', 2, 6);
  edf.addPeriodicTask('T3', 1, 3);

  const u = edf.computeUtilization();
  assert.ok(u <= 1.0);

  edf.simulate(24);
  assert.equal(edf.getMissedDeadlines().length, 0);
});

test('GamingEsportsHubEdfScheduler preempts on earlier deadline and detects overload misses', () => {
  const edf = new GamingEsportsHubEdfScheduler();
  edf.addPeriodicTask('A', 3, 4);
  edf.addPeriodicTask('B', 2, 5);

  assert.ok(edf.computeUtilization() > 1.0);
  edf.simulate(20);
  assert.ok(edf.getMissedDeadlines().length > 0);
});
