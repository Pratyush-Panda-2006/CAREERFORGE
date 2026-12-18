import test from 'node:test';
import assert from 'node:assert/strict';
import { SaasLaunchpadCountMinSketch } from './count-min-sketch.js';
test('SaasLaunchpadCountMinSketch never underestimate', () => {
  const c = new SaasLaunchpadCountMinSketch(0.05, 0.01); c.increment('x', 15); assert.ok(c.estimate('x') >= 15);
});
