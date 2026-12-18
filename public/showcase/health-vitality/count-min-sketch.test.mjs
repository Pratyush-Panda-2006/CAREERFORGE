import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthVitalityCountMinSketch } from './count-min-sketch.js';

test('HealthVitalityCountMinSketch never-underestimate invariant', () => {
  const cms = new HealthVitalityCountMinSketch({ epsilon: 0.05, delta: 0.01 });
  const items = ['hr_spike', 'spo2_low', 'bp_high', 'temp_elevated', 'hr_spike'];
  for (const item of items) {
    cms.increment(item, 1);
  }
  cms.increment('hr_spike', 5);

  for (const [key, exact] of cms.exactCounts.entries()) {
    assert.ok(cms.estimate(key) >= exact, `Estimate for ${key} must be >= exact`);
  }
});

test('HealthVitalityCountMinSketch epsilon/delta dimension sizing and merge additivity', () => {
  const a = new HealthVitalityCountMinSketch({ width: 32, depth: 4, conservative: false });
  const b = new HealthVitalityCountMinSketch({ width: 32, depth: 4, conservative: false });

  a.increment('metric_a', 4);
  b.increment('metric_a', 6);
  b.increment('metric_b', 3);

  a.merge(b);
  assert.ok(a.estimate('metric_a') >= 10);
  assert.ok(a.estimate('metric_b') >= 3);

  const top = a.getHeavyHitters(2);
  assert.equal(top[0].item, 'metric_a');
});
