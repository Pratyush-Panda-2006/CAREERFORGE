import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelDagScheduler } from './dag-scheduler.js';

test('CybersecuritySentinelDagScheduler computes topological order, parallel waves, and rejects cycles', () => {
  const dag = new CybersecuritySentinelDagScheduler();
  dag.addTask('root', 1, []);
  dag.addTask('left', 2, ['root']);
  dag.addTask('right', 3, ['root']);
  dag.addTask('join', 2, ['left', 'right']);

  assert.equal(dag.detectCycle(), false);
  const order = dag.topologicalSort();
  assert.equal(order[0], 'root');
  assert.equal(order[order.length - 1], 'join');
  assert.deepEqual(dag.computeExecutionWaves(), [['root'], ['left', 'right'], ['join']]);

  dag.addTask('root', 1, ['join']);
  assert.equal(dag.detectCycle(), true);
  assert.throws(() => dag.topologicalSort(), /Cycle/);
});
