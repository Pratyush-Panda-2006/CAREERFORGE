import test from 'node:test';
import assert from 'node:assert/strict';
import { FintechVaultEdfScheduler } from './token-scheduler-edf.js';

test('schedulability when U <= 1.0', () => {
  const edf = new FintechVaultEdfScheduler();
  edf.addPeriodicTask('A', 1, 4).addPeriodicTask('B', 2, 5);
  assert.ok(edf.computeUtilization() <= 1.0);
  edf.simulate(40);
  assert.equal(edf.getMissedDeadlines().length, 0);
});

test('preemption on earlier deadline arrival', () => {
  const edf = new FintechVaultEdfScheduler();
  edf.addPeriodicTask('LONG', 3, 10).addPeriodicTask('URGENT', 1, 3);
  const timeline = edf.simulate(10);
  assert.equal(timeline[0].taskId, 'URGENT');
  assert.equal(timeline[1].taskId, 'LONG');
  // At t=3 URGENT releases with deadline 6 < LONG's deadline 10
  assert.equal(timeline[3].taskId, 'URGENT');
  assert.equal(timeline[3].preempted, true);
});

test('overload deadline miss detection', () => {
  const edf = new FintechVaultEdfScheduler();
  edf.addPeriodicTask('T1', 3, 4).addPeriodicTask('T2', 3, 4);
  assert.ok(edf.computeUtilization() > 1.0);
  edf.simulate(12);
  assert.ok(edf.getMissedDeadlines().length > 0);
});
