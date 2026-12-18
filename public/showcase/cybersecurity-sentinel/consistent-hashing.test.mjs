import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelHashRing } from './consistent-hashing.js';

test('CybersecuritySentinelHashRing routes deterministically and preserves minimal key migration', () => {
  const ring = new CybersecuritySentinelHashRing(64);
  assert.equal(ring.getNodeForKey('alpha'), null);
  ring.addNode('shard-1');
  ring.addNode('shard-2');
  ring.addNode('shard-3');

  const keys = Array.from({ length: 600 }, (_, i) => `item-${i}`);
  const before = new Map(keys.map((k) => [k, ring.getNodeForKey(k)]));
  const dist = ring.measureDistribution(keys);
  assert.equal(Object.values(dist).reduce((a, b) => a + b, 0), 600);
  for (const count of Object.values(dist)) {
    assert.ok(count > 80, `Expected balanced distribution, got ${count}`);
  }

  ring.addNode('shard-4');
  let moved = 0;
  for (const k of keys) {
    if (ring.getNodeForKey(k) !== before.get(k)) moved += 1;
  }
  assert.ok(moved > 0 && moved < 300, `Expected partial key migration, moved=${moved}`);
  assert.equal(ring.removeNode('shard-4'), true);
  assert.equal(ring.removeNode('missing'), false);
});
