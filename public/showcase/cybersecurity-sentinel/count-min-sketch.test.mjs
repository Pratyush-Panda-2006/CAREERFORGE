import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelCountMinSketch } from './count-min-sketch.js';

test('CybersecuritySentinelCountMinSketch satisfies never-underestimate invariant, merge additivity, and heavy-hitter ranking', () => {
  const a = new CybersecuritySentinelCountMinSketch(0.05, 0.01);
  const b = new CybersecuritySentinelCountMinSketch(0.05, 0.01);
  a.increment('alpha', 25);
  a.increment('beta', 7);
  b.increment('alpha', 15);
  b.increment('gamma', 30);

  assert.ok(a.estimate('alpha') >= 25);
  assert.ok(a.estimate('beta') >= 7);

  a.merge(b);
  assert.ok(a.estimate('alpha') >= 40);
  assert.ok(a.estimate('gamma') >= 30);
  const top = a.getHeavyHitters(2);
  assert.equal(top[0].key, 'alpha');
});
