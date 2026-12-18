import test from 'node:test';
import assert from 'node:assert/strict';
import { AgritechPrecisionFarmingCountMinSketch } from './count-min-sketch.js';

test('AgritechPrecisionFarmingCountMinSketch never underestimates, supports sketch merge additivity, and ranks heavy hitters', () => {
  const s1 = new AgritechPrecisionFarmingCountMinSketch({ epsilon: 0.01, delta: 0.01 });
  const s2 = new AgritechPrecisionFarmingCountMinSketch({ epsilon: 0.01, delta: 0.01 });
  assert.ok(s1.width >= 272 && s1.depth >= 5);

  s1.increment('hot', 50);
  s1.increment('warm', 12);
  s2.increment('hot', 30);
  s2.increment('cold', 3);

  assert.ok(s1.estimate('hot') >= 50);
  s1.merge(s2);
  assert.ok(s1.estimate('hot') >= 80);
  assert.equal(s1.getHeavyHitters(2)[0].item, 'hot');
});
