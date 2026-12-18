import test from 'node:test';
import assert from 'node:assert/strict';
import { DeveloperPortfolioQuadtree } from './quadtree-spatial.js';
test('DeveloperPortfolioQuadtree range & radius', () => {
  const qt = new DeveloperPortfolioQuadtree({ x:0,y:0,w:100,h:100 }, 2);
  assert.equal(qt.insert({ x: 150, y: 10 }), false);
  [[10,10],[20,20],[30,30]].forEach(([x,y]) => qt.insert({ x, y }));
  assert.equal(qt.divided, true); assert.equal(qt.queryRadius(10,10,15).length, 2);
});
