import test from 'node:test';
import assert from 'node:assert/strict';
import { AgencyStudioQuadtree } from './quadtree-spatial.js';

function createRng(seed = 202606221) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function pointKey(p) {
  return `${p.id ?? ''}:${p.x.toFixed(6)},${p.y.toFixed(6)}`;
}

test('constructor validates boundary and capacity parameters', () => {
  assert.throws(() => new AgencyStudioQuadtree({ x: 0, y: 0, w: 0, h: 100 }, 4), RangeError);
  assert.throws(() => new AgencyStudioQuadtree({ x: 0, y: 0, w: 100, h: -10 }, 4), RangeError);
  assert.throws(() => new AgencyStudioQuadtree({ x: 0, y: 0, w: NaN, h: 100 }, 4), RangeError);
  assert.throws(() => new AgencyStudioQuadtree({ x: 0, y: 0, w: 100, h: 100 }, 0), RangeError);
  assert.throws(() => new AgencyStudioQuadtree({ x: 0, y: 0, w: 100, h: 100 }, -2), RangeError);
  assert.throws(() => new AgencyStudioQuadtree({ x: 0, y: 0, w: 100, h: 100 }, 2.5), RangeError);

  const qt = new AgencyStudioQuadtree({ x: 10, y: 20, w: 200, h: 120 }, 3);
  assert.deepEqual(qt.boundary, { x: 10, y: 20, w: 200, h: 120 });
  assert.equal(qt.capacity, 3);
  assert.equal(qt.size, 0);
  assert.equal(qt.divided, false);
});

test('insert rejects out-of-bounds and malformed points while accepting inclusive boundary edges', () => {
  const qt = new AgencyStudioQuadtree({ x: 0, y: 0, w: 100, h: 100 }, 4);

  // Out-of-bounds and invalid inputs
  assert.equal(qt.insert(null), false);
  assert.equal(qt.insert(undefined), false);
  assert.equal(qt.insert({ x: NaN, y: 50 }), false);
  assert.equal(qt.insert({ x: 50, y: Infinity }), false);
  assert.equal(qt.insert({ x: -0.01, y: 50 }), false);
  assert.equal(qt.insert({ x: 100.01, y: 50 }), false);
  assert.equal(qt.insert({ x: 50, y: -1 }), false);
  assert.equal(qt.insert({ x: 50, y: 101 }), false);
  assert.equal(qt.size, 0);

  // Inclusive boundary corners
  assert.equal(qt.insert({ x: 0, y: 0, id: 'tl' }), true);
  assert.equal(qt.insert({ x: 100, y: 0, id: 'tr' }), true);
  assert.equal(qt.insert({ x: 0, y: 100, id: 'bl' }), true);
  assert.equal(qt.insert({ x: 100, y: 100, id: 'br' }), true);
  assert.equal(qt.size, 4);
  assert.equal(qt.divided, false);
});

test('recursive subdivision triggers beyond capacity and creates exact quarter quadrants', () => {
  const qt = new AgencyStudioQuadtree({ x: 0, y: 0, w: 200, h: 200 }, 2);

  assert.equal(qt.insert({ x: 25, y: 25, id: 'p1' }), true);
  assert.equal(qt.insert({ x: 175, y: 25, id: 'p2' }), true);
  assert.equal(qt.divided, false);
  assert.equal(qt.getNodeCount(), 1);

  // 3rd point exceeds capacity=2 -> subdivide root and redistribute
  assert.equal(qt.insert({ x: 30, y: 175, id: 'p3' }), true);
  assert.equal(qt.divided, true);
  assert.equal(qt.points.length, 0);
  assert.equal(qt.getNodeCount(), 5);
  assert.deepEqual(qt.nw.boundary, { x: 0, y: 0, w: 100, h: 100 });
  assert.deepEqual(qt.ne.boundary, { x: 100, y: 0, w: 100, h: 100 });
  assert.deepEqual(qt.sw.boundary, { x: 0, y: 100, w: 100, h: 100 });
  assert.deepEqual(qt.se.boundary, { x: 100, y: 100, w: 100, h: 100 });

  // Idempotent subdivide() call should not alter existing children
  const nwRef = qt.nw;
  qt.subdivide();
  assert.equal(qt.nw, nwRef);

  // Deep recursive clustering inside NW quadrant
  const deepPoints = [
    { x: 10, y: 10, id: 'c1' },
    { x: 12, y: 12, id: 'c2' },
    { x: 8, y: 14, id: 'c3' },
    { x: 11, y: 9, id: 'c4' },
    { x: 6, y: 6, id: 'c5' },
  ];
  for (const p of deepPoints) {
    assert.equal(qt.insert(p), true);
  }
  assert.equal(qt.size, 8);
  assert.ok(qt.getMaxDepth() >= 3);
  assert.equal(qt.nw.divided, true);
  assert.equal(qt.nw.nw.divided, true);
});

