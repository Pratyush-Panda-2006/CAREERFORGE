import test from 'node:test';
import assert from 'node:assert/strict';
import { CybersecuritySentinelQuadtree } from './quadtree-spatial.js';
test('CybersecuritySentinelQuadtree subdivides beyond capacity, rejects out-of-bounds, and queries rect/radius', () => {
  const qt = new CybersecuritySentinelQuadtree({ x: 0, y: 0, w: 100, h: 100 }, 2);
  assert.equal(qt.insert({ x: 150, y: 50 }), false);
  [[10,10],[20,20],[30,30],[80,80]].forEach(([x,y]) => assert.equal(qt.insert({ x, y }), true));
  assert.equal(qt.divided, true);
  assert.equal(qt.queryRange({ x: 0, y: 0, w: 35, h: 35 }).length, 3);
  assert.equal(qt.queryRadius(10, 10, 15).length, 2);
});
