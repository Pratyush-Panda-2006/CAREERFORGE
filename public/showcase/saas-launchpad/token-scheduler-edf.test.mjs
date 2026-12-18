import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadEdfScheduler } from './token-scheduler-edf.js';
test('SaasLaunchpadEdfScheduler schedulability', () => {
  const edf = new SaasLaunchpadEdfScheduler(); edf.addPeriodicTask('T1',1,4); edf.addPeriodicTask('T2',2,5);
  edf.simulate(20); assert.equal(edf.getMissedDeadlines().length, 0);
});
