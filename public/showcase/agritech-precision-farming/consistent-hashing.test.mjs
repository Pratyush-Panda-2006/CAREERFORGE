import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgritechPrecisionFarmingHashRing } from './consistent-hashing.js';

test('routes keys deterministically and balances virtual nodes', () => {
  const ring = new AgritechPrecisionFarmingHashRing();
  ring.addNode('node-a', 40);
  ring.addNode('node-b', 40);
  ring.addNode('node-c', 40);

  const keys = Array.from({ length: 300 }, (_, i) => `key-${i}`);
  const owner0 = ring.getNodeForKey('key-42');
  assert.equal(ring.getNodeForKey('key-42'), owner0);

  const dist = ring.measureDistribution(keys);
  assert.equal(Object.values(dist).reduce((a, b) => a + b, 0), 300);
  for (const count of Object.values(dist)) {
    assert.ok(count > 40, `Expected balanced spread, got ${count}`);
  }
});

test('minimizes key movement when adding or removing a node', () => {
  const ring = new AgritechPrecisionFarmingHashRing();
  ['n1', 'n2', 'n3'].forEach((n) => ring.addNode(n, 50));
  const keys = Array.from({ length: 400 }, (_, i) => `item-${i}`);
  const before = Object.fromEntries(keys.map((k) => [k, ring.getNodeForKey(k)]));

  ring.addNode('n4', 50);
  const movedOnAdd = ring.measureMigration(keys, before);
  assert.ok(movedOnAdd > 5 && movedOnAdd < 45, `Unexpected add migration ${movedOnAdd}%`);

  assert.equal(ring.removeNode('n4'), true);
  assert.equal(ring.measureMigration(keys, before), 0);
});
