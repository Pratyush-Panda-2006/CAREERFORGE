import test from 'node:test';
import assert from 'node:assert/strict';
import { TravelOdysseyCountMinSketch } from './count-min-sketch.js';

test('TravelOdysseyCountMinSketch epsilon/delta dimension sizing and never-underestimate invariant', () => {
  const cms = new TravelOdysseyCountMinSketch({ epsilon: 0.05, delta: 0.01 });
  assert.equal(cms.width, Math.ceil(Math.E / 0.05));
  assert.equal(cms.depth, Math.ceil(Math.log(1 / 0.01)));

  const items = { alpha: 12, beta: 5, gamma: 25, delta: 1 };
  for (const [k, cnt] of Object.entries(items)) {
    cms.increment(k, cnt);
  }

  for (const [k, exact] of Object.entries(items)) {
    assert.ok(cms.estimate(k) >= exact, `Estimate for ${k} must be >= exact`);
  }
});

test('TravelOdysseyCountMinSketch merge additivity & heavy-hitter ranking', () => {
  const s1 = new TravelOdysseyCountMinSketch({ width: 64, depth: 5 });
  const s2 = new TravelOdysseyCountMinSketch({ width: 64, depth: 5 });

  s1.increment('TYO', 10);
  s1.increment('SFO', 3);
  s2.increment('TYO', 15);
  s2.increment('CDG', 8);

  s1.merge(s2);
  assert.ok(s1.estimate('TYO') >= 25);
  assert.ok(s1.estimate('CDG') >= 8);

  const top = s1.getHeavyHitters(2);
  assert.equal(top[0].item, 'TYO');
  assert.equal(top.length, 2);
});
