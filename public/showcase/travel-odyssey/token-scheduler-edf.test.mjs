import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyEdfScheduler } from './token-scheduler-edf.js';

test('TravelOdysseyEdfScheduler - schedulable task set with U <= 1.0', () => {
  const scheduler = new TravelOdysseyEdfScheduler();
  // T1: C=1, T=4 => U = 0.25
  // T2: C=2, T=5 => U = 0.4
  // Total U = 0.65 <= 1.0 -> schedulable
  scheduler.addPeriodicTask('T1', 1, 4);
  scheduler.addPeriodicTask('T2', 2, 5);

  const util = scheduler.computeUtilization();
  assert.equal(util, 0.65, 'Utilization should be 0.65');
  assert.ok(util <= 1.0, 'Task set should be schedulable (U <= 1.0)');

  const timeline = scheduler.simulate(20);
  const misses = scheduler.getMissedDeadlines();
  assert.ok(misses.length === 0, `Expected no deadline misses, got ${misses.length}`);
});

test('TravelOdysseyEdfScheduler - preemption on earlier deadline arrival', () => {
  const scheduler = new TravelOdysseyEdfScheduler();
  // T1: C=1, T=5 (deadline at 5, 10, 15, ...)
  // T2: C=5, T=20 (deadline at 20, 40, 60, ...)
  // Utilization U = 1/5 + 5/20 = 0.2 + 0.25 = 0.45 <= 1.0 (schedulable)
  // At tick 0 both released. T1 has earlier deadline (5 < 20), so T1 runs first and finishes.
  // T2 runs for ticks 1-4 (remaining goes 4->3->2->1). At tick 5, T1 released again with deadline 10,
  // preempts T2 which still has remaining time (1 tick left) and a later deadline (20).
  scheduler.addPeriodicTask('T1', 1, 5);
  scheduler.addPeriodicTask('T2', 5, 20);

  const util = scheduler.computeUtilization();
  assert.ok(util <= 1.0, 'Task set should be schedulable');

  const timeline = scheduler.simulate(20);

  // Check that T1 runs at tick 5 (preempting T2 which is still running with later deadline)
  const t1RunsAt5 = timeline.find(s => s.tick === 5 && s.taskId === 'T1');
  assert.ok(t1RunsAt5, 'T1 should run at tick 5');
  if (t1RunsAt5) {
    assert.ok(t1RunsAt5.preempted, 'T1 should preempt T2 at tick 5');
  }

  const misses = scheduler.getMissedDeadlines();
  assert.ok(misses.length === 0, `Expected no deadline misses in schedulable set, got ${misses.length}`);
});

test('TravelOdysseyEdfScheduler - overload deadline miss detection (U > 1.0)', () => {
  const scheduler = new TravelOdysseyEdfScheduler();
  // T1: C=2, T=3 => U = 0.667
  // T2: C=2, T=3 => U = 0.667
  // Total U = 1.333 > 1.0 -> overload, deadline misses expected
  scheduler.addPeriodicTask('T1', 2, 3);
  scheduler.addPeriodicTask('T2', 2, 3);

  const util = scheduler.computeUtilization();
  assert.ok(util > 1.0, `Expected U > 1.0, got ${util}`);

  const timeline = scheduler.simulate(15);
  const misses = scheduler.getMissedDeadlines();

  // With U > 1.0, deadline misses should occur
  assert.ok(misses.length > 0, `Expected deadline misses with U > 1.0, got ${misses.length} misses`);
  assert.ok(Array.isArray(misses), 'Missed deadlines should be an array');

  // Each miss should have tick, taskId, and deadline
  for (const miss of misses) {
    assert.ok('tick' in miss, 'Miss should have tick');
    assert.ok('taskId' in miss, 'Miss should have taskId');
    assert.ok('deadline' in miss, 'Miss should have deadline');
  }
});

test('TravelOdysseyEdfScheduler - getMissedDeadlines returns correct format', () => {
  const scheduler = new TravelOdysseyEdfScheduler();
  scheduler.addPeriodicTask('T1', 3, 5);
  scheduler.addPeriodicTask('T2', 3, 5);

  // Simulate long enough to get misses (U = 1.2 > 1.0)
  scheduler.simulate(30);
  const misses = scheduler.getMissedDeadlines();

  assert.ok(Array.isArray(misses), 'getMissedDeadlines should return an array');
  if (misses.length > 0) {
    const miss = misses[0];
    assert.ok(typeof miss.tick === 'number', 'tick should be a number');
    assert.ok(typeof miss.taskId === 'string', 'taskId should be a string');
    assert.ok(typeof miss.deadline === 'number', 'deadline should be a number');
  }
});

test('TravelOdysseyEdfScheduler - single task schedulable', () => {
  const scheduler = new TravelOdysseyEdfScheduler();
  // T1: C=1, T=10 => U = 0.1
  scheduler.addPeriodicTask('T1', 1, 10);

  const util = scheduler.computeUtilization();
  assert.equal(util, 0.1, 'Utilization should be 0.1');
  assert.ok(util <= 1.0, 'Single task with U <= 1.0 should be schedulable');

  const timeline = scheduler.simulate(20);
  const misses = scheduler.getMissedDeadlines();
  assert.ok(misses.length === 0, `Expected no deadline misses, got ${misses.length}`);
});

test('TravelOdysseyEdfScheduler - addPeriodicTask validation', () => {
  const scheduler = new TravelOdysseyEdfScheduler();

  // Valid task
  scheduler.addPeriodicTask('T1', 1, 5);
  assert.ok(true, 'Valid task should be accepted');

  // Negative execution time should throw
  let threw = false;
  try {
    scheduler.addPeriodicTask('T2', -1, 5);
  } catch (e) {
    threw = true;
  }
  assert.ok(threw, 'Negative exec time should throw');

  // Zero period should throw
  threw = false;
  try {
    scheduler.addPeriodicTask('T3', 1, 0);
  } catch (e) {
    threw = true;
  }
  assert.ok(threw, 'Zero period should throw');

  // Duplicate ID should throw
  threw = false;
  try {
    scheduler.addPeriodicTask('T1', 2, 5);
  } catch (e) {
    threw = true;
  }
  assert.ok(threw, 'Duplicate ID should throw');
});

test('TravelOdysseyEdfScheduler - tasks with different periods and preemption', () => {
  const scheduler = new TravelOdysseyEdfScheduler();
  // T1: C=1, T=4  (U=0.25)
  // T2: C=2, T=6  (U=0.333...)
  // T3: C=2, T=12 (U=0.166...) total U ≈ 0.75
  scheduler.addPeriodicTask('T1', 1, 4);
  scheduler.addPeriodicTask('T2', 2, 6);
  scheduler.addPeriodicTask('T3', 2, 12);
  scheduler.simulate(24);
  const misses = scheduler.getMissedDeadlines();
  assert.equal(misses.length, 0, 'Three tasks with total U ≈ 0.75 should meet all deadlines within 24 ticks');
});