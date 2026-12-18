import test from 'node:test';
import assert from 'node:assert/strict';
import { FintechVaultCountMinSketch } from './count-min-sketch.js';

test('never-underestimate invariant (estimate >= exact)', () => {
  const cms = new FintechVaultCountMinSketch({ epsilon: 0.05, delta: 0.01 });
  const exact = new Map();
  const keys = ['BTC', 'ETH', 'SOL', 'USDC', 'AVAX', 'LINK'];
  for (let i = 0; i < 200; i++) {
    const k = keys[i % keys.length];
    const inc = (i % 5) + 1;
    exact.set(k, (exact.get(k) || 0) + inc);
    cms.increment(k, inc);
  }
  for (const [k, count] of exact.entries()) {
    assert.ok(cms.estimate(k) >= count, `Expected ${cms.estimate(k)} >= ${count} for ${k}`);
  }
});

test('epsilon/delta dimension sizing', () => {
  const cms = new FintechVaultCountMinSketch({ epsilon: 0.01, delta: 0.01 });
  assert.ok(cms.width >= Math.ceil(Math.E / 0.01));
  assert.ok(cms.depth >= Math.ceil(Math.log(1 / 0.01)));
});

test('sketch merge additivity', () => {
  const a = new FintechVaultCountMinSketch({ width: 32, depth: 4 });
  const b = new FintechVaultCountMinSketch({ width: 32, depth: 4 });
  a.increment('WIRE', 10);
  b.increment('WIRE', 15);
  a.merge(b);
  assert.ok(a.estimate('WIRE') >= 25);
  assert.equal(a.totalCount, 25);
});
