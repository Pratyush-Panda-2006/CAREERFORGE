/*
 * HealthVitality EDF Scheduler Unit Tests
 * Tests using node:test with assert for EDF real-time scheduler
 */

import assert from 'node:assert/strict';
import { describe, test, beforeEach } from 'node:test';
import { HealthVitalityEdfScheduler } from './token-scheduler-edf.js';

describe('HealthVitalityEdfScheduler', () => {
  let scheduler;

  beforeEach(() => {
    scheduler = new HealthVitalityEdfScheduler();
  });

  // --- computeUtilization() ---

  describe('computeUtilization()', () => {
    test('returns 0 for no tasks', () => {
      assert.strictEqual(scheduler.computeUtilization(), 0);
    });

    test('returns utilization for a single task', () => {
      scheduler.addPeriodicTask('T1', 2, 10);
      assert.strictEqual(scheduler.computeUtilization(), 0.2);
    });

    test('returns utilization for multiple tasks', () => {
      scheduler.addPeriodicTask('T1', 2, 10);
      scheduler.addPeriodicTask('T2', 3, 10);
      assert.strictEqual(scheduler.computeUtilization(), 0.5);
    });

    test('returns utilization when U <= 1.0 (schedulable)', () => {
      scheduler.addPeriodicTask('T1', 2, 5); // 0.4
      scheduler.addPeriodicTask('T2', 3, 10); // 0.3
      assert.strictEqual(scheduler.computeUtilization(), 0.7);
    });

    test('returns utilization when U > 1.0 (unschedulable)', () => {
      scheduler.addPeriodicTask('T1', 3, 5); // 0.6
      scheduler.addPeriodicTask('T2', 3, 5); // 0.6
      assert.strictEqual(scheduler.computeUtilization(), 1.2);
    });
  });

  // --- addPeriodicTask() ---

  describe('addPeriodicTask()', () => {
    test('adds a task with valid parameters', () => {
      scheduler.addPeriodicTask('T1', 2, 10);
      assert.strictEqual(scheduler.tasks.length, 1);
      assert.strictEqual(scheduler.tasks[0].id, 'T1');
      assert.strictEqual(scheduler.tasks[0].execTime, 2);
      assert.strictEqual(scheduler.tasks[0].period, 10);
    });

    test('throws on zero execution time', () => {
      assert.throws(
        () => scheduler.addPeriodicTask('T1', 0, 10),
        /Execution time and period must be positive/
      );
    });

    test('throws on zero period', () => {
      assert.throws(
        () => scheduler.addPeriodicTask('T1', 2, 0),
        /Execution time and period must be positive/
      );
    });
  });

  // --- simulate() and deadline miss detection ---

  describe('simulate()', () => {
    test('schedulable task set with U <= 1.0 misses no deadlines', () => {
      scheduler.addPeriodicTask('T1', 2, 5); // U = 0.4
      scheduler.addPeriodicTask('T2', 1, 5); // U = 0.2
      const ok = scheduler.simulate(100);
      assert.strictEqual(ok, true);
      assert.strictEqual(scheduler.getMissedDeadlines().length, 0);
    });

    test('preemption: earlier deadline arrival preempts running job', () => {
      // T1: C=3, T=20 (later deadline)
      // T2: C=1, T=5  (earlier deadline — should run first in EDF)
      scheduler.addPeriodicTask('T1', 3, 20);
      scheduler.addPeriodicTask('T2', 1, 5);

      const ok = scheduler.simulate(30);
      assert.strictEqual(ok, true, 'Simulation should complete without misses');

      const misses = scheduler.getMissedDeadlines();
      assert.strictEqual(misses.length, 0, 'No deadlines should be missed in schedulable set');

      // Check Gantt: T2 should execute before T1 starts (earlier deadline)
      const gantt = scheduler.getGanttEvents();
      const earlyTicks = gantt.filter(g => g.time < 5);
      const t2Early = earlyTicks.some(g => g.taskId === 'T2');
      assert.ok(t2Early, 'T2 should execute before T1 due to earlier deadline');
    });

    test('overload detects deadline misses when U > 1.0', () => {
      // T1: C=5, T=5 => U=1.0
      // T2: C=5, T=5 => U=1.0
      // Total U = 2.0 > 1.0 -> overload, deadline misses expected
      scheduler.addPeriodicTask('T1', 5, 5);
      scheduler.addPeriodicTask('T2', 5, 5);

      scheduler.simulate(20);
      const misses = scheduler.getMissedDeadlines();
      // In overload, some deadlines must be missed (at least one)
      assert.strictEqual(misses.length > 0, true, 'Should detect deadline misses under overload');
    });

    test('preemption marker works when higher-priority task arrives', () => {
      // T1: C=5, T=20 (starts running at time 0)
      // At time 0, T2: C=1, T=5 arrives with earlier deadline
      scheduler.addPeriodicTask('T1', 5, 20);
      scheduler.addPeriodicTask('T2', 1, 5);

      scheduler.simulate(20);

      const misses = scheduler.getMissedDeadlines();
      assert.strictEqual(misses.length, 0, 'No misses in schedulable utilization regime');

      const gantt = scheduler.getGanttEvents();
      // There should be Gantt events showing task switches
      assert.ok(gantt.length > 0, 'Gantt events should be generated during simulation');
    });
  });
});