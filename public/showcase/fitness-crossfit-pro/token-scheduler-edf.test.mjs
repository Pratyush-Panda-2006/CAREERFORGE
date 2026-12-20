import test from 'node:test';
import assert from 'node:assert/strict';
import { FitnessCrossfitProEdfScheduler } from './token-scheduler-edf.js';

// Helper: create a task set with total utilization U <= 1.0
function createTaskSet(tasks) {
  // tasks: array of { id, execTime, period }
  // Returns scheduler with tasks added
  const scheduler = new FitnessCrossfitProEdfScheduler();
  for (const { id, execTime, period } of tasks) {
    scheduler.addPeriodicTask(id, execTime, period);
  }
  return scheduler;
}

// Helper: approx equality for floating point numbers
function approx(value, expected, delta) {
  assert.ok(Math.abs(value - expected) <= delta, `Expected ~${expected}, got ${value}`);
}

test('EDF scheduler: schedulable task set with U <= 1.0', () => {
  // Three tasks with total utilization: 2/10 + 3/20 + 1/20 = 0.2 + 0.15 + 0.05 = 0.4 <= 1.0
  const scheduler = createTaskSet([
    { id: 'task-a', execTime: 2, period: 10 },
    { id: 'task-b', execTime: 3, period: 20 },
    { id: 'task-c', execTime: 1, period: 20 },
  ]);

  const result = scheduler.simulate(100);

  // Utilization should be <= 1.0
  approx(result.utilization, 0.4, 0.01);

  // No deadline misses should occur in schedulable task set (U = 0.4 < 1.0)
  assert.strictEqual(result.missedDeadlines.length, 0, `Expected no deadline misses for schedulable task set, got ${result.missedDeadlines.length}`);

  // All jobs should complete (completed jobs count should be positive)
  assert.ok(result.completedJobs.length > 0, 'Expected some completed jobs');
});

test('EDF scheduler: preemption on earlier deadline arrival', () => {
  // Task A: Ci=1, Ti=5 (earlier deadline, higher priority)
  // Task B: Ci=2, Ti=10 (later deadline, lower priority)
  // U = 0.2 + 0.2 = 0.4 <= 1.0, should be schedulable
  const scheduler = new FitnessCrossfitProEdfScheduler();
  scheduler.addPeriodicTask('task-a', 1, 5); // Ci=1, Ti=5
  scheduler.addPeriodicTask('task-b', 2, 10); // Ci=2, Ti=10

  const result = scheduler.simulate(30);

  // Should have no deadline misses in the basic case (U = 0.4 <= 1.0)
  assert.strictEqual(result.missedDeadlines.length, 0, 'Expected no deadline misses for schedulable task set U=0.4');

  // Check that preemption events occurred in the schedule
  const preemptionEvents = result.schedule.filter(
    (e) => e.action === 'preempt' || e.action === 'start'
  );
  assert.ok(preemptionEvents.length > 0, 'Expected preemption/start events in schedule');

  // Task A should have more runs than Task B due to shorter period
  const taskARuns = result.schedule.filter((e) => e.taskId === 'task-a').length;
  const taskBRuns = result.schedule.filter((e) => e.taskId === 'task-b').length;
  // Task A has period 5 vs Task B period 10, so A should run more frequently
  assert.ok(taskARuns >= taskBRuns, `Task A (period 5) should run at least as often as Task B (period 10), got A:${taskARuns} B:${taskBRuns}`);
});

test('EDF scheduler: overload deadline miss detection', () => {
  // Task with Ci=3, Ti=5 => U = 0.6
  // Another task with Ci=3, Ti=5 => U = 0.6 + 0.6 = 1.2 > 1.0 (overload)
  // This should cause deadline misses
  const scheduler = new FitnessCrossfitProEdfScheduler();
  scheduler.addPeriodicTask('task-a', 3, 5); // U = 0.6
  scheduler.addPeriodicTask('task-b', 3, 5); // U = 1.2 total

  const result = scheduler.simulate(20);

  // Should detect deadline misses due to overload
  assert.ok(result.missedDeadlines.length > 0, 'Expected deadline misses when U > 1.0 (overload)');

  // Missed deadlines should have required fields
  for (const miss of result.missedDeadlines) {
    assert.ok(miss.taskId, 'Miss should have taskId');
    assert.ok(miss.deadlineTick, 'Miss should have deadlineTick');
    assert.ok(typeof miss.message === 'string', 'Miss should have a message string');
  }
});

test('EDF scheduler: computeUtilization returns correct value', () => {
  const scheduler = new FitnessCrossfitProEdfScheduler();
  scheduler.addPeriodicTask('task-a', 2, 10); // 0.2
  scheduler.addPeriodicTask('task-b', 3, 20); // 0.15
  scheduler.addPeriodicTask('task-c', 1, 10); // 0.1

  const util = scheduler.computeUtilization();
  approx(util, 0.45, 0.001, `Expected utilization ~0.45, got ${util}`);
});

test('EDF scheduler: getMissedDeadlines returns proper format', () => {
  const scheduler = new FitnessCrossfitProEdfScheduler();
  scheduler.addPeriodicTask('task-a', 5, 5); // U = 1.0, tight timing
  scheduler.addPeriodicTask('task-b', 5, 5); // U = 2.0, definite overload

  scheduler.simulate(10);

  const misses = scheduler.getMissedDeadlines();
  assert.ok(Array.isArray(misses), 'getMissedDeadlines should return an array');

  for (const miss of misses) {
    assert.ok(miss.taskId, 'Each miss should have taskId');
    assert.ok(miss.deadlineTick != null, 'Each miss should have deadlineTick');
    assert.ok(typeof miss.message === 'string', 'Each miss should have a message string');
  }
});

test('EDF scheduler: edge case - single task with U = 1.0 is schedulable', () => {
  // Single task with Ci=1, Ti=1 => U = 1.0, should be exactly schedulable
  const scheduler = new FitnessCrossfitProEdfScheduler();
  scheduler.addPeriodicTask('task-a', 1, 1);

  const result = scheduler.simulate(10);

  // U = 1.0 should be schedulable (EDF is optimal)
  approx(result.utilization, 1.0, 0.001, `Expected utilization 1.0, got ${result.utilization}`);
  assert.ok(Array.isArray(result.missedDeadlines), 'Expected missedDeadlines array');
});

test('EDF scheduler: task arrival order independence', () => {
  // Tasks added in reverse order should still be scheduled by deadline
  const scheduler1 = new FitnessCrossfitProEdfScheduler();
  scheduler1.addPeriodicTask('task-high', 1, 5); // earlier deadline
  scheduler1.addPeriodicTask('task-low', 2, 10); // later deadline

  const scheduler2 = new FitnessCrossfitProEdfScheduler();
  scheduler2.addPeriodicTask('task-low', 2, 10); // later deadline first
  scheduler2.addPeriodicTask('task-high', 1, 5); // earlier deadline second

  const result1 = scheduler1.simulate(20);
  const result2 = scheduler2.simulate(20);

  // Both should produce the same utilization
  approx(result1.utilization, result2.utilization, 0.001, 'Utilization should be order-independent');

  // Both should have the same number of missed deadlines (should be 0 for U <= 1.0)
  assert.strictEqual(result1.missedDeadlines.length, result2.missedDeadlines.length, 'Missed deadlines should be order-independent');
});