test('co-located duplicate points respect maxDepth without infinite recursion', () => {
  const qt = new AgencyStudioQuadtree({ x: 0, y: 0, w: 128, h: 128 }, 2, { maxDepth: 6 });
  for (let i = 0; i < 20; i += 1) {
    assert.equal(qt.insert({ x: 42, y: 42, id: `dup-${i}` }), true);
  }
  assert.equal(qt.size, 20);
  assert.equal(qt.getMaxDepth(), 6);
  assert.equal(qt.queryRange({ x: 40, y: 40, w: 5, h: 5 }).length, 20);
});

test('queryRange returns accurate rectangular matches and handles edge cases', () => {
  const qt = new AgencyStudioQuadtree({ x: 0, y: 0, w: 400, h: 400 }, 2);
  const sample = [
    { x: 50, y: 50, id: 'a' },
    { x: 100, y: 100, id: 'b' }, // on query boundary
    { x: 150, y: 150, id: 'c' },
    { x: 200, y: 200, id: 'd' }, // on query boundary
    { x: 201, y: 200, id: 'e' }, // just outside
    { x: 350, y: 320, id: 'f' },
  ];
  for (const p of sample) qt.insert(p);

  const hits = qt.queryRange({ x: 100, y: 100, w: 100, h: 100 });
  assert.deepEqual(
    hits.map((p) => p.id).sort(),
    ['b', 'c', 'd']
  );

  // Disjoint and invalid rectangles
  assert.deepEqual(qt.queryRange({ x: 500, y: 500, w: 50, h: 50 }), []);
  assert.deepEqual(qt.queryRange({ x: 10, y: 10, w: -5, h: 20 }), []);
  assert.deepEqual(qt.queryRange(null), []);

  // Zero-area point query
  const exact = qt.queryRange({ x: 350, y: 320, w: 0, h: 0 });
  assert.deepEqual(exact.map((p) => p.id), ['f']);
});

test('queryRadius filters circular distance accurately and excludes bounding-box corner traps', () => {
  const qt = new AgencyStudioQuadtree({ x: 0, y: 0, w: 300, h: 300 }, 2);
  const center = { x: 150, y: 150 };
  const radius = 50;

  // Point in square [100..200]x[100..200] corner: dx=40, dy=40 => dist=sqrt(3200)=56.57 > 50
  const cornerTrap = { x: 190, y: 190, id: 'corner-trap' };
  // Point on exact circumference: dx=30, dy=40 => dist=50
  const onEdge = { x: 180, y: 190, id: 'on-edge' };
  const inside = { x: 165, y: 140, id: 'inside' };
  const atCenter = { x: 150, y: 150, id: 'center' };

  [cornerTrap, onEdge, inside, atCenter].forEach((p) => qt.insert(p));

  const boxHits = qt.queryRange({
    x: center.x - radius,
    y: center.y - radius,
    w: radius * 2,
    h: radius * 2,
  });
  assert.equal(boxHits.length, 4);

  const circleHits = qt.queryRadius(center.x, center.y, radius);
  assert.deepEqual(
    circleHits.map((p) => p.id).sort(),
    ['center', 'inside', 'on-edge']
  );

  // Zero radius returns only coincident points; negative radius returns []
  assert.deepEqual(qt.queryRadius(150, 150, 0).map((p) => p.id), ['center']);
  assert.deepEqual(qt.queryRadius(150, 150, -10), []);
});

