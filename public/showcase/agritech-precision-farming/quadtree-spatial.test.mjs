import test from 'node:test';
import assert from 'node:assert/strict';
import { AgritechPrecisionFarmingQuadtree } from './quadtree-spatial.js';

test('AgritechPrecisionFarmingQuadtree subdivides past capacity, rejects out-of-bounds, and queries rect/radius accurately', () => {
  const qt = new AgritechPrecisionFarmingQuadtree({ x: 0, y: 0, w: 100, h: 100 }, 2);
  assert.equal(qt.insert({ x: 150, y: 50 }), false);
  const pts = [
    { x: 10, y: 10 },
    { x: 20, y: 20 },
    { x: 25, y: 25 },
    { x: 80, y: 80 }
  ];
  pts.forEach((p) => assert.equal(qt.insert(p), true));
  assert.equal(qt.divided, true);
  assert.equal(qt.queryRange({ x: 0, y: 0, w: 30, h: 30 }).length, 3);
  assert.equal(qt.queryRadius(20, 20, 8).length, 2);
});
