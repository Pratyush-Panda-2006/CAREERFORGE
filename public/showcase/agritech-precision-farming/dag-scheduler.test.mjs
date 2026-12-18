import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgritechPrecisionFarmingDagScheduler } from './dag-scheduler.js';

test('sorts diamond dependencies and groups parallel execution waves', () => {
  const dag = new AgritechPrecisionFarmingDagScheduler();
  dag.addTask('start', 2, []);
  dag.addTask('left', 3, ['start']);
  dag.addTask('right', 5, ['start']);
  dag.addTask('join', 1, ['left', 'right']);

  assert.equal(dag.detectCycle().hasCycle, false);
  const order = dag.topologicalSort();
  assert.equal(order[0], 'start');
  assert.equal(order[order.length - 1], 'join');
  assert.deepEqual(dag.computeExecutionWaves(), [['start'], ['left', 'right'], ['join']]);
  assert.deepEqual(dag.computeCriticalPath(), { totalDuration: 8, path: ['start', 'right', 'join'] });
});

test('detects and rejects cyclic graphs', () => {
  const dag = new AgritechPrecisionFarmingDagScheduler();
  dag.addTask('a', 1, ['c']);
  dag.addTask('b', 1, ['a']);
  dag.addTask('c', 1, ['b']);

  const res = dag.detectCycle();
  assert.equal(res.hasCycle, true);
  assert.throws(() => dag.topologicalSort(), /Cycle detected/);
});