test('randomized range and radius queries match brute-force ground truth 100%', () => {
  const rng = createRng(99173);
  const qt = new AgencyStudioQuadtree({ x: 0, y: 0, w: 800, h: 600 }, 4);

  for (let i = 0; i < 400; i += 1) {
    assert.equal(
      qt.insert({
        x: rng() * 800,
        y: rng() * 600,
        id: `pt-${i}`,
      }),
      true
    );
  }

  for (let q = 0; q < 40; q += 1) {
    const rect = {
      x: rng() * 650,
      y: rng() * 450,
      w: 40 + rng() * 220,
      h: 40 + rng() * 200,
    };
    const qtRes = qt.queryRange(rect).map(pointKey).sort();
    const bfRes = qt.bruteForceRange(rect).map(pointKey).sort();
    assert.deepEqual(qtRes, bfRes);

    const cx = rng() * 800;
    const cy = rng() * 600;
    const r = 20 + rng() * 180;
    const qtRad = qt.queryRadius(cx, cy, r).map(pointKey).sort();
    const bfRad = qt.bruteForceRadius(cx, cy, r).map(pointKey).sort();
    assert.deepEqual(qtRad, bfRad);
  }
});

test('queryNearest and nearestNeighbor match brute-force Euclidean ranking', () => {
  const rng = createRng(424242);
  const qt = new AgencyStudioQuadtree({ x: 0, y: 0, w: 500, h: 500 }, 3);

  assert.equal(qt.nearestNeighbor(100, 100), null);
  assert.deepEqual(qt.queryNearest(100, 100, 5), []);

  const all = [];
  for (let i = 0; i < 250; i += 1) {
    const p = { x: rng() * 500, y: rng() * 500, id: `n-${i}` };
    qt.insert(p);
    all.push(p);
  }

  for (let q = 0; q < 20; q += 1) {
    const tx = rng() * 500;
    const ty = rng() * 500;
    const k = 1 + (q % 7);

    const expected = [...all]
      .sort(
        (a, b) =>
          (a.x - tx) ** 2 + (a.y - ty) ** 2 - ((b.x - tx) ** 2 + (b.y - ty) ** 2)
      )
      .slice(0, k);

    const actual = qt.queryNearest(tx, ty, k);
    assert.deepEqual(
      actual.map((p) => p.id),
      expected.map((p) => p.id)
    );
    assert.equal(qt.nearestNeighbor(tx, ty).id, expected[0].id);
  }

  // Max radius filtering
  const bounded = qt.queryNearest(250, 250, 10, 5);
  for (const p of bounded) {
    assert.ok(Math.hypot(p.x - 250, p.y - 250) <= 5);
  }
});

test('spatial queries prune non-intersecting subtrees and record node-visit telemetry', () => {
  const qt = new AgencyStudioQuadtree({ x: 0, y: 0, w: 800, h: 800 }, 2);

  // Populate 300 points across all four main quadrants
  for (let i = 0; i < 300; i += 1) {
    const x = ((i * 53) % 780) + 10;
    const y = ((i * 97) % 780) + 10;
    qt.insert({ x, y, id: `t-${i}` });
  }

  // Localized top-left range query should skip most of the tree
  qt.queryRange({ x: 10, y: 10, w: 70, h: 70 });
  assert.ok(qt.lastQueryStats.nodesPruned > 0);
  assert.ok(qt.lastQueryStats.pointsChecked < qt.lastQueryStats.bruteForceChecks);
  assert.equal(qt.lastQueryStats.bruteForceChecks, 300);

  // Localized circular query should also prune subtrees
  qt.queryRadius(60, 60, 45);
  assert.ok(qt.lastQueryStats.nodesPruned > 0);
  assert.ok(qt.lastQueryStats.pointsChecked < 300);

  // Localized k-NN query should prune distant quadrants
  qt.queryNearest(45, 45, 3);
  assert.ok(qt.lastQueryStats.nodesPruned > 0);
  assert.ok(qt.lastQueryStats.pointsChecked < 300);

  qt.clear();
  assert.equal(qt.size, 0);
  assert.equal(qt.getNodeCount(), 1);
  assert.equal(qt.divided, false);
});
